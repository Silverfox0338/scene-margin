import { reachedScenes, sceneFlows, sceneTitle } from './branches'
import { cueKinds, cueName } from './characters'
import type { Block } from './model'
import { impossibleChoices, possibleValues } from './paths'
import { playerText } from './playtest'
import { findLogic, variableMap, type GameVariable } from './variables'

/**
 * The dialog graph: a map of a game script's scenes and the choices between them, read from the script itself.
 * Nothing here is stored. The script stays the one source, so the graph always agrees with playtest and the path checks.
 */

export type GraphNode = {
  /** The heading's block index, or -1 for the lines before the first heading. */
  index: number; title: string; sceneId?: string;
  /** Who speaks in the scene, by the name in their cues, in the order they first speak. */
  speakers: string[];
  /** Lines in the scene other than its heading, its choices and the cues that name who speaks. */
  lines: number;
  choices: number;
  /** Variables the scene's choices and outcomes change. */
  changes: string[];
  unreachable: boolean;
  /** Every choice here has a condition that can never hold. */
  stuck: boolean;
  /** Choices here that lead to a scene that's gone. */
  broken: number;
}

export type GraphEdge = {
  id: string; from: number; to: number;
  /** The choice's block index, or null when the scene carries on into the next one. */
  choice: number | null;
  /** The choice as the player sees it, without its condition and changes. */
  label: string;
  /** The condition as written, such as [if gold >= 5]. */
  condition?: string;
  /** Why the condition can never hold, when it can't. */
  never?: string;
}

export type DialogGraph = { nodes: GraphNode[]; edges: GraphEdge[];
  /** Choices, by block index, whose scene is gone, with the scene they're in. They have no arrow to draw. */
  missing: { choice: number; from: number; label: string }[] }

export const openingTitle = 'Start'

export function buildGraph(blocks: Block[], projectBlocks: Block[] = blocks, variables: GameVariable[] = []): DialogGraph {
  const known = variableMap(variables)
  const impossible = variables.length ? impossibleChoices(blocks, possibleValues(projectBlocks, variables), variables) : new Map<number, string>()
  const flows = sceneFlows(blocks, new Set(impossible.keys()))
  const reached = reachedScenes(flows)
  const nodes: GraphNode[] = []
  const edges: GraphEdge[] = []
  const missing: DialogGraph['missing'] = []
  for (const flow of flows) {
    const inside = blocks.slice(flow.start + 1, flow.end)
    const speakers: string[] = []
    const changes = new Set<string>()
    let lines = 0
    for (const block of inside) {
      if (cueKinds.includes(block.kind)) {
        const { name } = cueName(block.text)
        const upper = name.toUpperCase()
        if (upper && !speakers.includes(upper)) speakers.push(upper)
      }
      if (block.kind !== 'choice' && !cueKinds.includes(block.kind) && block.text.trim()) lines++
      for (const logic of findLogic(block.text, block.kind, known)) if (logic.change) changes.add(logic.change.name)
    }
    const heading = flow.start >= 0 ? blocks[flow.start] : undefined
    const shown = flow.choices.filter(choice => !choice.never)
    nodes.push({
      index: flow.start, title: heading ? sceneTitle(heading.text) : openingTitle, ...(heading?.sceneId ? { sceneId: heading.sceneId } : {}),
      speakers, lines, choices: flow.choices.length, changes: [...changes],
      unreachable: flow.start >= 0 && !reached.has(flow.start),
      stuck: flow.start >= 0 && flow.choices.length > 0 && !shown.length,
      broken: shown.filter(choice => choice.to === undefined).length,
    })
    for (const choice of flow.choices) {
      const label = playerText(choice.block.text, 'choice') || 'Untitled choice'
      if (choice.to === undefined) { missing.push({ choice: choice.index, from: flow.start, label }); continue }
      if (choice.to === null) continue
      const condition = findLogic(choice.block.text, 'choice', known).find(item => item.kind === 'condition')
      const conditionText = condition ? choice.block.text.slice(condition.from, condition.to) : undefined
      edges.push({ id: `choice:${choice.index}`, from: flow.start, to: choice.to, choice: choice.index, label,
        ...(conditionText ? { condition: conditionText } : {}), ...(impossible.has(choice.index) ? { never: impossible.get(choice.index) } : {}) })
    }
    if (flow.readsOn !== null) edges.push({ id: `read:${flow.start}`, from: flow.start, to: flow.readsOn, choice: null, label: '' })
  }
  return { nodes, edges, missing }
}

export type Point = { x: number; y: number }
/** The key a scene's hand-placed position is kept under. */
export const layoutKey = (node: GraphNode) => node.index < 0 ? 'start' : node.sceneId
export const nodeWidth = 220
export const nodeHeight = 96
const columnGap = 110
const rowGap = 36

/**
 * Places scenes in columns by how many steps they are from the start, each column in script order, so the story
 * reads left to right. Scenes no path reaches go in a last column of their own. positions, by scene ID, win over
 * the layout, so a scene placed by hand stays where it was put.
 */
export function layoutGraph(graph: DialogGraph, positions: Record<string, Point> = {}): Map<number, Point> {
  const depth = new Map<number, number>()
  const outgoing = new Map<number, number[]>()
  for (const edge of graph.edges) outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge.to])
  const first = graph.nodes[0]?.index
  if (first !== undefined) {
    depth.set(first, 0)
    const queue = [first]
    while (queue.length) {
      const at = queue.shift()!
      for (const next of outgoing.get(at) ?? []) if (!depth.has(next)) { depth.set(next, depth.get(at)! + 1); queue.push(next) }
    }
  }
  const deepest = Math.max(0, ...depth.values())
  const columns = new Map<number, number[]>()
  for (const node of graph.nodes) {
    const column = depth.get(node.index) ?? deepest + 1
    columns.set(column, [...(columns.get(column) ?? []), node.index])
  }
  const placed = new Map<number, Point>()
  for (const [column, indexes] of columns) indexes.forEach((index, row) => placed.set(index, { x: column * (nodeWidth + columnGap), y: row * (nodeHeight + rowGap) }))
  for (const node of graph.nodes) {
    const key = layoutKey(node)
    if (key && positions[key]) placed.set(node.index, positions[key])
  }
  return placed
}
