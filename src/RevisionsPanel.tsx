import { Lock, Plus, Printer } from 'lucide-react'
import type { Revisions, RevisionSet, TabLocks } from './model'
import { revisionColors, revisionLimit } from './revisions'

/** Revision sets, revision mode and locking, in the writing tools panel. */
export function RevisionsPanel({ revisions, locks, tabName, scenes, onRevisions, onNew, onLockScenes, onLockPages, onClear, onPrint }: {
  revisions?: Revisions; locks?: TabLocks; tabName?: string;
  /** Whether this tab's format has scene headings that can be numbered. */
  scenes: boolean;
  onRevisions: (next: Revisions) => void; onNew: () => void; onLockScenes: (locked: boolean) => void; onLockPages: (locked: boolean) => void;
  onClear: () => void; onPrint: () => void;
}) {
  const sets = revisions?.sets ?? []
  const current = sets.find(set => set.id === revisions?.current)
  const change = (id: string, changes: Partial<RevisionSet>) => revisions && onRevisions({ ...revisions, sets: sets.map(set => set.id === id ? { ...set, ...changes } : set) })
  const where = tabName ? ` in ${tabName}` : ''

  return <div className="tools-body revisions-panel">
    <section><h3>Revision mode</h3>
      <label className="check-row"><input type="checkbox" checked={!!revisions?.marking && !!current} disabled={!current}
        onChange={event => revisions && onRevisions({ ...revisions, marking: event.target.checked })} /> Mark changes{current ? ` with ${current.name}` : ''}</label>
      <p className="panel-note">{current ? 'New and changed lines get an asterisk in the right margin. Pages with changes print on the color of their latest revision.' : 'Start a revision to mark what changes from here on.'}</p>
    </section>
    <section><div className="section-heading"><h3>Revisions</h3>
      <button className="button quiet compact" disabled={sets.length >= revisionLimit} onClick={onNew}><Plus size={14} /> New revision</button></div>
      {sets.length ? <ol className="revision-sets">{sets.map(set => <li key={set.id} className={set.id === current?.id ? 'current' : ''}>
        <span className="revision-swatch" style={{ background: set.color }} aria-hidden="true" />
        <div className="revision-fields">
          <label className="sr-only" htmlFor={`name-${set.id}`}>Revision name</label>
          <input id={`name-${set.id}`} value={set.name} maxLength={60} onChange={event => change(set.id, { name: event.target.value })}
            onBlur={event => { if (!event.target.value.trim()) change(set.id, { name: 'Revision' }) }} />
          <div className="revision-details">
            <label><span className="sr-only">Paper color of {set.name}</span><select value={set.color} onChange={event => change(set.id, { color: event.target.value })}>
              {revisionColors.map(item => <option key={item.color} value={item.color}>{item.name}</option>)}
              {!revisionColors.some(item => item.color === set.color) && <option value={set.color}>Custom</option>}
            </select></label>
            <label><span className="sr-only">Date of {set.name}</span><input type="date" value={set.date} required
              onChange={event => { if (event.target.value) change(set.id, { date: event.target.value }) }} /></label>
          </div>
        </div>
        <button className="button quiet compact" aria-pressed={set.id === current?.id} aria-label={`Mark changes with ${set.name}`}
          onClick={() => revisions && onRevisions({ ...revisions, current: set.id })}>{set.id === current?.id ? 'Current' : 'Use'}</button>
      </li>)}</ol> : <p className="panel-note">No revisions yet. The script as it is now counts as the white draft.</p>}
      {sets.length > 0 && <div className="page-actions">
        <button className="button quiet compact" onClick={onPrint}><Printer size={14} /> Print {current?.name ?? 'revised'} pages</button>
        <button className="button quiet compact" onClick={onClear}>Clear revision marks</button>
      </div>}
    </section>
    <section><h3><Lock size={14} /> Locking{where}</h3>
      {scenes && <label className="check-row"><input type="checkbox" checked={!!locks?.scenes} onChange={event => onLockScenes(event.target.checked)} /> Lock scene numbers</label>}
      <label className="check-row"><input type="checkbox" checked={!!locks?.pages} onChange={event => onLockPages(event.target.checked)} /> Lock pages</label>
      <p className="panel-note">{scenes ? 'Locked scenes keep their numbers: new scenes take letters, such as 12A, and a deleted scene stays in place as OMITTED. ' : ''}
        Locked pages keep their numbers: a page that grows runs onto A pages, such as 12A, and a page whose opening lines are deleted joins the page before it, such as 12-13.</p>
    </section>
  </div>
}
