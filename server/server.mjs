// Copyright (c) 2026 Silverfox0338. Source-available under the Scene Margin License: see LICENSE.
// Scene Margin's site and script storage. Uses only what ships with Node 24.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { copyFile, readdir, readFile, realpath, rename, rm, stat } from 'node:fs/promises'
import { createServer as createPlainServer } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { isIP } from 'node:net'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'
import { gzip } from 'node:zlib'

const here = dirname(fileURLToPath(import.meta.url))
const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    host: { type: 'string' }, port: { type: 'string' }, 'tls-cert': { type: 'string' }, 'tls-key': { type: 'string' },
    'redirect-port': { type: 'string' }, 'behind-proxy': { type: 'boolean' }, 'allow-host': { type: 'string', multiple: true },
    'backup-dir': { type: 'string', multiple: true }, 'backup-keep': { type: 'string' }, 'check-backups-days': { type: 'string' },
  },
})
const optional = (option, variable) => options[option] ?? (process.env[variable] || undefined)
const settings = {
  site: resolve(process.env.SCENEMARGIN_SITE ?? join(here, 'site')),
  data: resolve(process.env.SCENEMARGIN_DATA ?? join(here, 'data')),
  host: options.host ?? process.env.SCENEMARGIN_HOST ?? '127.0.0.1',
  port: Number(options.port ?? process.env.SCENEMARGIN_PORT ?? 8787),
  // Minutes between automatic versions. Tests shorten it.
  versionMinutes: Number(process.env.SCENEMARGIN_VERSION_MINUTES ?? 10),
  // A certificate and its private key, in PEM files, turn on HTTPS.
  tlsCert: optional('tls-cert', 'SCENEMARGIN_TLS_CERT'),
  tlsKey: optional('tls-key', 'SCENEMARGIN_TLS_KEY'),
  // A plain HTTP port that only sends visitors to the HTTPS address.
  redirectPort: optional('redirect-port', 'SCENEMARGIN_REDIRECT_PORT'),
  // Behind Caddy, nginx or another proxy that handles HTTPS and says so in X-Forwarded-Proto.
  behindProxy: options['behind-proxy'] ?? ['1', 'true', 'yes'].includes((process.env.SCENEMARGIN_BEHIND_PROXY ?? '').toLowerCase()),
  // Domain names that may reach the API, besides addresses and home-network names.
  allowedHosts: new Set([...(options['allow-host'] ?? []), ...(process.env.SCENEMARGIN_ALLOWED_HOSTS ?? '').split(',')]
    .map(name => name.trim().toLowerCase()).filter(Boolean)),
  // Seconds between checks for a renewed certificate. Tests shorten it.
  tlsCheckSeconds: Number(process.env.SCENEMARGIN_TLS_CHECK_SECONDS ?? 60),
  // Folders on other storage (a USB drive, a NAS mount) that get a copy of each daily snapshot.
  backupFolders: [...(options['backup-dir'] ?? []), ...(process.env.SCENEMARGIN_BACKUP_DIR ?? '').split(',')]
    .map(folder => folder.trim()).filter(Boolean).map(folder => resolve(folder)),
  // How many daily copies each backup folder keeps.
  backupKeep: Number(optional('backup-keep', 'SCENEMARGIN_BACKUP_KEEP') ?? 14),
  // Days between checks that every snapshot and backup copy can be restored. 0 turns the checks off.
  checkBackupsDays: Number(optional('check-backups-days', 'SCENEMARGIN_CHECK_BACKUPS_DAYS') ?? 7),
  // Set by the desktop app, which runs this server privately and passes each request on with this secret.
  desktopToken: process.env.SCENEMARGIN_DESKTOP_TOKEN || undefined,
}
function refuseSettings(message) {
  console.error(message)
  process.exit(1)
}
if (!settings.tlsCert !== !settings.tlsKey) refuseSettings('Give both a certificate (--tls-cert) and its private key (--tls-key) to use HTTPS.')
if (settings.redirectPort !== undefined && !settings.tlsCert) refuseSettings('--redirect-port sends visitors to HTTPS, so it needs --tls-cert and --tls-key.')
if (settings.tlsCert && settings.behindProxy) refuseSettings('Use either --tls-cert or --behind-proxy. When a proxy handles HTTPS, leave the certificate to it.')
if (!Number.isInteger(settings.backupKeep) || settings.backupKeep < 1) refuseSettings('--backup-keep is the number of daily copies to keep, so it needs a whole number of at least 1.')
if (!Number.isFinite(settings.checkBackupsDays) || settings.checkBackupsDays < 0) refuseSettings('--check-backups-days is the number of days between backup checks, so it needs a number of at least 0 (0 turns them off).')
if (optional('backup-keep', 'SCENEMARGIN_BACKUP_KEEP') !== undefined && !settings.backupFolders.length) refuseSettings('--backup-keep sets how many copies a backup folder keeps, so it needs --backup-dir.')
const snapshotFolder = join(settings.data, 'snapshots')
if (settings.backupFolders.includes(snapshotFolder)) refuseSettings('The backup folder must not be the snapshot folder. Choose a folder on other storage.')

