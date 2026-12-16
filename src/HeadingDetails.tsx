import { useState } from 'react'
import { Dialog } from './dialogs'
import { sceneStatuses, statusNames, synopsisLimit, type SceneStatus } from './model'

/** A heading's synopsis and status, which show in the outline and never on the page. */
export function HeadingDetails({ heading, synopsis, status, onClose, onSave }: {
  heading: string; synopsis: string; status: SceneStatus | null;
  onClose: () => void; onSave: (synopsis: string, status: SceneStatus | null) => void;
}) {
  const [text, setText] = useState(synopsis)
  const [picked, pick] = useState(status)
  return <Dialog title="Synopsis and status" description={heading} onClose={onClose}>
    <form onSubmit={event => { event.preventDefault(); onSave(text, picked) }}>
      <label className="form-label">Synopsis<textarea autoFocus rows={5} value={text} maxLength={synopsisLimit}
        placeholder="What happens here, in a sentence or two" onChange={event => setText(event.target.value)} /></label>
      <fieldset className="status-picker"><legend>Status</legend>
        {[null, ...sceneStatuses].map(value => <label key={value ?? 'none'} className={picked === value ? 'selected' : ''}>
          <input type="radio" name="heading-status" checked={picked === value} onChange={() => pick(value)} />
          {value && <span className={`status-dot ${value}`} aria-hidden="true" />}{value ? statusNames[value] : 'None'}
        </label>)}
      </fieldset>
      <p className="panel-note">Shown in the outline only. Synopses and statuses aren’t printed.</p>
      <div className="dialog-actions"><button type="button" className="button quiet" onClick={onClose}>Cancel</button><button className="button primary">Save</button></div>
    </form>
  </Dialog>
}
