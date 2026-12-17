import { expect, test, type Page } from '@playwright/test'

type TestBlock = { kind: string; text: string; [key: string]: unknown }
const kinds = ['scene', 'action', 'character', 'dialogue', 'choice', 'outcome', 'audio']
const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const menus = (page: Page) => page.getByRole('navigation', { name: 'Document menus' })
const panel = (page: Page) => page.getByRole('complementary', { name: 'Writing tools' })
const current = (page: Page) => panel(page).getByRole('region', { name: 'Current scene' })
const story = (page: Page) => panel(page).getByRole('list', { name: 'Story so far' })
const choices = (page: Page) => current(page).getByRole('list', { name: 'Choices' }).getByRole('button')
const bushes = 'id-aaaaaaaaaaaaaaaaaaaaaaaa'

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

async function openGame(page: Page, blocks: TestBlock[], variables?: unknown[], format = 'game') {
  await page.goto('/')
  const template = format === 'game' ? { id: 'game', format: 'game', name: 'Game narrative', description: 'Game narrative', kinds, blocks: [] }
    : { id: 'film', format: 'film', name: 'Film', description: 'Film', kinds: ['scene', 'action', 'character', 'dialogue', 'parenthetical', 'transition'], blocks: [] }
  const draft = { name: 'Playtest', template, tabs: [{ id: 'main', name: 'Script', parentId: null, blocks }], ...(variables ? { variables } : {}) }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()
}

async function openPlaytest(page: Page) {
  await menus(page).getByRole('button', { name: 'View', exact: true }).click()
  await menus(page).getByRole('button', { name: 'Playtest', exact: true }).click()
  await expect(panel(page)).toBeVisible()
}

const variables = [{ name: 'gold', type: 'number', initial: 3 }, { name: 'has_key', type: 'boolean', initial: false }]
const game: TestBlock[] = [
  { kind: 'scene', text: 'THE GATE' }, { kind: 'action', text: 'A guard blocks the way.' },
  { kind: 'choice', text: '[if gold >= 5] Pay the guard' }, { kind: 'outcome', text: 'He steps aside. [gold -= 5]' },
  { kind: 'choice', text: 'Search the bushes [gold += 4]', target: bushes }, { kind: 'outcome', text: 'You find coins.' },
  { kind: 'scene', text: 'THE ROAD' }, { kind: 'action', text: 'Dust, and the long way home.' },
  { kind: 'scene', text: 'THE BUSHES', sceneId: bushes }, { kind: 'action', text: 'Thorns.' },
  { kind: 'choice', text: 'Go back to the gate' },
]

test('plays a game script: hides closed choices, changes variables, follows links, and goes back', async ({ page }) => {
  await openGame(page, game, variables)
  await openPlaytest(page)
  await panel(page).getByRole('button', { name: 'Play from the start' }).click()

  await expect(current(page)).toContainText('THE GATE')
  await expect(current(page)).toContainText('A guard blocks the way.')
  // Paying needs 5 gold and there are 3, so only searching shows.
  await expect(choices(page)).toHaveText(['Search the bushes'])
  await expect(panel(page).getByLabel('gold (number)')).toHaveValue('3')

  await choices(page).first().click()
  await expect(story(page)).toContainText('Search the bushes')
  await expect(story(page)).toContainText('You find coins.')
  await expect(story(page)).toContainText('gold: 3 → 7')
  await expect(panel(page).getByLabel('gold (number)')).toHaveValue('7')
  await expect(current(page)).toContainText('THE BUSHES')
  await expect(current(page)).toContainText('Thorns.')
  // Conditions and changes don't show to the player.
  await expect(story(page)).not.toContainText('[gold')

  // The choice there has no link, so it reads on into the end of the script.
  await choices(page).first().click()
  await expect(current(page)).toContainText('The end.')

  await panel(page).getByRole('button', { name: 'Back', exact: true }).click()
  await expect(current(page)).toContainText('THE BUSHES')
  await panel(page).getByRole('button', { name: 'Back', exact: true }).click()
  await expect(current(page)).toContainText('THE GATE')
  await expect(panel(page).getByLabel('gold (number)')).toHaveValue('3')
  await expect(story(page).locator('li')).toHaveCount(0)

  // With more gold, paying shows, and its result changes gold back down. Without a link it reads on to the road.
  await panel(page).getByLabel('gold (number)').fill('9')
  await expect(choices(page)).toHaveText(['Pay the guard', 'Search the bushes'])
  await choices(page).first().click()
  await expect(story(page)).toContainText('gold: 9 → 4')
  await expect(current(page)).toContainText('THE ROAD')
  await current(page).getByRole('button', { name: 'Continue' }).click()
  await expect(current(page)).toContainText('THE BUSHES')

  await panel(page).getByRole('button', { name: 'Restart' }).click()
  await expect(panel(page).getByRole('button', { name: 'Play from the start' })).toBeVisible()
})

test('shows hidden choices on request, says when a player would be stuck, and follows edits to the script', async ({ page }) => {
  await openGame(page, [
    { kind: 'scene', text: 'THE VAULT' }, { kind: 'action', text: 'A heavy door.' },
    { kind: 'choice', text: '[if has_key] Open it' }, { kind: 'choice', text: '[if crowbar] Force it' },
    { kind: 'scene', text: 'INSIDE' },
  ], variables)
  await openPlaytest(page)
  await panel(page).getByRole('button', { name: 'Play from the start' }).click()
  await expect(choices(page)).toHaveCount(0)
  await expect(current(page)).toContainText('Every choice here is hidden by its condition')
  await current(page).getByLabel('Show 2 hidden choices').check()
  await expect(choices(page)).toHaveCount(2)
  await expect(choices(page).nth(0)).toContainText('Its condition doesn’t hold.')
  await expect(choices(page).nth(1)).toContainText('“crowbar” isn’t a variable yet')

  // Editing the script shows in the scene being played.
  await script(page).locator('[data-script-block="action"]').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' It hums.')
  await expect(current(page)).toContainText('A heavy door. It hums.')

  // The heading takes the cursor to the scene in the script.
  await script(page).locator('[data-script-block="scene"]', { hasText: 'INSIDE' }).click()
  await current(page).getByRole('button', { name: 'THE VAULT' }).click()
  expect(await page.evaluate(() => {
    const node = window.getSelection()?.anchorNode
    return (node instanceof Element ? node : node?.parentElement)?.closest('[data-script-block]')?.textContent
  })).toBe('THE VAULT')
})

test('plays from the scene the cursor is in', async ({ page }) => {
  await openGame(page, game, variables)
  await script(page).locator('[data-script-block="action"]', { hasText: 'Dust' }).click()
  await openPlaytest(page)
  await panel(page).getByRole('button', { name: 'Play from THE ROAD' }).click()
  await expect(current(page)).toContainText('Dust, and the long way home.')
})

test('only game scripts offer a playtest', async ({ page }) => {
  await openGame(page, [{ kind: 'scene', text: 'INT. KITCHEN - DAY' }], undefined, 'film')
  await menus(page).getByRole('button', { name: 'View', exact: true }).click()
  await expect(menus(page).getByRole('button', { name: 'Comments' })).toBeVisible()
  await expect(menus(page).getByRole('button', { name: 'Playtest', exact: true })).toHaveCount(0)
})
