import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PMNode, Schema } from '@tiptap/pm/model'
import { Transform } from '@tiptap/pm/transform'
import { orderedTabs } from './documentTabs'
import { blocksDoc, docBlocks } from './editor'
import type { Block, DocumentTab } from './model'
import { findMatches, replaceEach, type TextEdit } from './search'

export type TabMatches = { tab: DocumentTab; count: number }

// Tabs that aren't open are read once per version of their text, not on every keystroke.
const parsed = new WeakMap<Block[], PMNode>()

/** The document for a tab that isn't open in an editor. */
export function tabDoc(schema: Schema, blocks: Block[]) {
  let doc = parsed.get(blocks)
  if (!doc) parsed.set(blocks, doc = blocksDoc(schema, blocks))
  return doc
}

/** How many matches each tab holds, in the order the tabs are listed. Open tabs are read from their editors. */
export function projectMatches(schema: Schema, tabs: DocumentTab[], open: Record<string, PMNode>, query: string, matchCase: boolean): TabMatches[] {
  if (!query) return []
  return orderedTabs(tabs).map(({ tab }) => ({ tab, count: findMatches(open[tab.id] ?? tabDoc(schema, tab.blocks), query, matchCase).length }))
}

/**
 * Changes text in every tab of a project. Tabs open on screen are changed through their editors, as one
 * step that Undo reverses; the rest are rewritten and returned, to be saved together.
 */
export function editTabs(schema: Schema, tabs: DocumentTab[], open: Record<string, Editor>, find: (doc: PMNode) => TextEdit[]) {
  let count = 0
  let changed = 0
  const contents: Record<string, Block[]> = {}
  for (const { tab } of orderedTabs(tabs)) {
    const live = open[tab.id]?.isDestroyed === false ? open[tab.id] : undefined
    const source = live ? live.state.doc : tabDoc(schema, tab.blocks)
    const edits = find(source)
    if (!edits.length) continue
    count += edits.length
    changed++
    if (live) {
      live.view.dispatch(replaceEach(closeHistory(live.state.tr), edits))
      live.view.dispatch(closeHistory(live.state.tr))
    } else contents[tab.id] = docBlocks(replaceEach(new Transform(source), edits).doc)
  }
  return { count, tabs: changed, contents }
}