const minute = 60_000
const day = 24 * 60 * minute
const bodyLimit = 25_000_000
const trashDays = 30
const snapshotCount = 14
const sessionDays = 180
const cookieName = 'scenemargin'

const deriveKey = promisify(scrypt)
const compress = promisify(gzip)

mkdirSync(settings.data, { recursive: true, mode: 0o700 })
const database = new DatabaseSync(join(settings.data, 'scripts.db'))
database.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = FULL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, seen INTEGER NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS drafts (
    id TEXT PRIMARY KEY, revision TEXT NOT NULL, name TEXT NOT NULL, saved INTEGER NOT NULL, deleted INTEGER, body TEXT
  ) STRICT;
  CREATE TABLE IF NOT EXISTS versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, draft TEXT NOT NULL, revision TEXT NOT NULL, saved INTEGER NOT NULL,
    label TEXT, automatic INTEGER NOT NULL, body TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS versions_by_draft ON versions (draft, saved);
`)

const statements = new Map()
function sql(text) {
  if (!statements.has(text)) statements.set(text, database.prepare(text))
  return statements.get(text)
}
function transaction(action) {
  database.exec('BEGIN IMMEDIATE')
  try {
    const result = action()
    database.exec('COMMIT')
    return result
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

if (positionals[0] === 'reset-passphrase') {
  transaction(() => {
    sql("DELETE FROM settings WHERE name = 'passphrase'").run()
    sql('DELETE FROM sessions').run()
  })
  database.close()
  console.log('Passphrase cleared and every browser signed out. Open the site to choose a new one. Scripts were not changed.')
  process.exit(0)
}

class Refusal extends Error {
  constructor(status, message, details) {
    super(message)
    this.status = status
    this.details = details
  }
}

/* Passphrase and sessions */
const keyOptions = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const passphrase = () => sql("SELECT value FROM settings WHERE name = 'passphrase'").get()?.value
const hashToken = token => createHash('sha256').update(token).digest('hex')

async function checkPassphrase(text, stored) {
  const [salt, key] = stored.split(':').map(part => Buffer.from(part, 'base64'))
  return timingSafeEqual(await deriveKey(text.normalize('NFKC'), salt, key.length, keyOptions), key)
}

let failures = 0
let lockedUntil = 0
let checking = false
function limitAttempts() {
  if (checking || Date.now() < lockedUntil) throw new Refusal(429, 'Too many attempts. Wait a little and try again.')
}
function recordAttempt(correct) {
  failures = correct ? 0 : failures + 1
  // Five free tries, then 30 seconds doubling to 15 minutes.
  if (failures >= 5) lockedUntil = Date.now() + Math.min(15 * minute, 30_000 * 2 ** (failures - 5))
}

function readPassphrase(body) {
  const text = body?.passphrase
  if (typeof text !== 'string' || text.length > 200) throw new Refusal(400, 'Enter a passphrase.')
  return text
}

function sessionToken(request) {
  const cookie = (request.headers.cookie ?? '').split(';').map(item => item.trim()).find(item => item.startsWith(`${cookieName}=`))
  return cookie ? hashToken(cookie.slice(cookieName.length + 1)) : undefined
}
/** The desktop app signs every request with its secret instead of a passphrase, since only it can reach this server. */
function fromDesktop(request) {
  const given = request.headers['x-scenemargin-desktop']
  if (!settings.desktopToken || typeof given !== 'string') return false
  return timingSafeEqual(Buffer.from(hashToken(given), 'hex'), Buffer.from(hashToken(settings.desktopToken), 'hex'))
}
function signedIn(request) {
  if (fromDesktop(request)) return true
  const token = sessionToken(request)
  const session = token && sql('SELECT seen FROM sessions WHERE token = ?').get(token)
  if (!session || session.seen < Date.now() - sessionDays * day) return false
  if (session.seen < Date.now() - day) sql('UPDATE sessions SET seen = ? WHERE token = ?').run(Date.now(), token)
  return true
}
/** Whether the browser reached the site over HTTPS, here or at a trusted proxy in front. */
function secureRequest(request) {
  if (settings.tlsCert) return true
  return settings.behindProxy && String(request.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase() === 'https'
}
// A browser only keeps a Secure cookie over HTTPS, so plain HTTP on the home network leaves it off.
const cookie = (request, value, seconds) => ({
  'Set-Cookie': `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secureRequest(request) ? '; Secure' : ''}`,
})
function startSession(request) {
  const token = randomBytes(32).toString('base64url')
  sql('INSERT INTO sessions (token, seen) VALUES (?, ?)').run(hashToken(token), Date.now())
  return cookie(request, token, sessionDays * 24 * 3600)
}

/* Scripts */
const isId = value => typeof value === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(value)
const findDraft = id => sql('SELECT * FROM drafts WHERE id = ?').get(id)
const describe = ({ id, revision, name, saved, deleted }) => ({ id, revision, name, saved, deleted: deleted ?? null })

function expectRevision(row, expected) {
  if ((row?.revision ?? null) !== (expected ?? null)) throw new Refusal(409, 'This script changed on another device.', { current: row ? describe(row) : null })
}

function readDraft(value, id) {
  if (typeof value !== 'object' || !value || value.id !== id || !isId(value.revision) || typeof value.name !== 'string' || !value.name.trim() || value.name.length > 200
    || typeof value.template !== 'object' || !value.template || !Array.isArray(value.tabs) || !value.tabs.length) throw new Refusal(400, 'This script could not be read.')
  return value
}

function keepVersion(row, label, automatic) {
  const latest = sql('SELECT id, revision, label FROM versions WHERE draft = ? ORDER BY id DESC LIMIT 1').get(row.id)
  if (latest?.revision === row.revision) {
    if (label && !latest.label) sql('UPDATE versions SET label = ?, automatic = ? WHERE id = ?').run(label, automatic ? 1 : 0, latest.id)
    if (automatic || !latest.label) return
  }
  sql('INSERT INTO versions (draft, revision, saved, label, automatic, body) VALUES (?, ?, ?, ?, ?, ?)')
    .run(row.id, row.revision, row.saved, label, automatic ? 1 : 0, row.body)
}

/** Keeps every automatic version for a day, hourly ones for a week, then daily ones for 90 days. Named versions stay. */
function thinVersions(id) {
  const now = Date.now()
  const kept = new Set()
  for (const { id: version, saved } of sql('SELECT id, saved FROM versions WHERE draft = ? AND automatic = 1 ORDER BY saved DESC').all(id)) {
    const age = now - saved
    if (age < day) continue
    const slot = age < 7 * day ? `h${Math.floor(saved / (60 * minute))}` : age < 90 * day ? `d${Math.floor(saved / day)}` : undefined
    if (slot && !kept.has(slot)) kept.add(slot)
    else sql('DELETE FROM versions WHERE id = ?').run(version)
  }
}

function saveDraft(id, expected, value) {
  const draft = readDraft(value, id)
  const body = JSON.stringify(draft)
  return transaction(() => {
    const row = findDraft(id)
    // The same save can arrive twice when a connection drops before the reply.
    if (row?.revision === draft.revision) return { revision: draft.revision }
    expectRevision(row, expected)
    if (row?.body) {
      const latest = sql('SELECT MAX(kept) AS kept FROM (SELECT saved AS kept FROM versions WHERE draft = ?)').get(id).kept
      const since = latest ?? sql('SELECT value FROM settings WHERE name = ?').get(`started:${id}`)?.value ?? 0
      // Keeps the text as it stood before this stretch of editing.
      if (Date.now() - Number(since) >= settings.versionMinutes * minute) {
        keepVersion(row, null, true)
        thinVersions(id)
      }
    } else sql('INSERT OR REPLACE INTO settings (name, value) VALUES (?, ?)').run(`started:${id}`, String(Date.now()))
    sql(`INSERT INTO drafts (id, revision, name, saved, deleted, body) VALUES (?, ?, ?, ?, NULL, ?)
      ON CONFLICT (id) DO UPDATE SET revision = excluded.revision, name = excluded.name, saved = excluded.saved, deleted = NULL, body = excluded.body`)
      .run(id, draft.revision, draft.name, Date.now(), body)
    return { revision: draft.revision }
  })
}

const newRevision = () => `id-${randomBytes(12).toString('hex')}`

/** Puts a body in place under a fresh revision, so every device notices the change. */
function replaceBody(id, body) {
  const draft = { ...JSON.parse(body), id, revision: newRevision(), updatedAt: Date.now() }
  sql('UPDATE drafts SET revision = ?, name = ?, saved = ?, deleted = NULL, body = ? WHERE id = ?').run(draft.revision, draft.name, Date.now(), JSON.stringify(draft), id)
  return draft
}

function emptyTrash() {
  transaction(() => {
    const before = Date.now() - trashDays * day
    for (const { id } of sql('SELECT id FROM drafts WHERE deleted < ? AND body IS NOT NULL').all(before)) {
      // The bare record stays, so a device that was away for months knows the script was deleted.
      sql('UPDATE drafts SET body = NULL WHERE id = ?').run(id)
      sql('DELETE FROM versions WHERE draft = ?').run(id)
      sql('DELETE FROM settings WHERE name = ?').run(`started:${id}`)
    }
    sql('DELETE FROM sessions WHERE seen < ?').run(Date.now() - sessionDays * day)
  })
}

const snapshotName = /^\d{4}-\d\d-\d\d\.db$/
function snapshot() {
  const folder = snapshotFolder
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const file = join(folder, `${new Date().toISOString().slice(0, 10)}.db`)
  if (!existsSync(file)) {
    const partial = `${file}.partial`
    rmSync(partial, { force: true })
    database.prepare('VACUUM INTO ?').run(partial)
    renameSync(partial, file)
  }
  const files = readdirSync(folder).filter(name => snapshotName.test(name)).sort()
  for (const name of files.slice(0, -snapshotCount)) rmSync(join(folder, name))
}

/* Backups: copies of the daily snapshots on other storage */
const backupProblems = new Map()
let backingUp = false

async function fileHash(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

/** Copies the snapshots a folder lacks, checks each copy, and trims the folder to backupKeep. Returns how many it copied. */
async function backUpTo(folder, snapshots) {
  // A missing folder usually means a drive that isn't mounted. Making it would put the copies back on this disk.
  const info = await stat(folder).catch(() => undefined)
  if (!info?.isDirectory()) throw new Error(`${folder} isn't there. Check that its drive is connected and mounted.`)
  const names = await readdir(folder)
  for (const name of names.filter(name => snapshotName.test(name.replace(/\.partial$/, '')) && name.endsWith('.partial'))) await rm(join(folder, name), { force: true })
  const present = new Set(names.filter(name => snapshotName.test(name)))
  let copied = 0
  for (const name of snapshots.slice(-settings.backupKeep)) {
    if (present.has(name)) continue
    const source = join(snapshotFolder, name)
    const target = join(folder, name)
    const partial = `${target}.partial`
    await copyFile(source, partial)
    if (await fileHash(source) !== await fileHash(partial)) {
      await rm(partial, { force: true })
      throw new Error(`The copy of ${name} didn't match the snapshot.`)
    }
    await rename(partial, target)
    present.add(name)
    copied++
  }
  // Only snapshot names are trimmed, so anything else kept in the folder stays.
  for (const name of [...present].sort().slice(0, -settings.backupKeep)) await rm(join(folder, name))
  return copied
}

