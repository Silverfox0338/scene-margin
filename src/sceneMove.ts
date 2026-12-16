import { outlineKinds, type Block, type Kind } from './model'

/**
 * Moving scenes from the outline. A heading carries everything up to the next heading of the same or a higher
 * level, so an act takes its scenes with it and a scene takes its action and dialogue.
 */

/** Acts hold scenes. Every other outline heading is one level down. */
export const headingLevel = (kind: Kind) => kind === 'act' ? 0 : 1

/** The headings the outline lists, by block index. */
export function headingIndexes(blocks: Pick<Block, 'kind' | 'text'>[]) {
  return blocks.flatMap((block, index) => outlineKinds.includes(block.kind) && block.text.trim() ? [index] : [])
}

/** Where the part that starts at a heading ends, for a heading of the given level. */
export function sectionEnd(blocks: Pick<Block, 'kind' | 'text'>[], index: number, level = headingLevel(blocks[index].kind)) {
  return headingIndexes(blocks).find(other => other > index && headingLevel(blocks[other].kind) <= level) ?? blocks.length
}

/** The heading a moved part of this level lands beside: the act around a scene when an act is moving. */
function container(blocks: Pick<Block, 'kind' | 'text'>[], index: number, level: number) {
  return headingIndexes(blocks).filter(other => other <= index && headingLevel(blocks[other].kind) <= level).at(-1) ?? index
}

/** The block index a part dropped on a heading moves to: before it, or after it. */
export function dropTarget(blocks: Pick<Block, 'kind' | 'text'>[], moving: number, onto: number, after: boolean) {
  const level = headingLevel(blocks[moving].kind)
  const near = container(blocks, onto, level)
  return after ? sectionEnd(blocks, near, level) : near
}

/** The block index a part moves to one step up or down, or undefined at the start or end. */
export function stepTarget(blocks: Pick<Block, 'kind' | 'text'>[], moving: number, direction: -1 | 1) {
  const level = headingLevel(blocks[moving].kind)
  const peers = headingIndexes(blocks).filter(index => headingLevel(blocks[index].kind) <= level)
  if (direction < 0) return peers.filter(index => index < moving).at(-1)
  const next = sectionEnd(blocks, moving, level)
  return next < blocks.length ? sectionEnd(blocks, next, level) : undefined
}

/** Whether moving the part at this heading to the target changes anything. */
export const movesSomewhere = (blocks: Pick<Block, 'kind' | 'text'>[], moving: number, target: number) =>
  target < moving || target > sectionEnd(blocks, moving)
