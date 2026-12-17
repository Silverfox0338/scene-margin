import { useSyncExternalStore } from 'react'
import { alignments, blockNames, createDraft, embedKinds, formats, isKind, isParagraphStyle, list, newId, normalizeColor, object, parseBlocks, safeLink, string, templates, textFormats, within, type Alignment, type Block, type DocumentTab, type Draft, type Format, type Kind, type ParagraphFormatting, type TextFormat } from './model'
import type { PageSetup, TitlePage } from './page'
import { parsePage } from './page'
import { sceneLabels } from './sceneNumbers'
import { allows, defaults, index, parsePluginBlocks, parseWidgets, permissions, readTitlePage, type Exporter, type Fields, type Importer, type Installed, type Permission, type PluginEvent, type Widget } from './plugins'
import type { WorkerReply, WorkerRequest } from './plugin.worker'

/* Running code. One worker handles every plugin in turn, and is replaced if one of them gets stuck. */
let worker: Worker | undefined
/** Whether the worker has answered once, so the engine is loaded. */
let ready = false
let line: Promise<unknown> = Promise.resolve()

function discard() {
  worker?.terminate()
  worker = undefined
  ready = false
}

function send(request: WorkerRequest): Promise<WorkerReply> {
  return new Promise((resolve, reject) => {
    const current = worker ??= new Worker(new URL('./plugin.worker.ts', import.meta.url), { type: 'module' })
    const finish = () => {
      window.clearTimeout(timer)
      current.onmessage = null
      current.onerror = null
    }
    // The sandbox only checks the time between steps of plugin code, so one long built-in call, such as
    // a huge sort, can outlast its limit. The first run also has to load the engine.
    const timer = window.setTimeout(() => {
      finish()
      discard()
      reject(new Error('The plugin exceeded its time limit.'))
    }, ready ? 3000 : 8000)
    current.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      finish()
      ready = true
      if (data.broken) discard()
      resolve(data)
    }
    current.onerror = () => {
      finish()
      discard()
      reject(new Error('The plugin runtime could not start.'))
    }
    current.postMessage(request)
  })
}

/** `prepare` runs when the plugin's turn comes, so it always sees the latest text and stored values. */
async function execute(schema: 1 | 2, code: string, prepare: () => unknown): Promise<WorkerReply> {
  const turn = line.then(() => send({ schema, code, input: prepare() }))
  line = turn.catch(() => {})
  return turn
}

/* What plugins print, kept until the page closes. */
export type LogLine = { text: string; error?: boolean; time: number }
let logs: Record<string, LogLine[]> = {}
const listeners = new Set<() => void>()
function write(id: string, entries: LogLine[]) {
  if (!entries.length) return
  logs = { ...logs, [id]: [...logs[id] ?? [], ...entries].slice(-200) }
  listeners.forEach(listener => listener())
}
export function clearLog(id: string) {
  logs = { ...logs, [id]: [] }
  listeners.forEach(listener => listener())
}
export const useLogs = () => useSyncExternalStore(listener => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}, () => logs)

/* Schema 1 */
export type Proposal = { message?: string; edit?: { type: 'replaceSelection'; text: string } | { type: 'insertBlocks'; blocks: Block[] } }

function parseProposal(value: unknown, kinds: Kind[]): Proposal {
  const proposal = object(value)
  const message = proposal.message === undefined ? undefined : string(proposal.message, 1500, 'plugin message', true)
  if (proposal.edit === undefined) return { message }
  const edit = object(proposal.edit)
  if (edit.type === 'replaceSelection') return { message, edit: { type: edit.type, text: string(edit.text, 20_000, 'replacement text', true) } }
  if (edit.type === 'insertBlocks') {
    // Plugins can't make links between scenes, so any IDs they send are dropped.
    const blocks = parseBlocks(edit.blocks, kinds, 30).map(({ sceneId: _scene, target: _target, ...block }) => block)
    if (!blocks.length) throw new Error('The plugin returned an empty insertion.')
    return { message, edit: { type: edit.type, blocks } }
  }
  throw new Error('The plugin returned an unsupported draft edit.')
}

