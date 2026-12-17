import { Extension, Mark, type Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { AttrStep, Mapping } from '@tiptap/pm/transform'
import { cleanSceneNumber } from './sceneNumbers'
import { isRevisionId, list, newId, object, string, type Block, type DocumentTab, type RevisionSet, type Revisions, type TabLocks } from './model'

/**
 * Production revisions: locked scene numbers and pages, and changes marked with the revision set they were made in.
 * Each set prints on its own color of paper, in the order studios use.
 */

export const revisionColors = [
  { name: 'Blue', color: '#cfe0f7' }, { name: 'Pink', color: '#f9d3e0' }, { name: 'Yellow', color: '#fbf1a9' },
  { name: 'Green', color: '#d3efcb' }, { name: 'Goldenrod', color: '#f3d589' }, { name: 'Buff', color: '#f1e4c4' },
  { name: 'Salmon', color: '#f9c8b2' }, { name: 'Cherry', color: '#f0aebe' }, { name: 'Tan', color: '#e2cdab' },
] as const
export const revisionLimit = 60
const today = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/** The next set in the usual color order. After Tan the order starts again as Double Blue, then Triple Blue. */
export function nextRevision(sets: RevisionSet[]): RevisionSet {
  const round = Math.floor(sets.length / revisionColors.length)
  const { name, color } = revisionColors[sets.length % revisionColors.length]
  const prefix = ['', 'Double ', 'Triple ', 'Fourth ', 'Fifth ', 'Sixth '][round] ?? `${round + 1}th `
  return { id: newId(), name: `${prefix}${name} Revision`, color, date: today() }
}

/** A short date for page headers, such as 12/16/26. */
export function revisionDate(date: string) {
  const [year, month, day] = date.split('-')
  return `${Number(month)}/${Number(day)}/${year.slice(2)}`
}

export const revisionLabel = (set: RevisionSet) => `${set.name} (${revisionDate(set.date)})`

export function parseRevisions(value: unknown): Revisions | undefined {
  if (value === undefined) return
  const raw = object(value)
  const sets = list(raw.sets, revisionLimit, 'revision sets').map(entry => {
    const { id, name, color, date } = object(entry)
    if (!isRevisionId(id) || typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color) || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('A revision set could not be read.')
    return { id, name: string(name, 60, 'revision name'), color: color.toLowerCase(), date }
  })
  if (new Set(sets.map(set => set.id)).size !== sets.length) throw new Error('A revision set ID is duplicated.')
  const current = sets.some(set => set.id === raw.current) ? raw.current as string : undefined
  return sets.length ? { sets, ...(current ? { current } : {}), ...(current && raw.marking === true ? { marking: true } : {}) } : undefined
}

export function parseLocks(value: unknown): TabLocks | undefined {
  if (value === undefined) return
  const raw = object(value)
  const pages = raw.pages === undefined ? undefined : list(raw.pages, 20_000, 'locked pages').map(label => {
    const clean = cleanSceneNumber(label)
    if (!clean) throw new Error('A locked page label could not be read.')
    return clean
  })
  const locks = { ...(raw.scenes === true ? { scenes: true } : {}), ...(pages?.length ? { pages } : {}) }
  return Object.keys(locks).length ? locks : undefined
}

/** The set a project marks changes with now, if revision mode is on. */
export const markingSet = (revisions?: Revisions) => revisions?.marking ? revisions.sets.find(set => set.id === revisions.current) : undefined

/** Text added while revision mode is on. It never spreads to text typed beside it later. */
export const Revised = Mark.create({
  name: 'revised',
  inclusive: false,
  excludes: 'revised',
  addAttributes() { return { set: { default: null, rendered: false } } },
  // Pasted text is new in the current revision, whatever set it was marked with where it came from.
  parseHTML() { return [] },
  renderHTML({ mark }) { return ['span', isRevisionId(mark.attrs.set) ? { 'data-revision': mark.attrs.set } : {}, 0] },
})

/** Node types that can start a locked page or carry a revision of their own. */
export const topLevelTypes = ['scriptBlock', 'scriptImage', 'scriptTable', 'scriptDual']
const blockTypes = [...topLevelTypes, 'dualSide', 'tableRow', 'tableCell']

/** Transactions that change scene numbers, locks or marks themselves, which are never revisions. */
export const productionMeta = 'production'
const productionKey = new PluginKey('production')

export type ProductionOptions = {
  /** The set new changes are marked with, or nothing when revision mode is off. */
  marking: () => string | undefined;
  /** Whether the tab on screen has locked scene numbers. */
  scenesLocked: () => boolean;
}

/** Whether a node is a paragraph that a revision can mark. */
const marksBlock = (node: PMNode) => topLevelTypes.includes(node.type.name)

export const Production = Extension.create<ProductionOptions>({
  name: 'production',
  addOptions() { return { marking: () => undefined, scenesLocked: () => false } },
  addGlobalAttributes() {
    const hidden = { default: null, rendered: false, keepOnSplit: false, parseHTML: () => null }
    return [{ types: topLevelTypes, attributes: { revision: hidden, pageLock: hidden, pageLockAt: hidden } }]
  },
  addProseMirrorPlugins() {
    const { marking, scenesLocked } = this.options
    return [new Plugin({
      key: productionKey,
      appendTransaction(transactions, old, state) {
        const edits = transactions.filter(item => item.docChanged && !item.getMeta(productionMeta) && !item.getMeta('history$'))
        if (!edits.length) return
        const set = marking()
        const locked = scenesLocked()
        if (!set && !locked) return
        const tr = state.tr.setMeta(productionMeta, true)
        if (locked) keepOmitted(tr, old.doc, transactions)
        if (set) markChanges(tr, transactions, set)
        return tr.docChanged ? tr : undefined
      },
    })]
  },
})

/** A locked scene that loses its heading stays in place as OMITTED, under its number. */
function keepOmitted(tr: Transaction, before: PMNode, transactions: readonly Transaction[]) {
  const numbers = (doc: PMNode) => {
    const found = new Map<string, number>()
    doc.forEach((node, position) => { if (node.attrs.kind === 'scene' && node.attrs.sceneNumber) found.set(node.attrs.sceneNumber, position) })
    return found
  }
  const now = numbers(tr.doc)
  const mapping = new Mapping(transactions.flatMap(item => item.mapping.maps))
  const lost = [...numbers(before)].filter(([number]) => !now.has(number)).map(([number, position]) => ({ number, position: mapping.map(position, -1) }))
  // From the end, so earlier positions stay where they are. Two scenes lost at one place keep their order.
  for (const { number, position } of lost.reverse()) {
    const $pos = tr.doc.resolve(Math.min(position, tr.doc.content.size))
    const at = !$pos.depth ? $pos.pos : $pos.depth === 1 && $pos.parentOffset === 0 ? $pos.before(1) : $pos.after(1)
    const { schema } = tr.doc.type
    tr.insert(at, schema.nodes.scriptBlock.create({ kind: 'scene', sceneNumber: number }, schema.text('OMITTED')))
  }
}

/** Marks text added by these transactions, and the paragraphs they changed without adding text, with the current set. */
function markChanges(tr: Transaction, transactions: readonly Transaction[], set: string) {
  const ranges: { from: number; to: number }[] = []
  const blocks: number[] = []
  transactions.forEach((transaction, order) => {
    if (transaction.getMeta(productionMeta) || transaction.getMeta('history$') || !transaction.docChanged) return
    const later = new Mapping([...transactions.slice(order + 1).flatMap(item => item.mapping.maps), ...tr.mapping.maps])
    transaction.steps.forEach((step, index) => {
      const after = transaction.mapping.slice(index + 1)
      if (step instanceof AttrStep) {
        if (step.attr === 'kind') blocks.push(later.map(after.map(step.pos)))
        return
      }
      transaction.mapping.maps[index].forEach((_oldStart, _oldEnd, start, end) => {
        const from = later.map(after.map(start, -1), -1)
        const to = later.map(after.map(end, 1), 1)
        if (from <= to) ranges.push({ from, to })
      })
    })
  })
  // Headings put back as OMITTED are changes too.
  tr.mapping.maps.forEach((map, index) => map.forEach((_oldStart, _oldEnd, start, end) => {
    const after = tr.mapping.slice(index + 1)
    ranges.push({ from: after.map(start, -1), to: after.map(end, 1) })
  }))
  const mark = tr.doc.type.schema.marks.revised.create({ set })
  const markBlock = (position: number) => {
    const node = tr.doc.nodeAt(position)
    if (node && marksBlock(node) && node.attrs.revision !== set) tr.setNodeAttribute(position, 'revision', set)
  }
  const size = () => tr.doc.content.size
  for (const { from, to } of ranges) {
    const start = Math.max(0, Math.min(from, size())), end = Math.max(start, Math.min(to, size()))
    let text = false
    tr.doc.nodesBetween(start, end, (node, position) => {
      if (node.isText) { text = true; return false }
      // A paragraph that starts inside the change is new, or changed its element type.
      if (marksBlock(node) && position >= start && position < end) markBlock(position)
      return blockTypes.includes(node.type.name)
    })
    if (end > start) tr.addMark(start, end, mark)
    if (text || end > start) continue
    // Something was deleted here. The paragraph it was in, or the one now in its place, is marked.
    const $pos = tr.doc.resolve(start)
    let depth = $pos.depth
    while (depth > 0 && !marksBlock($pos.node(depth))) depth--
    if (depth > 0) markBlock($pos.before(depth))
    else if ($pos.nodeAfter) markBlock(start)
    else if ($pos.nodeBefore) markBlock(start - $pos.nodeBefore.nodeSize)
  }
}

/** Every page break of a layout, as the block it starts in and how far into that block. */
export type PageStart = { index: number; offset: number; label: string }

/** Locks the pages where they fall now. Not a step Undo reverses, since the tab's list of locked pages stays. */
export function lockPages(editor: Editor, starts: PageStart[]) {
  const tr = clearPageLocks(editor.state.tr)
  const offsets: number[] = []
  tr.doc.forEach((_, position) => { offsets.push(position) })
  for (const { index, offset, label } of starts) {
    if (offsets[index] === undefined) continue
    tr.setNodeAttribute(offsets[index], 'pageLock', label)
    tr.setNodeAttribute(offsets[index], 'pageLockAt', offset || null)
  }
  editor.view.dispatch(tr.setMeta(productionMeta, true).setMeta('addToHistory', false))
}

function clearPageLocks(tr: Transaction) {
  tr.doc.forEach((node, position) => {
    if (node.attrs.pageLock) tr.setNodeAttribute(position, 'pageLock', null).setNodeAttribute(position, 'pageLockAt', null)
  })
  return tr
}

export function unlockPages(editor: Editor) {
  editor.view.dispatch(clearPageLocks(editor.state.tr).setMeta(productionMeta, true).setMeta('addToHistory', false))
}

/** Removes revision marks from a tab open in an editor, in one step Undo reverses. */
export function clearRevisionMarks(editor: Editor) {
  const tr = closeHistory(editor.state.tr)
  tr.removeMark(0, tr.doc.content.size, tr.doc.type.schema.marks.revised)
  tr.doc.descendants((node, position) => {
    if (node.attrs.revision) tr.setNodeAttribute(position, 'revision', null)
  })
  if (!tr.docChanged) return false
  editor.view.dispatch(tr.setMeta(productionMeta, true))
  editor.view.dispatch(closeHistory(editor.state.tr))
  return true
}

/** The same blocks without revision marks, for a tab that isn't open. */
export function withoutRevisions(blocks: Block[]): Block[] {
  return blocks.map(({ revision, spans, table, dual, ...block }) => {
    const kept = spans?.flatMap(({ revision, ...span }) => span.formats.length || span.color || span.font || span.size || span.href || span.commentIds?.length ? [span] : [])
    return { ...block, ...(kept?.length ? { spans: kept } : {}),
      ...(table ? { table: { ...table, rows: table.rows.map(row => row.map(cell => ({ ...cell, blocks: withoutRevisions(cell.blocks) }))) } } : {}),
      ...(dual ? { dual: [withoutRevisions(dual[0]), withoutRevisions(dual[1])] as [Block[], Block[]] } : {}) }
  })
}

/** Whether any block of these tabs is marked as revised. */
export function hasRevisionMarks(tabs: DocumentTab[]) {
  const marked = (blocks: Block[]): boolean => blocks.some(block => block.revision || block.spans?.some(span => span.revision)
    || block.table?.rows.some(row => row.some(cell => marked(cell.blocks))) || block.dual?.some(marked))
  return tabs.some(tab => marked(tab.blocks))
}

/** Whether any of these tabs has locked scenes or pages. */
export const hasLocks = (tabs: DocumentTab[]) => tabs.some(tab => tab.locked?.scenes || tab.locked?.pages)
