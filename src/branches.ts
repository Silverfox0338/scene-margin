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

/** A choice in a scene, and the scene heading it leads to: a block index, null when it leads nowhere, or undefined when its scene is gone. */
export type ChoiceFlow = { index: number; block: Block; to: number | null | undefined; never: boolean }
/** How a scene runs. start is its heading's block index, or -1 for the part before the first heading. */
export type SceneFlow = { start: number; end: number; choices: ChoiceFlow[];
  /** The next scene's heading when the scene carries on into it, or null when it doesn't or there is none. */
  readsOn: number | null }

/**
 * Each scene of a tab and where it can go. never holds the choices, by block index, that can never show: they lead
 * nowhere and don't let a scene read on. The part before the first heading starts the script, so it's always there.
 */
export function sceneFlows(blocks: Block[], never: Set<number> = new Set()): SceneFlow[] {
  const ids = new Map<string, number>()
  blocks.forEach((block, index) => { if (block.kind === 'scene' && block.sceneId) ids.set(block.sceneId, index) })
  const starts = [-1, ...blocks.flatMap((block, index) => block.kind === 'scene' ? [index] : [])]
  return starts.map((start, order) => {
    const end = starts[order + 1] ?? blocks.length
    const choices = blocks.slice(start + 1, end).flatMap((block, offset): ChoiceFlow[] => block.kind !== 'choice' ? [] : [{
      index: start + 1 + offset, block, never: never.has(start + 1 + offset), to: block.target ? ids.get(block.target) : null }])
    const shown = choices.filter(choice => !choice.never)
    const carries = !choices.length || shown.some(choice => choice.to === null)
    return { start, end, choices, readsOn: carries && order + 1 < starts.length ? starts[order + 1] : null }
  })
}

/** The scene headings, by block index, that a player can reach from the start (-1 stands for the opening part). */
export function reachedScenes(flows: SceneFlow[]) {
  const leads = new Map(flows.map(flow => [flow.start, [
    ...flow.choices.flatMap(choice => !choice.never && typeof choice.to === 'number' ? [choice.to] : []),
    ...(flow.readsOn === null ? [] : [flow.readsOn])]]))
  const reached = new Set([-1])
  const queue = [-1]
  while (queue.length) for (const next of leads.get(queue.shift()!) ?? []) if (!reached.has(next)) { reached.add(next); queue.push(next) }
  return reached
}

export function branchReport(blocks: Block[], never: Set<number> = new Set()): BranchReport {
  const flows = sceneFlows(blocks, never)
  const broken = new Map<number, number>()
  const missing = new Set<number>()
  const stuck = new Set<number>()
  let links = 0
  for (const flow of flows) {
    const shown = flow.choices.filter(choice => !choice.never)
    if (flow.choices.length && !shown.length && flow.start >= 0) stuck.add(flow.start)
    for (const choice of shown) {
      if (choice.to === undefined) { missing.add(choice.index); if (flow.start >= 0) broken.set(flow.start, (broken.get(flow.start) ?? 0) + 1) }
      else if (choice.to !== null) links++
    }
  }
  const reached = reachedScenes(flows)
  return { unreachable: new Set(flows.flatMap(flow => flow.start >= 0 && !reached.has(flow.start) ? [flow.start] : [])), broken, links, missing, stuck }
}

/** Blocks for a file format with no links: each choice that leads to a scene names it after its text. */
export function writeLinks(blocks: Block[]): Block[] {
  const titles = sceneTitles(blocks)
  return blocks.map(block => {
    const title = block.kind === 'choice' && block.target ? titles.get(block.target) : undefined
    return title ? { ...block, text: `${block.text.trimEnd()} → ${title}` } : block
  })
}

/**
 * Points the choice at choicePos to the scene heading at scenePos, giving the scene an ID if it has none yet.
 * Only attributes change, so revision mode doesn't count a link as changed text.
 */
export function linkChoice(tr: Transaction, choicePos: number, scenePos: number | null) {
  const choice = tr.doc.nodeAt(choicePos)
  if (choice?.attrs.kind !== 'choice') return false
  if (scenePos === null) { tr.setNodeAttribute(choicePos, 'target', null); return true }
  const scene = tr.doc.nodeAt(scenePos)
  if (scene?.attrs.kind !== 'scene') return false
  let id: string = scene.attrs.sceneId
  if (!isSceneId(id)) {
    id = newId()
    tr.setNodeAttribute(scenePos, 'sceneId', id)
  }
  tr.setNodeAttribute(choicePos, 'target', id)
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
