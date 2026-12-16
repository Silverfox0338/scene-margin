import { expect, test, type Page } from '@playwright/test'

type TestBlock = { kind: string; text: string; [key: string]: unknown }
type TestTab = { name: string; blocks: TestBlock[] }
const film = ['scene', 'action', 'character', 'dialogue', 'parenthetical', 'transition']
const pane = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const text = (page: Page, name: string) => pane(page, name).getByRole('textbox', { name: 'Script draft' })
const scripts = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const tabList = (page: Page) => page.getByRole('navigation', { name: 'Document tabs' })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Rename character' })
const blocks = (page: Page, name: string, kind: string) => text(page, name).locator(`[data-script-block="${kind}"]`)

async function openTabs(page: Page, tabs: TestTab[], format = 'film', kinds = film) {
  await page.goto('/')
  const draft = { name: 'Rename test', template: { id: format, format, name: format, description: format, kinds, blocks: [] },
    tabs: tabs.map((tab, index) => ({ id: `tab-${index}`, parentId: null, ...tab })) }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(scripts(page)).toBeVisible()
  await page.waitForTimeout(250)
}

async function openRename(page: Page) {
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Rename character…' }).click()
  await expect(dialog(page)).toBeVisible()
}

const project: TestTab[] = [
  { name: 'Opening', blocks: [
    { kind: 'scene', text: "INT. MARA'S FLAT - NIGHT" },
    { kind: 'action', text: 'MARA, 30s, waits. Mara may go. Tamara stays.', spans: [{ from: 0, to: 4, formats: ['bold'] }] },
    { kind: 'character', text: 'MARA' }, { kind: 'dialogue', text: 'Hi.' },
    { kind: 'character', text: 'TOM' }, { kind: 'dialogue', text: 'Mara?' },
    { kind: 'character', text: 'MARA (V.O.)' }, { kind: 'dialogue', text: 'Later.' },
  ] },
  { name: 'Ending', blocks: [
    { kind: 'character', text: "MARA (CONT'D)" }, { kind: 'dialogue', text: 'Again.' },
    { kind: 'action', text: 'Tom watches Mara.' },
  ] },
]

test('renames a character in every tab, cues and mentions alike', async ({ page }) => {
  await openTabs(page, project)
  await openRename(page)
  const character = dialog(page).getByRole('combobox', { name: 'Character' })
  await expect(character).toHaveValue('MARA')
  await expect(character.locator('option')).toHaveText(['MARA (3 cues)', 'TOM (1 cue)'])
  await expect(dialog(page).getByRole('button', { name: 'Rename' })).toBeDisabled()
  await dialog(page).getByRole('textbox', { name: 'New name' }).fill('Nina')
  // Lowercase "may" and the "mara" inside Tamara are left alone.
  await expect(dialog(page)).toContainText('Changes 3 cues and 5 mentions in 2 tabs.')
  await dialog(page).getByRole('button', { name: 'Rename' }).click()
  await expect(dialog(page)).toHaveCount(0)

  await expect(blocks(page, 'Opening', 'scene')).toHaveText("INT. NINA'S FLAT - NIGHT")
  await expect(blocks(page, 'Opening', 'action')).toHaveText('NINA, 30s, waits. Nina may go. Tamara stays.')
  await expect(blocks(page, 'Opening', 'action').locator('strong')).toHaveText('NINA')
  await expect(blocks(page, 'Opening', 'character')).toHaveText(['NINA', 'TOM', 'NINA (V.O.)'])
  await expect(blocks(page, 'Opening', 'dialogue').nth(1)).toHaveText('Nina?')

  await tabList(page).getByRole('button', { name: 'Ending', exact: true }).click()
  await expect(blocks(page, 'Ending', 'character')).toHaveText("NINA (CONT'D)")
  await expect(blocks(page, 'Ending', 'action')).toHaveText('Tom watches Nina.')

  // Undo reverses the rename in a tab that was open.
  await tabList(page).getByRole('button', { name: 'Opening', exact: true }).click()
  await text(page, 'Opening').click()
  await page.keyboard.press('Control+z')
  await expect(blocks(page, 'Opening', 'character')).toHaveText(['MARA', 'TOM', 'MARA (V.O.)'])
  await expect(page.locator('.save-indicator')).toHaveText(/^Saved/)
  await page.reload()
  await expect(scripts(page)).toBeVisible()
  await tabList(page).getByRole('button', { name: 'Ending', exact: true }).click()
  await expect(blocks(page, 'Ending', 'character')).toHaveText("NINA (CONT'D)")
})

test('renames cues only, starts from the cue at the cursor, and warns before joining characters', async ({ page }) => {
  await openTabs(page, project)
  await blocks(page, 'Opening', 'character').nth(1).click()
  await openRename(page)
  await expect(dialog(page).getByRole('combobox', { name: 'Character' })).toHaveValue('TOM')
  await dialog(page).getByRole('combobox', { name: 'Character' }).selectOption('MARA')
  await dialog(page).getByRole('textbox', { name: 'New name' }).fill('tom')
  await expect(dialog(page).getByRole('alert')).toHaveText('TOM already has cues. Renaming joins the two characters.')
  await dialog(page).getByRole('textbox', { name: 'New name' }).fill('Nina')
  await dialog(page).getByRole('checkbox', { name: /Also rename where the name is written/ }).uncheck()
  await expect(dialog(page)).toContainText('Changes 3 cues in 2 tabs.')
  await dialog(page).getByRole('button', { name: 'Rename' }).click()
  await expect(blocks(page, 'Opening', 'character')).toHaveText(['NINA', 'TOM', 'NINA (V.O.)'])
  await expect(blocks(page, 'Opening', 'action')).toHaveText('MARA, 30s, waits. Mara may go. Tamara stays.')
})

test('offers renaming only in scripts with cues', async ({ page }) => {
  await openTabs(page, [{ name: 'Notes', blocks: [{ kind: 'action', text: 'Free writing.' }] }], 'freeform', ['action', 'line', 'title', 'section', 'bullet', 'numbered', 'scene', 'direction'])
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Find and replace…' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Rename character…' })).toHaveCount(0)
})
