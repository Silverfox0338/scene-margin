import { expect, test, type Locator, type Page } from '@playwright/test'

type TestBlock = { kind: string; text: string; [key: string]: unknown }
const kinds = ['scene', 'action', 'character', 'dialogue', 'choice', 'outcome', 'audio']
const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const menus = (page: Page) => page.getByRole('navigation', { name: 'Document menus' })
const graph = (page: Page) => page.getByRole('region', { name: 'Dialog graph' })
const scene = (page: Page, title: string) => graph(page).locator('.graph-node', { has: page.locator('strong', { hasText: new RegExp(`^${title}$`) }) })
const handle = async (page: Page, title: string) => graph(page).locator(`[data-handle="${await scene(page, title).getAttribute('data-scene')}"]`)
const choices = (page: Page) => script(page).locator('[data-script-block="choice"]')
/** A choice in the script: its own text, and the scene it leads to, which the script shows beside it. */
async function expectChoice(page: Page, nth: number, text: string, leads: string | null) {
  await expect(choices(page).nth(nth)).toContainText(text)
  if (leads) await expect(choices(page).nth(nth)).toHaveAttribute('data-target-label', leads)
  else await expect(choices(page).nth(nth)).not.toHaveAttribute('data-target')
}
const editor = (page: Page) => graph(page).locator('.scene-editor')
const lines = (page: Page) => script(page).locator('[data-script-block]')
const rumor = 'id-aaaaaaaaaaaaaaaaaaaaaaaa', road = 'id-bbbbbbbbbbbbbbbbbbbbbbbb'

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

const blocks: TestBlock[] = [
  { kind: 'scene', text: 'THE TAVERN' }, { kind: 'character', text: 'BARKEEP' }, { kind: 'dialogue', text: 'What will it be?' },
  { kind: 'choice', text: 'Ask about the vault', target: rumor },
  { kind: 'scene', text: 'THE VAULT RUMOR', sceneId: rumor }, { kind: 'character', text: 'BARKEEP' }, { kind: 'dialogue', text: 'Nobody gets in.' },
  { kind: 'choice', text: 'Leave', target: road },
  { kind: 'scene', text: 'THE ROAD', sceneId: road }, { kind: 'action', text: 'You walk on.' },
]

async function openGraph(page: Page) {
  await page.setViewportSize({ width: 1500, height: 900 })
  await page.goto('/')
  const draft = { name: 'Edit', template: { id: 'game', format: 'game', name: 'Game narrative', description: 'Game narrative', kinds, blocks: [] },
    tabs: [{ id: 'main', name: 'Chapter 1', parentId: null, blocks }], npcs: [{ name: 'GUARD', color: '#3f8a4f' }] }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()
  await menus(page).getByRole('button', { name: 'View', exact: true }).click()
  await menus(page).getByRole('button', { name: 'Dialog graph', exact: true }).click()
  await expect(graph(page)).toBeVisible()
}

async function drag(page: Page, from: Locator, to: Locator | { x: number; y: number }) {
  const start = (await from.boundingBox())!
  const end = 'x' in to ? to : await to.boundingBox().then(box => ({ x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }))
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 8 })
  await page.mouse.up()
}

test('dragging from one scene to another adds a choice, ready to be named, that Undo takes back', async ({ page }) => {
  await openGraph(page)
  await drag(page, await handle(page, 'THE ROAD'), scene(page, 'THE TAVERN'))
  await expect(editor(page)).toHaveAttribute('aria-label', 'Edit THE ROAD')
  await expect(editor(page).getByLabel('Choice 11', { exact: true })).toBeFocused()
  await page.keyboard.type('Go back')
  await page.keyboard.press('Enter')
  await expectChoice(page, 2, 'Go back', 'THE TAVERN')
  await expect(graph(page).locator('.graph-edge title', { hasText: 'Go back' })).toHaveCount(1)
  // Two steps, the link and the name, both undone in the script.
  await script(page).click()
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(lines(page).last()).toHaveText('You walk on.')
  await expect(graph(page).locator('.graph-edge title', { hasText: 'Go back' })).toHaveCount(0)
})

