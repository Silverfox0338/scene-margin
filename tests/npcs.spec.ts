import { expect, test, type Page } from '@playwright/test'

type TestBlock = { kind: string; text: string; [key: string]: unknown }
const kinds = ['scene', 'action', 'character', 'dialogue', 'choice', 'outcome', 'audio']
const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const menus = (page: Page) => page.getByRole('navigation', { name: 'Document menus' })
const npcDialog = (page: Page) => page.getByRole('dialog', { name: 'NPCs' })
const graph = (page: Page) => page.getByRole('region', { name: 'Dialog graph' })
const row = (page: Page, name: string) => npcDialog(page).locator('.npc-row', { has: page.locator('strong', { hasText: new RegExp(`^${name}$`) }) })
const drink = 'id-bbbbbbbbbbbbbbbbbbbbbbbb'

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

const blocks: TestBlock[] = [
  { kind: 'scene', text: 'THE TAVERN' }, { kind: 'character', text: 'BARKEEP' }, { kind: 'dialogue', text: 'What will it be?' },
  { kind: 'character', text: 'HERO' }, { kind: 'dialogue', text: 'A drink.' }, { kind: 'choice', text: 'Pay', target: drink },
  { kind: 'scene', text: 'A DRINK', sceneId: drink }, { kind: 'character', text: "BARKEEP (CONT'D)" }, { kind: 'dialogue', text: 'Cheers.' },
]

async function openGame(page: Page, npcs?: unknown[]) {
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto('/')
  const draft = { name: 'NPCs', template: { id: 'game', format: 'game', name: 'Game narrative', description: 'Game narrative', kinds, blocks: [] },
    tabs: [{ id: 'main', name: 'Chapter 1', parentId: null, blocks }], ...(npcs ? { npcs } : {}) }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()
}

async function menu(page: Page, name: string, item: string) {
  await menus(page).getByRole('button', { name, exact: true }).click()
  await menus(page).getByRole('button', { name: item, exact: true }).click()
}

test('lists who speaks, makes profiles, and colors their scenes and lines', async ({ page }) => {
  await openGame(page)
  await menu(page, 'Format', 'NPCs…')
  await expect(npcDialog(page).locator('.npc-row strong')).toHaveText(['BARKEEP', 'HERO'])
  // Cue extensions belong to the same character.
  await expect(row(page, 'BARKEEP')).toContainText('Speaks in 2 scenes')
  await row(page, 'BARKEEP').getByRole('button', { name: 'Create profile' }).click()
  await row(page, 'BARKEEP').getByLabel('Color for BARKEEP').fill('#b8483d')
  await row(page, 'BARKEEP').getByLabel('Note for BARKEEP').fill('Knows everyone')
  await npcDialog(page).getByRole('button', { name: 'Save NPCs' }).click()
  await expect(npcDialog(page)).toBeHidden()

  await menu(page, 'View', 'Dialog graph')
  await expect(graph(page).locator('.graph-speakers .npc')).toHaveText(['BARKEEP', 'BARKEEP'])
  await expect(graph(page).locator('.graph-speakers span:not(.npc)')).toHaveText(['HERO'])
  await expect(graph(page).locator('.graph-node.striped')).toHaveCount(2)
  // One character's scenes stand out.
  await graph(page).getByLabel('Show one character’s scenes').selectOption('HERO')
  await expect(graph(page).locator('.graph-node[data-faded]')).toHaveText([/Start/, /A DRINK/])

  await menu(page, 'View', 'Playtest')
  await page.getByRole('button', { name: 'Play from the start' }).click()
  await expect(page.locator('.playtest-scene .playtest-speaker')).toHaveText(['BARKEEP'])
  await expect(page.locator('.playtest-scene .playtest-speaker')).toHaveAttribute('style', /--npc: #b8483d/)

  // The profile is kept with the project.
  await menu(page, 'Format', 'NPCs…')
  await expect(row(page, 'BARKEEP').getByLabel('Note for BARKEEP')).toHaveValue('Knows everyone')
})

test('a profile follows its character’s new name, and stays when its character is gone', async ({ page }) => {
  await openGame(page, [{ name: 'Barkeep', color: '#2b7bb9' }, { name: 'GHOST', color: 'red' }, { name: 'barkeep', color: '#000000' }])
  await menu(page, 'Format', 'NPCs…')
  // Names are matched in capitals, a duplicate is dropped, and a color that can't be read gets one no one uses.
  await expect(npcDialog(page).locator('.npc-row strong')).toHaveText(['BARKEEP', 'HERO', 'GHOST'])
  await expect(row(page, 'GHOST')).toContainText('Not in the script')
  await expect(row(page, 'GHOST').getByLabel('Color for GHOST')).toHaveValue('#b8483d')
  await npcDialog(page).getByRole('button', { name: 'Cancel' }).click()

  await menu(page, 'Edit', 'Rename character…')
  const rename = page.getByRole('dialog', { name: 'Rename character' })
  await rename.getByLabel('Character').selectOption('BARKEEP')
  await rename.getByLabel('New name').fill('Innkeeper')
  await rename.getByRole('button', { name: 'Rename' }).click()
  await menu(page, 'Format', 'NPCs…')
  await expect(npcDialog(page).locator('.npc-row strong')).toHaveText(['HERO', 'INNKEEPER', 'GHOST'])
  await expect(row(page, 'INNKEEPER').getByLabel('Color for INNKEEPER')).toHaveValue('#2b7bb9')
})
