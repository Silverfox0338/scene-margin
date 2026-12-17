import { useSyncExternalStore } from 'react'
import { newId, normalizeDraft, type Draft } from './model'
import { put, readAll, remove } from './storage'

/**
 * local: this site has no script server. setup: the server has no passphrase yet.
 * Scripts are always written to the browser first, whatever the mode.
 */
export type ServerMode = 'checking' | 'local' | 'setup' | 'signed-out' | 'offline' | 'ready'
export type TrashItem = { id: string; name: string; deleted: number }
export type Version = { id: number; saved: number; label: string | null; automatic: boolean }
export type ServerState = {
  mode: ServerMode;
  /** The revision of each script the server is known to hold. */
  synced: Record<string, string>;
  problems: Record<string, { revision: string; message: string }>;
  trash: TrashItem[];
}

/** Workspace operations that never overwrite an edit this browser hasn't sent yet. */
export type SyncHost = {
  /** Scripts whose latest edits are safely in browser storage. */
  settled: () => Promise<Draft[]>;
  add: (draft: Draft) => Promise<void>;
  replace: (id: string, revision: string, draft: Draft) => Promise<boolean>;
  drop: (id: string, revision: string) => Promise<boolean>;
  split: (id: string, remote: Draft) => Promise<void>;
}

type RemoteDraft = { id: string; revision: string; name: string; saved: number; deleted: number | null; kept: boolean }
/** What this browser last agreed with the server about one script. Kept beside the preferences, so the database layout doesn't change. */
type SyncRecord = { id: string; draft: string; remote: string; revision: string | null; deleted?: true }

const recordId = (draft: string) => `sync:${draft}`
const knownKey = 'scenemargin-server'
const starterIds = ['first-script', 'the-last-signal']
export const isUntouchedStarter = (draft: Draft) => starterIds.includes(draft.id) && draft.updatedAt === 0
const pause = 2000
const longestWait = 10_000

class ServerError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response
  let result: unknown
  try {
    response = await fetch(`/api${path}`, { method, signal: AbortSignal.timeout(30_000), credentials: 'same-origin',
      ...(method === 'GET' ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) }) })
    result = await response.json().catch(() => undefined)
  } catch { throw new ServerError(0, 'The server can’t be reached.') }
  if (!response.ok) throw new ServerError(response.status, (result as { error?: string } | undefined)?.error ?? 'The server had a problem.')
  return result as T
}

const content = ({ name, template, tabs, page, titlePage, sceneNumbers, dictionary, variables, npcs }: Draft) => JSON.stringify([name, template, tabs, page, titlePage, sceneNumbers, dictionary, variables, npcs])

class ServerSync {
  private state: ServerState = { mode: 'checking', synced: {}, problems: {}, trash: [] }
  private listeners = new Set<() => void>()
  private host?: SyncHost
  private remoteIds = new Map<string, string>()
  private active?: Promise<void>
  private queued?: Promise<void>
  private timer = 0
  private waitingSince = 0
  private leaving = new Set<string>()

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  read = () => this.state
  private set(changes: Partial<ServerState>) {
    this.state = { ...this.state, ...changes }
    this.listeners.forEach(listener => listener())
  }

  attach(host: SyncHost) {
    this.host = host
    const now = () => { if (this.state.mode !== 'local') void this.run() }
    const visible = () => { now() }
    const poll = window.setInterval(() => { if (document.visibilityState === 'visible' && (this.state.mode === 'ready' || this.state.mode === 'offline')) now() }, 15_000)
    window.addEventListener('online', now)
    window.addEventListener('focus', now)
    // Also sends the last edits when the page is being left.
    document.addEventListener('visibilitychange', visible)
    void this.run()
    return () => {
      window.clearInterval(poll)
      window.clearTimeout(this.timer)
      window.removeEventListener('online', now)
      window.removeEventListener('focus', now)
      document.removeEventListener('visibilitychange', visible)
    }
  }

  /** Call after each browser save. Sends once typing pauses, or every ten seconds during a long stretch. */
  touch() {
    if (this.state.mode === 'local') return
    const now = Date.now()
    this.waitingSince ||= now
    window.clearTimeout(this.timer)
    this.timer = window.setTimeout(() => { void this.run() }, Math.max(0, Math.min(pause, this.waitingSince + longestWait - now)))
  }

