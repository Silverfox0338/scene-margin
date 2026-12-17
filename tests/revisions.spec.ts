import { expect, test, type Page } from '@playwright/test'

type TestBlock = { kind: string; text: string; [key: string]: unknown }
const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const menus = (page: Page) => page.getByRole('navigation', { name: 'Document menus' })
const kinds = ['scene', 'action', 'character', 'dialogue', 'parenthetical', 'transition']
const blue = 'id-' + 'b'.repeat(24)
const pink = 'id-' + 'c'.repeat(24)
const sets = [{ id: blue, name: 'Blue Revision', color: '#cfe0f7', date: '2026-12-01' }, { id: pink, name: 'Pink Revision', color: '#f9d3e0', date: '2026-12-10' }]
// Labels and marks are drawn as decorations on the frame after an edit, so checks poll them.
const labels = (page: Page) => script(page).locator('[data-script-block="scene"]').evaluateAll(items => items.map(item => `${item.getAttribute('data-scene-number')} ${item.textContent}`))
const pageNumbers = (page: Page) => page.locator('.page-sheet').evaluateAll(items => items.map(item => item.querySelector('.page-number')?.textContent ?? ''))
const markCount = (page: Page) => script(page).locator('.revision-marks > span').count()

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

async function openScript(page: Page, blocks: TestBlock[], extra: Record<string, unknown> = {}, tab: Record<string, unknown> = {}) {
  await page.goto('/')
  const draft = { name: 'Revisions', template: { id: 'film', format: 'film', name: 'Film', description: 'Film', kinds, blocks: [] },
    tabs: [{ id: 'main', name: 'Script', parentId: null, blocks, ...tab }], sceneNumbers: true, ...extra }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()
}

async function choose(page: Page, label: string) {
  await menus(page).getByRole('button', { name: 'Revisions', exact: true }).click()
  await menus(page).getByRole('button', { name: label, exact: true }).click()
}

const scenes = (count: number): TestBlock[] => Array.from({ length: count }, (_, index) => [
  { kind: 'scene', text: `INT. ROOM ${index + 1} - DAY` }, { kind: 'action', text: `Something happens in room ${index + 1}.` },
]).flat()

/** Enough action to fill several pages. */
const longScript = (): TestBlock[] => Array.from({ length: 60 }, (_, index) => ({ kind: 'action', text: `Line ${index + 1} of the scene.` }))

test('revision mode marks new and changed lines in the margin and colors their page', async ({ page }) => {
  await openScript(page, scenes(2))
  await expect(page.locator('.page-sheet.revised')).toHaveCount(0)

  await choose(page, 'Revision mode')
  await expect(page.locator('.status-revision')).toHaveText('Blue Revision')
  await script(page).getByText('Something happens in room 1.').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' A door slams.')
  await expect.poll(() => markCount(page)).toBe(1)
  const sheet = page.locator('.page-sheet').first()
  await expect(sheet).toHaveClass(/revised/)
  await expect(sheet.locator('.page-revision')).toHaveText(/^Blue Revision \(\d+\/\d+\/\d\d\)$/)
  // The mark sits in the right margin, level with the changed line.
  const [mark, line] = await Promise.all([script(page).locator('.revision-marks > span').boundingBox(), script(page).getByText(/A door slams/).boundingBox()])
  expect(mark!.x).toBeGreaterThan(line!.x + line!.width)
  expect(Math.abs(mark!.y - line!.y)).toBeLessThan(4)

  // A deletion marks the paragraph it happened in.
  await script(page).getByText('Something happens in room 2.').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Backspace')
  await expect.poll(() => markCount(page)).toBe(2)

  // With revision mode off, typing beside marked text adds no mark.
  await choose(page, 'Revision mode')
  await expect(page.locator('.status-revision')).toHaveCount(0)
  await script(page).getByText(/A door slams/).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' Quiet.')
  await page.reload()
  await expect.poll(() => markCount(page)).toBe(2)
  await expect(script(page).locator('[data-revision]', { hasText: 'Quiet' })).toHaveCount(0)

  // Clearing the marks gives the pages back their white paper.
  await choose(page, 'Clear revision marks')
  await expect.poll(() => markCount(page)).toBe(0)
  await expect(page.locator('.page-sheet.revised')).toHaveCount(0)
})

