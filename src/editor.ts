import { useLayoutEffect, useRef, useState } from 'react'
import { Mark, Node } from '@tiptap/core'
import Bold from '@tiptap/extension-bold'
import Document from '@tiptap/extension-document'
import HardBreak from '@tiptap/extension-hard-break'
import Highlight from '@tiptap/extension-highlight'
import Italic from '@tiptap/extension-italic'
import Strike from '@tiptap/extension-strike'
import Text from '@tiptap/extension-text'
import Underline from '@tiptap/extension-underline'
import { UndoRedo } from '@tiptap/extensions'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, Slice, type Node as PMNode, type Schema } from '@tiptap/pm/model'
import { AllSelection, EditorState, NodeSelection, Plugin, PluginKey, TextSelection, type Selection, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { CellSelection, isInTable } from '@tiptap/pm/tables'
import { useEditor, type Editor, type JSONContent, type UseEditorOptions } from '@tiptap/react'
import { isRevisionId, isSceneId, isSceneStatus, synopsisLimit, type PageLock, type Revisions, type SceneStatus } from './model'
import { markingSet, Production, productionMeta, Revised } from './revisions'
import { cleanSceneNumber } from './sceneNumbers'
import { docScenes, linkChoice, missingScene, sceneTitle, sceneTitles } from './branches'
import { isAlignment, isCommentId, isFontFamily, isListKind, isParagraphStyle, normalizeColor, outlineKinds, plainKind, safeImageSource, safeLink, speechKinds, textFormats, within, type Alignment, type Block, type DocumentTab, type Kind, type Format, type ParagraphFormatting, type TableCell as CellContent, type Template, type TextSpan } from './model'
import { Suggestions, type ExtraWords, type KnownLine } from './autocomplete'
import { KnownWords, refreshKnownWords } from './dictionary'
import { LogicMarks, refreshLogicMarks } from './logicMarks'
import { possibleValues } from './paths'
import type { GameVariable } from './variables'
import { PageLayout } from './pageLayout'
import { clearMarks, PluginMarks } from './pluginMarks'
import { clearSearchState, SearchHighlights } from './search'
import { DualSide, dualDepth, leaveSide, ScriptDual } from './dual'
import { nextCell, ScriptTable, TableCell, TableRow } from './tables'
import { cycleKind, emptyKind, isLeaving, nextKind, TypingFlow } from './typingFlow'

const ScriptDocument = Document.extend({ content: '(scriptBlock | scriptImage | scriptTable | scriptDual)+' })

function readFontStyle(element: HTMLElement) {
  const font = element.style.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '')
  const measure = element.style.fontSize.match(/^(\d+(?:\.\d+)?)(px|pt)$/)
  const size = measure ? Math.round(Number(measure[1]) * (measure[2] === 'px' ? 0.75 : 1)) : undefined
  const color = normalizeColor(element.style.color)
  return { font: isFontFamily(font) ? font : null, size: within(size, 6, 96) ? size : null, color: color ?? null }
}

const TextInk = Mark.create({
  name: 'ink',
  addAttributes() {
    return { color: { default: null, rendered: false }, font: { default: null, rendered: false }, size: { default: null, rendered: false } }
  },
  parseHTML() {
    return [{ tag: 'span[style]', getAttrs: element => {
      const style = readFontStyle(element)
      return style.color || style.font || style.size ? style : false
    } }, { style: 'color', getAttrs: value => {
      const color = normalizeColor(value)
      return color ? { color } : false
    } }]
  },
  renderHTML({ mark }) {
    const { color, font, size } = mark.attrs
    const style = [normalizeColor(color) && `--ink-color: ${normalizeColor(color)}; color: ${normalizeColor(color)}`,
      isFontFamily(font) && `font-family: "${font}", ${font === 'Courier Prime' ? 'monospace' : ['Georgia', 'Times New Roman'].includes(font) ? 'serif' : 'sans-serif'}`,
      within(size, 6, 96) && `font-size: ${size}pt`].filter(Boolean).join('; ')
    return ['span', style ? { style } : {}, 0]
  },
})

const ScriptLink = Mark.create({
  name: 'scriptLink',
  inclusive: false,
  addAttributes() { return { href: { default: null, rendered: false } } },
  parseHTML() { return [{ tag: 'a[href]', getAttrs: el => {
    const href = safeLink(el.getAttribute('href'))
    return href ? { href } : false
  } }] },
  renderHTML({ mark }) {
    const href = safeLink(mark.attrs.href)
    return href ? ['a', { href, target: '_blank', rel: 'noopener noreferrer' }, 0] : ['span', 0]
  },
})

const CommentAnchor = Mark.create({
  name: 'commentAnchor',
  excludes: '',
  inclusive: false,
  addAttributes() { return { id: { default: null, rendered: false } } },
  renderHTML({ mark }) { return ['span', isCommentId(mark.attrs.id) ? { 'data-comment-id': mark.attrs.id, class: 'comment-anchor' } : {}, 0] },
})

const ScriptImage = Node.create({
  name: 'scriptImage',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes() { return { src: { default: null, rendered: false }, alt: { default: '', rendered: false } } },
  parseHTML() {
    return [{ tag: 'figure[data-script-image]', getAttrs: element => {
      const image = element.querySelector('img')
      const src = image?.getAttribute('src')
      return safeImageSource(src) ? { src, alt: (image?.getAttribute('alt') ?? '').slice(0, 350) } : false
    } }]
  },
  renderHTML({ node }) {
    const { src, alt } = node.attrs
    return ['figure', { class: 'script-image', 'data-script-image': '' },
      ...(safeImageSource(src) ? [['img', { src, alt, draggable: 'false' }]] : [])]
  },
})

