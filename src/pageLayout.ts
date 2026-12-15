import { Extension, type Editor } from '@tiptap/core'
import { DOMSerializer, type Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { TableMap } from '@tiptap/pm/tables'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Format, Kind } from './model'
import { isScreenplay, pageGap, pixels, textHeight, textWidth, type PageSetup } from './page'
import { sceneLabels } from './sceneNumbers'
import { continuedSpeakers, paginate, speakerAt, type Item, type Line, type PageBreak } from './pagination'

export type Layout = {
  breaks: PageBreak[]; speakers: string[]; continued: Set<number>; sceneNumbers: Map<number, string>;
  before: number[]; after: number[];
}
export type LayoutOptions = { page: PageSetup; format: Format; sceneNumbers: boolean }

const layoutKey = new PluginKey<DecorationSet>('pageLayout')

export const PageLayout = Extension.create({
  name: 'pageLayout',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: layoutKey,
      state: {
        init: () => DecorationSet.empty,
        apply(transaction, previous) {
          const next: DecorationSet | undefined = transaction.getMeta(layoutKey)
          return next ?? (transaction.docChanged ? previous.map(transaction.mapping, transaction.doc) : previous)
        },
      },
      props: { decorations: state => layoutKey.getState(state) },
    })]
  },
})

const lineHeight = 16
const kindOf = (node: PMNode): Kind => node.type.name === 'scriptImage' ? 'image' : node.type.name === 'scriptTable' ? 'table' : node.type.name === 'scriptDual' ? 'dual' : node.attrs.kind

/* Measuring happens in a hidden copy at true size, so zoom and narrow windows never move a page break. */
type Measure = { height: number; before: number; after: number; lines?: Line[] }
let cache = new WeakMap<PMNode, Measure>()
let cacheKey = ''
let fontsLoaded = 0
const imageSizes = new Map<string, { width: number; height: number } | null>()
const listeners = new Set<() => void>()

function layoutChanged() { listeners.forEach(listener => listener()) }
document.fonts.addEventListener('loadingdone', () => { fontsLoaded++; layoutChanged() })
export function onLayoutInvalidated(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function imageHeight(src: string, page: PageSetup) {
  const known = imageSizes.get(src)
  if (known === undefined) {
    imageSizes.set(src, null)
    const image = new Image()
    image.onload = () => {
      imageSizes.set(src, { width: image.naturalWidth, height: image.naturalHeight })
      cacheKey = ''
      layoutChanged()
    }
    image.src = src
  }
  if (!known) return 0
  return known.height * Math.min(1, textWidth(page) / known.width, Math.min(530, textHeight(page)) / known.height)
}

function measuringStage(options: LayoutOptions) {
  const stage = document.createElement('div')
  stage.className = `page-measure format-${options.format}`
  stage.setAttribute('aria-hidden', 'true')
  stage.style.width = `${textWidth(options.page)}px`
  stage.style.setProperty('--page-text', `${textHeight(options.page)}px`)
  const content = document.createElement('div')
  content.className = 'script-content'
  // Keeps the first measured block from matching :first-child, which drops its top margin.
  content.append(document.createElement('div'))
  stage.append(content)
  document.body.append(stage)
  return { stage, content }
}

function render(node: PMNode) {
  const element = DOMSerializer.fromSchema(node.type.schema).serializeNode(node) as HTMLElement
  // The editor shows a trailing line break as an empty line, which plain HTML would hide.
  const finish = (block: PMNode, part: Element) => {
    if (block.lastChild?.type.name === 'hardBreak') (part.querySelector('.checklist-content') ?? part).append(document.createElement('br'))
  }
  if (node.isTextblock || node.isAtom) { finish(node, element); return element }
  const parts = element.querySelectorAll('.script-block')
  let index = 0
  node.descendants(block => {
    if (block.isTextblock) finish(block, parts[index++])
    return !block.isTextblock
  })
  return element
}

/** Where each row starts, leaving out rows a merged cell reaches into. */
function measureRows(node: PMNode, element: HTMLElement): Line[] {
  const top = element.getBoundingClientRect().top
  const { map, width } = TableMap.get(node)
  const { rows } = element as HTMLTableElement
  const lines: Line[] = [{ offset: 0, top: 0 }]
  node.forEach((_, offset, row) => {
    const joined = Array.from({ length: width }, (_, column) => map[row * width + column] === map[(row - 1) * width + column]).some(Boolean)
    if (row && !joined) lines.push({ offset, top: rows[row].getBoundingClientRect().top - top })
  })
  return lines
}

function measureLines(element: HTMLElement): Line[] {
  const root = element.querySelector<HTMLElement>('.checklist-content') ?? element
  const pieces: { node: Node; start: number; end: number }[] = []
  let total = 0
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    const size = node instanceof globalThis.Text ? node.length : node.nodeName === 'BR' ? 1 : 0
    if (size) pieces.push({ node, start: total, end: total += size })
  }
  const range = document.createRange()
  const pieceAt = (offset: number) => {
    let low = 0
    let high = pieces.length - 1
    while (low < high) {
      const middle = (low + high) >> 1
      if (pieces[middle].end <= offset) low = middle + 1
      else high = middle
    }
    return pieces[low]
  }
  const box = (offset: number) => {
    const piece = pieceAt(offset)
    if (!(piece.node instanceof globalThis.Text)) return (piece.node as Element).getBoundingClientRect()
    range.setStart(piece.node, offset - piece.start)
    range.setEnd(piece.node, offset - piece.start + 1)
    return range.getClientRects()[0] ?? range.getBoundingClientRect()
  }
  const starts: number[] = []
  let start = 0
  while (start < total) {
    const line = box(start)
    const limit = line.top + line.height
    const below = (offset: number) => { const { top, height } = box(offset); return top + height / 2 > limit }
    let low = start
    let step = 32
    while (low + step < total && !below(low + step)) { low += step; step *= 2 }
    let high = Math.min(total, low + step)
    while (high - low > 1) {
      const middle = (low + high) >> 1
      if (below(middle)) high = middle
      else low = middle
    }
    if (high >= total || !below(high)) break
    starts.push(high)
    start = high
  }
  // An empty block-level marker at each line start reports exactly where a page gap would divide the text.
  const markers = [...starts].reverse().map(offset => {
    const piece = pieceAt(offset)
    const marker = document.createElement('span')
    marker.style.display = 'block'
    const target = piece.node instanceof globalThis.Text && offset > piece.start ? piece.node.splitText(offset - piece.start) : piece.node
    target.parentNode?.insertBefore(marker, target)
    piece.end = offset
    return { offset, marker }
  }).reverse()
  const top = element.getBoundingClientRect().top
  return [{ offset: 0, top: 0 }, ...markers.map(({ offset, marker }) => ({ offset, top: marker.getBoundingClientRect().top - top }))]
}

