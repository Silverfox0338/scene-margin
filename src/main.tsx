import { lazy, Suspense, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { X } from 'lucide-react'
import '@fontsource/courier-prime/latin-400.css'
import '@fontsource/courier-prime/latin-700.css'
import '@fontsource/courier-prime/latin-400-italic.css'
import '@fontsource/courier-prime/latin-700-italic.css'
import './tokens.css'
import './base.css'
import './library.css'
import { Confirm, NewDraft, RenameDraft } from './dialogs'
import { createDraft, templates, type Draft, type Template } from './model'
import { Brand, Library } from './Pages'
import { PluginManager } from './PluginManager'
import { runImporter } from './pluginRuntime'
import { draftFromTemplate, type Installed } from './plugins'
import { backup, restore } from './storage'
import { pluginTheme } from './theme'
import { SignInDialog } from './ServerPanels'
import { isUntouchedStarter, useServer, type ServerState } from './sync'
import { useWorkspace, type SaveStatus } from './workspace'

const Writer = lazy(() => import('./Writer').then(module => ({ default: module.Writer })))

type Overlay = { type: 'new'; template?: Template } | { type: 'plugins' } | { type: 'sign-in' }
  | { type: 'rename' | 'delete'; draft: Draft }
  | { type: 'remove-plugin'; plugin: Installed }
type Route = { screen: 'library' } | { screen: 'editor'; id: string }

function readRoute(): Route {
  const hash = window.location.hash
  const document = hash.match(/^#\/edit\/([a-zA-Z0-9-]+)$/)
  return document ? { screen: 'editor', id: document[1] } : { screen: 'library' }
}

/** Combines the browser save with what the server has, so "Saved" only appears once both hold the script. */
function saveStatus(draft: Draft, local: SaveStatus, { mode, synced, problems }: ServerState): SaveStatus {
  if (local.type !== 'saved' || mode === 'local') return local
  if (mode === 'setup' || mode === 'signed-out') return { type: 'warning', message: 'Saved on this device' }
  if (mode === 'offline') return { type: 'warning', message: 'Saved on this device; server offline' }
  const problem = problems[draft.id]
  if (problem && problem.revision === draft.revision) return { type: 'warning', message: `Saved on this device. ${problem.message}` }
  return synced[draft.id] === draft.revision || isUntouchedStarter(draft) ? { type: 'saved', message: 'Saved' } : { type: 'saving', message: 'Saving…' }
}

function App() {
  const server = useServer()
  const workspace = useWorkspace()
  const [overlay, setOverlay] = useState<Overlay>()
  const [route, setRoute] = useState(readRoute)
  const { plugins } = workspace
  const draft = route.screen === 'editor' ? workspace.drafts.find(item => item.id === route.id) : undefined
  const tab = draft && (draft.tabs.find(item => item.id === workspace.preferences.activeTabs?.[draft.id]) ?? draft.tabs[0])

  useEffect(() => {
    const onChange = () => setRoute(readRoute())
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  useEffect(() => {
    window.scrollTo(0, 0)
    window.document.title = draft ? `${draft.name} - Scene Margin` : 'Scene Margin'
  }, [route.screen, draft?.name])

  function library() {
    window.location.hash = '/documents'
    setRoute({ screen: 'library' })
    setOverlay(undefined)
  }

  function newDraft(template?: Template) {
    library()
    setOverlay({ type: 'new', template })
  }

  function openDraft(project: Draft, create = false) {
    if (create) workspace.add(project)
    else workspace.open(project.id)
    window.location.hash = '/edit/' + project.id
    setRoute({ screen: 'editor', id: project.id })
    setOverlay(undefined)
  }

  async function importFile(file: File) {
    const name = file.name.toLowerCase()
    if (name.endsWith('.fdx')) {
      const { draft, note } = await (await import('./finalDraft')).importFinalDraft(file)
      openDraft(draft, true)
      if (note) workspace.setNotice(note)
      return
    }
    const extension = name.slice(name.lastIndexOf('.') + 1)
    for (const plugin of plugins) {
      const importer = plugin.enabled && plugin.importers.find(item => item.extensions.includes(extension))
      if (!importer) continue
      const { draft, note } = await runImporter({ plugin, data: workspace.readData(plugin.id) }, importer, file)
      openDraft(draft, true)
      if (note) workspace.setNotice(note)
      return
    }
    openDraft(name.endsWith('.docx') ? await (await import('./importWord')).importWord(file) : await restore(file), true)
  }

  const openPlugins = () => setOverlay({ type: 'plugins' })
  const close = () => setOverlay(undefined)
  const loading = <div className="loading-workspace" role="status">Opening Scene Margin…</div>

  return <div className="app" {...pluginTheme(workspace.theme)}>
    {!workspace.ready ? loading
      : route.screen === 'library' ? <Library drafts={workspace.drafts} onNew={newDraft} onOpen={openDraft}
          onRename={project => setOverlay({ type: 'rename', draft: project })}
          onDuplicate={project => openDraft({ ...createDraft(project.name.slice(0, 93) + ' (copy)', project.template), tabs: project.tabs,
            page: project.page, titlePage: project.titlePage, sceneNumbers: project.sceneNumbers }, true)}
          onDelete={project => setOverlay({ type: 'delete', draft: project })}
          onImport={importFile} importers={plugins.filter(plugin => plugin.enabled).flatMap(plugin => plugin.importers)} onBackup={backup} onPlugins={openPlugins} />
      : draft && tab ? <Suspense fallback={loading}><Writer key={`${draft.id}:${workspace.reloads[draft.id] ?? 0}`} draft={draft} tab={tab} status={saveStatus(draft, workspace.statusFor(draft.id), server)} plugins={plugins} host={{ data: workspace.pluginData, read: workspace.readData, store: workspace.storePluginData }}
          onNew={newDraft} onProjects={library} onPlugins={openPlugins} onSignIn={() => setOverlay({ type: 'sign-in' })}
          onEdit={(tabId, blocks) => workspace.updateTab(draft.id, tabId, blocks)} onTabs={(tabs, replaced) => workspace.updateTabs(draft.id, tabs, replaced)}
          onTabContents={contents => workspace.updateTabContents(draft.id, contents)}
          onComments={(tabId, comments, blocks) => workspace.updateComments(draft.id, tabId, comments, blocks)}
          split={workspace.preferences.splitViews?.[draft.id]} onSelectTab={(tabId, split) => workspace.selectTab(draft.id, tabId, split)} onRename={name => workspace.update(draft.id, { name })}
          onProject={changes => workspace.update(draft.id, changes)} /></Suspense>
      : <div className="site-page"><header className="site-bound site-nav"><Brand /></header><main className="site-bound library">
          <h1>Document unavailable</h1><p>This document isn’t saved in this browser.</p><a href="#/documents" className="button primary">Open document library</a>
        </main></div>}
    {workspace.notice && <div className="notice" role="alert">{workspace.notice}<button className="icon-button" aria-label="Dismiss notification" onClick={() => workspace.setNotice('')}><X size={18} /></button></div>}
    {overlay?.type === 'new' && route.screen === 'library' && workspace.ready && <NewDraft preferred={overlay.template}
      templates={[...templates, ...plugins.filter(plugin => plugin.enabled).flatMap(plugin => plugin.templates)]}
      onClose={close} onCreate={(name, template) => openDraft(draftFromTemplate(name, template), true)} />}
    {overlay?.type === 'rename' && route.screen === 'library' && <RenameDraft draft={overlay.draft} onClose={close} onSave={name => {
      workspace.update(overlay.draft.id, { name }); close()
    }} />}
    {overlay?.type === 'delete' && route.screen === 'library' && <Confirm title="Delete script?" text={server.mode === 'ready' || server.mode === 'offline' ? '“' + overlay.draft.name + '” will move to Trash on every device and can be restored for 30 days.'
      : '“' + overlay.draft.name + '” will be removed from this browser.'} action="Delete script" onClose={close} onConfirm={async () => {
      await workspace.deleteDraft(overlay.draft.id); close()
    }} />}
    {overlay?.type === 'sign-in' && <SignInDialog onClose={close} />}
    {overlay?.type === 'plugins' && <PluginManager plugins={plugins} data={workspace.pluginData} onSettings={workspace.changeSettings} themeId={workspace.preferences.themeId} onClose={close} onSave={workspace.savePlugin}
      onTheme={themeId => workspace.changePreference({ themeId })} onRemove={plugin => setOverlay({ type: 'remove-plugin', plugin })} />}
    {overlay?.type === 'remove-plugin' && <Confirm title="Remove plugin?" text={'“' + overlay.plugin.name + '” and anything it has stored will be removed. Scripts created from its templates stay in your library.'} action="Remove plugin" onClose={openPlugins} onConfirm={async () => {
      await workspace.deletePlugin(overlay.plugin.id); openPlugins()
    }} />}
  </div>
}

createRoot(document.getElementById('root')!).render(<App />)

// Lets the app open while its server is down. Browsers allow this only over HTTPS or on this computer, and the
// desktop app needs none, since it has its own copy.
if ('serviceWorker' in navigator && import.meta.env.PROD && !window.sceneMarginDesktop && /^https?:$/.test(location.protocol)) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => { /* It opens online as before. */ }) })
}
