import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Mark, type Node as PMNode } from '@tiptap/pm/model'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import { blockNodes, editorBlocks } from './editor'
import { newId, plainKind, textFormats, type Block, type DocumentTab, type Draft, type Kind, type ScriptComment } from './model'
import type { PageSetup } from './page'
import type { MarkedRange } from './pluginMarks'
import type { Action, Issue, ScriptView } from './pluginRuntime'

export function readView(editor: Editor, draft: Draft, tab: DocumentTab, page: PageSetup): ScriptView {
  const { doc, selection } = editor.state
  const { $from, $to } = selection
  const place = ($position: typeof $from) => ({ block: Math.min($position.index(0), doc.childCount - 1), offset: $position.depth === 1 ? $position.parentOffset : 0 })
  return { draft, tab, page, blocks: editorBlocks(editor), current: place($from).block,
    selection: { text: selection.empty ? '' : doc.textBetween(selection.from, selection.to, '\n', '\n'), from: place($from), to: place($to) } }
}

function blockStarts(doc: PMNode) {
  const starts: number[] = []
  doc.forEach((_, offset) => { starts.push(offset) })
  return starts
}

/** Turns check results into places in the script, leaving out any that no longer exist. */
export function issueRange(doc: PMNode, { block, from, to, message }: Issue): MarkedRange | undefined {
  if (block >= doc.childCount) return
  const start = blockStarts(doc)[block]
  const node = doc.child(block)
  if (!node.isTextblock) return { from: start, to: start + node.nodeSize, message, node: true }
  const first = Math.min(from ?? 0, node.content.size)
  const last = Math.min(to ?? node.content.size, node.content.size)
  return last > first ? { from: start + 1 + first, to: start + 1 + last, message } : undefined
}

function inline(tr: Transaction, text: string, marks: readonly Mark[]) {
  const { schema } = tr.doc.type
  return text.split('\n').flatMap((line, index) => [...(index ? [schema.nodes.hardBreak.create()] : []), ...(line ? [schema.text(line, marks)] : [])])
}

function replaceText(tr: Transaction, from: number, to: number, text: string) {
  const pieces: { from: number; to: number; marks: readonly Mark[] }[] = []
  let plain = !text.includes('\n')
  tr.doc.nodesBetween(from, to, (node, position) => {
    if (node.isText) pieces.push({ from: Math.max(from, position), to: Math.min(to, position + node.nodeSize), marks: node.marks })
    else if (node.isInline) plain = false
  })
  if (plain && pieces.length > 1 && text.length === to - from) {
    // Same length, such as a change of capitals: every letter keeps its own formatting.
    for (const piece of pieces.reverse()) tr.replaceWith(piece.from, piece.to, inline(tr, text.slice(piece.from - from, piece.to - from), piece.marks))
    return
  }
  const $from = tr.doc.resolve(from)
  const marks = to > from ? $from.nodeAfter?.marks ?? $from.marks() : $from.marks()
  const content = inline(tr, text, marks)
  if (content.length) tr.replaceWith(from, to, content)
  else tr.delete(from, to)
}

type ScriptAction = Extract<Action, { type: 'insert' | 'replaceSelection' | 'replaceText' | 'setKind' | 'style' | 'replaceBlocks' }>
type Comment = Extract<Action, { type: 'comment' }>
const isProjectAction = (action: Action) => ['addTab', 'renameTab', 'setPage', 'setTitlePage', 'setSceneNumbers'].includes(action.type)

/**
 * Applies everything a command asked for as one step that one Undo reverses. Positions all refer to the
 * script as the plugin saw it, so each is carried through the changes made before it.
 * Returns the comments to save, with the blocks that now hold their anchors.
 */
