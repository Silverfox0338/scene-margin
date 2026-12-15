import type { Block, ScriptTable } from './model'

/** Cells as single lines, for places that can't show a grid. Empty rows are skipped. */
export function tableLines({ rows }: ScriptTable, separator = ' | ') {
  return rows.map(cells => cells.map(cell => cell.blocks.map(block => block.text).join(' ').replace(/\s+/g, ' ').trim()))
    .filter(cells => cells.some(Boolean)).map(cells => cells.join(separator))
}

/** Dual dialogue comes out one speaker after the other. */
export const plainText = (block: Block): string => block.table ? tableLines(block.table, '\t').join('\n')
  : block.dual ? block.dual.map(side => side.map(plainText).join('\n')).join('\n\n') : block.text

export function validWidths(value: unknown): value is number[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 100 && value.every(width => typeof width === 'number' && width > 0 && width <= 1)
    && Math.abs(value.reduce((sum, width) => sum + width, 0) - 1) < .01
}
