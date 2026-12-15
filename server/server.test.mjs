// Run with: npm run test:server
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { request as rawRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const program = join(dirname(fileURLToPath(import.meta.url)), 'server.mjs')
const folder = mkdtempSync(join(tmpdir(), 'scenemargin-'))
const secret = randomBytes(12).toString('hex')
const environment = { ...process.env, SCENEMARGIN_SITE: join(folder, 'site'), SCENEMARGIN_DATA: join(folder, 'data'), SCENEMARGIN_PORT: '0', SCENEMARGIN_VERSION_MINUTES: '0' }
let child
let address
let cookie = ''

async function start() {
  child = spawn(process.execPath, [program], { env: environment })
  child.stderr.on('data', data => process.stderr.write(data))
  address = await new Promise((resolve, reject) => {
    child.stdout.on('data', data => { const match = String(data).match(/http:\S+(?=\/)/); if (match) resolve(match[0]) })
    child.on('exit', () => reject(new Error('The server stopped.')))
  })
}
const stop = () => new Promise(resolve => { child.on('exit', resolve); child.kill() })

async function call(method, path, body, headers = {}) {
  const response = await fetch(address + path, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body) })
  const text = await response.text()
  return { status: response.status, headers: response.headers, body: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text }
}
const draft = (id, revision, text, name = 'Harbor') => ({ id, revision, name, updatedAt: 1, template: { format: 'film' }, tabs: [{ id: 'main', blocks: [{ kind: 'action', text }] }] })
const put = (id, expected, value) => call('PUT', `/api/drafts/${id}`, { expected, draft: value })

before(async () => {
  mkdirSync(join(folder, 'site', 'assets'), { recursive: true })
  writeFileSync(join(folder, 'site', 'index.html'), '<!doctype html><title>Scene Margin</title>')
  writeFileSync(join(folder, 'site', 'assets', 'a.js'), 'export const value = 1\n'.repeat(50))
  writeFileSync(join(folder, 'secret.txt'), 'outside')
  await start()
})
after(async () => {
  if (child.exitCode === null) await stop()
  rmSync(folder, { recursive: true, force: true })
})

test('serves the site and nothing outside it', async () => {
  const page = await call('GET', '/')
  assert.equal(page.status, 200)
  assert.equal(page.headers.get('cache-control'), 'no-cache')
  const asset = await call('GET', '/assets/a.js')
  assert.match(asset.headers.get('cache-control'), /immutable/)
  assert.equal(asset.headers.get('content-encoding'), 'gzip')
  assert.equal((await call('GET', '/assets/a.js', undefined, { 'if-none-match': asset.headers.get('etag') })).status, 304)
  for (const path of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/..%5csecret.txt', '/../data/scripts.db', '/missing.js', '/%']) {
    // fetch tidies paths before sending, so this goes out exactly as written.
    const status = await new Promise((resolve, reject) => rawRequest(address, { path }, response => { response.resume(); resolve(response.statusCode) }).on('error', reject).end())
    assert.equal(status, 404, path)
  }
})

test('protects scripts with a passphrase', async () => {
  assert.deepEqual((await call('GET', '/api/status')).body, { server: 'scenemargin', configured: false, signedIn: false })
  assert.equal((await call('GET', '/api/drafts')).status, 401)
  assert.equal((await call('POST', '/api/setup', { passphrase: 'short' })).status, 400)
  assert.equal((await call('POST', '/api/setup', { passphrase: secret }, { origin: 'http://evil.example' })).status, 403)
  const setup = await call('POST', '/api/setup', { passphrase: secret })
  assert.equal(setup.status, 200)
  assert.match(setup.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/)
  assert.equal((await call('POST', '/api/setup', { passphrase: secret + 'x' })).status, 409)
  assert.equal((await call('GET', '/api/drafts')).status, 401)
  const login = await call('POST', '/api/login', { passphrase: secret })
  cookie = login.headers.get('set-cookie').split(';')[0]
  assert.deepEqual((await call('GET', '/api/drafts')).body, [])
  const rebound = await new Promise((resolve, reject) => rawRequest(address + '/api/status', { headers: { host: 'evil.example' } }, response => { response.resume(); resolve(response.statusCode) }).on('error', reject).end())
  assert.equal(rebound, 403)
})

