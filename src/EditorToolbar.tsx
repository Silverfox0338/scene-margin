import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Editor } from '@tiptap/react'
import { useEditorState } from '@tiptap/react'
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, ChevronDown, Columns2, Command as CommandIcon, Ellipsis, Highlighter, ImagePlus, IndentDecrease, IndentIncrease, Italic, Link2, List, ListChecks, ListChevronsUpDown, ListOrdered, MessageSquarePlus, Minus, PaintRoller, PanelLeft, PanelRight, Plus, Printer, Redo2, RemoveFormatting, Search, SpellCheck, Underline, Undo2, X } from 'lucide-react'
import { Dialog } from './dialogs'
import { EditorMenu } from './EditorMenu'
import { captureAnchor, changeBlocks, changeIndent, insertBlocks, setAlignment, setKind, type Anchor } from './editor'
import { addCommentAnchor, applyFormat, applyLink, captureFormat, changeInk, clearFormatting, fontState, normalizeLink, proofIssues, readImage, setList, type PaintedFormat } from './editorActions'
import { alignments, blockNames, fontFamilies, isFontFamily, isParagraphStyle, newId, paragraphStyles, projectImageLimit, within, type Alignment, type Block, type Kind, type ScriptComment } from './model'
import { TableMenu } from './TableMenu'
import { insertTable } from './tables'
import { dualState, insertDual, toggleDual } from './dual'
import { TextColor } from './TextColor'
import { cleanWord, dictionaryLimit } from './dictionary'

type EditorDialog = { type: 'commands' | 'proof' } | { type: 'link' | 'comment' | 'image'; anchor: Anchor }
export type ToolbarCommand = { name: string; run: () => void; keywords?: string }
type Command = ToolbarCommand
export const zoomOptions = [50, 75, 90, 100, 110, 125, 150, 175, 200]
const styleLabels = { title: 'Title', subtitle: 'Subtitle', heading1: 'Heading 1', heading2: 'Heading 2', heading3: 'Heading 3' }
const alignmentLabels = { left: 'Align left', center: 'Center align', right: 'Align right', justify: 'Justify' }
const alignmentIcons = { left: AlignLeft, center: AlignCenter, right: AlignRight, justify: AlignJustify }
const lineOptions = [1, 1.15, 1.5, 2]

function ToolButton({ label, icon, run, pressed, expanded, disabled }: {
  label: string; icon: ReactNode; run: () => void; pressed?: boolean; expanded?: boolean; disabled?: boolean;
}) {
  return <button className="icon-button editor-tool" aria-label={label} title={label} aria-pressed={pressed} aria-expanded={expanded}
    disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={run}>{icon}</button>
}

