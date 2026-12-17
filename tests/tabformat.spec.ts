import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const tabList = (page: Page) => page.getByRole('navigation', { name: 'Document tabs' })
const elementType = (page: Page) => page.getByRole('combobox', { name: 'Element type' })

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

const episode = [
  { kind: 'scene', text: 'INT. STUDIO - DAY', sceneNumber: '4', synopsis: 'The interview starts.' },
  { kind: 'character', text: 'HOST' },
  { kind: 'parenthetical', text: '(leaning in)' },
  { kind: 'dialogue', text: 'Welcome back.' },
  { kind: 'dual', text: '', dual: [[{ kind: 'character', text: 'ANN' }, { kind: 'dialogue', text: 'Hi.' }], [{ kind: 'character', text: 'TOM' }, { kind: 'dialogue', text: 'Hello.' }]] },
  { kind: 'transition', text: 'CUT TO:' },
]

async function openProject(page: Page) {
  await page.goto('/')
  const draft = { name: 'Mixed', sceneNumbers: true,
    template: { id: 'film', format: 'film', name: 'Film', description: 'Film', kinds: ['scene', 'action', 'character', 'dialogue', 'parenthetical', 'transition'], blocks: [] },
    tabs: [
      { id: 'main', name: 'Screenplay', parentId: null, blocks: [{ kind: 'scene', text: 'INT. HOUSE - DAY' }, { kind: 'character', text: 'MARA' }, { kind: 'dialogue', text: 'Hello.' }] },
      { id: 'pod', name: 'Episode', parentId: null, blocks: episode },
    ] }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()
  await showTabs(page)
}

async function showTabs(page: Page) {
  // A project with several tabs opens with them showing.
  await page.waitForTimeout(300)
  if (!await tabList(page).isVisible()) await page.getByRole('button', { name: 'Document tabs', exact: true }).click()
  await expect(tabList(page)).toBeVisible()
}

async function backup(page: Page) {
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download backup' }).click()
  return JSON.parse(await readFile(await (await waiting).path(), 'utf8')).draft
}

test('a tab can be written in a format of its own', async ({ page }) => {
  await openProject(page)
  await tabList(page).getByRole('button', { name: 'Episode', exact: true }).click()
  await expect(script(page)).toContainText('Welcome back.')

  // Right-clicking a tab opens its options, all on screen.
  await tabList(page).getByRole('button', { name: 'Episode', exact: true }).click({ button: 'right' })
  const formatItem = page.getByRole('button', { name: 'Format…', exact: true })
  await expect(formatItem).toBeVisible()
  const menu = (await page.locator('.tab-options .menu-popover').boundingBox())!
  expect(menu.x + menu.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(await formatItem.evaluate(button => button.getBoundingClientRect().width)).toBeGreaterThan(120)
  await expect(page.locator('.tab-options .menu-popover')).toHaveCSS('position', 'fixed')
  await formatItem.click()

  const dialog = page.getByRole('dialog', { name: 'Format for “Episode”' })
  await expect(dialog.getByRole('radio', { name: /Film \(project format\)/ })).toBeChecked()
  await expect(dialog.getByRole('button', { name: 'Change format' })).toBeDisabled()
  await dialog.getByRole('radio', { name: /Podcast/ }).check()
  await dialog.getByRole('button', { name: 'Change format' }).click()

  // The open tab is now written as a podcast, and the other tab is still a screenplay.
  await expect(page.locator('.status-format')).toHaveText('Podcast')
  await script(page).getByText('HOST').click()
  await expect(elementType(page)).toHaveValue('speaker')
  await expect(tabList(page).getByRole('button', { name: 'Episode', exact: true })).toHaveAttribute('title', 'Episode (Podcast)')
  await tabList(page).getByRole('button', { name: 'Screenplay', exact: true }).click()
  await expect(page.locator('.status-format')).toHaveText('Film')
  await script(page).getByText('MARA').click()
  await expect(elementType(page)).toHaveValue('character')

  // Each element became its nearest match. Podcasts have no side-by-side speech, so the pair is one after the other.
  await page.reload()
  const saved = await backup(page)
  expect(saved.tabs[0]).not.toHaveProperty('format')
  expect(saved.tabs[1].format).toBe('podcast')
  expect(saved.tabs[1].blocks).toEqual([
    { kind: 'segment', text: 'INT. STUDIO - DAY', synopsis: 'The interview starts.' },
    { kind: 'speaker', text: 'HOST' },
    { kind: 'action', text: '(leaning in)' },
    { kind: 'dialogue', text: 'Welcome back.' },
    { kind: 'speaker', text: 'ANN' }, { kind: 'dialogue', text: 'Hi.' },
    { kind: 'speaker', text: 'TOM' }, { kind: 'dialogue', text: 'Hello.' },
    { kind: 'action', text: 'CUT TO:' },
  ])

  // Going back to the project's format leaves the tab without one of its own.
  await showTabs(page)
  await tabList(page).getByRole('button', { name: 'Options for Episode' }).click()
  await page.getByRole('button', { name: 'Format…', exact: true }).click()
  await page.getByRole('radio', { name: /Film \(project format\)/ }).check()
  await page.getByRole('button', { name: 'Change format' }).click()
  const restored = await backup(page)
  expect(restored.tabs[1]).not.toHaveProperty('format')
  expect(restored.tabs[1].blocks.slice(0, 2)).toEqual([{ kind: 'scene', text: 'INT. STUDIO - DAY', synopsis: 'The interview starts.' }, { kind: 'character', text: 'HOST' }])
})
