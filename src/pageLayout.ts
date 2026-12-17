import { Extension, type Editor } from '@tiptap/core'
import { DOMSerializer, type Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { TableMap } from '@tiptap/pm/tables'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Format, Kind } from './model'
import { isScreenplay, pageGap, pixels, textHeight, textWidth, type PageSetup } from './page'
import { sceneLabels } from './sceneNumbers'
import { continuedSpeakers, paginate, paginateLocked, speakerAt, type Item, type Line, type Lock, type PageBreak } from './pagination'

/** A revision mark in the margin: the line of a block it sits beside, and the latest set that changed that line. */
export type Marker = { offset: number; top: number; set: string }
export type Layout = {
  breaks: PageBreak[]; speakers: string[]; continued: Set<number>; sceneNumbers: Map<number, string>;
  before: number[]; after: number[];
  /** The number printed on each page: 1, 2, 3, or the labels of locked pages, such as 12A or 12-13. */
  labels: string[];
  /** The latest revision set on each page, which gives the page its color. */
  pageSets: (string | undefined)[];
  /** Revision marks of each changed block, the lines of those blocks, and how far each block's right edge is from the text's. */
  markers: Map<number, Marker[]>; lines: Map<number, Line[]>; rights: number[];
}
export type LayoutOptions = { page: PageSetup; format: Format; sceneNumbers: boolean;
  /** Locked scene numbers, so new scenes take letters. */
  scenesLocked?: boolean;
  /** Every page label at the time pages were locked. Without it, locked starts in the blocks are ignored. */
  lockedPages?: string[];
  /** Revision set IDs, oldest first, so the latest one on a page wins. */
  revisionOrder?: string[] }

const layoutKey = new PluginKey<DecorationSet>('pageLayout')

export const PageLayout = Extension.create({
  name: 'pageLayout',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: layoutKey,
      state: {
        init: () => DecorationSet.empty,
        apply(transaction, previous) {
          const next: DecorationSet | undefined = transaction.getMeta(layoutKey)
          return next ?? (transaction.docChanged ? previous.map(transaction.mapping, transaction.doc) : previous)
        },
      },
      props: { decorations: state => layoutKey.getState(state) },
    })]
  },
})

const lineHeight = 16
const kindOf = (node: PMNode): Kind => node.type.name === 'scriptImage' ? 'image' : node.type.name === 'scriptTable' ? 'table' : node.type.name === 'scriptDual' ? 'dual' : node.attrs.kind

/* Measuring happens in a hidden copy at true size, so zoom and narrow windows never move a page break. */
type Measure = { height: number; before: number; after: number; right: number; lines?: Line[] }
let cache = new WeakMap<PMNode, Measure>()
let cacheKey = ''
let fontsLoaded = 0
const imageSizes = new Map<string, { width: number; height: number } | null>()
const listeners = new Set<() => void>()

