import { Node, type Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Node as PMNode, type ResolvedPos } from '@tiptap/pm/model'
import { Plugin, TextSelection, type Transaction } from '@tiptap/pm/state'
import { speechKinds, type Kind } from './model'

/** Two speeches side by side. Each side holds ordinary script paragraphs. */
export const ScriptDual = Node.create({
  name: 'scriptDual',
  content: 'dualSide dualSide',
  isolating: true,
  defining: true,
  // Ahead of the script paragraph's catch-all rule for div.
  parseHTML() { return [{ tag: 'div[data-dual-dialogue]', priority: 60 }] },
  renderHTML() { return ['div', { class: 'dual-dialogue', 'data-dual-dialogue': '' }, 0] },
  addProseMirrorPlugins() {
    return [new Plugin({
      appendTransaction(transactions, _, state) {
        if (!transactions.some(item => item.docChanged) || transactions.some(item => item.getMeta('history$'))) return
        // There always has to be somewhere to write after the last pair.
        if (state.doc.lastChild?.type.name !== 'scriptDual') return
        return state.tr.insert(state.doc.content.size, state.schema.nodes.scriptBlock.create())
      },
    })]
  },
})

export const DualSide = Node.create({
  name: 'dualSide',
  content: 'scriptBlock+',
  isolating: true,
  parseHTML() { return [{ tag: 'div[data-dual-side]', priority: 60 }] },
  renderHTML() { return ['div', { class: 'dual-side', 'data-dual-side': '' }, 0] },
})

/** The depth of the pair that holds a position, or 0 outside one. */
export function dualDepth($pos: ResolvedPos) {
  for (let depth = $pos.depth; depth > 0; depth--) if ($pos.node(depth).type.name === 'scriptDual') return depth
  return 0
}

const isSpeech = (node: PMNode | null | undefined) => node?.type.name === 'scriptBlock' && speechKinds.includes(node.attrs.kind)

/** The child indexes [from, to) of the speech, a character name and what follows it, that holds a top-level block. */
function speechAt(doc: PMNode, index: number) {
  if (!isSpeech(doc.maybeChild(index))) return
  let from = index
  while (from > 0 && doc.child(from).attrs.kind !== 'character' && isSpeech(doc.child(from - 1))) from--
  if (doc.child(from).attrs.kind !== 'character') return
  let to = index + 1
  while (to < doc.childCount && isSpeech(doc.child(to)) && doc.child(to).attrs.kind !== 'character') to++
  return { from, to }
}

/** The speech at the cursor and the one after it, or the one before when nothing follows. */
function pairAt(doc: PMNode, index: number) {
  const current = speechAt(doc, index)
  if (!current) return
  const next = speechAt(doc, current.to)
  if (next) return [current, next] as const
  const previous = current.from > 0 ? speechAt(doc, current.from - 1) : undefined
  if (previous) return [previous, current] as const
}

/** 'split' inside a pair, 'pair' where two speeches can be put side by side, otherwise nothing. */
export function dualState({ state }: Editor): 'split' | 'pair' | undefined {
  const { $from } = state.selection
  if (dualDepth($from)) return 'split'
  if ($from.depth === 1 && pairAt(state.doc, $from.index(0))) return 'pair'
}

const offsets = (doc: PMNode) => {
  const starts: number[] = []
  doc.forEach((_, offset) => { starts.push(offset) })
  return starts
}

function dispatch(editor: Editor, build: (tr: Transaction) => boolean) {
  editor.commands.focus(undefined, { scrollIntoView: false })
  const tr = editor.state.tr
  if (!build(tr)) return false
  closeHistory(tr)
  editor.view.dispatch(tr.scrollIntoView())
  editor.view.dispatch(closeHistory(editor.state.tr))
  return true
}

/** Puts the speech at the cursor side by side with its neighbour, or splits the pair the cursor is in. One undo step. */
export function toggleDual(editor: Editor) {
  const { doc, selection } = editor.state
  const { $from, from } = selection
  const depth = dualDepth($from)
  const { scriptDual, dualSide } = editor.schema.nodes
  if (depth) {
    const pair = $from.node(depth)
    const start = $from.before(depth)
    const right = $from.index(depth) === 1
    return dispatch(editor, tr => {
      tr.replaceWith(start, start + pair.nodeSize, Fragment.from(pair.child(0).content).append(pair.child(1).content))
      // The left side's content moves back by the pair's and side's opening tokens; the right side's by two more.
      tr.setSelection(TextSelection.create(tr.doc, from - (right ? 4 : 2)))
      return true
    })
  }
  if ($from.depth !== 1) return false
  const pair = pairAt(doc, $from.index(0))
  if (!pair) return false
  const [left, right] = pair
  const starts = offsets(doc)
  const blocks = (range: { from: number; to: number }) => Array.from({ length: range.to - range.from }, (_, step) => doc.child(range.from + step))
  const start = starts[left.from]
  const end = right.to < doc.childCount ? starts[right.to] : doc.content.size
  const inRight = $from.index(0) >= right.from
  return dispatch(editor, tr => {
    tr.replaceWith(start, end, scriptDual.create(null, [dualSide.create(null, blocks(left)), dualSide.create(null, blocks(right))]))
    tr.setSelection(TextSelection.create(tr.doc, from + (inRight ? 4 : 2)))
    return true
  })
}

/** Adds an empty pair after the block at the cursor and puts the cursor on the first character name. */
export function insertDual(editor: Editor) {
  const { scriptDual, dualSide, scriptBlock } = editor.schema.nodes
  // Enter after the name brings the dialogue, as it does anywhere else.
  const side = () => dualSide.create(null, scriptBlock.create({ kind: 'character' }))
  return dispatch(editor, tr => {
    const { $to } = tr.selection
    const after = $to.depth ? $to.after(1) : $to.pos
    const follows = tr.doc.resolve(after).nodeAfter?.type === scriptBlock
    tr.insert(after, Fragment.fromArray([scriptDual.create(null, [side(), side()]), ...(follows ? [] : [scriptBlock.create()])]))
    tr.setSelection(TextSelection.create(tr.doc, after + 3))
    return true
  })
}

/**
 * Enter at the end of a speech inside a pair moves on instead of starting a new line:
 * from the left speech to the right one, and from the right one out of the pair.
 * An empty line is dropped on the way, so Enter on it never leaves a blank behind.
 */
export function leaveSide(editor: Editor, drop: boolean, after: Kind) {
  return editor.chain().command(({ tr }) => {
    const { $from } = tr.selection
    const depth = dualDepth($from)
    if (!depth) return false
    const pairStart = $from.before(depth)
    const fromLeft = $from.index(depth) === 0
    const side = $from.node(depth + 1)
    if (drop && side.childCount > 1) tr.delete($from.before(depth + 2), $from.after(depth + 2))
    const pair = tr.doc.nodeAt(pairStart)!
    if (fromLeft) {
      const right = pairStart + 1 + pair.child(0).nodeSize
      tr.setSelection(TextSelection.create(tr.doc, right + 1 + pair.child(1).child(0).nodeSize - 1))
      return true
    }
    const end = pairStart + pair.nodeSize
    const next = tr.doc.resolve(end).nodeAfter
    if (next?.type.name === 'scriptBlock' && !next.content.size) tr.setNodeMarkup(end, undefined, { kind: after })
    else tr.insert(end, tr.doc.type.schema.nodes.scriptBlock.create({ kind: after }))
    tr.setSelection(TextSelection.create(tr.doc, end + 1))
    return true
  }).scrollIntoView().run()
}