async function backUp() {
  if (!settings.backupFolders.length || backingUp) return
  backingUp = true
  try {
    const snapshots = (await readdir(snapshotFolder).catch(() => [])).filter(name => snapshotName.test(name)).sort()
    for (const folder of settings.backupFolders) {
      try {
        const copied = await backUpTo(folder, snapshots)
        if (backupProblems.has(folder)) console.log(`Backups to ${folder} are working again.`)
        backupProblems.delete(folder)
        if (copied) console.log(`Backed up ${copied} snapshot${copied === 1 ? '' : 's'} to ${folder}.`)
      } catch (error) {
        // Logged when it starts and when it changes, not every hour.
        if (backupProblems.get(folder) !== error.message) console.error(`Backup to ${folder} failed: ${error.message}`)
        backupProblems.set(folder, error.message)
      }
    }
  } finally {
    backingUp = false
  }
}

/* Backup checks: opening every snapshot and copy, as a restore would */

/** Why a snapshot couldn't be restored from, or nothing when it can. */
function restoreProblem(file) {
  let copy
  try {
    copy = new DatabaseSync(file, { readOnly: true })
    const health = copy.prepare('PRAGMA quick_check').all().map(row => Object.values(row)[0])
    if (health.join() !== 'ok') return `the database is damaged (${health.slice(0, 3).join('; ')})`
    if (!copy.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'drafts'").get()) return 'it has no scripts table'
    for (const { id, body } of copy.prepare('SELECT id, body FROM drafts WHERE body IS NOT NULL').iterate()) {
      let draft
      try { draft = JSON.parse(body) } catch { return `script ${id} can't be read` }
      if (typeof draft?.name !== 'string' || !(Array.isArray(draft.tabs) || Array.isArray(draft.blocks))) return `script ${id} is incomplete`
    }
  } catch (error) {
    return error.message.replace(/\.$/, '')
  } finally {
    try { copy?.close() } catch { /* already closed */ }
  }
}

let lastBackupCheck = 0
/** Opens every snapshot and every backup copy and reads each script in it. Logs the result. */
async function checkBackups() {
  lastBackupCheck = Date.now()
  let checked = 0
  const problems = []
  for (const folder of [snapshotFolder, ...settings.backupFolders]) {
    const names = (await readdir(folder).catch(() => [])).filter(name => snapshotName.test(name)).sort()
    for (const name of names) {
      // Lets requests through between files.
      await new Promise(resolve => setImmediate(resolve))
      const problem = restoreProblem(join(folder, name))
      checked++
      if (problem) problems.push(`${join(folder, name)}: ${problem}`)
    }
  }
  if (!checked) return
  if (!problems.length) console.log(`Checked ${checked} backup${checked === 1 ? '' : 's'}. All can be restored.`)
  else {
    console.error(`Checked ${checked} backup${checked === 1 ? '' : 's'}. ${problems.length} can't be restored:`)
    for (const problem of problems) console.error(`  ${problem}`)
  }
}

function upkeep() {
  for (const task of [emptyTrash, snapshot]) {
    try { task() } catch (error) { console.error(`Upkeep failed (${task.name}):`, error.message) }
  }
  backUp().then(() => {
    // Once at start, then every few days, after the day's copies are made.
    if (settings.checkBackupsDays && Date.now() - lastBackupCheck >= settings.checkBackupsDays * day) return checkBackups()
  }).catch(error => console.error('Upkeep failed (backUp):', error.message))
}

/* Requests */
async function readBody(request) {
  if (!/^application\/json\b/.test(request.headers['content-type'] ?? '')) throw new Refusal(415, 'Send JSON.')
  if (Number(request.headers['content-length']) > bodyLimit) throw new Refusal(413, 'This script is too large to save on the server.')
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > bodyLimit) throw new Refusal(413, 'This script is too large to save on the server.')
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw new Refusal(400, 'This request could not be read.') }
}

