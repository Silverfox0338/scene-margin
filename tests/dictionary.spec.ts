import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const skipped = (page: Page) => script(page).locator('[spellcheck="false"]')

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

async function openSpelling(page: Page) {
  await page.getByRole('button', { name: 'More formatting tools', exact: true }).click()
  await page.getByRole('button', { name: 'Spelling and grammar', exact: true }).click()
}

async function openScript(page: Page, dictionary?: string[]) {
  await page.goto('/')
  const draft = { name: 'Zorblax', template: { id: 'film', format: 'film', name: 'Film', description: 'Film', kinds: ['scene', 'action', 'character', 'dialogue', 'parenthetical', 'transition'], blocks: [] },
    tabs: [{ id: 'main', name: 'Script', parentId: null, blocks: [
      { kind: 'action', text: 'Mara meets Zorblax at the quay.' },
      { kind: 'character', text: 'MARA (V.O.)' },
      { kind: 'dialogue', text: 'Hello, zorblax.' },
    ] }], ...(dictionary ? { dictionary } : {}) }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()
}

test('spell check skips character names and words added to the script', async ({ page }) => {
  await openScript(page)
  // Every MARA is a name, wherever it's written. Ordinary words are still checked.
  await expect(skipped(page)).toHaveText(['Mara', 'MARA'])

  await openSpelling(page)
  const dialog = page.getByRole('dialog', { name: 'Spelling and grammar' })
  await expect(dialog).toContainText('No words added yet.')
  await dialog.getByLabel('New word').fill('two words')
  await dialog.getByRole('button', { name: 'Add' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Enter one word, without spaces.')
  await dialog.getByLabel('New word').fill('Zorblax')
  await dialog.getByRole('button', { name: 'Add' }).click()
  await expect(dialog.getByRole('list', { name: 'Words to accept' })).toHaveText('Zorblax')
  await expect(dialog.getByLabel('New word')).toHaveValue('')
  await dialog.getByLabel('New word').fill('ZORBLAX')
  await dialog.getByRole('button', { name: 'Add' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('“ZORBLAX” is already in the list.')
  // Any capitalization of the word is accepted.
  await expect(skipped(page)).toHaveText(['Mara', 'Zorblax', 'MARA', 'zorblax'])

  // New text is checked as it's typed.
  await dialog.getByRole('button', { name: 'Close' }).click()
  await script(page).getByText('Hello, zorblax.').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' Zorblax again.')
  await expect(skipped(page)).toHaveText(['Mara', 'Zorblax', 'MARA', 'zorblax', 'Zorblax'])

  // The list is saved with the script and goes into its backup.
  await page.reload()
  await expect(skipped(page)).toHaveCount(5)
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download backup' }).click()
  expect(JSON.parse(await readFile(await (await waiting).path(), 'utf8')).draft.dictionary).toEqual(['Zorblax'])
})

test('removing a word checks it again', async ({ page }) => {
  await openScript(page, ['zorblax', 'quay', 'not a word', 'Quay'])
  await openSpelling(page)
  const dialog = page.getByRole('dialog', { name: 'Spelling and grammar' })
  // A backup's list is cleaned up as it comes in.
  await expect(dialog.getByRole('list', { name: 'Words to accept' }).getByRole('listitem')).toHaveText(['zorblax', 'Quay'])
  await expect(skipped(page)).toHaveText(['Mara', 'Zorblax', 'quay', 'MARA', 'zorblax'])
  await dialog.getByRole('button', { name: 'Remove zorblax' }).click()
  await expect(skipped(page)).toHaveText(['Mara', 'quay', 'MARA'])
})
