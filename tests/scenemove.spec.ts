import { expect, test, type Page } from '@playwright/test'

type TestBlock = { kind: string; text: string }
const kinds = ['act', 'scene', 'action', 'character', 'dialogue', 'parenthetical', 'transition']
const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const outline = (page: Page) => page.getByRole('region', { name: 'Script headings' })
const item = (page: Page, text: string) => outline(page).locator('button[draggable]', { hasText: text })
const texts = (page: Page) => script(page).locator('[data-script-block]').evaluateAll(items => items.map(item => item.textContent))
const headings = (page: Page) => outline(page).locator('button[draggable]').evaluateAll(items => items.map(item => item.textContent?.replace(/^\d+/, '')))

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

async function openScript(page: Page, blocks: TestBlock[]) {
  await page.goto('/')
  const draft = { name: 'Order', template: { id: 'tv', format: 'tv', name: 'Television', description: 'Television', kinds, blocks: [] },
    tabs: [{ id: 'main', name: 'Script', parentId: null, blocks }] }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()
  await page.getByRole('button', { name: 'Document tabs', exact: true }).click()
  await expect(outline(page)).toBeVisible()
}

const scene = (name: string): TestBlock[] => [{ kind: 'scene', text: `INT. ${name} - DAY` }, { kind: 'action', text: `In the ${name.toLowerCase()}.` }]

test('drags a scene with its action to a new place, and Undo puts it back', async ({ page }) => {
  await openScript(page, [{ kind: 'action', text: 'Cold open.' }, ...scene('KITCHEN'), ...scene('GARDEN'), ...scene('ATTIC')])
  const before = await texts(page)
  // Onto the top half of the first scene: before it.
  await item(page, 'ATTIC').dragTo(item(page, 'KITCHEN'), { targetPosition: { x: 20, y: 3 } })
  await expect.poll(() => texts(page)).toEqual(['Cold open.', 'INT. ATTIC - DAY', 'In the attic.', 'INT. KITCHEN - DAY', 'In the kitchen.', 'INT. GARDEN - DAY', 'In the garden.'])
  await expect(headings(page)).resolves.toEqual(['INT. ATTIC - DAY', 'INT. KITCHEN - DAY', 'INT. GARDEN - DAY'])

  // Onto the bottom half of the last scene: after it, at the end.
  const box = (await item(page, 'GARDEN').boundingBox())!
  await item(page, 'ATTIC').dragTo(item(page, 'GARDEN'), { targetPosition: { x: 20, y: box.height - 3 } })
  await expect.poll(() => texts(page)).toEqual(['Cold open.', 'INT. KITCHEN - DAY', 'In the kitchen.', 'INT. GARDEN - DAY', 'In the garden.', 'INT. ATTIC - DAY', 'In the attic.'])

  await script(page).click()
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await expect.poll(() => texts(page)).toEqual(before)
})

test('moves a scene with Alt+Up and Alt+Down and keeps focus on it', async ({ page }) => {
  await openScript(page, [...scene('KITCHEN'), ...scene('GARDEN'), ...scene('ATTIC')])
  await item(page, 'KITCHEN').focus()
  await page.keyboard.press('Alt+ArrowDown')
  await expect(headings(page)).resolves.toEqual(['INT. GARDEN - DAY', 'INT. KITCHEN - DAY', 'INT. ATTIC - DAY'])
  await expect(item(page, 'KITCHEN')).toBeFocused()
  await page.keyboard.press('Alt+ArrowDown')
  await expect.poll(() => headings(page)).toEqual(['INT. GARDEN - DAY', 'INT. ATTIC - DAY', 'INT. KITCHEN - DAY'])
  await expect(item(page, 'KITCHEN')).toBeFocused()
  // Already last: nothing changes.
  await page.keyboard.press('Alt+ArrowDown')
  await page.keyboard.press('Alt+ArrowUp')
  await expect.poll(() => texts(page)).toEqual(['INT. GARDEN - DAY', 'In the garden.', 'INT. KITCHEN - DAY', 'In the kitchen.', 'INT. ATTIC - DAY', 'In the attic.'])
})

test('moves an act with all its scenes, and only between acts', async ({ page }) => {
  await openScript(page, [
    { kind: 'act', text: 'ACT ONE' }, ...scene('KITCHEN'), ...scene('GARDEN'),
    { kind: 'act', text: 'ACT TWO' }, ...scene('ATTIC'),
  ])
  // Dropped on a scene inside act one, it lands before the whole act rather than splitting it.
  await item(page, 'ACT TWO').dragTo(item(page, 'GARDEN'), { targetPosition: { x: 20, y: 3 } })
  await expect.poll(() => headings(page)).toEqual(['ACT TWO', 'INT. ATTIC - DAY', 'ACT ONE', 'INT. KITCHEN - DAY', 'INT. GARDEN - DAY'])
  await expect.poll(() => texts(page)).toEqual(['ACT TWO', 'INT. ATTIC - DAY', 'In the attic.', 'ACT ONE', 'INT. KITCHEN - DAY', 'In the kitchen.', 'INT. GARDEN - DAY', 'In the garden.'])

  // A scene can cross into another act.
  await item(page, 'KITCHEN').focus()
  await page.keyboard.press('Alt+ArrowUp')
  await expect.poll(() => headings(page)).toEqual(['ACT TWO', 'INT. ATTIC - DAY', 'INT. KITCHEN - DAY', 'ACT ONE', 'INT. GARDEN - DAY'])
})
