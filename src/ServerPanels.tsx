import { useEffect, useState, type FormEvent } from 'react'
import { History, RotateCcw } from 'lucide-react'
import { Dialog } from './dialogs'
import { orderedTabs } from './documentTabs'
import type { Draft } from './model'
import { sync, useServer, type Version } from './sync'

const message = (error: unknown) => error instanceof Error ? error.message : 'The server had a problem.'

export function SignInForm({ onDone }: { onDone?: () => void }) {
  const { mode } = useServer()
  const [passphrase, setPassphrase] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const creating = mode === 'setup'

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (creating && passphrase !== again) { setError('The two passphrases don’t match.'); return }
    setBusy(true)
    setError('')
    try {
      await sync.signIn(passphrase)
      onDone?.()
    } catch (error) { setError(message(error)) } finally { setBusy(false) }
  }
  return <form className="sign-in" onSubmit={event => void submit(event)}>
    <input type="text" name="username" autoComplete="username" value="Scene Margin" readOnly hidden />
    <label className="form-label">Passphrase<input type="password" required minLength={creating ? 8 : undefined} maxLength={200} autoComplete={creating ? 'new-password' : 'current-password'}
      value={passphrase} onChange={event => setPassphrase(event.target.value)} /></label>
    {creating && <label className="form-label">Repeat passphrase<input type="password" required maxLength={200} autoComplete="new-password" value={again} onChange={event => setAgain(event.target.value)} /></label>}
    <button className="button primary" disabled={busy}>{busy ? 'One moment…' : creating ? 'Set passphrase' : 'Sign in'}</button>
    {error && <p className="inline-error" role="alert">{error}</p>}
  </form>
}

const signInText = {
  setup: { title: 'Save scripts on the server', text: 'Choose a passphrase of at least 8 characters. You’ll enter it once on each device. Until then, scripts stay in this browser.' },
  'signed-out': { title: 'Sign in to sync', text: 'Scripts are being saved in this browser only.' },
}

export function ServerCard() {
  const { mode } = useServer()
  if (mode !== 'setup' && mode !== 'signed-out') return null
  return <section className="server-card" aria-label={signInText[mode].title}><div><h2>{signInText[mode].title}</h2><p>{signInText[mode].text}</p></div><SignInForm /></section>
}

export function SignInDialog({ onClose }: { onClose: () => void }) {
  const { mode } = useServer()
  const text = signInText[mode === 'setup' ? 'setup' : 'signed-out']
  return <Dialog title={text.title} description={text.text} onClose={onClose}><SignInForm onDone={onClose} /></Dialog>
}

export function Trash() {
  const { mode, trash } = useServer()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
  if (mode !== 'ready' || !trash.length) return null
  return <details className="library-trash"><summary>Trash ({trash.length})</summary>
    <p>Scripts are removed for good 30 days after they’re deleted.</p>
    {error && <p className="inline-error" role="alert">{error}</p>}
    <ul className="library-rows">{trash.map(item => <li key={item.id}><span className="library-doc-name"><strong>{item.name}</strong><small>Deleted {dates.format(item.deleted)}</small></span>
      <button className="button quiet compact" disabled={busy} aria-label={`Restore ${item.name}`} onClick={async () => {
        setBusy(true)
        setError('')
        try { await sync.restoreFromTrash(item.id) } catch (error) { setError(message(error)) } finally { setBusy(false) }
      }}><RotateCcw size={14} /> Restore</button></li>)}</ul>
  </details>
}

