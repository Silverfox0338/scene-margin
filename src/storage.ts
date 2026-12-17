import { createDraft, mainTab, object, parseBlocks, parseTemplate, string, type Draft } from './model'
import { parseDictionary } from './dictionary'
import { parseVariables } from './variables'
import { parseNpcs } from './npcs'
import { parseTabs } from './documentTabs'
import { parsePage, parseTitlePage } from './page'
import { parseRevisions } from './revisions'

type StoreName = 'drafts' | 'plugins' | 'preferences'

let databasePromise: Promise<IDBDatabase> | undefined

function database() {
  databasePromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('scenemargin', 1)
    request.onupgradeneeded = () => {
      for (const name of ['drafts', 'plugins', 'preferences']) request.result.createObjectStore(name, { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Another tab is blocking browser storage.'))
  }).catch(error => {
    databasePromise = undefined
    throw error
  })
  return databasePromise
}

async function access<T>(name: StoreName, mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database()
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(name, mode)
    const request = action(transaction.objectStore(name))
    transaction.oncomplete = () => resolve(request.result)
    transaction.onabort = () => reject(transaction.error ?? request.error ?? new Error('Browser storage failed.'))
  })
}

/** In the desktop app scripts are files in the writer's chosen folder. Plugins and preferences stay in app storage. */
const desktop = typeof window === 'undefined' ? undefined : window.sceneMarginDesktop

export function readAll<T>(name: StoreName) {
  if (name === 'drafts' && desktop) return desktop.readDrafts() as Promise<T[]>
  return access<T[]>(name, 'readonly', store => store.getAll())
}

export function put(name: StoreName, value: { id: string }) {
  return access(name, 'readwrite', store => store.put(value))
}

export function remove(name: StoreName, id: string) {
  return access(name, 'readwrite', store => store.delete(id))
}

export async function writeDraft(id: string, expected: string | null, draft?: Draft) {
  if (desktop) return desktop.writeDraft(id, expected, draft)
  const db = await database()
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('drafts', 'readwrite')
    const store = transaction.objectStore('drafts')
    const request = store.get(id)
    let reason: Error | undefined
    request.onsuccess = () => {
      const current = request.result as Draft | undefined
      if ((current ? current.revision ?? '' : null) !== expected) {
        reason = new Error('This project changed in another tab. Download a backup before reloading.')
        transaction.abort()
        return
      }
      if (draft) store.put(draft)
      else store.delete(id)
    }
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(reason ?? transaction.error ?? new Error('Browser storage could not save this project.'))
  })
}

export function download(name: string, content: string, type: string) {
  downloadBytes(name, content, type)
}

export function downloadBytes(name: string, content: string | Uint8Array, type: string) {
  const url = URL.createObjectURL(new Blob([content as BlobPart], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function fileName(draft: Draft) {
  return draft.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/[. ]+$/, '') || 'Script'
}

export function backup(draft: Draft) {
  download(`${fileName(draft)}.scenemargin.json`, JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft }, null, 2), 'application/json')
}

export async function restore(file: File): Promise<Draft> {
  if (file.size > 20_000_000) throw new Error('This backup is too large to import.')
  const data = object(JSON.parse(await file.text()))
  if (![1, 2, 3].includes(data.version as number) || data.kind !== 'scenemargin-backup') throw new Error('Choose a Scene Margin project backup.')
  const raw = object(data.draft)
  const template = parseTemplate(raw.template)
  const draft = createDraft(string(raw.name, 100, 'script title'), template)
  if (data.version !== 1) return { ...draft, tabs: parseTabs(raw.tabs, template),
    ...(raw.page === undefined ? {} : { page: parsePage(raw.page) }),
    ...(raw.titlePage === undefined ? {} : { titlePage: parseTitlePage(raw.titlePage) }),
    ...(raw.sceneNumbers === true ? { sceneNumbers: true } : {}),
    ...(parseDictionary(raw.dictionary).length ? { dictionary: parseDictionary(raw.dictionary) } : {}),
    ...(parseRevisions(raw.revisions) ? { revisions: parseRevisions(raw.revisions) } : {}),
    ...(parseVariables(raw.variables).length ? { variables: parseVariables(raw.variables) } : {}),
    ...(parseNpcs(raw.npcs).length ? { npcs: parseNpcs(raw.npcs) } : {}) }
  const blocks = parseBlocks(raw.blocks, template.kinds)
  return { ...draft, tabs: [mainTab(blocks.length ? blocks : [{ kind: template.kinds[0], text: '' }])] }
}
