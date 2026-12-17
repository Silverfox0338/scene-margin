import type { PageSetup, TitlePage } from './page'
import { cleanSceneNumber } from './sceneNumbers'
import { validWidths } from './tableModel'
import type { Npc } from './npcs'
import type { GameVariable } from './variables'

export const blockNames = {
  scene: 'Scene heading', act: 'Act', action: 'Action', character: 'Character',
  dialogue: 'Dialogue', parenthetical: 'Parenthetical', transition: 'Transition',
  direction: 'Stage direction', segment: 'Segment', speaker: 'Speaker', audio: 'Audio cue',
  shot: 'Shot', voiceover: 'Voiceover', screen: 'On-screen text', choice: 'Choice', outcome: 'Outcome',
  title: 'Title', section: 'Section heading', line: 'Dialogue line', bullet: 'Bullet', numbered: 'Numbered line', checklist: 'Checklist item', image: 'Image', table: 'Table', dual: 'Dual dialogue',
} as const

export type Kind = keyof typeof blockNames
export const textFormats = ['bold', 'italic', 'underline', 'strike', 'highlight'] as const
export type TextFormat = typeof textFormats[number]
export const alignments = ['left', 'center', 'right', 'justify'] as const
export type Alignment = typeof alignments[number]
export const fontFamilies = ['Courier Prime', 'Arial', 'Georgia', 'Times New Roman', 'Verdana', 'Segoe UI'] as const
export type FontFamily = typeof fontFamilies[number]
export const paragraphStyles = ['title', 'subtitle', 'heading1', 'heading2', 'heading3'] as const
export type ParagraphStyle = typeof paragraphStyles[number]
export const listKinds = ['bullet', 'numbered', 'checklist'] as const
export type TextSpan = {
  from: number; to: number; formats: TextFormat[]; color?: string; highlightColor?: string;
  font?: FontFamily; size?: number; href?: string; commentIds?: string[];
  /** The revision set this text was added in. */
  revision?: string;
}
export type ParagraphFormatting = {
  alignment?: Alignment; indent?: number; paragraphStyle?: ParagraphStyle; lineHeight?: number; spaceAfter?: number;
}
export type EmbeddedImage = { src: string; alt: string }
/**
 * sceneNumber is a number the writer fixed, such as 12A. Scene headings without one are numbered automatically.
 * synopsis and status belong to outline headings: a short summary of what happens, and how far along the part is.
 * sceneId names a scene heading that a choice leads to, and target is the sceneId a choice leads to. Both belong
 * to blocks in the tab's own list, never inside a table or dual dialogue.
 */
export type Block = ParagraphFormatting & PageLock & { kind: Kind; text: string; spans?: TextSpan[]; checked?: boolean; sceneNumber?: string;
  synopsis?: string; status?: SceneStatus; image?: EmbeddedImage; table?: ScriptTable; dual?: DualDialogue;
  /** The latest revision set that changed this block without adding text, such as a deletion or a new element type. */
  revision?: string; sceneId?: string; target?: string }
/**
 * A locked page that starts in this block: its label, such as 12 or 12A, and how far into the block's text it starts.
 * Only blocks of a tab whose pages are locked carry one.
 */
export type PageLock = { pageLock?: string; pageLockAt?: number }
/** A round of changes to a script in production, printed on its own color of paper. */
export type RevisionSet = { id: string; name: string; color: string; date: string }
/** The revision sets of a project in order, the one changes are marked with, and whether they are being marked now. */
export type Revisions = { sets: RevisionSet[]; current?: string; marking?: boolean }
/** Locked scene numbers and pages of one tab. pages lists every page label at the time they were locked. */
export type TabLocks = { scenes?: boolean; pages?: string[] }
export type SceneStatus = 'outlined' | 'drafted' | 'revise' | 'done'
/** Two speeches spoken at the same time, printed side by side: the left one first. */
export type DualDialogue = [Block[], Block[]]
/** A grid whose cells hold ordinary script paragraphs. Widths are shares of the text width. */
export type TableCell = { blocks: Block[]; colspan?: number; rowspan?: number }
export type ScriptTable = { rows: TableCell[][]; widths?: number[] }
export type ScriptComment = { id: string; body: string; quote: string; createdAt: number; resolved?: boolean }
export type Format = 'film' | 'tv' | 'stage' | 'podcast' | 'video' | 'game' | 'freeform'
export type Template = {
  id: string; format: Format; name: string; description: string; kinds: Kind[]; blocks: Block[]
}
export type DocumentTab = { id: string; name: string; parentId: string | null; blocks: Block[]; comments?: ScriptComment[];
  /** A format for this tab alone, such as a podcast episode in a film project. Without it, the tab uses the project's. */
  format?: Format;
  locked?: TabLocks;
  /** Where scenes were placed by hand in the dialog graph, by scene ID (start for the lines before the first heading). Layout only. */
  graphLayout?: Record<string, { x: number; y: number }> }
