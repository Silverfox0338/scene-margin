import { useEffect, useRef, useState } from 'react'
import { ArrowDownToLine, Puzzle, Upload } from 'lucide-react'
import { Dialog } from './dialogs'
import { PluginField } from './PluginFields'
import { clearLog, emptyData, settingsFor, useLogs, type PluginData } from './pluginRuntime'
import { findTheme, permissions, readPackage, readPackageText, shortcutOwners, showShortcut, summarize, type Fields, type Installed, type Package, type Permission } from './plugins'

const base = import.meta.env.BASE_URL
const isMac = /Mac/.test(navigator.platform)
type Included = { id: string; file: string; name: string; description: string }

function Review({ plugin, previous, busy, onCancel, onInstall }: { plugin: Package; previous?: Installed; busy: boolean; onCancel: () => void; onInstall: () => void }) {
  return <section className="plugin-review" aria-label="Review plugin">
    <h3>{plugin.name}</h3><p>By {plugin.author} · {previous && previous.version !== plugin.version ? `v${previous.version} → v${plugin.version}` : `v${plugin.version}`}</p><p>{plugin.description}</p><p>{summarize(plugin)}</p>
    {plugin.schemaVersion === 1 && plugin.commands.some(command => command.selection) && <p>Some commands can ask for access to selected text.</p>}
    {plugin.schemaVersion === 2 && (plugin.permissions.length ? <><h4>This plugin will be able to:</h4><ul className="permission-list">{plugin.permissions.map(permission => <li key={permission}>
      <strong>{permissions[permission].label}</strong>{previous && !previous.permissions.includes(permission) && <span className="permission-new">New</span>}<small>{permissions[permission].detail}</small></li>)}</ul></>
      : <p>It needs no access to your scripts.</p>)}
    {plugin.apiVersion && <p>Written for plugin API {plugin.apiVersion}.</p>}
    {plugin.code && <p>Plugins run in a sandbox without internet access.</p>}
    <div className="dialog-actions"><button className="button quiet" onClick={onCancel}>Cancel</button><button className="button primary" disabled={busy} onClick={onInstall}>{previous ? 'Replace plugin' : 'Install plugin'}</button></div>
  </section>
}

function PluginDetails({ plugin, data, busy, onSave, onSettings }: { plugin: Installed; data: PluginData; busy: boolean; onSave: (plugin: Installed) => void; onSettings: (settings: Fields) => void }) {
  const lines = useLogs()[plugin.id] ?? []
  const settings = settingsFor({ plugin, data })
  const times = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' })
  return <>
    {plugin.settings.length > 0 && <details className="plugin-details"><summary>Settings</summary><div className="plugin-settings">
      {plugin.settings.map(field => <PluginField key={field.id} field={field} value={settings[field.id]} onChange={value => onSettings({ ...settings, [field.id]: value })} />)}</div></details>}
    {plugin.permissions.length > 0 && <details className="plugin-details"><summary>Permissions</summary><div className="plugin-settings">
      {plugin.permissions.map(permission => <label key={permission} className="check-row" title={permissions[permission].detail}><input type="checkbox" disabled={busy} checked={plugin.granted.includes(permission)} onChange={event => {
        const granted: Permission[] = event.target.checked ? [...plugin.granted, permission] : plugin.granted.filter(item => item !== permission)
        onSave({ ...plugin, granted })
      }} /> {permissions[permission].label}</label>)}</div></details>}
    {lines.length > 0 && <details className="plugin-details"><summary>Log ({lines.length})</summary>
      <ol className="plugin-log">{lines.map((line, index) => <li key={index} className={line.error ? 'error' : undefined}><time>{times.format(line.time)}</time> {line.text}</li>)}</ol>
      <button className="button text compact" onClick={() => clearLog(plugin.id)}>Clear log</button></details>}
  </>
}

