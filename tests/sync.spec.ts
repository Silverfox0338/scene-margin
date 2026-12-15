import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// Every test gets its own script server and database, so none of this can touch real scripts.
test.skip(!!process.env.SCENEMARGIN_TEST_BASE_URL, 'Runs against temporary servers only.')
test.setTimeout(60_000)

const secret = randomBytes(12).toString('hex')
let folder: string
let server: ChildProcess
let port = 0

async function startServer() {
  server = spawn(process.execPath, ['server/server.mjs'], { env: { ...process.env, SCENEMARGIN_SITE: resolve('dist'), SCENEMARGIN_DATA: folder, SCENEMARGIN_PORT: String(port), SCENEMARGIN_VERSION_MINUTES: '0' } })
  const address = await new Promise<string>((done, fail) => {
    server.stdout!.on('data', data => { const match = String(data).match(/http:\S+(?=\/)/); if (match) done(match[0]) })
    server.stderr!.on('data', data => console.error(String(data)))
    server.on('exit', () => fail(new Error('The server stopped.')))
  })
  port = Number(new URL(address).port)
}
const stopServer = () => new Promise(done => { server.on('exit', done); server.kill() })

test.beforeEach(async () => {
  port = 0
  folder = mkdtempSync(join(tmpdir(), 'scenemargin-sync-'))
  await startServer()
})
test.afterEach(async () => {
  if (server.exitCode === null && server.signalCode === null) await stopServer()
  rmSync(folder, { recursive: true, force: true })
})

const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const saved = (page: Page) => expect(page.locator('.save-indicator')).toHaveText('Saved', { timeout: 15_000 })
const library = (page: Page) => page.goto(`http://127.0.0.1:${port}/#/documents`)
const rows = (page: Page) => page.locator('.library-documents > .library-rows .library-doc-name strong')
/** What happens when someone returns to the window, instead of waiting for the next check. */
const refresh = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')))

async function device(browser: Browser): Promise<{ page: Page; context: BrowserContext }> {
  const context = await browser.newContext()
  const page = await context.newPage()
  page.on('pageerror', error => { throw error })
  await library(page)
  return { page, context }
}
async function signIn(page: Page, first = false) {
  await page.getByRole('textbox', { name: 'Passphrase', exact: true }).fill(secret)
  if (first) await page.getByRole('textbox', { name: 'Repeat passphrase' }).fill(secret)
  await page.getByRole('button', { name: first ? 'Set passphrase' : 'Sign in', exact: true }).click()
  // Checking a passphrase is slow on purpose, and slower still while other tests run.
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible({ timeout: 20_000 })
}
async function write(page: Page, name: string, text: string) {
  await page.getByRole('button', { name: 'New script', exact: true }).click()
  await page.getByRole('textbox', { name: 'Script title' }).fill(name)
  await page.getByRole('button', { name: 'Create script' }).click()
  await script(page).locator('.script-block').last().click()
  await page.keyboard.insertText(text)
}

test('carries scripts between two browsers', async ({ browser }) => {
  const desk = await device(browser)
  // Written before the server was set up, so it has to be uploaded.
  await write(desk.page, 'Harbor', 'Fog rolls in.')
  await expect(desk.page.locator('.save-indicator')).toHaveText('Saved on this device')
  await library(desk.page)
  await signIn(desk.page, true)
  const laptop = await device(browser)
  await signIn(laptop.page)
  await expect(rows(laptop.page)).toHaveText(['Harbor'])
  await laptop.page.getByRole('button', { name: /^Harbor/ }).click()
  await expect(script(laptop.page)).toContainText('Fog rolls in.')
  await script(laptop.page).locator('.script-block').last().click()
  await laptop.page.keyboard.press('End')
  await laptop.page.keyboard.insertText(' A bell rings.')
  await saved(laptop.page)
  await desk.page.getByRole('button', { name: /^Harbor/ }).click()
  await refresh(desk.page)
  await expect(script(desk.page)).toContainText('Fog rolls in. A bell rings.')
  await saved(desk.page)
})

test('keeps writing offline and sends it later', async ({ browser }) => {
  const { page } = await device(browser)
  await signIn(page, true)
  await write(page, 'Harbor', 'Online.')
  await saved(page)
  await stopServer()
  await page.keyboard.insertText(' Offline.')
  await expect(page.locator('.save-indicator')).toHaveText('Saved on this device; server offline', { timeout: 15_000 })
  await startServer()
  await refresh(page)
  await saved(page)
  await expect(script(page)).toContainText('Online. Offline.')
  const other = await device(browser)
  await signIn(other.page)
  await other.page.getByRole('button', { name: /^Harbor/ }).click()
  await expect(script(other.page)).toContainText('Online. Offline.')
})

