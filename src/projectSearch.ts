import type { Node as PMNode, Schema } from '@tiptap/pm/model'
import { Transform } from '@tiptap/pm/transform'
import { orderedTabs } from './documentTabs'
import { blocksDoc } from './editor'
import type { Block, DocumentTab } from './model'
import { findMatches, replaceAllIn, type Match } from './search'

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

/** Replaces matches in a document that isn't open in an editor, the same way Replace all does in one that is. */
export const replaceInDoc = (doc: PMNode, matches: Match[], replacement: string) => replaceAllIn(new Transform(doc), matches, replacement).doc
