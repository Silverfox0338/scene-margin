import { expect, test, type Page } from '@playwright/test'

type TestBlock = { kind: string; text: string; [key: string]: unknown }
const kinds = ['scene', 'action', 'character', 'dialogue', 'choice', 'outcome', 'audio']
const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const graph = (page: Page) => page.getByRole('region', { name: 'Dialog graph' })
const scene = (page: Page, title: string) => graph(page).locator('.graph-node', { hasText: title })
const menus = (page: Page) => page.getByRole('navigation', { name: 'Document menus' })
const variables = [{ name: 'has_key', type: 'boolean', initial: false }, { name: 'gold', type: 'number', initial: 10 }]
const rumor = 'id-aaaaaaaaaaaaaaaaaaaaaaaa', drink = 'id-bbbbbbbbbbbbbbbbbbbbbbbb', back = 'id-cccccccccccccccccccccccc'

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

async function openGame(page: Page, blocks: TestBlock[]) {
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto('/')
  const draft = { name: 'Graph', template: { id: 'game', format: 'game', name: 'Game narrative', description: 'Game narrative', kinds, blocks: [] },
    tabs: [{ id: 'main', name: 'Chapter 1', parentId: null, blocks }], variables }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()
}

async function view(page: Page, label: string) {
  await menus(page).getByRole('button', { name: 'View', exact: true }).click()
  await menus(page).getByRole('button', { name: label, exact: true }).click()
}

async function openGraph(page: Page) {
  await view(page, 'Dialog graph')
  await expect(graph(page)).toBeVisible()
}

const tavern: TestBlock[] = [
  { kind: 'scene', text: 'THE TAVERN' }, { kind: 'character', text: 'BARKEEP' }, { kind: 'dialogue', text: 'What will it be?' },
  { kind: 'character', text: 'HERO' }, { kind: 'dialogue', text: 'Information.' },
  { kind: 'choice', text: 'Ask about the vault', target: rumor },
  { kind: 'choice', text: '[if gold >= 5] Buy a drink [gold -= 5]', target: drink },
  { kind: 'choice', text: '[if has_key] Show the key', target: back },
  { kind: 'choice', text: 'Look around', target: 'id-eeeeeeeeeeeeeeeeeeeeeeee' },
  { kind: 'scene', text: 'THE VAULT RUMOR', sceneId: rumor }, { kind: 'character', text: 'BARKEEP' }, { kind: 'dialogue', text: 'Nobody gets in.' },
  { kind: 'choice', text: 'Ask again', target: rumor }, { kind: 'choice', text: 'Leave' },
  { kind: 'scene', text: 'A DRINK', sceneId: drink }, { kind: 'character', text: 'STRANGER (V.O.)' }, { kind: 'dialogue', text: 'Cheers.' },
  { kind: 'choice', text: 'Go home', target: rumor },
  { kind: 'scene', text: 'THE BACK ROOM', sceneId: back }, { kind: 'action', text: 'Dusty.' },
]

test('maps scenes, speakers and choices, and marks the same problems as the path checks', async ({ page }) => {
  await openGame(page, tavern)
  await openGraph(page)
  await expect(graph(page).getByRole('status')).toHaveText('5 scenes, 2 with problems')
  await expect(scene(page, 'THE TAVERN')).toHaveAttribute('aria-label',
    'THE TAVERN. Speakers: BARKEEP, HERO. 2 lines, 4 choices. Changes gold. “Look around” leads to a scene that’s gone.')
  // The cue's extension isn't part of the name.
  await expect(scene(page, 'A DRINK').locator('.graph-speakers')).toHaveText('STRANGER')
  // has_key is never set, so Show the key never shows, and only it led to the back room.
  await expect(scene(page, 'THE BACK ROOM')).toHaveClass(/unreachable/)
  await expect(scene(page, 'THE BACK ROOM')).toHaveAttribute('title', /^No path reaches this scene\.\n/)
  await expect(graph(page).locator('.graph-edge.never title')).toHaveText('Show the key [if has_key] Never shows, because has_key is always false.')
  await expect(graph(page).locator('.graph-edge.conditional:not(.never) title')).toHaveText('Buy a drink [if gold >= 5]')
  // Leave carries on into the next scene; a choice back to its own scene still has its arrow.
  await expect(graph(page).locator('.graph-edge title', { hasText: 'Ask again' })).toHaveCount(1)
  await expect(graph(page).locator('.graph-edge.reads-on')).toHaveCount(2)
})

test('opens a scene in the script, follows the cursor, and keeps up with typing', async ({ page }) => {
  await openGame(page, tavern)
  await openGraph(page)
  await scene(page, 'A DRINK').click()
  await expect(scene(page, 'A DRINK')).toHaveClass(/current/)
  await page.keyboard.press('End')
  await page.keyboard.type(' AT LAST')
  await expect(scene(page, 'A DRINK AT LAST')).toBeVisible()
  // Arrow keys move between scenes.
  await scene(page, 'THE TAVERN').focus()
  await page.keyboard.press('ArrowRight')
  await expect(graph(page).locator('.graph-node:focus')).toContainText('THE VAULT RUMOR')
})

test('takes the place of a second tab, and gives it back', async ({ page }) => {
  await openGame(page, tavern)
  await openGraph(page)
  await view(page, 'Two tabs side by side')
  await expect(graph(page)).toBeHidden()
  await expect(page.getByRole('separator', { name: 'Resize tabs' })).toBeVisible()
  await openGraph(page)
  await expect(page.locator('.pane:not(.graph-pane)')).toHaveCount(1)
  await graph(page).getByRole('button', { name: 'Close dialog graph' }).click()
  await expect(graph(page)).toBeHidden()
  await expect(page.locator('.workspace')).not.toHaveClass(/split/)
})