export type Draft = { id: string; name: string; template: Template; tabs: DocumentTab[]; updatedAt: number; revision?: string;
  page?: PageSetup; titlePage?: TitlePage; sceneNumbers?: boolean;
  /** Words spell check should accept in this script, such as invented names. */
  dictionary?: string[];
  revisions?: Revisions;

  /** Variables that game script choices check and change, shared by every tab. */
  variables?: GameVariable[];
  /** Profiles for the characters of a game script, by the name in their cues. */
  npcs?: Npc[] }
export type LegacyDraft = Omit<Draft, 'tabs'> & { blocks: Block[] }

export const formats: Format[] = ['film', 'tv', 'stage', 'podcast', 'video', 'game', 'freeform']
export const outlineKinds: Kind[] = ['act', 'scene', 'segment', 'shot', 'section']
export const sceneStatuses: SceneStatus[] = ['outlined', 'drafted', 'revise', 'done']
export const statusNames: Record<SceneStatus, string> = { outlined: 'Outlined', drafted: 'Drafted', revise: 'Needs work', done: 'Done' }
export const isSceneStatus = (value: unknown): value is SceneStatus => sceneStatuses.includes(value as SceneStatus)
export const synopsisLimit = 2000
/** Blocks that hold other blocks or a picture, rather than text of their own. A template never lists them. */
export const embedKinds: Kind[] = ['image', 'table', 'dual']
/** What one side of dual dialogue can hold. */
export const speechKinds: Kind[] = ['character', 'parenthetical', 'dialogue']
export const dualLimit = 200

export const templates: Template[] = [
  {
    id: 'film', format: 'film', name: 'Film', description: 'Screenplay scenes, action, and dialogue.',
    kinds: ['scene', 'action', 'character', 'dialogue', 'parenthetical', 'transition'],
    blocks: [{ kind: 'scene', text: 'INT. LOCATION - DAY' }, { kind: 'action', text: '' }],
  },
  {
    id: 'tv', format: 'tv', name: 'Television', description: 'A teaser and act structure for an episode.',
    kinds: ['act', 'scene', 'action', 'character', 'dialogue', 'parenthetical', 'transition'],
    blocks: [{ kind: 'act', text: 'TEASER' }, { kind: 'scene', text: 'INT. LOCATION - DAY' }, { kind: 'action', text: '' }, { kind: 'act', text: 'ACT ONE' }, { kind: 'scene', text: 'EXT. LOCATION - DAY' }, { kind: 'action', text: '' }],
  },
  {
    id: 'stage', format: 'stage', name: 'Stage play', description: 'Acts, scenes, and directions for the stage.',
    kinds: ['act', 'scene', 'direction', 'character', 'dialogue', 'parenthetical'],
    blocks: [{ kind: 'act', text: 'ACT I' }, { kind: 'scene', text: 'SCENE 1' }, { kind: 'direction', text: '' }, { kind: 'character', text: '' }, { kind: 'dialogue', text: '' }],
  },
  {
    id: 'podcast', format: 'podcast', name: 'Podcast', description: 'Segments, speakers, and production cues.',
    kinds: ['segment', 'speaker', 'dialogue', 'audio', 'action'],
    blocks: [{ kind: 'segment', text: 'INTRO' }, { kind: 'audio', text: 'Opening music' }, { kind: 'speaker', text: 'HOST' }, { kind: 'dialogue', text: '' }, { kind: 'segment', text: 'MAIN SEGMENT' }],
  },
  {
    id: 'video', format: 'video', name: 'Video', description: 'Plan shots, voiceover, and on-screen copy.',
    kinds: ['shot', 'action', 'voiceover', 'screen', 'audio', 'transition'],
    blocks: [{ kind: 'shot', text: 'OPENING SHOT' }, { kind: 'action', text: '' }, { kind: 'voiceover', text: '' }, { kind: 'screen', text: '' }],
  },
  {
    id: 'game', format: 'game', name: 'Game narrative', description: 'Write interactive dialogue and player choices.',
    kinds: ['scene', 'action', 'character', 'dialogue', 'choice', 'outcome', 'audio'],
    blocks: [{ kind: 'scene', text: 'OPENING ENCOUNTER' }, { kind: 'action', text: '' }, { kind: 'character', text: 'NPC' }, { kind: 'dialogue', text: '' }, { kind: 'choice', text: '' }, { kind: 'outcome', text: '' }],
  },
  {
    id: 'freeform', format: 'freeform', name: 'Freeform script', description: 'Mix inline dialogue, action, headings, and notes on the same page.',
    kinds: ['action', 'line', 'title', 'section', 'bullet', 'numbered', 'scene', 'direction'], blocks: [{ kind: 'action', text: '' }],
  },
]