async function api(request, path) {
  const { method } = request
  const route = `${method} ${path}`
  if (route === 'GET /status') return { server: 'scenemargin', configured: !!settings.desktopToken || !!passphrase(), signedIn: signedIn(request) }

  if (route === 'POST /setup') {
    const text = readPassphrase(await readBody(request))
    if (text.trim().length < 8) throw new Refusal(400, 'Use at least 8 characters.')
    const salt = randomBytes(16)
    const key = await deriveKey(text.normalize('NFKC'), salt, 32, keyOptions)
    const added = sql("INSERT OR IGNORE INTO settings (name, value) VALUES ('passphrase', ?)").run(`${salt.toString('base64')}:${key.toString('base64')}`)
    if (!added.changes) throw new Refusal(409, 'A passphrase is already set. Sign in with it.')
    return { body: { signedIn: true }, headers: startSession(request) }
  }
  if (route === 'POST /login') {
    const text = readPassphrase(await readBody(request))
    const stored = passphrase()
    if (!stored) throw new Refusal(409, 'Choose a passphrase first.')
    limitAttempts()
    checking = true
    let correct = false
    try { correct = await checkPassphrase(text, stored) } finally { checking = false }
    recordAttempt(correct)
    if (!correct) throw new Refusal(403, 'That passphrase isn’t right.')
    return { body: { signedIn: true }, headers: startSession(request) }
  }

  if (!signedIn(request)) throw new Refusal(401, 'Sign in to reach scripts on the server.')
  if (route === 'POST /logout') {
    sql('DELETE FROM sessions WHERE token = ?').run(sessionToken(request))
    return { body: { signedIn: false }, headers: cookie(request, '', 0) }
  }
  if (route === 'GET /drafts') return sql('SELECT id, revision, name, saved, deleted, body IS NOT NULL AS kept FROM drafts').all().map(row => ({ ...describe(row), kept: !!row.kept }))

  const [, section, id, action, extra] = path.split('/')
  if (extra !== undefined || !isId(id)) throw new Refusal(404, 'Not found.')
  if (section === 'drafts' && !action) {
    if (method === 'GET') {
      const row = findDraft(id)
      if (!row?.body || row.deleted) throw new Refusal(404, 'This script isn’t on the server.')
      return JSON.parse(row.body)
    }
    if (method === 'PUT') {
      const { expected, draft } = await readBody(request)
      return saveDraft(id, expected, draft)
    }
    if (method === 'DELETE') {
      const { expected } = await readBody(request)
      return transaction(() => {
        const row = findDraft(id)
        if (!row || row.deleted) return { deleted: true }
        expectRevision(row, expected)
        sql('UPDATE drafts SET deleted = ?, revision = ? WHERE id = ?').run(Date.now(), newRevision(), id)
        return { deleted: true }
      })
    }
  }
  if (section === 'drafts' && action === 'restore' && method === 'POST') {
    await readBody(request)
    return transaction(() => {
      const row = findDraft(id)
      if (!row?.body) throw new Refusal(404, 'This script is no longer in the trash.')
      return row.deleted ? { revision: replaceBody(id, row.body).revision } : { revision: row.revision }
    })
  }
  if (section === 'drafts' && action === 'versions') {
    if (method === 'GET') return sql('SELECT id, saved, label, automatic FROM versions WHERE draft = ? ORDER BY id DESC').all(id).map(row => ({ ...row, automatic: !!row.automatic }))
    if (method === 'POST') {
      const { label } = await readBody(request)
      if (typeof label !== 'string' || !label.trim() || label.length > 80) throw new Refusal(400, 'Enter a name of up to 80 characters.')
      return transaction(() => {
        const row = findDraft(id)
        if (!row?.body) throw new Refusal(404, 'This script isn’t on the server.')
        keepVersion(row, label.trim(), false)
        return { saved: true }
      })
    }
  }
  if (section === 'versions' && /^\d+$/.test(id)) {
    const version = sql('SELECT draft, body FROM versions WHERE id = ?').get(Number(id))
    if (!version) throw new Refusal(404, 'This version is no longer available.')
    if (method === 'GET' && !action) return JSON.parse(version.body)
    if (method === 'POST' && action === 'restore') {
      const { expected } = await readBody(request)
      return transaction(() => {
        const row = findDraft(version.draft)
        expectRevision(row, expected)
        keepVersion(row, 'Before restoring', false)
        return { revision: replaceBody(version.draft, version.body).revision }
      })
    }
  }
  throw new Refusal(404, 'Not found.')
}

