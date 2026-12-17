import { strToU8, zipSync, type Zippable } from 'fflate'
import { blockNames, normalizeColor, type Block, type DocumentTab, type Draft, type Format, type Kind, type TableCell, type TextSpan } from './model'
import { formatPage, isScreenplay, type PageSetup, type TitlePage } from './page'
import { sceneLabels } from './sceneNumbers'

/**
 * Writes a Word document laid out like the script's pages: one paragraph style per element type, the same indents
 * and spacing, the page size, margins and header, and the title page. A Scene Margin style name on each paragraph,
 * and the format kept in the document settings, let importWord give the same script back.
 */

const twips = 1440
/** The paragraph style each element type gets, which importWord reads back. */
export const styleId = (kind: Kind) => `Script${kind[0].toUpperCase()}${kind.slice(1)}`
export const titleStyles: Record<keyof TitlePage, string> = {
  title: 'TitlePageTitle', credit: 'TitlePageCredit', author: 'TitlePageAuthor', source: 'TitlePageSource', date: 'TitlePageDate', contact: 'TitlePageContact',
}
/** The heading each tab starts with when several are exported, and the table style that marks dual dialogue. */
export const tabStyle = 'SceneMarginTab'
export const dualStyle = 'SceneMarginDual'
/** The tiny paragraph Word needs between a table and what follows, which importWord skips. */
export const spacerStyle = 'SceneMarginSpacer'
/** The setting importWord looks for to know which format the document came from. */
export const formatVariable = 'SceneMarginFormat'

const uppercase: Kind[] = ['act', 'scene', 'character', 'speaker', 'transition', 'segment', 'shot']
const bold: Kind[] = ['scene', 'act', 'segment', 'shot', 'character', 'speaker', 'transition', 'title', 'section']
const keepWithNext: Kind[] = ['scene', 'act', 'segment', 'shot', 'character', 'speaker', 'parenthetical', 'title', 'section']

type Layout = { left: number; right: number; before: number; after: number; line: number; exact: boolean; align?: 'center' | 'right'; underline?: boolean; size?: number }

/** Inches and points, as the page view lays each element out. width is the text width in inches. */
function layout(kind: Kind, format: Format, width: number): Layout {
  const share = (part: number) => width * part
  const narrowTo = (left: number, measure: number) => Math.max(0, width - left - measure)
  if (isScreenplay(format)) {
    const base: Layout = { left: 0, right: 0, before: 12, after: 0, line: 12, exact: true }
    switch (kind) {
      case 'scene': case 'segment': case 'shot': return { ...base, before: 24 }
      case 'act': return { ...base, before: 24, align: 'center', underline: true }
      case 'character': case 'speaker': return { ...base, left: Math.min(2.2, share(.37)) }
      case 'dialogue': case 'voiceover': { const left = Math.min(1, share(.17)); return { ...base, before: 0, left, right: narrowTo(left, Math.min(3.5, share(.66))) } }
      case 'parenthetical': { const left = Math.min(1.6, share(.27)); return { ...base, before: 0, left, right: narrowTo(left, Math.min(2.4, share(.5))) } }
      case 'transition': return { ...base, left: share(.4), align: 'right' }
      case 'bullet': case 'numbered': case 'checklist': return { ...base, before: 6 }
      case 'title': return { ...base, size: 19.8 }
      case 'section': return { ...base, size: 14.2 }
      default: return base
    }
  }
  const base: Layout = { left: 0, right: 0, before: 0, after: 9.4, line: 1.42, exact: false }
  const beside = format === 'podcast'
  switch (kind) {
    case 'scene': case 'act': case 'segment': case 'shot': return { ...base, before: 15.4 }
    case 'character': return { ...base, before: 10.3, after: 0, left: format === 'stage' ? 0 : share(.33) }
    case 'speaker': return { ...base, before: 10.3, after: 0, left: beside ? 0 : share(.33) }
    case 'dialogue': { const left = beside ? 0 : share(.19); return { ...base, left, right: beside ? 0 : narrowTo(left, share(.64)) } }
    case 'voiceover': return format === 'video' ? { ...base, left: 12 / 96 } : { ...base, left: share(.19), right: narrowTo(share(.19), share(.64)) }
    case 'parenthetical': return { ...base, after: 0, left: share(.28) }
    case 'transition': return { ...base, left: share(.43), align: 'right' }
    case 'audio': case 'screen': case 'choice': case 'direction': return { ...base, left: 22 / 96 }
    case 'outcome': return { ...base, left: 36 / 96 }
    case 'title': return { ...base, before: 11.9, after: 14.3, size: 19.8 }
    case 'section': return { ...base, before: 16.2, after: 7.8, size: 14.2 }
    case 'bullet': case 'numbered': case 'checklist': return { ...base, after: 5.4 }
    default: return base
  }
}

