import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let home: string
test.beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'scenemargin-desktop-')) })
test.afterEach(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }))

const folder = () => join(home, 'Scripts')
const scriptFiles = () => existsSync(folder()) ? readdirSync(folder()).filter(name => name.endsWith('.scenemargin.json')) : []

async function launch(mode: 'offline' | 'server') {
  const env = { ...process.env, SCENEMARGIN_DESKTOP_USER_DATA: join(home, 'settings'), SCENEMARGIN_DESKTOP_MODE: mode, SCENEMARGIN_DESKTOP_FOLDER: folder() }
  for (const name of ['SCENEMARGIN_SITE', 'SCENEMARGIN_DATA']) delete env[name]
  // SCENEMARGIN_DESKTOP_EXECUTABLE tests a packaged app instead, such as release/desktop/win-unpacked/Scene Margin.exe.
  const packaged = process.env.SCENEMARGIN_DESKTOP_EXECUTABLE
  const app = await electron.launch(packaged ? { executablePath: packaged, args: [], env } : { args: ['.'], env })
  const page = await app.firstWindow()
  return { app, page }
}

async function importScript(app: ElectronApplication, name: string) {
  const page = await app.firstWindow()
  const draft = { name, template: { id: 'film', format: 'film', name: 'film', description: 'film', kinds: ['scene', 'action'], blocks: [] },
    tabs: [{ id: 'tab-0', parentId: null, name: 'Main', blocks: [{ kind: 'scene', text: 'INT. DESK - DAY' }, { kind: 'action', text: 'Words land on disk.' }] }] }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(page.getByRole('textbox', { name: 'Script draft' })).toBeVisible()
}

test('offline mode saves each script as a file in the chosen folder', async () => {
  let { app, page } = await launch('offline')
  await expect(page.getByLabel('Backup file')).toBeAttached()
  await importScript(app, 'Desk Test')
  await expect.poll(() => scriptFiles().filter(name => name.startsWith('Desk Test ('))).toHaveLength(1)

  const file = join(folder(), scriptFiles().find(name => name.startsWith('Desk Test ('))!)
  const saved = JSON.parse(readFileSync(file, 'utf8'))
  expect(saved.kind).toBe('scenemargin-backup')
  expect(JSON.stringify(saved.draft.tabs)).toContain('Words land on disk.')

  // Typing reaches the file.
  await page.getByRole('textbox', { name: 'Script draft' }).locator('[data-script-block="action"]').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' Still there.')
  await expect.poll(() => readFileSync(file, 'utf8')).toContain('Still there.')

  // No server runs, and the page knows it.
  expect(await page.evaluate(async () => (await fetch('/api/status')).status)).toBe(404)
  await app.close()

  // The script is still there on the next launch.
  ;({ app, page } = await launch('offline'))
  await expect(page.getByText('Desk Test').first()).toBeVisible()
  await app.close()
})

test('local server mode keeps the server data beside the scripts and signs in by itself', async () => {
  const { app, page } = await launch('server')
  await expect(page.getByLabel('Backup file')).toBeAttached()
  const status = await page.evaluate(async () => (await fetch('/api/status')).json())
  expect(status).toMatchObject({ server: 'scenemargin', configured: true, signedIn: true })

  await importScript(app, 'Server Test')
  await expect.poll(() => scriptFiles().some(name => name.startsWith('Server Test ('))).toBe(true)
  // The browser copy reaches the server, which keeps its database in the scripts folder.
  await expect.poll(async () => page.evaluate(async () => (await (await fetch('/api/drafts')).json()).map((draft: { name: string }) => draft.name)), { timeout: 30_000 })
    .toContain('Server Test')
  expect(existsSync(join(folder(), 'Scene Margin server', 'scripts.db'))).toBe(true)
  await app.close()
})

test('has no menu bar on Windows and Linux, and keeps its settings in the Storage dialog', async () => {
  const { app, page } = await launch('offline')
  if (process.platform !== 'darwin') expect(await app.evaluate(({ Menu }) => Menu.getApplicationMenu())).toBeNull()
  await page.getByRole('button', { name: 'Storage' }).click()
  const dialog = page.getByRole('dialog', { name: 'Storage' })
  await expect(dialog.getByText(folder(), { exact: true })).toBeVisible()
  await expect(dialog.getByRole('radio', { name: /Offline/ })).toBeChecked()
  await dialog.getByText('Local server').click()
  await expect(dialog.getByRole('button', { name: 'Restart in Local server mode' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await app.close()
})

test('saves a PDF straight to a file, and adds words to the script dictionary', async () => {
  const { app, page } = await launch('offline')
  await importScript(app, 'Paper Test')
  // The save dialog is the system's own, so the test answers it.
  const target = join(home, 'Paper Test.pdf')
  await app.evaluate(({ dialog }, path) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: path }) }, target)
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.getByRole('button', { name: 'PDF', exact: true }).click()
  await expect.poll(() => existsSync(target)).toBe(true)
  const pdf = readFileSync(target)
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
  // US Letter, as the script's page setup says.
  expect(pdf.toString('latin1')).toMatch(/\/MediaBox \[0 0 612 792\]/)

  // "Add to dictionary" in the right-click menu adds to the script's own list.
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].webContents.send('spelling:add', 'Zorblax') })
  await expect(page.locator('[spellcheck="false"]')).toHaveCount(0)
  await page.getByRole('button', { name: 'More formatting tools', exact: true }).click()
  await page.getByRole('button', { name: 'Spelling and grammar', exact: true }).click()
  await expect(page.getByRole('list', { name: 'Words to accept' })).toHaveText('Zorblax')
  await app.close()
})