function VersionPreview({ draft, version, title, onClose }: { draft: Draft; version: Version; title: string; onClose: () => void }) {
  const [old, setOld] = useState<Draft>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let current = true
    sync.version(version.id).then(result => { if (current) setOld(result) }, error => { if (current) setError(message(error)) })
    return () => { current = false }
  }, [version.id])
  return <Dialog title={title} description={old?.name} wide onClose={() => { if (!busy) onClose() }}>
    {error && <p className="inline-error" role="alert">{error}</p>}
    <div className={`version-preview format-${draft.template.format}`} tabIndex={0} role="region" aria-label="Version text">
      {!old && !error && <p role="status">Opening version…</p>}
      {old && orderedTabs(old.tabs).map(({ tab }) => <section key={tab.id}>{old.tabs.length > 1 && <h3>{tab.name}</h3>}
        <div className="script-content">{tab.blocks.map((block, index) => block.image ? <p key={index}>[Image{block.image.alt ? `: ${block.image.alt}` : ''}]</p>
          : block.table ? <table key={index} className="script-table"><tbody>{block.table.rows.map((cells, row) => <tr key={row}>{cells.map((cell, column) =>
            <td key={column} className="script-cell" colSpan={cell.colspan} rowSpan={cell.rowspan}>{cell.blocks.map((item, line) => <div key={line} className="script-block" data-script-block={item.kind}>{item.text || ' '}</div>)}</td>)}</tr>)}</tbody></table>
          : block.dual ? <div key={index} className="dual-dialogue">{block.dual.map((side, column) => <div key={column} className="dual-side">{side.map((item, line) =>
            <div key={line} className="script-block" data-script-block={item.kind}>{item.text || ' '}</div>)}</div>)}</div>
          : <div key={index} className="script-block" data-script-block={block.kind}>{block.text || ' '}</div>)}</div></section>)}
    </div>
    <div className="dialog-actions"><button className="button quiet" disabled={busy} onClick={onClose}>Close</button>
      <button className="button primary" disabled={!old || busy} onClick={async () => {
        setBusy(true)
        setError('')
        try {
          await sync.restoreVersion(draft.id, version.id)
          onClose()
        } catch (error) { setError(message(error)); setBusy(false) }
      }}>Restore this version</button></div>
  </Dialog>
}

export function HistoryPanel({ draft }: { draft: Draft }) {
  const { mode, synced } = useServer()
  const [versions, setVersions] = useState<Version[]>()
  const [label, setLabel] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<Version>()
  const [reload, setReload] = useState(0)
  const revision = synced[draft.id]
  const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

  useEffect(() => {
    if (mode !== 'ready' || !revision) return
    let current = true
    sync.versions(draft.id).then(items => { if (current) { setVersions(items); setError('') } }, error => { if (current) setError(message(error)) })
    return () => { current = false }
  }, [mode, draft.id, revision, reload])

  if (mode !== 'ready') return <p className="outline-empty">{mode === 'offline' ? 'The server is offline. Earlier versions will be back when it is.' : 'Earlier versions are kept once scripts are saved on the server.'}</p>
  return <div className="tools-body history-panel">
    <form onSubmit={async event => {
      event.preventDefault()
      if (!label.trim()) return
      setBusy(true)
      setError('')
      try {
        await sync.nameVersion(draft.id, label.trim())
        setLabel('')
        setReload(count => count + 1)
      } catch (error) { setError(message(error)) } finally { setBusy(false) }
    }}><label className="form-label">Name the current version<input value={label} maxLength={80} placeholder="First draft" onChange={event => setLabel(event.target.value)} /></label>
      <button className="button quiet compact" disabled={busy || !label.trim()}>Save version</button></form>
    {error && <p className="inline-error" role="alert">{error}</p>}
    {versions?.length ? <ul className="version-list">{versions.map(version => <li key={version.id}><button onClick={() => setPreview(version)}><History size={15} />
      <span><strong>{version.label ?? dates.format(version.saved)}</strong><small>{version.label ? dates.format(version.saved) : 'Automatic'}</small></span></button></li>)}</ul>
      : versions && <p className="panel-note">A version is kept about every 10 minutes while you write.</p>}
    {preview && <VersionPreview draft={draft} version={preview} title={preview.label ?? dates.format(preview.saved)} onClose={() => setPreview(undefined)} />}
  </div>
}