/* XML */
// Characters XML 1.0 can't hold at all.
const clean = (text: string) => text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
  .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
const escape = (text: string) => clean(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const inches = (value: number) => Math.round(value * twips)
const points = (value: number) => Math.round(value * 20)
const hex = (color?: string) => normalizeColor(color)?.slice(1).toUpperCase()

const namespaces = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
  + ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
  + ' xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

/** Text with its tabs and line breaks, as runs share it. */
function textRuns(text: string, properties = '') {
  const pieces: string[] = []
  text.split('\n').forEach((line, index) => {
    if (index) pieces.push('<w:br/>')
    line.split('\t').forEach((part, column) => {
      if (column) pieces.push('<w:tab/>')
      if (part) pieces.push(`<w:t xml:space="preserve">${escape(part)}</w:t>`)
    })
  })
  return pieces.length ? `<w:r>${properties ? `<w:rPr>${properties}</w:rPr>` : ''}${pieces.join('')}</w:r>` : ''
}

/** Run properties, in the order the Word schema wants them. */
function runProperties(span?: TextSpan) {
  if (!span) return ''
  const has = (format: TextSpan['formats'][number]) => span.formats.includes(format)
  const color = hex(span.color)
  const highlight = has('highlight') ? hex(span.highlightColor) ?? 'FFF09A' : undefined
  return [
    span.href ? '<w:rStyle w:val="Hyperlink"/>' : '',
    span.font ? `<w:rFonts w:ascii="${escape(span.font)}" w:hAnsi="${escape(span.font)}" w:cs="${escape(span.font)}"/>` : '',
    has('bold') ? '<w:b/><w:bCs/>' : '', has('italic') ? '<w:i/><w:iCs/>' : '', has('strike') ? '<w:strike/>' : '',
    color ? `<w:color w:val="${color}"/>` : '',
    span.size ? `<w:sz w:val="${Math.round(span.size * 2)}"/><w:szCs w:val="${Math.round(span.size * 2)}"/>` : '',
    has('underline') ? '<w:u w:val="single"/>' : '',
    highlight ? `<w:shd w:val="clear" w:color="auto" w:fill="${highlight}"/>` : '',
  ].join('')
}

type Image = { name: string; data: Uint8Array; width: number; height: number; type: string }

/** Pixel size from the file's own header, for the image types Scene Margin accepts. */
function imageSize(data: Uint8Array, type: string): [number, number] | undefined {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  try {
    if (type === 'png') return [view.getUint32(16), view.getUint32(20)]
    if (type === 'gif') return [view.getUint16(6, true), view.getUint16(8, true)]
    if (type === 'webp') {
      const chunk = String.fromCharCode(...data.slice(12, 16))
      if (chunk === 'VP8X') return [1 + (view.getUint32(24, true) & 0xffffff), 1 + (view.getUint32(27, true) & 0xffffff)]
      if (chunk === 'VP8L') { const bits = view.getUint32(21, true); return [1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff)] }
      if (chunk === 'VP8 ') return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff]
    }
    if (type === 'jpeg') {
      for (let at = 2; at + 9 < data.length;) {
        if (data[at] !== 0xff) return
        const marker = data[at + 1]
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [view.getUint16(at + 7), view.getUint16(at + 5)]
        at += 2 + view.getUint16(at + 2)
      }
    }
  } catch { return }
}

class WordWriter {
  relations: string[] = []
  images: Image[] = []
  usedKinds = new Set<Kind>()
  lists = false
  private drawing = 0

  constructor(readonly draft: Draft, readonly page: PageSetup) {}

  get format() { return this.draft.template.format }
  get width() { return this.page.width - this.page.margins.left - this.page.margins.right }