export function PluginManager({ plugins, data, themeId, onClose, onSave, onRemove, onTheme, onSettings }: {
  plugins: Installed[]; data: Record<string, PluginData>; themeId: string | null; onClose: () => void; onSave: (plugin: Installed) => Promise<void>;
  onRemove: (plugin: Installed) => void; onTheme: (id: string | null) => void; onSettings: (plugin: string, settings: Fields) => void;
}) {
  const input = useRef<HTMLInputElement>(null)
  const [review, setReview] = useState<Package>()
  const [included, setIncluded] = useState<Included[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const owners = shortcutOwners(plugins)
  const activeTheme = findTheme(plugins, themeId)
  const offers = included.filter(item => !plugins.some(plugin => plugin.id === item.id))

  useEffect(() => {
    let current = true
    // The list is a convenience. Importing a file works without it.
    fetch(`${base}plugins/index.json`).then(response => response.ok ? response.json() : []).then(items => { if (current && Array.isArray(items)) setIncluded(items) }, () => {})
    return () => { current = false }
  }, [])

  async function use(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try { await action() } catch (error) { setError(error instanceof Error ? error.message : 'Could not update plugins.') }
    finally { setBusy(false) }
  }
  const previous = review && plugins.find(plugin => plugin.id === review.id)
  return <Dialog title="Plugins" description="Install packages that add themes, templates, and writing tools." wide onClose={onClose}>
    <div className="library-toolbar"><button className="button primary" disabled={busy} onClick={() => input.current?.click()}><Upload size={17} /> Import plugin</button>
      <a className="button quiet" href={`${base}examples/writers-toolkit.scenemargin-plugin.json`} download><ArrowDownToLine size={17} /> Example plugin</a>
      <a className="subtle-link" href={`${base}plugin-guide.txt`} target="_blank" rel="noreferrer">Author guide</a>
      <input ref={input} type="file" hidden accept=".json,application/json" onChange={event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) void use(async () => { setReview(undefined); setReview(await readPackage(file)) })
      }} />
    </div>
    {error && <p className="inline-error" role="alert">{error}</p>}
    {review && <Review plugin={review} previous={previous} busy={busy} onCancel={() => setReview(undefined)} onInstall={() => void use(async () => {
      // Permissions someone turned off stay off. Anything the new version adds was just shown and accepted.
      const refused = previous ? previous.permissions.filter(permission => !previous.granted.includes(permission)) : []
      await onSave({ ...review, enabled: true, granted: review.permissions.filter(permission => !refused.includes(permission)) })
      setReview(undefined)
    })} />}
    {plugins.length ? <ul className="installed-list">{plugins.map(plugin => {
      const clashes = plugin.enabled ? plugin.commands.filter(command => command.shortcut && owners.get(command.shortcut)?.plugin.id !== plugin.id) : []
      return <li key={plugin.id} aria-label={plugin.name}>
        <div className="plugin-heading"><span className="format-icon"><Puzzle size={18} /></span><div><strong>{plugin.name}</strong><small>By {plugin.author} · v{plugin.version}{plugin.unavailable && ' · Unavailable'}</small></div></div>
        <p>{plugin.description}</p><p className="plugin-capabilities">{summarize(plugin)}</p>
        {plugin.unavailable && <p className="inline-error">Switched off. {plugin.unavailable}</p>}
        {clashes.map(command => <p key={command.id}>{showShortcut(command.shortcut!, isMac)} is used by {owners.get(command.shortcut!)!.plugin.name}, so “{command.label}” is only in the menus.</p>)}
        <div className="plugin-actions"><button className="button quiet compact" disabled={busy || !!plugin.unavailable} onClick={() => void use(() => onSave({ ...plugin, enabled: !plugin.enabled }))}>{plugin.enabled ? 'Disable' : 'Enable'}</button>
          {plugin.enabled && plugin.themes.map(theme => {
            const active = theme === activeTheme
            return <button key={theme.id} className="button quiet compact" onClick={() => onTheme(active ? null : `${plugin.id}/${theme.id}`)}>{active ? 'Use default theme' : plugin.themes.length > 1 ? `Apply ${theme.name}` : 'Apply theme'}</button>
          })}
          <button className="button text compact danger-ink" disabled={busy} onClick={() => onRemove(plugin)}>Remove</button>
        </div>
        {!plugin.unavailable && <PluginDetails plugin={plugin} data={data[plugin.id] ?? emptyData} busy={busy} onSave={next => void use(() => onSave(next))} onSettings={settings => onSettings(plugin.id, settings)} />}
      </li>
    })}</ul> : <div className="dialog-empty"><Puzzle size={28} /><p>No plugins installed.</p></div>}
    {offers.length > 0 && <section className="included-plugins" aria-label="Included plugins"><h3>Included with Scene Margin</h3><ul>{offers.map(item => <li key={item.id}>
      <div><strong>{item.name}</strong><p>{item.description}</p></div>
      <button className="button quiet compact" disabled={busy} aria-label={`Add ${item.name}`} onClick={() => void use(async () => {
        setReview(undefined)
        const response = await fetch(`${base}plugins/${item.file}`)
        if (!response.ok) throw new Error('This plugin could not be loaded.')
        setReview(readPackageText(await response.text()))
      })}>Add</button></li>)}</ul></section>}
  </Dialog>
}
