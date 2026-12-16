import { expect, test, type Page } from '@playwright/test'

type TestBlock = { kind: string; text: string; [key: string]: unknown }
type TestTab = { name: string; blocks: TestBlock[]; comments?: unknown[] }
const kinds = ['scene', 'action', 'character', 'dialogue', 'parenthetical', 'transition']
const pane = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const text = (page: Page, name: string) => pane(page, name).getByRole('textbox', { name: 'Script draft' })
const scripts = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const query = (page: Page) => page.getByRole('textbox', { name: 'Find text' })
const count = (page: Page) => page.locator('.match-count')
const results = (page: Page) => page.getByRole('group', { name: 'Tabs with matches' })
const tabList = (page: Page) => page.getByRole('navigation', { name: 'Document tabs' })

async function openTabs(page: Page, tabs: TestTab[]) {
  await page.goto('/')
  const draft = { name: 'Search test', template: { id: 'film', format: 'film', name: 'Film', description: 'Film', kinds, blocks: [] },
    tabs: tabs.map((tab, index) => ({ id: `tab-${index}`, parentId: null, ...tab })) }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(scripts(page)).toBeVisible()
  await page.waitForTimeout(250)
}

const project: TestTab[] = [
  { name: 'Opening', blocks: [{ kind: 'action', text: 'The lamp flickers.' }, { kind: 'action', text: 'Another lamp waits.' }] },
  { name: 'Middle', blocks: [{ kind: 'action', text: 'Nothing to see.' }] },
  { name: 'Ending', blocks: [{ kind: 'action', text: 'The lamp goes dark.', spans: [{ from: 4, to: 8, formats: ['bold'], commentIds: ['id-0123456789abcdef01234567'] }] }],
    comments: [{ id: 'id-0123456789abcdef01234567', body: 'Keep this?', quote: 'lamp', createdAt: 1 }] },
]

test('finds matches in every tab and steps between tabs', async ({ page }) => {
  await openTabs(page, project)
  await page.keyboard.press('Control+f')
  await query(page).fill('lamp')
  await expect(count(page)).toHaveText('1 of 2')
  await expect(results(page)).toHaveCount(0)

  await page.getByRole('checkbox', { name: 'All tabs' }).check()
  await expect(count(page)).toHaveText('1 of 3')
  await expect(results(page).getByRole('button')).toHaveText(['Opening (2)', 'Ending (1)'])
  await query(page).press('Enter')
  await expect(count(page)).toHaveText('2 of 3')
  // Past the last match in this tab, Find carries on in the next tab that has one.
  await query(page).press('Enter')
  await expect(pane(page, 'Ending')).toBeVisible()
  await expect(count(page)).toHaveText('3 of 3')
  await expect(text(page, 'Ending').locator('.search-match.current')).toHaveText('lamp')
  await expect(query(page)).toBeFocused()
  await query(page).press('Shift+Enter')
  await expect(pane(page, 'Opening')).toBeVisible()
  await expect(count(page)).toHaveText('2 of 3')
  await expect(text(page, 'Opening').locator('.search-match.current')).toHaveText('lamp')
  await expect(text(page, 'Opening').locator('.search-match.current')).toBeInViewport()
  await query(page).press('Enter')
  await query(page).press('Enter')
  // Wraps from the last tab back to the first.
  await expect(pane(page, 'Opening')).toBeVisible()
  await expect(count(page)).toHaveText('1 of 3')

  await results(page).getByRole('button', { name: 'Ending (1)' }).click()
  await expect(pane(page, 'Ending')).toBeVisible()
  await expect(count(page)).toHaveText('3 of 3')
  await expect(results(page).getByRole('button', { name: 'Ending (1)' })).toHaveAttribute('aria-pressed', 'true')
  // Matches in tabs that aren't shown are counted without being typed into.
  await expect(text(page, 'Ending')).toHaveText('The lamp goes dark.')
})

test('replaces in every tab, keeping formatting and comments', async ({ page }) => {
  await openTabs(page, project)
  await page.keyboard.press('Control+h')
  await query(page).fill('lamp')
  await page.getByRole('checkbox', { name: 'All tabs' }).check()
  await page.getByRole('textbox', { name: 'Replace with' }).fill('candle')
  await page.getByRole('button', { name: 'Replace all', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Replace in all tabs?' })
  await expect(dialog).toContainText('3 matches in 2 tabs will become “candle”.')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(text(page, 'Opening')).toHaveText('The lamp flickers.Another lamp waits.')

  await page.getByRole('button', { name: 'Replace all', exact: true }).click()
  await dialog.getByRole('button', { name: 'Replace all' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Replaced 3 matches in 2 tabs', { exact: true })).toBeVisible()
  await expect(count(page)).toHaveText('No matches')
  await expect(text(page, 'Opening')).toHaveText('The candle flickers.Another candle waits.')

  await tabList(page).getByRole('button', { name: 'Ending', exact: true }).click()
  await expect(text(page, 'Ending')).toHaveText('The candle goes dark.')
  await expect(text(page, 'Ending').locator('strong')).toHaveText('candle')
  await expect(text(page, 'Ending').locator('.comment-anchor')).toHaveText('candle')

  // Undo reverses the change in a tab that was open.
  await tabList(page).getByRole('button', { name: 'Opening', exact: true }).click()
  await text(page, 'Opening').click()
  await page.keyboard.press('Control+z')
  await expect(text(page, 'Opening')).toHaveText('The lamp flickers.Another lamp waits.')
  await expect(page.locator('.save-indicator')).toHaveText(/^Saved/)
  await page.reload()
  await expect(scripts(page)).toBeVisible()
  await expect(text(page, 'Opening')).toHaveText('The lamp flickers.Another lamp waits.')
  await tabList(page).getByRole('button', { name: 'Ending', exact: true }).click()
  await expect(text(page, 'Ending')).toHaveText('The candle goes dark.')
  await expect(text(page, 'Middle')).toHaveCount(0)
})

test('replaces in the other side of a split view through its editor', async ({ page }) => {
  await openTabs(page, [{ name: 'Draft', blocks: [{ kind: 'action', text: 'Draft text.' }] }, { name: 'Notes', blocks: [{ kind: 'action', text: 'Notes text.' }] }])
  await page.getByRole('button', { name: 'Two tabs side by side' }).click()
  await expect(scripts(page)).toHaveCount(2)
  await text(page, 'Draft').click()
  await page.keyboard.press('Control+h')
  await query(page).fill('text')
  await page.getByRole('checkbox', { name: 'All tabs' }).check()
  await expect(count(page)).toHaveText('1 of 2')
  await page.getByRole('textbox', { name: 'Replace with' }).fill('copy')
  await page.getByRole('button', { name: 'Replace all', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Replace all' }).click()
  await expect(text(page, 'Draft')).toHaveText('Draft copy.')
  await expect(text(page, 'Notes')).toHaveText('Notes copy.')

  // The open editor holds the new text, so typing there can't bring the old text back.
  await text(page, 'Notes').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' More.')
  await expect(text(page, 'Notes')).toHaveText('Notes copy. More.')
  await expect(page.locator('.save-indicator')).toHaveText(/^Saved/)
  await page.reload()
  await expect(text(page, 'Notes')).toHaveText('Notes copy. More.')
  await expect(text(page, 'Draft')).toHaveText('Draft copy.')
})

test('offers All tabs only when a project has more than one', async ({ page }) => {
  await openTabs(page, [project[0]])
  await page.keyboard.press('Control+f')
  await expect(page.getByRole('checkbox', { name: 'Match case' })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'All tabs' })).toHaveCount(0)
})
