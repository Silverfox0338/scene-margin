import { strFromU8, unzipSync } from 'fflate'
import { createDraft, freeformTemplate, isAlignment, mainTab, normalizeColor, type Block, type Kind, type TableCell, type TextFormat, type TextSpan } from './model'
import { validWidths } from './tableModel'

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const supportedParts = new Set(['word/document.xml', 'word/styles.xml', 'word/numbering.xml'])
const partLimit = 12_000_000

function children(element: Element | undefined, tag: string) {
  return Array.from(element?.children ?? []).filter(child => child.namespaceURI === word && child.localName === tag)
}
function child(element: Element | undefined, tag: string) { return children(element, tag)[0] }
function attr(element: Element | undefined, name = 'val') { return element?.getAttributeNS(word, name) ?? undefined }
function all(element: Document | Element | undefined, tag: string) { return Array.from(element?.getElementsByTagNameNS(word, tag) ?? []) }
/** Direct children, looking through the wrappers Word puts around form fields and tracked changes. */
function unwrapped(element: Element, tag: string): Element[] {
  return Array.from(element.children).flatMap(item => item.localName === tag ? [item] : ['sdt', 'sdtContent', 'ins', 'customXml'].includes(item.localName) ? unwrapped(item, tag) : [])
}
function property(layers: (Element | undefined)[], key: string) { return layers.map(layer => child(layer, key)).find(Boolean) }
function present(element?: Element) { return !!element && !['0', 'false', 'off', 'none'].includes(attr(element) ?? '') }
function ink(value?: string) { return normalizeColor(value ? '#' + value : undefined) }

function xml(bytes?: Uint8Array) {
  if (!bytes) return
  const content = strFromU8(bytes)
  if (/<!DOCTYPE/i.test(content)) throw new Error('The Word file contains unsupported XML.')
  const parsed = new DOMParser().parseFromString(content, 'application/xml')
  if (parsed.getElementsByTagName('parsererror').length) throw new Error('The Word file could not be read.')
  return parsed
}

const wordHighlights: Record<string, string> = {
  yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000',
  darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000',
  darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000', white: '#ffffff',
}

function readRun(run: Element, styleLayers: (Element | undefined)[], styles: Map<string | undefined, Element>) {
  const props = child(run, 'rPr')
  const reference = styles.get(attr(child(props, 'rStyle')))
  const layers = [props, child(reference, 'rPr'), ...styleLayers]
  const formats: TextFormat[] = []
  for (const [tag, format] of [['b', 'bold'], ['i', 'italic'], ['u', 'underline'], ['strike', 'strike']] as const) {
    if (present(property(layers, tag))) formats.push(format)
  }
  const color = ink(attr(property(layers, 'color')))
  const named = attr(property(layers, 'highlight'))
  const highlightColor = named ? wordHighlights[named] : ink(attr(property(layers, 'shd'), 'fill'))
  if (highlightColor) formats.push('highlight')
  const text = Array.from(run.children).filter(element => element.namespaceURI === word).map(element => {
    switch (element.localName) {
      case 't': return element.textContent ?? ''
      case 'tab': return '\t'
      case 'br':
      case 'cr': return '\n'
      default: return ''
    }
  }).join('')
  return { text, formats, color, highlightColor }
}

