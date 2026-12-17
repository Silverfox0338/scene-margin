import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

type TestBlock = { kind: string; text: string; [key: string]: unknown }
const kinds = ['scene', 'action', 'character', 'dialogue', 'choice', 'outcome', 'audio']
const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const outline = (page: Page) => page.getByRole('region', { name: 'Script headings' })
const item = (page: Page, text: string) => outline(page).locator('li', { hasText: text })
const never = (page: Page) => script(page).locator('.logic-never')
const vault = 'id-aaaaaaaaaaaaaaaaaaaaaaaa'
const variables = [{ name: 'has_key', type: 'boolean', initial: false }, { name: 'gold', type: 'number', initial: 3 }]

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

async function openGame(page: Page, tabs: TestBlock[][]) {
  await page.goto('/')
  const draft = { name: 'Paths', template: { id: 'game', format: 'game', name: 'Game narrative', description: 'Game narrative', kinds, blocks: [] },
    tabs: tabs.map((blocks, index) => ({ id: index ? `tab-${index}` : 'main', name: index ? `Chapter ${index + 1}` : 'Chapter 1', parentId: null, blocks })), variables }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()
  if (!await outline(page).isVisible()) await page.getByRole('button', { name: 'Document tabs', exact: true }).click()
  await expect(outline(page)).toBeVisible()
}

const gate: TestBlock[] = [
  { kind: 'scene', text: 'THE GATE' },
  { kind: 'choice', text: '[if has_key] Unlock the vault', target: vault },
  { kind: 'choice', text: '[if gold >= 5] Pay the guard' }, { kind: 'outcome', text: 'He nods. [gold -= 5]' },
  { kind: 'choice', text: 'Search the bushes [gold += 4]' }, { kind: 'outcome', text: 'You find coins.' },
  { kind: 'scene', text: 'THE ROAD' }, { kind: 'choice', text: 'Walk on', target: 'id-bbbbbbbbbbbbbbbbbbbbbbbb' },
  { kind: 'scene', text: 'THE VAULT', sceneId: vault }, { kind: 'action', text: 'Gold everywhere.' },
  { kind: 'scene', text: 'THE ROAD END', sceneId: 'id-bbbbbbbbbbbbbbbbbbbbbbbb' },
]

test('marks a condition that can never hold, takes its choice out of the paths, and notices when that changes', async ({ page }) => {
  await openGame(page, [gate])
  // Nothing ever sets has_key, so Unlock never shows and the vault, which only it leads to, is cut off.
  await expect(never(page)).toHaveText(['[if has_key]'])
  await expect(never(page)).toHaveAttribute('title', 'This condition can never hold, because has_key is always false. So this choice never shows.')
  await expect(item(page, 'THE GATE')).toContainText('A choice can never show')
  await expect(item(page, 'THE VAULT')).toContainText('Nothing leads here')
  // Gold can go up, so paying can happen in some playthrough.
  await expect(script(page).locator('.script-logic', { hasText: '[if gold >= 5]' })).not.toHaveClass(/logic-never/)

  await script(page).locator('[data-script-block="outcome"]', { hasText: 'You find coins.' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' And a key. [has_key = true]')
  await expect(never(page)).toHaveCount(0)
  await expect(item(page, 'THE GATE')).not.toContainText('can never show')
  await expect(item(page, 'THE VAULT')).not.toContainText('Nothing leads here')
})

test('says when no choice in a scene can ever show', async ({ page }) => {
  await openGame(page, [[
    { kind: 'scene', text: 'THE PIT' }, { kind: 'choice', text: '[if has_key] Climb out' }, { kind: 'choice', text: '[if gold > 100] Pay a rope seller' },
    { kind: 'scene', text: 'FREEDOM' },
  ]])
  await expect(never(page)).toHaveCount(2)
  await expect(item(page, 'THE PIT')).toContainText('No choice here can ever show')
  await expect(item(page, 'FREEDOM')).toContainText('Nothing leads here')
})

test('changes in another tab count, since every tab shares the variables', async ({ page }) => {
  await openGame(page, [gate, [{ kind: 'scene', text: 'THE SMITHY' }, { kind: 'choice', text: 'Buy a key [has_key = true]' }]])
  await expect(script(page).locator('.script-logic', { hasText: '[if has_key]' })).toBeVisible()
  await expect(never(page)).toHaveCount(0)
  await expect(item(page, 'THE VAULT')).not.toContainText('Nothing leads here')
})

test('lists broken paths before an export, and exports anyway on request', async ({ page }) => {
  await openGame(page, [[
    { kind: 'scene', text: 'THE PIT' }, { kind: 'choice', text: '[if has_key] Climb out' },
    { kind: 'scene', text: 'FREEDOM' }, { kind: 'action', text: 'Sky.' },
  ]])
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.getByRole('button', { name: 'Plain text', exact: true }).click()
  const check = page.getByRole('dialog', { name: 'Export to Plain text?' })
  await expect(check).toContainText('Some paths through this game script don’t work:')
  await expect(check.getByRole('region', { name: 'Story problems' }).locator('li')).toHaveText([
    'No path reaches FREEDOM.',
    'No choice in THE PIT can ever show, so a player would be stuck there.',
    '“Climb out” in THE PIT can never show, because has_key is always false.',
  ])
  const waiting = page.waitForEvent('download')
  await check.getByRole('button', { name: 'Export anyway' }).click()
  expect(await readFile(await (await waiting).path(), 'utf8')).toContain('[if has_key] Climb out')
})