const paragraphKeys = ['alignment', 'indent', 'paragraphStyle', 'lineHeight', 'spaceAfter'] as const

const ScriptBlock = Node.create<{ kinds: Kind[]; format: Format }>({
  name: 'scriptBlock',
  group: 'block',
  content: 'inline*',
  marks: [...textFormats, 'ink', 'scriptLink', 'commentAnchor', 'revised'].join(' '),
  addOptions() { return { kinds: ['action'], format: 'freeform' } },
  addAttributes() {
    return {
      kind: { default: plainKind(this.options.kinds), rendered: false },
      alignment: {
        default: null,
        parseHTML: element => isAlignment(element.style.textAlign) ? element.style.textAlign : null,
        renderHTML: ({ alignment }) => isAlignment(alignment) ? { style: `text-align: ${alignment}` } : {},
      },
      indent: {
        default: null,
        parseHTML: element => Math.min(160, Math.max(0, Number(element.getAttribute('data-script-indent')) || 0)) || null,
        renderHTML: ({ indent }) => typeof indent === 'number' && indent > 0 && indent <= 160
          ? { 'data-script-indent': indent, style: `--script-indent: ${indent}px` } : {},
      },
      paragraphStyle: {
        default: null,
        parseHTML: element => element.getAttribute('data-paragraph-style'),
        renderHTML: ({ paragraphStyle }) => isParagraphStyle(paragraphStyle) ? { 'data-paragraph-style': paragraphStyle } : {},
      },
      lineHeight: {
        default: null,
        parseHTML: element => Number(element.getAttribute('data-line-height')) || null,
        renderHTML: ({ lineHeight }) => within(lineHeight, 1, 3) ? { 'data-line-height': lineHeight, style: `line-height: ${lineHeight}` } : {},
      },
      spaceAfter: {
        default: null,
        parseHTML: element => element.hasAttribute('data-space-after') ? Number(element.getAttribute('data-space-after')) : null,
        renderHTML: ({ spaceAfter }) => within(spaceAfter, 0, 48) ? { 'data-space-after': spaceAfter, style: `margin-block-end: ${spaceAfter}pt` } : {},
      },
      checked: { default: false, rendered: false, parseHTML: element => element.getAttribute('data-checked') === 'true' },
      // Never copied with the text, so a pasted or split heading can't repeat a number.
      sceneNumber: { default: null, rendered: false, parseHTML: () => null },
      // A heading's synopsis and status stay with it when it moves, but aren't copied with its text either.
      synopsis: { default: null, rendered: false, parseHTML: () => null },
      status: { default: null, rendered: false, parseHTML: () => null },
      // Links between scenes are copied with the text, so cutting a scene and pasting it elsewhere keeps its links.
      // A pasted copy of a scene that is still there loses the ID again (see keepLinks).
      sceneId: {
        default: null,
        parseHTML: element => isSceneId(element.getAttribute('data-scene-id')) ? element.getAttribute('data-scene-id') : null,
        renderHTML: ({ kind, sceneId }) => kind === 'scene' && isSceneId(sceneId) ? { 'data-scene-id': sceneId } : {},
      },
      target: {
        default: null,
        parseHTML: element => isSceneId(element.getAttribute('data-target')) ? element.getAttribute('data-target') : null,
        renderHTML: ({ kind, target }) => kind === 'choice' && isSceneId(target) ? { 'data-target': target } : {},
      },
      // The title of the scene a choice leads to, kept up to date by keepLinks. Pages and print show it after the choice.
      targetLabel: {
        default: null,
        parseHTML: () => null,
        renderHTML: ({ kind, target, targetLabel }) => kind !== 'choice' || !isSceneId(target) ? {}
          : typeof targetLabel === 'string' ? { 'data-target-label': targetLabel } : { 'data-target-label': missingScene, 'data-target-missing': '' },
      },
    }
  },
  parseHTML() {
    return [{
      tag: 'div[data-script-block]',
      getAttrs: element => {
        const kind = element.getAttribute('data-script-block') as Kind
        return { kind: this.options.kinds.includes(kind) || isListKind(kind) ? kind : this.options.kinds[0] }
      },
    }, ...['p', 'div:not([data-script-block])', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map(tag => ({ tag }))]
  },
  renderHTML({ node, HTMLAttributes }) {
    const { kind, checked } = node.attrs
    const attrs = { ...HTMLAttributes, 'data-script-block': kind, class: 'script-block' }
    if (kind !== 'checklist') return ['div', attrs, 0]
    return ['div', { ...attrs, 'data-checked': String(checked) },
      ['button', { type: 'button', contenteditable: 'false', 'data-check-item': '', role: 'checkbox', 'aria-checked': String(checked), 'aria-label': checked ? 'Uncheck item' : 'Check item' }],
      ['span', { class: 'checklist-content' }, 0]]
  },
  addProseMirrorPlugins() {
    const { kinds } = this.options
    const editor = this.editor
    return [keepLinks(), choiceTargets(index => goToTarget(editor, index)), new Plugin({
      // Clearing the whole script starts it again from the format's first element.
      appendTransaction(transactions, old, state) {
        const only = state.doc.firstChild
        if (!(old.selection instanceof AllSelection) || !transactions.some(item => item.docChanged) || transactions.some(item => item.getMeta('history$'))
          || state.doc.childCount > 1 || only?.type.name !== 'scriptBlock' || only.content.size || only.attrs.kind === kinds[0]) return
        return state.tr.setNodeMarkup(0, undefined, { ...only.attrs, kind: kinds[0] })
      },
    })]
  },
  addKeyboardShortcuts() {
    const { kinds, format } = this.options
    const onTab = (direction: 1 | -1) => {
      const { $from } = this.editor.state.selection
      if (!$from.depth || isLeaving(this.editor.view)) return false
      if (isInTable(this.editor.state)) return nextCell(this.editor, direction)
      const kind = $from.parent.attrs.kind as Kind
      // A pair holds speech, so Tab cycles only through its parts there.
      const choices = dualDepth($from) ? speechKinds.filter(item => kinds.includes(item)) : kinds
      return isListKind(kind) ? changeIndent(this.editor, direction) : setKind(this.editor, cycleKind(kind, choices.length ? choices : kinds, direction))
    }
    const shortcuts: Record<string, () => boolean> = {
      Tab: () => onTab(1),
      'Shift-Tab': () => onTab(-1),
      Enter: () => {
        const { $from, empty } = this.editor.state.selection
        if (this.editor.state.selection instanceof NodeSelection && this.editor.state.selection.node.type.name === 'scriptImage') {
          return insertBlocks(this.editor, [{ kind: this.options.kinds.includes('action') ? 'action' : this.options.kinds[0], text: '' }])
        }
        if (!$from.depth) return false
        if (this.editor.state.selection instanceof CellSelection) return true
        const inTable = isInTable(this.editor.state)
        const { parent } = $from
        const kind = (parent.attrs.kind ?? kinds[0]) as Kind
        if (empty && dualDepth($from)) {
          const following = nextKind(kind, kinds, format)
          const ends = $from.parentOffset === parent.content.size
          if (isBlank(parent)) return leaveSide(this.editor, true, kind === 'dialogue' || kind === 'parenthetical' ? following : plainKind(kinds))
          if (ends && !speechKinds.includes(following)) return leaveSide(this.editor, false, following)
        }
        if (empty && isBlank(parent) && !inTable) {
          const changed = emptyKind(kind, kinds, format)
          if (changed) return setKind(this.editor, changed)
        }
        // Enter just inside a closing bracket finishes the parenthetical.
        const closing = kind === 'parenthetical' && empty && parent.textBetween($from.parentOffset, parent.content.size) === ')'
        const next = empty && (closing || $from.parentOffset === parent.content.size)
          ? !parent.content.size && isListKind(kind) ? plainKind(kinds) : inTable ? kind : nextKind(kind, kinds, format)
          : kind
        const chain = this.editor.chain()
        return (closing ? chain.setTextSelection($from.end()) : chain).splitBlock().command(({ tr }) => {
          const current = tr.selection.$from
          tr.setNodeMarkup(current.before(), undefined, { kind: next,
            ...(kind === next ? { ...$from.parent.attrs, checked: false, sceneNumber: null, synopsis: null, status: null, revision: null, pageLock: null, pageLockAt: null, sceneId: null, target: null, targetLabel: null } : {}) })
          return true
        }).run()
      },
    }
    this.options.kinds.forEach((kind, index) => {
      shortcuts[`Alt-${index + 1}`] = () => setKind(this.editor, kind)
    })
    return shortcuts
  },
})

/** An untouched pair of brackets counts as an empty parenthetical. */
const isBlank = (node: PMNode) => !node.content.size || (node.attrs.kind === 'parenthetical' && node.textContent === '()')

/** The revision and page lock a block carries, as node attributes. */
const productionAttrs = ({ revision, pageLock, pageLockAt }: Block) => ({ ...(revision ? { revision } : {}), ...(pageLock ? { pageLock, ...(pageLockAt ? { pageLockAt } : {}) } : {}) })

function readProduction(node: PMNode): Pick<Block, 'revision'> & PageLock {
  const { revision, pageLock, pageLockAt } = node.attrs
  const label = cleanSceneNumber(pageLock)
  return { ...(isRevisionId(revision) ? { revision } : {}), ...(label ? { pageLock: label, ...(within(pageLockAt, 1, 250_000) ? { pageLockAt } : {}) } : {}) }
}

export function blockJSON(block: Block): JSONContent {
  const { kind, text, spans = [], image, table, dual, ...attributes } = block
  if (kind === 'image' && image) return { type: 'scriptImage', attrs: { ...image, ...productionAttrs(block) } }
  if (kind === 'dual' && dual) return { type: 'scriptDual', attrs: productionAttrs(block), content: dual.map(side => ({ type: 'dualSide', content: side.map(blockJSON) })) }
  if (kind === 'table' && table) return { type: 'scriptTable', attrs: { widths: table.widths ?? null, ...productionAttrs(block) }, content: table.rows.map(cells => ({ type: 'tableRow',
    content: cells.map(({ blocks, colspan = 1, rowspan = 1 }) => ({ type: 'tableCell', attrs: { colspan, rowspan }, content: blocks.map(blockJSON) })) })) }
  const content: JSONContent[] = []
  function append(part: string, span?: TextSpan) {
    const marks: NonNullable<JSONContent['marks']> = span?.formats.map(type => type === 'highlight' && span.highlightColor
      ? { type, attrs: { color: span.highlightColor } } : { type }) ?? []
    if (span && (span.color || span.font || span.size)) marks.push({ type: 'ink', attrs: { color: span.color, font: span.font, size: span.size } })
    if (span?.href) marks.push({ type: 'scriptLink', attrs: { href: span.href } })
    span?.commentIds?.forEach(id => marks.push({ type: 'commentAnchor', attrs: { id } }))
    if (span?.revision) marks.push({ type: 'revised', attrs: { set: span.revision } })
    part.split('\n').forEach((line, index) => {
      if (index) content.push({ type: 'hardBreak' })
      if (line) content.push({ type: 'text', text: line, ...(marks.length ? { marks } : {}) })
    })
  }
  let end = 0
  for (const span of spans) {
    append(text.slice(end, span.from))
    append(text.slice(span.from, span.to), span)
    end = span.to
  }
  append(text.slice(end))
  return { type: 'scriptBlock', attrs: { kind, ...attributes }, content }
}

function scriptJSON(blocks: Block[]): JSONContent {
  const titles = sceneTitles(blocks)
  return { type: 'doc', content: blocks.map(block => {
    const json = blockJSON(block)
    return block.kind === 'choice' && block.target ? { ...json, attrs: { ...json.attrs, targetLabel: titles.get(block.target) ?? null } } : json
  }) }
}

export const blockNodes = (schema: Schema, blocks: Block[]) => blocks.map(block => schema.nodeFromJSON(blockJSON(block)))

export function documentFor(editor: Editor, blocks: Block[]) {
  return editor.schema.nodeFromJSON(scriptJSON(blocks))
}

function blockText(node: PMNode) {
  return node.textBetween(0, node.content.size, '', '\n')
}

export function editorBlocks(editor: Editor): Block[] {
  return readBlocks(editor.state.doc)
}

/** The blocks of a script document that isn't open in an editor. */
export const docBlocks = (doc: PMNode): Block[] => readBlocks(doc)

/** A script document for blocks, without opening them in an editor. */
export const blocksDoc = (schema: Schema, blocks: Block[]): PMNode => schema.nodeFromJSON(scriptJSON(blocks))

function readTable(table: PMNode): Block {
  const rows: CellContent[][] = []
  table.forEach(row => {
    const cells: CellContent[] = []
    row.forEach(cell => {
      const { colspan, rowspan } = cell.attrs
      cells.push({ blocks: readBlocks(cell), ...(colspan > 1 ? { colspan } : {}), ...(rowspan > 1 ? { rowspan } : {}) })
    })
    rows.push(cells)
  })
  return { kind: 'table', text: '', table: { rows, ...(table.attrs.widths ? { widths: table.attrs.widths } : {}) }, ...readProduction(table) }
}

function readBlocks(parent: PMNode): Block[] {
  // Only the script's own list of blocks can hold links between scenes.
  const top = parent.type.name === 'doc'
  const blocks: Block[] = []
  parent.forEach(node => {
    if (node.type.name === 'scriptImage') {
      blocks.push({ kind: 'image', text: '', image: { src: node.attrs.src, alt: node.attrs.alt }, ...readProduction(node) })
      return
    }
    if (node.type.name === 'scriptTable') { blocks.push(readTable(node)); return }
    if (node.type.name === 'scriptDual') { blocks.push({ kind: 'dual', text: '', dual: [readBlocks(node.child(0)), readBlocks(node.child(1))], ...readProduction(node) }); return }
    const spans: NonNullable<Block['spans']> = []
    node.forEach((child, offset) => {
      if (!child.isText || !child.marks.length) return
      const span = formatSpan(child.marks, offset, offset + child.nodeSize)
      if (span) spans.push(span)
    })
    const { kind, checked, sceneNumber, synopsis, status, sceneId, target } = node.attrs
    const formatting = Object.fromEntries(paragraphKeys.filter(key => node.attrs[key] != null).map(key => [key, node.attrs[key]]))
    const heading = outlineKinds.includes(kind)
    blocks.push({ kind, text: blockText(node), ...formatting, ...(spans.length ? { spans } : {}), ...(checked ? { checked: true } : {}),
      ...(kind === 'scene' && sceneNumber ? { sceneNumber } : {}),
      ...(heading && typeof synopsis === 'string' && synopsis ? { synopsis } : {}), ...(heading && isSceneStatus(status) ? { status } : {}),
      ...(top && kind === 'scene' && isSceneId(sceneId) ? { sceneId } : {}), ...(top && kind === 'choice' && isSceneId(target) ? { target } : {}),
      ...readProduction(node) })
  })
  return blocks
}

function formatSpan(marks: PMNode['marks'], from: number, to: number): TextSpan | undefined {
  const formats = textFormats.filter(format => marks.some(mark => mark.type.name === format))
  const ink = marks.find(mark => mark.type.name === 'ink')?.attrs
  const color = normalizeColor(ink?.color)
  const font = isFontFamily(ink?.font) ? ink.font : undefined
  const size = within(ink?.size, 6, 96) ? ink.size : undefined
  const href = safeLink(marks.find(mark => mark.type.name === 'scriptLink')?.attrs.href)
  const commentIds = marks.filter(mark => mark.type.name === 'commentAnchor').map(mark => mark.attrs.id).filter(isCommentId)
  const highlightColor = normalizeColor(marks.find(mark => mark.type.name === 'highlight')?.attrs.color)
  const revision = marks.find(mark => mark.type.name === 'revised')?.attrs.set
  if (formats.length || color || font || size || href || commentIds.length || isRevisionId(revision)) return { from, to, formats, ...(color ? { color } : {}),
    ...(highlightColor ? { highlightColor } : {}), ...(font ? { font } : {}), ...(size ? { size } : {}), ...(href ? { href } : {}),
    ...(commentIds.length ? { commentIds } : {}), ...(isRevisionId(revision) ? { revision } : {}) }
}

export function useScriptEditor(template: Template, tab: DocumentTab, tabs: DocumentTab[], onChange: (tabId: string, blocks: Block[]) => void, active: boolean, words: ExtraWords, dictionary: string[] = [], revisions?: Revisions, variables: GameVariable[] = []) {
  const accepted = useRef(dictionary)
  accepted.current = dictionary
  const production = useRef(revisions)
  production.current = revisions
  const known = useRef(variables)
  known.current = variables
  const { kinds, format } = template
  const tabList = useRef(tabs)
  tabList.current = tabs
  const wordLists = useRef(words)
  wordLists.current = words
  const displayed = useRef(tab.id)
  const sessions = useRef(new Map<string, { state: EditorState; scroll: number; blocks?: Block[] }>())
  // Tiptap compares these by identity, and would set the editor up again on each render if they were new.
  const [options] = useState(() => ({
    extensions: [ScriptDocument, ScriptBlock.configure({ kinds, format }), ScriptImage, ScriptTable, TableRow, TableCell, ScriptDual, DualSide, Text, HardBreak, Bold, Italic, Underline, Strike, Highlight.configure({ multicolor: true }), TextInk, ScriptLink, CommentAnchor, UndoRedo, SearchHighlights, PluginMarks, PageLayout,
      TypingFlow.configure({ kinds, format }), KnownWords.configure({ words: () => accepted.current }), Revised,
      Production.configure({ marking: () => markingSet(production.current)?.id, scenesLocked: () => !!tabList.current.find(item => item.id === displayed.current)?.locked?.scenes }),
      LogicMarks.configure({ variables: () => known.current, others: () => tabList.current.filter(item => item.id !== displayed.current).flatMap(item => item.blocks) }),
      Suggestions.configure({ format, words: () => wordLists.current, variables: () => known.current.map(item => item.name), others: (): KnownLine[] => tabList.current.filter(item => item.id !== displayed.current).flatMap(item => item.blocks) })],
    enableInputRules: false,
    enablePasteRules: false,
    content: scriptJSON(tab.blocks),
    autofocus: active && tab.blocks.length === 1 && !tab.blocks[0].text && window.matchMedia('(pointer: fine)').matches ? 'start' : false,
    editorProps: {
      attributes: { class: 'script-content', 'aria-label': 'Script draft', role: 'textbox', 'aria-multiline': 'true',
        'aria-description': 'Tab changes the element type. Press Escape, then Tab, to leave the script.' },
      handleDOMEvents: {
        click(view, event) {
          const button = event.target instanceof Element ? event.target.closest('[data-check-item]') : null
          const wrapper = button?.closest('[data-script-block="checklist"]')
          if (!wrapper) return false
          const inside = view.state.doc.resolve(view.posAtDOM(wrapper, 0))
          const node = inside.depth ? inside.parent : inside.nodeAfter
          if (node?.attrs.kind !== 'checklist') return false
          event.preventDefault()
          view.dispatch(view.state.tr.setNodeMarkup(inside.depth ? inside.before() : inside.pos, undefined, { ...node.attrs, checked: !node.attrs.checked }))
          return true
        },
      },
      clipboardTextParser: (text, context) => {
        const kind = context.parent.attrs.kind ?? kinds[0]
        const nodes = text.replace(/\r\n?/g, '\n').split('\n').map(line => context.doc.type.schema.nodeFromJSON(blockJSON({ kind, text: line })))
        return Slice.maxOpen(Fragment.fromArray(nodes))
      },
      handlePaste(view, event, slice) {
        const html = event.clipboardData?.getData('text/html')
        if (!html || html.includes('data-script-block')) return false
        const { state } = view
        const kind = state.selection.$from.parent.attrs.kind ?? kinds[0]
        const blocks: PMNode[] = []
        let formatted = false
        let table = false
        slice.content.forEach(node => { if (node.type.name === 'scriptTable') table = true })
        if (table) {
          // Cells pasted into a table are placed by prosemirror-tables.
          if (isInTable(state)) return false
          slice.content.forEach(node => { blocks.push(node.type.name === 'scriptBlock' ? node.type.create({ ...node.attrs, kind }, node.content) : node) })
          view.dispatch(state.tr.replaceSelection(new Slice(Fragment.fromArray(blocks), 0, 0)).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView())
          return true
        }
        slice.content.forEach(node => {
          if (node.type.name !== 'scriptBlock') return
          node.forEach(child => { if (child.marks.length) formatted = true })
          if (node.attrs.alignment) formatted = true
          blocks.push(node.type.create({ kind, alignment: node.attrs.alignment, indent: node.attrs.indent }, node.content))
        })
        if (formatted && blocks.length === slice.content.childCount) {
          const content = new Slice(Fragment.fromArray(blocks), slice.openStart, slice.openEnd)
          view.dispatch(state.tr.replaceSelection(content).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView())
          return true
        }
        const plain = event.clipboardData?.getData('text/plain')
        if (plain === undefined) return false
        view.pasteText(plain)
        return true
      },
    },
  } satisfies UseEditorOptions))
  const editor = useEditor({ ...options, onUpdate: ({ editor }) => onChange(displayed.current, editorBlocks(editor)) })
  const dictionaryKey = dictionary.join('\n')
  useLayoutEffect(() => {
    try { if (editor && !editor.isDestroyed) refreshKnownWords(editor.view) } catch { /* Not on the page yet, and it reads the dictionary when it is. */ }
  }, [editor, dictionaryKey])
  // Changes in other tabs can settle conditions in this one, so what they do to the variables counts too.
  const othersKey = variables.length ? JSON.stringify([...possibleValues(tabs.filter(item => item.id !== tab.id).flatMap(item => item.blocks), variables)].map(([name, value]) => [name, { ...value, points: [...value.points] }])) : ''
  const variablesKey = JSON.stringify(variables) + othersKey
  useLayoutEffect(() => {
    try { if (editor && !editor.isDestroyed) refreshLogicMarks(editor.view) } catch { /* Not on the page yet, and it reads the variables when it is. */ }
  }, [editor, variablesKey])
  useLayoutEffect(() => {
    if (!editor || displayed.current === tab.id) return
    const writer = editor.view.dom.closest('.writer')
    const { state, view } = editor
    sessions.current.set(displayed.current, { state: clearMarks(clearSearchState(state)), scroll: writer?.scrollTop ?? 0,
      blocks: tabList.current.find(item => item.id === displayed.current)?.blocks })
    const session = sessions.current.get(tab.id)
    // The other pane may have edited this tab since it was last shown here. Its saved text always wins.
    const previous = session?.blocks === tab.blocks ? session : undefined
    displayed.current = tab.id
    view.updateState(previous?.state ?? EditorState.create({ doc: editor.schema.nodeFromJSON(scriptJSON(tab.blocks)), plugins: state.plugins }))
    view.dispatch(view.state.tr)
    if (writer) writer.scrollTop = previous?.scroll ?? 0
  }, [editor, tab.id, tab.blocks])
  return editor
}

export function setKind(editor: Editor, kind: Kind) {
  const { selection } = editor.state
  const { parent, depth } = selection.$from
  if (!selection.empty || !depth || !isBlank(parent) || (kind === 'parenthetical') === (parent.content.size > 0)) return changeBlocks(editor, { kind })
  // Brackets arrive and leave with an empty parenthetical.
  return editor.chain().focus().command(({ tr }) => {
    const { $from } = tr.selection
    tr.setNodeMarkup($from.before(), undefined, { ...parent.attrs, kind })
    if (kind === 'parenthetical') tr.insertText('()', $from.start()).setSelection(TextSelection.create(tr.doc, $from.start() + 1))
    else tr.delete($from.start(), $from.end())
    return true
  }).run()
}

export function changeIndent(editor: Editor, direction: -1 | 1) {
  return changeBlocks(editor, attrs => ({ indent: Math.max(0, Math.min((attrs.indent ?? 0) + direction * 20, 160)) || null }))
}

export function setAlignment(editor: Editor, alignment: Alignment | null) {
  return changeBlocks(editor, { alignment })
}

type ParagraphChanges = { [Key in keyof ParagraphFormatting]?: ParagraphFormatting[Key] | null } & { kind?: Kind; checked?: boolean }

/** Every paragraph touched by the selection, including each cell of a selection inside a table. */
export function selectedBlocks({ ranges }: Selection, visit: (node: PMNode, position: number) => void) {
  for (const { $from, $to } of ranges) {
    const start = $from.parent.isTextblock ? $from.before() : $from.pos
    $from.doc.nodesBetween(start, Math.min($from.doc.content.size, Math.max(start + 1, $to.pos)), (node, position) => {
      if (node.type.name !== 'scriptBlock') return true
      visit(node, position)
      return false
    })
  }
}

export function changeBlocks(editor: Editor, attributes: ParagraphChanges | ((current: PMNode['attrs']) => ParagraphChanges)) {
  return editor.chain().focus().command(({ tr }) => {
    selectedBlocks(tr.selection, (node, pos) => {
      const changes = typeof attributes === 'function' ? attributes(node.attrs) : attributes
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...changes })
    })
    return true
  }).run()
}