/** The format and element types a tab is written in: its own format if it has one, or the project's. */
export function tabTemplate(draft: Pick<Draft, 'template'>, tab: Pick<DocumentTab, 'format'>): Template {
  if (!tab.format || tab.format === draft.template.format) return draft.template
  return templates.find(template => template.format === tab.format) ?? draft.template
}

/** For each element type, the types that play the same part in other formats, closest first. */
const counterparts: Partial<Record<Kind, Kind[]>> = {
  scene: ['scene', 'segment', 'shot', 'section'], segment: ['segment', 'scene', 'shot', 'section'], shot: ['shot', 'scene', 'segment', 'section'],
  act: ['act', 'section', 'title', 'segment', 'scene'], section: ['section', 'act', 'segment', 'scene', 'shot'], title: ['title', 'act', 'section', 'segment', 'scene'],
  character: ['character', 'speaker'], speaker: ['speaker', 'character'],
  dialogue: ['dialogue', 'voiceover', 'line'], voiceover: ['voiceover', 'dialogue', 'line'], line: ['line', 'dialogue', 'voiceover'],
  action: ['action', 'direction'], direction: ['direction', 'action'], parenthetical: ['parenthetical', 'direction'],
  transition: ['transition'], audio: ['audio'], screen: ['screen'], choice: ['choice'], outcome: ['outcome'],
}

/** The element type that does the same job in a format with these types, or its ordinary paragraph. */
export function convertKind(kind: Kind, kinds: Kind[]): Kind {
  if (kinds.includes(kind) || isListKind(kind) || embedKinds.includes(kind)) return kind
  return counterparts[kind]?.find(item => kinds.includes(item)) ?? plainKind(kinds)
}

/**
 * Moves blocks into a format with these element types, each becoming its nearest match. Details only some types
 * can carry, such as a scene number, stay where the new type allows them. Dual dialogue splits into one speech after
 * the other where the format has no speakers.
 */
export function convertBlocks(blocks: Block[], kinds: Kind[]): Block[] {
  const speaks = speechKinds.every(kind => kinds.includes(kind))
  return blocks.flatMap((block): Block[] => {
    if (block.dual) {
      const sides = block.dual.map(side => convertBlocks(side, kinds))
      return speaks ? [{ ...block, dual: [sides[0], sides[1]] }] : [...sides[0], ...sides[1]]
    }
    if (block.table) return [{ ...block, table: { ...block.table, rows: block.table.rows.map(row => row.map(cell => ({ ...cell, blocks: convertBlocks(cell.blocks, kinds) }))) } }]
    const kind = convertKind(block.kind, kinds)
    if (kind === block.kind) return [block]
    const { sceneNumber, synopsis, status, sceneId, target, ...rest } = block
    return [{ ...rest, kind, ...(kind === 'scene' && sceneNumber ? { sceneNumber } : {}),
      ...(kind === 'scene' && sceneId ? { sceneId } : {}), ...(kind === 'choice' && target ? { target } : {}),
      ...(outlineKinds.includes(kind) ? { ...(synopsis ? { synopsis } : {}), ...(status ? { status } : {}) } : {}) }]
  })
}

