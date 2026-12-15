import { useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import type { Node as PMNode } from '@tiptap/pm/model'
import { tabLimit } from './documentTabs'
import { captureAnchor, insertBlocks, replaceSelection, type Anchor } from './editor'
import type { Block, DocumentTab, Draft, ScriptComment } from './model'
import type { PageSetup } from './page'
import { applyScript, issueRange, projectChanges, readView } from './pluginEdits'
import { showMarks } from './pluginMarks'
import { runCommand, runExporter, runLive, runProposal, type Action, type Context, type Issue, type LiveResult, type PluginData, type Proposal, type ScriptView, type Stored } from './pluginRuntime'
import { allows, defaults, isLive, shortcutOwners, suits, type Command, type Exporter, type Fields, type FieldValue, type Installed, type Panel, type PluginEvent } from './plugins'
import { download, fileName } from './storage'

/** How plugins reach the workspace. */
export type PluginHost = {
  data: Record<string, PluginData>;
  read: (plugin: string) => PluginData;
  store: (plugin: string, draftId: string, stored: Stored) => void;
}
export type Call = { plugin: Installed; command: Command; fields: Fields; anchor: Anchor; tabId: string }
export type PendingEdit = { anchor: Anchor; edit: NonNullable<Proposal['edit']>; message?: string; tabId: string }
type Live = { doc?: PMNode; results: Record<string, LiveResult> }

const pause = 700
const allowedFailures = 3
const changedMessage = 'The script changed while this command was running. Run it again to apply the edit.'
const explain = (error: unknown) => error instanceof Error ? error.message : 'Could not run this command.'
const panelKey = (plugin: Installed, panel: Panel) => `${plugin.id}:${plugin.version}/${panel.id}`

export function usePlugins({ draft, tab, editor, page, plugins, visible, host, onTabs, onComments, onProject }: {
  draft: Draft; tab: DocumentTab; editor: Editor | null; page: PageSetup; plugins: Installed[];
  /** Whether the Plugins panel is showing. Its panels aren't drawn otherwise. */
  visible: boolean; host: PluginHost;
  onTabs: (tabs: DocumentTab[]) => void; onComments: (tabId: string, comments: ScriptComment[], blocks?: Block[]) => void; onProject: (changes: Partial<Draft>) => void;
}) {
  const enabled = plugins.filter(plugin => plugin.enabled)
  const [touched, setTouched] = useState<Record<string, Fields>>({})
  const [live, setLive] = useState<Live>({ results: {} })
  const [paused, setPaused] = useState<Record<string, string>>({})
  const [permission, setPermission] = useState<Call>()
  const [proposal, setProposal] = useState<PendingEdit>()
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>()
  const [busy, setBusy] = useState(false)
  const latest = useRef({ draft, tab, editor, page, enabled, visible, touched, paused })
  latest.current = { draft, tab, editor, page, enabled, visible, touched, paused }
  const failures = useRef<Record<string, number>>({})
  const pass = useRef({ number: 0, timer: 0, event: undefined as PluginEvent | undefined })

  const context = (id: string) => (): Context => {
    const plugin = latest.current.enabled.find(item => item.id === id)
    if (!plugin) throw new Error('This plugin was turned off.')
    return { plugin, data: host.read(id) }
  }
  const look = (target: Editor, seen: (view: ScriptView, doc: PMNode) => void) => () => {
    const { draft, tab, page, editor } = latest.current
    if (target.isDestroyed || editor !== target) throw new Error(changedMessage)
    const view = readView(target, draft, tab, page)
    seen(view, target.state.doc)
    return view
  }

  /* Checks, status text, drawn panels and events, refreshed when writing pauses */
  async function refresh() {
    const { editor: target, tab: shown } = latest.current
    const number = ++pass.current.number
    const { event } = pass.current
    if (!target || target.isDestroyed) return
    if (target.view.composing) { schedule(event, 300); return }
    pass.current.event = undefined
    const current = () => pass.current.number === number && !target.isDestroyed && latest.current.editor === target && latest.current.tab.id === shown.id
    const { doc } = target.state
    const results: Live['results'] = {}
    for (const plugin of latest.current.enabled.filter(isLive)) {
      if (latest.current.paused[plugin.id]) continue
      const panels = latest.current.visible ? plugin.panels.filter(panel => panel.dynamic) : []
      if (!panels.length && !plugin.checks.length && !plugin.status.length && !(event && plugin.events.includes(event))) continue
      try {
        const { stored, ...result } = await runLive(context(plugin.id), look(target, () => {}), { event, panels: panels.map(panel => panel.id),
          panelFields: Object.fromEntries(panels.map(panel => [panel.id, fieldsFor(plugin, panel)])) })
        if (!current() || target.state.doc !== doc) return
        host.store(plugin.id, latest.current.draft.id, stored)
        failures.current[plugin.id] = 0
        results[plugin.id] = result
      } catch (error) {
        if (!current() || target.state.doc !== doc) return
        const count = failures.current[plugin.id] = (failures.current[plugin.id] ?? 0) + 1
        if (count >= allowedFailures) setPaused(list => ({ ...list, [plugin.id]: explain(error) }))
      }
    }
    if (!current() || target.state.doc !== doc) return
    setLive({ doc, results })
    showMarks(target, Object.values(results).flatMap(result => Object.values(result.checks).flat()).flatMap(issue => issueRange(doc, issue) ?? []))
  }
  function schedule(event: PluginEvent | undefined, delay: number) {
    pass.current.event ??= event
    window.clearTimeout(pass.current.timer)
    pass.current.timer = window.setTimeout(() => { void refresh() }, delay)
  }

  // Everything other than the text that live results depend on.
  const setup = JSON.stringify(enabled.filter(isLive).map(plugin => [plugin.id, plugin.version, plugin.installedAt, plugin.granted, host.data[plugin.id]?.settings, !!paused[plugin.id]]))
  useEffect(() => {
    if (!editor) return
    setPermission(undefined)
    setProposal(undefined)
    setFeedback(undefined)
    schedule('open', 60)
    const changed = ({ transaction }: { transaction: { docChanged: boolean } }) => { if (transaction.docChanged) schedule('change', pause) }
    editor.on('transaction', changed)
    return () => {
      editor.off('transaction', changed)
      window.clearTimeout(pass.current.timer)
      pass.current.number++
      pass.current.event = undefined
      setLive({ results: {} })
      if (!editor.isDestroyed) showMarks(editor, [])
    }
  }, [editor, tab.id])
  useEffect(() => { schedule(undefined, 60) }, [setup, visible, draft.page, draft.titlePage, draft.name, draft.sceneNumbers, draft.tabs.length])
  useEffect(() => { if (latest.current.enabled.some(plugin => plugin.panels.some(panel => panel.dynamic))) schedule(undefined, 250) }, [touched])

  function fieldsFor(plugin: Installed, panel: Panel): Fields {
    return { ...defaults(live.results[plugin.id]?.panels[panel.id] ?? panel.widgets), ...latest.current.touched[panelKey(plugin, panel)] }
  }
  function changeField(plugin: Installed, panel: Panel, id: string, value: FieldValue) {
    const key = panelKey(plugin, panel)
    setTouched(current => ({ ...current, [key]: { ...current[key], [id]: value } }))
  }
  function resume(plugin: Installed) {
    failures.current[plugin.id] = 0
    setPaused(({ [plugin.id]: removed, ...rest }) => rest)
  }

  /* Running something the writer asked for */
  async function attempt(action: () => Promise<void>, tabId: string) {
    setBusy(true)
    setFeedback(undefined)
    try { await action() } catch (error) {
      if (latest.current.tab.id === tabId) setFeedback({ text: explain(error), error: true })
    } finally { setBusy(false) }
  }

  function apply(target: Editor, view: ScriptView, doc: PMNode, actions: Action[]) {
    const { draft, tab, editor } = latest.current
    if (editor !== target || target.isDestroyed || tab.id !== view.tab.id || !target.state.doc.eq(doc)) throw new Error(changedMessage)
    const { tabs, details } = projectChanges(draft, actions, tabLimit)
    const saved = tab.comments ?? []
    const { changed, comments, blocks } = applyScript(target, view, actions, 500 - saved.length)
    const all = [...saved, ...comments]
    if (comments.length) onComments(tab.id, all, blocks)
    if (tabs) onTabs(tabs.map(item => item.id === tab.id && comments.length ? { ...item, comments: all } : item))
    if (details) onProject(details)
    return changed || comments.length > 0 || !!tabs || !!details
  }

  async function runSchema2(plugin: Installed, command: Command, fields: Fields, target: Editor) {
    let view: ScriptView | undefined
    let doc: PMNode | undefined
    const { actions, messages, stored } = await runCommand(context(plugin.id), command.id, fields, look(target, (seen, at) => { view = seen; doc = at }))
    const changed = apply(target, view!, doc!, actions)
    host.store(plugin.id, view!.draft.id, stored)
    if (messages.length) setFeedback({ text: messages.join('\n') })
    else if (!changed) setFeedback({ text: 'Command complete.' })
    if (stored.shared || stored.script) schedule(undefined, 60)
  }

  async function runSchema1(call: Call, target: Editor, share: boolean) {
    const response = await runProposal(call.plugin, { command: call.command.id, fields: call.fields, kinds: draft.template.kinds, ...(share ? { selection: call.anchor.selection } : {}) })
    if (latest.current.tab.id !== call.tabId || latest.current.editor !== target) return
    if (response.edit?.type === 'replaceSelection' && (!share || !call.anchor.inline)) {
      throw new Error('To replace text, allow the plugin to use a selection within a single script element.')
    }
    if (response.edit) setProposal({ anchor: call.anchor, edit: response.edit, message: response.message, tabId: call.tabId })
    else setFeedback({ text: response.message || 'Command complete.' })
  }

  function run(plugin: Installed, command: Command, panel?: Panel) {
    if (!editor || busy || !plugin.code) return
    if (!suits(command, draft.template.format)) { setFeedback({ text: `“${command.label}” doesn’t work with this script format.`, error: true }); return }
    if (command.selection && editor.state.selection.empty) { setFeedback({ text: 'Select text in your script before running this command.', error: true }); return }
    if (plugin.schemaVersion === 2) {
      void attempt(() => runSchema2(plugin, command, panel ? fieldsFor(plugin, panel) : {}, editor), tab.id)
      return
    }
    const anchor = captureAnchor(editor)
    // Schema 1 plugins only ever see the fields someone has filled in.
    const call = { plugin, command, fields: panel ? touched[panelKey(plugin, panel)] ?? {} : {}, anchor, tabId: tab.id }
    if (!command.selection) { void attempt(() => runSchema1(call, editor, false), tab.id); return }
    if (anchor.selection.length > 20_000) { setFeedback({ text: 'Select fewer than 20,000 characters for this command.', error: true }); return }
    setPermission(call)
  }
  function share() {
    if (!permission || !editor) return
    setPermission(undefined)
    void attempt(() => runSchema1(permission, editor, true), permission.tabId)
  }
  function applyProposal() {
    if (!editor || !proposal) return
    const { anchor, edit, tabId } = proposal
    setProposal(undefined)
    if (tab.id !== tabId || !editor.state.doc.eq(anchor.doc)) { setFeedback({ text: changedMessage, error: true }); return }
    if (edit.type === 'replaceSelection') replaceSelection(editor, edit.text, anchor)
    else insertBlocks(editor, edit.blocks, anchor)
    setFeedback({ text: 'Plugin edit applied.' })
  }

  /** The line a problem is about, unless its message already quotes it. */
  function excerpt({ block, message }: Issue) {
    const text = live.doc?.maybeChild(block)?.textContent.trim() ?? ''
    return message.toLowerCase().includes(text.toLowerCase()) ? '' : text.length > 80 ? `${text.slice(0, 80).trimEnd()}…` : text
  }

  function fix(plugin: Installed, issue: Issue) {
    if (!editor || issue.fix === undefined) return
    try {
      if (!allows(plugin, 'script.edit')) throw new Error('This plugin doesn’t have permission to change the script.')
      if (!live.doc || !editor.state.doc.eq(live.doc)) throw new Error('The script has changed since this check ran. Try again in a moment.')
      const view = readView(editor, draft, tab, page)
      apply(editor, view, live.doc, [{ type: 'replaceText', block: issue.block, from: issue.from ?? 0, to: issue.to ?? view.blocks[issue.block]?.text.length ?? 0, text: issue.fix }])
      setFeedback(undefined)
    } catch (error) { setFeedback({ text: explain(error), error: true }) }
  }

  function exportWith(plugin: Installed, exporter: Exporter) {
    if (!editor || busy) return
    void attempt(async () => {
      const { text, messages, stored } = await runExporter(context(plugin.id), exporter, look(editor, () => {}))
      host.store(plugin.id, draft.id, stored)
      download(`${fileName(draft)}.${exporter.extension}`, text, 'text/plain;charset=utf-8')
      if (messages.length) setFeedback({ text: messages.join('\n') })
    }, tab.id)
  }

  const runLatest = useRef(run)
  runLatest.current = run
  useEffect(() => {
    const isMac = /Mac/.test(navigator.platform)
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || !event.shiftKey || event.altKey || !(isMac ? event.metaKey : event.ctrlKey) || document.querySelector('dialog[open]')) return
      const key = event.code.match(/^(?:Key|Digit)([A-Z0-9])$/)?.[1]
      const owner = key && shortcutOwners(latest.current.enabled).get(`Mod+Shift+${key}`)
      if (!owner) return
      event.preventDefault()
      runLatest.current(owner.plugin, owner.command)
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])

  return { format: draft.template.format, enabled, live: live.results, paused, resume, busy, feedback, dismiss: () => setFeedback(undefined), run, fix, excerpt, exportWith, fieldsFor, changeField,
    permission, share, refuse: () => setPermission(undefined), proposal, applyProposal, cancelProposal: () => setProposal(undefined) }
}
export type PluginTools = ReturnType<typeof usePlugins>