/* Site files */
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
}
const compressible = new Set(['.html', '.js', '.css', '.json', '.txt', '.svg', '.wasm', '.webmanifest'])
const files = new Map()

async function siteFile(path) {
  let name
  try { name = decodeURIComponent(path) } catch { return }
  if (name.includes('\0') || name.split(/[/\\]/).some(part => part.startsWith('.'))) return
  const file = join(settings.site, name.endsWith('/') ? `${name}index.html` : name)
  let information
  try {
    const root = await realpath(settings.site)
    const real = await realpath(file)
    if (!real.startsWith(root + sep)) return
    information = await stat(real)
  } catch { return }
  if (!information.isFile()) return
  const cached = files.get(file)
  if (cached?.modified === information.mtimeMs) return cached
  const extension = extname(file)
  const content = await readFile(file)
  const entry = {
    content, modified: information.mtimeMs, type: types[extension] ?? 'application/octet-stream',
    tag: `"${createHash('sha256').update(content).digest('base64url').slice(0, 22)}"`,
    compressed: compressible.has(extension) ? await compress(content) : undefined,
  }
  files.set(file, entry)
  return entry
}

async function serveSite(request, response, path) {
  if (request.method !== 'GET' && request.method !== 'HEAD') throw new Refusal(405, 'Not allowed.')
  const file = await siteFile(path)
  if (!file) throw new Refusal(404, 'Not found.')
  const zipped = file.compressed && /\bgzip\b/.test(request.headers['accept-encoding'] ?? '')
  const content = zipped ? file.compressed : file.content
  const headers = {
    'Content-Type': file.type, ETag: file.tag, Vary: 'Accept-Encoding',
    'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  }
  if (request.headers['if-none-match'] === file.tag) { response.writeHead(304, headers).end(); return }
  response.writeHead(200, { ...headers, 'Content-Length': content.length, ...(zipped ? { 'Content-Encoding': 'gzip' } : {}) })
  response.end(request.method === 'HEAD' ? undefined : content)
}

function hostName(host) {
  try { return new URL(`http://${host}`).hostname.replace(/^\[|\]$/g, '') } catch { return '' }
}
/** Only home-network names and the names given with --allow-host may reach the API, so another website can't point its own domain here. */
function knownHost(host) {
  const name = hostName(host ?? '').toLowerCase()
  return !!name && (isIP(name) > 0 || !name.includes('.') || name.endsWith('.local') || name.endsWith('.home.arpa') || settings.allowedHosts.has(name))
}

async function respond(request, response) {
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Referrer-Policy', 'no-referrer')
  response.setHeader('X-Frame-Options', 'DENY')
  const path = (request.url ?? '/').split('?')[0]
  try {
    if (!path.startsWith('/api/')) { await serveSite(request, response, path); return }
    response.setHeader('Cache-Control', 'no-store')
    const { origin, host } = request.headers
    const scheme = secureRequest(request) ? 'https' : 'http'
    if (!knownHost(host) || (origin && origin !== `${scheme}://${host}`)) throw new Refusal(403, 'This request came from another site.')
    const result = await api(request, path.slice(4))
    const { body, headers } = result.headers ? result : { body: result, headers: {} }
    response.writeHead(200, { 'Content-Type': types['.json'], ...headers })
    response.end(JSON.stringify(body))
  } catch (error) {
    const refused = error instanceof Refusal
    if (!refused) console.error(`${request.method} ${path}:`, error)
    if (response.headersSent) { response.destroy(); return }
    // A body that was refused part-way leaves unread data on the connection.
    if (!request.complete) response.setHeader('Connection', 'close')
    response.writeHead(refused ? error.status : 500, { 'Content-Type': types['.json'] })
    response.end(JSON.stringify({ error: refused ? error.message : 'The server had a problem.', ...(refused ? error.details : {}) }))
  }
}

/* HTTPS */
const certificateStamp = () => [settings.tlsCert, settings.tlsKey].map(file => statSync(file).mtimeMs).join(':')
function readCertificate() {
  return { cert: readFileSync(settings.tlsCert), key: readFileSync(settings.tlsKey) }
}

let server
let certificate
if (settings.tlsCert) {
  try {
    certificate = { stamp: certificateStamp(), tried: undefined }
    server = createSecureServer(readCertificate(), respond)
  } catch (error) {
    refuseSettings(`The certificate or private key could not be used: ${error.message}`)
  }
} else server = createPlainServer(respond)

/** Picks up a renewed certificate without a restart. A half-written or broken pair keeps the current one in use. */
function reloadCertificate() {
  let stamp
  try { stamp = certificateStamp() } catch (error) {
    if (certificate.tried !== 'missing') console.error('The certificate files could not be read:', error.message)
    certificate.tried = 'missing'
    return
  }
  if (stamp === certificate.stamp || stamp === certificate.tried) return
  try {
    server.setSecureContext(readCertificate())
    certificate.stamp = stamp
    certificate.tried = undefined
    console.log('Loaded the renewed certificate.')
  } catch (error) {
    certificate.tried = stamp
    console.error('The renewed certificate could not be used, so the previous one stays in use:', error.message)
  }
}

/** Answers plain HTTP with a move to the HTTPS address, so old bookmarks keep working. */
const redirector = settings.redirectPort === undefined ? undefined : createPlainServer((request, response) => {
  const name = knownHost(request.headers.host) ? hostName(request.headers.host) : settings.host
  const port = server.address()?.port ?? settings.port
  const target = `https://${isIP(name) === 6 ? `[${name}]` : name}${port === 443 ? '' : `:${port}`}${request.url?.startsWith('/') ? request.url : '/'}`
  response.writeHead(301, { Location: target, 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' })
  response.end(`Scene Margin has moved to ${target}\n`)
})

/** After a reboot the network address can appear a little later than this program. */
function retryAddress(listener, listen) {
  listener.on('error', error => {
    if (error.code === 'EADDRNOTAVAIL') { setTimeout(listen, 2000); return }
    console.error(error.message)
    process.exit(1)
  })
}
const listen = () => server.listen(settings.port, settings.host)
retryAddress(server, listen)
server.on('listening', () => {
  console.log(`Scene Margin is at ${settings.tlsCert ? 'https' : 'http'}://${settings.host}:${server.address().port}/`)
  if (settings.behindProxy) console.log('Trusting X-Forwarded-Proto from the proxy in front of this server.')
  for (const folder of settings.backupFolders) {
    let sameDrive = false
    try { sameDrive = statSync(folder).dev === statSync(settings.data).dev } catch { /* reported when the backup runs */ }
    console.log(`Backing up daily snapshots to ${folder}, keeping ${settings.backupKeep}.`)
    if (sameDrive) console.warn(`${folder} is on the same drive as the scripts, so it won't protect them if that drive fails.`)
  }
  upkeep()
  // Tells the desktop app which port was free.
  process.parentPort?.postMessage({ listening: server.address().port })
})
listen()
setInterval(upkeep, 60 * minute).unref()
if (certificate) setInterval(reloadCertificate, settings.tlsCheckSeconds * 1000).unref()

if (redirector) {
  const listenRedirect = () => redirector.listen(Number(settings.redirectPort), settings.host)
  retryAddress(redirector, listenRedirect)
  redirector.on('listening', () => console.log(`Plain HTTP on port ${redirector.address().port} sends visitors to HTTPS.`))
  listenRedirect()
}

function stop() {
  redirector?.close()
  server.close(() => { database.close(); process.exit(0) })
  for (const listener of [server, redirector]) listener?.closeIdleConnections()
  setTimeout(() => { for (const listener of [server, redirector]) listener?.closeAllConnections() }, 2000).unref()
}
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
process.parentPort?.on('message', ({ data }) => { if (data === 'stop') stop() })