export function applyScript(editor: Editor, view: ScriptView, actions: Action[], commentRoom: number): { changed: boolean; comments: ScriptComment[]; blocks?: Block[] } {
  const { kinds } = view.draft.template
  const { doc, schema, selection } = editor.state
  const edits = actions.filter((action): action is ScriptAction => action.type !== 'comment' && !isProjectAction(action))
  const notes = actions.filter((action): action is Comment => action.type === 'comment')
  const starts = blockStarts(doc)
  const tr = closeHistory(editor.state.tr)
  const ends = (index: number) => index < doc.childCount ? starts[index] : doc.content.size
  const removed = new Set<number>()
  const texts = new Map<number, [number, number][]>()
  let cursor: number | undefined
  let spare: { step: number; position: number } | undefined

  for (const action of edits) if (action.type === 'replaceBlocks') {
    if (action.at + action.count > doc.childCount) throw new Error('The plugin tried to change blocks that don’t exist.')
    for (let index = action.at; index < action.at + action.count; index++) {
      if (removed.has(index)) throw new Error('The plugin replaced the same block twice.')
      removed.add(index)
    }
  }
  function textBlock(index: number) {
    const node = index < doc.childCount ? doc.child(index) : undefined
    if (!node) throw new Error('The plugin tried to change a block that doesn’t exist.')
    if (!node.isTextblock) throw new Error('Tables, images and dual dialogue can only be replaced or removed as a whole.')
    if (removed.has(index)) throw new Error('The plugin changed a block it also replaced.')
    return node
  }
  function range(index: number, from: number | undefined, to: number | undefined): [number, number] {
    const { size } = textBlock(index).content
    const ends: [number, number] = [from ?? 0, to ?? size]
    if (ends[0] > ends[1] || ends[1] > size) throw new Error('The plugin used a position outside its block.')
    return ends
  }
  function claim(index: number, [from, to]: [number, number]) {
    const taken = texts.get(index) ?? []
    if (taken.some(([start, end]) => from < end && to > start)) throw new Error('The plugin changed the same text twice.')
    texts.set(index, [...taken, [from, to]])
  }
  function place(position: number, end: number): [number, number] {
    const from = tr.mapping.map(position, 1)
    return [from, Math.max(from, tr.mapping.map(end, -1))]
  }
  const around = (start: number, [from, to]: [number, number]): [number, number] => [tr.mapping.map(start + 1 + from, -1), tr.mapping.map(start + 1 + to, 1)]

  for (const action of edits) {
    switch (action.type) {
      case 'insert': {
        const at = action.at ?? view.current + 1
        if (at > doc.childCount) throw new Error('The plugin tried to insert past the end of the script.')
        if (!action.blocks.length) break
        const position = tr.mapping.map(ends(at), 1)
        tr.insert(position, Fragment.fromArray(blockNodes(schema, action.blocks)))
        if (action.at === undefined) cursor = tr.steps.length
        break
      }
      case 'replaceBlocks': {
        const [from, to] = place(ends(action.at), ends(action.at + action.count))
        const nodes = blockNodes(schema, action.blocks)
        if (nodes.length) tr.replaceWith(from, to, nodes)
        else if (to - from === tr.doc.content.size) {
          // A script always keeps one line to write on. It goes again if anything else is added.
          tr.replaceWith(from, to, blockNodes(schema, [{ kind: plainKind(kinds), text: '' }]))
          spare = { step: tr.steps.length, position: from }
        } else if (to > from) tr.delete(from, to)
        break
      }
      case 'replaceSelection': {
        const { $from, $to } = selection
        if (!$from.parent.isTextblock || !$from.sameParent($to)) throw new Error('Select text within a single script element for this command.')
        if ($from.depth === 1) {
          textBlock($from.index(0))
          claim($from.index(0), [$from.parentOffset, $to.parentOffset])
        }
        replaceText(tr, ...place(selection.from, selection.to), action.text)
        break
      }
      case 'replaceText': {
        const [from, to] = range(action.block, action.from, action.to)
        claim(action.block, [from, to])
        replaceText(tr, ...place(starts[action.block] + 1 + from, starts[action.block] + 1 + to), action.text)
        break
      }
      case 'setKind': {
        textBlock(action.block)
        const position = tr.mapping.map(starts[action.block] + 1, 1) - 1
        tr.setNodeMarkup(position, undefined, { ...tr.doc.nodeAt(position)!.attrs, kind: action.kind, checked: false })
        break
      }
      case 'style': {
        const [from, to] = around(starts[action.block], range(action.block, action.from, action.to))
        const { color, link } = action.marks
        for (const format of textFormats) {
          if (action.marks[format] === true) tr.addMark(from, to, schema.marks[format].create())
          else if (action.marks[format] === false) tr.removeMark(from, to, schema.marks[format])
        }
        if (color !== undefined) {
          // Font and size live on the same mark as color, so each stretch keeps its own.
          const pieces: { from: number; to: number; attrs: Record<string, unknown> }[] = []
          tr.doc.nodesBetween(from, to, (node, position) => {
            if (node.isText) pieces.push({ from: Math.max(from, position), to: Math.min(to, position + node.nodeSize), attrs: node.marks.find(mark => mark.type.name === 'ink')?.attrs ?? {} })
          })
          for (const piece of pieces) tr.addMark(piece.from, piece.to, schema.marks.ink.create({ ...piece.attrs, color }))
        }
        if (link) tr.addMark(from, to, schema.marks.scriptLink.create({ href: link }))
        else if (link === null) tr.removeMark(from, to, schema.marks.scriptLink)
        if (Object.keys(action.paragraph).length) {
          const position = tr.mapping.map(starts[action.block] + 1, 1) - 1
          tr.setNodeMarkup(position, undefined, { ...tr.doc.nodeAt(position)!.attrs, ...action.paragraph })
        }
      }
    }
  }
  if (spare && tr.doc.childCount > 1) {
    const position = tr.mapping.slice(spare.step).map(spare.position, 1)
    const node = tr.doc.nodeAt(position)
    if (node?.isTextblock && !node.content.size) tr.delete(position, position + node.nodeSize)
  }
  if (cursor !== undefined) {
    const step = tr.mapping.maps[cursor - 1]
    let position = 0
    step.forEach((_, __, start) => { position = start })
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(tr.mapping.slice(cursor).map(position, 1) + 1, tr.doc.content.size))))
  }
  // Found before anything is applied, so a mistake in a comment can't leave half a change behind.
  const anchors = notes.map(note => {
    const ends = range(note.block, note.from, note.to)
    return { range: around(starts[note.block], ends), comment: { id: newId(), body: note.text, createdAt: Date.now(),
      quote: doc.child(note.block).textBetween(...ends, '', '\n').slice(0, 400) } }
  })
  if (anchors.length > commentRoom) throw new Error('This would go over the limit of 500 comments in a tab.')

  const changed = tr.docChanged
  if (changed) {
    const before = editor.state.doc
    editor.view.dispatch(tr.scrollIntoView())
    if (editor.state.doc !== before) editor.view.dispatch(closeHistory(editor.state.tr))
  }
  if (!anchors.length) return { changed, comments: [] }
  const marks = editor.state.tr
  for (const { range: [from, to], comment } of anchors) {
    if (to > from && to <= marks.doc.content.size) marks.addMark(from, to, schema.marks.commentAnchor.create({ id: comment.id }))
  }
  editor.view.dispatch(marks.setMeta('addToHistory', false).setMeta('preventUpdate', true))
  return { changed, comments: anchors.map(anchor => anchor.comment), blocks: editorBlocks(editor) }
}