function measure(nodes: PMNode[], options: LayoutOptions): Item[] {
  const key = [options.format, textWidth(options.page), textHeight(options.page), fontsLoaded].join(':')
  if (key !== cacheKey) { cache = new WeakMap(); cacheKey = key }
  const missing = nodes.filter(node => !cache.has(node))
  if (missing.length) {
    const { stage, content } = measuringStage(options)
    const elements = missing.map(render)
    content.append(...elements)
    missing.forEach((node, index) => {
      const style = getComputedStyle(elements[index])
      const image = kindOf(node) === 'image'
      cache.set(node, {
        height: image ? imageHeight(node.attrs.src, options.page) : elements[index].getBoundingClientRect().height,
        before: parseFloat(style.marginTop) || 0, after: parseFloat(style.marginBottom) || 0,
      })
    })
    stage.remove()
  }
  return nodes.map(node => {
    const size = cache.get(node)!
    const kind = kindOf(node)
    return { kind, height: size.height, before: size.before, after: size.after, ...(kind === 'image' || kind === 'dual' ? {} : { lines: () => {
      if (!size.lines) {
        const { stage, content } = measuringStage(options)
        const element = render(node)
        content.append(element)
        size.lines = kind === 'table' ? measureRows(node, element) : measureLines(element)
        stage.remove()
      }
      return size.lines
    } }) }
  })
}

export function layoutDocument(doc: PMNode, options: LayoutOptions): Layout {
  const nodes: PMNode[] = []
  doc.forEach(node => { nodes.push(node) })
  const items = measure(nodes, options)
  if (items.length) items[0].before = 0
  const screenplay = isScreenplay(options.format)
  const blocks = nodes.map(node => ({ kind: kindOf(node), text: node.textContent, sceneNumber: node.attrs.sceneNumber ?? undefined }))
  const breaks = paginate(items, textHeight(options.page), screenplay ? lineHeight : 0)
  const sceneNumbers = options.sceneNumbers ? sceneLabels(blocks) : new Map<number, string>()
  return {
    breaks, sceneNumbers, speakers: breaks.map(item => item.speech ? speakerAt(blocks, item.index) : ''),
    continued: screenplay ? continuedSpeakers(blocks) : new Set(),
    before: items.map(item => item.before), after: items.map(item => item.after),
  }
}

const continuedLabel = "(CONT'D)"

function rowGapElement(height: number, columns: number) {
  const row = document.createElement('tr')
  const cell = row.insertCell()
  row.className = 'page-gap'
  row.contentEditable = 'false'
  cell.colSpan = columns
  cell.style.height = `${height}px`
  return row
}