export function jumpTo(editor: Editor, index: number) {
  let position = 0
  for (let i = 0; i < index && i < editor.state.doc.childCount; i++) position += editor.state.doc.child(i).nodeSize
  editor.chain().focus(undefined, { scrollIntoView: false }).setTextSelection(position + 1).run()
  const target = editor.view.nodeDOM(position)
  if (target instanceof HTMLElement) target.scrollIntoView({ block: 'nearest' })
}

/**
 * Moves the blocks from start up to end so they begin at target, in one step that Undo reverses, and puts the
 * cursor at the start of the moved part. Returns the moved part's new first block, or undefined if nothing moved.
 * Moves made from the keyboard leave focus where it was, so the next key moves the part again.
 */
export function moveBlocks(editor: Editor, start: number, end: number, target: number, focus = true) {
  const { doc } = editor.state
  if (start >= end || end > doc.childCount || target < 0 || target > doc.childCount || (target >= start && target <= end)) return
  const offset = (index: number) => {
    let position = 0
    for (let i = 0; i < index; i++) position += doc.child(i).nodeSize
    return position
  }
  const from = offset(start), to = offset(end)
  const content = doc.slice(from, to).content
  const landing = target > end ? offset(target) - (to - from) : offset(target)
  const chain = editor.chain()
  ;(focus ? chain.focus(undefined, { scrollIntoView: false }) : chain).command(({ tr }) => {
    tr.delete(from, to).insert(landing, content)
    tr.setSelection(TextSelection.near(tr.doc.resolve(landing + 1)))
    // Each move is its own step for Undo, even right after typing or another move.
    closeHistory(tr)
    return true
  }).run()
  const moved = target > end ? target - (end - start) : target
  const shown = editor.view.nodeDOM(landing)
  if (shown instanceof HTMLElement) shown.scrollIntoView({ block: 'nearest' })
  return moved
}

