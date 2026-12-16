// Run with: npm run test:server
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const program = join(dirname(fileURLToPath(import.meta.url)), 'server.mjs')
const folder = mkdtempSync(join(tmpdir(), 'scenemargin-backup-'))
const running = new Set()
const today = `${new Date().toISOString().slice(0, 10)}.db`

function environment(name, extra = {}) {
  return { ...process.env, SCENEMARGIN_SITE: join(folder, 'site'), SCENEMARGIN_DATA: join(folder, name), SCENEMARGIN_PORT: '0', SCENEMARGIN_HOST: '127.0.0.1', ...extra }
}

/** Starts a server and resolves with its output once a line matches the pattern. */
function startUntil(args, env, pattern) {
  const child = spawn(process.execPath, [program, ...args], { env })
  running.add(child)
  let output = ''
  return new Promise((resolve, reject) => {
    const check = () => { if (pattern.test(output)) resolve({ output, address: output.match(/Scene Margin is at (\S+)\//)?.[1] }) }
    child.stdout.on('data', data => { output += data; check() })
    child.stderr.on('data', data => { output += data; check() })
    child.on('exit', code => { running.delete(child); reject(new Error(`The server stopped (${code}): ${output}`)) })
  })
}

before(() => {
  mkdirSync(join(folder, 'site'), { recursive: true })
  writeFileSync(join(folder, 'site', 'index.html'), '<!doctype html><title>Scene Margin</title>')
})
after(async () => {
  await Promise.all([...running].map(child => new Promise(resolve => { child.on('exit', resolve); child.kill() })))
  rmSync(folder, { recursive: true, force: true })
})

test('copies the daily snapshot to the backup folder and keeps only the newest', async () => {
  const backups = join(folder, 'drive')
  mkdirSync(backups)
  for (const day of ['2020-01-01', '2020-01-02', '2020-01-03']) writeFileSync(join(backups, `${day}.db`), 'old')
  writeFileSync(join(backups, '2020-01-04.db.partial'), 'cut off')
  writeFileSync(join(backups, 'notes.txt'), 'not a snapshot')
  await startUntil(['--backup-dir', backups, '--backup-keep', '2'], environment('copies'), /Backed up 1 snapshot to /)
  assert.deepEqual(readdirSync(backups).sort(), ['2020-01-03.db', 'notes.txt', today].sort())
  assert.deepEqual(readFileSync(join(backups, today)), readFileSync(join(folder, 'copies', 'snapshots', today)))
  const copy = new DatabaseSync(join(backups, today), { readOnly: true })
  assert.ok(copy.prepare("SELECT name FROM sqlite_master WHERE name = 'drafts'").get(), 'the copy opens as a database')
  copy.close()
})

test('catches up and copies to every folder given', async () => {
  const first = join(folder, 'usb')
  const second = join(folder, 'nas')
  mkdirSync(first)
  mkdirSync(second)
  const env = environment('catch-up', { SCENEMARGIN_BACKUP_DIR: second })
  mkdirSync(join(folder, 'catch-up', 'snapshots'), { recursive: true })
  writeFileSync(join(folder, 'catch-up', 'snapshots', '2020-05-01.db'), 'earlier snapshot')
  await startUntil(['--backup-dir', first], env, /Backed up 2 snapshots to .*nas/)
  for (const backups of [first, second]) assert.deepEqual(readdirSync(backups).sort(), ['2020-05-01.db', today].sort())
})

test('leaves a missing backup folder alone and keeps serving', async () => {
  const unplugged = join(folder, 'unplugged')
  const { output, address } = await startUntil(['--backup-dir', unplugged], environment('missing'), /Backup to .* failed: .*isn't there/)
  assert.equal(existsSync(unplugged), false, 'the folder is not made on this disk')
  assert.match(output, /Scene Margin is at/)
  assert.equal((await fetch(`${address}/api/status`)).status, 200)
})

test('refuses a keep count it cannot use', () => {
  for (const args of [['--backup-dir', folder, '--backup-keep', '0'], ['--backup-keep', '3']]) {
    const refused = spawnSync(process.execPath, [program, ...args], { env: environment('refused'), encoding: 'utf8' })
    assert.equal(refused.status, 1)
    assert.match(refused.stderr, /--backup-keep/)
  }
})

test('checks that every snapshot and copy can be restored', async () => {
  const backups = join(folder, 'checked')
  mkdirSync(backups)
  const { output } = await startUntil(['--backup-dir', backups], environment('checks'), /Checked \d+ backups?\. /)
  assert.match(output, /Checked 2 backups\. All can be restored\./)

  // A damaged copy and a copy that isn't a database are both reported, with where they are.
  const copy = join(backups, today)
  const bytes = readFileSync(copy)
  bytes.fill(0x55, 100, bytes.length)
  writeFileSync(copy, bytes)
  writeFileSync(join(backups, '2020-01-01.db'), 'not a database')
  const { output: again } = await startUntil(['--backup-dir', backups], environment('checks'), /can't be restored:[\s\S]*2020-01-01[\s\S]*\n.*\n/)
  assert.match(again, /Checked 3 backups\. 2 can't be restored:/)
  assert.ok(again.includes(copy), 'names the damaged copy')
})

test('turns the checks off with 0, and refuses a negative number of days', async () => {
  const { output } = await startUntil(['--check-backups-days', '0'], environment('unchecked'), /Scene Margin is at/)
  await new Promise(resolve => setTimeout(resolve, 500))
  assert.doesNotMatch(output, /Checked/)
  const refused = spawnSync(process.execPath, [program, '--check-backups-days', '-1'], { env: environment('refused-check'), encoding: 'utf8' })
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /--check-backups-days/)
})
