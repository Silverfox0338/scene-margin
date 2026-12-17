import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { linkChoice } from './branches'
import { blockJSON } from './editor'
import { isSceneId, newId, type Block } from './model'

/**
 * Changes the dialog graph makes to the script. Each is one step that Undo reverses, made in the script's own
 * editor, so the text, the outline, playtest and the graph all follow. They leave focus where it is, so the
 * writer can keep working in the graph.
 */

const blockStart = (doc: PMNode, index: number) => { let position = 0; for (let i = 0; i < index; i++) position += doc.child(i).nodeSize; return position }

/** Where a scene's blocks end: the next heading's index, or the end of the tab. -1 is the part before the first heading. */
export function sceneEnd(doc: PMNode, scene: number) {
  let end = scene + 1
  while (end < doc.childCount && doc.child(end).attrs.kind !== 'scene') end++
  return end
}

function change(editor: Editor, run: (tr: Transaction) => boolean) {
  const tr = editor.state.tr
  closeHistory(tr)
  if (!run(tr) || !tr.docChanged) return false
  editor.view.dispatch(tr)
  editor.view.dispatch(closeHistory(editor.state.tr))
  return true
}

const node = (tr: Transaction, block: Block) => tr.doc.type.schema.nodeFromJSON(blockJSON(block))

/** Adds a choice at the end of a scene that leads to another scene. Returns the new choice's block index. */
export function addLinkedChoice(editor: Editor, from: number, to: number, text = '') {
  let added = -1
  change(editor, tr => {
    const at = sceneEnd(tr.doc, from)
    tr.insert(blockStart(tr.doc, at), node(tr, { kind: 'choice', text }))
    added = at
    const scene = to >= at ? to + 1 : to
    return linkChoice(tr, blockStart(tr.doc, at), blockStart(tr.doc, scene))
  })
  return added
}

/**
 * Adds a scene at the end of the tab, ready for a character to speak, and, when from is given, a choice in that
 * scene leading to it. Returns the new heading's block index and the new choice's, if any.
 */
export function addScene(editor: Editor, title: string, from?: number) {
  const result = { scene: -1, choice: -1 }
  change(editor, tr => {
    const sceneId = newId()
    const end = tr.doc.childCount
    // An empty action line at the end is filled rather than left behind the new scene. Other lines, such as a
    // choice just added and not named yet, stay.
    const last = tr.doc.child(end - 1)
    const replace = end > 1 && !last.textContent && last.type.name === 'scriptBlock' && last.attrs.kind === 'action'
    const at = replace ? end - 1 : end
    const blocks = [node(tr, { kind: 'scene', text: title, sceneId }), node(tr, { kind: 'character', text: '' }), node(tr, { kind: 'dialogue', text: '' })]
    tr.replaceWith(blockStart(tr.doc, at), replace ? tr.doc.content.size : blockStart(tr.doc, at), blocks)
    result.scene = at
    if (from === undefined) return true
    const choiceAt = sceneEnd(tr.doc, from)
    tr.insert(blockStart(tr.doc, choiceAt), node(tr, { kind: 'choice', text: '' }))
    result.choice = choiceAt
    if (choiceAt <= result.scene) result.scene++
    return linkChoice(tr, blockStart(tr.doc, choiceAt), blockStart(tr.doc, result.scene))
  })
  return result
}

/** Points a choice to a scene, or to nothing so the scene reads on. */
export function relink(editor: Editor, choice: number, scene: number | null) {
  return change(editor, tr => linkChoice(tr, blockStart(tr.doc, choice), scene === null ? null : blockStart(tr.doc, scene)))
}

/** Replaces a line's text, keeping what kind of line it is. */
export function setLineText(editor: Editor, index: number, text: string) {
  return change(editor, tr => {
    if (index < 0 || index >= tr.doc.childCount) return false
    const block = tr.doc.child(index)
    if (block.type.name !== 'scriptBlock' || block.textContent === text) return false
    const start = blockStart(tr.doc, index) + 1
    tr.replaceWith(start, start + block.content.size, text ? tr.doc.type.schema.text(text) : [])
    return true
  })
}

/** Adds lines after a block, such as a cue and its speech. Returns the first new line's block index. */
export function insertLines(editor: Editor, after: number, blocks: Block[]) {
  change(editor, tr => {
    tr.insert(blockStart(tr.doc, after + 1), blocks.map(block => node(tr, block)))
    return true
  })
  return after + 1
}

/** Removes lines from start up to end. */
export function removeLines(editor: Editor, start: number, end = start + 1) {
  return change(editor, tr => {
    if (start < 0 || end > tr.doc.childCount || start >= end || (start === 0 && end === tr.doc.childCount)) return false
    tr.delete(blockStart(tr.doc, start), blockStart(tr.doc, end))
    return true
  })
}

/** The scene's ID, giving the heading one if it has none yet, so the graph can remember where it was put. */
export function ensureSceneId(editor: Editor, scene: number) {
  const block = editor.state.doc.maybeChild(scene)
  if (block?.attrs.kind !== 'scene') return undefined
  if (isSceneId(block.attrs.sceneId)) return block.attrs.sceneId as string
  const id = newId()
  const tr = editor.state.tr.setNodeAttribute(blockStart(editor.state.doc, scene), 'sceneId', id)
  tr.setMeta('addToHistory', false)
  editor.view.dispatch(tr)
  return id
}