/** Works out every change outside the script's text, so it can be saved in one go. */
export function projectChanges(draft: Draft, actions: Action[], limit: number): { tabs?: DocumentTab[]; details?: Partial<Draft> } {
  let { tabs } = draft
  let details: Partial<Draft> | undefined
  const { kinds } = draft.template
  for (const action of actions) {
    if (action.type === 'addTab') {
      if (tabs.length >= limit) throw new Error(`A project holds up to ${limit} tabs.`)
      tabs = [...tabs, { id: newId(), name: action.name, parentId: null, blocks: action.blocks.length ? action.blocks : [{ kind: plainKind(kinds) as Kind, text: '' }] }]
    } else if (action.type === 'renameTab') {
      if (!tabs.some(tab => tab.id === action.id)) throw new Error('The plugin tried to rename a tab that doesn’t exist.')
      tabs = tabs.map(tab => tab.id === action.id ? { ...tab, name: action.name } : tab)
    } else if (action.type === 'setPage') details = { ...details, page: action.page }
    else if (action.type === 'setTitlePage') details = { ...details, titlePage: action.titlePage }
    else if (action.type === 'setSceneNumbers') details = { ...details, sceneNumbers: action.value }
  }
  return { ...(tabs === draft.tabs ? {} : { tabs }), ...(details ? { details } : {}) }
}
