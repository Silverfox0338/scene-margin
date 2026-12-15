import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

type TestBlock = { kind: string; text: string; [key: string]: unknown }
const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const menus = (page: Page) => page.getByRole('navigation', { name: 'Document menus' })
const kinds = ['scene', 'action', 'character', 'dialogue', 'parenthetical', 'transition']
const heading = (page: Page, text: string) => script(page).locator('[data-script-block="scene"]', { hasText: text })
// Numbers are drawn as decorations on the frame after an edit, so checks poll them.
const labels = (page: Page) => script(page).locator('[data-script-block="scene"]').evaluateAll(items => items.map(item => item.getAttribute('data-scene-number')))

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

async function openScript(page: Page, blocks: TestBlock[]) {
  await page.goto('/')
  const draft = { name: 'Numbers', template: { id: 'film', format: 'film', name: 'Film', description: 'Film', kinds, blocks: [] },
    tabs: [{ id: 'main', name: 'Script', parentId: null, blocks }], sceneNumbers: true }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()
}

async function choose(page: Page, label: string) {
  await menus(page).getByRole('button', { name: 'Format', exact: true }).click()
  await menus(page).getByRole('button', { name: label }).click()
}

const scenes = (...numbers: (string | undefined)[]): TestBlock[] => numbers.flatMap((sceneNumber, index) => [
  { kind: 'scene', text: `INT. ROOM ${index + 1} - DAY`, ...(sceneNumber ? { sceneNumber } : {}) },
  { kind: 'action', text: `Something happens ${index + 1}.` },
])

test('numbers new scenes around fixed ones with letters', async ({ page }) => {
  await openScript(page, scenes(undefined, '12', undefined, '13', undefined))
  await expect.poll(() => labels(page)).toEqual(['1', '12', '12A', '13', '14'])
  await openScript(page, scenes(undefined, '1', undefined, undefined, '20', undefined))
  await expect.poll(() => labels(page)).toEqual(['A1', '1', '1A', '1B', '20', '21'])
})

test('sets, fixes and clears scene numbers from the Format menu', async ({ page }) => {
  await openScript(page, scenes(undefined, undefined, undefined))
  await expect.poll(() => labels(page)).toEqual(['1', '2', '3'])

  await heading(page, 'ROOM 2').click()
  await choose(page, 'Scene number…')
  const dialog = page.getByRole('dialog', { name: 'Scene number' })
  const field = dialog.getByRole('textbox', { name: 'Number' })
  await expect(field).toHaveValue('2')
  await field.fill('3')
  await expect(dialog.getByRole('alert')).toHaveText('Another scene is already 3.')
  await expect(dialog.getByRole('button', { name: 'Save number' })).toBeDisabled()
  await field.fill('2 b')
  await expect(dialog.getByRole('alert')).toContainText('Use up to 8 letters')
  await field.fill('7b')
  await dialog.getByRole('button', { name: 'Save number' }).click()
  await expect.poll(() => labels(page)).toEqual(['1', '7B', '8'])

  // Splitting a fixed heading never copies its number.
  await heading(page, 'ROOM 2').click()
  await page.keyboard.press('End')
  for (let step = 0; step < 6; step++) await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  await expect.poll(() => labels(page)).toEqual(['1', '7B', '8', '9'])

  await choose(page, 'Renumber scenes')
  await expect.poll(() => labels(page)).toEqual(['1', '2', '3', '4'])
  // The script takes focus back on the next frame; an undo pressed before then would go to the menu button.
  await expect(script(page)).toBeFocused()
  await page.keyboard.press('Control+z')
  await expect.poll(() => labels(page)).toEqual(['1', '7B', '8', '9'])

  await choose(page, 'Keep current scene numbers')
  await heading(page, 'ROOM 1').click()
  await menus(page).getByRole('button', { name: 'Insert', exact: true }).click()
  await menus(page).getByRole('button', { name: 'Scene heading' }).click()
  await expect(script(page)).toBeFocused()
  await page.keyboard.type('EXT. YARD - NIGHT')
  await expect.poll(() => labels(page)).toEqual(['1', '1A', '7B', '8', '9'])

  await heading(page, 'YARD').click()
  await choose(page, 'Scene number…')
  await expect(dialog.getByRole('button', { name: 'Number automatically' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await script(page).locator('[data-script-block="scene"]').nth(3).click()
  await choose(page, 'Scene number…')
  await dialog.getByRole('button', { name: 'Number automatically' }).click()
  await expect.poll(() => labels(page)).toEqual(['1', '1A', '7B', '7C', '9'])

  await page.getByRole('button', { name: 'Document tabs' }).first().click()
  await expect(page.getByRole('region', { name: 'Script headings' }).locator('.outline-order')).toHaveText(['1', '1A', '7B', '7C', '9'])
  await expect(page.getByText('Saved locally')).toBeVisible()
  await page.reload()
  await expect(script(page)).toBeVisible()
  await expect.poll(() => labels(page)).toEqual(['1', '1A', '7B', '7C', '9'])
})

async function openFinalDraft(page: Page, numbers: string[]) {
  const source = `<?xml version="1.0" encoding="UTF-8"?><FinalDraft DocumentType="Script" Version="5"><Content>${numbers.map((number, index) =>
    `<Paragraph Number="${number}" Type="Scene Heading"><Text>INT. ROOM ${index + 1} - DAY</Text></Paragraph><Paragraph Type="Action"><Text>Beat.</Text></Paragraph>`).join('')}</Content></FinalDraft>`
  await page.goto('/#/documents')
  await page.getByLabel('Word or Final Draft file').setInputFiles({ name: 'Shoot.fdx', mimeType: 'application/xml', buffer: Buffer.from(source) })
  await expect(script(page)).toBeVisible()
}

async function exportFinalDraft(page: Page) {
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: /^Final Draft/ }).first().click()
  return readFile(await (await waiting).path(), 'utf8')
}

test('keeps Final Draft scene numbers', async ({ page }) => {
  await openFinalDraft(page, ['1', '2', '2A', '3', 'A4'])
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect.poll(() => labels(page)).toEqual(['1', '2', '2A', '3', 'A4'])
  const written = await exportFinalDraft(page)
  expect([...written.matchAll(/Number="([^"]*)"/g)].map(match => match[1])).toEqual(['1', '2', '2A', '3', 'A4'])
})

test('leaves Final Draft numbers that run in order automatic', async ({ page }) => {
  await openFinalDraft(page, ['1', '2', '3'])
  await expect.poll(() => labels(page)).toEqual(['1', '2', '3'])
  await heading(page, 'ROOM 1').click()
  await menus(page).getByRole('button', { name: 'Format', exact: true }).click()
  await expect(menus(page).getByRole('button', { name: 'Renumber scenes' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await menus(page).getByRole('button', { name: 'Insert', exact: true }).click()
  await menus(page).getByRole('button', { name: 'Scene heading' }).click()
  await expect(script(page)).toBeFocused()
  await page.keyboard.type('EXT. YARD - NIGHT')
  await expect.poll(() => labels(page)).toEqual(['1', '2', '3', '4'])
})
