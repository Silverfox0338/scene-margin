import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { cleanWord, dictionaryLimit } from './dictionary'
import { flushSync } from 'react-dom'
import { useEditorState } from '@tiptap/react'
import type { Node as PMNode } from '@tiptap/pm/model'
import { History, Info, Lock, PenLine, AlignCenter, AlignJustify, AlignLeft, AlignRight, ArrowDownToLine, ArrowDownRight, AudioLines, Bold, Braces, Captions, Check, ChevronDown, CircleAlert, Clapperboard, FileDown, Columns2, Command as CommandIcon, FilePenLine, FileText, Film, FolderOpen, Hash, Highlighter, ImagePlus, Italic, Keyboard, ListChecks, Maximize, MessageSquare, Minimize, FileType, NotebookPen, PanelLeft, PanelRight, Plus, Printer, Puzzle, Redo2, Ruler, Search, Strikethrough, Table, Underline, Undo2, UserRound, Variable, Waypoints, X, Play } from 'lucide-react'
import type { ExtraWords } from './autocomplete'
import { Dialog, FormatIcon } from './dialogs'
import { checkFinalDraft, checkPlainText, checkWord, type ExportLoss } from './exportCheck'
import { exportWord } from './exportWord'
import { choiceTarget, editorBlocks, goToTarget, hasFixedScenes, insertBlocks, jumpTo, moveBlocks, setChoiceTarget, setHeadingDetails, setAlignment, setKind, setSceneNumbers } from './editor'
import { ChoiceLinkDialog, type SceneOption } from './ChoiceLink'
import { sceneTitle, writeLinks } from './branches'
import { VariablesDialog } from './VariablesDialog'
import { PlaytestPanel } from './PlaytestPanel'
import { DialogGraphPane } from './DialogGraphPane'
import { NpcDialog } from './NpcDialog'
import { renameNpc, speakingScenes } from './npcs'
import { variableUses } from './variables'
import { storyProblems } from './paths'
import { sectionEnd } from './sceneMove'
import { HeadingDetails } from './HeadingDetails'
import { SceneNumberDialog } from './SceneNumberDialog'
import { AboutDialog } from './About'
import { sceneLabels } from './sceneNumbers'
import { DocumentSidebar } from './DocumentSidebar'
import { PagePanel } from './PageSetup'
import { formatPage, isScreenplay } from './page'
import { PrintPages, tabLayout, useNarrow } from './PageView'
import { layoutDocument } from './pageLayout'
import { RevisionsPanel } from './RevisionsPanel'
import { clearRevisionMarks, hasRevisionMarks, lockPages, markingSet, nextRevision, unlockPages, withoutRevisions } from './revisions'
import { PaneDivider, ScriptPane, type PaneReport } from './ScriptPane'
import { HistoryPanel } from './ServerPanels'
import { useServer } from './sync'
import { exportFinalDraft, tabsInOrder } from './finalDraft'
import { plainText } from './tableModel'
import { insertTable } from './tables'
import { dualState, insertDual, toggleDual } from './dual'
import type { SaveStatus, SplitView } from './workspace'
import { createTab, orderedTabs, tabLimit } from './documentTabs'
import { EditorMenu, type MenuAction } from './EditorMenu'
import { EditorToolbar, zoomOptions } from './EditorToolbar'
import { CommentsPanel } from './CommentsPanel'
import { FindBar } from './FindBar'
import { RenameCharacter } from './RenameCharacter'
import { cueKinds, cueName, renameEdits } from './characters'
import { editTabs, tabDoc } from './projectSearch'
import { clearFormatting, removeCommentAnchor, revealComment } from './editorActions'
import { alignments, blockNames, outlineKinds, textFormats, type Block, type DocumentTab, type Draft, type Revisions, type SceneStatus, type ScriptComment, type TabLocks, tabTemplate } from './model'
import { PluginDialogs, PluginToolsPanel, snippetsFor } from './PluginTools'
import { shortcutOwners, showShortcut, suits, type CommandMenu, type Installed } from './plugins'
import { usePlugins, type PluginHost } from './usePlugins'
import { backup, download, downloadBytes, fileName } from './storage'
import { setAppearance, themeLabels, themes, useAppearance } from './appearance'
import './editor.css'
import './pages.css'

const elementIcons = {
  scene: Clapperboard, act: FileText, action: AlignLeft, character: UserRound, dialogue: MessageSquare,
  parenthetical: Braces, transition: ArrowDownRight, direction: AlignLeft, segment: FileText,
  speaker: UserRound, audio: AudioLines, shot: Film, voiceover: AudioLines, screen: Captions,
  choice: Braces, outcome: ArrowDownRight,
  title: FileText, section: Clapperboard, line: MessageSquare, bullet: AlignLeft, numbered: AlignLeft, checklist: ListChecks, image: ImagePlus, table: Table, dual: Columns2,
}

const formatControls = {
  bold: { label: 'Bold', key: 'B', icon: Bold },
  italic: { label: 'Italic', key: 'I', icon: Italic },
  underline: { label: 'Underline', key: 'U', icon: Underline },
  strike: { label: 'Strikethrough', key: null, icon: Strikethrough },
  highlight: { label: 'Highlight', key: null, icon: Highlighter },
}

const alignmentControls = {
  left: { label: 'Align left', icon: AlignLeft },
  center: { label: 'Center align', icon: AlignCenter },
  right: { label: 'Align right', icon: AlignRight },
  justify: { label: 'Justify', icon: AlignJustify },
}

type Nav = { onNew: () => void; onProjects: () => void; onPlugins: () => void; onSignIn: () => void }
type PanelView = 'elements' | 'page' | 'revisions' | 'comments' | 'history' | 'plugins' | 'playtest'
const panelViews: Record<PanelView, string> = { elements: 'Elements', page: 'Page', revisions: 'Revisions', comments: 'Comments', history: 'History', plugins: 'Plugins', playtest: 'Playtest' }
const isNarrow = () => window.matchMedia('(max-width: 880px)').matches