export async function runProposal(plugin: Installed, input: { command: string; fields: Fields; kinds: Kind[]; selection?: string }): Promise<Proposal> {
  const { result, error } = await execute(1, plugin.code!, () => input)
  if (error !== undefined || result === undefined) {
    write(plugin.id, [{ text: error ?? 'No response.', error: true, time: Date.now() }])
    throw new Error(error ?? 'The plugin returned no usable response.')
  }
  return parseProposal(JSON.parse(result), input.kinds)
}

/* Schema 2 */
/** What a plugin has stored in this browser. Values are its own JSON; settings are filled in by the writer. */
export type PluginData = { settings: Fields; shared: Record<string, unknown>; scripts: Record<string, Record<string, unknown>> }
export const emptyData: PluginData = { settings: {}, shared: {}, scripts: {} }
export type Stored = { shared?: Record<string, unknown>; script?: Record<string, unknown> }

type Position = { block: number; offset: number }
/** The script as it stands when a run starts. */
export type ScriptView = {
  draft: Draft; tab: DocumentTab; blocks: Block[]; page: PageSetup;
  selection: { text: string; from: Position; to: Position }; current: number;
}
export type Marks = Partial<Record<TextFormat, boolean>> & { color?: string | null; link?: string | null }
export type Action =
  | { type: 'insert'; blocks: Block[]; at?: number }
  | { type: 'replaceSelection'; text: string }
  | { type: 'replaceText'; block: number; from: number; to: number; text: string }
  | { type: 'setKind'; block: number; kind: Kind }
  | { type: 'style'; block: number; from?: number; to?: number; marks: Marks; paragraph: { [Key in keyof ParagraphFormatting]?: ParagraphFormatting[Key] | null } }
  | { type: 'replaceBlocks'; at: number; count: number; blocks: Block[] }
  | { type: 'comment'; block: number; text: string; from?: number; to?: number }
  | { type: 'addTab'; name: string; blocks: Block[] }
  | { type: 'renameTab'; id: string; name: string }
  | { type: 'setPage'; page: PageSetup }
  | { type: 'setTitlePage'; titlePage: TitlePage }
  | { type: 'setSceneNumbers'; value: boolean }
export type Issue = { block: number; from?: number; to?: number; message: string; fix?: string }
export type LiveResult = { checks: Record<string, Issue[]>; status: Record<string, string>; panels: Record<string, Widget[]> }
export type Context = { plugin: Installed; data: PluginData }
type Response = { result: unknown; actions: Action[]; messages: string[]; stored: Stored }

/** Plugins get a picture's description but never the picture, and no internal comment IDs. */
function describeBlock(block: Block, index?: number): unknown {
  // Links between scenes aren't part of plugin API 1.0.
  const { image, table, dual, spans, sceneId: _scene, target: _target, ...rest } = block
  return { ...(index === undefined ? {} : { index }), ...rest, ...(image ? { alt: image.alt } : {}),
    ...(spans ? { spans: spans.map(({ commentIds, ...span }) => span).filter(span => Object.keys(span).length > 3 || span.formats.length) } : {}),
    ...(table ? { table: { ...table, rows: table.rows.map(cells => cells.map(cell => ({ ...cell, blocks: cell.blocks.map(item => describeBlock(item)) }))) } } : {}),
    ...(dual ? { dual: dual.map(side => side.map(item => describeBlock(item))) } : {}) }
}
/** sceneLabel is the number a scene heading shows on the page, fixed or automatic, when scene numbers are on. */
function describeBlocks(blocks: Block[], numbered?: boolean) {
  const labels = numbered ? sceneLabels(blocks) : undefined
  return blocks.map((block, index) => {
    const described = describeBlock(block, index) as Record<string, unknown>
    return labels?.has(index) ? { ...described, sceneLabel: labels.get(index) } : described
  })
}

export const settingsFor = ({ plugin, data }: Context): Fields => ({ ...defaults(plugin.settings),
  ...Object.fromEntries(plugin.settings.filter(field => data.settings[field.id] !== undefined).map(field => [field.id, data.settings[field.id]])) })