  run(): Promise<void> {
    if (this.active) {
      this.queued ??= this.active.then(() => { this.queued = undefined; return this.run() })
      return this.queued
    }
    window.clearTimeout(this.timer)
    this.waitingSince = 0
    this.active = this.cycle().catch(error => { this.failed(error) }).finally(() => { this.active = undefined })
    return this.active
  }

  private failed(error: unknown) {
    if (!(error instanceof ServerError)) return
    if (error.status === 401) this.set({ mode: 'signed-out' })
    else if (this.state.mode !== 'local') this.set({ mode: 'offline' })
  }

  private async connect() {
    let status: { server?: string; configured?: boolean; signedIn?: boolean } | undefined
    try { status = await call('GET', '/status') } catch (error) {
      const unreachable = error instanceof ServerError && (error.status === 0 || error.status >= 500)
      this.set({ mode: unreachable && localStorage.getItem(knownKey) ? 'offline' : 'local' })
      return false
    }
    if (status?.server !== 'scenemargin') { this.set({ mode: 'local' }); return false }
    localStorage.setItem(knownKey, 'yes')
    if (!status.configured || !status.signedIn) { this.set({ mode: status.configured ? 'signed-out' : 'setup' }); return false }
    this.set({ mode: 'ready' })
    return true
  }

  private async cycle() {
    const { host } = this
    if (!host || (this.state.mode !== 'ready' && !await this.connect())) return
    const remote = new Map((await call<RemoteDraft[]>('GET', '/drafts')).map(item => [item.id, item]))
    const records = new Map((await readAll<SyncRecord>('preferences')).filter(item => item.id.startsWith('sync:')).map(item => [item.draft, item]))
    const local = new Map((await host.settled()).map(draft => [draft.id, draft]))
    const synced = { ...this.state.synced }
    const problems = { ...this.state.problems }

    const agree = async (draft: string, remoteId: string, revision: string) => {
      const known = records.get(draft)
      if (known?.revision !== revision || known.remote !== remoteId || known.deleted) {
        const record: SyncRecord = { id: recordId(draft), draft, remote: remoteId, revision }
        await put('preferences', record)
        records.set(draft, record)
      }
      synced[draft] = revision
      delete problems[draft]
      this.set({ synced: { ...synced }, problems: { ...problems } })
    }
    const fetchDraft = async (item: RemoteDraft, id: string) => ({ ...normalizeDraft(await call<Draft>('GET', `/drafts/${item.id}`)), id })
    const send = async (draft: Draft, remoteId: string, expected: string | null) => {
      const revision = draft.revision!
      if (problems[draft.id]?.revision === revision) return
      try {
        await call('PUT', `/drafts/${remoteId}`, { expected, draft: { ...draft, id: remoteId } })
        await agree(draft.id, remoteId, revision)
      } catch (error) {
        // Another device saved in the meantime; the next pass compares again.
        if (error instanceof ServerError && error.status === 409) { void this.run(); return }
        if (error instanceof ServerError && (error.status === 400 || error.status === 413)) {
          problems[draft.id] = { revision, message: error.message }
          this.set({ problems: { ...problems } })
          return
        }
        throw error
      }
    }

    this.remoteIds.clear()
    for (const record of records.values()) this.remoteIds.set(record.draft, record.remote)
    for (const draft of local.values()) {
      if (this.leaving.has(draft.id)) continue
      let record = records.get(draft.id)
      if (isUntouchedStarter(draft) && !record) {
        const others = [...remote.values()].some(item => !item.deleted)
        if (others && !location.hash.startsWith(`#/edit/${draft.id}`)) await host.drop(draft.id, draft.revision!)
        continue
      }
      if (!record || record.deleted) {
        // Every browser's starter script has the same ID, so each gets its own on the server.
        // Saving that ID first means an interrupted upload can't create a second script.
        record = { id: recordId(draft.id), draft: draft.id, remote: record?.remote ?? (starterIds.includes(draft.id) ? newId() : draft.id), revision: record?.revision ?? null }
        await put('preferences', record)
        records.set(draft.id, record)
        this.remoteIds.set(draft.id, record.remote)
      }
      const item = remote.get(record.remote)
      const changedHere = draft.revision !== record.revision
      if (!item) await send(draft, record.remote, null)
      else if (item.revision === draft.revision) await agree(draft.id, item.id, item.revision)
      else if (item.deleted) {
        if (changedHere) await send(draft, item.id, item.revision)
        else if (await host.drop(draft.id, draft.revision!)) await this.forget(draft.id, synced)
      } else if (item.revision === record.revision) await send(draft, item.id, item.revision)
      else {
        const latest = await fetchDraft(item, draft.id)
        if (!changedHere || content(latest) === content(draft)) {
          if (await host.replace(draft.id, draft.revision!, latest)) await agree(draft.id, item.id, latest.revision!)
        } else {
          await host.split(draft.id, latest)
          await agree(draft.id, item.id, latest.revision!)
          void this.run()
        }
      }
    }

    const present = new Set([...local.keys()].map(id => records.get(id)?.remote))
    const byRemote = new Map([...records.values()].map(record => [record.remote, record]))
    for (const item of remote.values()) {
      if (present.has(item.id)) continue
      const record = byRemote.get(item.id)
      if (this.leaving.has(record?.draft ?? item.id)) continue
      if (record?.deleted && !item.deleted) {
        try { await call('DELETE', `/drafts/${item.id}`, { expected: record.revision }) } catch (error) {
          // Edited elsewhere after it was deleted here: keep the edits.
          if (!(error instanceof ServerError) || error.status !== 409) throw error
        }
        await this.forget(record.draft, synced)
        void this.run()
      } else if (!item.deleted) {
        // A script with edits still being saved here is handled on the next pass.
        if (await this.isOpenHere(item.id, record)) continue
        const id = record?.draft ?? item.id
        const draft = await fetchDraft(item, id)
        await host.add(draft)
        await agree(id, item.id, draft.revision!)
        this.remoteIds.set(id, item.id)
      } else if (record) await this.forget(record.draft, synced)
    }
    for (const record of records.values()) if (record.deleted && !remote.has(record.remote)) await this.forget(record.draft, synced)
    this.set({ mode: 'ready', synced, problems,
      trash: [...remote.values()].filter(item => item.deleted && item.kept).map(({ id, name, deleted }) => ({ id, name, deleted: deleted! })).sort((a, b) => b.deleted - a.deleted) })
  }