function pageGapElement(height: number, inside: boolean, more: boolean, speaker: string) {
  const gap = document.createElement(inside ? 'span' : 'div')
  gap.className = `page-gap ${inside ? 'inside' : ''}`
  gap.contentEditable = 'false'
  // A gap can come out negative between blocks with very large spacing. A margin can absorb that; a height can't.
  gap.style.height = `${Math.max(1, height)}px`
  if (height < 1) gap.style.marginBottom = `${height - 1}px`
  for (const [show, name, text] of [[more, 'page-more', '(MORE)'], [!!speaker, 'page-continued', `${speaker} ${continuedLabel}`]] as const) {
    if (!show) continue
    const label = document.createElement('span')
    label.className = name
    label.textContent = text
    gap.append(label)
  }
  return gap
}

function continuedElement() {
  const label = document.createElement('span')
  label.className = 'continued-speaker'
  label.contentEditable = 'false'
  label.textContent = ` ${continuedLabel}`
  return label
}

/** Shows a layout in the editor and returns the document position where each new page starts. */
export function showLayout(editor: Editor, layout: Layout, page: PageSetup, paged: boolean) {
  const { doc } = editor.state
  const starts: number[] = []
  const offsets: number[] = []
  doc.forEach((_, offset) => { offsets.push(offset) })
  const decorations: Decoration[] = []
  layout.breaks.forEach((item, order) => {
    const inside = item.offset > 0
    const position = offsets[item.index] + (inside ? 1 + item.offset : 0)
    starts.push(inside ? position : position + 1)
    if (!paged) return
    const speaker = layout.speakers[order]
    const spacing = inside ? 0 : layout.after[item.index - 1] + layout.before[item.index]
    const height = item.rest + (page.margins.bottom + page.margins.top) * pixels + pageGap + (item.speech ? lineHeight : 0) - spacing
    const block = doc.child(item.index)
    const columns = inside && block.type.name === 'scriptTable' ? TableMap.get(block).width : 0
    decorations.push(Decoration.widget(position, () => columns ? rowGapElement(height, columns) : pageGapElement(height, inside, item.more, speaker), {
      side: -1, marks: [], ignoreSelection: true, key: ['gap', height.toFixed(2), columns, inside, item.more, speaker].join(':'),
    }))
  })
  for (const index of layout.continued) {
    const node = doc.child(index)
    decorations.push(Decoration.widget(offsets[index] + node.nodeSize - 1, continuedElement, { side: 1, marks: [], ignoreSelection: true, key: 'continued' }))
  }
  for (const [index, number] of layout.sceneNumbers) {
    decorations.push(Decoration.node(offsets[index], offsets[index] + doc.child(index).nodeSize, { 'data-scene-number': number }, { key: `scene:${number}` }))
  }
  // Most edits move no page break, so most need no redraw.
  const signature = (items: Decoration[]) => items.map(({ from, to, spec }) => `${from}-${to}-${spec.key}`).sort().join('|')
  if (signature(decorations) !== signature(layoutKey.getState(editor.state)?.find() ?? [])) {
    editor.view.dispatch(editor.state.tr.setMeta(layoutKey, DecorationSet.create(doc, decorations)).setMeta('addToHistory', false))
  }
  return starts
}

/** Builds the HTML of each page from the same layout the editor shows. */
export function pageMarkup(doc: PMNode, layout: Layout): string[] {
  const pages: HTMLElement[][] = [[]]
  const numbers = [0]
  let listNumber = 0
  let order = 0
  doc.forEach((node, _, index) => {
    listNumber = node.attrs.kind === 'numbered' ? listNumber + 1 : 0
    const add = (from: number, to?: number) => {
      const element = render(from || to !== undefined ? node.cut(from, to) : node)
      if (!from && layout.sceneNumbers.has(index)) element.setAttribute('data-scene-number', layout.sceneNumbers.get(index)!)
      if (from) element.classList.add('carried')
      if (!from && layout.continued.has(index)) element.append(continuedElement())
      const page = pages[pages.length - 1]
      if (!page.some(item => item.classList.contains('script-block')) && listNumber) numbers[numbers.length - 1] = listNumber - 1
      page.push(element)
    }
    let from = 0
    while (layout.breaks[order]?.index === index) {
      const item = layout.breaks[order]
      if (item.offset) add(from, item.offset)
      from = item.offset
      for (const [show, name, text, onNew] of [[item.more, 'page-more', '(MORE)', false], [!!layout.speakers[order], 'page-continued', `${layout.speakers[order]} ${continuedLabel}`, true]] as const) {
        if (onNew) { pages.push([]); numbers.push(0) }
        if (!show) continue
        const label = document.createElement('div')
        label.className = name
        label.textContent = text
        pages[pages.length - 1].push(label)
      }
      order++
    }
    add(from)
  })
  return pages.map((elements, index) => {
    const content = document.createElement('div')
    content.className = 'script-content'
    if (numbers[index]) content.style.counterReset = `script-list ${numbers[index]}`
    content.append(...elements)
    return content.outerHTML
  })
}