function baseInput({ plugin, data }: Context, draftId?: string) {
  return {
    granted: plugin.granted, permissionLabels: Object.fromEntries(Object.entries(permissions).map(([name, { label }]) => [name, label])),
    kindNames: blockNames, settings: settingsFor({ plugin, data }),
    stored: { shared: data.shared, script: draftId && Object.hasOwn(data.scripts, draftId) ? data.scripts[draftId] : {} },
  }
}

/** Leaves out everything the plugin has no permission for, so it never enters the sandbox. */
function scriptInput(context: Context, { draft, tab, blocks, page, selection, current }: ScriptView) {
  const { plugin } = context
  const { format, kinds } = draft.template
  return { ...baseInput(context, draft.id), format, kinds,
    ...(allows(plugin, 'script.read') ? { blocks: describeBlocks(blocks, draft.sceneNumbers), selection, current,
      comments: (tab.comments ?? []).map(({ body, quote, createdAt, resolved }) => ({ body, quote, createdAt, resolved: !!resolved })) } : {}),
    ...(allows(plugin, 'project.read') ? { project: { title: draft.name, tab: { id: tab.id, name: tab.name }, page, titlePage: draft.titlePage ?? null, sceneNumbers: !!draft.sceneNumbers,
      tabs: draft.tabs.map(item => ({ id: item.id, name: item.name, parentId: item.parentId, blocks: describeBlocks(item.id === tab.id ? blocks : item.blocks, draft.sceneNumbers) })) } } : {}) }
}

const needs: Record<Action['type'], Permission> = {
  insert: 'script.edit', replaceSelection: 'script.edit', replaceText: 'script.edit', setKind: 'script.edit', style: 'script.edit', replaceBlocks: 'script.edit',
  comment: 'comments.write', addTab: 'project.write', renameTab: 'project.write', setPage: 'project.write', setTitlePage: 'project.write', setSceneNumbers: 'project.write',
}
const optional = (value: unknown) => value === undefined || value === null ? undefined : index(value)

function parseStyle(raw: Record<string, unknown>) {
  const given = raw.marks === undefined ? {} : object(raw.marks)
  const marks: Marks = {}
  for (const format of textFormats) if (given[format] !== undefined) marks[format] = given[format] === true
  if (given.color !== undefined) {
    const color = given.color === null ? null : normalizeColor(given.color)
    if (color === undefined) throw new Error('A plugin used an unsupported text color.')
    marks.color = color
  }
  if (given.link !== undefined) {
    const link = given.link === null ? null : safeLink(given.link)
    if (link === undefined) throw new Error('A plugin used an unsupported link.')
    marks.link = link
  }
  const paragraph: Extract<Action, { type: 'style' }>['paragraph'] = {}
  const spacing = raw.paragraph === undefined ? {} : object(raw.paragraph)
  const set = <Key extends keyof ParagraphFormatting>(key: Key, valid: (value: unknown) => boolean) => {
    const value = spacing[key]
    if (value === undefined) return
    if (value !== null && !valid(value)) throw new Error('A plugin used unsupported paragraph formatting.')
    paragraph[key] = value as ParagraphFormatting[Key] | null
  }
  set('alignment', value => alignments.includes(value as Alignment))
  set('paragraphStyle', isParagraphStyle)
  set('indent', value => within(value, 0, 160))
  set('lineHeight', value => within(value, 1, 3))
  set('spaceAfter', value => within(value, 0, 48))
  return { marks, paragraph }
}

