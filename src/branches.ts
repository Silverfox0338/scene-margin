import type { Node as PMNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { isSceneId, newId, type Block } from './model'

/**
 * Branching in game scripts. A choice can lead to a scene heading in the same tab. Each scene runs until the next
 * heading, then carries on into it unless every choice in the scene leads somewhere else. So a scene with no
 * choices, or a choice whose result is written right below it, reads straight on, as a script always has.
 */

/** What a choice shows for the scene it leads to, and what exports write after its text. */
export const sceneTitle = (text: string) => text.trim() || 'Untitled scene'
export const missingScene = 'Missing scene'

/** The text of each linkable scene heading in a tab, by its ID. */
export function sceneTitles(blocks: Block[]): Map<string, string> {
  const titles = new Map<string, string>()
  for (const block of blocks) if (block.kind === 'scene' && block.sceneId) titles.set(block.sceneId, sceneTitle(block.text))
  return titles
}

export type BranchReport = {
  /** Scene headings, by block index, that no choice and no scene before them leads to. */
  unreachable: Set<number>;
  /** For each scene, by block index, how many of its choices lead to a scene that is gone. */
  broken: Map<number, number>;
  /** Choices that lead to a scene that is there. */
  links: number;
  /** Choices, by block index, that lead to a scene that is gone. */
  missing: Set<number>;
  /** Scenes, by block index, with choices none of which can ever show, so a player would be stuck. */
  stuck: Set<number>;
}

/** never holds the choices, by block index, that can never show: they lead nowhere and don't let a scene read on. */
export function branchReport(blocks: Block[], never: Set<number> = new Set()): BranchReport {
  const ids = new Map<string, number>()
  blocks.forEach((block, index) => { if (block.kind === 'scene' && block.sceneId) ids.set(block.sceneId, index) })
  // The part before the first heading starts the script, so it counts as a scene that is always reached.
  const starts = [-1, ...blocks.flatMap((block, index) => block.kind === 'scene' ? [index] : [])]
  const leads = new Map<number, number[]>()
  const broken = new Map<number, number>()
  const missing = new Set<number>()
  const stuck = new Set<number>()
  let links = 0
  starts.forEach((start, order) => {
    const end = starts[order + 1] ?? blocks.length
    const all = blocks.slice(start + 1, end).flatMap((block, offset) => block.kind === 'choice' ? [{ block, index: start + 1 + offset }] : [])
    const choices = all.filter(choice => !never.has(choice.index))
    if (all.length && !choices.length && start >= 0) stuck.add(start)
    const next: number[] = []
    let readsOn = !all.length
    for (const { block: choice, index } of choices) {
      if (!choice.target) { readsOn = true; continue }
      const found = ids.get(choice.target)
      if (found === undefined) { missing.add(index); if (start >= 0) broken.set(start, (broken.get(start) ?? 0) + 1); continue }
      links++
      next.push(found)
    }
    if (readsOn && order + 1 < starts.length) next.push(starts[order + 1])
    leads.set(start, next)
  })
  const reached = new Set([-1])
  const queue = [-1]
  while (queue.length) for (const next of leads.get(queue.shift()!) ?? []) if (!reached.has(next)) { reached.add(next); queue.push(next) }
  return { unreachable: new Set(starts.filter(start => start >= 0 && !reached.has(start))), broken, links, missing, stuck }
}

/** Blocks for a file format with no links: each choice that leads to a scene names it after its text. */
export function writeLinks(blocks: Block[]): Block[] {
  const titles = sceneTitles(blocks)
  return blocks.map(block => {
    const title = block.kind === 'choice' && block.target ? titles.get(block.target) : undefined
    return title ? { ...block, text: `${block.text.trimEnd()} → ${title}` } : block
  })
}

/** Points the choice at choicePos to the scene heading at scenePos, giving the scene an ID if it has none yet. */
export function linkChoice(tr: Transaction, choicePos: number, scenePos: number | null) {
  const choice = tr.doc.nodeAt(choicePos)
  if (choice?.attrs.kind !== 'choice') return false
  if (scenePos === null) { tr.setNodeMarkup(choicePos, undefined, { ...choice.attrs, target: null }); return true }
  const scene = tr.doc.nodeAt(scenePos)
  if (scene?.attrs.kind !== 'scene') return false
  let id: string = scene.attrs.sceneId
  if (!isSceneId(id)) {
    id = newId()
    tr.setNodeMarkup(scenePos, undefined, { ...scene.attrs, sceneId: id })
  }
  tr.setNodeMarkup(choicePos, undefined, { ...tr.doc.nodeAt(choicePos)!.attrs, target: id })
  return true
}

/** The scene headings of a script document, with where each starts. */
export function docScenes(doc: PMNode) {
  const scenes: { pos: number; index: number; id: string | null; text: string }[] = []
  doc.forEach((node, pos, index) => {
    if (node.type.name === 'scriptBlock' && node.attrs.kind === 'scene') scenes.push({ pos, index, id: isSceneId(node.attrs.sceneId) ? node.attrs.sceneId : null, text: node.textContent })
  })
  return scenes
}