function layoutChanged() { listeners.forEach(listener => listener()) }
document.fonts.addEventListener('loadingdone', () => { fontsLoaded++; layoutChanged() })
export function onLayoutInvalidated(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function imageHeight(src: string, page: PageSetup) {
  const known = imageSizes.get(src)
  if (known === undefined) {
    imageSizes.set(src, null)
    const image = new Image()
    image.onload = () => {
      imageSizes.set(src, { width: image.naturalWidth, height: image.naturalHeight })
      cacheKey = ''
      layoutChanged()
    }
    image.src = src
  }
  if (!known) return 0
  return known.height * Math.min(1, textWidth(page) / known.width, Math.min(530, textHeight(page)) / known.height)
}

function measuringStage(options: LayoutOptions) {
  const stage = document.createElement('div')
  stage.className = `page-measure format-${options.format}`
  stage.setAttribute('aria-hidden', 'true')
  stage.style.width = `${textWidth(options.page)}px`
  stage.style.setProperty('--page-text', `${textHeight(options.page)}px`)
  const content = document.createElement('div')
  content.className = 'script-content'
  // Keeps the first measured block from matching :first-child, which drops its top margin.
  content.append(document.createElement('div'))
  stage.append(content)
  document.body.append(stage)
  return { stage, content }
}

function render(node: PMNode) {
  const element = DOMSerializer.fromSchema(node.type.schema).serializeNode(node) as HTMLElement
  // The editor shows a trailing line break as an empty line, which plain HTML would hide.
  const finish = (block: PMNode, part: Element) => {
    if (block.lastChild?.type.name === 'hardBreak') (part.querySelector('.checklist-content') ?? part).append(document.createElement('br'))
  }
  if (node.isTextblock || node.isAtom) { finish(node, element); return element }
  const parts = element.querySelectorAll('.script-block')
  let index = 0
  node.descendants(block => {
    if (block.isTextblock) finish(block, parts[index++])
    return !block.isTextblock
  })
  return element
}

/** Where each row starts, leaving out rows a merged cell reaches into. */
function measureRows(node: PMNode, element: HTMLElement): Line[] {
  const top = element.getBoundingClientRect().top
  const { map, width } = TableMap.get(node)
  const { rows } = element as HTMLTableElement
  const lines: Line[] = [{ offset: 0, top: 0 }]
  node.forEach((_, offset, row) => {
    const joined = Array.from({ length: width }, (_, column) => map[row * width + column] === map[(row - 1) * width + column]).some(Boolean)
    if (row && !joined) lines.push({ offset, top: rows[row].getBoundingClientRect().top - top })
  })
  return lines
}

function measureLines(element: HTMLElement): Line[] {
  const root = element.querySelector<HTMLElement>('.checklist-content') ?? element
  const pieces: { node: Node; start: number; end: number }[] = []
  let total = 0
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    const size = node instanceof globalThis.Text ? node.length : node.nodeName === 'BR' ? 1 : 0
    if (size) pieces.push({ node, start: total, end: total += size })
  }
  const range = document.createRange()
  const pieceAt = (offset: number) => {
    let low = 0
    let high = pieces.length - 1
    while (low < high) {
      const middle = (low + high) >> 1
      if (pieces[middle].end <= offset) low = middle + 1
      else high = middle
    }
    return pieces[low]
  }
  const box = (offset: number) => {
    const piece = pieceAt(offset)
    if (!(piece.node instanceof globalThis.Text)) return (piece.node as Element).getBoundingClientRect()
    range.setStart(piece.node, offset - piece.start)
    range.setEnd(piece.node, offset - piece.start + 1)
    return range.getClientRects()[0] ?? range.getBoundingClientRect()
  }
  const starts: number[] = []
  let start = 0
  while (start < total) {
    const line = box(start)
    const limit = line.top + line.height
    const below = (offset: number) => { const { top, height } = box(offset); return top + height / 2 > limit }
    let low = start
    let step = 32
    while (low + step < total && !below(low + step)) { low += step; step *= 2 }
    let high = Math.min(total, low + step)
    while (high - low > 1) {
      const middle = (low + high) >> 1
      if (below(middle)) high = middle
      else low = middle
    }
    if (high >= total || !below(high)) break
    starts.push(high)
    start = high
  }
  // An empty block-level marker at each line start reports exactly where a page gap would divide the text.
  const markers = [...starts].reverse().map(offset => {
    const piece = pieceAt(offset)
    const marker = document.createElement('span')
    marker.style.display = 'block'
    const target = piece.node instanceof globalThis.Text && offset > piece.start ? piece.node.splitText(offset - piece.start) : piece.node
    target.parentNode?.insertBefore(marker, target)
    piece.end = offset
    return { offset, marker }
  }).reverse()
  const top = element.getBoundingClientRect().top
  return [{ offset: 0, top: 0 }, ...markers.map(({ offset, marker }) => ({ offset, top: marker.getBoundingClientRect().top - top }))]
}

function measure(nodes: PMNode[], options: LayoutOptions): (Item & { right: number })[] {
  const key = [options.format, textWidth(options.page), textHeight(options.page), fontsLoaded].join(':')
  if (key !== cacheKey) { cache = new WeakMap(); cacheKey = key }
  const missing = nodes.filter(node => !cache.has(node))
  if (missing.length) {
    const { stage, content } = measuringStage(options)
    const elements = missing.map(render)
    content.append(...elements)
    const edge = content.getBoundingClientRect().right
    missing.forEach((node, index) => {
      const style = getComputedStyle(elements[index])
      const image = kindOf(node) === 'image'
      cache.set(node, {
        height: image ? imageHeight(node.attrs.src, options.page) : elements[index].getBoundingClientRect().height,
        before: parseFloat(style.marginTop) || 0, after: parseFloat(style.marginBottom) || 0,
        right: Math.max(0, edge - elements[index].getBoundingClientRect().right),
      })
    })
    stage.remove()
  }
  return nodes.map(node => {
    const size = cache.get(node)!
    const kind = kindOf(node)
    return { kind, height: size.height, before: size.before, after: size.after, right: size.right, ...(kind === 'image' || kind === 'dual' ? {} : { lines: () => {
      if (!size.lines) {
        const { stage, content } = measuringStage(options)
        const element = render(node)
        content.append(element)
        size.lines = kind === 'table' ? measureRows(node, element) : measureLines(element)
        stage.remove()
      }
      return size.lines
    } }) }
  })
}