/** The ordinary paragraph of a format. */
export const plainKind = (kinds: Kind[]): Kind => kinds.includes('action') ? 'action' : kinds.includes('direction') ? 'direction' : kinds[0]

export const freeformTemplate = templates[6]

export const firstDraft: Draft = {
  id: 'first-script', name: 'Untitled script', template: templates[0], updatedAt: 0,
  tabs: [mainTab([{ kind: 'scene', text: '' }])],
}

export function newId() {
  return 'id-' + Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function createDraft(name: string, template: Template): Draft {
  return { id: newId(), name, template, tabs: [mainTab(template.blocks)], updatedAt: Date.now() }
}

export function mainTab(blocks: Block[]): DocumentTab {
  return { id: 'main', name: 'Script', parentId: null, blocks }
}

export function normalizeDraft(draft: Draft | LegacyDraft): Draft {
  if ('tabs' in draft) return draft
  const { blocks, ...project } = draft
  return { ...project, tabs: [mainTab(blocks.length ? blocks : [{ kind: draft.template.kinds[0], text: '' }])] }
}

export function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || !value || Array.isArray(value)) throw new Error('Expected a JSON object.')
  return value as Record<string, unknown>
}

export function string(value: unknown, max: number, label: string, empty = false): string {
  if (typeof value !== 'string' || value.length > max || (!empty && !value.trim())) throw new Error(`Invalid ${label}.`)
  return value
}

export function list(value: unknown, max: number, label: string): unknown[] {
  if (!Array.isArray(value) || value.length > max) throw new Error(`Invalid ${label}.`)
  return value
}

export function isKind(value: unknown): value is Kind {
  return typeof value === 'string' && Object.hasOwn(blockNames, value)
}

export function isAlignment(value: unknown): value is Alignment {
  return alignments.some(item => item === value)
}

export function isListKind(value: unknown): value is typeof listKinds[number] {
  return listKinds.some(item => item === value)
}

export function isFontFamily(value: unknown): value is FontFamily {
  return fontFamilies.some(item => item === value)
}

export function isParagraphStyle(value: unknown): value is ParagraphStyle {
  return paragraphStyles.some(item => item === value)
}

export function within(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

export function safeLink(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2000) return
  try {
    const url = new URL(value)
    if (['https:', 'http:', 'mailto:', 'tel:'].includes(url.protocol) && !url.username && !url.password) return url.href
  } catch { return undefined }
}

export function isRevisionId(value: unknown): value is string {
  return typeof value === 'string' && /^id-[a-f0-9]{24}$/.test(value)
}

export function isCommentId(value: unknown): value is string {
  return typeof value === 'string' && /^id-[a-f0-9]{24}$/.test(value)
}

/** Scene IDs and choice targets have the same form as other IDs from newId. */
export const isSceneId = isCommentId

export const imageFileLimit = 2_000_000
export const projectImageLimit = 13_000_000
export function safeImageSource(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 2_667_000 && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
}

function parseImage(value: unknown): EmbeddedImage {
  const { src, alt } = object(value)
  if (!safeImageSource(src)) throw new Error('An image has an unsupported format or size.')
  return { src, alt: string(alt, 350, 'image description', true) }
}

export function parseComments(value: unknown): ScriptComment[] {
  const comments = list(value, 500, 'comments').map(entry => {
    const { id, body, quote, createdAt, resolved } = object(entry)
    if (!isCommentId(id) || !within(createdAt, 0, 8_640_000_000_000_000) || (resolved !== undefined && typeof resolved !== 'boolean')) throw new Error('A comment could not be read.')
    return { id, body: string(body, 2000, 'comment text'), quote: string(quote, 400, 'quoted text', true), createdAt, resolved }
  })
  if (new Set(comments.map(comment => comment.id)).size !== comments.length) throw new Error('A comment ID is duplicated.')
  return comments
}

export function normalizeColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  if (/^#[\da-f]{6}$/i.test(value)) return value.toLowerCase()
  const rgb = value.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i)
  if (rgb && rgb.slice(1).every(channel => Number(channel) <= 255)) {
    return '#' + rgb.slice(1).map(channel => Number(channel).toString(16).padStart(2, '0')).join('')
  }
}

