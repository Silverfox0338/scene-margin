import { useEffect, useLayoutEffect, useMemo, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/react'
import { orderedTabs } from './documentTabs'
import { documentFor } from './editor'
import { tabTemplate, type Draft, type RevisionSet, type Revisions } from './model'
import { revisionLabel } from './revisions'
import { pageGap, pixels, textHeight, textWidth, type PageSetup, type TitlePage } from './page'
import { layoutDocument, onLayoutInvalidated, pageMarkup, showLayout, type LayoutOptions } from './pageLayout'

/** Every page of a tab: where it begins in the document after the first, its label, and the latest revision set on it. */
export type PageList = { starts: number[]; labels: string[]; sets: (string | undefined)[] }
const samePages = (a: PageList, b: PageList) => [a.starts, a.labels, a.sets].every((list, index) => {
  const other = [b.starts, b.labels, b.sets][index]
  return list.length === other.length && list.every((item, position) => item === other[position])
})

/** Keeps page breaks current and reports where each page after the first begins. */
export function usePages(editor: Editor | null, tabId: string, options: LayoutOptions, paged: boolean): PageList {
  const [pages, setPages] = useState<PageList>({ starts: [], labels: ['1'], sets: [undefined] })
  const { page, format, sceneNumbers, scenesLocked, lockedPages, revisionOrder } = options
  useLayoutEffect(() => {
    // Tiptap can discard the first editor of a slow load; its replacement runs this effect again.
    if (!editor || editor.isDestroyed) return
    let frame = 0
    const update = () => {
      frame = 0
      if (editor.isDestroyed || editor.view.composing) return
      const layout = layoutDocument(editor.state.doc, { page, format, sceneNumbers, scenesLocked, lockedPages, revisionOrder })
      const next = { starts: showLayout(editor, layout, page, paged), labels: layout.labels, sets: layout.pageSets }
      setPages(current => samePages(current, next) ? current : next)
    }
    const schedule = () => { frame ||= requestAnimationFrame(update) }
    const onTransaction = ({ transaction }: { transaction: { docChanged: boolean } }) => { if (transaction.docChanged) schedule() }
    // Writer switches the editor to the new tab in its own layout effect, which runs before this one.
    update()
    editor.on('transaction', onTransaction)
    const { dom } = editor.view
    dom.addEventListener('compositionend', schedule)
    const release = onLayoutInvalidated(schedule)
    return () => {
      cancelAnimationFrame(frame)
      editor.off('transaction', onTransaction)
      dom.removeEventListener('compositionend', schedule)
      release()
    }
  }, [editor, tabId, page, format, sceneNumbers, scenesLocked, lockedPages, revisionOrder, paged])
  return pages
}

export function pageStyle(page: PageSetup): CSSProperties {
  const { width, height, margins } = page
  return {
    '--page-width': `${width}in`, '--page-height': `${height}in`, '--page-gap': `${pageGap}px`, '--page-text': `${textHeight(page)}px`, '--text-width': `${textWidth(page)}px`,
    '--margin-top': `${margins.top}in`, '--margin-right': `${margins.right}in`, '--margin-bottom': `${margins.bottom}in`, '--margin-left': `${margins.left}in`,
  } as CSSProperties
}

export const pagesHeight = (page: PageSetup, count: number) => count * page.height * pixels + (count - 1) * pageGap

function PageHeader({ page, first, label, header, revision }: { page: PageSetup; first: boolean; label: string; header: string; revision?: RevisionSet }) {
  // Scripts leave the first page unnumbered.
  if (first && !header && !revision) return null
  return <div className="page-header"><span>{header}</span><span className="page-number">{revision && <span className="page-revision">{revisionLabel(revision)}</span>}{page.pageNumbers && !first ? `${label}.` : ''}</span></div>
}

const setOf = (revisions: Revisions | undefined, id: string | undefined) => id ? revisions?.sets.find(set => set.id === id) : undefined

export function PageSheets({ page, pages, revisions }: { page: PageSetup; pages: PageList; revisions?: Revisions }) {
  return <div className="page-sheets" aria-hidden="true">{pages.labels.map((label, index) => {
    const revision = setOf(revisions, pages.sets[index])
    return <div className={`page-sheet ${revision ? 'revised' : ''}`} key={index} style={{ top: index * (page.height * pixels + pageGap), ...(revision ? { '--revision-color': revision.color } : {}) } as CSSProperties}>
      <PageHeader page={page} first={!index} label={label} header={page.header} revision={revision} /></div>
  })}</div>
}

export function TitleSheet({ title }: { title: TitlePage }) {
  return <>
    <div className="title-main"><p className="title-name">{title.title}</p><p>{title.credit}</p><p>{title.author}</p>{title.source && <p>{title.source}</p>}</div>
    <div className="title-foot"><p>{title.contact}</p><p>{title.date}</p></div>
  </>
}

/** Everything that goes to the printer: one fixed-size box per page, hidden on screen. */
/** How a tab is laid out: its own format, and its locked scenes and pages. */
export const tabLayout = (draft: Draft, tab: Draft['tabs'][number], options: LayoutOptions): LayoutOptions =>
  ({ ...options, format: tabTemplate(draft, tab).format, scenesLocked: !!tab.locked?.scenes, lockedPages: tab.locked?.pages })

/**
 * Everything that goes to the printer: one fixed-size box per page, hidden on screen.
 * With `revised`, only the pages whose latest change is in that revision set, the way changed pages go out in production.
 */
export function PrintPages({ editor, draft, tabId, all, options, revised }: { editor: Editor; draft: Draft; tabId: string; all: boolean; options: LayoutOptions; revised?: string }) {
  const { page } = options
  const ordered = orderedTabs(draft.tabs).map(item => item.tab)
  const pages = useMemo(() => {
    const tabs = all ? ordered : ordered.filter(tab => tab.id === tabId)
    let number = 0
    return tabs.flatMap(tab => {
      const doc = tab.id === tabId ? editor.state.doc : documentFor(editor, tab.blocks)
      const header = page.header || (all && ordered.length > 1 ? tab.name : '')
      // Each tab is laid out in its own format.
      const layout = layoutDocument(doc, tabLayout(draft, tab, options))
      const format = tabTemplate(draft, tab).format
      // Locked pages keep their labels. Other tabs number on from the pages before them.
      return pageMarkup(doc, layout).map((html, index) => ({ html, header, format, first: !number++, label: tab.locked?.pages ? layout.labels[index] : String(number),
        revision: setOf(draft.revisions, layout.pageSets[index]) }))
    }).filter(item => !revised || item.revision?.id === revised)
  }, [])
  const title = draft.titlePage && !revised && (all || ordered[0].id === tabId) ? draft.titlePage : undefined
  return createPortal(<div className={`print-pages ${all ? 'print-all' : ''}`} style={pageStyle(page)}>
    <style>{`@page { size: ${page.width}in ${page.height}in; margin: 0; }`}</style>
    {title && <section className="print-page title-page"><TitleSheet title={title} /></section>}
    {pages.map(({ html, header, format, first, label, revision }, index) => <section className={`print-page format-${format} ${revision ? 'revised' : ''}`} key={index}
      style={revision ? { '--revision-color': revision.color } as CSSProperties : undefined}>
      <PageHeader page={page} first={first} label={label} header={header} revision={revision} />
      <div className="print-body" dangerouslySetInnerHTML={{ __html: html }} />
    </section>)}
  </div>, document.body)
}

export function useNarrow(width = 720) {
  const [narrow, setNarrow] = useState(() => window.matchMedia(`(max-width: ${width}px)`).matches)
  useEffect(() => {
    const query = window.matchMedia(`(max-width: ${width}px)`)
    const change = () => setNarrow(query.matches)
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [])
  return narrow
}