function parseAction(raw: Record<string, unknown>, view: ScriptView): Action {
  const { kinds } = view.draft.template
  switch (raw.type) {
    case 'insert': return { type: 'insert', at: optional(raw.at), blocks: parsePluginBlocks(raw.blocks, kinds, 20_000) }
    case 'replaceSelection': return { type: 'replaceSelection', text: string(raw.text, 250_000, 'replacement text', true) }
    case 'replaceText': return { type: 'replaceText', block: index(raw.block), from: index(raw.from), to: index(raw.to), text: string(raw.text, 250_000, 'replacement text', true) }
    case 'setKind': {
      const kind = raw.kind
      if (!isKind(kind) || embedKinds.includes(kind) || (!kinds.includes(kind) && !['bullet', 'numbered', 'checklist'].includes(kind))) throw new Error('A plugin chose an element this script doesn’t use.')
      return { type: 'setKind', block: index(raw.block), kind }
    }
    case 'style': return { type: 'style', block: index(raw.block), from: optional(raw.from), to: optional(raw.to), ...parseStyle(raw) }
    case 'replaceBlocks': return { type: 'replaceBlocks', at: index(raw.at), count: index(raw.count), blocks: parsePluginBlocks(raw.blocks, kinds, 20_000) }
    case 'comment': return { type: 'comment', block: index(raw.block), text: string(raw.text, 2000, 'comment text'), from: optional(raw.from), to: optional(raw.to) }
    case 'addTab': return { type: 'addTab', name: string(raw.name, 100, 'tab name'), blocks: parsePluginBlocks(raw.blocks, kinds, 20_000) }
    case 'renameTab': return { type: 'renameTab', id: string(raw.id, 80, 'tab ID'), name: string(raw.name, 100, 'tab name') }
    case 'setPage': {
      const changes = object(raw.page)
      return { type: 'setPage', page: parsePage({ ...view.page, ...changes, margins: { ...view.page.margins, ...(changes.margins === undefined ? {} : object(changes.margins)) } }) }
    }
    case 'setTitlePage': return { type: 'setTitlePage', titlePage: readTitlePage(raw.titlePage, view.draft.titlePage) }
    case 'setSceneNumbers': return { type: 'setSceneNumbers', value: raw.value === true }
  }
  throw new Error('The plugin returned an unsupported change.')
}

function readStored(value: unknown): Stored {
  const { shared, script } = object(value)
  return { ...(shared === undefined ? {} : { shared: object(shared) }), ...(script === undefined ? {} : { script: object(script) }) }
}

async function run(getContext: () => Context, input: (context: Context) => unknown, view?: () => ScriptView): Promise<Response> {
  const { plugin } = getContext()
  let seen: ScriptView | undefined
  let reply: WorkerReply
  try {
    reply = await execute(2, plugin.code!, () => {
      const context = getContext()
      seen = view?.()
      return { ...(seen ? scriptInput(context, seen) : baseInput(context)), ...input(context) as object }
    })
    write(plugin.id, (reply.logs ?? []).map(text => ({ text, time: Date.now(), error: reply.error !== undefined && text.startsWith(reply.error) })))
    if (reply.error !== undefined || reply.result === undefined) throw new Error(reply.error ?? 'The plugin returned no usable response.')
    const raw = object(JSON.parse(reply.result))
    const actions: Action[] = []
    const messages: string[] = []
    for (const entry of list(raw.actions, 50_000, 'plugin changes')) {
      const action = object(entry)
      if (action.type === 'message') { messages.push(string(action.text, 1500, 'plugin message', true)); continue }
      if (!seen) throw new Error('Nothing is open for this plugin to change.')
      const parsed = parseAction(action, seen)
      const permission = needs[parsed.type]
      // Asked again here, because the plugin's side of this can't be trusted and the writer may have just turned it off.
      if (!allows(getContext().plugin, permission)) throw new Error(`This plugin doesn’t have the “${permissions[permission].label}” permission.`)
      actions.push(parsed)
    }
    return { result: raw.result, actions, messages, stored: readStored(raw.stored) }
  } catch (error) {
    if (reply! === undefined || reply.error === undefined || !reply.logs?.some(text => text.startsWith(reply.error!))) {
      write(plugin.id, [{ text: error instanceof Error ? error.message : 'The plugin failed.', error: true, time: Date.now() }])
    }
    throw error
  }
}

export function runCommand(getContext: () => Context, id: string, fields: Fields, view: () => ScriptView) {
  return run(getContext, () => ({ task: 'command', id, fields }), view)
}

