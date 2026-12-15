import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

type TestBlock = { kind: string; text: string; [key: string]: unknown }
const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const menus = (page: Page) => page.getByRole('navigation', { name: 'Document menus' })
const pair = (page: Page) => script(page).locator('.dual-dialogue')
const sides = (page: Page) => pair(page).locator('.dual-side')
const block = (page: Page, kind: string, text: string) => script(page).locator(`[data-script-block="${kind}"]`, { hasText: text })
const kinds = ['scene', 'action', 'character', 'dialogue', 'parenthetical', 'transition']
const lines = (page: Page) => script(page).evaluate(root => Array.from(root.querySelectorAll('.script-block'), item => {
  const copy = item.cloneNode(true) as Element
  copy.querySelectorAll('.page-gap, .continued-speaker').forEach(element => element.remove())
  return `${item.closest('.dual-side') ? 'dual ' : ''}${item.getAttribute('data-script-block')}: ${copy.textContent}`
}))

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

async function openScript(page: Page, blocks: TestBlock[]) {
  await page.goto('/')
  const draft = { name: 'Harbor', template: { id: 'film', format: 'film', name: 'Film', description: 'Film', kinds, blocks: [] },
    tabs: [{ id: 'main', name: 'Script', parentId: null, blocks }] }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()
}

async function choose(page: Page, menu: string, label: string) {
  await menus(page).getByRole('button', { name: menu, exact: true }).click()
  await menus(page).getByRole('button', { name: label, exact: true }).click()
  // The script takes focus back on the next frame; keys pressed before then would go to the menu button.
  await expect(script(page)).toBeFocused()
}

const speeches: TestBlock[] = [
  { kind: 'scene', text: 'INT. HARBOR OFFICE - NIGHT' },
  { kind: 'character', text: 'MARA' }, { kind: 'dialogue', text: 'Wait.' },
  { kind: 'character', text: 'JONAS' }, { kind: 'parenthetical', text: '(quietly)' }, { kind: 'dialogue', text: 'No.' },
  { kind: 'action', text: 'The lamp gutters.' },
]

test('pairs two speeches side by side from the Format menu and splits them again', async ({ page }) => {
  await openScript(page, speeches)
  await block(page, 'dialogue', 'Wait.').click()
  await choose(page, 'Format', 'Dual dialogue')
  await expect(sides(page)).toHaveText(['MARAWait.', 'JONAS(quietly)No.'])
  const [left, right] = await sides(page).evaluateAll(items => items.map(item => item.getBoundingClientRect()).map(({ left, top, width }) => ({ left, top, width })))
  expect(right.left).toBeGreaterThan(left.left + left.width - 1)
  expect(Math.abs(right.top - left.top)).toBeLessThan(1)
  expect(await lines(page)).toEqual(['scene: INT. HARBOR OFFICE - NIGHT', 'dual character: MARA', 'dual dialogue: Wait.', 'dual character: JONAS',
    'dual parenthetical: (quietly)', 'dual dialogue: No.', 'action: The lamp gutters.'])

  // The cursor stays where it was, so the same command splits the pair.
  await choose(page, 'Format', 'Undo dual dialogue')
  await expect(pair(page)).toHaveCount(0)
  expect(await lines(page)).toEqual(['scene: INT. HARBOR OFFICE - NIGHT', 'character: MARA', 'dialogue: Wait.', 'character: JONAS',
    'parenthetical: (quietly)', 'dialogue: No.', 'action: The lamp gutters.'])

  // From the second speech, it pairs with the one before.
  await block(page, 'dialogue', 'No.').click()
  await choose(page, 'Format', 'Dual dialogue')
  await expect(sides(page)).toHaveText(['MARAWait.', 'JONAS(quietly)No.'])
  await page.keyboard.press('ControlOrMeta+z')
  await expect(pair(page)).toHaveCount(0)

  // Nothing to pair with: the command is unavailable.
  await block(page, 'action', 'lamp').click()
  await menus(page).getByRole('button', { name: 'Format', exact: true }).click()
  await expect(menus(page).getByRole('button', { name: 'Dual dialogue', exact: true })).toBeDisabled()
})