export function EditorToolbar({ editor, kinds, hidden, onZoom, outline, tools, search, onOutline, onTools, onSearch, split, onSplit, onPrint, onComments, onAddComment, imageSize, commentCount, extraCommands, dictionary, onDictionary }: {
  editor: Editor; kinds: Kind[]; hidden: boolean; onZoom: (zoom: number) => void;
  outline: boolean; tools: boolean; split: boolean; onSplit: () => void; search: boolean; onOutline: () => void; onTools: () => void;
  onSearch: () => void; onPrint: () => void; onComments: () => void;
  onAddComment: (comment: ScriptComment, blocks: Block[]) => void; imageSize: number; commentCount: number; extraCommands: ToolbarCommand[];
  dictionary: string[]; onDictionary: (words: string[]) => void;
}) {
  const current = useEditorState({ editor, selector: ({ editor }) => {
    const attrs = editor.state.selection.$from.parent.attrs
    return { ...fontState(editor), kind: attrs.kind as Kind | undefined, style: attrs.paragraphStyle,
      alignment: attrs.alignment, link: editor.getAttributes('scriptLink').href,
      undo: editor.can().undo(), redo: editor.can().redo(), bold: editor.isActive('bold'),
      italic: editor.isActive('italic'), underline: editor.isActive('underline'), highlight: editor.isActive('highlight'),
      highlightColor: editor.getAttributes('highlight').color }
  } })
  const [dialog, setDialog] = useState<EditorDialog>()
  const [field, setField] = useState('')
  const [label, setLabel] = useState('')
  const [file, setFile] = useState<File>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [spelling, setSpelling] = useState(true)
  const [newWord, setNewWord] = useState('')
  const [wordError, setWordError] = useState('')
  const [painting, setPainting] = useState(false)
  const [more, setMore] = useState(false)
  const [fontInput, setFontInput] = useState(String(current.size))
  const [width, setWidth] = useState(window.innerWidth)
  const toolbar = useRef<HTMLDivElement>(null)
  const moreControl = useRef<HTMLDivElement>(null)
  const paint = useRef<PaintedFormat | undefined>(undefined)
  const issues = dialog?.type === 'proof' ? proofIssues(editor) : []

  useEffect(() => {
    const sync = () => { if (!editor.isDestroyed) editor.view.dom.spellcheck = spelling }
    editor.on('mount', sync)
    sync()
    return () => { editor.off('mount', sync) }
  }, [editor, spelling])

  useLayoutEffect(() => {
    if (!toolbar.current) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(toolbar.current)
    return () => observer.disconnect()
  }, [hidden])

  useEffect(() => {
    if (!more) return
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !moreControl.current?.contains(event.target)) setMore(false)
    }
    function escape(event: KeyboardEvent) {
      // Focus usually stays in the script, so listen on the page. An open submenu closes first.
      if (event.key !== 'Escape' || moreControl.current?.querySelector('.menu-popover') || document.querySelector('dialog[open]')) return
      event.preventDefault()
      event.stopPropagation()
      setMore(false)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape, true)
    }
  }, [more])

  useEffect(() => {
    setFontInput(String(current.size))
  }, [current.size])

  useEffect(() => {
    const paintSelection = () => {
      if (!paint.current || editor.state.selection.empty) return
      const saved = paint.current
      paint.current = undefined
      setPainting(false)
      applyFormat(editor, saved)
    }
    editor.on('selectionUpdate', paintSelection)
    return () => { editor.off('selectionUpdate', paintSelection) }
  }, [editor])

  function open(type: EditorDialog['type']) {
    setMore(false)
    setMessage('')
    setField(type === 'link' ? current.link ?? '' : '')
    setLabel('')
    setFile(undefined)
    if (type === 'commands' || type === 'proof') {
      setDialog({ type })
    } else {
      if (type === 'link' && editor.state.selection.empty && current.link) editor.commands.extendMarkRange('scriptLink')
      setDialog({ type, anchor: captureAnchor(editor) })
    }
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || document.querySelector('dialog[open]')) return
      if (event.key === 'Escape' && paint.current) {
        paint.current = undefined
        setPainting(false)
        return
      }
      if (event.altKey && event.code === 'Slash') {
        event.preventDefault(); open('commands')
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault(); open('link')
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [editor, current.link])

  function togglePaint() {
    paint.current = paint.current ? undefined : captureFormat(editor)
    setPainting(!!paint.current)
  }

  function size(value: number) {
    if (!within(value, 6, 96) || value === current.size) { setFontInput(String(current.size)); return }
    changeInk(editor, { size: value })
  }

  async function submit() {
    if (!dialog || !('anchor' in dialog)) return
    const { anchor } = dialog
    if (!editor.state.doc.eq(anchor.doc)) { setMessage('The document changed. Open the tool again to use the current selection.'); return }
    if (dialog.type === 'link') {
      const href = normalizeLink(field)
      if (!href) { setMessage('Enter a web address, email link, or phone link.'); return }
      if (applyLink(editor, anchor, href, label.trim() || href)) setDialog(undefined)
      return
    }
    if (dialog.type === 'comment') {
      if (!field.trim()) return
      if (commentCount >= 500) { setMessage('This tab already has 500 comments.'); return }
      const comment = { id: newId(), body: field.trim(), quote: anchor.selection.slice(0, 400), createdAt: Date.now() }
      const blocks = addCommentAnchor(editor, anchor, comment.id)
      if (blocks) { setDialog(undefined); onAddComment(comment, blocks) }
      return
    }
    if (!file) return
    setBusy(true)
    try {
      const image = await readImage(file, label.trim())
      if (editor.isDestroyed) return
      if (image.src.length + imageSize > projectImageLimit) throw new Error('This project has reached its embedded image limit.')
      if (!editor.state.doc.eq(anchor.doc)) throw new Error('The document changed. Open Insert image again.')
      const kind = kinds.includes('action') ? 'action' : kinds[0]
      insertBlocks(editor, [{ kind: 'image', text: '', image }, { kind, text: '' }], anchor)
      setDialog(undefined)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not insert the image.')
    } finally { setBusy(false) }
  }

  const undo = () => editor.chain().focus().undo().run()
  const redo = () => editor.chain().focus().redo().run()
  const toggle = (name: 'bold' | 'italic' | 'underline' | 'highlight') => editor.chain().focus().toggleMark(name).run()
  const list = (kind: Kind) => setList(editor, kind, kinds.includes('action') ? 'action' : kinds[0])
  const commands: Command[] = [
    { name: 'Undo', run: undo }, { name: 'Redo', run: redo }, { name: 'Print', run: onPrint },
    { name: 'Spelling and grammar', keywords: 'proofread check', run: () => open('proof') },
    { name: 'Paint format', keywords: 'copy formatting', run: togglePaint },
    { name: 'Insert link', run: () => open('link') }, { name: 'Add comment', run: () => open('comment') },
    { name: 'View comments', run: onComments }, { name: 'Insert image', run: () => open('image') },
    { name: 'Insert table', keywords: 'grid boxes cells', run: () => insertTable(editor, 3, 3) },
    ...(kinds.includes('character') && kinds.includes('dialogue') ? [{ name: 'Insert dual dialogue', keywords: 'side by side two speakers', run: () => insertDual(editor) },
      ...(dualState(editor) ? [{ name: dualState(editor) === 'split' ? 'Undo dual dialogue' : 'Make dual dialogue', keywords: 'side by side two speakers', run: () => toggleDual(editor) }] : [])] : []),
    { name: 'Find and replace', run: onSearch }, { name: 'Document tabs', run: onOutline }, { name: 'Writing tools', run: onTools },
    ...(['bold', 'italic', 'underline', 'highlight'] as const).map(mark => ({ name: mark.charAt(0).toUpperCase() + mark.slice(1), run: () => toggle(mark) })),
    ...alignments.map(alignment => ({ name: alignmentLabels[alignment], run: () => setAlignment(editor, alignment) })),
    ...fontFamilies.map(font => ({ name: `Font: ${font}`, run: () => changeInk(editor, { font }) })),
    ...paragraphStyles.map(paragraphStyle => ({ name: styleLabels[paragraphStyle], keywords: 'paragraph style', run: () => changeBlocks(editor, { paragraphStyle }) })),
    ...lineOptions.map(lineHeight => ({ name: `Line spacing: ${lineHeight}`, run: () => changeBlocks(editor, { lineHeight }) })),
    ...zoomOptions.map(value => ({ name: `Zoom: ${value}%`, run: () => onZoom(value) })),
    { name: 'Checklist', run: () => list('checklist') }, { name: 'Bulleted list', run: () => list('bullet') },
    { name: 'Numbered list', run: () => list('numbered') },
    { name: 'Decrease indent', run: () => changeIndent(editor, -1) }, { name: 'Increase indent', run: () => changeIndent(editor, 1) },
    { name: 'Clear formatting', run: () => clearFormatting(editor) },
    ...extraCommands,
  ]
  const filtered = commands.filter(item => `${item.name} ${item.keywords ?? ''}`.toLowerCase().includes(field.trim().toLowerCase()))
  const available = current.kind && current.kind !== 'image' && !kinds.includes(current.kind) ? [...kinds, current.kind] : kinds

  const typography = <div className="tool-group">
    <label className="tool-select font-select"><span className="sr-only">Font family</span><select value={current.font} onChange={event => {
      if (isFontFamily(event.target.value)) changeInk(editor, { font: event.target.value })
    }}>{fontFamilies.map(font => <option key={font}>{font}</option>)}</select><ChevronDown size={13} /></label>
    <div className="size-stepper">
      <ToolButton label="Decrease font size" icon={<Minus size={15} />} disabled={current.size <= 6} run={() => size(current.size - 1)} />
      <input type="text" inputMode="numeric" value={fontInput} aria-label="Font size" maxLength={2} onFocus={event => event.target.select()} onChange={event => setFontInput(event.target.value)} onBlur={() => size(Number(fontInput))} onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); size(Number(fontInput)); editor.commands.focus() }
        if (event.key === 'Escape') { event.preventDefault(); setFontInput(String(current.size)); editor.commands.focus() }
      }} />
      <ToolButton label="Increase font size" icon={<Plus size={15} />} disabled={current.size >= 96} run={() => size(current.size + 1)} />
    </div>
  </div>
  const emphasis = <div className="tool-group">
    <ToolButton label="Bold" icon={<Bold size={16} />} pressed={current.bold} run={() => toggle('bold')} />
    <ToolButton label="Italic" icon={<Italic size={16} />} pressed={current.italic} run={() => toggle('italic')} />
    <ToolButton label="Underline" icon={<Underline size={16} />} pressed={current.underline} run={() => toggle('underline')} />
    <TextColor value={current.color} onChange={color => { changeInk(editor, { color: color ?? null }) }} />
    <ToolButton label="Highlight" icon={<Highlighter size={16} />} pressed={current.highlight} run={() => toggle('highlight')} />
    <TextColor highlight value={current.highlightColor} onChange={color => {
      if (color) editor.chain().focus().setMark('highlight', { color }).run()
      else editor.chain().focus().unsetMark('highlight').run()
    }} />
  </div>
  const AlignmentIcon = alignmentIcons[(current.alignment ?? 'left') as Alignment]
  const paragraph = <div className="tool-group">
    <label className="tool-select alignment-select" title="Paragraph alignment"><span className="sr-only">Paragraph alignment</span><AlignmentIcon size={16} /><select value={current.alignment ?? ''} onChange={event => {
      setAlignment(editor, event.target.value ? event.target.value as Alignment : null)
    }}><option value="">Script default</option>{alignments.map(item => <option key={item} value={item}>{alignmentLabels[item]}</option>)}</select><ChevronDown size={13} /></label>
    <ToolButton label="Checklist" icon={<ListChecks size={17} />} pressed={current.kind === 'checklist'} run={() => list('checklist')} />
    <ToolButton label="Bulleted list" icon={<List size={17} />} pressed={current.kind === 'bullet'} run={() => list('bullet')} />
    <ToolButton label="Numbered list" icon={<ListOrdered size={17} />} pressed={current.kind === 'numbered'} run={() => list('numbered')} />
  </div>
  const insert = <div className="tool-group">
    <ToolButton label="Insert link" icon={<Link2 size={16} />} run={() => open('link')} />
    <ToolButton label="Add comment" icon={<MessageSquarePlus size={16} />} run={() => open('comment')} />
    <ToolButton label="Insert image" icon={<ImagePlus size={16} />} run={() => open('image')} />
    <TableMenu editor={editor} />
  </div>
  // Groups leave the row from least to most used as it narrows, and reappear under More.
  const groups = [
    { name: 'Style', content: emphasis, fits: width >= 600 },
    { name: 'Font', content: typography, fits: width >= 820 },
    { name: 'Paragraph', content: paragraph, fits: width >= 970 },
    { name: 'Insert', content: insert, fits: width >= 1080 },
  ]

  return <>
    {!hidden && <div className="editor-toolbar" ref={toolbar} aria-label="Script formatting controls">
      <div className="tool-row">
        <div className="tool-group">
          <ToolButton label="Document tabs" icon={<PanelLeft size={17} />} expanded={outline} run={onOutline} />
          <ToolButton label="Undo" icon={<Undo2 size={16} />} disabled={!current.undo} run={undo} />
          <ToolButton label="Redo" icon={<Redo2 size={16} />} disabled={!current.redo} run={redo} />
        </div>
        <div className="tool-group">
          <label className="tool-select element-select"><span className="sr-only">Element type</span><select value={current.kind ?? available[0]} onChange={event => setKind(editor, event.target.value as Kind)}>
            {available.map(item => <option key={item} value={item}>{blockNames[item]}</option>)}
          </select><ChevronDown size={13} /></label>
        </div>
        {groups.filter(group => group.fits).map(group => <Fragment key={group.name}>{group.content}</Fragment>)}
        <div className="tool-group" ref={moreControl}>
          <ToolButton label="More formatting tools" icon={<Ellipsis size={17} />} expanded={more} run={() => setMore(!more)} />
          {more && <div className="more-tools">
            {groups.filter(group => !group.fits).map(group => <section key={group.name} aria-label={group.name}><h3>{group.name}</h3>{group.content}</section>)}
            <section aria-label="Layout"><h3>Layout</h3><div className="tool-group">
              <label className="tool-select paragraph-select"><span className="sr-only">Paragraph style</span><select value={current.style ?? ''} onChange={event => {
                const value = event.target.value
                changeBlocks(editor, { paragraphStyle: isParagraphStyle(value) ? value : null })
              }}><option value="">Normal text</option>{paragraphStyles.map(item => <option value={item} key={item}>{styleLabels[item]}</option>)}</select><ChevronDown size={13} /></label>
              <EditorMenu label="Line and paragraph spacing" extraClass="spacing-tool" icon={<ListChevronsUpDown size={17} />} iconOnly items={[
                ...lineOptions.map(lineHeight => ({ label: `${lineHeight} line spacing`, run: () => { changeBlocks(editor, { lineHeight }) } })),
                { label: 'Add space after paragraph', separated: true, run: () => { changeBlocks(editor, { spaceAfter: 12 }) } },
                { label: 'Remove space after paragraph', run: () => { changeBlocks(editor, { spaceAfter: 0 }) } },
                { label: 'Restore script spacing', run: () => { changeBlocks(editor, { lineHeight: null, spaceAfter: null }) } },
              ]} />
              <ToolButton label="Decrease indent" icon={<IndentDecrease size={17} />} run={() => changeIndent(editor, -1)} />
              <ToolButton label="Increase indent" icon={<IndentIncrease size={17} />} run={() => changeIndent(editor, 1)} />
            </div></section>
            <section aria-label="Tools"><h3>Tools</h3><div className="tool-group">
              <ToolButton label="Paint format" icon={<PaintRoller size={16} />} pressed={painting} run={() => { togglePaint(); setMore(false) }} />
              <ToolButton label="Clear formatting" icon={<RemoveFormatting size={17} />} run={() => clearFormatting(editor)} />
              <ToolButton label="Spelling and grammar" icon={<SpellCheck size={17} />} run={() => open('proof')} />
              <ToolButton label="Search menus" icon={<CommandIcon size={16} />} run={() => open('commands')} />
              <ToolButton label="Print" icon={<Printer size={16} />} run={() => { setMore(false); onPrint() }} />
            </div></section>
          </div>}
        </div>
        <div className="tool-group tool-end">
          <ToolButton label="Find" icon={<Search size={16} />} expanded={search} run={onSearch} />
          <ToolButton label="Two tabs side by side" icon={<Columns2 size={16} />} pressed={split} run={onSplit} />
          <ToolButton label="Writing tools" icon={<PanelRight size={17} />} expanded={tools} run={onTools} />
        </div>
      </div>
      {painting && <div className="paint-hint" role="status">Select the text to format. Press Esc to cancel.</div>}
    </div>}
    {dialog?.type === 'commands' && <Dialog title="Search menus" onClose={() => setDialog(undefined)}>
      <form onSubmit={event => {
        event.preventDefault()
        if (filtered[0]) { setDialog(undefined); filtered[0].run() }
      }}><label className="form-label">Find a command<input autoFocus placeholder="Try “insert link”" value={field} onChange={event => setField(event.target.value)} /></label></form>
      <div className="command-results">{filtered.map((command, index) => <button key={index} onClick={() => { setDialog(undefined); command.run() }}>{command.name}</button>)}
        {!filtered.length && <p>No matching commands.</p>}</div>
    </Dialog>}
    {dialog?.type === 'proof' && <Dialog title="Spelling and grammar" onClose={() => setDialog(undefined)}>
      <label className="proof-option"><input type="checkbox" checked={spelling} onChange={event => setSpelling(event.target.checked)} /> Browser spell check</label>
      <p className="proof-summary">{issues.length ? `${issues.length} ${issues.length === 1 ? 'item' : 'items'} to review` : 'No repeated words or spacing issues found.'}</p>
      <div className="command-results">{issues.map((issue, index) => <button key={index} onClick={() => {
        setDialog(undefined)
        editor.chain().focus().setTextSelection({ from: issue.from, to: issue.to }).scrollIntoView().run()
      }}><strong>{issue.label}</strong><span>{issue.text.trim()}</span></button>)}</div>
      <h3 className="proof-heading">Words to accept</h3>
      <p className="proof-note" id="dictionary-note">Spell check skips these words in this script. Character names are accepted already.</p>
      <form className="dictionary-add" onSubmit={event => {
        event.preventDefault()
        const word = cleanWord(newWord)
        if (!word) { setWordError('Enter one word, without spaces.'); return }
        if (dictionary.some(item => item.toLowerCase() === word.toLowerCase())) { setWordError(`“${word}” is already in the list.`); return }
        if (dictionary.length >= dictionaryLimit) { setWordError(`The list holds up to ${dictionaryLimit} words.`); return }
        onDictionary([...dictionary, word].sort((a, b) => a.localeCompare(b)))
        setNewWord('')
        setWordError('')
      }}>
        <label className="form-label">New word<input value={newWord} maxLength={60} spellCheck={false} aria-describedby="dictionary-note" aria-invalid={!!wordError}
          onChange={event => { setNewWord(event.target.value); setWordError('') }} /></label>
        <button className="button quiet" type="submit">Add</button>
      </form>
      {wordError && <p className="inline-error" role="alert">{wordError}</p>}
      {dictionary.length ? <ul className="dictionary-list" aria-label="Words to accept">{dictionary.map(word => <li key={word}>
        <span>{word}</span>
        <button className="icon-button" aria-label={`Remove ${word}`} title="Remove" onClick={() => onDictionary(dictionary.filter(item => item !== word))}><X size={14} /></button>
      </li>)}</ul> : <p className="proof-note">No words added yet.</p>}
    </Dialog>}
    {dialog && (dialog.type === 'link' || dialog.type === 'comment' || dialog.type === 'image') && <Dialog
      title={dialog.type === 'link' ? 'Insert link' : dialog.type === 'comment' ? 'Add comment' : 'Insert image'}
      onClose={() => { if (!busy) setDialog(undefined) }}>
      <form onSubmit={event => { event.preventDefault(); void submit() }}>
        {dialog.type === 'link' && <>
          <label className="form-label">Link address<input autoFocus value={field} maxLength={2000} onChange={event => setField(event.target.value)} placeholder="https://example.com" /></label>
          {!dialog.anchor.selection && <label className="form-label">Link text<input value={label} maxLength={350} onChange={event => setLabel(event.target.value)} /></label>}
        </>}
        {dialog.type === 'comment' && <>
          {dialog.anchor.selection && <blockquote className="comment-quote">{dialog.anchor.selection.slice(0, 400)}</blockquote>}
          <label className="form-label">Comment<textarea autoFocus value={field} maxLength={2000} onChange={event => setField(event.target.value)} rows={4} /></label>
        </>}
        {dialog.type === 'image' && <>
          <label className="form-label">Image file<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={event => setFile(event.target.files?.[0])} /></label>
          <label className="form-label">Alt text<input value={label} maxLength={350} onChange={event => setLabel(event.target.value)} placeholder="Describe the image" /></label>
        </>}
        {message && <p className="inline-error" role="alert">{message}</p>}
        <div className="dialog-actions"><button type="button" className="button quiet" disabled={busy} onClick={() => setDialog(undefined)}>Cancel</button>
          {dialog.type === 'link' && current.link && <button type="button" className="button quiet" onClick={() => {
            if (editor.state.doc.eq(dialog.anchor.doc)) editor.chain().focus().setTextSelection({ from: dialog.anchor.from, to: dialog.anchor.to }).unsetMark('scriptLink').run()
            setDialog(undefined)
          }}>Remove link</button>}
          <button className="button primary" disabled={busy || (dialog.type === 'image' ? !file : !field.trim())}>{dialog.type === 'comment' ? 'Save comment' : 'Insert'}</button></div>
      </form>
    </Dialog>}
  </>
}
