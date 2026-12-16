import { expect, test, type Page } from '@playwright/test'

const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const menus = (page: Page) => page.getByRole('navigation', { name: 'Document menus' })

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

/** Where the cursor's line sits, as a share of the scrolling pane's height. */
const cursorHeight = (page: Page) => page.evaluate(() => {
  const pane = document.querySelector('.writer')!.getBoundingClientRect()
  const caret = getSelection()!.getRangeAt(0).getBoundingClientRect()
  return Math.round(((caret.top + caret.bottom) / 2 - pane.top) / pane.height * 100) / 100
})

test('typewriter scrolling keeps the line being typed at the same height', async ({ page }) => {
  await page.goto('/')
  const blocks = Array.from({ length: 60 }, (_, index) => ({ kind: 'action', text: `Line ${index + 1} of the script.` }))
  const draft = { name: 'Long', template: { id: 'film', format: 'film', name: 'Film', description: 'Film', kinds: ['scene', 'action', 'character', 'dialogue', 'parenthetical', 'transition'], blocks: [] },
    tabs: [{ id: 'main', name: 'Script', parentId: null, blocks }] }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()

  await menus(page).getByRole('button', { name: 'View', exact: true }).click()
  await menus(page).getByRole('button', { name: 'Typewriter scrolling', exact: true }).click()
  await script(page).getByText('Line 20 of the script.').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('A new line.')
  expect(await cursorHeight(page)).toBeCloseTo(.45, 1)
  for (let step = 0; step < 15; step++) await page.keyboard.press('ArrowDown')
  expect(await cursorHeight(page)).toBeCloseTo(.45, 1)
  // Even the last line can reach it.
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' The end.')
  expect(await cursorHeight(page)).toBeCloseTo(.45, 1)

  // The choice is remembered, and turning it off goes back to the usual scrolling.
  await page.reload()
  await menus(page).getByRole('button', { name: 'View', exact: true }).click()
  await expect(menus(page).getByRole('button', { name: 'Typewriter scrolling', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await menus(page).getByRole('button', { name: 'Typewriter scrolling', exact: true }).click()
  await expect(page.locator('.typewriter-space')).toHaveCount(0)
})
