import { Extension } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { isInTable } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { isListKind, plainKind, type Format, type Kind } from './model'
import { isScreenplay } from './page'

type Rules = Partial<Record<Kind, Kind>>
type Flow = {
  /** The element that follows a finished line. */
  next: Rules;
  /** What an empty line becomes when Enter is pressed again. */
  empty: Rules;
}

const screenplay: Flow = {
  next: { act: 'scene', scene: 'action', action: 'action', character: 'dialogue', parenthetical: 'dialogue', dialogue: 'action', transition: 'scene' },
  empty: { act: 'scene', scene: 'action', action: 'character', character: 'action', parenthetical: 'dialogue', dialogue: 'action', transition: 'scene' },
}
const flows: Record<Format, Flow> = {
  film: screenplay,
  tv: screenplay,
  stage: {
    next: { act: 'scene', scene: 'direction', direction: 'character', character: 'dialogue', parenthetical: 'dialogue', dialogue: 'character' },
    empty: { act: 'scene', scene: 'direction', direction: 'character', character: 'direction', parenthetical: 'dialogue', dialogue: 'direction' },
  },
  podcast: {
    next: { segment: 'speaker', speaker: 'dialogue', dialogue: 'speaker', audio: 'speaker', action: 'action' },
    empty: { segment: 'speaker', speaker: 'audio', dialogue: 'speaker', audio: 'action', action: 'speaker' },
  },
  video: {
    next: { shot: 'action', action: 'action', voiceover: 'action', screen: 'action', audio: 'action', transition: 'shot' },
    empty: { shot: 'action', action: 'voiceover', voiceover: 'screen', screen: 'shot', audio: 'action', transition: 'shot' },
  },
  game: {
    next: { scene: 'action', action: 'action', character: 'dialogue', dialogue: 'action', choice: 'outcome', outcome: 'choice', audio: 'action' },
    empty: { scene: 'action', action: 'character', character: 'choice', dialogue: 'action', choice: 'action', outcome: 'action', audio: 'action' },
  },
  freeform: {
    next: { scene: 'action', line: 'line' },
    empty: {},
  },
}

const capitalKinds: Kind[] = ['act', 'scene', 'character', 'speaker', 'transition', 'segment', 'shot']
export const usesCapitals = (format: Format, kind: Kind) => format !== 'freeform' && capitalKinds.includes(kind)

export function nextKind(kind: Kind, kinds: Kind[], format: Format): Kind {
  if (isListKind(kind)) return kind
  const next = flows[format].next[kind]
  return next && kinds.includes(next) ? next : plainKind(kinds)
}

/** Returns nothing when an empty line should simply be followed by another one. */
export function emptyKind(kind: Kind, kinds: Kind[], format: Format): Kind | undefined {
  const next = flows[format].empty[kind]
  return next && next !== kind && kinds.includes(next) ? next : undefined
}

export function cycleKind(kind: Kind, kinds: Kind[], direction: 1 | -1): Kind {
  const choices = kinds.filter(item => !isListKind(item))
  if (!choices.length) return kind
  const current = choices.findIndex(item => item === kind)
  return choices[((current < 0 ? (direction > 0 ? -1 : 0) : current) + direction + choices.length) % choices.length]
}

const sceneStart = /^(?:int|ext|est|i\/e|int\.?\/ext|ext\.?\/int)\.(?:\s|$)/i
type Status = { edited: boolean }
const flowKey = new PluginKey<Status>('typingFlow')
/** Editors where Escape was just pressed, so the next Tab should move focus out of the script. */
const leaving = new WeakSet<EditorView>()
export const isLeaving = (view: EditorView) => leaving.has(view)
const isHistory = (transaction: Transaction) => !!transaction.getMeta('history$')