test('marks and paper colors come back from a backup, with the latest revision winning', async ({ page }) => {
  const blocks = longScript()
  blocks[1] = { ...blocks[1], spans: [{ from: 0, to: 4, formats: [], revision: blue }] }
  blocks[2] = { ...blocks[2], revision: pink }
  blocks[55] = { ...blocks[55], revision: blue }
  await openScript(page, blocks, { revisions: { sets, current: pink } })
  await expect.poll(() => markCount(page)).toBe(3)
  const sheets = page.locator('.page-sheet')
  await expect(sheets.nth(0)).toHaveCSS('--revision-color', '#f9d3e0')
  await expect(sheets.nth(1)).not.toHaveClass(/revised/)
  await expect(sheets.last()).toHaveCSS('--revision-color', '#cfe0f7')
  // Revision mode was off when the backup was made.
  await expect(page.locator('.status-revision')).toHaveCount(0)

  // Printing the Pink pages prints only the page whose latest change is Pink, on pink paper.
  const printed = await page.evaluate(() => new Promise<{ count: number; colors: string[]; numbers: string[] }>(resolve => {
    window.print = () => {
      const pages = Array.from(document.querySelectorAll<HTMLElement>('.print-page'))
      resolve({ count: pages.length, colors: pages.map(item => item.style.getPropertyValue('--revision-color')), numbers: pages.map(item => item.querySelector('.page-number')?.textContent ?? '') })
    }
    const menu = document.querySelector<HTMLElement>('nav[aria-label="Document menus"]')!
    Array.from(menu.querySelectorAll('button')).find(button => button.textContent === 'Revisions')!.click()
    requestAnimationFrame(() => Array.from(menu.querySelectorAll('button')).find(button => button.textContent === 'Print Pink Revision pages')!.click())
  }))
  expect(printed).toEqual({ count: 1, colors: ['#f9d3e0'], numbers: ['Pink Revision (12/10/26)'] })
})

