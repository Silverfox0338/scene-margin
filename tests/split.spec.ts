import { expect, test, type Page } from '@playwright/test'

const kinds = ['scene', 'action', 'character', 'dialogue', 'parenthetical', 'transition']
const pane = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const text = (page: Page, name: string) => pane(page, name).getByRole('textbox', { name: 'Script draft' })
const splitButton = (page: Page) => page.getByRole('button', { name: 'Two tabs side by side' })
const scripts = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })

async function openTabs(page: Page, names: string[]) {
  await page.goto('/')
  const draft = { name: 'Split test', template: { id: 'film', format: 'film', name: 'Film', description: 'Film', kinds, blocks: [] },
    tabs: names.map((name, index) => ({ id: `tab-${index}`, name, parentId: null, blocks: [{ kind: 'action', text: `${name} text.` }] })) }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(scripts(page)).toBeVisible()
  await page.waitForTimeout(250)
}

async function typeAtEnd(page: Page, name: string, value: string) {
  await text(page, name).locator('.script-block').last().click()
  await page.waitForTimeout(250)
  await page.keyboard.press('Control+End')
  await page.keyboard.type(value)
}

test('edits two tabs side by side and keeps both after a reload', async ({ page }) => {
  await openTabs(page, ['Draft', 'Notes'])
  await splitButton(page).click()
  await expect(scripts(page)).toHaveCount(2)
  await typeAtEnd(page, 'Draft', ' One')
  await typeAtEnd(page, 'Notes', ' Two')
  await typeAtEnd(page, 'Draft', ' Three')
  await expect(text(page, 'Draft')).toHaveText('Draft text. One Three')
  await expect(text(page, 'Notes')).toHaveText('Notes text. Two')
  // Undo belongs to the side being written in.
  await page.keyboard.press('Control+z')
  await expect(text(page, 'Draft')).not.toContainText('Three')
  await expect(text(page, 'Notes')).toHaveText('Notes text. Two')
  await expect(page.locator('.save-indicator')).toHaveText(/^Saved/)
  await page.reload()
  await expect(scripts(page)).toHaveCount(2)
  await expect(text(page, 'Draft')).toContainText('One')
  await expect(text(page, 'Notes')).toHaveText('Notes text. Two')
})

test('sends toolbar, menus and find to the side being written in', async ({ page }) => {
  await openTabs(page, ['Draft', 'Notes'])
  await splitButton(page).click()
  await text(page, 'Notes').click()
  await page.waitForTimeout(250)
  await page.keyboard.press('Control+a')
  await page.getByRole('button', { name: 'Bold', exact: true }).click()
  await expect(text(page, 'Notes').locator('strong')).toHaveText('Notes text.')
  await expect(text(page, 'Draft').locator('strong')).toHaveCount(0)
  await page.keyboard.press('Control+f')
  await page.getByPlaceholder('Find in script').fill('text')
  await expect(page.locator('.match-count')).toContainText('1')
  await text(page, 'Draft').click()
  await expect(page.getByPlaceholder('Find in script')).toHaveCount(0)
  await page.getByRole('button', { name: 'Insert', exact: true }).click()
  await page.getByRole('button', { name: 'Transition', exact: true }).click()
  await expect(text(page, 'Draft').locator('[data-script-block="transition"]')).toHaveCount(1)
  await expect(text(page, 'Notes').locator('[data-script-block="transition"]')).toHaveCount(0)
})

test('never shows an out of date copy when tabs move between sides', async ({ page }) => {
  await openTabs(page, ['A', 'B', 'C'])
  await splitButton(page).click()
  // Show C on the left in place of A, edit A on the right, then bring A back on the left.
  await text(page, 'A').click()
  await page.getByRole('navigation', { name: 'Document tabs' }).getByRole('button', { name: 'C', exact: true }).click()
  await expect(text(page, 'C')).toBeVisible()
  await text(page, 'B').click()
  await page.getByRole('navigation', { name: 'Document tabs' }).getByRole('button', { name: 'A', exact: true }).click()
  await typeAtEnd(page, 'A', ' Newer')
  await page.getByRole('navigation', { name: 'Document tabs' }).getByRole('button', { name: 'B', exact: true }).click()
  await text(page, 'C').click()
  await page.getByRole('navigation', { name: 'Document tabs' }).getByRole('button', { name: 'A', exact: true }).click()
  await expect(text(page, 'A')).toHaveText('A text. Newer')
  await typeAtEnd(page, 'A', ' Newest')
  await expect(text(page, 'A')).toHaveText('A text. Newer Newest')
})

test('goes to a tab that is already open, and closes either side', async ({ page }) => {
  await openTabs(page, ['A', 'B', 'C'])
  const list = page.getByRole('navigation', { name: 'Document tabs' })
  await list.getByRole('button', { name: 'Options for C' }).click()
  await page.getByRole('button', { name: 'Open side by side' }).click()
  await expect(scripts(page)).toHaveCount(2)
  await list.getByRole('button', { name: 'A', exact: true }).click()
  await expect(scripts(page)).toHaveCount(2)
  await expect(text(page, 'A')).toBeFocused()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('!')
  await page.getByRole('button', { name: 'Close A' }).click()
  await expect(scripts(page)).toHaveCount(1)
  await expect(text(page, 'C')).toHaveText('C text.')
  await list.getByRole('button', { name: 'A', exact: true }).click()
  await expect(text(page, 'A')).toContainText('!')
  // Deleting the tab on the other side leaves one.
  await list.getByRole('button', { name: 'Options for B' }).click()
  await page.getByRole('button', { name: 'Open side by side' }).click()
  await list.getByRole('button', { name: 'Options for A' }).click()
  await page.getByRole('button', { name: 'Delete tab' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete tab' }).click()
  await expect(scripts(page)).toHaveCount(1)
  await expect(text(page, 'B')).toBeVisible()
})

test('adds a tab when the script has only one, and resizes from the keyboard', async ({ page }) => {
  await openTabs(page, ['Only'])
  await splitButton(page).click()
  await expect(scripts(page)).toHaveCount(2)
  const width = async () => (await pane(page, 'Only').boundingBox())!.width
  const before = await width()
  await page.getByRole('separator', { name: 'Resize tabs' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect.poll(width).toBeGreaterThan(before + 20)
  // Turning it off keeps the side being written in.
  await text(page, 'Only').click()
  await splitButton(page).click()
  await expect(scripts(page)).toHaveCount(1)
  await expect(text(page, 'Only')).toHaveText('Only text.')
})

test('fits the whole page in each side', async ({ page }) => {
  await openTabs(page, ['Draft', 'Notes'])
  await splitButton(page).click()
  for (const width of [1920, 1440, 1100, 900, 840]) {
    await page.setViewportSize({ width, height: 900 })
    await expect.poll(() => page.locator('.writer').evaluateAll(sides => sides.map(side => side.scrollWidth - side.clientWidth)), { message: `${width} px` }).toEqual([0, 0])
  }
})

test('stacks the two sides on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openTabs(page, ['Draft', 'Notes'])
  await page.getByRole('button', { name: 'View', exact: true }).click()
  await page.locator('.menu-popover').getByRole('button', { name: 'Two tabs side by side' }).click()
  const [first, second] = [await pane(page, 'Draft').boundingBox(), await pane(page, 'Notes').boundingBox()]
  expect(second!.y).toBeGreaterThanOrEqual(first!.y + first!.height)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
})
