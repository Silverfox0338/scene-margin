import { orderedTabs } from './documentTabs'
import { alignments, createDraft, dualLimit, fontFamilies, outlineKinds, speechKinds, isListKind, mainTab, newId, normalizeColor, synopsisLimit, templates, within, type Alignment, type Block, type DocumentTab, type DualDialogue, type Draft, type Kind, type ScriptComment, type TextFormat, type TextSpan } from './model'
import { formatPage, resizePage, type PageSetup, type TitlePage } from './page'
import { cleanSceneNumber, sceneLabels } from './sceneNumbers'
import { tableLines } from './tableModel'

/** Final Draft's own names. Anything without an equivalent becomes Action, so no text is lost. */
const typeNames: Partial<Record<Kind, string>> = {
  scene: 'Scene Heading', segment: 'Scene Heading', act: 'New Act', character: 'Character', speaker: 'Character',
  dialogue: 'Dialogue', voiceover: 'Dialogue', parenthetical: 'Parenthetical', transition: 'Transition', shot: 'Shot', title: 'General', section: 'General',
}
const kindNames: Record<string, Kind> = {
  'scene heading': 'scene', action: 'action', general: 'action', character: 'character', dialogue: 'dialogue', lyrics: 'dialogue', singing: 'dialogue',
  parenthetical: 'parenthetical', transition: 'transition', shot: 'shot', 'new act': 'act', 'end of act': 'act',
}
const styleNames: [TextFormat, string][] = [['bold', 'Bold'], ['italic', 'Italic'], ['underline', 'Underline'], ['strike', 'Strikeout']]

const direct = (element: Element | undefined, tag: string) => Array.from(element?.children ?? []).filter(child => child.localName === tag)
const first = (element: Element | undefined, tag: string) => direct(element, tag)[0]

/** A scene heading's summary, which Final Draft keeps in its scene properties. */
function readSummary(paragraph: Element) {
  const lines = direct(first(first(paragraph, 'SceneProperties'), 'Summary'), 'Paragraph')
    .map(line => direct(line, 'Text').map(text => text.textContent ?? '').join('').replace(/\r\n?/g, '\n'))
  return lines.join('\n').trim().slice(0, synopsisLimit)
}