test('refuses to overwrite a change from another device', async () => {
  assert.equal((await put('id-a', null, draft('id-a', 'r1', 'One'))).status, 200)
  assert.equal((await put('id-a', null, draft('id-a', 'r1', 'One'))).status, 200, 'the same save can repeat')
  assert.equal((await put('id-a', 'r1', draft('id-a', 'r2', 'Two'))).status, 200)
  const conflict = await put('id-a', 'r1', draft('id-a', 'r3', 'Three'))
  assert.equal(conflict.status, 409)
  assert.equal(conflict.body.current.revision, 'r2')
  assert.equal((await call('GET', '/api/drafts/id-a')).body.tabs[0].blocks[0].text, 'Two')
  assert.equal((await put('id-a', 'r2', { id: 'id-a', revision: 'r4' })).status, 400)
  assert.equal((await put('id-a', 'r2', draft('id-b', 'r4', 'Wrong ID'))).status, 400)
})

test('keeps versions and restores one without losing the current text', async () => {
  await call('POST', '/api/drafts/id-a/versions', { label: 'First pass' })
  await put('id-a', 'r2', draft('id-a', 'r5', 'Five'))
  let versions = (await call('GET', '/api/drafts/id-a/versions')).body
  const named = versions.find(version => version.label === 'First pass')
  assert.equal(named.automatic, false)
  assert.equal((await call('GET', `/api/versions/${named.id}`)).body.tabs[0].blocks[0].text, 'Two')
  assert.equal((await call('POST', `/api/versions/${named.id}/restore`, { expected: 'r2' })).status, 409)
  assert.equal((await call('POST', `/api/versions/${named.id}/restore`, { expected: 'r5' })).status, 200)
  assert.equal((await call('GET', '/api/drafts/id-a')).body.tabs[0].blocks[0].text, 'Two')
  versions = (await call('GET', '/api/drafts/id-a/versions')).body
  assert.equal(versions[0].label, 'Before restoring')
  assert.equal((await call('GET', `/api/versions/${versions[0].id}`)).body.tabs[0].blocks[0].text, 'Five')
})

test('moves scripts to the trash and back, and survives a restart', async () => {
  const { revision } = (await call('GET', '/api/drafts')).body[0]
  assert.equal((await call('DELETE', '/api/drafts/id-a', { expected: 'old' })).status, 409)
  assert.equal((await call('DELETE', '/api/drafts/id-a', { expected: revision })).status, 200)
  assert.equal((await call('GET', '/api/drafts/id-a')).status, 404)
  await stop()
  await start()
  assert.ok((await call('GET', '/api/drafts')).body[0].deleted)
  assert.equal((await call('POST', '/api/drafts/id-a/restore', {})).status, 200)
  assert.equal((await call('GET', '/api/drafts/id-a')).body.tabs[0].blocks[0].text, 'Two')
  assert.equal(readdirSync(join(folder, 'data', 'snapshots')).length, 1)
})

test('empties old trash but remembers the deletion', async () => {
  await put('id-old', null, draft('id-old', 'r1', 'Old'))
  await call('DELETE', '/api/drafts/id-old', { expected: 'r1' })
  await stop()
  const database = new DatabaseSync(join(folder, 'data', 'scripts.db'))
  database.prepare('UPDATE drafts SET deleted = ? WHERE id = ?').run(Date.now() - 31 * 86_400_000, 'id-old')
  database.close()
  await start()
  await new Promise(resolve => setTimeout(resolve, 200))
  const row = (await call('GET', '/api/drafts')).body.find(item => item.id === 'id-old')
  assert.equal(row.kept, false)
  assert.equal((await call('POST', '/api/drafts/id-old/restore', {})).status, 404)
})

test('slows down guessing and can be reset from the server', async () => {
  for (let attempt = 0; attempt < 5; attempt++) assert.equal((await call('POST', '/api/login', { passphrase: 'wrong guess' })).status, 403)
  assert.equal((await call('POST', '/api/login', { passphrase: secret })).status, 429)
  await stop()
  const reset = spawnSync(process.execPath, [program, 'reset-passphrase'], { env: environment, encoding: 'utf8' })
  assert.match(reset.stdout, /Passphrase cleared/)
  await start()
  assert.equal((await call('GET', '/api/drafts')).status, 401)
  assert.equal((await call('POST', '/api/setup', { passphrase: secret })).status, 200)
})