function DocumentTitle({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [value, setValue] = useState<string>()
  const button = useRef<HTMLButtonElement>(null)
  function finish(commit: boolean, restoreFocus = false) {
    const next = value?.trim()
    if (commit && next && next !== name) onRename(next)
    setValue(undefined)
    if (restoreFocus) requestAnimationFrame(() => button.current?.focus())
  }
  return <h1 className="document-title">
    {value === undefined ? <button ref={button} className="title-button" title="Rename script" onClick={() => setValue(name)}>{name}</button>
      : <input autoFocus aria-label="Script title" value={value} maxLength={100} onFocus={event => event.target.select()}
        onChange={event => setValue(event.target.value)} onBlur={() => finish(true)} onKeyDown={event => {
          if (event.key === 'Enter' || event.key === 'Escape') { event.stopPropagation(); finish(event.key === 'Enter', true) }
        }} />}
  </h1>
}

export function Writer({ draft, tab, split, status, plugins, host, onEdit, onRename, onTabs, onTabContents, onSelectTab, onComments, onProject, ...nav }: Nav & {
  draft: Draft; tab: DocumentTab; split?: SplitView; status: SaveStatus; plugins: Installed[]; host: PluginHost;
  onEdit: (tabId: string, blocks: Block[]) => void; onRename: (name: string) => void;
  onProject: (changes: Partial<Draft>) => void;
  onTabs: (tabs: DocumentTab[], replaced?: Record<string, Block[]>) => void; onTabContents: (contents: Record<string, Block[]>) => void; onSelectTab: (id: string, split?: SplitView) => void;
  onComments: (tabId: string, comments: ScriptComment[], blocks?: Block[]) => void;
}) {
  const server = useServer()
  // `tab` is always the one being written in. A pane keeps its side, and so its editor, when the other one closes.
  const active = split?.active ?? 0
  const [graphOpen, setGraphOpen] = useState(false)
  /** Scripts with choices can show their paths as a graph, in the place a second tab would go. */
  const graphShown = graphOpen && tabTemplate(draft, tab).kinds.includes('choice')
  const other = graphShown ? undefined : draft.tabs.find(item => item.id === split?.other && item.id !== tab.id)
  const panes = [{ slot: active, tab }, ...(other ? [{ slot: (active ? 0 : 1) as 0 | 1, tab: other }] : [])].sort((a, b) => a.slot - b.slot)
  const [reports, setReports] = useState<Partial<Record<0 | 1, PaneReport>>>({})
  const report = useCallback((slot: 0 | 1, next?: PaneReport) => setReports(current => ({ ...current, [slot]: next })), [])
  const [share, setShare] = useState(.5)
  const editor = reports[active]?.editor ?? null
  const pageStarts = reports[active]?.starts ?? []
  /** The editors of the tabs on screen, by tab, so project-wide changes to them can be undone. */
  const openEditors = Object.fromEntries(panes.flatMap(({ slot, tab: shown }) => reports[slot] ? [[shown.id, reports[slot].editor]] : []))
  const editorState = useEditorState({ editor, selector: ({ editor }) => editor && ({
    index: editor.state.selection.$from.index(0), position: editor.state.selection.from, kind: editor.state.selection.$from.parent.attrs.kind,
    heading: editor.state.selection.$from.depth === 1 && !!editor.state.selection.$from.parent.textContent.trim(),
    fixedScenes: hasFixedScenes(editor.state.doc), dual: dualState(editor),
    // A choice in the script's own list can lead to a scene: whether it does, and to which block.
    choice: editor.state.selection.$from.depth === 1 && editor.state.selection.$from.parent.attrs.kind === 'choice',
    linked: editor.state.selection.$from.depth === 1 && !!editor.state.selection.$from.parent.attrs.target,
    target: editor.state.selection.$from.depth === 1 ? choiceTarget(editor.state.doc, editor.state.selection.$from.index(0)) : null,
    undo: editor.can().undo(), redo: editor.can().redo(),
  }) })
  const [focus, setFocus] = useState(false)
  const [about, setAbout] = useState(false)
  const [outlineOpen, setOutlineOpen] = useState(() => draft.tabs.length > 1 && !isNarrow())
  const [panelOpen, setPanelOpen] = useState(false)
  const [view, setView] = useState<PanelView>('elements')
  const tabList = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Scrolls only the tab strip, so opening a panel never moves the script.
    const list = tabList.current
    const selected = list?.querySelector<HTMLElement>('.selected')
    if (!list || !selected) return
    const { left, right } = selected.getBoundingClientRect()
    const bounds = list.getBoundingClientRect()
    // Rounded outwards, since scrolling moves by whole pixels.
    if (left < bounds.left) list.scrollLeft -= Math.ceil(bounds.left - left)
    else if (right > bounds.right) list.scrollLeft += Math.ceil(right - bounds.right)
  }, [view, panelOpen])
  const drawer = panelOpen ? 'tools' : outlineOpen ? 'outline' : undefined
  const appearance = useAppearance()
  const [printing, setPrinting] = useState<'tab' | 'all'>()
  /** The revision set whose pages alone are being printed. */
  const [printRevised, setPrintRevised] = useState<string>()
  const [pdfError, setPdfError] = useState('')
  // Zero means fit the page to the window, up to full size.
  const [zoom, setZoom] = useState(0)
  const [writerNotice, setWriterNotice] = useState('')
  const [pendingExport, setPendingExport] = useState<{ format: string; losses: ExportLoss[]; story: ExportLoss[]; run: () => void }>()
  const [detailsDialog, setDetailsDialog] = useState<{ index: number; heading: string; synopsis: string; status: SceneStatus | null }>()
  const [sceneDialog, setSceneDialog] = useState<{ index: number; heading: string; label: string; fixed: boolean; others: string[] }>()
  const [variablesOpen, setVariablesOpen] = useState(false)
  const [npcsOpen, setNpcsOpen] = useState(false)
  const [linkDialog, setLinkDialog] = useState<{ index: number; choice: string; scenes: SceneOption[]; current: number | null; linked: boolean }>()
  const [searchMode, setSearchMode] = useState<'find' | 'replace'>()
  const [renaming, setRenaming] = useState<{ docs: PMNode[]; initial?: string }>()
  const searchField = useRef<HTMLInputElement>(null)
  // The open tab may have a format of its own.
  const template = tabTemplate(draft, tab)
  const { kinds, format } = template
  /** Scripts with character names and dialogue can put two speeches side by side. */
  const speaks = kinds.includes('character') && kinds.includes('dialogue')
  /** Scripts with choices can be played. */
  const plays = kinds.includes('choice')
  /** Scripts with character or speaker cues can rename who speaks. */
  const hasCues = kinds.some(item => cueKinds.includes(item))
  const comments = tab.comments ?? []
  const dictionary = useRef(draft.dictionary ?? [])
  dictionary.current = draft.dictionary ?? []
  // "Add to dictionary" in the desktop app's right-click menu adds the word to this script's list.
  useEffect(() => window.sceneMarginDesktop?.onAddWord(word => {
    const clean = cleanWord(word)
    if (clean && !dictionary.current.some(item => item.toLowerCase() === clean.toLowerCase()) && dictionary.current.length < dictionaryLimit) {
      onProject({ dictionary: [...dictionary.current, clean].sort((a, b) => a.localeCompare(b)) })
    }
  }), [onProject])
  const imageSize = draft.tabs.reduce((total, item) => total + item.blocks.reduce((size, block) => size + (block.image?.src.length ?? 0), 0), 0)
  const kind = editorState?.kind ?? kinds[0]
  const projectBlocks = useMemo(() => draft.tabs.flatMap(item => item.blocks), [draft.tabs])
  const wordCount = tab.blocks.reduce((sum, block) => sum + (plainText(block).match(/\S+/gu)?.length ?? 0), 0)
  const isMac = /Mac/.test(navigator.platform)
  const modifier = isMac ? '⌘' : 'Ctrl'

  const narrow = useNarrow()
  // Paper and margins belong to the project, so every tab shares them.
  const page = useMemo(() => draft.page ?? formatPage(draft.template.format), [draft.page, draft.template.format])
  const sceneNumbers = !!draft.sceneNumbers
  const revisionKey = draft.revisions?.sets.map(set => set.id).join() ?? ''
  const revisionOrder = useMemo(() => revisionKey ? revisionKey.split(',') : undefined, [revisionKey])
  const layoutOptions = useMemo(() => ({ page, format, sceneNumbers, revisionOrder }), [page, format, sceneNumbers, revisionOrder])
  const marking = markingSet(draft.revisions)
  const locks = tab.locked
  const paged = (appearance.view ?? (narrow ? 'continuous' : 'pages')) === 'pages'
  const stacked = useNarrow(880)
  const tools = usePlugins({ draft, tab, editor, page, plugins, host, visible: panelOpen && view === 'plugins', onTabs, onComments, onProject })
  const words = useMemo(() => {
    const lists: ExtraWords = {}
    for (const plugin of plugins) for (const list of plugin.enabled ? plugin.suggestions : []) (lists[list.for] ??= []).push(...list.words)
    return lists
  }, [plugins])
  const pageCount = pageStarts.length + 1
  const currentPage = 1 + pageStarts.filter(start => start <= (editorState?.position ?? 0)).length
  const pageLabels = reports[active]?.pages.labels ?? []

  useEffect(() => {
    // Covers the browser's own print command as well as the menu.
    const before = () => flushSync(() => setPrinting(current => current ?? 'tab'))
    const after = () => setPrinting(undefined)
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => {
      window.removeEventListener('beforeprint', before)
      window.removeEventListener('afterprint', after)
    }
  }, [])

  function openSearch(mode: 'find' | 'replace') {
    setSearchMode(mode)
    searchField.current?.focus()
    searchField.current?.select()
  }

  function closeSearch() {
    setSearchMode(undefined)
    editor?.commands.focus(undefined, { scrollIntoView: false })
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || document.querySelector('dialog[open]')) return
      if (event.key === 'Escape') {
        if (searchMode) closeSearch()
        else if (drawer && isNarrow()) closeDrawers()
        else if (focus) setFocus(false)
        return
      }
      const control = isMac ? event.metaKey : event.ctrlKey
      if (!control || event.shiftKey) return
      const key = event.key.toLowerCase()
      if (key === 'f' && !event.altKey) {
        event.preventDefault()
        openSearch('find')
      } else if (isMac ? event.altKey && event.code === 'KeyF' : key === 'h' && !event.altKey) {
        event.preventDefault()
        openSearch('replace')
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [drawer, focus, searchMode, editor, isMac])

  useEffect(() => {
    if (!drawer) return
    const sidebar = document.querySelector<HTMLElement>(drawer === 'outline' ? '.outline-panel' : '.tools-panel')
    const closeButton = sidebar?.querySelector<HTMLButtonElement>('.drawer-close')
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
    const media = window.matchMedia('(max-width: 880px)')
    if (media.matches) closeButton?.focus()
    const resize = () => { if (media.matches) closeButton?.focus() }
    function keepFocus(event: KeyboardEvent) {
      if (event.key !== 'Tab' || !media.matches || !sidebar || document.querySelector('dialog[open]')) return
      const items = Array.from(sidebar.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), a[href]')).filter(item => item.getClientRects().length)
      if (!items.length) return
      const position = items.indexOf(document.activeElement as HTMLElement)
      if (position < 0 || (event.shiftKey ? position === 0 : position === items.length - 1)) {
        event.preventDefault()
        items[event.shiftKey ? items.length - 1 : 0].focus()
      }
    }
    media.addEventListener('change', resize)
    window.addEventListener('keydown', keepFocus)
    return () => {
      media.removeEventListener('change', resize)
      window.removeEventListener('keydown', keepFocus)
      if (!document.querySelector('dialog[open]') && (sidebar?.contains(document.activeElement) || document.activeElement === document.body)) opener?.focus()
    }
  }, [drawer])

  function closeDrawers() { setOutlineOpen(false); setPanelOpen(false) }
  function closeOnPhone() { if (isNarrow()) closeDrawers() }
  function toggleOutline() {
    if (isNarrow()) setPanelOpen(false)
    setOutlineOpen(!outlineOpen)
  }
  function togglePanel(next?: PanelView) {
    if (isNarrow()) setOutlineOpen(false)
    setPanelOpen(!panelOpen || (!!next && next !== view))
    if (next) setView(next)
  }
  function openPanel(next: PanelView) {
    if (isNarrow()) setOutlineOpen(false)
    setView(next)
    setPanelOpen(true)
  }
  function show(action: () => void) { closeOnPhone(); action() }
  function selectTab(id: string, next?: SplitView) {
    closeOnPhone()
    if (id === tab.id) return
    setSearchMode(undefined)
    // A tab that is already open on the other side is gone to rather than opened twice.
    onSelectTab(id, next ?? (id === other?.id ? { active: active ? 0 : 1, other: tab.id } : undefined))
  }
  function goToTab(id: string) {
    const target = id === other?.id ? reports[active ? 0 : 1]?.editor : undefined
    selectTab(id)
    target?.commands.focus(undefined, { scrollIntoView: false })
  }
  function openRename() {
    if (!editor) return
    const { parent } = editor.state.selection.$from
    const initial = cueKinds.includes(parent.attrs.kind) ? cueName(parent.textContent).name.toUpperCase() : undefined
    setRenaming({ initial, docs: orderedTabs(draft.tabs).map(({ tab: item }) => openEditors[item.id]?.state.doc ?? tabDoc(editor.schema, item.blocks)) })
  }
  function renameCharacter(from: string, to: string, mentions: boolean) {
    if (!editor) return
    const done = editTabs(editor.schema, draft.tabs, openEditors, doc => renameEdits(doc, from, to, mentions))
    if (Object.keys(done.contents).length) onTabContents(done.contents)
    // A profile follows its character's new name.
    const profiles = draft.npcs ?? []
    const npcs = renameNpc(profiles, from, to)
    if (npcs !== profiles) onProject({ npcs })
    setRenaming(undefined)
    editor.commands.focus(undefined, { scrollIntoView: false })
  }
  /** Goes to a tab that holds search matches, keeping Find open. */
  function searchTab(id: string) {
    if (id === tab.id) return
    onSelectTab(id, id === other?.id ? { active: active ? 0 : 1, other: tab.id } : undefined)
  }
  function openBeside(id: string) { selectTab(id, { active: active ? 0 : 1, other: tab.id }) }
  function closePane(slot: 0 | 1) {
    if (!other) return
    const remaining = reports[slot ? 0 : 1]?.editor
    if (slot === active) selectTab(other.id, { active: active ? 0 : 1 })
    else onSelectTab(tab.id, { active })
    remaining?.commands.focus(undefined, { scrollIntoView: false })
  }
  function toggleSplit() {
    if (other) { closePane(active ? 0 : 1); return }
    setGraphOpen(false)
    const order = orderedTabs(draft.tabs).map(item => item.tab)
    let next = order[(order.findIndex(item => item.id === tab.id) + 1) % order.length]
    if (next.id === tab.id) {
      next = createTab(draft.tabs, draft.template, null)
      onTabs([...draft.tabs, next])
    }
    openBeside(next.id)
  }
  function toggleGraph() {
    // The graph takes the second pane, so a tab open beside this one closes.
    if (!graphShown && split?.other) onSelectTab(tab.id, { active })
    setGraphOpen(!graphShown)
  }
  function addTab() {
    const next = createTab(draft.tabs, draft.template, null)
    onTabs([...draft.tabs, next])
    selectTab(next.id)
    if (!isNarrow()) setOutlineOpen(true)
  }
  /**
   * Exports straight away when nothing is lost and no path in a game script is broken; otherwise says what will be
   * lost and which paths don't work, and waits.
   */
  function checked(format: string, losses: ExportLoss[], run: () => void, tabs: DocumentTab[] = [tab]) {
    const story = storyProblems(tabs, draft.tabs.flatMap(item => item.blocks), draft.variables)
    if (losses.length || story.length) setPendingExport({ format, losses, story, run })
    else run()
  }
  /** Files with no links name the scene each choice leads to after its text. */
  const linkText = (tabs: DocumentTab[]) => tabs.map(item => ({ ...item, blocks: writeLinks(item.blocks) }))
  /** A single tab exports in its own format. */
  const exported = (all: boolean): Draft => all ? draft : { ...draft, template }
  function exportText(all = false) {
    checked('Plain text', checkPlainText(draft, all ? tabsInOrder(draft) : [tab]), () => writeText(all), all ? tabsInOrder(draft) : [tab])
  }
  function writeText(all: boolean) {
    const text = (blocks: Block[]) => writeLinks(blocks).map(plainText).join('\n\n')
    const sections = all ? orderedTabs(draft.tabs).map(({ tab }) => `${tab.name}\n\n${text(tab.blocks)}`) : [text(tab.blocks)]
    download(`${fileName(draft)}.txt`, `${draft.name}\n\n${sections.join('\n\n\n')}\n`, 'text/plain;charset=utf-8')
  }
  function exportScript(all = false) {
    const tabs = all ? tabsInOrder(draft) : [tab]
    checked('Final Draft', checkFinalDraft(exported(all), tabs), () => download(`${fileName(draft)}.fdx`, exportFinalDraft(exported(all), linkText(tabs)), 'application/xml;charset=utf-8'), tabs)
  }
  function exportDocx(all = false) {
    const tabs = all ? tabsInOrder(draft) : [tab]
    checked('Word', checkWord(exported(all), tabs), () => downloadBytes(`${fileName(draft)}.docx`, exportWord(exported(all), linkText(tabs)), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'), tabs)
  }
  function printDocument(all = false, revised?: string) {
    flushSync(() => { setPrinting(all ? 'all' : 'tab'); setPrintRevised(revised) })
    try { window.print() } finally { setPrinting(undefined); setPrintRevised(undefined) }
  }
  function setRevisions(next: Revisions) { onProject({ revisions: next }) }
  /** Starts the next revision in the color order and marks changes with it. */
  function newRevision() {
    const sets = draft.revisions?.sets ?? []
    const next = nextRevision(sets)
    setRevisions({ sets: [...sets, next], current: next.id, marking: true })
  }
  function toggleMarking() {
    if (!draft.revisions?.current) newRevision()
    else setRevisions({ ...draft.revisions, marking: !draft.revisions.marking })
  }
  function setLocks(changes: TabLocks) {
    const next = { ...tab.locked, ...changes }
    const locked = { ...(next.scenes ? { scenes: true } : {}), ...(next.pages?.length ? { pages: next.pages } : {}) }
    onTabs(draft.tabs.map(item => item.id === tab.id ? { ...item, locked: Object.keys(locked).length ? locked : undefined } : item))
  }
  function lockScenes(locked: boolean) {
    if (!editor) return
    // Every scene keeps the number it has now, both ways. Unlocking leaves lettered scenes lettered until a renumber.
    setSceneNumbers(editor, sceneLabels(editorBlocks(editor), !!locks?.scenes))
    if (locked && !sceneNumbers) onProject({ sceneNumbers: true })
    setLocks({ scenes: locked })
  }
  function lockAllPages(locked: boolean) {
    if (!editor) return
    if (!locked) { unlockPages(editor); setLocks({ pages: undefined }); return }
    const layout = layoutDocument(editor.state.doc, tabLayout(draft, tab, layoutOptions))
    lockPages(editor, layout.breaks.map((item, order) => ({ index: item.index, offset: item.offset, label: layout.labels[order + 1] })))
    setLocks({ pages: layout.labels })
  }
  /** Removes the scene the cursor is in. With scenes locked, its heading stays behind as OMITTED. */
  function omitScene() {
    if (!editor || editorState?.kind !== 'scene') return
    const blocks = editorBlocks(editor)
    const index = editor.state.selection.$from.index(0)
    const end = sectionEnd(blocks, index)
    let from = 0
    for (let i = 0; i < index; i++) from += editor.state.doc.child(i).nodeSize
    let to = from
    for (let i = index; i < end; i++) to += editor.state.doc.child(i).nodeSize
    editor.chain().focus().command(({ tr }) => { tr.delete(from, to); return true }).run()
  }
  function clearMarks() {
    if (!editor) return
    const contents: Record<string, Block[]> = {}
    for (const item of draft.tabs) {
      const open = openEditors[item.id]
      if (open) clearRevisionMarks(open)
      else if (hasRevisionMarks([item])) contents[item.id] = withoutRevisions(item.blocks)
    }
    if (Object.keys(contents).length) onTabContents(contents)
  }
  /** The desktop app saves a PDF of the printed pages straight to a file, without the print dialog. */
  async function savePdf(all = false) {
    const desktop = window.sceneMarginDesktop
    if (!desktop) return
    flushSync(() => setPrinting(all ? 'all' : 'tab'))
    try { await desktop.savePdf(fileName(draft)) } catch (error) {
      setPdfError(error instanceof Error ? error.message : 'The PDF could not be saved.')
    } finally { setPrinting(undefined) }
  }
  const desktopPdf = !!window.sceneMarginDesktop
  function openDetails(index: number) {
    if (!editor) return
    const block = editorBlocks(editor)[index]
    if (!block || !outlineKinds.includes(block.kind) || !block.text.trim()) return
    setDetailsDialog({ index, heading: block.text, synopsis: block.synopsis ?? '', status: block.status ?? null })
  }
  function openSceneNumber() {
    if (!editor) return
    const index = editor.state.selection.$from.index(0)
    const blocks = editorBlocks(editor)
    const labels = sceneLabels(blocks)
    const label = labels.get(index)
    if (label === undefined) return
    labels.delete(index)
    setSceneDialog({ index, heading: blocks[index].text, label, fixed: !!blocks[index].sceneNumber, others: [...labels.values()] })
  }
  function openChoiceLink() {
    if (!editor || editor.state.selection.$from.depth !== 1) return
    const index = editor.state.selection.$from.index(0)
    const blocks = editorBlocks(editor)
    if (blocks[index]?.kind !== 'choice') return
    const scenes = blocks.flatMap((block, at) => block.kind === 'scene' ? [{ index: at, title: sceneTitle(block.text), id: block.sceneId ?? null }] : [])
    setLinkDialog({ index, choice: blocks[index].text, scenes, current: choiceTarget(editor.state.doc, index), linked: !!blocks[index].target })
  }
  function keepSceneNumbers() {
    if (editor) setSceneNumbers(editor, sceneLabels(editorBlocks(editor)))
  }
  function toggleFocus() { setFocus(!focus); closeDrawers(); editor?.commands.focus() }
  function jump(block: number) {
    closeOnPhone()
    if (editor && block < editor.state.doc.childCount) jumpTo(editor, block)
  }
  const shortcuts = shortcutOwners(tools.enabled)
  const commandItems = (menu: CommandMenu): MenuAction[] => tools.enabled.flatMap(plugin => plugin.commands.filter(command => command.menu === menu).map(command => ({
    label: command.label, icon: <CommandIcon size={16} />, disabled: tools.busy || !suits(command, format), run: () => tools.run(plugin, command),
    shortcut: command.shortcut && shortcuts.get(command.shortcut)?.command === command ? showShortcut(command.shortcut, isMac) : undefined,
  })))
  /** Sets plugin items apart from the app's own. */
  const apart = (items: MenuAction[]) => items.map((item, index) => index ? item : { ...item, separated: true })
  const pluginCommands = commandItems('plugins')
  const undo = () => editor?.chain().focus().undo().run()
  const redo = () => editor?.chain().focus().redo().run()
  return <div className={`app-shell ${focus ? 'focus-mode' : ''}`}>
    <header className="topbar">
      <button className="app-mark" title="Document library" aria-label="Document library" onClick={() => show(nav.onProjects)}><FilePenLine size={20} strokeWidth={1.7} /></button>
      <div className="document-controls">
        <DocumentTitle name={draft.name} onRename={onRename} />
        {!focus && <nav className="document-menu" aria-label="Document menus">
          <EditorMenu label="File" items={[
            { label: 'New script', icon: <Plus size={16} />, run: () => show(nav.onNew) },
            { label: 'Open projects', icon: <FolderOpen size={16} />, run: () => show(nav.onProjects) },
            { label: 'Add document tab', icon: <Plus size={16} />, disabled: draft.tabs.length >= tabLimit, run: addTab },
            { label: 'Page setup…', icon: <Ruler size={16} />, separated: true, run: () => openPanel('page') },
            { label: 'Version history', icon: <History size={16} />, run: () => openPanel('history') },
            { label: 'Print or save as PDF', icon: <Printer size={16} />, run: () => printDocument() },
            { label: 'About Scene Margin', icon: <Info size={16} />, separated: true, run: () => setAbout(true) },
          ]} />
          <EditorMenu label="Edit" items={[
            { label: 'Undo', icon: <Undo2 size={16} />, shortcut: isMac ? '⌘ Z' : 'Ctrl Z', disabled: !editorState?.undo, run: undo },
            { label: 'Redo', icon: <Redo2 size={16} />, shortcut: isMac ? '⇧ ⌘ Z' : 'Ctrl Y', disabled: !editorState?.redo, run: redo },
            { label: 'Select all', shortcut: isMac ? '⌘ A' : 'Ctrl A', run: () => { editor?.chain().focus().selectAll().run() } },
            { label: 'Find…', icon: <Search size={16} />, shortcut: `${modifier} F`, run: () => openSearch('find') },
            { label: 'Find and replace…', shortcut: isMac ? '⌥ ⌘ F' : 'Ctrl H', run: () => openSearch('replace') },
            ...(hasCues ? [{ label: 'Rename character…', icon: <UserRound size={16} />, run: openRename }] : []),
            ...apart(commandItems('edit')),
          ]} />
          <EditorMenu label="Insert" items={[...kinds.map(item => {
            const Icon = elementIcons[item]
            return { label: blockNames[item], icon: <Icon size={16} />, run: () => { if (editor) insertBlocks(editor, [{ kind: item, text: '' }]) } }
          }), { label: 'Table', icon: <Table size={16} />, separated: true, run: () => { if (editor) insertTable(editor, 3, 3) } },
            ...(speaks ? [{ label: 'Dual dialogue', icon: <Columns2 size={16} />, run: () => { if (editor) insertDual(editor) } }] : []),
            ...apart([...tools.enabled.filter(plugin => plugin.schemaVersion === 2).flatMap(plugin => snippetsFor(plugin, kinds).map(snippet => ({ label: snippet.label, icon: <Plus size={16} />, run: () => { if (editor) insertBlocks(editor, snippet.blocks) } }))),
              ...commandItems('insert')])]} />
          <EditorMenu label="Format" items={[
            ...textFormats.map(format => {
              const { label, key, icon: Icon } = formatControls[format]
              return { label, shortcut: key ? `${modifier} ${key}` : undefined, icon: <Icon size={16} />, run: () => { editor?.chain().focus().toggleMark(format).run() } }
            }),
            ...alignments.map(alignment => {
              const { label, icon: Icon } = alignmentControls[alignment]
              return { label, icon: <Icon size={16} />, run: () => { if (editor) setAlignment(editor, alignment) } }
            }),
            { label: 'Restore script alignment', run: () => { if (editor) setAlignment(editor, null) } },
            { label: 'Clear formatting', run: () => { if (editor) clearFormatting(editor) } },
            ...(speaks ? [{ label: editorState?.dual === 'split' ? 'Undo dual dialogue' : 'Dual dialogue', icon: <Columns2 size={16} />, separated: true,
              disabled: !editorState?.dual, run: () => { if (editor) toggleDual(editor) } }] : []),
            ...(kinds.includes('choice') ? [
              { label: 'Choice leads to…', icon: <Waypoints size={16} />, separated: true, disabled: !editorState?.choice, run: openChoiceLink },
              { label: 'Go to linked scene', disabled: editorState?.target == null, run: () => { if (editor && editorState) goToTarget(editor, editorState.index) } },
              { label: 'Variables…', icon: <Variable size={16} />, run: () => setVariablesOpen(true) },
              { label: 'NPCs…', icon: <UserRound size={16} />, run: () => setNpcsOpen(true) },
            ] : []),
            { label: 'Synopsis and status…', icon: <NotebookPen size={16} />, separated: true,
              disabled: !editorState?.heading || !outlineKinds.includes(editorState.kind), run: () => { if (editorState) openDetails(editorState.index) } },
            ...(isScreenplay(format) ? [
              { label: 'Scene number…', icon: <Hash size={16} />, separated: true, disabled: !sceneNumbers || editorState?.kind !== 'scene' || !editorState.heading, run: openSceneNumber },
              { label: 'Keep current scene numbers', disabled: !sceneNumbers, run: keepSceneNumbers },
              { label: 'Renumber scenes', disabled: !sceneNumbers || !editorState?.fixedScenes || !!locks?.scenes, run: () => { if (editor) setSceneNumbers(editor, null) } },
            ] : []),
            ...apart(commandItems('format')),
          ]} />
          <EditorMenu label="View" items={[
            { label: outlineOpen ? 'Hide tabs and outline' : 'Show tabs and outline', icon: <PanelLeft size={16} />, run: toggleOutline },
            { label: panelOpen ? 'Hide writing tools' : 'Show writing tools', icon: <PanelRight size={16} />, run: () => togglePanel() },
            { label: 'Comments', icon: <MessageSquare size={16} />, run: () => togglePanel('comments') },
            ...(plays ? [{ label: 'Playtest', icon: <Play size={16} />, run: () => openPanel('playtest') },
              { label: 'Dialog graph', icon: <Waypoints size={16} />, checked: graphShown, run: toggleGraph }] : []),
            { label: 'Two tabs side by side', icon: <Columns2 size={16} />, checked: !!other, run: toggleSplit },
            { label: 'Focus mode', icon: <Maximize size={16} />, run: toggleFocus },
            { label: 'Pages', checked: paged, separated: true, run: () => setAppearance({ view: 'pages' }) },
            { label: 'Continuous', checked: !paged, run: () => setAppearance({ view: 'continuous' }) },
            { label: 'Rulers', checked: appearance.rulers, disabled: !paged || narrow, run: () => setAppearance({ rulers: !appearance.rulers }) },
            { label: 'Typewriter scrolling', checked: !!appearance.typewriter, run: () => setAppearance({ typewriter: !appearance.typewriter }) },
            ...themes.map((theme, index) => ({ label: themeLabels[theme], checked: appearance.theme === theme, separated: !index, run: () => setAppearance({ theme }) })),
            { label: 'Keep page white', checked: appearance.whitePage, separated: true, run: () => setAppearance({ whitePage: !appearance.whitePage }) },
          ]} />
          <EditorMenu label="Revisions" items={[
            { label: 'Revision mode', icon: <PenLine size={16} />, checked: !!marking, run: toggleMarking },
            { label: 'New revision', icon: <Plus size={16} />, run: () => { newRevision(); openPanel('revisions') } },
            { label: 'Revisions and locking…', run: () => openPanel('revisions') },
            ...(kinds.includes('scene') ? [{ label: locks?.scenes ? 'Unlock scene numbers' : 'Lock scene numbers', icon: <Lock size={16} />, separated: true, run: () => lockScenes(!locks?.scenes) }] : []),
            { label: locks?.pages ? 'Unlock pages' : 'Lock pages', icon: <Lock size={16} />, separated: !kinds.includes('scene'), run: () => lockAllPages(!locks?.pages) },
            ...(kinds.includes('scene') ? [{ label: 'Omit scene', disabled: !locks?.scenes || editorState?.kind !== 'scene', run: omitScene }] : []),
            { label: 'Clear revision marks', separated: true, disabled: !hasRevisionMarks(draft.tabs), run: clearMarks },
            { label: `Print ${draft.revisions?.sets.find(set => set.id === draft.revisions?.current)?.name ?? 'revised'} pages`, icon: <Printer size={16} />,
              disabled: !draft.revisions?.current, run: () => printDocument(false, draft.revisions?.current) },
          ]} />
          {pluginCommands.length ? <EditorMenu label="Plugins" items={[...pluginCommands, { label: 'Manage plugins…', icon: <Puzzle size={16} />, separated: true, run: () => show(nav.onPlugins) }]} />
            : <button className="menu-trigger" onClick={() => show(nav.onPlugins)}>Plugins</button>}
        </nav>}
      </div>
      <div className="top-actions">
        <span className={`save-indicator ${status.type}`} aria-live="polite" title={status.message}>{status.type === 'saved' ? <Check size={14} /> : status.type === 'error' || status.type === 'warning' ? <CircleAlert size={14} /> : <span className="saving-dot" />}<span>{status.type === 'error' ? 'Save failed' : status.message}</span></span>
        {(server.mode === 'setup' || server.mode === 'signed-out') && <button className="button quiet compact sign-in-button" onClick={() => show(nav.onSignIn)}>{server.mode === 'setup' ? 'Set up sync' : 'Sign in'}</button>}
        {focus && <button className="button quiet" onClick={toggleFocus}><Minimize size={16} /> Exit focus</button>}
        <EditorMenu label="Export" icon={<ArrowDownToLine size={16} />} extraClass="export-control" items={[
          { label: draft.tabs.length > 1 ? 'Plain text (current tab)' : 'Plain text', icon: <FileText size={16} />, run: () => exportText() },
          { label: draft.tabs.length > 1 ? 'Final Draft (current tab)' : 'Final Draft (.fdx)', icon: <Clapperboard size={16} />, run: () => exportScript() },
          { label: draft.tabs.length > 1 ? 'Word (current tab)' : 'Word (.docx)', icon: <FileType size={16} />, run: () => exportDocx() },
          ...(desktopPdf ? [{ label: draft.tabs.length > 1 ? 'PDF (current tab)' : 'PDF', icon: <FileDown size={16} />, run: () => void savePdf() }] : []),
          { label: draft.tabs.length > 1 ? 'Print current tab' : desktopPdf ? 'Print' : 'Print or save as PDF', icon: <Printer size={16} />, run: () => printDocument() },
          ...(draft.tabs.length > 1 ? [
            ...(desktopPdf ? [{ label: 'PDF (all tabs)', icon: <FileDown size={16} />, run: () => void savePdf(true) }] : []),
            { label: 'Plain text (all tabs)', icon: <FileText size={16} />, run: () => exportText(true) },
            { label: 'Final Draft (all tabs)', icon: <Clapperboard size={16} />, run: () => exportScript(true) },
            { label: 'Word (all tabs)', icon: <FileType size={16} />, run: () => exportDocx(true) },
            { label: 'Print all tabs', icon: <Printer size={16} />, run: () => printDocument(true) },
          ] : []),
          ...tools.enabled.flatMap(plugin => plugin.exporters.map(exporter => ({ label: `${exporter.label} (.${exporter.extension})`, icon: <Puzzle size={16} />, disabled: tools.busy, run: () => tools.exportWith(plugin, exporter) }))),
          { label: 'Download backup', icon: <ArrowDownToLine size={16} />, run: () => backup(draft) },
        ]} />
      </div>
    </header>
    {editor && <EditorToolbar key={`${active}:${tab.id}`} split={!!other} onSplit={toggleSplit} editor={editor} kinds={kinds} hidden={focus} onZoom={setZoom}
      outline={outlineOpen} tools={panelOpen} search={!!searchMode} onOutline={toggleOutline}
      onTools={() => togglePanel()} onSearch={() => searchMode ? closeSearch() : openSearch('find')}
      extraCommands={[...(hasCues ? [{ name: 'Rename character', keywords: 'replace name everywhere', run: openRename }] : []), ...tools.enabled.flatMap(plugin => plugin.commands.filter(command => command.menu && suits(command, format)).map(command => ({ name: command.label, keywords: plugin.name, run: () => tools.run(plugin, command) })))]}
      onPrint={() => printDocument()} onComments={() => openPanel('comments')} dictionary={draft.dictionary ?? []} onDictionary={words => onProject({ dictionary: words })} imageSize={imageSize} commentCount={comments.length}
      onAddComment={(comment, blocks) => { onComments(tab.id, [...comments, comment], blocks); openPanel('comments') }} />}
    {searchMode && editor && <FindBar editor={editor} mode={searchMode} field={searchField} onMode={setSearchMode} onClose={closeSearch}
      draft={draft} tabId={tab.id} open={openEditors}
      onGoToTab={searchTab} onTabContents={onTabContents} />}
    {drawer && <button className="drawer-backdrop" aria-label="Close sidebar" onClick={closeDrawers} />}
    {outlineOpen && <DocumentSidebar draft={draft} tab={tab} beside={other} onOpenBeside={openBeside} index={editorState?.index} onChange={onTabs} onSelect={goToTab} onClose={() => setOutlineOpen(false)} onJump={index => {
      closeOnPhone()
      if (editor) jumpTo(editor, index)
    }} onDetails={openDetails} onMove={(heading, target, keyboard) => {
      if (!editor) return
      const blocks = editorBlocks(editor)
      if (!blocks[heading]) return
      return moveBlocks(editor, heading, sectionEnd(blocks, heading), target, !keyboard)
    }} />}
    <main className={`workspace ${other || graphShown ? 'split' : ''}`} aria-label="Writing workspace" style={{ '--first': `${share}fr`, '--second': `${1 - share}fr` } as CSSProperties}>
      {panes.map(({ slot, tab: shown }, order) => <Fragment key={slot}>
        {!!order && <PaneDivider share={share} stacked={stacked} onChange={setShare} />}
        <ScriptPane key={tabTemplate(draft, shown).format} draft={draft} tab={shown} slot={slot} active={slot === active} beside={other && (shown === tab ? other : tab)} options={layoutOptions} paged={paged}
          rulers={paged && appearance.rulers && !narrow && !focus} narrow={narrow} zoom={zoom} words={words} typewriter={!!appearance.typewriter} onEdit={onEdit} onPage={next => onProject({ page: next })} onTitle={() => openPanel('page')}
          onReport={report} onActivate={() => { if (other) selectTab(other.id) }} onChoose={goToTab} onClose={() => closePane(slot)}
          notice={slot === active && <>
            {status.type === 'error' && <p className="save-error" role="alert"><CircleAlert size={17} /> {status.message}</p>}
            {writerNotice && <p className="save-error" role="status">{writerNotice}</p>}
          </>} />
      </Fragment>)}
      {graphShown && <>
        <PaneDivider share={share} stacked={stacked} onChange={setShare} />
        <DialogGraphPane editor={editor} blocks={tab.blocks} projectBlocks={projectBlocks} variables={draft.variables} npcs={draft.npcs} cursor={editorState?.index ?? 0}
          layout={tab.graphLayout} onLayout={layout => onTabs(draft.tabs.map(item => item.id === tab.id ? { ...item, graphLayout: Object.keys(layout).length ? layout : undefined } : item))}
          onJump={jump} onClose={() => { setGraphOpen(false); editor?.commands.focus(undefined, { scrollIntoView: false }) }} />
      </>}
    </main>
    {panelOpen && <aside className="tools-panel" aria-label={view === 'comments' ? 'Comments' : 'Writing tools'}>
      <div className="panel-tabs"><div className="panel-tab-list" ref={tabList}>{(Object.keys(panelViews) as PanelView[]).filter(item => item !== 'playtest' || plays).map(item => <button key={item} className={view === item ? 'selected' : ''} aria-pressed={view === item} onClick={() => setView(item)}>{panelViews[item]}</button>)}</div>
        <button className="icon-button drawer-close" aria-label="Close writing tools" onClick={() => setPanelOpen(false)}><X size={17} /></button></div>
      {view === 'elements' ? <div className="tools-body">
        <div className="element-list">{kinds.map((item, index) => {
          const Icon = elementIcons[item]
          return <button key={item} className={item === kind ? 'selected' : ''} aria-pressed={item === kind} onClick={() => {
            closeOnPhone()
            if (editor) setKind(editor, item)
          }}><Icon size={17} /><span>{blockNames[item]}</span><kbd>Alt {index + 1}</kbd></button>
        })}</div>
        <div className="shortcut-card"><h3><Keyboard size={16} /> Keyboard shortcuts</h3><dl><div><dt>Next element</dt><dd><kbd>Enter</kbd></dd></div><div><dt>Change element</dt><dd><kbd>Tab</kbd></dd></div><div><dt>Line break</dt><dd><kbd>Shift</kbd> <kbd>Enter</kbd></dd></div><div><dt>Undo</dt><dd><kbd>{/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} Z</kbd></dd></div></dl></div>
      </div> : view === 'page' ? <PagePanel draft={draft} page={page} onChange={onProject} /> : view === 'revisions' ? <RevisionsPanel revisions={draft.revisions} locks={locks}
        tabName={draft.tabs.length > 1 ? tab.name : undefined} scenes={kinds.includes('scene')} onRevisions={setRevisions} onNew={newRevision}
        onLockScenes={lockScenes} onLockPages={lockAllPages} onClear={clearMarks} onPrint={() => printDocument(false, draft.revisions?.current)} /> : view === 'history' ? <HistoryPanel draft={draft} /> : view === 'comments' ? <CommentsPanel comments={comments}
        onJump={id => {
          closeOnPhone()
          if (!editor || !revealComment(editor, id)) setWriterNotice('The quoted text is no longer in this tab.')
          else setWriterNotice('')
        }}
        onResolve={id => onComments(tab.id, comments.map(comment => comment.id === id ? { ...comment, resolved: !comment.resolved } : comment))}
        onRemove={id => { if (editor) onComments(tab.id, comments.filter(comment => comment.id !== id), removeCommentAnchor(editor, id)) }} />
      : view === 'playtest' && plays ? <PlaytestPanel blocks={tab.blocks} variables={draft.variables} npcs={draft.npcs} cursor={editorState?.index ?? 0} onJump={jump} />
      : view === 'playtest' ? <p className="panel-note tools-body">Playtest works in game narrative tabs.</p>
      : <PluginToolsPanel tools={tools} kinds={kinds} onManage={() => show(nav.onPlugins)} onJump={jump} onSnippet={snippet => { if (editor) { insertBlocks(editor, snippet.blocks); closeOnPhone() } }} />}
    </aside>}
    {about && <AboutDialog onClose={() => setAbout(false)} />}
    {pdfError && <Dialog title="Couldn’t save the PDF" onClose={() => setPdfError('')}>
      <p className="inline-error" role="alert">{pdfError}</p>
      <div className="dialog-actions"><button className="button primary" onClick={() => setPdfError('')}>OK</button></div>
    </Dialog>}
    {printing && editor && <PrintPages key={`${printing}:${printRevised}`} editor={editor} draft={draft} tabId={tab.id} all={printing === 'all'} options={layoutOptions} revised={printRevised} />}
    <footer className="statusbar">
      <div className="document-status">{draft.tabs.length > 1 && !focus && <button className="status-tab" title={tab.name} onClick={toggleOutline}>{tab.name}</button>}<span>Page {pageLabels[Math.min(currentPage, pageCount) - 1] ?? Math.min(currentPage, pageCount)} of {pageCount}</span>
        {marking && !focus && <button className="status-revision" title="Revision mode is on" onClick={() => openPanel('revisions')}>
          <span className="revision-swatch" style={{ background: marking.color }} aria-hidden="true" />{marking.name}</button>}<span>{wordCount.toLocaleString()} {wordCount === 1 ? 'word' : 'words'}</span>
        {!focus && tools.enabled.flatMap(plugin => plugin.status.map(item => ({ plugin, item, text: tools.live[plugin.id]?.status[item.id] }))).filter(({ text }) => text).map(({ plugin, item, text }) =>
          <span key={`${plugin.id}/${item.id}`} className="plugin-status" title={`${item.label} (${plugin.name})`}>{text}</span>)}</div>
      <div className="document-status"><span className="status-format"><FormatIcon format={format} size={13} />{template.name}</span>
        <label className="tool-select"><span className="sr-only">Zoom</span><select value={zoom} onChange={event => setZoom(Number(event.target.value))}>
          <option value={0}>Fit</option>{zoomOptions.map(item => <option key={item} value={item}>{item}%</option>)}
        </select><ChevronDown size={12} /></label></div>
    </footer>
    <PluginDialogs tools={tools} />
    {pendingExport && <Dialog title={`Export to ${pendingExport.format}?`} description={pendingExport.losses.length ? `${pendingExport.format} has no place for some of this script:` : 'Some paths through this game script don’t work:'} onClose={() => setPendingExport(undefined)}>
      {pendingExport.losses.length > 0 && <ul className="export-losses">{pendingExport.losses.map(loss => <li key={loss.id}>{loss.text}</li>)}</ul>}
      {pendingExport.story.length > 0 && <section className="story-problems" aria-label="Story problems">
        {pendingExport.losses.length > 0 && <h3>Some paths through this game script don’t work</h3>}
        <ul className="export-losses">{pendingExport.story.map(problem => <li key={problem.id}>{problem.text}</li>)}</ul></section>}
      <p className="panel-note">The script in Scene Margin stays as it is.</p>
      <div className="dialog-actions"><button className="button quiet" autoFocus onClick={() => setPendingExport(undefined)}>Cancel</button>
        <button className="button primary" onClick={() => { pendingExport.run(); setPendingExport(undefined) }}>Export anyway</button></div>
    </Dialog>}
    {renaming && <RenameCharacter {...renaming} onClose={() => setRenaming(undefined)} onRename={renameCharacter} />}
    {detailsDialog && <HeadingDetails {...detailsDialog} onClose={() => setDetailsDialog(undefined)} onSave={(synopsis, status) => {
      if (editor) setHeadingDetails(editor, detailsDialog.index, synopsis, status)
      setDetailsDialog(undefined)
    }} />}
    {variablesOpen && <VariablesDialog variables={draft.variables ?? []} uses={variableUses(draft.tabs.flatMap(item => item.blocks), draft.variables)}
      onClose={() => setVariablesOpen(false)} onSave={variables => { onProject({ variables: variables.length ? variables : undefined }); setVariablesOpen(false) }} />}
    {npcsOpen && <NpcDialog npcs={draft.npcs ?? []} speakers={new Map([...speakingScenes(draft.tabs)].map(([name, scenes]) => [name, scenes.size]))}
      onClose={() => setNpcsOpen(false)} onSave={npcs => { onProject({ npcs: npcs.length ? npcs : undefined }); setNpcsOpen(false) }} />}
    {linkDialog && <ChoiceLinkDialog {...linkDialog} onClose={() => setLinkDialog(undefined)} onSave={scene => {
      if (editor) setChoiceTarget(editor, linkDialog.index, scene)
      setLinkDialog(undefined)
    }} />}
    {sceneDialog && <SceneNumberDialog {...sceneDialog} onClose={() => setSceneDialog(undefined)} onSave={number => {
      if (editor) setSceneNumbers(editor, new Map([[sceneDialog.index, number]]))
      setSceneDialog(undefined)
    }} />}
    {tools.feedback && !(panelOpen && view === 'plugins') && <div className="notice" role={tools.feedback.error ? 'alert' : 'status'}>{tools.feedback.text}<button className="icon-button" aria-label="Dismiss notification" onClick={tools.dismiss}><X size={18} /></button></div>}
  </div>
}
