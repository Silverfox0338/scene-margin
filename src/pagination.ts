import type { Kind } from './model'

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
  const breaks: PageBreak[] = []
  const bottoms: number[] = []
  let first = 0
  let start = 0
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
  return breaks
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
