import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

type TestBlock = { kind: string; text: string; [key: string]: unknown }
const kinds = ['act', 'scene', 'action', 'character', 'dialogue', 'parenthetical', 'transition']
const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const outline = (page: Page) => page.getByRole('region', { name: 'Script headings' })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Synopsis and status' })
const menus = (page: Page) => page.getByRole('navigation', { name: 'Document menus' })

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

async function openScript(page: Page, blocks: TestBlock[]) {
  await page.goto('/')
  const draft = { name: 'Details', template: { id: 'tv', format: 'tv', name: 'Television', description: 'Television', kinds, blocks: [] },
    tabs: [{ id: 'main', name: 'Script', parentId: null, blocks }] }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()
  await page.getByRole('button', { name: 'Document tabs', exact: true }).click()
  await expect(outline(page)).toBeVisible()
}

const blocks: TestBlock[] = [
  { kind: 'act', text: 'ACT ONE' },
  { kind: 'scene', text: 'INT. KITCHEN - DAY' }, { kind: 'action', text: 'Toast burns.' },
  { kind: 'scene', text: 'EXT. GARDEN - NIGHT' }, { kind: 'action', text: 'Rain.' },
]

test('sets a synopsis and status from the outline, keeps them on reload, and Undo reverses a change', async ({ page }) => {
  await openScript(page, blocks)
  await outline(page).getByRole('button', { name: 'Synopsis and status for INT. KITCHEN - DAY' }).click()
  await dialog(page).getByLabel('Synopsis').fill('Mara finds the letter.')
  await dialog(page).getByText('Needs work').click()
  await dialog(page).getByRole('button', { name: 'Save' }).click()
  await expect(dialog(page)).toBeHidden()

  const kitchen = outline(page).locator('button[draggable]', { hasText: 'KITCHEN' })
  await expect(kitchen).toContainText('Mara finds the letter.')
  await expect(kitchen).toContainText('Needs work')
  // Neither is printed on the page.
  await expect(script(page)).not.toContainText('Mara finds the letter.')

  await page.reload()
  await page.getByRole('button', { name: 'Document tabs', exact: true }).click()
  await expect(outline(page).locator('button[draggable]', { hasText: 'KITCHEN' })).toContainText('Mara finds the letter.')

  // The dialog opens with what was saved, and the Format menu reaches it from the heading at the cursor.
  await script(page).locator('[data-script-block="scene"]').first().click()
  await menus(page).getByRole('button', { name: 'Format', exact: true }).click()
  await menus(page).getByRole('button', { name: 'Synopsis and status…' }).click()
  await expect(dialog(page).getByLabel('Synopsis')).toHaveValue('Mara finds the letter.')
  await expect(dialog(page).getByRole('radio', { name: 'Needs work' })).toBeChecked()
  await dialog(page).getByText('Done').click()
  await dialog(page).getByRole('button', { name: 'Save' }).click()
  await expect(outline(page).locator('button[draggable]', { hasText: 'KITCHEN' })).toContainText('Done')

  await script(page).click()
  await page.keyboard.press('Control+z')
  await expect(outline(page).locator('button[draggable]', { hasText: 'KITCHEN' })).toContainText('Needs work')
})

test('a synopsis and status move with their scene, and a new heading starts without them', async ({ page }) => {
  await openScript(page, [
    { kind: 'scene', text: 'INT. KITCHEN - DAY', synopsis: 'Breakfast.', status: 'drafted' }, { kind: 'action', text: 'Toast burns.' },
    { kind: 'scene', text: 'EXT. GARDEN - NIGHT' }, { kind: 'action', text: 'Rain.' },
  ])
  await outline(page).locator('button[draggable]', { hasText: 'KITCHEN' }).focus()
  await page.keyboard.press('Alt+ArrowDown')
  const items = outline(page).locator('li')
  await expect(items.nth(1)).toContainText('Breakfast.')
  await expect(items.nth(0)).not.toContainText('Breakfast.')

  // Splitting a heading leaves the details on the first part only.
  const heading = script(page).locator('[data-script-block="scene"]', { hasText: 'KITCHEN' })
  await heading.click()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  await expect(outline(page).locator('.outline-synopsis', { hasText: 'Breakfast.' })).toHaveCount(1)
})

test('Final Draft keeps scene synopses as summaries and warns about what it drops', async ({ page }) => {
  await openScript(page, [
    { kind: 'act', text: 'ACT ONE', synopsis: 'Everything goes wrong.' },
    { kind: 'scene', text: 'INT. KITCHEN - DAY', synopsis: 'Mara finds the letter.\nShe hides it.', status: 'revise' }, { kind: 'action', text: 'Toast burns.' },
  ])
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.getByRole('button', { name: 'Final Draft (.fdx)', exact: true }).click()
  const warning = page.getByRole('dialog', { name: 'Export to Final Draft?' })
  await expect(warning).toContainText('1 synopsis on acts, shots or sections will be left out.')
  await expect(warning).toContainText('1 heading status will be left out')
  const waiting = page.waitForEvent('download')
  await warning.getByRole('button', { name: 'Export anyway' }).click()
  const written = await readFile(await (await waiting).path(), 'utf8')
  expect(written).toContain('<SceneProperties><Summary><Paragraph><Text>Mara finds the letter.</Text></Paragraph><Paragraph><Text>She hides it.</Text></Paragraph></Summary></SceneProperties><Text>INT. KITCHEN - DAY</Text>')

  await page.goto('/#/documents')
  await page.getByLabel('Word or Final Draft file').setInputFiles({ name: 'Again.fdx', mimeType: 'application/xml', buffer: Buffer.from(written) })
  await expect(script(page)).toBeVisible()
  await expect(script(page)).not.toContainText('Mara finds the letter.')
  await page.getByRole('button', { name: 'Document tabs', exact: true }).click()
  await expect(outline(page).locator('button[draggable]', { hasText: 'KITCHEN' })).toContainText('Mara finds the letter. She hides it.')
})
