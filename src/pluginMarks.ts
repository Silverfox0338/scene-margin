import { Extension, type Editor } from '@tiptap/core'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export type MarkedRange = { from: number; to: number; message: string; node?: boolean }
const marksKey = new PluginKey<DecorationSet>('pluginMarks')

/** Underlines what plugin checks found. Decorations only, so nothing is saved, printed or measured. */
export const PluginMarks = Extension.create({
  name: 'pluginMarks',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: marksKey,
      state: {
        init: () => DecorationSet.empty,
        apply(transaction, previous) {
          const next: DecorationSet | undefined = transaction.getMeta(marksKey)
          return next ?? (transaction.docChanged ? previous.map(transaction.mapping, transaction.doc) : previous)
        },
      },
      props: { decorations: state => marksKey.getState(state) },
    })]
  },
})

export function showMarks(editor: Editor, ranges: MarkedRange[]) {
  const { state, view } = editor
  if (!ranges.length && !marksKey.getState(state)?.find().length) return
  const decorations = ranges.map(({ from, to, message, node }) => node
    ? Decoration.node(from, to, { class: 'plugin-mark-block', title: message }) : Decoration.inline(from, to, { class: 'plugin-mark', title: message }))
  view.dispatch(state.tr.setMeta(marksKey, DecorationSet.create(state.doc, decorations)).setMeta('addToHistory', false))
}

export function clearMarks(state: EditorState) {
  return state.apply(state.tr.setMeta(marksKey, DecorationSet.empty))
}