/** Sets the synopsis and status of the heading at this block, in one step that Undo reverses. */
export function setHeadingDetails(editor: Editor, index: number, synopsis: string, status: SceneStatus | null) {
  const { doc } = editor.state
  if (index < 0 || index >= doc.childCount || !outlineKinds.includes(doc.child(index).attrs.kind)) return
  let position = 0
  for (let i = 0; i < index; i++) position += doc.child(i).nodeSize
  const node = doc.child(index)
  editor.chain().command(({ tr }) => {
    tr.setNodeMarkup(position, undefined, { ...node.attrs, synopsis: synopsis.trim().slice(0, synopsisLimit) || null, status })
    closeHistory(tr)
    return true
  }).run()
}

export function currentOutline(blocks: Block[], index: number) {
  return blocks.reduce((closest, block, position) => position <= index && outlineKinds.includes(block.kind) && block.text.trim() ? position : closest, -1)
}

export type Anchor = {
  doc: PMNode; from: number; to: number; end: number; selection: string; inline: boolean;
}

export function captureAnchor(editor: Editor): Anchor {
  const { state } = editor
  const { $from, $to, from, to, empty } = state.selection
  return { doc: state.doc, from, to, end: !$to.depth ? state.doc.content.size : $to.parent.type.name === 'tableCell' ? $to.pos : $to.after(), selection: empty ? '' : state.doc.textBetween(from, to, '\n', '\n'), inline: $from.parent.isTextblock && $from.sameParent($to) }
}

