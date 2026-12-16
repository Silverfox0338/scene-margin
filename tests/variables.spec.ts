import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

type TestBlock = { kind: string; text: string; [key: string]: unknown }
const kinds = ['scene', 'action', 'character', 'dialogue', 'choice', 'outcome', 'audio']
const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const outline = (page: Page) => page.getByRole('region', { name: 'Script headings' })
const menus = (page: Page) => page.getByRole('navigation', { name: 'Document menus' })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Variables' })
const marks = (page: Page) => script(page).locator('.script-logic')
const problems = (page: Page) => script(page).locator('.logic-problem')

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

async function openGame(page: Page, blocks: TestBlock[], variables?: unknown[]) {
  await page.goto('/')
  const draft = { name: 'Variables', template: { id: 'game', format: 'game', name: 'Game narrative', description: 'Game narrative', kinds, blocks: [] },
    tabs: [{ id: 'main', name: 'Script', parentId: null, blocks }], ...(variables ? { variables } : {}) }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()
  await page.getByRole('button', { name: 'Document tabs', exact: true }).click()
  await expect(outline(page)).toBeVisible()
}

async function openVariables(page: Page) {
  await menus(page).getByRole('button', { name: 'Format', exact: true }).click()
  await menus(page).getByRole('button', { name: 'Variables…' }).click()
  await expect(dialog(page)).toBeVisible()
}

const game: TestBlock[] = [
  { kind: 'scene', text: 'THE GATE' },
  { kind: 'choice', text: '[if gold >= 5] Pay the guard' }, { kind: 'outcome', text: 'He steps aside. [gold -= 5]' },
  { kind: 'choice', text: '[if has_key] Unlock the side door' }, { kind: 'outcome', text: 'He [sighs] and looks away.' },
]

test('marks conditions and changes, and says what is wrong with a variable that is missing', async ({ page }) => {
  // A variable that can't be read is left out rather than refusing the project.
  await openGame(page, game, [{ name: 'gold', type: 'number', initial: 10 }, { name: 'bad name', type: 'number', initial: 0 }])
  await expect(marks(page)).toHaveText(['[if gold >= 5]', '[gold -= 5]', '[if has_key]'])
  await expect(marks(page).nth(1)).toHaveAttribute('title', 'Takes 5 from gold.')
  await expect(problems(page)).toHaveText(['[if has_key]'])
  await expect(problems(page)).toHaveAttribute('title', /“has_key” isn’t a variable yet/)
  await expect(outline(page).locator('li', { hasText: 'THE GATE' })).toContainText('A condition or change has a problem')

  // Brackets are ordinary text, so they print and export as they're written.
  await expect(script(page).locator('[data-script-block="outcome"]').nth(1)).toHaveText('He [sighs] and looks away.')

  // Typing a change that doesn't suit the variable marks it at once.
  await script(page).locator('[data-script-block="outcome"]').nth(1).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' [gold = "lots"]')
  await expect(problems(page)).toHaveCount(2)
  await expect(problems(page).nth(1)).toHaveAttribute('title', 'gold is a number, so it can’t be set to text.')
})

test('adds a missing variable from the Variables dialog, and keeps variables with the project', async ({ page }) => {
  await openGame(page, game, [{ name: 'gold', type: 'number', initial: 10, note: 'Coins carried' }])
  await openVariables(page)
  await expect(dialog(page).getByLabel('Name of gold')).toHaveValue('gold')
  await expect(dialog(page).getByLabel('Starting value of gold')).toHaveValue('10')
  await expect(dialog(page).getByLabel('Note for gold')).toHaveValue('Coins carried')
  await expect(dialog(page).locator('tbody tr').first()).toContainText('2×')
  const missing = dialog(page).getByRole('region', { name: 'Used in the script but not added' })
  await expect(missing).toContainText('has_key')
  await expect(missing).toContainText('looks like true or false')
  await missing.getByRole('button', { name: 'Add has_key' }).click()
  await expect(dialog(page).getByLabel('Type of has_key')).toHaveValue('boolean')
  await expect(missing).toBeHidden()
  await dialog(page).getByLabel('Starting value of has_key').selectOption('true')
  await dialog(page).getByRole('button', { name: 'Save variables' }).click()
  await expect(dialog(page)).toBeHidden()
  await expect(problems(page)).toHaveCount(0)
  await expect(outline(page).locator('li', { hasText: 'THE GATE' })).not.toContainText('problem')

  await page.reload()
  await expect(problems(page)).toHaveCount(0)
  await openVariables(page)
  await expect(dialog(page).getByLabel('Starting value of has_key')).toHaveValue('true')
  await dialog(page).getByRole('button', { name: 'Cancel' }).click()

  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download backup' }).click()
  expect(JSON.parse(await readFile(await (await waiting).path(), 'utf8')).draft.variables).toEqual([
    { name: 'gold', type: 'number', initial: 10, note: 'Coins carried' }, { name: 'has_key', type: 'boolean', initial: true },
  ])
})

test('the Variables dialog refuses names and values that cannot work', async ({ page }) => {
  await openGame(page, game, [{ name: 'gold', type: 'number', initial: 0 }])
  await openVariables(page)
  await dialog(page).getByRole('button', { name: 'Add variable' }).click()
  // A row's labels follow its name, so the new row is found by place.
  const name = dialog(page).locator('tbody tr').nth(1).getByRole('textbox').first()
  await name.fill('and')
  await expect(dialog(page)).toContainText('not if, and, or, not, true or false')
  await expect(dialog(page).getByRole('button', { name: 'Save variables' })).toBeDisabled()
  await name.fill('gold')
  await expect(dialog(page)).toContainText('Another variable has this name.')
  await name.fill('gems')
  await dialog(page).getByLabel('Starting value of gems').fill('a few')
  await expect(dialog(page)).toContainText('The starting value has to be a number.')
  await dialog(page).getByLabel('Starting value of gems').fill('3')
  await expect(dialog(page).getByRole('button', { name: 'Save variables' })).toBeEnabled()

  // Removing a variable the script uses warns that the script isn't changed.
  await dialog(page).getByRole('button', { name: 'Remove gold' }).click()
  await expect(dialog(page)).toContainText('Renaming a variable here doesn’t change the script.')
})

test('typing inside a bracket offers the project variables', async ({ page }) => {
  await openGame(page, [{ kind: 'scene', text: 'THE GATE' }, { kind: 'choice', text: 'Pay' }],
    [{ name: 'gold', type: 'number', initial: 0 }, { name: 'gems', type: 'number', initial: 0 }, { name: 'has_key', type: 'boolean', initial: false }])
  await script(page).locator('[data-script-block="choice"]').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' [if g')
  const list = page.getByRole('listbox', { name: 'Suggestions' })
  await expect(list.getByRole('option')).toHaveText(['gold', 'gems'])
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.keyboard.type(' > 2 and not h')
  await expect(list.getByRole('option')).toHaveText(['has_key'])
  await page.keyboard.press('Tab')
  await page.keyboard.type(']')
  await expect(script(page).locator('[data-script-block="choice"]')).toHaveText('Pay [if gems > 2 and not has_key]')
  await expect(marks(page)).toHaveText(['[if gems > 2 and not has_key]'])
  await expect(problems(page)).toHaveCount(0)
})