test('dropping on empty space makes a new scene there, linked and ready to write', async ({ page }) => {
  await openGraph(page)
  const box = (await scene(page, 'THE VAULT RUMOR').boundingBox())!
  await drag(page, await handle(page, 'THE VAULT RUMOR'), { x: box.x + box.width / 2, y: box.y + 260 })
  const heading = editor(page).getByLabel('Scene heading')
  await expect(heading).toBeFocused()
  await page.keyboard.type('THE CELLAR')
  await page.keyboard.press('Enter')
  await expect(scene(page, 'THE CELLAR')).toBeVisible()
  // It sits where it was dropped, below the scene it came from.
  const placed = (await scene(page, 'THE CELLAR').boundingBox())!
  expect(placed.y).toBeGreaterThan(box.y + 150)
  // A line for someone with a profile.
  await editor(page).getByLabel('Add a line for').selectOption('GUARD')
  await editor(page).getByLabel('What GUARD says').fill('Halt.')
  await editor(page).getByLabel('What GUARD says').press('Enter')
  await expect(scene(page, 'THE CELLAR').locator('.graph-speakers .npc')).toHaveText(['GUARD'])
  await expect(script(page).locator('[data-script-block="dialogue"]').last()).toHaveText('Halt.')
  // The new choice in the vault rumor scene leads there.
  await expect(choices(page)).toHaveCount(3)
  await expectChoice(page, 2, '', 'THE CELLAR')
})

test('an arrow can be pointed elsewhere or unlinked, and a choice’s condition is checked as it is in the script', async ({ page }) => {
  await openGraph(page)
  await graph(page).locator('.graph-edge text', { hasText: 'Leave' }).dispatchEvent('pointerdown')
  const menu = graph(page).getByRole('group', { name: 'Choice “Leave”' })
  await menu.getByLabel('Where “Leave” leads').selectOption({ label: '→ THE TAVERN' })
  await expectChoice(page, 1, 'Leave', 'THE TAVERN')
  await graph(page).locator('.graph-edge text', { hasText: 'Leave' }).dispatchEvent('pointerdown')
  await page.keyboard.press('Delete')
  await expectChoice(page, 1, 'Leave', null)
  await expect(graph(page).locator('.graph-edge title', { hasText: 'Leave' })).toHaveCount(0)

  await scene(page, 'THE VAULT RUMOR').focus()
  await page.keyboard.press('e')
  const choice = editor(page).getByLabel('Choice 8', { exact: true })
  await choice.fill('[if gold >= 5] Leave')
  await choice.press('Enter')
  await expect(editor(page).locator('.field-problem')).toContainText('“gold” isn’t a variable yet')
  await editor(page).getByLabel('Where choice 8 leads').selectOption({ label: '→ THE ROAD' })
  await expectChoice(page, 1, '[if gold >= 5] Leave', 'THE ROAD')
})

test('scenes moved by hand stay put, and Tidy layout puts them back', async ({ page }) => {
  await openGraph(page)
  const before = (await scene(page, 'THE ROAD').boundingBox())!
  await drag(page, scene(page, 'THE ROAD'), { x: before.x + before.width / 2, y: before.y + before.height / 2 + 200 })
  await expect.poll(async () => (await scene(page, 'THE ROAD').boundingBox())!.y).toBeGreaterThan(before.y + 100)
  // A drag isn't a click, so the script's cursor stays where it was.
  await expect(scene(page, 'THE ROAD')).not.toHaveClass(/current/)
  await graph(page).getByRole('button', { name: 'Close dialog graph' }).click()
  await menus(page).getByRole('button', { name: 'View', exact: true }).click()
  await menus(page).getByRole('button', { name: 'Dialog graph', exact: true }).click()
  const fitted = (await scene(page, 'THE TAVERN').boundingBox())!
  await expect.poll(async () => (await scene(page, 'THE ROAD').boundingBox())!.y - fitted.y).toBeGreaterThan(80)
  await graph(page).getByRole('button', { name: 'Tidy layout' }).click()
  await expect.poll(async () => Math.round((await scene(page, 'THE ROAD').boundingBox())!.y - (await scene(page, 'THE TAVERN').boundingBox())!.y)).toBe(0)
  await expect(graph(page).getByRole('button', { name: 'Tidy layout' })).toHaveCount(0)
})