  relation(type: string, target: string, external = false) {
    const id = `rId${this.relations.length + 10}`
    this.relations.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${escape(target)}"${external ? ' TargetMode="External"' : ''}/>`)
    return id
  }

  runs(block: Pick<Block, 'text' | 'spans'>) {
    const { text, spans = [] } = block
    const parts: string[] = []
    let end = 0
    for (const span of spans) {
      if (span.from > end) parts.push(textRuns(text.slice(end, span.from)))
      const piece = textRuns(text.slice(span.from, span.to), runProperties(span))
      parts.push(span.href ? `<w:hyperlink r:id="${this.relation('hyperlink', span.href, true)}">${piece}</w:hyperlink>` : piece)
      end = Math.max(end, span.to)
    }
    if (end < text.length) parts.push(textRuns(text.slice(end)))
    return parts.join('')
  }

  /** dual: the share of a dual dialogue column the paragraph's left edge takes, instead of its style's indent. */
  paragraph(block: Block, number?: string, width = this.width, dual?: number, cell = false): string {
    if (block.image) return this.image(block, width)
    if (block.table) return this.table(block.table, width)
    if (block.dual) return this.dual(block.dual, width)
    const kind = block.kind
    this.usedKinds.add(kind)
    const style = block.paragraphStyle ? { title: 'Title', subtitle: 'Subtitle', heading1: 'Heading1', heading2: 'Heading2', heading3: 'Heading3' }[block.paragraphStyle] : styleId(kind)
    const list = kind === 'bullet' || kind === 'numbered'
    if (list) this.lists = true
    // Paragraphs in a table cell start at its top edge.
    const spacing = [cell ? 'w:before="0"' : '', block.lineHeight ? `w:line="${Math.round(block.lineHeight * 240)}" w:lineRule="auto"` : '', block.spaceAfter !== undefined ? `w:after="${points(block.spaceAfter)}"` : ''].filter(Boolean).join(' ')
    // A scene number sits in the left margin, the way it is printed.
    const indent = dual !== undefined ? `<w:ind w:left="${inches(width * dual)}" w:right="0"/>`
      : number ? `<w:ind w:left="${block.indent ? inches(Math.min(block.indent / 96, width * .22)) : 0}" w:hanging="${inches(.75)}"/>`
      : block.indent ? `<w:ind w:left="${inches(Math.min(block.indent / 96, width * .22))}"/>` : ''
    const align = block.alignment ? `<w:jc w:val="${block.alignment === 'justify' ? 'both' : block.alignment}"/>` : ''
    const properties = `<w:pStyle w:val="${style}"/>${list ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${kind === 'bullet' ? 1 : 2}"/></w:numPr>` : ''}${spacing ? `<w:spacing ${spacing}/>` : ''}${indent}${align}`
    const prefix = kind === 'checklist' ? textRuns(block.checked ? '☑ ' : '☐ ') : ''
    return `<w:p><w:pPr>${properties}</w:pPr>${number ? textRuns(`${number}\t`) : ''}${prefix}${this.runs(block)}</w:p>`
  }

  image(block: Block, width: number) {
    const image = block.image!
    const match = /^data:image\/(png|jpeg|webp|gif);base64,(.+)$/.exec(image.src)
    const fallback = `<w:p><w:pPr><w:pStyle w:val="${styleId('action')}"/></w:pPr>${textRuns(`[Image${image.alt ? `: ${image.alt}` : ''}]`)}</w:p>`
    if (!match) return fallback
    const data = Uint8Array.from(atob(match[2]), character => character.charCodeAt(0))
    const size = imageSize(data, match[1])
    if (!size || !size[0] || !size[1]) return fallback
    const name = `image${this.images.length + 1}.${match[1] === 'jpeg' ? 'jpg' : match[1]}`
    this.images.push({ name, data, width: size[0], height: size[1], type: match[1] })
    const id = this.relation('image', `media/${name}`)
    // Shown at its own size, at most the text width.
    const scale = Math.min(1, (width * 96) / size[0])
    const [cx, cy] = [Math.round(size[0] * scale * 9525), Math.round(size[1] * scale * 9525)]
    const number = ++this.drawing
    return `<w:p><w:pPr><w:pStyle w:val="${styleId('action')}"/>${block.alignment ? `<w:jc w:val="${block.alignment === 'justify' ? 'both' : block.alignment}"/>` : ''}</w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">`
      + `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${number}" name="Picture ${number}" descr="${escape(image.alt)}"/>`
      + '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>'
      + '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>'
      + `<pic:nvPicPr><pic:cNvPr id="${number}" name="${name}" descr="${escape(image.alt)}"/><pic:cNvPicPr/></pic:nvPicPr>`
      + `<pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
      + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`
      + '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
  }

  table(table: NonNullable<Block['table']>, width: number, borders = true): string {
    const columns = Math.max(...table.rows.map(row => row.reduce((sum, cell) => sum + (cell.colspan ?? 1), 0)))
    const shares = table.widths?.length === columns ? table.widths : Array.from({ length: columns }, () => 1 / columns)
    const grid = shares.map(share => inches(width * share))
    // Word repeats a cell that spans rows in each row it covers, marked as merged.
    const covered: { until: number; span: number }[] = []
    const rows = table.rows.map((row, rowIndex) => {
      const cells: string[] = []
      let column = 0
      const fill = () => {
        while (covered[column] && covered[column].until >= rowIndex) {
          const { span } = covered[column]
          cells.push(`<w:tc><w:tcPr><w:tcW w:w="${grid.slice(column, column + span).reduce((a, b) => a + b, 0)}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}<w:vMerge/></w:tcPr><w:p/></w:tc>`)
          column += span
        }
      }
      for (const cell of row as TableCell[]) {
        fill()
        const span = Math.min(cell.colspan ?? 1, columns - column)
        if (span < 1) break
        const cellWidth = grid.slice(column, column + span).reduce((a, b) => a + b, 0)
        if ((cell.rowspan ?? 1) > 1) covered[column] = { until: rowIndex + (cell.rowspan ?? 1) - 1, span }
        const content = cell.blocks.map(block => this.paragraph(block, undefined, cellWidth / twips - .15, undefined, true)).join('') || '<w:p/>'
        cells.push(`<w:tc><w:tcPr><w:tcW w:w="${cellWidth}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${(cell.rowspan ?? 1) > 1 ? '<w:vMerge w:val="restart"/>' : ''}</w:tcPr>${content.endsWith('</w:p>') ? content : `${content}<w:p/>`}</w:tc>`)
        column += span
      }
      fill()
      return `<w:tr>${cells.join('')}</w:tr>`
    })
    const lines = borders ? '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(side => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="C9CCD1"/>`).join('') + '</w:tblBorders>' : ''
    // A blank line above the table, as the page view leaves one.
    const above = `<w:p><w:pPr><w:pStyle w:val="${spacerStyle}"/><w:spacing w:line="${isScreenplay(this.format) ? 240 : 188}" w:lineRule="exact"/></w:pPr></w:p>`
    return `${above}<w:tbl><w:tblPr><w:tblW w:w="${grid.reduce((a, b) => a + b, 0)}" w:type="dxa"/>${lines}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0000" w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="1" w:noVBand="1"/></w:tblPr>`
      + `<w:tblGrid>${grid.map(item => `<w:gridCol w:w="${item}"/>`).join('')}</w:tblGrid>${rows.join('')}</w:tbl><w:p><w:pPr><w:pStyle w:val="${spacerStyle}"/></w:pPr></w:p>`
  }

  /** Two speeches side by side, as a borderless table with two equal columns. */
  dual(dual: NonNullable<Block['dual']>, width: number): string {
    const half = width / 2
    // Within a column, as the page view sets them out.
    const shares: Partial<Record<Kind, number>> = { character: .28, speaker: .28, parenthetical: .14 }
    const grid = inches(half)
    const cell = (blocks: Block[]): string => `<w:tc><w:tcPr><w:tcW w:w="${grid}" w:type="dxa"/></w:tcPr>${blocks.map(block => this.paragraph(block, undefined, half - .1, shares[block.kind] ?? 0)).join('') || '<w:p/>'}</w:tc>`
    return `<w:tbl><w:tblPr><w:tblStyle w:val="${dualStyle}"/><w:tblW w:w="${grid * 2}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblLook w:val="0000" w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="1" w:noVBand="1"/></w:tblPr>`
      + `<w:tblGrid><w:gridCol w:w="${grid}"/><w:gridCol w:w="${grid}"/></w:tblGrid><w:tr>${cell(dual[0])}${cell(dual[1])}</w:tr></w:tbl><w:p><w:pPr><w:pStyle w:val="${spacerStyle}"/></w:pPr></w:p>`
  }

  titlePage(title: TitlePage) {
    const { page } = this
    const line = (key: keyof TitlePage, text: string, extra = '') => `<w:p><w:pPr><w:pStyle w:val="${titleStyles[key]}"/>${extra}</w:pPr>${textRuns(text)}</w:p>`
    const top = Math.max(0, page.height * .31 - page.margins.top)
    const main = [
      line('title', title.title, `<w:spacing w:before="${inches(top)}"/>`),
      line('credit', title.credit), line('author', title.author), ...(title.source ? [line('source', title.source)] : []),
    ]
    // The contact and date sit at the foot of the page, the contact on the left and the date on the right.
    const frame = `<w:framePr w:w="${inches(this.width)}" w:hAnchor="margin" w:vAnchor="margin" w:xAlign="left" w:yAlign="bottom"/>`
    const contact = title.contact.split('\n')
    const foot = contact.map((text, index) => index === contact.length - 1
      ? `<w:p><w:pPr><w:pStyle w:val="${titleStyles.contact}"/>${frame}<w:tabs><w:tab w:val="right" w:pos="${inches(this.width)}"/></w:tabs></w:pPr>${textRuns(text)}<w:r><w:tab/></w:r><w:r><w:rPr><w:rStyle w:val="${titleStyles.date}Char"/></w:rPr><w:t xml:space="preserve">${escape(title.date)}</w:t></w:r></w:p>`
      : `<w:p><w:pPr><w:pStyle w:val="${titleStyles.contact}"/>${frame}</w:pPr>${textRuns(text)}</w:p>`)
    return [...main, ...foot].join('')
  }
}

