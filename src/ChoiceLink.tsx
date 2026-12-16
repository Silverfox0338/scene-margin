import { useState } from 'react'
import { Dialog } from './dialogs'

export type SceneOption = { index: number; title: string; id: string | null }

/** Picks the scene a choice leads to, from the scene headings in its tab. */
export function ChoiceLinkDialog({ choice, scenes, current, linked, onClose, onSave }: {
  /** The choice's own text. */
  choice: string; scenes: SceneOption[];
  /** The block index of the scene the choice leads to now, if any. */
  current: number | null;
  /** Whether the choice has a link, even one to a scene that is gone. */
  linked: boolean; onClose: () => void;
  /** Saves the block index of the chosen scene, or null to lead nowhere. */
  onSave: (scene: number | null) => void;
}) {
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<number | null>(current)
  const shown = scenes.filter(scene => scene.title.toUpperCase().includes(query.trim().toUpperCase()))
  return <Dialog title="Choice leads to" description={choice.trim() || 'Empty choice'} onClose={onClose}>
    <form onSubmit={event => { event.preventDefault(); if (picked !== null) onSave(picked) }}>
      <label className="form-label">Find a scene<input autoFocus type="search" value={query} spellCheck={false} onChange={event => setQuery(event.target.value)} /></label>
      {shown.length ? <fieldset className="scene-choices"><legend className="sr-only">Scenes</legend>
        {shown.map(scene => <label key={scene.index} className={picked === scene.index ? 'selected' : undefined}>
          <input type="radio" name="choice-target" checked={picked === scene.index} onChange={() => setPicked(scene.index)} />{scene.title}</label>)}
      </fieldset> : <p className="panel-note">{scenes.length ? 'No scene matches.' : 'This tab has no scene headings yet.'}</p>}
      <p className="panel-note">{linked && current === null ? 'The scene this choice led to is gone. Pick another, or remove the link.' : 'Renaming or moving the scene keeps the link.'}</p>
      <div className="dialog-actions">
        {linked && <button className="button quiet" type="button" onClick={() => onSave(null)}>Remove link</button>}
        <button className="button quiet" type="button" onClick={onClose}>Cancel</button>
        <button className="button primary" disabled={picked === null || picked === current}>Link scene</button>
      </div>
    </form>
  </Dialog>
}
