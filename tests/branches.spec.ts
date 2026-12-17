import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

type TestBlock = { kind: string; text: string; [key: string]: unknown }
const kinds = ['scene', 'action', 'character', 'dialogue', 'choice', 'outcome', 'audio']
const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const outline = (page: Page) => page.getByRole('region', { name: 'Script headings' })
const menus = (page: Page) => page.getByRole('navigation', { name: 'Document menus' })
const linkDialog = (page: Page) => page.getByRole('dialog', { name: 'Choice leads to' })
const chips = (page: Page) => script(page).locator('.choice-target')
// Clicks on a choice land on its words, since a linked choice's center can be its link, which jumps away.
const block = (page: Page, kind: string, text: string) => script(page).locator(`[data-script-block="${kind}"]`, { hasText: text })
const cave = 'id-aaaaaaaaaaaaaaaaaaaaaaaa'
const road = 'id-bbbbbbbbbbbbbbbbbbbbbbbb'
const gone = 'id-cccccccccccccccccccccccc'

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

async function openGame(page: Page, blocks: TestBlock[]) {
  await page.goto('/')
  const draft = { name: 'Branches', template: { id: 'game', format: 'game', name: 'Game narrative', description: 'Game narrative', kinds, blocks: [] },
    tabs: [{ id: 'main', name: 'Script', parentId: null, blocks }] }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()
  await page.getByRole('button', { name: 'Document tabs', exact: true }).click()
  await expect(outline(page)).toBeVisible()
}

async function formatMenu(page: Page, item: string) {
  await menus(page).getByRole('button', { name: 'Format', exact: true }).click()
  await menus(page).getByRole('button', { name: item }).click()
}

/** The text of the block the cursor is in. */
const cursorBlock = (page: Page) => page.evaluate(() => {
  const node = window.getSelection()?.anchorNode
  return (node instanceof Element ? node : node?.parentElement)?.closest('[data-script-block]')?.textContent ?? ''
})

/** Pastes script blocks as the editor copies them: whole blocks, with their data. */
async function pasteBlocks(page: Page, html: string) {
  await script(page).evaluate((editor, markup) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/html', markup)
    clipboardData.setData('text/plain', 'pasted')
    editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  }, html)
}

test('links a choice from the Format menu, follows the scene when it is renamed, and jumps to it', async ({ page }) => {
  await openGame(page, [
    { kind: 'scene', text: 'OPENING' }, { kind: 'choice', text: 'Open the door' }, { kind: 'outcome', text: 'It creaks.' },
    { kind: 'scene', text: 'THE CAVE' }, { kind: 'action', text: 'Dark.' },
    { kind: 'scene', text: 'THE ROAD' }, { kind: 'action', text: 'Dust.' },
  ])
  await block(page, 'choice', 'Open the door').click({ position: { x: 20, y: 8 } })
  await formatMenu(page, 'Choice leads to…')
  await expect(linkDialog(page).getByRole('button', { name: 'Remove link' })).toHaveCount(0)
  await linkDialog(page).getByLabel('Find a scene').fill('cave')
  await expect(linkDialog(page).getByRole('radio')).toHaveCount(1)
  await linkDialog(page).getByText('THE CAVE').click()
  await linkDialog(page).getByRole('button', { name: 'Link scene' }).click()
  await expect(chips(page)).toHaveText(['THE CAVE'])
  // The choice's own text is unchanged: the scene is shown after it, not typed into it.
  await expect(script(page).locator('[data-script-block="choice"]')).toHaveAttribute('data-target-label', 'THE CAVE')

  await block(page, 'scene', 'THE CAVE').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' ENTRANCE')
  await expect(chips(page)).toHaveText(['THE CAVE ENTRANCE'])

  await block(page, 'action', 'Dust.').click()
  await chips(page).click()
  expect(await cursorBlock(page)).toBe('THE CAVE ENTRANCE')

  await page.reload()
  await expect(chips(page)).toHaveText(['THE CAVE ENTRANCE'])
  await block(page, 'choice', 'Open the door').click({ position: { x: 20, y: 8 } })
  await formatMenu(page, 'Go to linked scene')
  expect(await cursorBlock(page)).toBe('THE CAVE ENTRANCE')

  // Undo takes the link back off.
  await block(page, 'choice', 'Open the door').click({ position: { x: 20, y: 8 } })
  await formatMenu(page, 'Choice leads to…')
  await expect(linkDialog(page).getByRole('radio', { name: 'THE CAVE ENTRANCE' })).toBeChecked()
  await linkDialog(page).getByText('THE ROAD').click()
  await linkDialog(page).getByRole('button', { name: 'Link scene' }).click()
  await expect(chips(page)).toHaveText(['THE ROAD'])
  await page.keyboard.press('Control+z')
  await expect(chips(page)).toHaveText(['THE CAVE ENTRANCE'])
})

test('typing -> in a choice offers the scenes and links the one picked', async ({ page }) => {
  await openGame(page, [
    { kind: 'scene', text: 'OPENING' }, { kind: 'choice', text: 'Walk away' },
    { kind: 'scene', text: 'THE CAVE' }, { kind: 'scene', text: 'THE ROAD' },
  ])
  await block(page, 'choice', 'Walk away').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' -> ro')
  const list = page.getByRole('listbox', { name: 'Suggestions' })
  await expect(list.getByRole('option')).toHaveText(['THE ROAD'])
  await page.keyboard.press('Enter')
  await expect(list).toBeHidden()
  await expect(script(page).locator('[data-script-block="choice"] .choice-target')).toHaveText('THE ROAD')
  await expect(script(page).locator('[data-script-block="choice"]')).toHaveText(/^Walk awayTHE ROAD$/)
})