function headerPart(text: string, number: boolean, width: number) {
  const tab = `<w:tabs><w:tab w:val="right" w:pos="${inches(width)}"/></w:tabs>`
  const field = number ? '<w:r><w:tab/></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>2</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t>.</w:t></w:r>' : ''
  return `${declaration}<w:hdr ${namespaces}><w:p><w:pPr><w:pStyle w:val="Header"/>${tab}</w:pPr>${textRuns(text)}${field}</w:p></w:hdr>`
}

function stylesPart(writer: WordWriter) {
  const { format, width } = writer
  const screenplay = isScreenplay(format)
  const defaults = `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Courier Prime" w:hAnsi="Courier Prime" w:eastAsia="Courier Prime" w:cs="Courier Prime"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault>`
    + `<w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="${screenplay ? 'exact' : 'auto'}"/></w:pPr></w:pPrDefault></w:docDefaults>`
  const paragraphStyle = (id: string, name: string, pPr: string, rPr = '', extra = '') =>
    `<w:style w:type="paragraph"${id === 'Normal' ? ' w:default="1"' : ''} w:customStyle="${/^(Normal|Title|Subtitle|Heading\d|Header)$/.test(id) ? 0 : 1}" w:styleId="${id}"><w:name w:val="${escape(name)}"/>${id === 'Normal' ? '' : '<w:basedOn w:val="Normal"/>'}${extra}<w:qFormat/><w:pPr>${pPr}</w:pPr>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}</w:style>`
  const kinds = new Set<Kind>([...writer.draft.template.kinds, ...writer.usedKinds])
  const elementStyles = [...kinds].filter(kind => !['image', 'table', 'dual'].includes(kind)).map(kind => {
    const item = layout(kind, format, width)
    const spacing = `<w:spacing w:before="${points(item.before)}" w:after="${points(item.after)}" w:line="${item.exact ? points(item.line) : Math.round(item.line * 240)}" w:lineRule="${item.exact ? 'exact' : 'auto'}"/>`
    const ind = item.left || item.right ? `<w:ind w:left="${inches(item.left)}" w:right="${inches(item.right)}"/>` : ''
    const pPr = `${keepWithNext.includes(kind) ? '<w:keepNext/>' : ''}${spacing}${ind}${item.align ? `<w:jc w:val="${item.align}"/>` : ''}${kind === 'title' || kind === 'section' || kind === 'act' || kind === 'scene' ? `<w:outlineLvl w:val="${kind === 'title' || kind === 'act' ? 0 : 1}"/>` : ''}`
    const rPr = `${bold.includes(kind) ? '<w:b/><w:bCs/>' : ''}${format !== 'freeform' && uppercase.includes(kind) ? '<w:caps/>' : ''}${item.size ? `<w:sz w:val="${Math.round(item.size * 2)}"/><w:szCs w:val="${Math.round(item.size * 2)}"/>` : ''}${item.underline ? '<w:u w:val="single"/>' : ''}`
    const next = kind === 'scene' || kind === 'act' ? '<w:next w:val="ScriptAction"/>' : ''
    return paragraphStyle(styleId(kind), blockNames[kind], pPr, rPr, next)
  })
  const center = '<w:jc w:val="center"/>'
  const titleStylesXml = [
    paragraphStyle(titleStyles.title, 'Title page: title', `<w:spacing w:after="480"/>${center}`, '<w:b/><w:bCs/><w:caps/>'),
    paragraphStyle(titleStyles.credit, 'Title page: credit', `<w:spacing w:after="480"/>${center}`),
    paragraphStyle(titleStyles.author, 'Title page: author', `<w:spacing w:after="480"/>${center}`),
    paragraphStyle(titleStyles.source, 'Title page: source', `<w:spacing w:after="480"/>${center}`),
    paragraphStyle(titleStyles.contact, 'Title page: contact', ''),
    `<w:style w:type="character" w:customStyle="1" w:styleId="${titleStyles.date}Char"><w:name w:val="Title page: date"/></w:style>`,
  ]
  const built = [
    paragraphStyle('Normal', 'Normal', ''),
    paragraphStyle('Header', 'header', ''),
    paragraphStyle('Title', 'Title', '<w:spacing w:before="240" w:after="240"/><w:outlineLvl w:val="0"/>', '<w:b/><w:bCs/><w:sz w:val="40"/><w:szCs w:val="40"/>'),
    paragraphStyle('Subtitle', 'Subtitle', '<w:spacing w:after="240"/>', '<w:sz w:val="28"/><w:szCs w:val="28"/>'),
    ...[1, 2, 3].map(level => paragraphStyle(`Heading${level}`, `heading ${level}`, `<w:keepNext/><w:spacing w:before="${[360, 280, 240][level - 1]}" w:after="120"/><w:outlineLvl w:val="${level - 1}"/>`, `<w:b/><w:bCs/><w:sz w:val="${[32, 28, 26][level - 1]}"/><w:szCs w:val="${[32, 28, 26][level - 1]}"/>`)),
    paragraphStyle(spacerStyle, 'Space after table', '<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>', '<w:sz w:val="2"/><w:szCs w:val="2"/>'),
    paragraphStyle(tabStyle, 'Tab name', '<w:keepNext/><w:spacing w:before="0" w:after="240"/><w:outlineLvl w:val="0"/>', '<w:b/><w:bCs/><w:sz w:val="28"/><w:szCs w:val="28"/>', ''),
    `<w:style w:type="table" w:customStyle="1" w:styleId="${dualStyle}"><w:name w:val="Dual dialogue"/><w:tblPr><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="144" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>`,
    '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="185C92"/><w:u w:val="single"/></w:rPr></w:style>',
  ]
  return `${declaration}<w:styles ${namespaces}>${defaults}${[...built, ...elementStyles, ...titleStylesXml].join('')}</w:styles>`
}

