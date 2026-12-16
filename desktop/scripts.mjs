// Copyright (c) 2026 Silverfox0338. Source-available under the Scene Margin License: see LICENSE.
// Keeps each script as its own file in the folder the writer chose, in the same format as a downloaded backup,
// so any one of them can also be imported on another computer.
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const ending = '.scenemargin.json'
const isId = value => typeof value === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(value)
/** "Pilot (first-script).scenemargin.json": the title for people, the id in brackets for the app. */
const idOf = file => file.endsWith(ending) ? /\(([a-zA-Z0-9-]{1,80})\)$/.exec(file.slice(0, -ending.length))?.[1] : undefined
const safeName = name => String(name ?? '').replace(/[<>:"/\\|?*\x00-\x1f()]/g, '-').replace(/[. ]+$/, '').trim().slice(0, 80) || 'Script'
const fileFor = draft => `${safeName(draft.name)} (${draft.id})${ending}`

export class ScriptFolder {
  /** @param {string} folder @param {(path: string) => Promise<void>} discard moves a deleted script's file out of the way */
  constructor(folder, discard) {
    this.folder = folder
    this.discard = discard
    this.queue = Promise.resolve()
  }

  /** One change at a time, so a check of the current revision still holds when the file is written. */
  serial(action) {
    const result = this.queue.then(action, action)
    this.queue = result.catch(() => {})
    return result
  }

  /** Every script file in the folder, newest first when the same script was copied in twice. */
  async scan() {
    await mkdir(this.folder, { recursive: true })
    const found = new Map()
    for (const file of await readdir(this.folder)) {
      const id = idOf(file)
      if (!id) continue
      let draft
      try {
        const data = JSON.parse(await readFile(join(this.folder, file), 'utf8'))
        draft = data?.kind === 'scenemargin-backup' ? data.draft : undefined
      } catch (error) {
        console.error(`Skipped ${file}: ${error.message}`)
        continue
      }
      if (!draft || draft.id !== id) continue
      const files = [...(found.get(id)?.files ?? []), file]
      const newest = !found.has(id) || (draft.updatedAt ?? 0) > (found.get(id).draft.updatedAt ?? 0) ? draft : found.get(id).draft
      found.set(id, { draft: newest, file: newest === draft ? file : found.get(id).file, files })
    }
    return found
  }

  read() {
    return this.serial(async () => [...(await this.scan()).values()].map(entry => entry.draft))
  }

  /** Writes or deletes one script, if it is still at the revision the app last saw. */
  write(id, expected, draft) {
    if (!isId(id) || (draft && draft.id !== id)) return Promise.reject(new Error('This script could not be saved.'))
    return this.serial(async () => {
      const current = (await this.scan()).get(id)
      if ((current ? current.draft.revision ?? '' : null) !== expected) {
        throw new Error('This project changed outside this window. Download a backup before reloading.')
      }
      const stale = current?.files ?? []
      if (draft) {
        const file = fileFor(draft)
        const path = join(this.folder, file)
        const temporary = join(this.folder, `.${file}.saving`)
        await writeFile(temporary, JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft }, null, 2))
        try { await rename(temporary, path) } catch (error) { await rm(temporary, { force: true }); throw error }
        // A renamed script leaves its old file behind, which already holds nothing the new one doesn't.
        for (const old of stale) if (old !== file) await rm(join(this.folder, old), { force: true })
      } else {
        for (const old of stale) await this.discard(join(this.folder, old))
      }
    })
  }
}