function finishLine(state: EditorState, node: PMNode, position: number, format: Format) {
  const kind = node.attrs.kind as Kind
  const { tr } = state
  if (usesCapitals(format, kind)) {
    const pieces: { from: number; node: PMNode }[] = []
    node.forEach((child, offset) => { if (child.isText && child.text !== child.text!.toUpperCase()) pieces.push({ from: position + 1 + offset, node: child }) })
    for (const { from, node: child } of pieces.reverse()) tr.replaceWith(from, from + child.nodeSize, state.schema.text(child.text!.toUpperCase(), child.marks))
  }
  const text = node.textContent
  if (kind === 'parenthetical' && text.trim()) {
    if (!text.trimEnd().endsWith(')')) tr.insertText(')', position + node.nodeSize - 1)
    if (!text.trimStart().startsWith('(')) tr.insertText('(', position + 1)
  }
  return tr.docChanged ? tr.setMeta(flowKey, { edited: false }) : undefined
}

export const TypingFlow = Extension.create<{ kinds: Kind[]; format: Format }>({
  name: 'typingFlow',
  priority: 500,
  addOptions() { return { kinds: ['action'], format: 'freeform' } },
  addProseMirrorPlugins() {
    const { kinds, format } = this.options
    let view: EditorView | undefined
    return [new Plugin<Status>({
      key: flowKey,
      state: {
        init: () => ({ edited: false }),
        apply(transaction, previous, old, next) {
          const marked: Status | undefined = transaction.getMeta(flowKey)
          if (marked) return marked
          if (transaction.docChanged) return isHistory(transaction) ? { edited: false } : { edited: true }
          return old.selection.$head.sameParent(next.selection.$head) ? previous : { edited: false }
        },
      },
      view: editorView => {
        view = editorView
        return { destroy() { view = undefined } }
      },
      // Capitals are shown by CSS while typing and written into the text once the line is left,
      // because rewriting text under the caret breaks phone keyboards.
      appendTransaction(transactions, old, state) {
        if (view?.composing || transactions.some(isHistory)) return
        const { $head } = old.selection
        if (!$head.depth || !(flowKey.getState(old)?.edited || transactions.some(item => item.docChanged))) return
        let position = $head.before()
        for (const transaction of transactions) {
          const result = transaction.mapping.mapResult(position, 1)
          if (result.deletedAfter) return
          position = result.pos
        }
        const { $head: current } = state.selection
        if (current.depth && current.before() === position) return
        const node = state.doc.nodeAt(position)
        return node?.type.name === 'scriptBlock' ? finishLine(state, node, position, format) : undefined
      },
      props: {
        handleKeyDown(editorView, event) {
          if (event.key === 'Escape') leaving.add(editorView)
          else if (event.key !== 'Tab' && event.key !== 'Shift') leaving.delete(editorView)
          return false
        },
        handleDOMEvents: { focus(editorView) { leaving.delete(editorView); return false } },
        handleTextInput(editorView, from, to, text) {
          const { state } = editorView
          const $from = state.doc.resolve(from)
          if (!$from.depth || !$from.sameParent(state.doc.resolve(to))) return false
          const { parent, parentOffset } = $from
          const kind = parent.attrs.kind as Kind
          if (kind === 'parenthetical' && text === ')' && from === to && parent.textBetween(parentOffset, parent.content.size) === ')') {
            editorView.dispatch(state.tr.setSelection(TextSelection.create(state.doc, from + 1)))
            return true
          }
          if (kind === 'dialogue' && text === '(' && !parent.content.size && kinds.includes('parenthetical')) {
            const tr = closeHistory(state.tr).setNodeMarkup($from.before(), undefined, { ...parent.attrs, kind: 'parenthetical' }).insertText('()', from)
            editorView.dispatch(tr.setSelection(TextSelection.create(tr.doc, from + 1)))
            return true
          }
          if (kind !== 'action' || !isScreenplay(format) || !kinds.includes('scene') || isInTable(state)) return false
          const after = parent.textBetween(0, parentOffset, '', '\n') + text
          if (sceneStart.test(parent.textContent) || !sceneStart.test(after)) return false
          // Two steps, so one Undo keeps the words and returns the line to action.
          editorView.dispatch(state.tr.insertText(text, from, to))
          editorView.dispatch(closeHistory(editorView.state.tr).setNodeMarkup($from.before(), undefined, { ...parent.attrs, kind: 'scene' }))
          return true
        },
      },
    })]
  },
})
