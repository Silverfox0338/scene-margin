import { parseLocks } from './revisions'
import { formats, isSceneId, list, newId, object, parseBlocks, parseComments, projectImageLimit, string, tabTemplate, type DocumentTab, type Format, type Template } from './model'

export const tabLimit = 100
export const tabDepthLimit = 3

export function orderedTabs(tabs: DocumentTab[], parentId: string | null = null, depth = 1): { tab: DocumentTab; depth: number }[] {
  return tabs.filter(tab => tab.parentId === parentId).flatMap(tab => [{ tab, depth }, ...orderedTabs(tabs, tab.id, depth + 1)])
}

export function parseTabs(value: unknown, template: Template): DocumentTab[] {
  const tabs = list(value, tabLimit, 'document tabs').map(entry => {
    const raw = object(entry)
    if (raw.format !== undefined && !formats.includes(raw.format as Format)) throw new Error('A tab has an unsupported format.')
    const format = raw.format as Format | undefined
    const own = tabTemplate({ template }, { format })
    const blocks = parseBlocks(raw.blocks, own.kinds)
    return {
      id: string(raw.id, 80, 'tab ID'), name: string(raw.name, 100, 'tab name'),
      parentId: raw.parentId === null ? null : string(raw.parentId, 80, 'parent tab ID'),
      blocks: blocks.length ? blocks : [{ kind: own.kinds[0], text: '' }],
      ...(own !== template ? { format } : {}),
      ...(raw.comments === undefined ? {} : { comments: parseComments(raw.comments) }),
      ...(parseLocks(raw.locked) ? { locked: parseLocks(raw.locked) } : {}),
      ...(parseGraphLayout(raw.graphLayout) ? { graphLayout: parseGraphLayout(raw.graphLayout) } : {}),
    }
  })
  if (!tabs.length || new Set(tabs.map(tab => tab.id)).size !== tabs.length) throw new Error('A project needs at least one tab with a unique ID.')
  const hierarchy = orderedTabs(tabs)
  if (hierarchy.length !== tabs.length || hierarchy.some(item => item.depth > tabDepthLimit)) throw new Error('The backup contains an invalid tab hierarchy.')
  if (tabs.flatMap(tab => tab.blocks).reduce((size, block) => size + (block.image?.src.length ?? 0), 0) > projectImageLimit) throw new Error('The backup contains too many embedded images.')
  return tabs
}

/** Hand-placed scene positions, leaving out any that can't be read. */
export function parseGraphLayout(value: unknown): Record<string, { x: number; y: number }> | undefined {
  if (typeof value !== 'object' || !value || Array.isArray(value)) return undefined
  const layout: Record<string, { x: number; y: number }> = {}
  for (const [key, point] of Object.entries(value).slice(0, 2000)) {
    const { x, y } = (typeof point === 'object' && point ? point : {}) as Record<string, unknown>
    const valid = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e6
    if ((key === 'start' || isSceneId(key)) && valid(x) && valid(y)) layout[key] = { x: Math.round(x), y: Math.round(y) }
  }
  return Object.keys(layout).length ? layout : undefined
}

export function createTab(tabs: DocumentTab[], template: Template, parentId: string | null): DocumentTab {
  const names = new Set(tabs.map(tab => tab.name))
  let number = tabs.length + 1
  while (names.has(`Tab ${number}`)) number++
  const kind = template.kinds.includes('action') ? 'action' : template.kinds[0]
  return { id: newId(), name: `Tab ${number}`, parentId, blocks: [{ kind, text: '' }] }
}

export function changeTabOrder(tabs: DocumentTab[], tab: DocumentTab, direction: -1 | 1) {
  const siblings = tabs.filter(item => item.parentId === tab.parentId)
  const neighbor = siblings[siblings.findIndex(item => item.id === tab.id) + direction]
  if (!neighbor) return tabs
  return tabs.map(item => item === tab ? neighbor : item === neighbor ? tab : item)
}

export function moveTargets(tabs: DocumentTab[], tab: DocumentTab) {
  const branch = orderedTabs(tabs, tab.id)
  const height = 1 + Math.max(0, ...branch.map(item => item.depth))
  const blocked = new Set([tab.id, ...branch.map(item => item.tab.id)])
  return orderedTabs(tabs).filter(item => item.depth + height <= tabDepthLimit && !blocked.has(item.tab.id))
}