export function insertBlocks(editor: Editor, blocks: Block[], anchor = captureAnchor(editor)) {
  const inserted = editor.chain().focus().command(({ tr }) => {
    const nodes = blocks.map(block => tr.doc.type.schema.nodeFromJSON(blockJSON(block)))
    closeHistory(tr)
    // Pictures and tables can't go inside a cell, so they follow the whole table.
    // So do paragraphs that aren't speech, when the cursor is in dual dialogue.
    const $end = tr.doc.resolve(anchor.end)
    const outside = dualDepth($end) > 0 && nodes.some(node => !speechKinds.includes(node.attrs.kind))
    const end = $end.depth && (outside || nodes.some(node => node.type.name !== 'scriptBlock')) ? $end.after(1) : anchor.end
    tr.insert(end, Fragment.fromArray(nodes))
    tr.setSelection(TextSelection.near(tr.doc.resolve(end + 1)))
    return true
  }).scrollIntoView().run()
  if (inserted) editor.view.dispatch(closeHistory(editor.state.tr))
  return inserted
}

export function replaceSelection(editor: Editor, text: string, anchor: Anchor) {
  const replaced = editor.chain().focus().command(({ tr }) => {
    const kind = tr.doc.resolve(anchor.from).parent.attrs.kind as Kind
    const span = text ? formatSpan(tr.doc.resolve(anchor.from).nodeAfter?.marks ?? [], 0, text.length) : undefined
    const spans = span ? [span] : undefined
    const node = tr.doc.type.schema.nodeFromJSON(blockJSON({ text, kind, spans }))
    closeHistory(tr)
    tr.replaceWith(anchor.from, anchor.to, node.content)
    tr.setSelection(TextSelection.near(tr.doc.resolve(anchor.from + node.content.size)))
    return true
  }).scrollIntoView().run()
  if (replaced) editor.view.dispatch(closeHistory(editor.state.tr))
  return replaced
}