function parseSpans(value: unknown, textLength: number): TextSpan[] {
  let end = 0
  return list(value, textLength, 'formatting spans').map(entry => {
    const { from, to, formats, color, highlightColor, font, size, href, commentIds, revision } = object(entry)
    if (typeof from !== 'number' || typeof to !== 'number' || !Number.isInteger(from) || !Number.isInteger(to) || from < end || to <= from || to > textLength) {
      throw new Error('A formatting span is outside its script text.')
    }
    end = to
    const styles = list(formats, textFormats.length, 'text formats')
    const valid = textFormats.filter(format => styles.includes(format))
    const ink = normalizeColor(color)
    const highlight = normalizeColor(highlightColor)
    const link = safeLink(href)
    const comments = commentIds === undefined ? [] : [...new Set(list(commentIds, 50, 'comment anchors').map(id => {
      if (!isCommentId(id)) throw new Error('A comment anchor could not be read.')
      return id
    }))]
    if (revision !== undefined && !isRevisionId(revision)) throw new Error('A revision mark could not be read.')
    if ((!valid.length && !ink && !font && !size && !link && !comments.length && !revision) || valid.length !== styles.length || (color !== undefined && !ink)
      || (highlightColor !== undefined && (!highlight || !valid.includes('highlight')))) throw new Error('A formatting span has an unsupported style.')
    if ((font !== undefined && !isFontFamily(font)) || (size !== undefined && !within(size, 6, 96)) || (href !== undefined && !link)) throw new Error('A formatting span has an unsupported font or link.')
    return { from, to, formats: valid, ...(ink ? { color: ink } : {}), ...(highlight ? { highlightColor: highlight } : {}),
      ...(isFontFamily(font) ? { font } : {}), ...(within(size, 6, 96) ? { size } : {}), ...(link ? { href: link } : {}), ...(comments.length ? { commentIds: comments } : {}),
      ...(isRevisionId(revision) ? { revision } : {}) }
  })
}

function parseDual(value: unknown, kinds: Kind[]): DualDialogue {
  const sides = list(value, 2, 'dual dialogue').map(side => parseBlocks(side, kinds, dualLimit, false))
  if (sides.length !== 2 || sides.some(side => !side.length)) throw new Error('Dual dialogue needs two speeches.')
  return [sides[0], sides[1]]
}

function parseTable(value: unknown, kinds: Kind[]): ScriptTable {
  const { rows, widths } = object(value)
  const parsed = list(rows, 5000, 'table rows').map(row => list(row, 100, 'table cells').map(entry => {
    const { blocks, colspan, rowspan } = object(entry)
    for (const span of [colspan, rowspan]) if (span !== undefined && (!Number.isInteger(span) || !within(span, 1, 5000))) throw new Error('A table cell has an unsupported size.')
    const content = parseBlocks(blocks, kinds, 2000, false)
    if (!content.length) throw new Error('A table cell is empty.')
    return { blocks: content, ...(within(colspan, 2, 5000) ? { colspan } : {}), ...(within(rowspan, 2, 5000) ? { rowspan } : {}) }
  }))
  if (!parsed.some(row => row.length) || (widths !== undefined && !validWidths(widths))) throw new Error('A table could not be read.')
  return { rows: parsed, ...(validWidths(widths) ? { widths } : {}) }
}