test('keeps both versions when two devices change the same script', async ({ browser }) => {
  const desk = await device(browser)
  await signIn(desk.page, true)
  await write(desk.page, 'Harbor', 'Start.')
  await saved(desk.page)
  const laptop = await device(browser)
  await signIn(laptop.page)
  await laptop.page.getByRole('button', { name: /^Harbor/ }).click()
  await saved(laptop.page)
  await laptop.context.setOffline(true)
  await script(laptop.page).locator('.script-block').last().click()
  await laptop.page.keyboard.press('End')
  await laptop.page.keyboard.insertText(' From the laptop.')
  await expect(laptop.page.locator('.save-indicator')).toContainText('offline', { timeout: 15_000 })
  await desk.page.keyboard.insertText(' From the desk.')
  await saved(desk.page)
  await laptop.context.setOffline(false)
  await refresh(laptop.page)
  await expect(laptop.page.getByRole('alert')).toContainText('also changed on another device')
  await expect(script(laptop.page)).toContainText('Start. From the laptop.')
  await saved(laptop.page)
  await library(laptop.page)
  await expect(rows(laptop.page)).toHaveText(['Harbor', /^Harbor \(conflict copy/])
  await laptop.page.getByRole('button', { name: /^Harbor Film/ }).click()
  await expect(script(laptop.page)).toContainText('Start. From the desk.')
  await library(desk.page)
  await refresh(desk.page)
  await expect(rows(desk.page)).toHaveCount(2)
})

test('gives each browser’s starter script its own place on the server', async ({ browser }) => {
  const desk = await device(browser)
  await desk.page.goto(`http://127.0.0.1:${port}/#/edit/first-script`)
  await script(desk.page).click()
  await desk.page.keyboard.insertText('Desk starter')
  await library(desk.page)
  await signIn(desk.page, true)
  const laptop = await device(browser)
  await laptop.page.goto(`http://127.0.0.1:${port}/#/edit/first-script`)
  await script(laptop.page).click()
  await laptop.page.keyboard.insertText('Laptop starter')
  await expect(laptop.page.locator('.save-indicator')).toHaveText('Saved on this device')
  await laptop.page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await laptop.page.getByRole('dialog').getByRole('textbox', { name: 'Passphrase' }).fill(secret)
  await laptop.page.getByRole('dialog').getByRole('button', { name: 'Sign in' }).click()
  await saved(laptop.page)
  await expect(script(laptop.page)).toHaveText('Laptop starter')
  await library(laptop.page)
  await expect(rows(laptop.page)).toHaveCount(2)
  await refresh(desk.page)
  await expect(rows(desk.page)).toHaveCount(2)
  // The old address still opens this browser's own starter.
  await desk.page.goto(`http://127.0.0.1:${port}/#/edit/first-script`)
  await expect(script(desk.page)).toHaveText('Desk starter')
})

test('names, previews and restores versions', async ({ browser }) => {
  const { page } = await device(browser)
  await signIn(page, true)
  await write(page, 'Harbor', 'The good ending.')
  await saved(page)
  await page.getByRole('button', { name: 'Writing tools', exact: true }).click()
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await page.getByRole('textbox', { name: 'Name the current version' }).fill('Good one')
  await page.getByRole('button', { name: 'Save version' }).click()
  await expect(page.locator('.version-list li')).toHaveCount(1)
  await script(page).locator('.script-block').last().click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+End')
  await page.keyboard.insertText('The bad ending.')
  await page.locator('.version-list').getByRole('button', { name: /Good one/ }).click()
  await expect(page.getByRole('region', { name: 'Version text' })).toContainText('The good ending.')
  await page.getByRole('button', { name: 'Restore this version' }).click()
  await expect(script(page)).toContainText('The good ending.')
  await page.locator('.writer').waitFor()
  await page.getByRole('button', { name: 'Writing tools', exact: true }).click()
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await page.locator('.version-list').getByRole('button', { name: /Before restoring/ }).first().click()
  await expect(page.getByRole('region', { name: 'Version text' })).toContainText('The bad ending.')
})

test('moves deleted scripts to the trash on every device', async ({ browser }) => {
  const desk = await device(browser)
  await signIn(desk.page, true)
  await write(desk.page, 'Harbor', 'Keep me.')
  await saved(desk.page)
  const laptop = await device(browser)
  await signIn(laptop.page)
  await expect(rows(laptop.page)).toHaveText(['Harbor'])
  await library(desk.page)
  await desk.page.getByRole('button', { name: 'Options for Harbor' }).click()
  await desk.page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(desk.page.getByRole('dialog')).toContainText('can be restored for 30 days')
  await desk.page.getByRole('button', { name: 'Delete script' }).click()
  await expect(desk.page.getByText('Trash (1)')).toBeVisible({ timeout: 15_000 })
  await refresh(laptop.page)
  await expect(rows(laptop.page)).toHaveCount(0)
  await laptop.page.getByText('Trash (1)').click()
  await laptop.page.getByRole('button', { name: 'Restore Harbor' }).click()
  await expect(rows(laptop.page)).toHaveText(['Harbor'])
  await refresh(desk.page)
  await expect(rows(desk.page)).toHaveText(['Harbor'])
  await desk.page.getByRole('button', { name: /^Harbor/ }).click()
  await expect(script(desk.page)).toContainText('Keep me.')
})