test('locked scenes letter new scenes and keep deleted ones as OMITTED', async ({ page }) => {
  await openScript(page, scenes(3))
  await choose(page, 'Lock scene numbers')
  await expect.poll(() => labels(page)).toEqual(['1 INT. ROOM 1 - DAY', '2 INT. ROOM 2 - DAY', '3 INT. ROOM 3 - DAY'])

  // A scene added after the last one takes a letter, not the next number.
  await script(page).getByText('Something happens in room 3.').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Alt+1')
  await page.keyboard.type('EXT. YARD - NIGHT')
  await expect.poll(() => labels(page)).toEqual(['1 INT. ROOM 1 - DAY', '2 INT. ROOM 2 - DAY', '3 INT. ROOM 3 - DAY', '3A EXT. YARD - NIGHT'])

  // Omit scene removes the scene and leaves its heading.
  await script(page).getByText('INT. ROOM 2 - DAY').click()
  await choose(page, 'Omit scene')
  await expect.poll(() => labels(page)).toEqual(['1 INT. ROOM 1 - DAY', '2 OMITTED', '3 INT. ROOM 3 - DAY', '3A EXT. YARD - NIGHT'])
  await expect(script(page).getByText('Something happens in room 2.')).toHaveCount(0)

  // Deleting a heading by hand leaves it too: emptied, then joined to the line before.
  await script(page).getByText('INT. ROOM 3 - DAY').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Home')
  await page.keyboard.press('Delete')
  await page.keyboard.press('Backspace')
  await expect.poll(() => labels(page)).toEqual(['1 INT. ROOM 1 - DAY', '2 OMITTED', '3 OMITTED', '3A EXT. YARD - NIGHT'])
  // So does turning it into another element.
  await script(page).getByText('INT. ROOM 1 - DAY').click()
  await page.keyboard.press('Alt+2')
  await expect.poll(() => labels(page)).toEqual(['1 OMITTED', '2 OMITTED', '3 OMITTED', '3A EXT. YARD - NIGHT'])

  // Renumbering waits until the scenes are unlocked, and then omitted scenes can go.
  await menus(page).getByRole('button', { name: 'Format', exact: true }).click()
  await expect(menus(page).getByRole('button', { name: 'Renumber scenes' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await choose(page, 'Unlock scene numbers')
  await script(page).locator('[data-script-block="scene"][data-scene-number="3"]').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Home')
  await page.keyboard.press('Delete')
  await page.keyboard.press('Backspace')
  await expect.poll(() => labels(page)).toEqual(['1 OMITTED', '2 OMITTED', '3A EXT. YARD - NIGHT'])
})

test('locked pages run onto A pages and join pages whose first lines are gone', async ({ page }) => {
  await openScript(page, longScript())
  const count = await page.locator('.page-sheet').count()
  expect(count).toBeGreaterThanOrEqual(3)
  await choose(page, 'Lock pages')
  await expect.poll(() => pageNumbers(page)).toEqual(['', ...Array.from({ length: count - 1 }, (_, index) => `${index + 2}.`)])

  // Lines added to page 1 spill onto 1A, and page 2 still starts where it did.
  const second = await script(page).locator('.page-gap').first().evaluate(gap => gap.nextElementSibling?.textContent)
  await script(page).getByText('Line 1 of', { exact: false }).click()
  await page.keyboard.press('End')
  for (let line = 0; line < 4; line++) {
    await page.keyboard.press('Enter')
    await page.keyboard.type('An added line.')
  }
  await expect.poll(() => pageNumbers(page)).toEqual(['', '1A.', ...Array.from({ length: count - 1 }, (_, index) => `${index + 2}.`)])
  await expect.poll(() => script(page).locator('.page-gap').nth(1).evaluate(gap => gap.nextElementSibling?.textContent)).toBe(second)
  await expect(page.locator('.statusbar')).toContainText('of ' + (count + 1))

  // Deleting the line page 3 starts on joins page 3 to the page before it.
  const third = await script(page).locator('.page-gap').nth(2).evaluate(gap => gap.nextElementSibling?.textContent)
  await script(page).getByText(third!).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Home')
  await page.keyboard.press('Delete')
  await page.keyboard.press('Backspace')
  await expect.poll(async () => (await pageNumbers(page)).slice(0, 4)).toEqual(['', '1A.', '2-3.', '2A.'])

  // Locks survive a reload, and unlocking numbers the pages in order again.
  await page.reload()
  await expect.poll(async () => (await pageNumbers(page)).slice(0, 4)).toEqual(['', '1A.', '2-3.', '2A.'])
  await choose(page, 'Unlock pages')
  await expect.poll(async () => (await pageNumbers(page)).slice(0, 3)).toEqual(['', '2.', '3.'])
})

test('the revisions panel starts revisions in color order and says what exports leave out', async ({ page }) => {
  await openScript(page, scenes(1))
  await choose(page, 'Revisions and locking…')
  const panel = page.getByRole('complementary', { name: 'Writing tools' })
  await expect(panel.getByText('No revisions yet.')).toBeVisible()
  await panel.getByRole('button', { name: 'New revision' }).click()
  await panel.getByRole('button', { name: 'New revision' }).click()
  await expect.poll(() => panel.getByRole('textbox', { name: 'Revision name' }).evaluateAll(items => items.map(item => (item as HTMLInputElement).value))).toEqual(['Blue Revision', 'Pink Revision'])
  await expect(panel.getByRole('button', { name: 'Mark changes with Pink Revision' })).toHaveAttribute('aria-pressed', 'true')
  await expect(panel.getByRole('checkbox', { name: 'Mark changes with Pink Revision' })).toBeChecked()
  await panel.getByRole('button', { name: 'Mark changes with Blue Revision' }).click()
  await expect(page.locator('.status-revision')).toHaveText('Blue Revision')
  await panel.getByRole('combobox', { name: 'Paper color of Blue Revision' }).selectOption('Green')

  await script(page).getByText('Something happens in room 1.').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' More.')
  await expect(page.locator('.page-sheet').first()).toHaveCSS('--revision-color', '#d3efcb')

  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('button', { name: 'Final Draft (.fdx)' }).click()
  await expect(page.getByRole('dialog', { name: 'Export to Final Draft?' })).toContainText('Revision marks and colored revision pages will be left out.')
})
