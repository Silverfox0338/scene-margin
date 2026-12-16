import type { Kind } from './model'
import { nextLetter } from './sceneNumbers'

export type Line = { offset: number; top: number }
export type Item = {
  kind: Kind; height: number; before: number; after: number;
  /** Where each visual line starts, read only when a block reaches the end of a page. */
  lines?: () => Line[];
}
export type PageBreak = {
  /** The block that starts the new page, and how far into its text the page starts. */
  index: number; offset: number;
  /** Unused height at the bottom of the page that just ended. */
  rest: number;
  /** Speech carried over the break. */
  speech: boolean; more: boolean;
}

const keepWithNext = new Set<Kind>(['scene', 'act', 'segment', 'shot', 'section', 'title', 'character', 'speaker', 'parenthetical'])
const speechKinds = new Set<Kind>(['dialogue', 'parenthetical'])
const leastLines = 2

function splitAt(item: Item, from: number, room: number, alone: boolean): Line | undefined {
  if (!item.lines || (keepWithNext.has(item.kind) && !alone)) return
  const lines = item.lines()
  const first = lines.findIndex(line => line.top >= from - .5)
  // Tables divide between any two rows.
  const usual = item.kind === 'table' ? 1 : leastLines
  const pick = (least: number) => {
    for (let index = lines.length - least; index >= first + least; index--) {
      if (lines[index].top - from <= room + .5) return lines[index]
    }
  }
  return pick(usual) ?? (alone ? pick(1) : undefined)
}

/**
 * Divides blocks into pages. `marks` reserves a line for (MORE) and the repeated
 * character name whenever dialogue crosses a page.
 */
export function paginate(items: Item[], height: number, marks: number): PageBreak[] {
  return fill(items, height, marks, 0).breaks
}

/** Pages for blocks that start at the top of a page, `start` down from it. `end` is where the last block ends. */
function fill(items: Item[], height: number, marks: number, top: number): { breaks: PageBreak[]; end: number } {
  const breaks: PageBreak[] = []
  const bottoms: number[] = []
  let first = 0
  let start = top
  let index = 0
  while (index < items.length) {
    const item = items[index]
    const speech = marks > 0 && item.kind === 'dialogue'
    let alone = index === first
    let from = 0
    let top = alone ? start : bottoms[index - 1] + Math.max(items[index - 1].after, item.before)
    let moved = false
    while (top + item.height - from > height + .5) {
      const line = splitAt(item, from, height - top - (speech ? marks : 0), alone)
      if (line) {
        breaks.push({ index, offset: line.offset, rest: height - top - line.top + from, speech, more: speech })
        from = line.top
        top = speech ? marks : 0
        alone = true
        first = index
        continue
      }
      if (alone) break
      // Carry headings and character names along with the block they introduce.
      let target = index
      while (target - 1 > first && keepWithNext.has(items[target - 1].kind)) target--
      if (target - 1 === first && keepWithNext.has(items[first].kind)) target = index
      const bottom = bottoms[target - 1]
      const carried = marks > 0 && speechKinds.has(items[target].kind) && speechKinds.has(items[target - 1].kind)
      breaks.push({ index: target, offset: 0, rest: height - bottom, speech: carried, more: carried && bottom + marks <= height + .5 })
      index = target
      first = target
      start = carried ? marks : 0
      moved = true
      break
    }
    if (moved) continue
    bottoms[index] = top + item.height - from
    index++
  }
  return { breaks, end: items.length ? bottoms[items.length - 1] : top }
}

/** Where a locked page starts: in a block, how far into its text, and its label. */
export type Lock = { index: number; offset: number; label: string }

/** The part of a block from one text offset up to another, as an item of its own. */
function part(item: Item, from: number, to?: number): Item {
  if (!from && to === undefined) return item
  const lines = item.lines?.() ?? [{ offset: 0, top: 0 }]
  const top = lines.find(line => line.offset === from)?.top ?? 0
  const bottom = to === undefined ? item.height : lines.find(line => line.offset === to)?.top ?? item.height
  return { ...item, height: bottom - top, before: from ? 0 : item.before, after: to === undefined ? item.after : 0,
    lines: () => lines.filter(line => line.offset >= from && (to === undefined || line.offset < to)).map(line => ({ offset: line.offset, top: line.top - top })) }
}

