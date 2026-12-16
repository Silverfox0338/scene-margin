import { strFromU8, unzipSync } from 'fflate'
import { createDraft, freeformTemplate, isAlignment, isKind, mainTab, newId, normalizeColor, safeImageSource, safeLink, templates, type Block, type DocumentTab, type Format, type Kind, type TableCell, type TextFormat, type TextSpan } from './model'
import { dualStyle, formatVariable, spacerStyle, styleId, tabStyle, titleStyles } from './exportWord'
import { titleFields, type TitlePage } from './page'
import { cleanSceneNumber, sceneLabels } from './sceneNumbers'
import { validWidths } from './tableModel'

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const supportedParts = new Set(['word/document.xml', 'word/styles.xml', 'word/numbering.xml', 'word/settings.xml', 'word/_rels/document.xml.rels'])
const relationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const pictureTypes: Record<string, string> = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', webp: 'webp' }
const pictureLimit = 2_000_000
/** The element type a Scene Margin paragraph style stands for. */
const styleKinds = new Map<string, Kind>(Object.keys({ ...templates.flatMap(template => template.kinds).reduce((all, kind) => ({ ...all, [kind]: 1 }), {}),
  bullet: 1, numbered: 1, checklist: 1, line: 1, title: 1, section: 1 }).filter(isKind).map(kind => [styleId(kind), kind]))
const titleKeys = new Map(titleFields.map(key => [titleStyles[key], key]))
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

/** Run properties without the color and underline a link brings. */
function strip(layer: Element) {
  const copy = layer.cloneNode(true) as Element
  for (const item of Array.from(copy.children)) if (['color', 'u', 'rStyle'].includes(item.localName)) item.remove()
  return copy
}

