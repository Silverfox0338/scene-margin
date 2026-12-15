import { useState } from 'react'
import { Dialog } from './dialogs'
import { cleanSceneNumber } from './sceneNumbers'

/** Sets the number of one scene heading. Any number other scenes don't already have is allowed, such as 12A. */
export function SceneNumberDialog({ heading, label, fixed, others, onClose, onSave }: {
  heading: string; label: string; fixed: boolean;
  /** The labels of the other scenes in the tab. */
  others: string[];
  onClose: () => void; onSave: (number: string | null) => void;
}) {
  const [value, setValue] = useState(label)
  const number = cleanSceneNumber(value)
  const error = !value.trim() ? '' : !number ? 'Use up to 8 letters, digits, dots or hyphens, starting with a letter or digit.'
    : others.includes(number) ? `Another scene is already ${number}.` : ''
  return <Dialog title="Scene number" description={heading} onClose={onClose}>
    <form onSubmit={event => { event.preventDefault(); if (number && !error) onSave(number) }}>
      <label className="form-label">Number<input autoFocus value={value} maxLength={8} spellCheck={false} aria-invalid={!!error}
        aria-describedby="scene-number-note" onFocus={event => event.target.select()} onChange={event => setValue(event.target.value)} /></label>
      <p className="panel-note" id="scene-number-note" role={error ? 'alert' : undefined}>{error || (fixed
        ? 'This number stays put when scenes are added or removed around it.'
        : 'Scenes number themselves until you fix one. A fixed number stays put, and scenes added before it take letters, such as 12A.')}</p>
      <div className="dialog-actions">
        {fixed && <button className="button quiet" type="button" onClick={() => onSave(null)}>Number automatically</button>}
        <button className="button quiet" type="button" onClick={onClose}>Cancel</button>
        <button className="button primary" disabled={!number || !!error}>Save number</button>
      </div>
    </form>
  </Dialog>
}
