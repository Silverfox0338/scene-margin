import type { Format } from './model'

// All page measurements are inches. CSS defines an inch as 96 pixels, on screen and in print.
export const pixels = 96
export const pageGap = 24

export type Margins = { top: number; right: number; bottom: number; left: number }
export type PageSetup = { width: number; height: number; margins: Margins; header: string; pageNumbers: boolean }
export type TitlePage = { title: string; credit: string; author: string; source: string; date: string; contact: string }
export type Side = keyof Margins

export const sides: Side[] = ['top', 'bottom', 'left', 'right']
export const paperSizes = {
  letter: { label: 'Letter (8.5 × 11 in)', width: 8.5, height: 11 },
  a4: { label: 'A4 (210 × 297 mm)', width: 210 / 25.4, height: 297 / 25.4 },
  legal: { label: 'Legal (8.5 × 14 in)', width: 8.5, height: 14 },
  a5: { label: 'A5 (148 × 210 mm)', width: 148 / 25.4, height: 210 / 25.4 },
} as const
export type PaperSize = keyof typeof paperSizes

const smallestPage = 3
const largestPage = 24
const smallestMargin = .25
const smallestText = 2

export const isScreenplay = (format: Format) => format === 'film' || format === 'tv'

export function formatPage(format: Format): PageSetup {
  const left = isScreenplay(format) ? 1.5 : 1
  return { width: 8.5, height: 11, margins: { top: 1, right: 1, bottom: 1, left }, header: '', pageNumbers: true }
}

export function paperSize({ width, height }: PageSetup): PaperSize | 'custom' {
  const [short, long] = [Math.min(width, height), Math.max(width, height)]
  return (Object.keys(paperSizes) as PaperSize[]).find(name => Math.abs(paperSizes[name].width - short) < .01 && Math.abs(paperSizes[name].height - long) < .01) ?? 'custom'
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/** The widest a margin can be while leaving room to write. */
export function marginLimit({ width, height, margins }: PageSetup, side: Side) {
  const opposite = { top: margins.bottom, bottom: margins.top, left: margins.right, right: margins.left }[side]
  return Math.max(smallestMargin, (side === 'left' || side === 'right' ? width : height) - opposite - smallestText)
}

export function setMargin(page: PageSetup, side: Side, value: number): PageSetup {
  return { ...page, margins: { ...page.margins, [side]: clamp(value, smallestMargin, marginLimit(page, side)) } }
}

export function resizePage(page: PageSetup, width: number, height: number): PageSetup {
  const next = { ...page, width: clamp(width, smallestPage, largestPage), height: clamp(height, smallestPage, largestPage) }
  // Shrink margins in proportion when the new page would leave too little text area.
  const fit = (first: number, second: number, length: number) => {
    const scale = Math.min(1, (length - smallestText) / (first + second))
    return [Math.max(smallestMargin, first * scale), Math.max(smallestMargin, second * scale)]
  }
  const [left, right] = fit(page.margins.left, page.margins.right, next.width)
  const [top, bottom] = fit(page.margins.top, page.margins.bottom, next.height)
  return { ...next, margins: { top, right, bottom, left } }
}

export const textWidth = ({ width, margins }: PageSetup) => (width - margins.left - margins.right) * pixels
export const textHeight = ({ height, margins }: PageSetup) => (height - margins.top - margins.bottom) * pixels

function fields(value: unknown) {
  if (typeof value !== 'object' || !value || Array.isArray(value)) throw new Error('The page setup could not be read.')
  return value as Record<string, unknown>
}

export function parsePage(value: unknown): PageSetup {
  const { width, height, margins, header, pageNumbers } = fields(value)
  const edges = fields(margins)
  const number = (item: unknown) => {
    if (typeof item !== 'number' || !Number.isFinite(item)) throw new Error('The page setup could not be read.')
    return item
  }
  if (typeof header !== 'string' || header.length > 120 || typeof pageNumbers !== 'boolean') throw new Error('The page setup could not be read.')
  const read = { width: number(width), height: number(height), header, pageNumbers,
    margins: { top: number(edges.top), right: number(edges.right), bottom: number(edges.bottom), left: number(edges.left) } }
  return resizePage(read, read.width, read.height)
}

export const titleFields: (keyof TitlePage)[] = ['title', 'credit', 'author', 'source', 'date', 'contact']

export function parseTitlePage(value: unknown): TitlePage {
  const raw = fields(value)
  return Object.fromEntries(titleFields.map(key => {
    const text = raw[key]
    if (typeof text !== 'string' || text.length > 600) throw new Error('The title page could not be read.')
    return [key, text]
  })) as TitlePage
}

const defaultKey = 'scenemargin-default-page'

export function savedPage(format: Format): PageSetup {
  try {
    const saved = localStorage.getItem(defaultKey)
    if (saved) return { ...parsePage(JSON.parse(saved)), header: '' }
  } catch { /* An unreadable default falls back to the format's own page. */ }
  return formatPage(format)
}

export function savePageDefault(page: PageSetup) {
  try { localStorage.setItem(defaultKey, JSON.stringify(page)) } catch { return false }
  return true
}