/** Fixes the scene number of every heading the label map names, or frees them all when labels is null. One undo step. */
export function setSceneNumbers(editor: Editor, labels: Map<number, string | null> | null) {
  const changed = editor.chain().focus(undefined, { scrollIntoView: false }).command(({ tr }) => {
    closeHistory(tr)
    // Fixing a number is no revision, and never leaves a scene behind as omitted.
    tr.setMeta(productionMeta, true)
    tr.doc.forEach((node, position, index) => {
      if (node.type.name !== 'scriptBlock' || node.attrs.kind !== 'scene') return
      const value = labels ? labels.has(index) ? labels.get(index) ?? null : node.attrs.sceneNumber : null
      if (value !== node.attrs.sceneNumber) tr.setNodeMarkup(position, undefined, { ...node.attrs, sceneNumber: value })
    })
    return tr.docChanged
  }).run()
  if (changed) editor.view.dispatch(closeHistory(editor.state.tr))
  return changed
}

export function hasFixedScenes(doc: PMNode) {
  let found = false
  doc.forEach(node => { found ||= node.attrs.kind === 'scene' && !!node.attrs.sceneNumber })
  return found
}

/**
 * Keeps links between scenes sound after every change. A scene ID that turns up twice, as when a scene is copied
 * and pasted, stays with the scene that had it and leaves the copy. Each choice's label follows its scene's text.
 */
