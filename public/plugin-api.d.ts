// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Silverfox0338. MIT licensed for plugin authors: see LICENSE-PLUGIN-API.
// Types for Scene Margin schema 2 plugins, plugin API 1.0. See plugin-guide.txt for how to use them.
// Put this at the top of main.js:  /// <reference path="./plugin-api.d.ts" />

type Format = 'film' | 'tv' | 'stage' | 'podcast' | 'video' | 'game' | 'freeform'
type Kind = 'scene' | 'act' | 'action' | 'character' | 'dialogue' | 'parenthetical' | 'transition' | 'direction' | 'segment'
  | 'speaker' | 'audio' | 'shot' | 'voiceover' | 'screen' | 'choice' | 'outcome' | 'title' | 'section' | 'line'
  | 'bullet' | 'numbered' | 'checklist' | 'image' | 'table' | 'dual'
type TextFormat = 'bold' | 'italic' | 'underline' | 'strike' | 'highlight'

interface Paragraph {
  alignment?: 'left' | 'center' | 'right' | 'justify'
  paragraphStyle?: 'title' | 'subtitle' | 'heading1' | 'heading2' | 'heading3'
  /** In pixels, 0 to 160. */
  indent?: number
  /** 1 to 3. */
  lineHeight?: number
  /** In pixels, 0 to 48. */
  spaceAfter?: number
}
interface Span {
  from: number
  to: number
  formats: TextFormat[]
  color?: string
  highlightColor?: string
  font?: string
  size?: number
  href?: string
}
/** A block to add. Plugins can't add images. */
interface NewBlock extends Paragraph {
  kind: Kind
  text: string
  spans?: Span[]
  /** For checklist items. */
  checked?: boolean
  /** For scene headings: a number the writer fixed, up to 8 letters, digits, dots or hyphens, such as 12A. Leave it out to number the scene automatically. */
  sceneNumber?: string
  table?: { rows: { blocks: NewBlock[]; colspan?: number; rowspan?: number }[][]; widths?: number[] }
  /** For kind 'dual': the left speech and the right one, each a character name followed by its parentheticals and dialogue. */
  dual?: [NewBlock[], NewBlock[]]
}
/** A block in the script. */
interface Block extends NewBlock {
  readonly index: number
  /** An image's description. Plugins never receive the picture. */
  alt?: string
  /** For scene headings, when scene numbers are on: the number the page shows, fixed or automatic. */
  readonly sceneLabel?: string
}
interface Position { block: number; offset: number }
interface PageSetup {
  /** Sizes are in inches. */
  width: number
  height: number
  margins: { top: number; right: number; bottom: number; left: number }
  header: string
  pageNumbers: boolean
}
interface TitlePage { title: string; credit: string; author: string; source: string; date: string; contact: string }
interface Tab { id: string; name: string; parentId: string | null; blocks: Block[] }

interface Scene {
  readonly format: Format
  /** The elements this script uses. */
  readonly kinds: Kind[]
  readonly kindNames: Record<Kind, string>

  // script.read
  blocks(): Block[]
  block(index: number): Block
  readonly selection: { text: string; from: Position; to: Position }
  /** Index of the block holding the cursor. */
  readonly current: number
  readonly comments: { body: string; quote: string; createdAt: number; resolved: boolean }[]

  // project.read
  readonly title: string
  readonly tab: { id: string; name: string }
  readonly tabs: Tab[]
  readonly page: PageSetup
  readonly titlePage: TitlePage | null
  readonly sceneNumbers: boolean

  /** Shows a short notice. Needs no permission. */
  message(text: unknown): void

  // script.edit. Every position refers to the script as it was when the run began.
  /** Without `at`, inserts after the block holding the cursor. */
  insert(blocks: NewBlock | NewBlock[], at?: number): void
  replaceSelection(text: string): void
  replaceText(block: number, from: number, to: number, text: string): void
  /** Replaces only the part that differs. Also needs script.read. */
  setText(block: number, text: string): void
  setKind(block: number, kind: Kind): void
  style(block: number, options: {
    from?: number
    to?: number
    /** `null` clears a color or link. */
    marks?: { [Format in TextFormat]?: boolean } & { color?: string | null; link?: string | null }
    paragraph?: { [Key in keyof Paragraph]?: Paragraph[Key] | null }
  }): void
  replaceBlocks(at: number, count: number, blocks: NewBlock | NewBlock[]): void
  removeBlocks(at: number, count?: number): void

  // comments.write
  comment(block: number, text: string, from?: number, to?: number): void

  // project.write
  addTab(name: string, blocks?: NewBlock | NewBlock[]): void
  renameTab(id: string, name: string): void
  setPage(changes: Partial<Omit<PageSetup, 'margins'>> & { margins?: Partial<PageSetup['margins']> }): void
  setTitlePage(changes: Partial<TitlePage>): void
  setSceneNumbers(value: boolean): void
}

/** Values must be JSON. */
interface StorageArea {
  get(key: string, fallback?: any): any
  set(key: string, value: unknown): void
  remove(key: string): void
  keys(): string[]
}
interface Input {
  scene: Scene
  storage: StorageArea & { /** Kept separately for each script. */ script: StorageArea }
  /** From the plugin's panels. A field that hasn't been drawn yet is missing. */
  fields: Record<string, any>
  /** From the Plugins dialog. */
  settings: Record<string, any>
}

type Field = { id: string; label: string } & (
  | { type: 'input' | 'textarea'; placeholder?: string; value?: string }
  | { type: 'number'; value?: number; min?: number; max?: number }
  | { type: 'select'; options: (string | { value: string; label: string })[]; value?: string }
  | { type: 'checkbox'; value?: boolean })
type Widget = Field
  | { type: 'text' | 'heading'; text: string }
  | { type: 'button'; command: string; label: string }
  | { type: 'stat'; label: string; value: string | number }
  | { type: 'bar'; label: string; value: number; max: number; detail?: string }
  | { type: 'list'; items: { text: string; detail?: string; /** Choosing the item goes to this block. */ block?: number }[] }
  | { type: 'table'; columns: string[]; rows: (string | number)[][] }

interface Problem {
  block: number
  /** Without `from` and `to`, the whole block is underlined. */
  from?: number
  to?: number
  message: string
  /** Replaces the underlined text if the writer chooses it. Needs script.edit. */
  fix?: string
}
type Imported = { name?: string; format?: Format; titlePage?: Partial<TitlePage> | null; sceneNumbers?: boolean }
  & ({ blocks: NewBlock[] } | { tabs: { name: string; blocks: NewBlock[] }[] })

/** Functions must be synchronous, and nothing in memory lasts between runs. */
declare const plugin: {
  command(id: string, run: (input: Input) => void): void
  panel(id: string, draw: (input: Input) => Widget[]): void
  check(id: string, find: (input: Input) => Problem[]): void
  status(id: string, show: (input: Input) => string | number | null | undefined): void
  exporter(id: string, write: (input: Input) => string): void
  /** Importers start a new script, so they can't read one from `scene`. */
  importer(id: string, read: (input: Input & { file: { name: string; text: string } }) => Imported): void
  on(event: 'open' | 'change', run: (input: Input) => void): void
  /** The plugin API this copy of Scene Margin offers, such as "1.0". Use it to check for features added in a later minor version. */
  readonly apiVersion: string
}
