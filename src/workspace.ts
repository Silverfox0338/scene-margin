import { useEffect, useRef, useState } from 'react'
import { firstDraft, newId, normalizeDraft, type Block, type DocumentTab, type Draft, type LegacyDraft, type ScriptComment } from './model'
import { emptyData, type PluginData, type Stored } from './pluginRuntime'
import { findTheme, normalizeInstalled, type Fields, type Installed } from './plugins'
import { put, readAll, remove, writeDraft } from './storage'
import { sync } from './sync'

/** Which side is being written in, and the tab open on the other side, if any. */
export type SplitView = { active: 0 | 1; other?: string }
type Preferences = { id: 'workspace'; currentId: string | null; themeId: string | null; documentHome?: true; activeTabs?: Record<string, string>; splitViews?: Record<string, SplitView> }
/** Sits beside the preferences, as the sync records do, so the database layout doesn't change. */
type DataRecord = PluginData & { id: string; plugin: string }
const dataId = (plugin: string) => `plugin-data:${plugin}`
const dataLimit = 100_000
const byInstall = (a: Installed, b: Installed) => (a.installedAt ?? 0) - (b.installedAt ?? 0)
export type SaveStatus = { type: 'saving' | 'saved' | 'warning' | 'error'; message: string }

export function useWorkspace() {
  const [drafts, setDrafts] = useState<Draft[]>([])
  const draftList = useRef<Draft[]>([])
  const [plugins, setPlugins] = useState<Installed[]>([])
  const [pluginData, setPluginData] = useState<Record<string, PluginData>>({})
  const pluginDataRef = useRef(pluginData)
  const [preferences, setPreferences] = useState<Preferences>({ id: 'workspace', currentId: null, themeId: null })
  const preferencesRef = useRef(preferences)
  const [ready, setReady] = useState(false)
  const [notice, setNotice] = useState('')
  const [statuses, setStatuses] = useState<Record<string, SaveStatus>>({})
  const saved = useRef(new Map<string, string>())
  const pending = useRef(new Map<string, Promise<void>>())
  // Counts how often a script was replaced from outside its open editor, which then has to reload.
  const [reloads, setReloads] = useState<Record<string, number>>({})

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const [records, installed, settings] = await Promise.all([
          readAll<Draft | LegacyDraft>('drafts'), readAll<Installed>('plugins'), readAll<Preferences | DataRecord>('preferences'),
        ])
        if (!active) return
        const items = records.map(normalizeDraft)
        const stored = settings.find((item): item is Preferences => item.id === 'workspace')
        for (const item of items) saved.current.set(item.id, item.revision ?? '')
        const current = items.find(item => item.id === stored?.currentId) ?? items[0]
        const pristineSample = !stored?.documentHome && current?.id === 'the-last-signal' && current.updatedAt === 0
        const startBlank = (!stored && !items.length) || pristineSample
        if (startBlank && !items.some(item => item.id === firstDraft.id)) {
          const first = { ...firstDraft, revision: newId() }
          try {
            await writeDraft(first.id, null, first)
            saved.current.set(first.id, first.revision)
            items.push(first)
          } catch (error) {
            const existing = (await readAll<Draft | LegacyDraft>('drafts')).map(normalizeDraft).find(item => item.id === first.id)
            if (!existing) throw error
            items.push(existing)
            saved.current.set(existing.id, existing.revision ?? '')
          }
        }
        if (!active) return
        const next: Preferences = {
          id: 'workspace', currentId: startBlank ? firstDraft.id : current?.id ?? null,
          themeId: stored?.themeId ?? null, documentHome: true, activeTabs: stored?.activeTabs, splitViews: stored?.splitViews,
        }
        preferencesRef.current = next
        setPreferences(next)
        setPlugins(installed.map(normalizeInstalled).sort(byInstall))
        setData(Object.fromEntries(settings.filter((item): item is DataRecord => item.id.startsWith('plugin-data:'))
          .map(({ plugin, settings, shared, scripts }) => [plugin, { settings, shared, scripts }])))
        draftList.current = items
        setDrafts(items)
        try {
          if (!stored?.documentHome) await put('preferences', next)
        } catch { setNotice('Browser storage could not save workspace preferences.') }
      } catch {
        if (!active) return
        draftList.current = [firstDraft]
        setDrafts([firstDraft])
        const next: Preferences = { id: 'workspace', currentId: firstDraft.id, themeId: null }
        preferencesRef.current = next
        setPreferences(next)
        setStatuses({ [firstDraft.id]: { type: 'error', message: 'Browser storage is unavailable. Use Export to download a backup.' } })
      } finally {
        if (active) setReady(true)
      }
    }
    void load()
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!ready) return
    const find = (id: string) => draftList.current.find(item => item.id === id)
    const others = (id: string) => draftList.current.filter(item => item.id !== id)
    const unsaved = (id: string) => find(id) && (find(id)!.revision ?? '') !== saved.current.get(id)
    const reload = (id: string) => setReloads(current => ({ ...current, [id]: (current[id] ?? 0) + 1 }))
    // Memory changes before storage does, so an edit made in between builds on the new text.
    async function write(id: string, draft: Draft) {
      updateList([...others(id), draft])
      reload(id)
      await queue(id, async () => {
        await writeDraft(id, saved.current.get(id) ?? null, draft)
        saved.current.set(id, draft.revision ?? '')
      })
    }
    return sync.attach({
      async settled() {
        await Promise.allSettled(pending.current.values())
        const stored = (await readAll<Draft | LegacyDraft>('drafts')).map(normalizeDraft)
        const result: Draft[] = []
        for (const draft of stored) {
          if (unsaved(draft.id)) continue
          const revision = draft.revision ?? ''
          if (find(draft.id)?.revision !== draft.revision) {
            // Another tab of this browser saved it.
            saved.current.set(draft.id, revision)
            updateList([...others(draft.id), draft])
            reload(draft.id)
          }
          if (revision) result.push(draft)
          else {
            const stamped = { ...draft, revision: newId() }
            await write(draft.id, stamped)
            result.push(stamped)
          }
        }
        for (const draft of draftList.current) {
          if (!stored.some(item => item.id === draft.id) && saved.current.has(draft.id) && !unsaved(draft.id)) {
            saved.current.delete(draft.id)
            updateList(others(draft.id))
          }
        }
        return result
      },
      add: draft => write(draft.id, draft),
      async replace(id, revision, draft) {
        if (find(id)?.revision !== revision) return false
        await write(id, draft)
        return true
      },
      async drop(id, revision) {
        if (find(id)?.revision !== revision) return false
        updateList(others(id))
        await queue(id, async () => {
          await writeDraft(id, saved.current.get(id) ?? null)
          saved.current.delete(id)
        })
        return true
      },
      async split(id, remote) {
        const mine = find(id)
        if (!mine) return
        const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format()
        const copy = { ...mine, id: newId(), revision: newId(), name: `${mine.name.slice(0, 60)} (conflict copy, ${date})` }
        updateList([...draftList.current, copy])
        const tab = preferencesRef.current.activeTabs?.[id]
        if (tab) selectTab(copy.id, tab, preferencesRef.current.splitViews?.[id])
        setNotice(`“${mine.name}” also changed on another device. Your version is now “${copy.name}”.`)
        // Whoever is writing stays with their own words.
        if (window.location.hash === `#/edit/${id}`) window.location.hash = `/edit/${copy.id}`
        await queue(copy.id, async () => {
          await writeDraft(copy.id, null, copy)
          saved.current.set(copy.id, copy.revision)
        })
        await write(id, remote)
      },
    })
  }, [ready])

  function changePreference(changes: Partial<Preferences>) {
    const next = { ...preferencesRef.current, ...changes }
    preferencesRef.current = next
    setPreferences(next)
    void put('preferences', next).catch(() => setNotice('Browser storage could not save workspace preferences.'))
  }

  function updateList(items: Draft[]) {
    draftList.current = items
    setDrafts(items)
  }

  function setStatus(id: string, status: SaveStatus) {
    setStatuses(current => ({ ...current, [id]: status }))
  }

  function queue(id: string, operation: () => Promise<void>) {
    const next = (pending.current.get(id) ?? Promise.resolve()).catch(() => {}).then(operation)
    pending.current.set(id, next)
    const clear = () => {
      if (pending.current.get(id) === next) pending.current.delete(id)
    }
    void next.then(clear, clear)
    return next
  }

  function save(draft: Draft) {
    const next = { ...draft, revision: newId(), updatedAt: Date.now() }
    updateList([...draftList.current.filter(item => item.id !== next.id), next])
    setStatus(next.id, { type: 'saving', message: 'Saving…' })
    void queue(next.id, async () => {
      try {
        await writeDraft(next.id, saved.current.get(next.id) ?? null, next)
        saved.current.set(next.id, next.revision)
        sync.touch()
        if (draftList.current.find(item => item.id === next.id)?.revision === next.revision) setStatus(next.id, { type: 'saved', message: 'Saved locally' })
      } catch (error) {
        if (draftList.current.find(item => item.id === next.id)?.revision === next.revision) {
          const message = error instanceof Error && error.message.includes('another tab') ? error.message : 'Could not save. Download a backup to keep your changes.'
          setStatus(next.id, { type: 'error', message })
        }
      }
    })
  }

  function update(id: string, changes: Partial<Draft>) {
    const current = draftList.current.find(item => item.id === id)
    if (current) save({ ...current, ...changes })
  }

  function updateTab(id: string, tabId: string, blocks: Block[]) {
    const current = draftList.current.find(item => item.id === id)
    if (current?.tabs.some(tab => tab.id === tabId)) save({ ...current, tabs: current.tabs.map(tab => tab.id === tabId ? { ...tab, blocks } : tab) })
  }

  /** Saves new text for several tabs at once, such as after Replace all across a project. */
  function updateTabContents(id: string, contents: Record<string, Block[]>) {
    const current = draftList.current.find(item => item.id === id)
    if (current?.tabs.some(tab => contents[tab.id])) save({ ...current, tabs: current.tabs.map(tab => contents[tab.id] ? { ...tab, blocks: contents[tab.id] } : tab) })
  }

  function updateComments(id: string, tabId: string, comments: ScriptComment[], blocks?: Block[]) {
    const current = draftList.current.find(item => item.id === id)
    if (current?.tabs.some(tab => tab.id === tabId)) save({ ...current, tabs: current.tabs.map(tab => tab.id === tabId
      ? { ...tab, comments, blocks: blocks ?? tab.blocks } : tab) })
  }

  /** Changes the tabs' names, order and settings. Their text stays as saved, apart from any tab given in replaced. */
  function updateTabs(id: string, tabs: DocumentTab[], replaced: Record<string, Block[]> = {}) {
    const current = draftList.current.find(item => item.id === id)
    if (!current) return
    const content = new Map(current.tabs.map(tab => [tab.id, replaced[tab.id] ?? tab.blocks]))
    save({ ...current, tabs: tabs.map(tab => ({ ...tab, blocks: content.get(tab.id) ?? tab.blocks })) })
  }

  function selectTab(id: string, tabId: string, split?: SplitView) {
    const { activeTabs, splitViews } = preferencesRef.current
    changePreference({ activeTabs: { ...activeTabs, [id]: tabId }, ...(split ? { splitViews: { ...splitViews, [id]: split } } : {}) })
  }

  function open(id: string) {
    changePreference({ currentId: id })
  }

  function add(draft: Draft) {
    save(draft)
    open(draft.id)
  }

  async function deleteDraft(id: string) {
    await sync.deleting(id, () => queue(id, async () => {
      const expected = saved.current.get(id)
      if (expected !== undefined) await writeDraft(id, expected)
      saved.current.delete(id)
    }))
    const items = draftList.current.filter(item => item.id !== id)
    updateList(items)
    const { [id]: removedTab, ...activeTabs } = preferencesRef.current.activeTabs ?? {}
    if (preferencesRef.current.currentId === id) changePreference({ currentId: items[0]?.id ?? null, activeTabs })
    else if (removedTab) changePreference({ activeTabs })
    const { [id]: removedSplit, ...splitViews } = preferencesRef.current.splitViews ?? {}
    if (removedSplit) changePreference({ splitViews })
  }

  function setData(next: Record<string, PluginData>) {
    pluginDataRef.current = next
    setPluginData(next)
  }

  async function writeData(plugin: string, data: PluginData) {
    setData({ ...pluginDataRef.current, [plugin]: data })
    const record: DataRecord = { id: dataId(plugin), plugin, ...data }
    await put('preferences', record)
  }

  /** The latest stored values, without waiting for a render. */
  const readData = (plugin: string) => pluginDataRef.current[plugin] ?? emptyData

  function changeSettings(plugin: string, settings: Fields) {
    void writeData(plugin, { ...readData(plugin), settings }).catch(() => setNotice('Browser storage could not save this plugin’s settings.'))
  }

  function storePluginData(plugin: string, draftId: string, { shared, script }: Stored) {
    if (!shared && !script) return
    const current = readData(plugin)
    let next: PluginData = { ...current, ...(shared ? { shared } : {}), ...(script ? { scripts: { ...current.scripts, [draftId]: script } } : {}) }
    const size = (data: PluginData) => JSON.stringify([data.shared, data.scripts]).length
    // Values kept for scripts that are gone are only worth dropping once space runs out.
    if (size(next) > dataLimit) next = { ...next, scripts: Object.fromEntries(Object.entries(next.scripts).filter(([id]) => draftList.current.some(draft => draft.id === id))) }
    if (size(next) > dataLimit) throw new Error('This plugin has used up its 100 KB of storage.')
    void writeData(plugin, next).catch(() => setNotice('Browser storage could not save this plugin’s data.'))
  }

  async function savePlugin({ unavailable: _, ...plugin }: Installed) {
    const saved = { ...plugin, installedAt: plugins.find(item => item.id === plugin.id)?.installedAt ?? plugin.installedAt ?? Date.now() }
    await put('plugins', saved)
    setPlugins(current => [...current.filter(item => item.id !== plugin.id), saved].sort(byInstall))
  }

  async function deletePlugin(id: string) {
    await remove('plugins', id)
    await remove('preferences', dataId(id))
    const { [id]: removed, ...rest } = pluginDataRef.current
    setData(rest)
    setPlugins(current => current.filter(plugin => plugin.id !== id))
    if (preferences.themeId?.split('/')[0] === id) changePreference({ themeId: null })
  }

  const statusFor = (id: string): SaveStatus => statuses[id] ?? { type: 'saved', message: 'Saved locally' }
  const theme = findTheme(plugins, preferences.themeId)
  return { drafts, reloads, statusFor, plugins, preferences, theme, ready, notice, setNotice, changePreference, open, add, update, updateTab, updateTabs, updateTabContents, updateComments, selectTab, deleteDraft, savePlugin, deletePlugin, pluginData, readData, changeSettings, storePluginData }
}