test('warns about missing scenes and scenes nothing leads to, and a link can be removed', async ({ page }) => {
  await openGame(page, [
    { kind: 'scene', text: 'OPENING' }, { kind: 'choice', text: 'Climb', target: gone }, { kind: 'choice', text: 'Walk', target: road },
    { kind: 'scene', text: 'THE CAVE' }, { kind: 'action', text: 'Dark.' },
    { kind: 'scene', text: 'THE ROAD', sceneId: road }, { kind: 'action', text: 'Dust.' },
  ])
  await expect(chips(page)).toHaveText(['Missing scene', 'THE ROAD'])
  const item = (text: string) => outline(page).locator('li', { hasText: text })
  await expect(item('OPENING')).toContainText('A choice leads to a missing scene')
  // Every choice in the opening leads somewhere else, so the cave is cut off.
  await expect(item('THE CAVE')).toContainText('Nothing leads here')
  await expect(item('THE ROAD')).not.toContainText('Nothing leads here')

  await block(page, 'choice', 'Climb').click()
  await formatMenu(page, 'Choice leads to…')
  await expect(linkDialog(page)).toContainText('The scene this choice led to is gone.')
  await linkDialog(page).getByRole('button', { name: 'Remove link' }).click()
  await expect(chips(page)).toHaveText(['THE ROAD'])
  // A choice that leads nowhere reads on, so the cave is reached again.
  await expect(item('OPENING')).not.toContainText('missing scene')
  await expect(item('THE CAVE')).not.toContainText('Nothing leads here')
})

test('a moved or cut and pasted scene keeps its links, and a pasted copy does not take them', async ({ page }) => {
  await openGame(page, [
    { kind: 'scene', text: 'OPENING' }, { kind: 'choice', text: 'Walk', target: road },
    { kind: 'scene', text: 'THE CAVE' }, { kind: 'action', text: 'Dark.' },
    { kind: 'scene', text: 'THE ROAD', sceneId: road }, { kind: 'action', text: 'Dust.' },
  ])
  await outline(page).locator('button[draggable]', { hasText: 'THE ROAD' }).focus()
  await page.keyboard.press('Alt+ArrowUp')
  await expect(outline(page).locator('li').nth(1)).toContainText('THE ROAD')
  await expect(chips(page)).toHaveText(['THE ROAD'])

  // A copy pasted while the scene is still there gets no ID of its own, so the choice still leads to the original.
  await block(page, 'action', 'Dark.').click()
  await page.keyboard.press('End')
  await pasteBlocks(page, `<div data-pm-slice="0 0 []" data-script-block="scene" data-scene-id="${road}">THE ROAD AGAIN</div>`)
  await expect(block(page, 'scene', 'THE ROAD AGAIN')).toBeVisible()
  await expect(script(page).locator('[data-scene-id]')).toHaveText(['THE ROAD'])
  await expect(chips(page)).toHaveText(['THE ROAD'])

  // Removing the scene breaks the link; pasting it back, as a cut and paste does, mends it.
  const heading = block(page, 'scene', /^THE ROAD$/)
  await heading.click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Home')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await expect(script(page).locator('[data-scene-id]')).toHaveCount(0)
  await expect(chips(page)).toHaveText(['Missing scene'])
  await block(page, 'action', 'Dark.').click()
  await page.keyboard.press('End')
  await pasteBlocks(page, `<div data-pm-slice="0 0 []" data-script-block="scene" data-scene-id="${road}">THE ROAD</div>`)
  await expect(chips(page)).toHaveText(['THE ROAD'])
})

test('exports name the scene after each choice, and say so first', async ({ page }) => {
  await openGame(page, [
    { kind: 'scene', text: 'OPENING' }, { kind: 'choice', text: 'Go in', target: cave },
    { kind: 'scene', text: 'THE CAVE', sceneId: cave }, { kind: 'action', text: 'Dark.' },
  ])
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.getByRole('button', { name: 'Plain text', exact: true }).click()
  const warning = page.getByRole('dialog', { name: 'Export to Plain text?' })
  await expect(warning.locator('li')).toHaveText(['1 choice link will become text after its choice, such as “→ THE CAVE”.'])
  const waiting = page.waitForEvent('download')
  await warning.getByRole('button', { name: 'Export anyway' }).click()
  expect(await readFile(await (await waiting).path(), 'utf8')).toContain('OPENING\n\nGo in → THE CAVE\n\nTHE CAVE\n\nDark.')
})

test('a backup with the same scene ID twice is refused', async ({ page }) => {
  await page.goto('/')
  const draft = { name: 'Broken', template: { id: 'game', format: 'game', name: 'Game narrative', description: 'Game narrative', kinds, blocks: [] },
    tabs: [{ id: 'main', name: 'Script', parentId: null, blocks: [{ kind: 'scene', text: 'A', sceneId: cave }, { kind: 'scene', text: 'B', sceneId: cave }] }] }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(page.getByText('A scene ID is duplicated.')).toBeVisible()
})