/**
 * A locked page can only start where a block or a line starts. Text written before it in the same block may have moved
 * its lines, so it starts at the first line from its old place on, or at the next block.
 */
export function placeLocks(items: Item[], locks: Lock[]): Lock[] {
  const placed = locks.flatMap(lock => {
    if (lock.index >= items.length || (!lock.index && !lock.offset)) return []
    if (!lock.offset) return [lock]
    const line = items[lock.index].lines?.().find(item => item.offset >= lock.offset && item.offset > 0)
    if (line) return [{ ...lock, offset: line.offset }]
    return lock.index + 1 < items.length ? [{ ...lock, index: lock.index + 1, offset: 0 }] : []
  }).sort((a, b) => a.index - b.index || a.offset - b.offset)
  return placed.filter((lock, order) => !order || lock.index !== placed[order - 1].index || lock.offset !== placed[order - 1].offset)
}

/**
 * Divides blocks into pages that begin where locked pages begin. A locked page that grows runs onto A pages (12A, 12B),
 * one that shrinks stays short, and one whose first block is gone joins the page before it (12-13).
 * Returns each page break and the label of every page.
 */
export function paginateLocked(items: Item[], height: number, marks: number, locks: Lock[], locked: string[]): { breaks: PageBreak[]; labels: string[] } {
  const starts = [{ index: 0, offset: 0, label: locked[0] ?? '1' }, ...placeLocks(items, locks)]
  const present = new Set(starts.map(start => start.label))
  const breaks: PageBreak[] = []
  const labels: string[] = []
  starts.forEach((start, order) => {
    const next = starts[order + 1]
    const last = next ? next.offset ? next.index : next.index - 1 : items.length - 1
    const section: Item[] = []
    for (let index = start.index; index <= last; index++) {
      section.push(part(items[index], index === start.index ? start.offset : 0, next?.offset && index === next.index ? next.offset : undefined))
    }
    if (section.length) section[0] = { ...section[0], before: 0 }
    const speech = marks > 0 && start.offset > 0 && items[start.index].kind === 'dialogue'
    const carried = marks > 0 && !start.offset && start.index > 0 && speechKinds.has(items[start.index].kind) && speechKinds.has(items[start.index - 1].kind)
    const { breaks: inside, end } = fill(section, height, marks, speech || carried ? marks : 0)
    breaks.push(...inside.map(item => ({ ...item, index: item.index + start.index })))
    // Locked pages missing after this one are printed as part of it.
    const position = locked.indexOf(start.label)
    let gone = ''
    for (let following = position + 1; position >= 0 && following < locked.length && !present.has(locked[following]); following++) gone = locked[following]
    labels.push(gone ? `${start.label}-${gone}` : start.label)
    let extra = start.label
    inside.forEach(() => labels.push(extra = nextLetter(extra)))
    if (!next) return
    const splits = next.offset > 0 && items[next.index].kind === 'dialogue' && marks > 0
    const joins = marks > 0 && !next.offset && next.index > 0 && speechKinds.has(items[next.index].kind) && speechKinds.has(items[next.index - 1].kind)
    breaks.push({ index: next.index, offset: next.offset, rest: height - end, speech: splits || joins, more: splits || (joins && end + marks <= height + .5) })
  })
  return { breaks, labels }
}

export const withoutContinued = (name: string) => name.replace(/\s*\(CONT(?:['’]?D|INUED)?\.?\)\s*$/i, '').trim()

export function speakerAt(blocks: { kind: Kind; text: string }[], index: number) {
  for (let position = index; position >= 0; position--) {
    if (blocks[position].kind === 'character') return withoutContinued(blocks[position].text).toUpperCase()
    if (!speechKinds.has(blocks[position].kind)) return ''
  }
  return ''
}

/** Characters who speak again in the same scene after something interrupts them. */
export function continuedSpeakers(blocks: { kind: Kind; text: string }[]) {
  const continued = new Set<number>()
  let previous = ''
  blocks.forEach(({ kind, text }, index) => {
    // Speakers in a pair talk at once, so neither one continues from the other.
    if (kind === 'scene' || kind === 'act' || kind === 'dual') previous = ''
    if (kind !== 'character') return
    const name = withoutContinued(text).toUpperCase()
    if (name && name === previous && name === text.trim().toUpperCase()) continued.add(index)
    previous = name
  })
  return continued
}