function keepLinks() {
  return new Plugin({
    appendTransaction(transactions, old, state) {
      if (!transactions.some(item => item.docChanged)) return
      const tr = state.tr
      const scenes = docScenes(state.doc)
      const seen = new Map<string, number[]>()
      for (const scene of scenes) if (scene.id) seen.set(scene.id, [...seen.get(scene.id) ?? [], scene.pos])
      const before = new Map(docScenes(old.doc).flatMap(scene => scene.id ? [[scene.id, scene.pos] as const] : []))
      const cleared = new Set<number>()
      for (const [id, places] of seen) {
        if (places.length < 2) continue
        const known = before.get(id)
        const mapped = known === undefined ? undefined : transactions.reduce((position, item) => item.mapping.map(position), known)
        const keep = places.includes(mapped ?? -1) ? mapped : places[0]
        for (const pos of places) if (pos !== keep) { tr.setNodeAttribute(pos, 'sceneId', null); cleared.add(pos) }
      }
      const titles = new Map(scenes.flatMap(scene => scene.id && !cleared.has(scene.pos) ? [[scene.id, sceneTitle(scene.text)] as const] : []))
      state.doc.forEach((node, pos) => {
        if (node.type.name !== 'scriptBlock') return
        const label = node.attrs.kind === 'choice' && isSceneId(node.attrs.target) ? titles.get(node.attrs.target) ?? null : null
        // Attribute steps only, so revision mode doesn't mark a choice when the scene it leads to is renamed.
        if (label !== node.attrs.targetLabel) tr.setNodeAttribute(pos, 'targetLabel', label)
      })
      return tr.docChanged ? tr.setMeta('addToHistory', false) : undefined
    },
  })
}