export async function runLive(getContext: () => Context, view: () => ScriptView, options: { event?: PluginEvent; panels: string[]; panelFields: Record<string, Fields> }): Promise<LiveResult & { stored: Stored }> {
  const { plugin } = getContext()
  const { result, actions, stored } = await run(getContext, () => ({ task: 'live', panels: options.panels, panelFields: options.panelFields,
    event: options.event && plugin.events.includes(options.event) ? options.event : undefined,
    checks: plugin.checks.map(check => check.id), status: plugin.status.map(item => item.id) }), view)
  if (actions.length) throw new Error('Only commands can change a script. Checks, panels and events can’t.')
  const raw = object(result)
  const read = <T>(value: unknown, parse: (value: unknown) => T) => Object.fromEntries(Object.entries(object(value)).map(([id, entry]) => [id, parse(entry)]))
  return { stored,
    status: read(raw.status, value => value === null ? '' : string(typeof value === 'number' ? String(value) : value, 60, 'status text', true)),
    panels: read(raw.panels, value => parseWidgets(value ?? [], plugin.commands, 2, 200)),
    checks: read(raw.checks, value => list(value ?? [], 200, 'check results').map((entry): Issue => {
      const issue = object(entry)
      return { block: index(issue.block), from: optional(issue.from), to: optional(issue.to), message: string(issue.message, 300, 'check message'),
        ...(issue.fix === undefined || issue.fix === null ? {} : { fix: string(issue.fix, 20_000, 'suggested fix', true) }) }
    })),
  }
}

export async function runExporter(getContext: () => Context, exporter: Exporter, view: () => ScriptView) {
  const { result, actions, messages, stored } = await run(getContext, () => ({ task: 'export', id: exporter.id }), view)
  if (actions.length) throw new Error('Only commands can change a script. Exporters can’t.')
  return { text: string(result, 8_000_000, 'exported text', true), messages, stored }
}

const importLimit = 5_000_000
export async function runImporter(context: Context, importer: Importer, file: File): Promise<{ draft: Draft; note?: string }> {
  if (file.size > importLimit) throw new Error('Choose a file under 5 MB.')
  const text = (await file.text()).replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  const { result, actions, messages } = await run(() => context, () => ({ task: 'import', id: importer.id, file: { name: file.name, text } }))
  if (actions.length) throw new Error('Importers return a script. They can’t change one.')
  const raw = object(result)
  const format = formats.find((item): item is Format => item === (raw.format ?? 'film'))
  const base = templates.find(item => item.format === format)
  if (!base) throw new Error('The plugin returned an unknown script format.')
  const tabs = raw.tabs === undefined ? [{ name: 'Script', blocks: raw.blocks }] : list(raw.tabs, 100, 'document tabs').map(entry => object(entry))
  if (!tabs.length) throw new Error('The plugin found no script in this file.')
  const allKinds = (Object.keys(blockNames) as Kind[]).filter(kind => !embedKinds.includes(kind))
  const read = tabs.map(tab => ({ name: string(tab.name, 100, 'tab name'), blocks: parsePluginBlocks(tab.blocks, allKinds, 20_000) }))
  const lists: Kind[] = ['bullet', 'numbered', 'checklist', 'table', 'dual']
  const kinds = [...new Set([...base.kinds, ...read.flatMap(tab => tab.blocks.map(block => block.kind)).filter(kind => !lists.includes(kind))])]
  const name = raw.name === undefined ? '' : string(raw.name, 100, 'script title', true).trim()
  const draft = createDraft(name || file.name.replace(/\.[^.]+$/, '').trim().slice(0, 100) || 'Imported script', { ...base, kinds })
  return { ...(messages.length ? { note: messages.join(' ') } : {}), draft: { ...draft,
    ...(raw.titlePage === undefined || raw.titlePage === null ? {} : { titlePage: readTitlePage(raw.titlePage) }),
    ...(raw.sceneNumbers === true ? { sceneNumbers: true } : {}),
    tabs: read.map(({ name, blocks }, order) => ({ id: order ? newId() : 'main', name, parentId: null, blocks: blocks.length ? blocks : [{ kind: kinds[0], text: '' }] })) } }
}