function readRun(run: Element, styleLayers: (Element | undefined)[], styles: Map<string | undefined, Element>, linked = false) {
  const props = child(run, 'rPr')
  const reference = styles.get(attr(child(props, 'rStyle')))
  const layers = linked ? [props, ...styleLayers].map(layer => layer && strip(layer)) : [props, child(reference, 'rPr'), ...styleLayers]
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
      if (!supportedParts.has(entry.name) && !(/^word\/media\/[^/]+$/.test(entry.name) && pictureTypes[entry.name.split('.').pop()!.toLowerCase()])) return false
      if (entry.name.startsWith('word/media/')) return entry.originalSize <= pictureLimit
      if (entry.originalSize > partLimit) throw new Error('Word XML is too large.')
      return true
    } })
  } catch { throw new Error('Could not open this .docx file. Try saving a fresh copy from Word.') }
  // Where links point and which file each picture is.
  const targets = new Map(Array.from(xml(files['word/_rels/document.xml.rels'])?.getElementsByTagName('Relationship') ?? [])
    .map(item => [item.getAttribute('Id'), { target: item.getAttribute('Target') ?? '', external: item.getAttribute('TargetMode') === 'External' }]))
  const link = (run: Element) => {
    let holder = run.parentElement
    while (holder && !(holder.namespaceURI === word && holder.localName === 'hyperlink')) holder = holder.parentElement
    const target = holder ? targets.get(holder.getAttributeNS(relationships, 'id')) : undefined
    return target?.external ? safeLink(target.target) : undefined
  }
  const picture = (paragraph: Element) => {
    const blip = paragraph.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/main', 'blip')[0]
    const target = blip && targets.get(blip.getAttributeNS(relationships, 'embed'))
    const name = target && !target.external ? `word/${target.target.replace(/^\/?word\//, '')}` : undefined
    const bytes = name ? files[name] : undefined
    const type = name ? pictureTypes[name.split('.').pop()!.toLowerCase()] : undefined
    if (!bytes || !type) return
    let binary = ''
    for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
    const src = `data:image/${type};base64,${btoa(binary)}`
    const described = paragraph.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing', 'docPr')[0]
    return safeImageSource(src) ? { src, alt: (described?.getAttribute('descr') ?? '').slice(0, 350) } : undefined
  }
  const body = all(xml(files['word/document.xml']), 'body')[0]
  if (!body) throw new Error('This Word file has no document body.')
  const count = all(body, 'p').length
  if (!count || count > 20_000) throw new Error('This Word file has an unsupported number of paragraphs.')
  const styles = new Map(all(xml(files['word/styles.xml']), 'style').map(style => [attr(style, 'styleId'), style]))
  // Set by Scene Margin's own Word export. The format says which script elements the paragraph styles stand for.
  const savedFormat = all(xml(files['word/settings.xml']), 'docVar').find(item => attr(item, 'name') === formatVariable)
  const format = templates.find(template => template.format === attr(savedFormat, 'val'))?.format as Format | undefined
  const numbering = xml(files['word/numbering.xml'])
  const abstracts = new Map(all(numbering, 'abstractNum').map(item => [attr(item, 'abstractNumId'), item]))
  const nums = new Map(all(numbering, 'num').map(item => [attr(item, 'numId'), attr(child(item, 'abstractNumId'))]))
  const readParagraph = (paragraph: Element, inDual = false): Block => {
    const paragraphProps = child(paragraph, 'pPr')
    const styleName = attr(child(paragraphProps, 'pStyle')) ?? ''
    const element = format ? styleKinds.get(styleName) : undefined
    const inherited: Element[] = []
    for (let style = styles.get(styleName); style && !inherited.includes(style); style = styles.get(attr(child(style, 'basedOn')))) inherited.push(style)
    // An element's look comes from its type, so only what was set on the paragraph itself is read.
    const paragraphLayers = element ? [paragraphProps] : [paragraphProps, ...inherited.map(style => child(style, 'pPr'))]
    const runLayers = element ? [] : inherited.map(style => child(style, 'rPr'))
    let text = ''
    const spans: TextSpan[] = []
    for (const run of all(paragraph, 'r')) {
      // Drawings are images, which this import leaves out.
      let ancestor = run.parentElement
      while (ancestor && ancestor !== paragraph && !['del', 'moveFrom', 'p'].includes(ancestor.localName)) ancestor = ancestor.parentElement
      if (ancestor && ancestor !== paragraph) continue
      const href = link(run)
      // A link's blue underline comes with it, so only the address is kept.
      const piece = readRun(run, runLayers, styles, !!href)
      if (!piece.text) continue
      const from = text.length
      text += piece.text
      const { formats, color, highlightColor } = piece
      if (formats.length || color || href) spans.push({ from, to: text.length, formats, ...(color ? { color } : {}), ...(highlightColor ? { highlightColor } : {}), ...(href ? { href } : {}) })
    }
    if (text.length > 250_000) throw new Error('This Word file contains a paragraph that is too long.')
    // A paragraph that only holds a picture becomes the picture.
    const image = !text.trim() ? picture(paragraph) : undefined
    if (image) return { kind: 'image', text: '', image, ...(isAlignment(attr(child(paragraphProps, 'jc'))) ? { alignment: attr(child(paragraphProps, 'jc')) as Block['alignment'] } : {}) }
    const numberProps = property(paragraphLayers, 'numPr')
    const id = attr(child(numberProps, 'numId'))
    const level = attr(child(numberProps, 'ilvl')) ?? '0'
    const numberFormat = attr(child(children(abstracts.get(nums.get(id)), 'lvl').find(item => attr(item, 'ilvl') === level), 'numFmt'))
    let kind: Kind = 'action'
    if (element) kind = element
    else if (/^title$/i.test(styleName)) kind = 'title'
    else if (/^heading\s*[1-9]/i.test(styleName) || property(paragraphLayers, 'outlineLvl')) kind = 'section'
    else if (id && id !== '0') kind = numberFormat && numberFormat !== 'bullet' ? 'numbered' : 'bullet'
    else if (/^[A-Z][A-Z\d .’'-]{0,34}(?:\s*\([^()\n]{1,65}\))?:\s/u.test(text)) kind = 'line'
    const wordAlignment = attr(property(paragraphLayers, 'jc'))
    const alignment = wordAlignment === 'both' ? 'justify' : wordAlignment
    const ind = property(paragraphLayers, 'ind')
    const indent = inDual ? 0 : Math.min(160, Math.max(0, Number(attr(ind, 'left') ?? attr(ind, 'start')) / 15 || 0))
    let extra: Partial<Block> = {}
    if (element === 'scene') {
      // A scene number is written before the heading, followed by a tab.
      const number = /^([^\t\n]{1,8})\t/.exec(text)
      if (number && cleanSceneNumber(number[1])) {
        extra = { sceneNumber: cleanSceneNumber(number[1]) }
        text = text.slice(number[0].length)
        spans.forEach(span => { span.from = Math.max(0, span.from - number[0].length); span.to = Math.max(0, span.to - number[0].length) })
      }
    }
    if (element === 'checklist' && /^[☐☑] /u.test(text)) {
      extra = text.startsWith('☑') ? { checked: true } : {}
      text = text.slice(2)
      spans.forEach(span => { span.from = Math.max(0, span.from - 2); span.to = Math.max(0, span.to - 2) })
    }
    const kept = spans.filter(span => span.to > span.from)
    return { kind, text, ...(kept.length ? { spans: kept } : {}), ...(isAlignment(alignment) ? { alignment } : {}), ...(indent ? { indent } : {}), ...extra }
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
          const next: TableCell = { blocks: all(cell, 'p').map(paragraph => readParagraph(paragraph)), ...(colspan > 1 ? { colspan } : {}) }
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
  const title: TitlePage = { title: '', credit: '', author: '', source: '', date: '', contact: '' }
  let titled = false
  const readTitle = (paragraph: Element, key: keyof TitlePage) => {
    titled = true
    let line = ''
    for (const run of all(paragraph, 'r')) {
      const piece = readRun(run, [], styles).text
      if (attr(child(child(run, 'rPr'), 'rStyle')) === `${titleStyles.date}Char`) title.date += piece
      else line += piece
    }
    if (key === 'contact') { line = line.replace(/\t+$/, ''); title.contact = title.contact ? `${title.contact}\n${line}` : line }
    else title[key] = line
  }
  /** One element of the body, in order, since a tab name starts a new tab from that point on. */
  const read = (element: Element): Block[] => {
    if (element.namespaceURI !== word) return []
    if (element.localName === 'p') {
      const style = attr(child(child(element, 'pPr'), 'pStyle')) ?? ''
      if (format && titleKeys.has(style)) { readTitle(element, titleKeys.get(style)!); return [] }
      if (format && style === tabStyle) { flush(element); return [] }
      // The paragraph after a table, and the one that ends the title page's section, carry no text of the script.
      if (format && (style === spacerStyle || (child(child(element, 'pPr'), 'sectPr') && !element.textContent))) return []
      return [element, ...all(element, 'p')].map(paragraph => readParagraph(paragraph))
    }
    if (element.localName === 'tbl') {
      const cells = unwrapped(element, 'tr').flatMap(row => unwrapped(row, 'tc'))
      if (format && attr(child(child(element, 'tblPr'), 'tblStyle')) === dualStyle && cells.length === 2) {
        return [{ kind: 'dual', text: '', dual: [all(cells[0], 'p').map(paragraph => readParagraph(paragraph, true)), all(cells[1], 'p').map(paragraph => readParagraph(paragraph, true))] }]
      }
      return unwrapped(element, 'tr').some(row => unwrapped(row, 'tc').length) ? [readTable(element)] : []
    }
    return Array.from(element.children).flatMap(item => read(item))
  }
  // Each tab name starts a new tab. What comes before the first belongs to a first tab.
  const finished: DocumentTab[] = []
  let current: Block[] = []
  let currentName = 'Script'
  function flush(heading: Element) {
    if (current.length || finished.length) finished.push({ id: finished.length ? newId() : 'main', name: currentName, parentId: null, blocks: current })
    current = []
    currentName = (heading.textContent ?? '').trim().slice(0, 100) || 'Tab'
  }
  for (const element of Array.from(body.children)) current.push(...read(element))
  finished.push({ id: finished.length ? newId() : 'main', name: currentName, parentId: null, blocks: current })
  for (const tab of finished) {
    // Word ends a document with an empty paragraph after the last table, and the editor needs text to type into.
    if (!tab.blocks.length || tab.blocks.at(-1)?.table || tab.blocks.at(-1)?.dual) tab.blocks.push({ kind: 'action', text: '' })
  }
  const name = file.name.replace(/\.docx$/i, '').trim().slice(0, 100) || 'Imported script'
  if (!format) return { ...createDraft(name, freeformTemplate), tabs: [mainTab(finished.flatMap(tab => tab.blocks))] }

  const base = templates.find(template => template.format === format)!
  const used = new Set(finished.flatMap(tab => tab.blocks.flatMap(block => block.dual ? block.dual.flat() : [block])).map(block => block.kind))
  const extra = [...used].filter(kind => !base.kinds.includes(kind) && styleKinds.has(styleId(kind)) && !['bullet', 'numbered', 'checklist'].includes(kind))
  const template = { ...base, kinds: [...base.kinds, ...extra] }
  // Numbers that match the automatic ones are left automatic, so they keep counting as scenes are added.
  const everything = finished.flatMap(tab => tab.blocks)
  const fixed = everything.filter(block => block.sceneNumber)
  const sceneNumbers = fixed.length > 0
  // A number stays fixed only where numbering on its own would give something else, so new scenes keep counting.
  if (sceneNumbers) {
    const printed = [...sceneLabels(everything).entries()].join()
    for (const block of [...fixed].reverse()) {
      const number = block.sceneNumber
      delete block.sceneNumber
      if ([...sceneLabels(everything).entries()].join() !== printed) block.sceneNumber = number
    }
  }
  return { ...createDraft(name, template), tabs: finished, ...(titled ? { titlePage: title } : {}), ...(sceneNumbers ? { sceneNumbers } : {}) }
}