test('writes a new pair with Enter moving from speech to speech, and keeps it', async ({ page }) => {
  await openScript(page, [{ kind: 'scene', text: 'INT. HARBOR OFFICE - NIGHT' }, { kind: 'action', text: 'Rain.' }])
  await block(page, 'action', 'Rain.').click()
  await page.keyboard.press('End')
  await choose(page, 'Insert', 'Dual dialogue')
  await expect(sides(page)).toHaveCount(2)
  for (const key of ['MARA', 'Enter', 'Wait.', 'Enter', 'JONAS', 'Enter', 'No.', 'Enter', 'They stare.']) {
    if (key === 'Enter') await page.keyboard.press('Enter')
    else await page.keyboard.insertText(key)
  }
  await expect(sides(page)).toHaveText(['MARAWait.', 'JONASNo.'])
  expect(await lines(page)).toEqual(['scene: INT. HARBOR OFFICE - NIGHT', 'action: Rain.', 'dual character: MARA', 'dual dialogue: Wait.',
    'dual character: JONAS', 'dual dialogue: No.', 'action: They stare.'])
  // Tab inside a pair cycles through speech only: from dialogue it comes round to a character name.
  await block(page, 'dialogue', 'No.').click()
  await page.keyboard.press('Tab')
  await expect(sides(page).nth(1).locator('[data-script-block="character"]')).toHaveCount(2)
  await page.keyboard.press('Shift+Tab')
  await expect(block(page, 'dialogue', 'No.')).toBeVisible()

  // An empty line at the end of a speech moves on and leaves nothing behind.
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(block(page, 'action', 'They stare.')).toBeVisible()

  await page.waitForTimeout(800)
  await page.reload()
  await expect(sides(page)).toHaveText(['MARAWait.', 'JONASNo.'])
})

test('says plain text writes the speakers one after the other, and Final Draft keeps the pair', async ({ page }) => {
  await openScript(page, [{ kind: 'scene', text: 'INT. HARBOR OFFICE - NIGHT' },
    { kind: 'dual', text: '', dual: [[{ kind: 'character', text: 'MARA' }, { kind: 'dialogue', text: 'Wait.' }], [{ kind: 'character', text: 'JONAS' }, { kind: 'dialogue', text: 'No.' }]] },
    { kind: 'action', text: 'Silence.' }])
  await expect(sides(page)).toHaveText(['MARAWait.', 'JONASNo.'])

  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.getByRole('button', { name: 'Plain text', exact: true }).click()
  const warning = page.getByRole('dialog', { name: 'Export to Plain text?' })
  await expect(warning.locator('li')).toHaveText(['1 dual dialogue pair will be written one speaker after the other.'])
  let waiting = page.waitForEvent('download')
  await warning.getByRole('button', { name: 'Export anyway' }).click()
  expect(await readFile(await (await waiting).path(), 'utf8')).toContain('INT. HARBOR OFFICE - NIGHT\n\nMARA\nWait.\n\nJONAS\nNo.\n\nSilence.')

  // Final Draft has dual dialogue, so nothing is lost and the file is written straight away.
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Final Draft (.fdx)', exact: true }).click()
  const written = await readFile(await (await waiting).path(), 'utf8')
  expect(written).toContain('<Paragraph><DualDialogue><Paragraph Type="Character"><Text>MARA</Text></Paragraph><Paragraph Type="Dialogue"><Text>Wait.</Text></Paragraph>'
    + '<Paragraph Type="Character"><Text>JONAS</Text></Paragraph><Paragraph Type="Dialogue"><Text>No.</Text></Paragraph></DualDialogue></Paragraph>')
})

test('keeps a pair whole across a page break', async ({ page }) => {
  // The long left speech can't fit at the foot of the first page, so the whole pair moves to the next one.
  const filler = Array.from({ length: 26 }, (_, index) => ({ kind: 'action', text: `Line ${index + 1}.` }))
  await openScript(page, [...filler, { kind: 'dual', text: '', dual: [[{ kind: 'character', text: 'MARA' }, { kind: 'dialogue', text: 'Wait. '.repeat(30).trim() }],
    [{ kind: 'character', text: 'JONAS' }, { kind: 'dialogue', text: 'No.' }]] }, { kind: 'action', text: 'After.' }])
  await expect(sides(page)).toHaveCount(2)
  await expect(script(page).locator('.page-gap')).toHaveCount(1)
  await expect(pair(page).locator('.page-gap')).toHaveCount(0)
  const [gapBottom, pairTop] = await page.evaluate(() => [document.querySelector('.script-content .page-gap')!.getBoundingClientRect().bottom,
    document.querySelector('.dual-dialogue')!.getBoundingClientRect().top])
  expect(pairTop - gapBottom).toBeGreaterThanOrEqual(0)
  expect(pairTop - gapBottom).toBeLessThan(20)
})