  private async isOpenHere(remoteId: string, record?: SyncRecord) {
    const id = record?.draft ?? remoteId
    return (await readAll<Draft>('drafts')).some(draft => draft.id === id)
  }

  private async forget(draft: string, synced: Record<string, string>) {
    await remove('preferences', recordId(draft))
    this.remoteIds.delete(draft)
    delete synced[draft]
  }

  /** Deletes a script here and remembers it, so the deletion reaches the server even if it happens offline. */
  async deleting(draft: string, action: () => Promise<void>) {
    // A pass already under way could otherwise bring the script straight back.
    this.leaving.add(draft)
    try {
      await this.active
      const record = (await readAll<SyncRecord>('preferences')).find(item => item.id === recordId(draft))
      if (record) {
        const marked: SyncRecord = { ...record, deleted: true }
        await put('preferences', marked)
      }
      await action()
    } finally { this.leaving.delete(draft) }
    this.touch()
  }

  async signIn(passphrase: string) {
    await call('POST', this.state.mode === 'setup' ? '/setup' : '/login', { passphrase })
    await this.run()
  }
  async signOut() {
    await call('POST', '/logout')
    this.set({ mode: 'signed-out' })
  }

  async restoreFromTrash(id: string) {
    await call('POST', `/drafts/${id}/restore`)
    await this.run()
  }

  private remoteId(draft: string) {
    const id = this.remoteIds.get(draft)
    if (!id) throw new Error('This script isn’t on the server yet.')
    return id
  }
  /** Makes sure the server holds the newest text before a version is named or replaced. */
  private async latest(draft: string) {
    await this.run()
    const revision = this.state.synced[draft]
    if (this.state.mode !== 'ready' || !revision) throw new Error('The server can’t be reached.')
    return revision
  }
  versions(draft: string) { return call<Version[]>('GET', `/drafts/${this.remoteId(draft)}/versions`) }
  async version(id: number) { return normalizeDraft(await call<Draft>('GET', `/versions/${id}`)) }
  async nameVersion(draft: string, label: string) {
    await this.latest(draft)
    await call('POST', `/drafts/${this.remoteId(draft)}/versions`, { label })
  }
  async restoreVersion(draft: string, version: number) {
    const expected = await this.latest(draft)
    await call('POST', `/versions/${version}/restore`, { expected })
    await this.run()
  }
}

export const sync = new ServerSync()
export const useServer = () => useSyncExternalStore(sync.subscribe, sync.read)