/** Final Draft writes 16 bits for each color channel. */
function readColor(value: string | null) {
  const channels = value?.match(/^#([\da-f]{2})[\da-f]{2}([\da-f]{2})[\da-f]{2}([\da-f]{2})[\da-f]{2}$/i)
  return normalizeColor(channels ? `#${channels.slice(1).join('')}` : value)
}
const writeColor = (value: string) => `#${value.slice(1).replace(/../g, '$&$&')}`.toUpperCase()

/** Element types whose settings print them in capitals, such as Scene Heading. Final Draft keeps the text as typed. */
type Capitals = Set<string>
const elementType = (element: Element) => (element.getAttribute('Type') ?? '').trim().toLowerCase()
const readCapitals = (root: Element): Capitals => new Set(direct(root, 'ElementSettings')
  .filter(settings => (first(settings, 'FontSpec')?.getAttribute('Style') ?? '').split('+').includes('AllCaps')).map(elementType))

function readParagraph(paragraph: Element, capitals: Capitals = new Set()): Block {
  const type = elementType(paragraph)
  const kind = kindNames[type] ?? 'action'
  let text = ''
  const spans: TextSpan[] = []
  for (const piece of direct(paragraph, 'Text')) {
    const styles = (piece.getAttribute('Style') ?? '').split('+')
    const raw = (piece.textContent ?? '').replace(/\r\n?|\u2028/g, '\n')
    const value = styles.includes('AllCaps') || capitals.has(type) ? raw.toUpperCase() : raw
    if (!value) continue
    const from = text.length
    text += value
    const formats = styleNames.filter(([, name]) => styles.includes(name)).map(([format]) => format)
    const ink = readColor(piece.getAttribute('Color'))
    const paper = readColor(piece.getAttribute('Background'))
    const font = fontFamilies.find(name => name !== 'Courier Prime' && name === piece.getAttribute('Font'))
    const size = Math.round(Number(piece.getAttribute('Size')))
    const color = ink === '#000000' ? undefined : ink
    const highlightColor = paper === '#ffffff' ? undefined : paper
    if (highlightColor) formats.push('highlight')
    const sized = within(size, 6, 96) && size !== 12
    if (formats.length || color || font || sized) spans.push({ from, to: text.length, formats, ...(color ? { color } : {}),
      ...(highlightColor ? { highlightColor } : {}), ...(font ? { font } : {}), ...(sized ? { size } : {}) })
  }
  if (text.length > 250_000) throw new Error('This Final Draft file contains a paragraph that is too long.')
  const named = (paragraph.getAttribute('Alignment') ?? '').toLowerCase()
  const alignment = named === 'full' ? 'justify' : alignments.find(item => item === named)
  const usual: Alignment = kind === 'transition' ? 'right' : kind === 'act' ? 'center' : 'left'
  return { kind, text, ...(spans.length ? { spans } : {}), ...(alignment && alignment !== usual ? { alignment } : {}) }
}

function readPage(root: Element): PageSetup {
  const page = formatPage('film')
  const layout = first(root, 'PageLayout')
  const size = first(layout, 'PageSize')
  const action = first(direct(root, 'ElementSettings').find(item => item.getAttribute('Type') === 'Action'), 'ParagraphSpec')
  const read = (element: Element | undefined, name: string, scale: number, low: number, high: number, usual: number) => {
    const value = Number(element?.getAttribute(name) || NaN) / scale
    return within(value, low, high) ? value : usual
  }
  const width = read(size, 'Width', 1, 3, 24, page.width)
  const height = read(size, 'Height', 1, 3, 24, page.height)
  const end = read(action, 'RightIndent', 1, 1, width, width - page.margins.right)
  const margins = {
    top: read(layout, 'TopMargin', 72, .25, height / 2, page.margins.top), bottom: read(layout, 'BottomMargin', 72, .25, height / 2, page.margins.bottom),
    left: read(action, 'LeftIndent', 1, .25, width / 2, page.margins.left), right: Math.max(.25, width - end),
  }
  return resizePage({ ...page, width, height, margins }, width, height)
}

const datePattern = /\b(?:19|20)\d\d\b|\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/
const creditPattern = /\bby\b|^(?:screenplay|teleplay|story|written|created|adapted)\b/i

/** Title pages are loose paragraphs in Final Draft, so their parts are told apart by place and wording. */
function readTitlePage(root: Element): TitlePage | undefined {
  const lines = direct(first(first(root, 'TitlePage'), 'Content'), 'Paragraph')
    .map(paragraph => ({ text: readParagraph(paragraph).text.trim(), centered: paragraph.getAttribute('Alignment') === 'Center' })).filter(line => line.text)
  if (!lines.length) return
  const centered = lines.filter(line => line.centered).map(line => line.text)
  const rest = lines.filter(line => !line.centered).map(line => line.text)
  const [title = '', ...below] = centered
  const credit = below[0] && creditPattern.test(below[0]) ? below.shift()! : ''
  const author = credit ? below.shift() ?? '' : below.shift() ?? ''
  const dated = rest.findIndex(line => line.length < 60 && datePattern.test(line) && !line.includes('@'))
  const date = dated < 0 ? '' : rest.splice(dated, 1)[0]
  const fit = (value: string) => value.slice(0, 600)
  return { title: fit(title), credit: fit(credit), author: fit(author), source: fit(below.join('\n')), date: fit(date), contact: fit(rest.join('\n')) }
}

/** The two speeches of a DualDialogue element, split at its second character name. Anything else is read one speaker after the other. */
function readDual(paragraphs: Element[], read: Map<Element, Block>, capitals: Capitals): DualDialogue | undefined {
  const pairs = paragraphs.map(paragraph => [paragraph, readParagraph(paragraph, capitals)] as const).filter(([, block]) => block.text.trim() || block.kind !== 'action')
  const blocks = pairs.map(([, block]) => block)
  const second = blocks.findIndex((block, index) => index > 0 && block.kind === 'character')
  if (blocks[0]?.kind !== 'character' || second < 0 || blocks.length > 2 * dualLimit) return
  const sides: DualDialogue = [blocks.slice(0, second), blocks.slice(second)]
  if (!sides.every(side => side.length <= dualLimit && side.every(block => speechKinds.includes(block.kind)))) return
  pairs.forEach(([paragraph, block]) => read.set(paragraph, block))
  return sides
}

/*
 * Script notes. Final Draft has kept them two ways: inside the paragraph they belong to, or together in a ScriptNotes
 * element that points into the script by character position. Positions count the text of every paragraph in Content,
 * dual dialogue included, with one character between paragraphs. Range is read as start and length.
 */
const noteLimit = 500

/** Puts a comment anchor on text from..to of a block, splitting its spans where needed. */
export function anchorBlock(block: Block, from: number, to: number, id: string) {
  from = Math.max(0, Math.min(from, block.text.length))
  to = Math.max(from, Math.min(to, block.text.length))
  if (to <= from) return
  const spans = block.spans ?? []
  const cuts = [...new Set([0, block.text.length, from, to, ...spans.flatMap(span => [span.from, span.to])])].sort((a, b) => a - b)
  const result: TextSpan[] = []
  for (let index = 0; index < cuts.length - 1; index++) {
    const [start, end] = [cuts[index], cuts[index + 1]]
    const found = spans.find(span => span.from <= start && span.to >= end)
    const inside = start >= from && end <= to
    if (!found && !inside) continue
    const span: TextSpan = found ? { ...found, from: start, to: end, formats: [...found.formats] } : { from: start, to: end, formats: [] }
    if (inside) span.commentIds = [...new Set([...(span.commentIds ?? []), id])]
    result.push(span)
  }
  block.spans = result
}

const noteBody = (note: Element) => {
  const lines = Array.from(note.getElementsByTagName('Paragraph'), paragraph => direct(paragraph, 'Text').map(text => text.textContent ?? '').join(''))
  return (lines.length ? lines.join('\n') : note.textContent ?? '').replace(/\r\n?|\u2028/g, '\n').trim().slice(0, 2000)
}
const noteDate = (note: Element) => {
  for (const name of ['Created', 'DateTime', 'Date', 'Modified']) {
    const time = Date.parse(note.getAttribute(name) ?? '')
    if (within(time, 0, Date.now() + 86_400_000)) return time
  }
  return Date.now()
}

function readNotes(root: Element, content: Element, read: Map<Element, Block>) {
  const located: { block?: Block; start: number; length: number }[] = []
  let offset = 0
  const walk = (paragraphs: Element[]) => paragraphs.forEach(paragraph => {
    const pair = first(paragraph, 'DualDialogue')
    if (pair) walk(direct(pair, 'Paragraph'))
    if (pair && !direct(paragraph, 'Text').length) return
    const length = direct(paragraph, 'Text').reduce((sum, text) => sum + (text.textContent ?? '').replace(/\r\n?/g, '\n').length, 0)
    located.push({ block: read.get(paragraph), start: offset, length })
    offset += length + 1
  })
  walk(direct(content, 'Paragraph'))
  const comments: ScriptComment[] = []
  let dropped = 0
  const add = (note: Element, block: Block | undefined, from = 0, to = block?.text.length ?? 0) => {
    const body = noteBody(note)
    if (!body || comments.length >= noteLimit) { dropped += body ? 1 : 0; return }
    const comment: ScriptComment = { id: newId(), body, quote: '', createdAt: noteDate(note) }
    if (block && block.text.trim() && to > from) {
      anchorBlock(block, from, to, comment.id)
      comment.quote = block.text.slice(from, to).slice(0, 400)
    }
    comments.push(comment)
  }
  const inline = new Set<Element>()
  for (const [paragraph, block] of read) for (const note of direct(paragraph, 'ScriptNote')) { inline.add(note); add(note, block) }
  for (const note of Array.from(root.getElementsByTagName('ScriptNote'))) {
    if (inline.has(note) || note.parentElement?.closest('ScriptNote')) continue
    const where = (note.getAttribute('Range') || note.getAttribute('Position') || '').trim()
    const [start, length = 0] = where ? where.split(',').map(Number) : [NaN]
    const place = Number.isInteger(start) && start >= 0 ? located.filter(item => item.start <= start).at(-1) : undefined
    if (!place?.block || start > place.start + place.length) { add(note, undefined); continue }
    const from = start - place.start
    const to = Math.min(place.length, from + (Number.isFinite(length) ? Math.max(0, length) : 0))
    // A note at a single point marks its whole paragraph, because an anchor needs some text to hold on to.
    add(note, place.block, ...(to > from ? [from, to] : [0, place.length]))
  }
  return { comments, dropped }
}

export async function importFinalDraft(file: File): Promise<{ draft: Draft; note?: string }> {
  if (file.size > 20_000_000) throw new Error('Choose a Final Draft file under 20 MB.')
  const source = await file.text()
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('This Final Draft file contains unsupported XML.')
  const parsed = new DOMParser().parseFromString(source.replace(/^\ufeff/, ''), 'application/xml')
  const root = parsed.documentElement
  const content = first(root, 'Content')
  if (parsed.getElementsByTagName('parsererror').length || root.localName !== 'FinalDraft' || !content) throw new Error('Could not read this .fdx file. Try saving a fresh copy from Final Draft.')
  let flattened = false
  const numbered: Block[] = []
  const blocks: Block[] = []
  let count = 0
  const sources = new Map<Element, Block>()
  const capitals = readCapitals(root)
  const read = (paragraphs: Element[]) => {
    for (const paragraph of paragraphs) {
      const pair = first(paragraph, 'DualDialogue')
      if (pair) {
        const dual = readDual(direct(pair, 'Paragraph'), sources, capitals)
        count += dual ? dual[0].length + dual[1].length : 0
        if (dual) blocks.push({ kind: 'dual', text: '', dual })
        else { flattened = true; read(direct(pair, 'Paragraph')) }
      }
      if (pair && !direct(paragraph, 'Text').length) continue
      const block = readParagraph(paragraph, capitals)
      const number = cleanSceneNumber(paragraph.getAttribute('Number'))
      if (block.kind === 'scene' && block.text.trim() && number) { block.sceneNumber = number; numbered.push(block) }
      const summary = outlineKinds.includes(block.kind) ? readSummary(paragraph) : ''
      if (summary) block.synopsis = summary
      sources.set(paragraph, block)
      blocks.push(block)
      if (blocks.length + count > 20_000) throw new Error('This Final Draft file has too many paragraphs.')
    }
  }
  read(direct(content, 'Paragraph'))
  const { comments, dropped } = readNotes(root, content, sources)
  const used = new Set(blocks.map(block => block.kind))
  const base = templates.find(item => item.format === (used.has('act') ? 'tv' : 'film'))!
  const template = { ...base, kinds: [...base.kinds, ...(used.has('shot') ? ['shot' as const] : [])] }
  const sceneNumbers = numbered.length > 0
  // Numbers that run 1, 2, 3 in order need fixing no more than automatic ones do, and left automatic they keep counting as scenes are added.
  const automatic = sceneLabels(blocks.map(({ sceneNumber, ...block }) => block))
  if (sceneNumbers && automatic.size === numbered.length && [...automatic.values()].every((label, order) => label === numbered[order].sceneNumber)) {
    numbered.forEach(block => { delete block.sceneNumber })
  }
  const titlePage = readTitlePage(root)
  const name = file.name.replace(/\.fdx$/i, '').trim().slice(0, 100) || 'Imported script'
  const notes = [
    flattened && 'Side-by-side dialogue that didn’t hold two speeches was placed one speaker after the other.',
    dropped > 0 && `${dropped} script note${dropped === 1 ? '' : 's'} past the first ${noteLimit} weren’t imported.`,
  ].filter(Boolean)
  const tab = mainTab(blocks.length ? blocks : [{ kind: 'scene', text: '' }])
  return {
    draft: { ...createDraft(name, template), tabs: [comments.length ? { ...tab, comments } : tab], page: readPage(root),
      ...(titlePage ? { titlePage } : {}), ...(sceneNumbers ? { sceneNumbers } : {}) },
    ...(notes.length ? { note: notes.join(' ') } : {}),
  }
}

// Characters XML cannot hold are dropped; a stray one would make the whole file unreadable.
const escape = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|\p{Cs}/gu, '')
  .replace(/[&<>"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]!)

function writeText(text: string, span?: TextSpan) {
  const styles = styleNames.filter(([format]) => span?.formats.includes(format)).map(([, name]) => name)
  const highlight = span?.formats.includes('highlight') ? span.highlightColor ?? '#fff09a' : undefined
  const attributes = [styles.length && `Style="${styles.join('+')}"`, span?.color && `Color="${writeColor(span.color)}"`,
    highlight && `Background="${writeColor(highlight)}"`, span?.font && `Font="${span.font}"`, span?.size && `Size="${span.size}"`].filter(Boolean)
  return `<Text${attributes.map(item => ` ${item}`).join('')}>${escape(text)}</Text>`
}

function writeParagraph(type: string, block: Pick<Block, 'text' | 'spans' | 'alignment'>, extra = '', prefix = '', inside = '') {
  const { text, spans = [], alignment } = block
  const pieces: string[] = prefix ? [writeText(prefix)] : []
  let end = 0
  for (const span of spans) {
    if (span.from > end) pieces.push(writeText(text.slice(end, span.from)))
    pieces.push(writeText(text.slice(span.from, span.to), span))
    end = span.to
  }
  if (end < text.length || !pieces.length) pieces.push(writeText(text.slice(end)))
  const aligned = alignment ? ` Alignment="${alignment === 'justify' ? 'Full' : alignment[0].toUpperCase() + alignment.slice(1)}"` : ''
  return `<Paragraph${aligned}${extra} Type="${type}">${inside}${pieces.join('')}</Paragraph>`
}

/** Writes one tab, or several in order. checkFinalDraft says beforehand what Final Draft has no place for. */
export function exportFinalDraft(draft: Draft, tabs: DocumentTab[]) {
  let item = 0
  const blocks = tabs.flatMap(tab => tab.blocks)
  const labels = draft.sceneNumbers ? sceneLabels(blocks, tabs.every(tab => tab.locked?.scenes)) : new Map<number, string>()
  // Where each comment's anchored text sits, counted the way readNotes counts it.
  let offset = 0
  const anchors = new Map<string, [number, number]>()
  const place = (block: Pick<Block, 'text' | 'spans'>, prefix = '') => {
    for (const span of block.spans ?? []) for (const id of span.commentIds ?? []) {
      const [from, to] = [offset + prefix.length + span.from, offset + prefix.length + span.to]
      const known = anchors.get(id)
      anchors.set(id, known ? [Math.min(known[0], from), Math.max(known[1], to)] : [from, to])
    }
    offset += prefix.length + block.text.length + 1
  }
  const paragraph = (type: string, block: Pick<Block, 'text' | 'spans' | 'alignment' | 'synopsis'>, extra = '', prefix = '') => {
    place(block, prefix)
    const summary = type === 'Scene Heading' && block.synopsis
      ? `<SceneProperties><Summary>${block.synopsis.split('\n').map(line => `<Paragraph><Text>${escape(line)}</Text></Paragraph>`).join('')}</Summary></SceneProperties>` : ''
    return writeParagraph(type, block, extra, prefix, summary)
  }
  const paragraphs = blocks.flatMap((block, index) => {
    const { kind } = block
    item = kind === 'numbered' ? item + 1 : 0
    if (block.table) {
      return tableLines(block.table).map(text => paragraph('Action', { text }))
    }
    if (block.image) {
      return [paragraph('Action', { text: `[Image${block.image.alt ? `: ${block.image.alt}` : ''}]` })]
    }
    if (block.dual) {
      const side = (items: Block[]) => items.map(item => paragraph(typeNames[item.kind] ?? 'Action', item))
      return [`<Paragraph><DualDialogue>${[...side(block.dual[0]), ...side(block.dual[1])].join('')}</DualDialogue></Paragraph>`]
    }
    const numbered = labels.has(index) ? ` Number="${escape(labels.get(index)!)}"` : ''
    const prefix = kind === 'bullet' ? '• ' : kind === 'numbered' ? `${item}. ` : kind === 'checklist' ? block.checked ? '☑ ' : '☐ ' : ''
    return [paragraph(isListKind(kind) ? 'Action' : typeNames[kind] ?? 'Action', block, numbered, prefix)]
  })
  const notes = tabs.flatMap(tab => tab.comments ?? []).map((comment, index) => {
    const range = anchors.get(comment.id)
    const where = range ? ` Position="${range[0]}" Range="${range[0]},${range[1] - range[0]}"` : ''
    const body = comment.body.split('\n').map(text => `<Paragraph><Text>${escape(text)}</Text></Paragraph>`).join('')
    return `<ScriptNote Created="${new Date(comment.createdAt).toISOString()}" ID="${index + 1}"${where}>${body}</ScriptNote>`
  })
  const page = draft.page ?? formatPage(draft.template.format)
  const title = draft.titlePage
  const line = (text: string, alignment: Alignment) => text.trim() ? [writeParagraph('General', { text, alignment })] : []
  const titlePage = title ? `<TitlePage><Content>${[
    ...line(title.title, 'center'), ...line(title.credit, 'center'), ...line(title.author, 'center'), ...line(title.source, 'center'),
    ...title.contact.split('\n').flatMap(text => line(text, 'left')), ...line(title.date, 'right'),
  ].join('')}</Content></TitlePage>` : ''
  const content = `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<FinalDraft DocumentType="Script" Template="No" Version="5">
<Content>
${paragraphs.join('\n')}
</Content>
${titlePage}${notes.length ? `\n<ScriptNotes>\n${notes.join('\n')}\n</ScriptNotes>` : ''}
<ElementSettings Type="Action"><ParagraphSpec LeftIndent="${page.margins.left.toFixed(2)}" RightIndent="${(page.width - page.margins.right).toFixed(2)}"/></ElementSettings>
<PageLayout BottomMargin="${Math.round(page.margins.bottom * 72)}" FooterMargin="36" HeaderMargin="36" TopMargin="${Math.round(page.margins.top * 72)}"><PageSize Height="${page.height.toFixed(2)}" Width="${page.width.toFixed(2)}"/></PageLayout>
</FinalDraft>
`
  return content
}

export const tabsInOrder = (draft: Draft) => orderedTabs(draft.tabs).map(item => item.tab)