/** Text ranges of a paragraph marked with a revision set. A paragraph changed without new text counts from its start. */
function revisedRanges(node: PMNode): { from: number; to: number; set: string }[] {
  const ranges: { from: number; to: number; set: string }[] = node.attrs.revision ? [{ from: 0, to: 1, set: node.attrs.revision }] : []
  node.forEach((child, offset) => {
    const set = child.marks.find(mark => mark.type.name === 'revised')?.attrs.set
    if (set) ranges.push({ from: offset, to: offset + child.nodeSize, set })
  })
  return ranges
}

/** The latest revision set anywhere inside a table or dual dialogue. */
function nestedSet(node: PMNode, rank: (set: string) => number) {
  let latest: string | undefined = node.attrs.revision ?? undefined
  node.descendants(child => {
    const sets = [child.attrs.revision, ...child.marks.filter(mark => mark.type.name === 'revised').map(mark => mark.attrs.set)]
    for (const set of sets) if (set && (!latest || rank(set) > rank(latest))) latest = set
  })
  return latest
}

function revisionMarkers(nodes: PMNode[], items: (Item & { right: number })[], order: string[]) {
  const rank = (set: string) => order.indexOf(set)
  const latest = (sets: string[]) => sets.reduce((best, set) => rank(set) > rank(best) ? set : best)
  const markers = new Map<number, Marker[]>()
  const lines = new Map<number, Line[]>()
  nodes.forEach((node, index) => {
    if (!node.isTextblock) {
      const set = nestedSet(node, rank)
      if (set) markers.set(index, [{ offset: 0, top: 0, set }])
      return
    }
    const ranges = revisedRanges(node)
    if (!ranges.length) return
    const measured = items[index].lines?.() ?? [{ offset: 0, top: 0 }]
    lines.set(index, measured)
    const found = measured.flatMap((line, order) => {
      const end = measured[order + 1]?.offset ?? Infinity
      const sets = ranges.filter(range => range.from < end && range.to > line.offset).map(range => range.set)
      return sets.length ? [{ offset: line.offset, top: line.top, set: latest(sets) }] : []
    })
    if (found.length) markers.set(index, found)
  })
  return { markers, lines }
}

/** The page each revision mark falls on, and so the latest set on every page. */
function pageSets(breaks: PageBreak[], markers: Map<number, Marker[]>, order: string[]) {
  const sets: (string | undefined)[] = Array.from({ length: breaks.length + 1 }, () => undefined)
  for (const [index, list] of markers) for (const marker of list) {
    const page = breaks.filter(item => item.index < index || (item.index === index && item.offset <= marker.offset)).length
    const current = sets[page]
    if (!current || order.indexOf(marker.set) > order.indexOf(current)) sets[page] = marker.set
  }
  return sets
}

export function layoutDocument(doc: PMNode, options: LayoutOptions): Layout {
  const nodes: PMNode[] = []
  doc.forEach(node => { nodes.push(node) })
  const items = measure(nodes, options)
  if (items.length) items[0].before = 0
  const screenplay = isScreenplay(options.format)
  const blocks = nodes.map(node => ({ kind: kindOf(node), text: node.textContent, sceneNumber: node.attrs.sceneNumber ?? undefined }))
  const height = textHeight(options.page)
  const marks = screenplay ? lineHeight : 0
  let breaks: PageBreak[]
  let labels: string[]
  if (options.lockedPages?.length) {
    const locks: Lock[] = nodes.flatMap((node, index) => node.attrs.pageLock ? [{ index, offset: node.attrs.pageLockAt ?? 0, label: node.attrs.pageLock }] : [])
    ;({ breaks, labels } = paginateLocked(items, height, marks, locks, options.lockedPages))
  } else {
    breaks = paginate(items, height, marks)
    labels = Array.from({ length: breaks.length + 1 }, (_, index) => String(index + 1))
  }
  const sceneNumbers = options.sceneNumbers ? sceneLabels(blocks, options.scenesLocked) : new Map<number, string>()
  const order = options.revisionOrder ?? []
  const { markers, lines } = revisionMarkers(nodes, items, order)
  return {
    breaks, sceneNumbers, speakers: breaks.map(item => item.speech ? speakerAt(blocks, item.index) : ''),
    continued: screenplay ? continuedSpeakers(blocks) : new Set(),
    before: items.map(item => item.before), after: items.map(item => item.after),
    labels, pageSets: pageSets(breaks, markers, order), markers, lines, rights: items.map(item => item.right),
  }
}

