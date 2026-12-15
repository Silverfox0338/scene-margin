import { blockNames, createDraft, formats, list, newId, object, parseBlocks, parseTemplate, string, within, type Block, type Draft, type Format, type Kind, type Template } from './model'
import { apiProblem, firstApi } from './pluginApi'
import { parsePage, parseTitlePage, savedPage, type PageSetup, type TitlePage } from './page'

/** What schema 2 plugins can ask for. Nothing here reaches the network, and nothing deletes a tab or script. */
export const permissions = {
  'script.read': { label: 'Read the current tab', detail: 'The text, formatting, comments and selection of the tab you are writing in.' },
  'project.read': { label: 'Read the whole project', detail: 'Every tab, the script title, page setup and title page.' },
  'script.edit': { label: 'Change the current tab', detail: 'Edits apply straight away. One Undo reverses each one.' },
  'comments.write': { label: 'Add comments', detail: 'Comments on text in the current tab.' },
  'project.write': { label: 'Change the project', detail: 'Add and rename tabs, and change page setup and the title page. Undo does not cover these.' },
} as const
export type Permission = keyof typeof permissions
export const permissionNames = Object.keys(permissions) as Permission[]

export const commandMenus = ['edit', 'insert', 'format', 'plugins'] as const
export type CommandMenu = typeof commandMenus[number]
export type Command = {
  id: string; label: string; selection: boolean;
  /** Schema 1 commands have no menu and stay in the Plugins panel. */
  menu?: CommandMenu; shortcut?: string; formats?: Format[];
}
export type FieldValue = string | number | boolean
export type Fields = Record<string, FieldValue>
export type Field = { id: string; label: string } & (
  | { type: 'input' | 'textarea'; placeholder: string; value: string }
  | { type: 'number'; value: number; min: number; max: number }
  | { type: 'select'; options: { value: string; label: string }[]; value: string }
  | { type: 'checkbox'; value: boolean })
export type ListItem = { text: string; detail?: string; block?: number }
export type Widget = Field
  | { type: 'text' | 'heading'; text: string }
  | { type: 'button'; command: string; label: string }
  | { type: 'stat'; label: string; value: string }
  | { type: 'bar'; label: string; value: number; max: number; detail?: string }
  | { type: 'list'; items: ListItem[] }
  | { type: 'table'; columns: string[]; rows: string[][] }
export type Panel = { id: string; title: string; widgets: Widget[]; dynamic: boolean }
export type Palette = { accent: string; canvas: string; paper?: string; ink?: string }
export type PluginTheme = Palette & { id: string; name: string; dark?: Partial<Palette> }
export type PluginTemplate = Template & { page?: PageSetup; titlePage?: TitlePage; sceneNumbers?: boolean; tabs?: { name: string; blocks: Block[] }[] }
export type Snippet = { label: string; blocks: Block[] }
export const suggestionTopics = ['character', 'location', 'time', 'transition'] as const
export type WordList = { for: typeof suggestionTopics[number]; words: string[] }
export type Named = { id: string; label: string }
export type Exporter = Named & { extension: string }
export type Importer = Named & { extensions: string[] }
export type PluginEvent = 'open' | 'change'

function parseApi(value: unknown) {
  if (value === undefined) return firstApi
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/.test(value)) throw new Error('apiVersion must be a major and minor version, such as "1.0".')
  const problem = apiProblem(value)
  if (problem) throw new Error(problem)
  return value
}

export type Package = {
  schemaVersion: 1 | 2;
  /** The plugin API a schema 2 plugin needs, such as "1.0". Schema 1 plugins have none. */
  apiVersion?: string;
  id: string; name: string; author: string; version: string; description: string; code?: string;
  permissions: Permission[]; themes: PluginTheme[]; templates: PluginTemplate[]; snippets: Snippet[]; commands: Command[]; panels: Panel[];
  checks: Named[]; status: Named[]; exporters: Exporter[]; importers: Importer[]; suggestions: WordList[]; settings: Field[]; events: PluginEvent[];
}
export type Installed = Package & {
  enabled: boolean; granted: Permission[]; installedAt?: number;
  /** Set on loading, never stored: why an installed plugin can't run in this copy of Scene Margin. */
  unavailable?: string;
}

