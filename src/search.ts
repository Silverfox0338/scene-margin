import { Extension, type Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import type { Transform } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export type Match = { from: number; to: number }
const searchKey = new PluginKey<DecorationSet>('searchHighlights')

export const SearchHighlights = Extension.create({
  name: 'searchHighlights',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: searchKey,
      state: {
        init: () => DecorationSet.empty,
        apply(transaction, previous) {
          const next: DecorationSet | undefined = transaction.getMeta(searchKey)
          return next ?? (transaction.docChanged ? previous.map(transaction.mapping, transaction.doc) : previous)
        },
      },
      props: { decorations: state => searchKey.getState(state) },
    })]
  },
})

export function findMatches(doc: PMNode, query: string, matchCase: boolean): Match[] {
  if (!query) return []
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase ? 'gu' : 'giu')
  const results: Match[] = []
  doc.descendants((block, offset) => {
    if (!block.isTextblock) return true
    const value = block.textBetween(0, block.content.size, '', '\n')
    for (const match of value.matchAll(pattern)) {
      const from = offset + 1 + match.index
      results.push({ from, to: from + match[0].length })
    }
    return false
  })
  return results
}

export function highlightMatches(editor: Editor, matches: Match[], active: number) {
  const { state, view } = editor
  const decorations = matches.map(({ from, to }, index) => Decoration.inline(from, to, {
    class: index === active ? 'search-match current' : 'search-match',
  }))
  view.dispatch(state.tr.setMeta(searchKey, DecorationSet.create(state.doc, decorations)))
}

export function clearSearchState(state: EditorState) {
  return state.apply(state.tr.setMeta(searchKey, DecorationSet.empty))
}

export function scrollToMatch(editor: Editor, match: Match) {
  const writer = editor.view.dom.closest('.writer')
  if (!writer) return
  const viewport = writer.getBoundingClientRect()
  const position = editor.view.coordsAtPos(match.from)
  if (position.top < viewport.top + 8 || position.bottom > viewport.bottom - 30) {
    writer.scrollBy({ top: position.top - viewport.top - Math.min(writer.clientHeight / 3, 180) })
  }
}

export type TextEdit = Match & { text: string }

/**
 * Puts new text over each range, last first so earlier positions stay put. The new text takes the
 * formatting of the text it replaces, comment anchors included, so a renamed word keeps its comment.
 */
export function replaceEach<T extends Transform>(change: T, edits: TextEdit[]): T {
  const { schema } = change.doc.type
  for (const { from, to, text } of [...edits].sort((a, b) => b.from - a.from)) {
    const $from = change.doc.resolve(from)
    const marks = $from.nodeAfter?.marks ?? $from.marks()
    if (text) change.replaceWith(from, to, schema.text(text, marks))
    else change.delete(from, to)
  }
  return change
}

export const replaceAllIn = (change: Transform, matches: Match[], replacement: string) => replaceEach(change, matches.map(match => ({ ...match, text: replacement })))

export function replaceMatches(editor: Editor, matches: Match[], replacement: string) {
  if (!matches.length) return
  const change = closeHistory(editor.state.tr)
  replaceAllIn(change, matches, replacement)
  editor.view.dispatch(change)
  editor.view.dispatch(closeHistory(editor.state.tr))
}
