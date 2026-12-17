import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import { ArrowDown, ArrowUp, Columns2, Copy, FileText, FolderInput, LayoutTemplate, MoreHorizontal, NotebookPen, Pencil, Plus, Trash2, TriangleAlert, Unlink, X } from 'lucide-react'
import { pathReport } from './paths'
import { logicProblems } from './variables'
import { Confirm, Dialog, FormatIcon } from './dialogs'
import { changeTabOrder, createTab, moveTargets, orderedTabs, tabDepthLimit, tabLimit } from './documentTabs'
import { currentOutline } from './editor'
import { convertBlocks, newId, type Block, outlineKinds, statusNames, tabTemplate, templates, type DocumentTab, type Draft, type Format } from './model'
import { EditorMenu } from './EditorMenu'
import { sceneLabels } from './sceneNumbers'
import { dropTarget, movesSomewhere, stepTarget } from './sceneMove'

type DialogAction = { type: 'rename' | 'move' | 'delete' | 'format'; tab: DocumentTab }

export function DocumentSidebar({ draft, tab, beside, index = 0, onSelect, onOpenBeside, onChange, onJump, onClose, onMove, onDetails }: {
  draft: Draft; tab: DocumentTab; beside?: DocumentTab; index?: number; onSelect: (id: string) => void; onOpenBeside: (id: string) => void;
  /** replaced gives new text for tabs whose text the change rewrites. */
  onChange: (tabs: DocumentTab[], replaced?: Record<string, Block[]>) => void; onJump: (index: number) => void; onClose: () => void;
  /** Moves the part of the script that starts at a heading so it begins at the target block. Returns where it landed. */
  onMove: (heading: number, target: number, keyboard: boolean) => number | undefined;
  /** Opens the synopsis and status of the heading at this block. */
  onDetails: (heading: number) => void;
}) {
  const [dialog, setDialog] = useState<DialogAction>()
  const [value, setValue] = useState('')
  const { tabs } = draft
  const hierarchy = orderedTabs(tabs)
  const atLimit = tabs.length >= tabLimit
  const outline = tab.blocks.flatMap((block, index) => outlineKinds.includes(block.kind) && block.text.trim() ? [{ ...block, index }] : [])
  const active = currentOutline(tab.blocks, index)
  // With scene numbers on, scenes show the number the page shows and other headings none.
  const labels = draft.sceneNumbers ? sceneLabels(tab.blocks) : undefined
  // Scripts with choices show which scenes nothing leads to, and which have choices that lead to a scene that is gone.
  const branches = tabTemplate(draft, tab).kinds.includes('choice')
    ? pathReport(tab.blocks, draft.tabs.flatMap(item => item.id === tab.id ? tab.blocks : item.blocks), draft.variables) : undefined
  // How many choices in each scene can never show.
  const impossible = new Map<number, number>()
  for (const index of branches?.impossible.keys() ?? []) {
    let scene = index
    while (scene >= 0 && tab.blocks[scene].kind !== 'scene') scene--
    if (scene >= 0) impossible.set(scene, (impossible.get(scene) ?? 0) + 1)
  }
  const logic = branches ? logicProblems(tab.blocks, draft.variables) : undefined
  const closeDialog = () => setDialog(undefined)
  // The heading being dragged, and the block it would land before.
  const [dragging, setDragging] = useState<number>()
  const [landing, setLanding] = useState<number>()
  const [announcement, setAnnouncement] = useState('')
  const refocus = useRef<number | undefined>(undefined)
  const outlineList = useRef<HTMLOListElement>(null)

  useEffect(() => {
    if (refocus.current === undefined) return
    outlineList.current?.querySelector<HTMLButtonElement>(`[data-heading="${refocus.current}"]`)?.focus()
    refocus.current = undefined
  })

  function move(heading: number, target: number, keyboard = false) {
    const text = tab.blocks[heading]?.text ?? ''
    const moved = onMove(heading, target, keyboard)
    if (moved === undefined) return
    if (keyboard) refocus.current = moved
    setAnnouncement(`Moved ${text}.`)
  }

  function endDrag() {
    setDragging(undefined)
    setLanding(undefined)
  }

  function dragOver(event: DragEvent<HTMLLIElement>, onto: number) {
    if (dragging === undefined) return
    const box = event.currentTarget.getBoundingClientRect()
    const target = dropTarget(tab.blocks, dragging, onto, event.clientY > box.top + box.height / 2)
    event.preventDefault()
    const useful = movesSomewhere(tab.blocks, dragging, target)
    event.dataTransfer.dropEffect = useful ? 'move' : 'none'
    setLanding(useful ? target : undefined)
  }

  function stepKey(event: KeyboardEvent<HTMLButtonElement>, heading: number) {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
    event.preventDefault()
    const target = stepTarget(tab.blocks, heading, event.key === 'ArrowUp' ? -1 : 1)
    if (target !== undefined) move(heading, target, true)
  }

  function add(parentId: string | null) {
    const next = createTab(tabs, draft.template, parentId)
    onChange([...tabs, next])
    onSelect(next.id)
  }

  function duplicate(item: DocumentTab) {
    const next = { ...item, id: newId(), name: `${item.name.slice(0, 93)} (copy)` }
    onChange(tabs.flatMap(tab => tab.id === item.id ? [tab, next] : [tab]))
    onSelect(next.id)
  }

  /** Writes the tab in another format, turning each element into its nearest match there. */
  function changeFormat(item: DocumentTab, format: Format) {
    const own = format === draft.template.format ? undefined : format
    const { format: _old, ...rest } = item
    const next = { ...rest, ...(own ? { format: own } : {}) }
    const blocks = convertBlocks(item.blocks, tabTemplate(draft, next).kinds)
    onChange(tabs.map(tab => tab.id === item.id ? { ...next, blocks } : tab), { [item.id]: blocks })
    closeDialog()
  }

  function remove(item: DocumentTab) {
    const removed = new Set([item.id, ...orderedTabs(tabs, item.id).map(child => child.tab.id)])
    const remaining = tabs.filter(tab => !removed.has(tab.id))
    if (!remaining.length) return
    onChange(remaining)
    if (removed.has(tab.id)) onSelect(orderedTabs(remaining)[0].tab.id)
    closeDialog()
  }

  function show(type: DialogAction['type'], tab: DocumentTab) {
    setValue(type === 'rename' ? tab.name : type === 'format' ? tabTemplate(draft, tab).format : tab.parentId ?? '')
    setDialog({ type, tab })
  }

  return <aside className="outline-panel" aria-label="Script outline">
    <div className="panel-heading"><h2>Tabs</h2><div className="panel-actions">
      <button className="icon-button" aria-label="Add tab" title="Add tab" disabled={atLimit} onClick={() => add(null)}><Plus size={18} /></button>
      <button className="icon-button drawer-close" aria-label="Close tabs and outline" onClick={onClose}><X size={17} /></button>
    </div></div>
    <nav className="document-tabs" aria-label="Document tabs"><ol>{hierarchy.map(({ tab: item, depth }) => {
      const siblings = tabs.filter(tab => tab.parentId === item.parentId)
      const siblingIndex = siblings.findIndex(tab => tab.id === item.id)
      const canDelete = orderedTabs(tabs, item.id).length + 1 < tabs.length
      const targets = moveTargets(tabs, item)
      const selected = item.id === tab.id
      const parent = tabs.find(parent => parent.id === item.parentId)
      const own = tabTemplate(draft, item)
      const ownFormat = own !== draft.template ? own : undefined
      return <li key={item.id} className={`tab-row ${selected ? 'selected' : item.id === beside?.id ? 'beside' : ''}`} style={{ paddingInlineStart: (depth - 1) * 13 }}
        onContextMenu={event => {
          // Right-clicking a tab opens its options, as the ... button does.
          event.preventDefault()
          event.currentTarget.querySelector<HTMLButtonElement>('.tab-options > .menu-trigger')?.click()
        }}>
        <button className="tab-select" aria-current={selected ? 'true' : undefined} aria-description={[parent ? `Subtab of ${parent.name}` : '', ownFormat ? `${ownFormat.name} format` : ''].filter(Boolean).join('. ') || undefined}
          title={ownFormat ? `${item.name} (${ownFormat.name})` : item.name} onClick={() => onSelect(item.id)}>
          {ownFormat ? <FormatIcon format={ownFormat.format} size={15} /> : <FileText size={15} />}<span>{item.name}</span></button>
        <EditorMenu label={`Options for ${item.name}`} extraClass="tab-options" floating icon={<MoreHorizontal size={17} />} iconOnly items={[
          { label: 'Open side by side', icon: <Columns2 size={15} />, disabled: selected || item.id === beside?.id, run: () => onOpenBeside(item.id) },
          { label: 'Rename tab', icon: <Pencil size={15} />, run: () => show('rename', item) },
          { label: 'Format…', icon: <LayoutTemplate size={15} />, run: () => show('format', item) },
          { label: 'Add subtab', icon: <Plus size={15} />, disabled: atLimit || depth >= tabDepthLimit, run: () => add(item.id) },
          { label: 'Duplicate tab', icon: <Copy size={15} />, disabled: atLimit, run: () => duplicate(item) },
          { label: 'Move up', icon: <ArrowUp size={15} />, disabled: siblingIndex === 0, run: () => onChange(changeTabOrder(tabs, item, -1)) },
          { label: 'Move down', icon: <ArrowDown size={15} />, disabled: siblingIndex === siblings.length - 1, run: () => onChange(changeTabOrder(tabs, item, 1)) },
          { label: 'Move to…', icon: <FolderInput size={15} />, disabled: !item.parentId && !targets.length, run: () => show('move', item) },
          { label: 'Delete tab', icon: <Trash2 size={15} />, disabled: !canDelete, run: () => show('delete', item) },
        ]} />
      </li>
    })}</ol></nav>
    <section className="outline" aria-label="Script headings">
      <h3>Outline</h3>
      {outline.length ? <ol ref={outlineList} className={dragging === undefined ? '' : 'dragging'}>{outline.map((item, order) => <li key={item.index}
        className={[item.index === dragging ? 'drag-source' : '', item.index === landing ? 'drop-before' : '', order === outline.length - 1 && landing === tab.blocks.length ? 'drop-after' : ''].filter(Boolean).join(' ') || undefined}
        onDragOver={event => dragOver(event, item.index)}
        onDrop={event => { event.preventDefault(); if (dragging !== undefined && landing !== undefined) move(dragging, landing); endDrag() }}>
        <button className={item.index === active ? 'active' : ''} aria-current={item.index === active ? 'location' : undefined} onClick={() => onJump(item.index)}
          title={`${item.text}\nDrag to move, or press Alt+Up or Alt+Down.`} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" data-heading={item.index}
          draggable onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', item.text); setDragging(item.index) }} onDragEnd={endDrag}
          onKeyDown={event => stepKey(event, item.index)}>
          <span className="outline-order">{labels ? labels.get(item.index) ?? '' : order + 1}</span>
          <span className="outline-text"><span>{item.status && <span className={`status-dot ${item.status}`} title={statusNames[item.status]}><span className="sr-only">{statusNames[item.status]}: </span></span>}{item.text}</span>
            {item.synopsis && <small className="outline-synopsis">{item.synopsis}</small>}
            {branches?.unreachable.has(item.index) && <small className="outline-warning" title="No choice or scene before it leads here."><Unlink size={12} aria-hidden="true" />Nothing leads here</small>}
            {branches?.broken.has(item.index) && <small className="outline-warning broken" title="Use Format, Choice leads to, on the choice to pick another scene.">
              <TriangleAlert size={12} aria-hidden="true" />{branches.broken.get(item.index) === 1 ? 'A choice leads to a missing scene' : `${branches.broken.get(item.index)} choices lead to missing scenes`}</small>}
            {branches?.stuck.has(item.index) && <small className="outline-warning broken" title="Every choice here has a condition that can never hold.">
              <TriangleAlert size={12} aria-hidden="true" />No choice here can ever show</small>}
            {impossible.has(item.index) && !branches?.stuck.has(item.index) && <small className="outline-warning" title="Its condition can never hold with the values its variables can have. Rest the pointer on the condition to see why.">
              <TriangleAlert size={12} aria-hidden="true" />{impossible.get(item.index) === 1 ? 'A choice can never show' : `${impossible.get(item.index)} choices can never show`}</small>}
            {logic?.has(item.index) && <small className="outline-warning broken" title="Rest the pointer on an underlined condition or change to see what’s wrong.">
              <TriangleAlert size={12} aria-hidden="true" />{logic.get(item.index) === 1 ? 'A condition or change has a problem' : `${logic.get(item.index)} conditions or changes have problems`}</small>}</span>
        </button>
        <button className="icon-button outline-details" aria-label={`Synopsis and status for ${item.text}`} title="Synopsis and status" onClick={() => onDetails(item.index)}><NotebookPen size={14} /></button>
      </li>)}</ol> : <p className="outline-empty">Script headings appear here.</p>}
      <p className="sr-only" role="status">{announcement}</p>
    </section>

    {dialog?.type === 'rename' && <Dialog title="Rename tab" onClose={closeDialog}>
      <form onSubmit={event => {
        event.preventDefault()
        if (!value.trim()) return
        onChange(tabs.map(item => item.id === dialog.tab.id ? { ...item, name: value.trim() } : item))
        closeDialog()
      }}>
        <label className="form-label">Tab name<input autoFocus value={value} maxLength={100} onChange={event => setValue(event.target.value)} /></label>
        <div className="dialog-actions"><button type="button" className="button quiet" onClick={closeDialog}>Cancel</button><button className="button primary" disabled={!value.trim()}>Save name</button></div>
      </form>
    </Dialog>}
    {dialog?.type === 'move' && <Dialog title="Move tab" onClose={closeDialog}>
      <form onSubmit={event => {
        event.preventDefault()
        onChange([...tabs.filter(item => item.id !== dialog.tab.id), { ...dialog.tab, parentId: value || null }])
        closeDialog()
      }}>
        <label className="form-label">Destination<select autoFocus value={value} onChange={event => setValue(event.target.value)}><option value="">Top level</option>
          {moveTargets(tabs, dialog.tab).map(({ tab, depth }) => <option key={tab.id} value={tab.id}>{'↳ '.repeat(depth - 1)}{tab.name}</option>)}
        </select></label>
        <div className="dialog-actions"><button type="button" className="button quiet" onClick={closeDialog}>Cancel</button><button className="button primary" disabled={value === (dialog.tab.parentId ?? '')}>Move tab</button></div>
      </form>
    </Dialog>}
    {dialog?.type === 'format' && <Dialog title={`Format for “${dialog.tab.name}”`} description="Only this tab changes. Each element becomes its nearest match in the new format, such as Character to Speaker." wide onClose={closeDialog}>
      <form onSubmit={event => { event.preventDefault(); changeFormat(dialog.tab, value as Format) }}>
        <fieldset className="template-grid"><legend>Format</legend>
          {templates.map(template => <label key={template.id} className={`template-option ${value === template.format ? 'selected' : ''}`}>
            <input type="radio" name="tab-format" checked={value === template.format} onChange={() => setValue(template.format)} />
            <span className={`format-icon ${template.format}`}><FormatIcon format={template.format} /></span>
            <span><strong>{template.name}{template.format === draft.template.format ? ' (project format)' : ''}</strong><small>{template.description}</small></span>
          </label>)}
        </fieldset>
        <div className="dialog-actions"><button type="button" className="button quiet" onClick={closeDialog}>Cancel</button>
          <button className="button primary" disabled={value === tabTemplate(draft, dialog.tab).format}>Change format</button></div>
      </form>
    </Dialog>}
    {dialog?.type === 'delete' && <Confirm title="Delete tab?" text={tabs.some(item => item.parentId === dialog.tab.id)
      ? `“${dialog.tab.name}” and all its subtabs will be deleted.` : `“${dialog.tab.name}” will be deleted from this project.`}
      action="Delete tab" onClose={closeDialog} onConfirm={async () => remove(dialog.tab)} />}
  </aside>
}