const continuedLabel = "(CONT'D)"

/** Asterisks in the right margin beside each changed line of a paragraph. */
function revisionMarks(tops: number[], markers: Marker[]) {
  const box = document.createElement('span')
  box.className = 'revision-marks'
  box.contentEditable = 'false'
  box.setAttribute('aria-hidden', 'true')
  tops.forEach((top, index) => {
    const mark = document.createElement('span')
    mark.textContent = '*'
    mark.style.top = `${top}px`
    mark.dataset.revision = markers[index].set
    box.append(mark)
  })
  return box
}

function rowGapElement(height: number, columns: number) {
  const row = document.createElement('tr')
  const cell = row.insertCell()
  row.className = 'page-gap'
  row.contentEditable = 'false'
  cell.colSpan = columns
  cell.style.height = `${height}px`
  return row
}

function pageGapElement(height: number, inside: boolean, more: boolean, speaker: string) {
  const gap = document.createElement(inside ? 'span' : 'div')
  gap.className = `page-gap ${inside ? 'inside' : ''}`
  gap.contentEditable = 'false'
  // A gap can come out negative between blocks with very large spacing. A margin can absorb that; a height can't.
  gap.style.height = `${Math.max(1, height)}px`
  if (height < 1) gap.style.marginBottom = `${height - 1}px`
  for (const [show, name, text] of [[more, 'page-more', '(MORE)'], [!!speaker, 'page-continued', `${speaker} ${continuedLabel}`]] as const) {
    if (!show) continue
    const label = document.createElement('span')
    label.className = name
    label.textContent = text
    gap.append(label)
  }
  return gap
}

function continuedElement() {
  const label = document.createElement('span')
  label.className = 'continued-speaker'
  label.contentEditable = 'false'
  label.textContent = ` ${continuedLabel}`
  return label
}

