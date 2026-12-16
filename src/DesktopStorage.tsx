import { useState } from 'react'
import { FolderOpen, FolderSync, HardDrive, Server } from 'lucide-react'
import { Dialog } from './dialogs'

type Mode = 'offline' | 'server'

const choices: { mode: Mode; name: string; text: string; Icon: typeof HardDrive }[] = [
  { mode: 'offline', name: 'Offline (recommended)', Icon: HardDrive, text: 'Best when you write on your own. Nothing runs in the background.' },
  { mode: 'server', name: 'Local server', Icon: Server, text: 'Also keeps version history, a 30-day trash and daily snapshots.' },
]

/** The desktop app's storage settings, which a browser tab doesn't have: how it runs and where scripts are saved. */
export function DesktopStorage({ onClose }: { onClose: () => void }) {
  const desktop = window.sceneMarginDesktop!
  const [mode, setMode] = useState<Mode>(desktop.mode)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function act(action: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try { await action() } catch (error) { setError(error instanceof Error ? error.message : 'That didn’t work.') }
    finally { setBusy(false) }
  }

  const changed = mode !== desktop.mode
  return <Dialog title="Storage" description="Either way, every script is saved as a file in your scripts folder." wide onClose={() => { if (!busy) onClose() }}>
    <fieldset className="template-grid" disabled={busy}><legend>Mode</legend>
      {choices.map(({ mode: value, name, text, Icon }) => <label key={value} className={`template-option ${mode === value ? 'selected' : ''}`}>
        <input type="radio" name="desktop-mode" checked={mode === value} onChange={() => setMode(value)} />
        <span className="format-icon"><Icon size={17} aria-hidden="true" /></span>
        <span><strong>{name}</strong><small>{text}</small></span>
      </label>)}
    </fieldset>
    <div className="form-label desktop-folder">Scripts folder
      <code>{desktop.folder}</code>
      <div className="desktop-folder-actions">
        <button className="button quiet" disabled={busy} onClick={() => void act(desktop.showFolder)}><FolderOpen size={15} /> Show folder</button>
        <button className="button quiet" disabled={busy} onClick={() => void act(desktop.changeFolder)}><FolderSync size={15} /> Change folder…</button>
      </div>
    </div>
    {error && <p className="inline-error" role="alert">{error}</p>}
    <div className="dialog-actions">
      {changed && <span className="desktop-restart-note">Scene Margin restarts to switch.</span>}
      <button className="button quiet" disabled={busy} onClick={onClose}>{changed ? 'Cancel' : 'Close'}</button>
      {changed && <button className="button primary" disabled={busy} onClick={() => void act(() => desktop.setMode(mode))}>Restart in {mode === 'offline' ? 'Offline' : 'Local server'} mode</button>}
    </div>
  </Dialog>
}
