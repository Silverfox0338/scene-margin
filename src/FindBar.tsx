import { useEffect, useLayoutEffect, useMemo, useState, type RefObject } from 'react'
import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { Confirm } from './dialogs'
import { orderedTabs } from './documentTabs'
import { docBlocks } from './editor'
import type { Block, Draft } from './model'
import { projectMatches, replaceInDoc, tabDoc } from './projectSearch'
import { findMatches, highlightMatches, replaceMatches, scrollToMatch } from './search'

type Mode = 'find' | 'replace'

const plural = (count: number, word: string) => `${count} ${count === 1 ? word : word + 'es'}`

export function FindBar({ editor, mode, field, onMode, onClose, draft, tabId, open, onGoToTab, onTabContents }: {
  editor: Editor; mode: Mode; field: RefObject<HTMLInputElement | null>; onMode: (mode: Mode) => void; onClose: () => void;
  draft: Draft; tabId: string;
  /** The editors of the tabs on screen, by tab. Their text is changed through them, so Undo can reverse it. */
  open: Record<string, Editor>;
  /** Opens another tab, keeping Find open. */
  onGoToTab: (id: string) => void;
  onTabContents: (contents: Record<string, Block[]>) => void;
}) {
  const [doc, setDoc] = useState(editor.state.doc)
  const [query, setQuery] = useState('')
  const [replacement, setReplacement] = useState('')
  const [matchCase, setMatchCase] = useState(false)
  const [everyTab, setEveryTab] = useState(false)
  const [index, setIndex] = useState(0)
  const [lastEdit, setLastEdit] = useState('')
  const [confirming, setConfirming] = useState(false)
  const allTabs = everyTab && draft.tabs.length > 1
  const matches = useMemo(() => findMatches(doc, query, matchCase), [doc, query, matchCase])
  const active = Math.min(index, matches.length - 1)

  const results = useMemo(() => {
    if (!allTabs) return []
    const docs: Record<string, PMNode> = { [tabId]: doc }
    for (const [id, other] of Object.entries(open)) if (id !== tabId && !other.isDestroyed) docs[id] = other.state.doc
    return projectMatches(editor.schema, draft.tabs, docs, query, matchCase)
    // `open` is rebuilt on every render, so it isn't a dependency: the other side's edits arrive through draft.tabs.
  }, [allTabs, draft.tabs, doc, tabId, query, matchCase, editor])
  const here = results.findIndex(result => result.tab.id === tabId)
  const total = results.reduce((sum, result) => sum + result.count, 0)
  const before = results.slice(0, Math.max(here, 0)).reduce((sum, result) => sum + result.count, 0)
  const found = allTabs ? results.filter(result => result.count) : []
  const elsewhere = found.filter(result => result.tab.id !== tabId)

  useEffect(() => {
    // A tab change swaps the editor's state without changing its text, which `update` would miss.
    const refresh = () => setDoc(editor.state.doc)
    refresh()
    editor.on('transaction', refresh)
    return () => { editor.off('transaction', refresh) }
  }, [editor])

  useLayoutEffect(() => { field.current?.focus() }, [field])

  useLayoutEffect(() => {
    if (editor.isDestroyed) return
    highlightMatches(editor, matches, active)
    if (active >= 0) scrollToMatch(editor, matches[active])
  }, [editor, matches, active])

  useEffect(() => () => {
    if (!editor.isDestroyed) highlightMatches(editor, [], -1)
  }, [editor])

  function goTo(id: string, last: boolean) {
    // Past the end of the list, the index settles on the last match once the tab's text arrives.
    setIndex(last ? Number.MAX_SAFE_INTEGER : 0)
    onGoToTab(id)
  }

  function step(direction: 1 | -1) {
    setLastEdit('')
    const next = active + direction
    if (!allTabs || (matches.length && next >= 0 && next < matches.length) || !elsewhere.length) {
      if (matches.length) setIndex((next + matches.length) % matches.length)
      return
    }
    // Moves on to the next tab, in the order they're listed, that has a match.
    for (let distance = 1; distance <= results.length; distance++) {
      const { tab, count } = results[((here + direction * distance) % results.length + results.length) % results.length]
      if (!count) continue
      if (tab.id === tabId) setIndex(direction > 0 ? 0 : matches.length - 1)
      else goTo(tab.id, direction < 0)
      return
    }
  }

  function replace(all: boolean) {
    if (active < 0) return
    const match = matches[active]
    const targets = all ? matches : [match]
    replaceMatches(editor, targets, replacement)
    const remaining = findMatches(editor.state.doc, query, matchCase)
    const next = remaining.findIndex(item => item.from >= match.from + replacement.length)
    setIndex(all || next === -1 ? 0 : next)
    setLastEdit(`Replaced ${plural(targets.length, 'match')}`)
  }

  function replaceEverywhere() {
    let count = 0
    let tabs = 0
    const contents: Record<string, Block[]> = {}
    for (const { tab } of orderedTabs(draft.tabs)) {
      const live = open[tab.id]?.isDestroyed === false ? open[tab.id] : undefined
      const source = live ? live.state.doc : tabDoc(editor.schema, tab.blocks)
      const targets = findMatches(source, query, matchCase)
      if (!targets.length) continue
      count += targets.length
      tabs++
      if (live) replaceMatches(live, targets, replacement)
      else contents[tab.id] = docBlocks(replaceInDoc(source, targets, replacement))
    }
    if (Object.keys(contents).length) onTabContents(contents)
    setIndex(0)
    setConfirming(false)
    setLastEdit(`Replaced ${plural(count, 'match')} in ${tabs} ${tabs === 1 ? 'tab' : 'tabs'}`)
    field.current?.focus()
  }

  const count = !query ? '' : allTabs
    ? total ? matches.length ? `${before + active + 1} of ${total}` : `${total} in other tabs` : 'No matches'
    : matches.length ? `${active + 1} of ${matches.length}` : 'No matches'
  const canStep = allTabs ? total > 0 : matches.length > 0

  return <>
    <section className="find-panel" aria-label={mode === 'replace' ? 'Find and replace' : 'Find in script'} onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() }
    }}>
      <div className="find-row">
        <label className="find-field"><span className="sr-only">Find text</span><input ref={field} value={query} placeholder={allTabs ? 'Find in all tabs' : 'Find in script'} maxLength={500} autoComplete="off" onChange={event => {
          setIndex(0); setLastEdit(''); setQuery(event.target.value)
        }} onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); step(event.shiftKey ? -1 : 1) }
        }} /><span className="match-count" aria-live="polite">{count}</span></label>
        <button className="icon-button" aria-label="Previous match" title="Previous match" disabled={!canStep} onClick={() => step(-1)}><ChevronUp size={17} /></button>
        <button className="icon-button" aria-label="Next match" title="Next match" disabled={!canStep} onClick={() => step(1)}><ChevronDown size={17} /></button>
        <button className="icon-button" aria-label="Close find" title="Close find" onClick={onClose}><X size={17} /></button>
      </div>
      {mode === 'replace' && <div className="find-row replace-row">
        <label className="find-field"><span className="sr-only">Replace with</span><input value={replacement} placeholder="Replace with" maxLength={1000} onChange={event => setReplacement(event.target.value)} onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); replace(false) }
        }} /></label>
        <button className="button quiet compact" disabled={!matches.length} onClick={() => replace(false)}>Replace</button>
        <button className="button quiet compact" disabled={allTabs ? !total : !matches.length} onClick={() => {
          if (allTabs && elsewhere.length) setConfirming(true)
          else replace(true)
        }}>Replace all</button>
      </div>}
      <div className="find-options">
        <label><input type="checkbox" checked={matchCase} onChange={event => { setIndex(0); setLastEdit(''); setMatchCase(event.target.checked) }} /> Match case</label>
        {draft.tabs.length > 1 && <label><input type="checkbox" checked={everyTab} onChange={event => { setIndex(0); setLastEdit(''); setEveryTab(event.target.checked) }} /> All tabs</label>}
        <span aria-live="polite">{lastEdit}</span>
        <button className="button text compact" onClick={() => onMode(mode === 'find' ? 'replace' : 'find')}>{mode === 'find' ? 'Replace…' : 'Hide replace'}</button>
      </div>
      {found.length > 0 && <div className="find-results" role="group" aria-label="Tabs with matches">
        {found.map(({ tab, count }) => <button key={tab.id} className="find-result" aria-pressed={tab.id === tabId} onClick={() => {
          setLastEdit('')
          if (tab.id === tabId) setIndex(0)
          else goTo(tab.id, false)
        }}>{tab.name} <span>({count})</span></button>)}
      </div>}
    </section>
    {confirming && <Confirm title="Replace in all tabs?" action="Replace all"
      text={`${plural(total, 'match')} in ${found.length} tabs ${replacement ? `will become “${replacement}”` : 'will be deleted'}. Undo only reverses the change in tabs that are open on screen.`}
      onClose={() => setConfirming(false)} onConfirm={async () => replaceEverywhere()} />}
  </>
}