const targetsKey = new PluginKey<DecorationSet>('choiceTargets')

/**
 * In the editor, the scene a choice leads to is a button after the choice that jumps there. Pages and print draw
 * the same words from the block's data-target-label, which the editor hides.
 */
function choiceTargets(jump: (index: number) => void) {
  const build = (doc: PMNode) => {
    const found: Decoration[] = []
    doc.forEach((node, pos, index) => {
      if (node.type.name !== 'scriptBlock' || node.attrs.kind !== 'choice' || !isSceneId(node.attrs.target)) return
      const label: string | null = node.attrs.targetLabel
      found.push(Decoration.widget(pos + node.nodeSize - 1, () => {
        const button = document.createElement('span')
        button.className = 'choice-target'
        button.contentEditable = 'false'
        button.dataset.choiceTarget = String(index)
        button.setAttribute('role', 'button')
        if (label === null) {
          button.dataset.missing = ''
          button.textContent = missingScene
          button.title = 'The scene this choice led to is gone. Use Format, Choice leads to, to pick another.'
        } else {
          button.textContent = label
          button.title = `Go to ${label}`
          button.setAttribute('aria-label', `Go to ${label}`)
        }
        return button
      }, { side: 1, marks: [], ignoreSelection: true, key: `target:${index}:${label ?? ''}` }))
    })
    return DecorationSet.create(doc, found)
  }
  return new Plugin<DecorationSet>({
    key: targetsKey,
    state: { init: (_, state) => build(state.doc), apply: (tr, previous) => tr.docChanged ? build(tr.doc) : previous },
    props: {
      decorations: state => targetsKey.getState(state),
      handleDOMEvents: {
        mousedown(_, event) {
          const button = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-choice-target]') : null
          if (!button) return false
          event.preventDefault()
          if (!('missing' in button.dataset)) jump(Number(button.dataset.choiceTarget))
          return true
        },
      },
    },
  })
}

/** The scene the choice at this block leads to: its block index, or null if the choice leads nowhere or the scene is gone. */
export function choiceTarget(doc: PMNode, index: number) {
  if (index < 0 || index >= doc.childCount) return null
  const target = doc.child(index).attrs.target
  if (doc.child(index).attrs.kind !== 'choice' || !isSceneId(target)) return null
  return docScenes(doc).find(scene => scene.id === target)?.index ?? null
}

/** Moves the cursor to the scene the choice at this block leads to. */
export function goToTarget(editor: Editor, index: number) {
  const found = choiceTarget(editor.state.doc, index)
  if (found !== null) jumpTo(editor, found)
  return found !== null
}

/** Points the choice at this block to the scene heading at another, or to nothing, in one step that Undo reverses. */
export function setChoiceTarget(editor: Editor, index: number, scene: number | null) {
  const { doc } = editor.state
  if (index < 0 || index >= doc.childCount || (scene !== null && (scene < 0 || scene >= doc.childCount))) return false
  const start = (block: number) => { let position = 0; for (let i = 0; i < block; i++) position += doc.child(i).nodeSize; return position }
  const changed = editor.chain().focus(undefined, { scrollIntoView: false }).command(({ tr }: { tr: Transaction }) => {
    closeHistory(tr)
    return linkChoice(tr, start(index), scene === null ? null : start(scene))
  }).run()
  if (changed) editor.view.dispatch(closeHistory(editor.state.tr))
  return changed
}
