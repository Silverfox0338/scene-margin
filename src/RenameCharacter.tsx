import { useMemo, useState } from 'react'
import type { Node as PMNode } from '@tiptap/pm/model'
import { listCharacters, renameCounts } from './characters'
import { Dialog } from './dialogs'

const count = (value: number, word: string) => `${value} ${value === 1 ? word : word + 's'}`

/** Renames a character in every tab: their cues, and if wanted, the name wherever else it's written. */
export function RenameCharacter({ docs, initial, onClose, onRename }: {
  /** Every tab's text, open tabs as they are on screen. */
  docs: PMNode[];
  /** The character at the cursor, if any. */
  initial?: string;
  onClose: () => void; onRename: (from: string, to: string, mentions: boolean) => void;
}) {
  const characters = useMemo(() => listCharacters(docs), [docs])
  const [from, setFrom] = useState(() => characters.find(item => item.name === initial)?.name ?? characters[0]?.name ?? '')
  const [to, setTo] = useState('')
  const [mentions, setMentions] = useState(true)
  const counts = useMemo(() => renameCounts(docs, from, to, mentions), [docs, from, to, mentions])
  const name = to.trim()
  const same = name.toUpperCase() === from
  const taken = !same && characters.some(item => item.name === name.toUpperCase())
  const ready = !!from && !!name && !same && counts.cues + counts.mentions > 0

  if (!characters.length) return <Dialog title="Rename character" description="Nobody speaks in this project yet. Characters appear here once they have a cue." onClose={onClose}>
    <div className="dialog-actions"><button className="button primary" autoFocus onClick={onClose}>Close</button></div>
  </Dialog>

  return <Dialog title="Rename character" description="Changes a character’s name in every tab of this project." onClose={onClose}>
    <form onSubmit={event => { event.preventDefault(); if (ready) onRename(from, name, mentions) }}>
      <label className="form-label">Character<select value={from} onChange={event => setFrom(event.target.value)}>
        {characters.map(item => <option key={item.name} value={item.name}>{item.name} ({count(item.cues, 'cue')})</option>)}
      </select></label>
      <label className="form-label">New name<input autoFocus value={to} maxLength={60} spellCheck={false} aria-describedby="rename-character-note" onChange={event => setTo(event.target.value)} /></label>
      <label className="check-row"><input type="checkbox" checked={mentions} onChange={event => setMentions(event.target.checked)} /> Also rename where the name is written in action, dialogue and headings</label>
      <p className="panel-note" id="rename-character-note" role={taken ? 'alert' : 'status'}>
        {taken ? `${name.toUpperCase()} already has cues. Renaming joins the two characters.`
          : `Changes ${count(counts.cues, 'cue')}${mentions ? ` and ${count(counts.mentions, 'mention')}` : ''} in ${count(counts.tabs, 'tab')}. Extensions such as (V.O.) stay, and capitals follow each place the name is written.`}
      </p>
      <p className="panel-note">Undo reverses the change only in tabs open on screen.</p>
      <div className="dialog-actions">
        <button className="button quiet" type="button" onClick={onClose}>Cancel</button>
        <button className="button primary" disabled={!ready}>Rename</button>
      </div>
    </form>
  </Dialog>
}
