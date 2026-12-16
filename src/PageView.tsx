import { useEffect, useLayoutEffect, useMemo, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/react'
import { orderedTabs } from './documentTabs'
import { documentFor } from './editor'
import { tabTemplate, type Draft } from './model'
import { pageGap, pixels, textHeight, textWidth, type PageSetup, type TitlePage } from './page'
import { layoutDocument, onLayoutInvalidated, pageMarkup, showLayout, type LayoutOptions } from './pageLayout'

/** Keeps page breaks current and reports where each page after the first begins. */
export function usePages(editor: Editor | null, tabId: string, options: LayoutOptions, paged: boolean) {
  const [starts, setStarts] = useState<number[]>([])
  const { page, format, sceneNumbers } = options
  useLayoutEffect(() => {
    // Tiptap can discard the first editor of a slow load; its replacement runs this effect again.
    if (!editor || editor.isDestroyed) return
    let frame = 0
    const update = () => {
      frame = 0
      if (editor.isDestroyed || editor.view.composing) return
      const next = showLayout(editor, layoutDocument(editor.state.doc, { page, format, sceneNumbers }), page, paged)
      setStarts(current => current.length === next.length && current.every((start, index) => start === next[index]) ? current : next)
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
  }, [editor, tabId, page, format, sceneNumbers, paged])
  return starts
}

export function pageStyle(page: PageSetup): CSSProperties {
  const { width, height, margins } = page
  return {
    '--page-width': `${width}in`, '--page-height': `${height}in`, '--page-gap': `${pageGap}px`, '--page-text': `${textHeight(page)}px`, '--text-width': `${textWidth(page)}px`,
    '--margin-top': `${margins.top}in`, '--margin-right': `${margins.right}in`, '--margin-bottom': `${margins.bottom}in`, '--margin-left': `${margins.left}in`,
  } as CSSProperties
}

export const pagesHeight = (page: PageSetup, count: number) => count * page.height * pixels + (count - 1) * pageGap

function PageHeader({ page, number, header }: { page: PageSetup; number: number; header: string }) {
  // Scripts leave the first page unnumbered.
  if (number < 2 && !header) return null
  return <div className="page-header"><span>{header}</span><span>{page.pageNumbers && number > 1 ? `${number}.` : ''}</span></div>
}

export function PageSheets({ page, count }: { page: PageSetup; count: number }) {
  return <div className="page-sheets" aria-hidden="true">{Array.from({ length: count }, (_, index) =>
    <div className="page-sheet" key={index} style={{ top: index * (page.height * pixels + pageGap) }}><PageHeader page={page} number={index + 1} header={page.header} /></div>)}</div>
}

export function TitleSheet({ title }: { title: TitlePage }) {
  return <>
    <div className="title-main"><p className="title-name">{title.title}</p><p>{title.credit}</p><p>{title.author}</p>{title.source && <p>{title.source}</p>}</div>
    <div className="title-foot"><p>{title.contact}</p><p>{title.date}</p></div>
  </>
}

/** Everything that goes to the printer: one fixed-size box per page, hidden on screen. */
export function PrintPages({ editor, draft, tabId, all, options }: { editor: Editor; draft: Draft; tabId: string; all: boolean; options: LayoutOptions }) {
  const { page } = options
  const ordered = orderedTabs(draft.tabs).map(item => item.tab)
  const pages = useMemo(() => {
    const tabs = all ? ordered : ordered.filter(tab => tab.id === tabId)
    return tabs.flatMap(tab => {
      const doc = tab.id === tabId ? editor.state.doc : documentFor(editor, tab.blocks)
      const header = page.header || (all && ordered.length > 1 ? tab.name : '')
      // Each tab is laid out in its own format.
      const format = tabTemplate(draft, tab).format
      return pageMarkup(doc, layoutDocument(doc, { ...options, format })).map(html => ({ html, header, format }))
    })
  }, [])
  const title = draft.titlePage && (all || ordered[0].id === tabId) ? draft.titlePage : undefined
  return createPortal(<div className={`print-pages ${all ? 'print-all' : ''}`} style={pageStyle(page)}>
    <style>{`@page { size: ${page.width}in ${page.height}in; margin: 0; }`}</style>
    {title && <section className="print-page title-page"><TitleSheet title={title} /></section>}
    {pages.map(({ html, header, format }, index) => <section className={`print-page format-${format}`} key={index}>
      <PageHeader page={page} number={index + 1} header={header} />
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