const fieldTypes = ['input', 'textarea', 'number', 'select', 'checkbox']
export const isField = (widget: Widget): widget is Field => fieldTypes.includes(widget.type)
export const defaults = (widgets: Widget[]): Fields => Object.fromEntries(widgets.filter(isField).map(field => [field.id, field.value]))
/** Plugins that work by themselves while someone writes, rather than only when asked. */
export const isLive = (plugin: Package) => plugin.checks.length + plugin.status.length + plugin.events.length > 0 || plugin.panels.some(panel => panel.dynamic)
export const allows = (plugin: Installed, permission: Permission) => plugin.granted.includes(permission)
export const suits = (command: Command, format: Format) => !command.formats || command.formats.includes(format)

function identifier(value: unknown) {
  const id = string(value, 60, 'identifier')
  if (!/^[a-z][a-z0-9-]*$/.test(id) || ['constructor', 'prototype'].includes(id)) throw new Error('Use lowercase letters, numbers, and hyphens for identifiers.')
  return id
}

function unique<T>(values: T[], key: (entry: T) => string) {
  if (new Set(values.map(key)).size !== values.length) throw new Error('Plugin identifiers must be unique within each contribution type.')
  return values
}

function choice<T extends string>(value: unknown, choices: readonly T[], label: string): T {
  const found = choices.find(item => item === value)
  if (!found) throw new Error(`Invalid ${label}. Use one of: ${choices.join(', ')}.`)
  return found
}

function boolean(value: unknown, label: string) {
  if (typeof value !== 'boolean') throw new Error(`Invalid ${label}. Use true or false.`)
  return value
}

function number(value: unknown, label: string, min = -1e9, max = 1e9) {
  if (!within(value, min, max)) throw new Error(`Invalid ${label}.`)
  return value
}