export function parseBlocks(value: unknown, kinds: Kind[], max = 20_000, embeds = true): Block[] {
  const sceneIds = new Set<string>()
  return list(value, max, 'script blocks').map(entry => {
    const { kind, text, spans, alignment, indent, paragraphStyle, lineHeight, spaceAfter, checked, sceneNumber, synopsis, status, image, table, dual, revision, pageLock, pageLockAt, sceneId, target } = object(entry)
    if (!isKind(kind) || (!kinds.includes(kind) && !isListKind(kind) && !(embeds && embedKinds.includes(kind)))) throw new Error('A script block has an unsupported type.')
    const content = string(text, 250_000, 'block text', true)
    if ((revision !== undefined && !isRevisionId(revision)) || (pageLock !== undefined && (!cleanSceneNumber(pageLock) || !embeds))
      || (pageLockAt !== undefined && (pageLock === undefined || !Number.isInteger(pageLockAt) || !within(pageLockAt, 0, 250_000)))) throw new Error('A revision mark or page lock could not be read.')
    const production = { ...(isRevisionId(revision) ? { revision } : {}), ...(pageLock !== undefined ? { pageLock: cleanSceneNumber(pageLock) } : {}),
      ...(pageLock !== undefined && pageLockAt ? { pageLockAt: pageLockAt as number } : {}) }
    if (kind === 'image') return { kind, text: '', image: parseImage(image), ...production }
    if (kind === 'table') return { kind, text: '', table: parseTable(table, kinds), ...production }
    if (kind === 'dual') return { kind, text: '', dual: parseDual(dual, kinds), ...production }
    if (alignment !== undefined && !isAlignment(alignment)) throw new Error('A script block has an unsupported alignment.')
    if ((indent !== undefined && !within(indent, 0, 160)) || (lineHeight !== undefined && !within(lineHeight, 1, 3))
      || (spaceAfter !== undefined && !within(spaceAfter, 0, 48)) || (paragraphStyle !== undefined && !isParagraphStyle(paragraphStyle))
      || (checked !== undefined && typeof checked !== 'boolean')) throw new Error('A script block has unsupported paragraph formatting.')
    if (sceneNumber !== undefined && (kind !== 'scene' || !cleanSceneNumber(sceneNumber))) throw new Error('A scene number can be up to 8 letters, digits, dots or hyphens, on a scene heading.')
    if ((synopsis !== undefined || status !== undefined) && !outlineKinds.includes(kind)) throw new Error('Only headings can have a synopsis or status.')
    if (status !== undefined && !isSceneStatus(status)) throw new Error('A heading has an unsupported status.')
    // Links between scenes live only in the tab's own list of blocks, which is the one that allows embeds.
    if ((sceneId !== undefined || target !== undefined) && !embeds) throw new Error('Only scenes and choices outside tables and dual dialogue can be linked.')
    if (sceneId !== undefined && (kind !== 'scene' || !isSceneId(sceneId))) throw new Error('A scene ID can only be on a scene heading.')
    if (target !== undefined && (kind !== 'choice' || !isSceneId(target))) throw new Error('Only a choice can lead to a scene.')
    if (isSceneId(sceneId)) {
      if (sceneIds.has(sceneId)) throw new Error('A scene ID is duplicated.')
      sceneIds.add(sceneId)
    }
    const summary = synopsis === undefined ? '' : string(synopsis, synopsisLimit, 'synopsis', true).trim()
    return { kind, text: content, ...(spans === undefined ? {} : { spans: parseSpans(spans, content.length) }),
      ...(alignment ? { alignment } : {}), ...(within(indent, 0, 160) && indent ? { indent } : {}),
      ...(isParagraphStyle(paragraphStyle) ? { paragraphStyle } : {}), ...(within(lineHeight, 1, 3) ? { lineHeight } : {}),
      ...(within(spaceAfter, 0, 48) ? { spaceAfter } : {}), ...(kind === 'checklist' && checked ? { checked: true } : {}),
      ...(sceneNumber !== undefined ? { sceneNumber: cleanSceneNumber(sceneNumber) } : {}),
      ...(summary ? { synopsis: summary } : {}), ...(isSceneStatus(status) ? { status } : {}), ...production,
      ...(isSceneId(sceneId) ? { sceneId } : {}), ...(isSceneId(target) ? { target } : {}) }
  })
}

export function parseTemplate(value: unknown): Template {
  const raw = object(value)
  const format = formats.find(item => item === raw.format)
  if (!format) throw new Error('Unrecognized script format.')
  const kinds = [...new Set(list(raw.kinds, Object.keys(blockNames).length, 'element types').map(kind => {
    if (!isKind(kind) || embedKinds.includes(kind)) throw new Error('Unrecognized element type.')
    return kind
  }))]
  if (!kinds.length) throw new Error('A template needs at least one element type.')
  const blocks = parseBlocks(raw.blocks, kinds, 200)
  return {
    id: string(raw.id, 120, 'template ID'), name: string(raw.name, 60, 'template name'),
    description: string(raw.description, 140, 'template description'), format, kinds,
    blocks: blocks.length ? blocks : [{ kind: kinds[0], text: '' }],
  }
}
