import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Clapperboard, FilePenLine, Film, Gamepad2, Mic2, Theater, Tv, X } from 'lucide-react'
import { type Draft, type Format, type Template } from './model'

export const formatIcons = { film: Film, tv: Tv, stage: Theater, podcast: Mic2, video: Clapperboard, game: Gamepad2, freeform: FilePenLine }

export function FormatIcon({ format, size = 17 }: { format: Format; size?: number }) {
  const Icon = formatIcons[format]
  return <Icon size={size} aria-hidden="true" />
}

export function Dialog({ title, description, onClose, children, wide = false }: { title: string; description?: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => { dialog?.close() }
  }, [])
  return <dialog ref={ref} className={wide ? 'dialog wide' : 'dialog'} aria-label={title} onCancel={event => { event.preventDefault(); onClose() }} onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="dialog-inner">
      <header className="dialog-header"><div><h2>{title}</h2>{description && <p>{description}</p>}</div><button className="icon-button" title="Close" aria-label="Close" onClick={onClose}><X size={20} /></button></header>
      {children}
    </div>
  </dialog>
}

export function NewDraft({ templates, preferred, onClose, onCreate }: { templates: Template[]; preferred?: Template; onClose: () => void; onCreate: (name: string, template: Template) => void }) {
  const [picked, pick] = useState(preferred ?? templates[0])
  const [name, setName] = useState('')
  return <Dialog title="New script" description="Choose a format to start with the right structure and tools." wide onClose={onClose}>
    <form onSubmit={event => { event.preventDefault(); if (name.trim()) onCreate(name.trim(), picked) }}>
      <fieldset className="template-grid"><legend>Project type</legend>
        {templates.map(template => <label key={template.id} className={`template-option ${picked.id === template.id ? 'selected' : ''}`}>
          <input type="radio" name="template" checked={picked.id === template.id} onChange={() => pick(template)} />
          <span className={`format-icon ${template.format}`}><FormatIcon format={template.format} /></span>
          <span><strong>{template.name}</strong><small>{template.description}</small></span>
        </label>)}
      </fieldset>
      <label className="form-label">Script title<input autoFocus required value={name} onChange={event => setName(event.target.value)} placeholder="Untitled script" maxLength={100} /></label>
      <div className="dialog-actions"><button type="button" className="button quiet" onClick={onClose}>Cancel</button><button className="button primary" disabled={!name.trim()}>Create script <ArrowRight size={17} /></button></div>
    </form>
  </Dialog>
}

export function RenameDraft({ draft, onClose, onSave }: { draft: Draft; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState(draft.name)
  return <Dialog title="Rename script" onClose={onClose}>
    <form onSubmit={event => { event.preventDefault(); if (name.trim()) onSave(name.trim()) }}>
      <label className="form-label">Script title<input autoFocus value={name} onChange={event => setName(event.target.value)} maxLength={100} required /></label>
      <div className="dialog-actions"><button className="button quiet" type="button" onClick={onClose}>Cancel</button><button className="button primary" disabled={!name.trim()}>Save name</button></div>
    </form>
  </Dialog>
}

export function Confirm({ title, text, action, onClose, onConfirm }: { title: string; text: string; action: string; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return <Dialog title={title} description={text} onClose={() => { if (!busy) onClose() }}>
    {error && <p className="inline-error" role="alert">{error}</p>}
    <div className="dialog-actions"><button className="button quiet" autoFocus disabled={busy} onClick={onClose}>Cancel</button><button className="button danger" disabled={busy} onClick={async () => {
      setBusy(true)
      try { await onConfirm() } catch (error) { setError(error instanceof Error ? error.message : 'Could not complete this action.') }
      finally { setBusy(false) }
    }}>{action}</button></div>
  </Dialog>
}