function color(value: unknown) {
  if (typeof value !== 'string' || !/^#[\da-f]{6}$/i.test(value)) throw new Error('Theme colors must be six-digit hex colors.')
  return value
}

export function luminance(hex: string) {
  return [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4)
    .reduce((total, channel, index) => total + channel * [.2126, .7152, .0722][index], 0)
}
function contrast(first: string, second: string) {
  const [low, high] = [luminance(first), luminance(second)].sort((a, b) => a - b)
  return (high + .05) / (low + .05)
}

function parsePaper({ paper, ink }: Record<string, unknown>, dark: boolean): Pick<Palette, 'paper' | 'ink'> {
  if (paper === undefined && ink === undefined) return {}
  const colors = { paper: color(paper), ink: color(ink) }
  if (contrast(colors.paper, colors.ink) < 7) throw new Error('A theme’s ink is too close to its paper color to read comfortably.')
  // Links, selections and highlights are drawn for light paper in one and dark paper in the other.
  if (dark ? luminance(colors.paper) > .08 : luminance(colors.paper) < .6) throw new Error(dark ? 'A dark theme needs a dark paper color.' : 'A light theme needs a light paper color.')
  return colors
}

function parseTheme(value: unknown): PluginTheme {
  const raw = object(value)
  const dark = raw.dark === undefined ? undefined : object(raw.dark)
  const canvas = dark?.canvas === undefined ? undefined : color(dark.canvas)
  if (canvas && luminance(canvas) > .08) throw new Error('A dark theme needs a dark canvas color.')
  return {
    id: identifier(raw.id), name: string(raw.name, 60, 'theme name'), accent: color(raw.accent), canvas: color(raw.canvas), ...parsePaper(raw, false),
    ...(dark ? { dark: { ...(dark.accent === undefined ? {} : { accent: color(dark.accent) }), ...(canvas ? { canvas } : {}), ...parsePaper(dark, true) } } : {}),
  }
}

function parseField(widget: Record<string, unknown>): Field {
  const base = { id: identifier(widget.id), label: string(widget.label, 60, 'input label') }
  switch (widget.type) {
    case 'input':
    case 'textarea': return { ...base, type: widget.type, placeholder: string(widget.placeholder ?? '', 100, 'input placeholder', true), value: string(widget.value ?? '', 2000, 'input value', true) }
    case 'number': {
      const min = number(widget.min ?? 0, 'smallest number')
      const max = number(widget.max ?? 1_000_000, 'largest number', min)
      return { ...base, type: 'number', min, max, value: number(widget.value ?? min, 'number value', min, max) }
    }
    case 'select': {
      const options = list(widget.options, 100, 'options').map(entry => {
        if (typeof entry === 'string') return { value: string(entry, 100, 'option'), label: entry }
        const option = object(entry)
        return { value: string(option.value, 100, 'option', true), label: string(option.label, 100, 'option label') }
      })
      if (!options.length) throw new Error('A select needs at least one option.')
      const value = widget.value === undefined ? options[0].value : string(widget.value, 100, 'selected option', true)
      if (!options.some(option => option.value === value)) throw new Error('A select starts on an option it does not have.')
      return { ...base, type: 'select', options, value }
    }
    case 'checkbox': return { ...base, type: 'checkbox', value: boolean(widget.value ?? false, 'checkbox value') }
  }
  throw new Error('Unknown field type.')
}

/** Reads the widgets of a panel, from a package or from a running plugin. */
export function parseWidgets(value: unknown, commands: Command[], schema: 1 | 2, max = 60): Widget[] {
  const widgets = list(value, schema === 1 ? 16 : max, 'panel widgets').map((value): Widget => {
    const widget = object(value)
    if (widget.type === 'text') return { type: 'text', text: string(widget.text, 800, 'panel text') }
    if (widget.type === 'button') {
      const command = identifier(widget.command)
      if (!commands.some(item => item.id === command)) throw new Error('A panel button references an unknown command.')
      return { type: 'button', command, label: string(widget.label, 60, 'button label') }
    }
    if (widget.type === 'input') return parseField(widget)
    if (schema === 1) throw new Error('Unknown panel widget.')
    if (typeof widget.type === 'string' && fieldTypes.includes(widget.type)) return parseField(widget)
    const detail = (value: unknown) => value === undefined ? {} : { detail: string(value, 200, 'detail', true) }
    switch (widget.type) {
      case 'heading': return { type: 'heading', text: string(widget.text, 100, 'panel heading') }
      case 'stat': return { type: 'stat', label: string(widget.label, 60, 'figure label'), value: string(typeof widget.value === 'number' ? widget.value.toLocaleString() : widget.value, 60, 'figure') }
      case 'bar': return { type: 'bar', label: string(widget.label, 100, 'bar label'), value: number(widget.value, 'bar value', 0), max: number(widget.max, 'bar length', Number.MIN_VALUE), ...detail(widget.detail) }
      case 'list': return { type: 'list', items: list(widget.items, 300, 'list items').map(entry => {
        const item = object(entry)
        return { text: string(item.text, 300, 'list text'), ...detail(item.detail), ...(item.block === undefined ? {} : { block: index(item.block) }) }
      }) }
      case 'table': {
        const columns = list(widget.columns, 8, 'table columns').map(value => string(value, 60, 'table column', true))
        const cell = (value: unknown) => string(typeof value === 'number' ? String(value) : value, 200, 'table cell', true)
        return { type: 'table', columns, rows: list(widget.rows, 300, 'table rows').map(row => list(row, columns.length, 'table cells').map(cell)) }
      }
    }
    throw new Error('Unknown panel widget.')
  })
  unique(widgets.filter(isField), widget => widget.id)
  return widgets
}

export function index(value: unknown) {
  if (!Number.isInteger(value) || !within(value, 0, 1_000_000)) throw new Error('A plugin used an invalid position.')
  return value
}

// Taken by the editor, or by browsers in a way a page can't or shouldn't override.
const reservedShortcuts = 'BCHIJNPQRSTUVWZ'
function parseShortcut(value: unknown) {
  const key = string(value, 20, 'shortcut').match(/^Mod\+Shift\+([A-Z0-9])$/)?.[1]
  if (!key) throw new Error('Shortcuts use Mod+Shift with one capital letter or number, such as Mod+Shift+K.')
  if (reservedShortcuts.includes(key)) throw new Error(`Mod+Shift+${key} is already used by the editor or the browser.`)
  return `Mod+Shift+${key}`
}
export const showShortcut = (shortcut: string, isMac: boolean) => isMac ? `⇧ ⌘ ${shortcut.slice(-1)}` : `Ctrl Shift ${shortcut.slice(-1)}`

/** The first plugin installed keeps a shortcut that two of them ask for. */
export function shortcutOwners(plugins: Installed[]) {
  const owners = new Map<string, { plugin: Installed; command: Command }>()
  for (const plugin of plugins) for (const command of plugin.enabled ? plugin.commands : []) {
    if (command.shortcut && !owners.has(command.shortcut)) owners.set(command.shortcut, { plugin, command })
  }
  return owners
}

const allKinds = Object.keys(blockNames) as Kind[]
/** Plugins never handle picture data, so they can't add pictures either. */
export function parsePluginBlocks(value: unknown, kinds: Kind[], max: number) {
  const blocks = parseBlocks(value, kinds, max)
  if (blocks.some(block => block.kind === 'image')) throw new Error('Plugins can’t insert images.')
  return blocks
}

function parsePluginTemplate(value: unknown, plugin: string, schema: 1 | 2): PluginTemplate {
  const raw = object(value)
  const parsed = parseTemplate(raw)
  const template = { ...parsed, id: `${plugin}/${identifier(parsed.id)}` }
  if (schema === 1) return template
  return { ...template,
    ...(raw.page === undefined ? {} : { page: parsePage(raw.page) }),
    ...(raw.titlePage === undefined ? {} : { titlePage: readTitlePage(raw.titlePage) }),
    ...(raw.sceneNumbers === undefined ? {} : { sceneNumbers: boolean(raw.sceneNumbers, 'scene numbers') }),
    ...(raw.tabs === undefined ? {} : { tabs: list(raw.tabs, 12, 'template tabs').map(entry => {
      const tab = object(entry)
      return { name: string(tab.name, 100, 'tab name'), blocks: parsePluginBlocks(tab.blocks, template.kinds, 200) }
    }) }),
  }
}

/** Fills in any title page line a plugin leaves out. */
export const readTitlePage = (value: unknown, current?: TitlePage) =>
  parseTitlePage({ title: '', credit: '', author: '', source: '', date: '', contact: '', ...current, ...object(value) })

// Plain text only. Web pages are left out because opening one could send a script somewhere.
export const exportExtensions = ['txt', 'md', 'csv', 'tsv', 'json', 'xml', 'fountain', 'yaml', 'yml', 'srt', 'vtt', 'opml', 'ink', 'twee', 'tex'] as const

export function parsePackage(value: unknown): Package {
  const raw = object(value)
  const schema = raw.schemaVersion
  if (schema !== 1 && schema !== 2) throw new Error('This plugin needs a different version of Scene Margin. Schema versions 1 and 2 work here.')
  if (schema === 1 && raw.apiVersion !== undefined) throw new Error('apiVersion is for schema 2 plugins.')
  const apiVersion = schema === 2 ? parseApi(raw.apiVersion) : undefined
  const id = identifier(raw.id)
  const data = object(raw.contributes)
  const later = <T,>(key: string, max: number, read: (value: unknown) => T): T[] => schema === 1 ? [] : list(data[key] ?? [], max, key).map(read)
  const named = (value: unknown): Named => {
    const entry = object(value)
    return { id: identifier(entry.id), label: string(entry.label, 60, 'label') }
  }
  const name = string(raw.name, 60, 'plugin name')
  const granted = schema === 1 ? [] : [...new Set(list(raw.permissions ?? [], permissionNames.length, 'permissions').map(value => choice(value, permissionNames, 'permission')))]
  const commands = unique(list(data.commands ?? [], schema === 1 ? 20 : 60, 'commands').map((value): Command => {
    const command = object(value)
    if (command.selection !== undefined && typeof command.selection !== 'boolean') throw new Error('Command selection access must be true or false.')
    return { id: identifier(command.id), label: string(command.label, 60, 'command label'), selection: command.selection === true,
      ...(schema === 1 ? {} : { menu: command.menu === undefined ? 'plugins' : choice(command.menu, commandMenus, 'menu'),
        ...(command.shortcut === undefined ? {} : { shortcut: parseShortcut(command.shortcut) }),
        ...(command.formats === undefined ? {} : { formats: list(command.formats, formats.length, 'command formats').map(value => choice(value, formats, 'script format')) }) }) }
  }), command => command.id)
  unique(commands.filter(command => command.shortcut), command => command.shortcut!)
  const panels = unique(list(data.panels ?? [], 8, 'panels').map((value): Panel => {
    const panel = object(value)
    const dynamic = schema === 2 && panel.dynamic !== undefined && boolean(panel.dynamic, 'dynamic panel')
    return { id: identifier(panel.id), title: string(panel.title, 60, 'panel title'), dynamic, widgets: parseWidgets(dynamic ? panel.widgets ?? [] : panel.widgets, commands, schema) }
  }), panel => panel.id)
  const templates = unique(list(data.templates ?? [], 12, 'templates').map(value => parsePluginTemplate(value, id, schema)), template => template.id)
  const snippets = list(data.snippets ?? [], 24, 'snippets').map(value => {
    const snippet = object(value)
    const blocks = schema === 1 ? parseBlocks(snippet.blocks, allKinds, 24) : parsePluginBlocks(snippet.blocks, allKinds, 24)
    if (!blocks.length) throw new Error('A snippet needs at least one script block.')
    return { label: string(snippet.label, 60, 'snippet label'), blocks }
  })
  const theme = schema === 1 && data.theme !== undefined ? object(data.theme) : undefined
  const themes = theme ? [{ id: 'theme', name, accent: color(theme.accent), canvas: color(theme.canvas) }] : unique(later('themes', 8, parseTheme), theme => theme.id)
  const checks = unique(later('checks', 12, named), check => check.id)
  const status = unique(later('status', 4, named), item => item.id)
  const exporters = unique(later('exporters', 8, value => ({ ...named(value), extension: choice(object(value).extension, exportExtensions, 'export file extension') })), item => item.id)
  const importers = unique(later('importers', 8, value => ({ ...named(value), extensions: list(object(value).extensions, 8, 'file extensions').map(value => {
    const extension = string(value, 12, 'file extension')
    if (!/^[a-z0-9]+$/.test(extension) || ['docx', 'fdx', 'json'].includes(extension)) throw new Error(`Plugins can’t import .${extension} files.`)
    return extension
  }) })), item => item.id)
  const suggestions = later('suggestions', 12, (value): WordList => {
    const entry = object(value)
    return { for: choice(entry.for, suggestionTopics, 'suggestion list'), words: [...new Set(list(entry.words, 1000, 'suggestions').map(word => string(word, 100, 'suggestion').trim().toUpperCase()))] }
  })
  const settings = unique(later('settings', 24, value => parseField(object(value))), field => field.id)
  const events = [...new Set(later('events', 2, value => choice(value, ['open', 'change'] as const, 'event')))]
  if (schema === 2 && !granted.includes('script.read') && (checks.length || exporters.length || commands.some(command => command.selection))) {
    throw new Error('Checks, exporters and commands that use the selection need the script.read permission.')
  }
  const runs = commands.length || checks.length || status.length || exporters.length || importers.length || events.length || panels.some(panel => panel.dynamic)
  return {
    schemaVersion: schema, ...(apiVersion ? { apiVersion } : {}), id, name, author: string(raw.author, 60, 'author'),
    version: string(raw.version, 30, 'version'), description: string(raw.description, 280, 'plugin description'),
    permissions: granted, themes, templates, snippets, commands, panels, checks, status, exporters, importers, suggestions, settings, events,
    code: runs ? string(raw.code, schema === 1 ? 80_000 : 500_000, 'command code') : undefined,
  }
}

/** Plugins saved before schema 2 lack the newer lists and kept their theme on its own. */
export function normalizeInstalled(record: Installed & { theme?: Palette }): Installed {
  const { theme, unavailable: _, ...plugin } = record
  const apiVersion = plugin.schemaVersion === 2 ? plugin.apiVersion ?? firstApi : undefined
  const unavailable = apiProblem(apiVersion)
  // A plugin installed by a newer copy of Scene Margin stays installed, switched off, until one that can run it opens.
  return { ...plugin, ...(apiVersion ? { apiVersion } : {}), ...(unavailable ? { unavailable, enabled: false } : {}), permissions: plugin.permissions ?? [], granted: plugin.granted ?? [],
    themes: plugin.themes ?? (theme ? [{ id: 'theme', name: plugin.name, ...theme }] : []),
    panels: plugin.panels.map(panel => ({ ...panel, dynamic: panel.dynamic ?? false, widgets: panel.widgets.map(widget => isField(widget) ? { ...(widget as Field), value: widget.value ?? '' } as Field : widget) })),
    checks: plugin.checks ?? [], status: plugin.status ?? [], exporters: plugin.exporters ?? [], importers: plugin.importers ?? [],
    suggestions: plugin.suggestions ?? [], settings: plugin.settings ?? [], events: plugin.events ?? [] }
}

export function readPackageText(text: string) {
  const value: unknown = JSON.parse(text)
  if (text.length > 300_000 && object(value).schemaVersion === 1) throw new Error('This plugin package is too large.')
  return parsePackage(value)
}

export async function readPackage(file: File) {
  if (file.size > 1_000_000) throw new Error('This plugin package is too large.')
  let text: string
  try { text = await file.text(); JSON.parse(text) } catch { throw new Error('This file isn’t a Scene Margin plugin.') }
  return readPackageText(text)
}

export function summarize(plugin: Package) {
  return [
    plugin.themes.length && (plugin.themes.length > 1 ? 'Themes' : 'Theme'), plugin.templates.length && 'Templates', plugin.snippets.length && 'Writing blocks',
    plugin.panels.length && 'Panels', plugin.commands.length && 'Commands', plugin.checks.length && 'Checks', plugin.status.length && 'Status bar',
    plugin.importers.length && 'Import', plugin.exporters.length && 'Export', plugin.suggestions.length && 'Suggestions',
  ].filter(Boolean).join(' · ') || 'Package information'
}

/** `themeId` is "plugin/theme". Older settings hold only the plugin, meaning its first theme. */
export function findTheme(plugins: Installed[], themeId: string | null) {
  const [pluginId, theme] = (themeId ?? '').split('/')
  const plugin = plugins.find(item => item.enabled && item.id === pluginId)
  return theme ? plugin?.themes.find(item => item.id === theme) : plugin?.themes[0]
}

export function draftFromTemplate(name: string, source: PluginTemplate): Draft {
  const { page, titlePage, sceneNumbers, tabs = [], ...template } = source
  const draft = createDraft(name, template)
  return { ...draft, page: page ?? savedPage(template.format), ...(titlePage ? { titlePage: { ...titlePage, title: titlePage.title || name } } : {}), ...(sceneNumbers ? { sceneNumbers } : {}),
    tabs: [...draft.tabs, ...tabs.map(tab => ({ id: newId(), name: tab.name, parentId: null, blocks: tab.blocks.length ? tab.blocks : [{ kind: template.kinds[0], text: '' }] }))] }
}