const numberingPart = () => `${declaration}<w:numbering ${namespaces}>`
  + '<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>'
  + '<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>'
  + '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>'

/** Writes the tabs, in order, as one .docx file. checkWord says beforehand what Word has no place for. */
export function exportWord(draft: Draft, tabs: DocumentTab[]): Uint8Array {
  const page = draft.page ?? formatPage(draft.template.format)
  const writer = new WordWriter(draft, page)
  const blocks = tabs.flatMap(tab => tab.blocks)
  const labels = draft.sceneNumbers ? sceneLabels(blocks, tabs.every(tab => tab.locked?.scenes)) : new Map<number, string>()
  let index = 0
  const body = tabs.map((tab, order) => {
    // Several tabs run on, each starting on a new page under its name, as Print all tabs shows them.
    const heading = tabs.length > 1 ? `<w:p><w:pPr><w:pStyle w:val="${tabStyle}"/>${order ? '<w:pageBreakBefore/>' : ''}</w:pPr>${textRuns(tab.name)}</w:p>` : ''
    return heading + tab.blocks.map(block => {
      const number = labels.get(index++)
      return writer.paragraph(block, block.kind === 'scene' ? number : undefined)
    }).join('')
  }).join('')

  const headers = [writer.relation('header', 'header1.xml'), writer.relation('header', 'header2.xml')]
  const margins = page.margins
  const section = (extra = '') => `<w:sectPr><w:headerReference w:type="default" r:id="${headers[0]}"/><w:headerReference w:type="first" r:id="${headers[1]}"/>`
    + `<w:pgSz w:w="${inches(page.width)}" w:h="${inches(page.height)}"/>`
    + `<w:pgMar w:top="${inches(margins.top)}" w:right="${inches(margins.right)}" w:bottom="${inches(margins.bottom)}" w:left="${inches(margins.left)}" w:header="${inches(margins.top / 2)}" w:footer="${inches(margins.bottom / 2)}" w:gutter="0"/>`
    + `${extra}<w:titlePg/></w:sectPr>`
  const title = draft.titlePage && Object.values(draft.titlePage).some(value => value.trim()) ? draft.titlePage : undefined
  // The title page is a section of its own, so the script's pages count from 1.
  const titleSection = title ? `${writer.titlePage(title)}<w:p><w:pPr>${section()}</w:pPr></w:p>` : ''
  const document = `${declaration}<w:document ${namespaces}><w:body>${titleSection}${body || '<w:p/>'}${section('<w:pgNumType w:start="1"/>')}</w:body></w:document>`

  const styles = stylesPart(writer)
  if (writer.lists) writer.relation('numbering', 'numbering.xml')
  const types = new Set(writer.images.map(image => image.type))
  const files: Zippable = {
    '[Content_Types].xml': strToU8(`${declaration}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + [...types].map(type => `<Default Extension="${type === 'jpeg' ? 'jpg' : type}" ContentType="image/${type}"/>`).join('')
      + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
      + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
      + '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>'
      + '<Override PartName="/word/fontTable.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml"/>'
      + (writer.lists ? '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' : '')
      + '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>'
      + '<Override PartName="/word/header2.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>'
      + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
      + '</Types>'),
    '_rels/.rels': strToU8(`${declaration}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
      + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>'),
    'docProps/core.xml': strToU8(`${declaration}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">`
      + `<dc:title>${escape(draft.name)}</dc:title><dcterms:modified xsi:type="dcterms:W3CDTF">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</dcterms:modified></cp:coreProperties>`),
    'word/document.xml': strToU8(document),
    'word/styles.xml': strToU8(styles),
    'word/settings.xml': strToU8(`${declaration}<w:settings ${namespaces}><w:defaultTabStop w:val="720"/><w:characterSpacingControl w:val="doNotCompress"/>`
      + `<w:docVars><w:docVar w:name="${formatVariable}" w:val="${draft.template.format}"/></w:docVars><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`),
    // Word uses Courier New wherever Courier Prime isn't installed.
    'word/fontTable.xml': strToU8(`${declaration}<w:fonts ${namespaces}><w:font w:name="Courier Prime"><w:altName w:val="Courier New"/><w:family w:val="modern"/><w:pitch w:val="fixed"/></w:font><w:font w:name="Courier New"><w:family w:val="modern"/><w:pitch w:val="fixed"/></w:font></w:fonts>`),
    'word/header1.xml': strToU8(headerPart(page.header, page.pageNumbers, writer.width)),
    'word/header2.xml': strToU8(headerPart(page.header, false, writer.width)),
    ...(writer.lists ? { 'word/numbering.xml': strToU8(numberingPart()) } : {}),
    ...Object.fromEntries(writer.images.map(image => [`word/media/${image.name}`, [image.data, { level: 0 }]])),
  }
  files['word/_rels/document.xml.rels'] = strToU8(`${declaration}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
    + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>'
    + '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable" Target="fontTable.xml"/>'
    + `${writer.relations.join('')}</Relationships>`)
  return zipSync(files, { level: 6, mtime: new Date('2026-01-01T00:00:00Z') })
}

