import { useRef, useState, type ChangeEvent } from 'react'
import { ArrowDownToLine, Copy, FilePenLine, FolderOpen, MoreHorizontal, Moon, Pencil, Plus, Search, Sun, SunMoon, Trash2, Upload } from 'lucide-react'
import { setAppearance, themeLabels, themes, useAppearance } from './appearance'
import { FormatIcon } from './dialogs'
import { AboutDialog } from './About'
import { DesktopStorage } from './DesktopStorage'
import { EditorMenu } from './EditorMenu'
import { ServerCard, Trash } from './ServerPanels'
import { sync, useServer } from './sync'
import { templates, type Draft, type Template } from './model'
import type { Importer } from './plugins'

export function Brand() {
  return <a className="page-brand" href="#/" aria-label="Scene Margin home"><FilePenLine size={20} strokeWidth={1.7} /><span>Scene Margin</span></a>
}

export function ThemeMenu() {
  const { theme } = useAppearance()
  const Icon = theme === 'light' ? Sun : theme === 'dark' ? Moon : SunMoon
  return <EditorMenu label="Theme" icon={<Icon size={16} />} iconOnly items={themes.map(item => ({ label: themeLabels[item], checked: item === theme, run: () => setAppearance({ theme: item }) }))} />
}

type LibraryProps = {
  drafts: Draft[]; onNew: (template?: Template) => void; onOpen: (draft: Draft) => void;
  onRename: (draft: Draft) => void; onDuplicate: (draft: Draft) => void; onDelete: (draft: Draft) => void;
  onImport: (file: File) => Promise<void>; onBackup: (draft: Draft) => void; onPlugins: () => void;
  /** File types that plugins can open. */
  importers: Importer[];
}

export function Library({ drafts, onNew, onOpen, onRename, onDuplicate, onDelete, onImport, onBackup, onPlugins, importers }: LibraryProps) {
  const { mode } = useServer()
  const backupInput = useRef<HTMLInputElement>(null)
  const wordInput = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('recent')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [about, setAbout] = useState(false)
  const [storage, setStorage] = useState(false)
  const projects = drafts.filter(draft => [draft.name, draft.template.name].some(value => value.toLowerCase().includes(query.trim().toLowerCase())))
    .sort((a, b) => sort === 'recent' ? b.updatedAt - a.updatedAt || a.name.localeCompare(b.name) : a.name.localeCompare(b.name))
  const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setBusy(true)
    setError('')
    try { await onImport(file) } catch (error) { setError(error instanceof Error ? error.message : 'Could not open this file.') }
    finally { setBusy(false) }
  }

  return <div className="site-page library-page">
    <header className="site-header"><div className="site-bound site-nav"><Brand /><nav aria-label="Site"><button className="menu-trigger" onClick={onPlugins}>Plugins</button>{window.sceneMarginDesktop && <button className="menu-trigger" onClick={() => setStorage(true)}>Storage</button>}<button className="menu-trigger" onClick={() => setAbout(true)}>About</button>{mode === 'ready' && !window.sceneMarginDesktop && <button className="menu-trigger" onClick={() => void sync.signOut().catch(() => {})}>Sign out</button>}<ThemeMenu /></nav></div></header>
    <main className="site-bound library" aria-label="Document library">
      <div className="library-intro">
        <h1>Scripts</h1>
        <button className="button primary" onClick={() => onNew()}><Plus size={18} /> New script</button>
      </div>
      <ServerCard />
      {mode === 'offline' && <p className="server-offline" role="status">The server is offline. Changes are saved in this browser and will sync when it’s back.</p>}
      <section className="library-start" aria-label="Templates">{templates.map(template => <button key={template.id} onClick={() => onNew(template)}>
        <span className={`format-icon ${template.format}`}><FormatIcon format={template.format} /></span><span>{template.name}</span>
      </button>)}</section>
      <section className="library-documents" aria-labelledby="documents-heading">
        <div className="library-list-header"><h2 id="documents-heading">All scripts</h2><div className="library-file-actions">
          <button className="button quiet" disabled={busy} onClick={() => wordInput.current?.click()}><Upload size={15} /> {importers.length ? 'Import script' : 'Import Word or Final Draft'}</button>
          <button className="button quiet" disabled={busy} onClick={() => backupInput.current?.click()}><FolderOpen size={15} /> Restore backup</button>
          <input ref={wordInput} type="file" accept={['.docx', '.fdx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ...importers.flatMap(item => item.extensions.map(extension => `.${extension}`))].join(',')} aria-label="Word or Final Draft file" hidden onChange={importFile} />
          <input ref={backupInput} type="file" accept=".json,application/json" aria-label="Backup file" hidden onChange={importFile} />
        </div></div>
        <div className="library-list-controls">
          <label className="library-search"><Search size={16} /><span className="sr-only">Search documents</span><input value={query} placeholder="Search documents" onChange={event => setQuery(event.target.value)} /></label>
          <label className="library-sort"><span className="sr-only">Sort documents</span><select value={sort} onChange={event => setSort(event.target.value)}><option value="recent">Last edited</option><option value="name">Name</option></select></label>
        </div>
        {error && <p className="inline-error" role="alert">{error}</p>}
        {busy && <p className="library-empty" role="status">Opening file…</p>}
        {projects.length ? <ul className="library-rows">{projects.map(draft => <li key={draft.id}>
          <button className="library-document" onClick={() => onOpen(draft)}>
            <span className={`format-icon ${draft.template.format}`}><FormatIcon format={draft.template.format} /></span>
            <span className="library-doc-name"><strong>{draft.name}</strong><small>{draft.template.name}{draft.tabs.length > 1 ? ` · ${draft.tabs.length} tabs` : ''}</small></span>
            {draft.updatedAt > 0 && <time dateTime={new Date(draft.updatedAt).toISOString()}>{dateFormat.format(draft.updatedAt)}</time>}
          </button>
          <div className="library-row-actions">
            <EditorMenu label={`Options for ${draft.name}`} icon={<MoreHorizontal size={17} />} iconOnly items={[
              { label: 'Rename', icon: <Pencil size={15} />, run: () => onRename(draft) },
              { label: 'Duplicate', icon: <Copy size={15} />, run: () => onDuplicate(draft) },
              { label: 'Download backup', icon: <ArrowDownToLine size={15} />, run: () => onBackup(draft) },
              { label: 'Delete', icon: <Trash2 size={15} />, separated: true, run: () => onDelete(draft) },
            ]} />
          </div>
        </li>)}</ul> : <p className="library-empty">{query.trim() ? 'No documents match your search.' : 'No scripts yet.'}</p>}
        <Trash />
      </section>
    </main>
    {about && <AboutDialog onClose={() => setAbout(false)} />}
    {storage && <DesktopStorage onClose={() => setStorage(false)} />}
  </div>
}