/** Shows a layout in the editor and returns the document position where each new page starts. */
export function showLayout(editor: Editor, layout: Layout, page: PageSetup, paged: boolean) {
  const { doc } = editor.state
  const starts: number[] = []
  const offsets: number[] = []
  doc.forEach((_, offset) => { offsets.push(offset) })
  const decorations: Decoration[] = []
  /** How far page gaps inside a block push its later lines down. */
  const pushed = new Map<number, { offset: number; height: number }[]>()
  layout.breaks.forEach((item, order) => {
    const inside = item.offset > 0
    const position = offsets[item.index] + (inside ? 1 + item.offset : 0)
    starts.push(inside ? position : position + 1)
    if (!paged) return
    const speaker = layout.speakers[order]
    const spacing = inside ? 0 : layout.after[item.index - 1] + layout.before[item.index]
    const height = item.rest + (page.margins.bottom + page.margins.top) * pixels + pageGap + (item.speech ? lineHeight : 0) - spacing
    const block = doc.child(item.index)
    const columns = inside && block.type.name === 'scriptTable' ? TableMap.get(block).width : 0
    if (inside) pushed.set(item.index, [...pushed.get(item.index) ?? [], { offset: item.offset, height: Math.max(1, height) }])
    decorations.push(Decoration.widget(position, () => columns ? rowGapElement(height, columns) : pageGapElement(height, inside, item.more, speaker), {
      side: -1, marks: [], ignoreSelection: true, key: ['gap', height.toFixed(2), columns, inside, item.more, speaker].join(':'),
    }))
  })
  for (const index of layout.continued) {
    const node = doc.child(index)
    decorations.push(Decoration.widget(offsets[index] + node.nodeSize - 1, continuedElement, { side: 1, marks: [], ignoreSelection: true, key: 'continued' }))
  }
  for (const [index, markers] of layout.markers) {
    const node = doc.child(index)
    const from = offsets[index], to = from + node.nodeSize
    const sets = markers.map(marker => marker.set).join()
    if (!node.isTextblock) {
      decorations.push(Decoration.node(from, to, { class: 'revised-node', 'data-revision': markers[0].set }, { key: `revised:${sets}` }))
      continue
    }
    const tops = markers.map(marker => marker.top + (pushed.get(index) ?? []).filter(gap => gap.offset <= marker.offset).reduce((sum, gap) => sum + gap.height, 0))
    decorations.push(Decoration.node(from, to, { class: 'revised-block', style: `--revision-right: ${layout.rights[index].toFixed(1)}px` }, { key: `revised-block:${layout.rights[index].toFixed(1)}` }))
    decorations.push(Decoration.widget(from + 1, () => revisionMarks(tops, markers), {
      side: -1, marks: [], ignoreSelection: true, key: `marks:${tops.map(top => top.toFixed(1)).join(',')}:${sets}`,
    }))
  }
  for (const [index, number] of layout.sceneNumbers) {
    decorations.push(Decoration.node(offsets[index], offsets[index] + doc.child(index).nodeSize, { 'data-scene-number': number }, { key: `scene:${number}` }))
  }
  // Most edits move no page break, so most need no redraw.
  const signature = (items: Decoration[]) => items.map(({ from, to, spec }) => `${from}-${to}-${spec.key}`).sort().join('|')
  if (signature(decorations) !== signature(layoutKey.getState(editor.state)?.find() ?? [])) {
    editor.view.dispatch(editor.state.tr.setMeta(layoutKey, DecorationSet.create(doc, decorations)).setMeta('addToHistory', false))
  }
  return starts
}

/** Builds the HTML of each page from the same layout the editor shows. */
export function pageMarkup(doc: PMNode, layout: Layout): string[] {
  const pages: HTMLElement[][] = [[]]
  const numbers = [0]
  let listNumber = 0
  let order = 0
  doc.forEach((node, _, index) => {
    listNumber = node.attrs.kind === 'numbered' ? listNumber + 1 : 0
    const add = (from: number, to?: number) => {
      const element = render(from || to !== undefined ? node.cut(from, to) : node)
      const markers = layout.markers.get(index)?.filter(marker => marker.offset >= from && (to === undefined || marker.offset < to))
      if (markers?.length && !node.isTextblock) {
        element.classList.add('revised-node')
        element.setAttribute('data-revision', markers[0].set)
      } else if (markers?.length) {
        const top = layout.lines.get(index)?.find(line => line.offset === from)?.top ?? 0
        element.classList.add('revised-block')
        element.style.setProperty('--revision-right', `${layout.rights[index].toFixed(1)}px`)
        element.prepend(revisionMarks(markers.map(marker => marker.top - top), markers))
      }
      if (!from && layout.sceneNumbers.has(index)) element.setAttribute('data-scene-number', layout.sceneNumbers.get(index)!)
      if (from) element.classList.add('carried')
      if (!from && layout.continued.has(index)) element.append(continuedElement())
      const page = pages[pages.length - 1]
      if (!page.some(item => item.classList.contains('script-block')) && listNumber) numbers[numbers.length - 1] = listNumber - 1
      page.push(element)
    }
    let from = 0
    while (layout.breaks[order]?.index === index) {
      const item = layout.breaks[order]
      if (item.offset) add(from, item.offset)
      from = item.offset
      for (const [show, name, text, onNew] of [[item.more, 'page-more', '(MORE)', false], [!!layout.speakers[order], 'page-continued', `${layout.speakers[order]} ${continuedLabel}`, true]] as const) {
        if (onNew) { pages.push([]); numbers.push(0) }
        if (!show) continue
        const label = document.createElement('div')
        label.className = name
        label.textContent = text
        pages[pages.length - 1].push(label)
      }
      order++
    }
    add(from)
  })
  return pages.map((elements, index) => {
    const content = document.createElement('div')
    content.className = 'script-content'
    if (numbers[index]) content.style.counterReset = `script-list ${numbers[index]}`
    content.append(...elements)
    return content.outerHTML
  })
}
