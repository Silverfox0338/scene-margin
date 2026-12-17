import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { EditorContent, useEditorState, type Editor } from '@tiptap/react'
import { FileText, X } from 'lucide-react'
import { orderedTabs } from './documentTabs'
import { useScriptEditor } from './editor'
import { EditorMenu } from './EditorMenu'
import type { ExtraWords } from './autocomplete'
import { tabTemplate, type Block, type DocumentTab, type Draft } from './model'
import { pageGap, pixels, type PageSetup } from './page'
import type { LayoutOptions } from './pageLayout'
import { PageSheets, pagesHeight, pageStyle, tabLayout, TitleSheet, usePages, type PageList } from './PageView'
import { Rulers } from './Ruler'
import { useTypewriter } from './typewriter'

/** What the toolbar, menus and status bar need to know about a pane. */
export type PaneReport = { editor: Editor; starts: number[]; pages: PageList }

/** One open document tab with its own editor, scroll position and undo history. */
export function ScriptPane({ draft, tab, slot, active, beside, options, paged, rulers, narrow, zoom, notice, words, typewriter, onReport, onActivate, onChoose, onClose, onEdit, onPage, onTitle }: {
  draft: Draft; tab: DocumentTab; slot: 0 | 1; active: boolean;
  /** The tab in the other pane, when two are open. */
  beside?: DocumentTab;
  options: LayoutOptions; paged: boolean; rulers: boolean; narrow: boolean; zoom: number; notice?: ReactNode; words: ExtraWords; typewriter: boolean;
  onReport: (slot: 0 | 1, report?: PaneReport) => void; onActivate: () => void; onChoose: (id: string) => void; onClose: () => void;
  onEdit: (tabId: string, blocks: Block[]) => void; onPage: (page: PageSetup) => void; onTitle: () => void;
}) {
  // A tab with its own format is laid out and written in that format. Writer gives the pane a new editor when it changes.
  const template = tabTemplate(draft, tab)
  const { page } = options
  const format = template.format
  const scenesLocked = !!tab.locked?.scenes, lockedPages = tab.locked?.pages
  options = useMemo(() => tabLayout(draft, { ...tab, format, locked: { scenes: scenesLocked, pages: lockedPages } }, options), [options, format, scenesLocked, lockedPages])
  const editor = useScriptEditor(template, tab, draft.tabs, onEdit, active, words, draft.dictionary, draft.revisions, draft.variables)
  const position = useEditorState({ editor, selector: ({ editor }) => editor?.state.selection.from }) ?? 0
  const pages = usePages(editor, tab.id, options, paged)
  const { starts } = pages
  const scroller = useRef<HTMLElement>(null)
  const [space, setSpace] = useState(window.innerWidth)
  useTypewriter(editor, scroller, typewriter)

  useLayoutEffect(() => { if (editor) onReport(slot, { editor, starts, pages }) }, [editor, pages, slot, onReport])
  useLayoutEffect(() => () => onReport(slot), [slot, onReport])
  useLayoutEffect(() => {
    if (!scroller.current) return
    const observer = new ResizeObserver(([entry]) => setSpace(entry.target.clientWidth))
    observer.observe(scroller.current)
    return () => observer.disconnect()
  }, [])

  const count = starts.length + 1
  const currentPage = 1 + starts.filter(start => start <= position).length
  // Beside another tab, a narrow pane needs its width for the page itself.
  const showRulers = rulers && (!beside || space >= 700)
  const scale = zoom ? zoom / 100 : paged ? Math.min(1, Math.max(.3, (space - (showRulers ? 84 : narrow || beside ? 16 : 48)) / (page.width * pixels))) : 1
  const ordered = orderedTabs(draft.tabs)
  const titleSheet = paged && draft.titlePage && ordered[0].tab.id === tab.id ? draft.titlePage : undefined

  return <section className={`pane ${beside && active ? 'active' : ''}`} aria-label={tab.name} onFocusCapture={active ? undefined : onActivate} onPointerDownCapture={active ? undefined : onActivate}>
    {beside && <header className="pane-header">
      <EditorMenu label={tab.name} icon={<FileText size={14} />} items={ordered.map(({ tab: item, depth }) => ({
        label: `${' '.repeat(depth - 1)}${item.name}`, checked: item.id === tab.id, disabled: item.id === beside.id, run: () => onChoose(item.id),
      }))} />
      <button className="icon-button" aria-label={`Close ${tab.name}`} title="Close this side" onClick={onClose}><X size={15} /></button>
    </header>}
    <section className="writer" ref={scroller}>
      {notice}
      <div className={`sheet ${paged ? 'paged' : 'continuous'} ${showRulers ? 'with-rulers' : ''}`} style={{ ...pageStyle(page), zoom: scale }}>
        {showRulers && <Rulers page={page} zoom={scale} onChange={onPage}
          sheetTop={28 + (Number(!!titleSheet) + Math.min(currentPage, count) - 1) * (page.height * pixels + pageGap)} />}
        {titleSheet && <button className="title-sheet" aria-label="Edit title page" onClick={onTitle}><TitleSheet title={titleSheet} /></button>}
        <article className={`manuscript format-${format}`} style={paged ? { minHeight: pagesHeight(page, count) } : undefined} onClick={event => {
          if (event.target === event.currentTarget) editor?.commands.focus()
        }}>
          {paged && <PageSheets page={page} pages={pages} revisions={draft.revisions} />}
          <EditorContent editor={editor} />
        </article>
      </div>
      {/* Room below the last line, so it too can reach the typewriter line. */}
      {typewriter && <div className="typewriter-space" aria-hidden="true" />}
    </section>
  </section>
}

/** Drags the border between two panes. They stack on small screens, so it follows the matching direction. */
export function PaneDivider({ share, stacked, onChange }: { share: number; stacked: boolean; onChange: (share: number) => void }) {
  const limit = (value: number) => Math.min(.8, Math.max(.2, value))
  function move(event: PointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const { left, top, width, height } = event.currentTarget.parentElement!.getBoundingClientRect()
    onChange(limit(stacked ? (event.clientY - top) / height : (event.clientX - left) / width))
  }
  function keys(event: KeyboardEvent) {
    const direction = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 0
    if (!direction) return
    event.preventDefault()
    onChange(limit(share + direction * .05))
  }
  return <div className="pane-divider" role="separator" tabIndex={0} aria-label="Resize tabs" aria-orientation={stacked ? 'horizontal' : 'vertical'}
    aria-valuemin={20} aria-valuemax={80} aria-valuenow={Math.round(share * 100)} title="Drag to resize. Double-click to reset."
    onPointerDown={event => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId) }} onPointerMove={move} onKeyDown={keys} onDoubleClick={() => onChange(.5)} />
}
