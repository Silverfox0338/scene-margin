import { useEffect, useLayoutEffect, useMemo, useState, type RefObject } from 'react'
import type { Editor } from '@tiptap/core'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { findMatches, highlightMatches, replaceMatches, scrollToMatch } from './search'

type Mode = 'find' | 'replace'

export function FindBar({ editor, mode, field, onMode, onClose }: {
  editor: Editor; mode: Mode; field: RefObject<HTMLInputElement | null>; onMode: (mode: Mode) => void; onClose: () => void;
}) {
  const [doc, setDoc] = useState(editor.state.doc)
  const [query, setQuery] = useState('')
  const [replacement, setReplacement] = useState('')
  const [matchCase, setMatchCase] = useState(false)
  const [index, setIndex] = useState(0)
  const [lastEdit, setLastEdit] = useState('')
  const matches = useMemo(() => findMatches(doc, query, matchCase), [doc, query, matchCase])
  const active = Math.min(index, matches.length - 1)

  useEffect(() => {
    const refresh = () => setDoc(editor.state.doc)
    editor.on('update', refresh)
    return () => { editor.off('update', refresh) }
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

  function step(direction: number) {
    if (matches.length) setIndex((active + direction + matches.length) % matches.length)
    setLastEdit('')
  }

  function replace(all: boolean) {
    if (active < 0) return
    const match = matches[active]
    const targets = all ? matches : [match]
    replaceMatches(editor, targets, replacement)
    const remaining = findMatches(editor.state.doc, query, matchCase)
    const next = remaining.findIndex(item => item.from >= match.from + replacement.length)
    setIndex(all || next === -1 ? 0 : next)
    setLastEdit(targets.length === 1 ? 'Replaced 1 match' : `Replaced ${targets.length} matches`)
  }

  return <section className="find-panel" aria-label={mode === 'replace' ? 'Find and replace' : 'Find in script'} onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() }
  }}>
    <div className="find-row">
      <label className="find-field"><span className="sr-only">Find text</span><input ref={field} value={query} placeholder="Find in script" maxLength={500} autoComplete="off" onChange={event => {
        setIndex(0); setLastEdit(''); setQuery(event.target.value)
      }} onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); step(event.shiftKey ? -1 : 1) }
      }} /><span className="match-count" aria-live="polite">{query ? matches.length ? `${active + 1} of ${matches.length}` : 'No matches' : ''}</span></label>
      <button className="icon-button" aria-label="Previous match" title="Previous match" disabled={!matches.length} onClick={() => step(-1)}><ChevronUp size={17} /></button>
      <button className="icon-button" aria-label="Next match" title="Next match" disabled={!matches.length} onClick={() => step(1)}><ChevronDown size={17} /></button>
      <button className="icon-button" aria-label="Close find" title="Close find" onClick={onClose}><X size={17} /></button>
    </div>
    {mode === 'replace' && <div className="find-row replace-row">
      <label className="find-field"><span className="sr-only">Replace with</span><input value={replacement} placeholder="Replace with" maxLength={1000} onChange={event => setReplacement(event.target.value)} onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); replace(false) }
      }} /></label>
      <button className="button quiet compact" disabled={!matches.length} onClick={() => replace(false)}>Replace</button>
      <button className="button quiet compact" disabled={!matches.length} onClick={() => replace(true)}>Replace all</button>
    </div>}
    <div className="find-options">
      <label><input type="checkbox" checked={matchCase} onChange={event => { setIndex(0); setLastEdit(''); setMatchCase(event.target.checked) }} /> Match case</label>
      <span aria-live="polite">{lastEdit}</span>
      <button className="button text compact" onClick={() => onMode(mode === 'find' ? 'replace' : 'find')}>{mode === 'find' ? 'Replace…' : 'Hide replace'}</button>
    </div>
  </section>
}