export async function importWord(file: File) {
  if (file.size > 10_000_000) throw new Error('Choose a Word file under 10 MB.')
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: entry => {
      if (!supportedParts.has(entry.name)) return false
      if (entry.originalSize > partLimit) throw new Error('Word XML is too large.')
      return true
    } })
  } catch { throw new Error('Could not open this .docx file. Try saving a fresh copy from Word.') }
  const body = all(xml(files['word/document.xml']), 'body')[0]
  if (!body) throw new Error('This Word file has no document body.')
  const count = all(body, 'p').length
  if (!count || count > 20_000) throw new Error('This Word file has an unsupported number of paragraphs.')
  const styles = new Map(all(xml(files['word/styles.xml']), 'style').map(style => [attr(style, 'styleId'), style]))
  const numbering = xml(files['word/numbering.xml'])
  const abstracts = new Map(all(numbering, 'abstractNum').map(item => [attr(item, 'abstractNumId'), item]))
  const nums = new Map(all(numbering, 'num').map(item => [attr(item, 'numId'), attr(child(item, 'abstractNumId'))]))
  const readParagraph = (paragraph: Element): Block => {
    const paragraphProps = child(paragraph, 'pPr')
    const styleName = attr(child(paragraphProps, 'pStyle')) ?? ''
    const inherited: Element[] = []
    for (let style = styles.get(styleName); style && !inherited.includes(style); style = styles.get(attr(child(style, 'basedOn')))) inherited.push(style)
    const paragraphLayers = [paragraphProps, ...inherited.map(style => child(style, 'pPr'))]
    const runLayers = inherited.map(style => child(style, 'rPr'))
    let text = ''
    const spans: TextSpan[] = []
    for (const run of all(paragraph, 'r')) {
      let ancestor = run.parentElement
      while (ancestor && ancestor !== paragraph && !['del', 'moveFrom', 'p'].includes(ancestor.localName)) ancestor = ancestor.parentElement
      if (ancestor && ancestor !== paragraph) continue
      const piece = readRun(run, runLayers, styles)
      if (!piece.text) continue
      const from = text.length
      text += piece.text
      const { formats, color, highlightColor } = piece
      if (formats.length || color) spans.push({ from, to: text.length, formats, ...(color ? { color } : {}), ...(highlightColor ? { highlightColor } : {}) })
    }
    if (text.length > 250_000) throw new Error('This Word file contains a paragraph that is too long.')
    const numberProps = property(paragraphLayers, 'numPr')
    const id = attr(child(numberProps, 'numId'))
    const level = attr(child(numberProps, 'ilvl')) ?? '0'
    const numberFormat = attr(child(children(abstracts.get(nums.get(id)), 'lvl').find(item => attr(item, 'ilvl') === level), 'numFmt'))
    let kind: Kind = 'action'
    if (/^title$/i.test(styleName)) kind = 'title'
    else if (/^heading\s*[1-9]/i.test(styleName) || property(paragraphLayers, 'outlineLvl')) kind = 'section'
    else if (id && id !== '0') kind = numberFormat && numberFormat !== 'bullet' ? 'numbered' : 'bullet'
    else if (/^[A-Z][A-Z\d .’'-]{0,34}(?:\s*\([^()\n]{1,65}\))?:\s/u.test(text)) kind = 'line'
    const wordAlignment = attr(property(paragraphLayers, 'jc'))
    const alignment = wordAlignment === 'both' ? 'justify' : wordAlignment
    const ind = property(paragraphLayers, 'ind')
    const indent = Math.min(160, Math.max(0, Number(attr(ind, 'left') ?? attr(ind, 'start')) / 15 || 0))
    return { kind, text, ...(spans.length ? { spans } : {}), ...(isAlignment(alignment) ? { alignment } : {}), ...(indent ? { indent } : {}) }
  }
  const readTable = (table: Element): Block => {
    const rows: TableCell[][] = []
    // Word repeats a vertically merged cell in every row; here the first one spans them.
    const open = new Map<number, TableCell>()
    for (const row of unwrapped(table, 'tr')) {
      const cells: TableCell[] = []
      let column = Number(attr(child(child(row, 'trPr'), 'gridBefore'))) || 0
      if (column) cells.push({ blocks: [{ kind: 'action', text: '' }], ...(column > 1 ? { colspan: column } : {}) })
      for (const cell of unwrapped(row, 'tc')) {
        const props = child(cell, 'tcPr')
        const colspan = Math.min(100, Number(attr(child(props, 'gridSpan'))) || 1)
        const merge = child(props, 'vMerge')
        const above = merge && attr(merge) !== 'restart' ? open.get(column) : undefined
        if (above) above.rowspan = (above.rowspan ?? 1) + 1
        else {
          const next: TableCell = { blocks: all(cell, 'p').map(readParagraph), ...(colspan > 1 ? { colspan } : {}) }
          if (!next.blocks.length) next.blocks.push({ kind: 'action', text: '' })
          cells.push(next)
          if (merge) open.set(column, next)
          else open.delete(column)
        }
        column += colspan
      }
      rows.push(cells)
    }
    const grid = children(child(table, 'tblGrid'), 'gridCol').map(item => Number(attr(item, 'w')) || 0)
    const total = grid.reduce((sum, width) => sum + width, 0)
    const widths = grid.map(width => width / total)
    return { kind: 'table', text: '', table: { rows, ...(validWidths(widths) ? { widths } : {}) } }
  }
  const read = (container: Element): Block[] => Array.from(container.children).flatMap(element => {
    if (element.namespaceURI !== word) return []
    if (element.localName === 'p') return [element, ...all(element, 'p')].map(readParagraph)
    if (element.localName === 'tbl') return unwrapped(element, 'tr').some(row => unwrapped(row, 'tc').length) ? [readTable(element)] : []
    return read(element)
  })
  const blocks = read(body)
  if (!blocks.length || blocks.at(-1)?.table) blocks.push({ kind: 'action', text: '' })
  const name = file.name.replace(/\.docx$/i, '').trim().slice(0, 100) || 'Imported script'
  return { ...createDraft(name, freeformTemplate), tabs: [mainTab(blocks)] }
}
