import { expect, test, type Page } from '@playwright/test'

type TestBlock = { kind: string; text: string; [key: string]: unknown }
const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const kinds = ['scene', 'action', 'character', 'dialogue', 'parenthetical', 'transition']

async function openScript(page: Page, blocks: TestBlock[], extra: Record<string, unknown> = {}) {
  await page.goto('/')
  const draft = { name: 'Page test', template: { id: 'film', format: 'film', name: 'Film', description: 'Film', kinds, blocks: [] },
    tabs: [{ id: 'main', name: 'Script', parentId: null, blocks }], ...extra }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(150)
}

const sentence = 'The platform clock ticks past the hour while nobody on the bench looks up. '
function longScript(scenes: number): TestBlock[] {
  return Array.from({ length: scenes }, (_, index) => [
    { kind: 'scene', text: `INT. WAITING ROOM ${index + 1} - NIGHT` },
    { kind: 'action', text: sentence.repeat(1 + index % 5).trim() },
    { kind: 'character', text: 'MARA' },
    { kind: 'dialogue', text: sentence.repeat(1 + index % 7).trim() },
    { kind: 'parenthetical', text: '(quietly)' },
    { kind: 'dialogue', text: 'We should go.\nBefore it comes back.' },
    { kind: 'action', text: 'She lifts the bag.', spans: [{ from: 4, to: 9, formats: ['bold'] }] },
  ]).flat()
}

/** Distance, in page pixels, of any script line that falls outside its page's text area. */
function strayLines(page: Page) {
  return page.evaluate(() => {
    const sheet = document.querySelector<HTMLElement>('.sheet')!
    const zoom = Number(getComputedStyle(sheet).zoom)
    const pages = Array.from(document.querySelectorAll('.page-sheet'), element => element.getBoundingClientRect())
    const areas = pages.map(({ top, bottom }) => ({ top: top + 96 * zoom, bottom: bottom - 96 * zoom }))
    const stray: string[] = []
    const range = document.createRange()
    for (const block of document.querySelectorAll('[aria-label="Script draft"] .script-block')) {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        if (walker.currentNode.parentElement?.closest('.page-gap')) continue
        range.selectNodeContents(walker.currentNode)
        for (const rect of range.getClientRects()) {
          const middle = rect.top + rect.height / 2
          if (rect.width && !areas.some(area => middle > area.top && middle < area.bottom)) stray.push(`${block.textContent?.slice(0, 30)} @ ${Math.round(middle)}`)
        }
      }
    }
    return { count: pages.length, stray }
  })
}

test('keeps every line inside its page at any zoom and matches the PDF', async ({ page }) => {
  await openScript(page, longScript(30))
  const expected = await page.locator('.page-sheet').count()
  expect(expected).toBeGreaterThan(8)
  await expect(page.getByText(`Page 1 of ${expected}`)).toBeVisible()
  for (const zoom of ['0', '75', '90', '100', '110', '125', '150']) {
    await page.getByRole('combobox', { name: 'Zoom' }).selectOption(zoom)
    await page.waitForTimeout(60)
    expect(await strayLines(page), `zoom ${zoom}`).toEqual({ count: expected, stray: [] })
  }
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1')
  expect(pdf.match(/\/Type\s*\/Page\b(?!s)/g)).toHaveLength(expected)
  expect(pdf).toContain('/MediaBox [0 0 612 792]')
  // The browser's print events build exactly the pages on screen, with nothing cut off.
  const printed = await page.evaluate(() => {
    window.dispatchEvent(new Event('beforeprint'))
    const root = document.querySelector<HTMLElement>('.print-pages')!
    root.style.cssText += ';display:block;position:absolute;left:0;top:0;width:8.5in'
    const bodies = Array.from(root.querySelectorAll<HTMLElement>('.print-body'))
    return { count: bodies.length, tallest: Math.max(...bodies.map(body => body.getBoundingClientRect().height)), text: bodies.map(body => body.textContent).join('') }
  })
  expect(printed.count).toBe(expected)
  expect(printed.tallest).toBeLessThanOrEqual(9 * 96 + 1)
  expect(printed.text.match(/We should go\./g)).toHaveLength(30)
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await expect(page.locator('.print-pages')).toHaveCount(0)
})

test('carries headings and split dialogue across pages', async ({ page }) => {
  // 54 lines fit on a Letter page with one-inch margins. Each action takes two, except the first.
  const fill = (lines: number): TestBlock[] => Array.from({ length: lines / 2 }, () => ({ kind: 'action', text: 'Beat.' }))
  const breaksBefore = () => page.locator('[aria-label="Script draft"] .script-content, [aria-label="Script draft"]').last()
    .evaluate(root => Array.from(root.querySelectorAll(':scope > .page-gap'), gap => gap.nextElementSibling?.textContent))
  await openScript(page, [...fill(52), { kind: 'scene', text: 'INT. LAST LINE - DAY' }, { kind: 'action', text: 'Too late.' }, { kind: 'action', text: 'After.' }])
  expect(await breaksBefore()).toEqual(['INT. LAST LINE - DAY'])

  await openScript(page, [...fill(48), { kind: 'character', text: 'MARA' }, { kind: 'dialogue', text: sentence.repeat(4).trim() }])
  const gap = page.locator('[aria-label="Script draft"] [data-script-block="dialogue"] .page-gap')
  await expect(gap).toHaveCount(1)
  await expect(gap.locator('.page-more')).toHaveText('(MORE)')
  await expect(gap.locator('.page-continued')).toHaveText("MARA (CONT'D)")
  expect((await strayLines(page)).stray).toEqual([])
  const character = await page.locator('[aria-label="Script draft"] [data-script-block="character"]').boundingBox()
  const continued = await gap.locator('.page-continued').boundingBox()
  expect(Math.abs(character!.x - continued!.x)).toBeLessThan(1.5)

  // Page marks are drawn, not typed: they stay out of the saved script.
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const file = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download backup' }).click()
  const saved = Buffer.concat(await (await (await file).createReadStream()).toArray()).toString('utf8')
  expect(saved).not.toContain("CONT'D")
  expect(saved).not.toContain('(MORE)')
})

test('changes paper and margins from the panel and the rulers', async ({ page }) => {
  await openScript(page, longScript(6))
  const sheet = page.locator('.page-sheet').first()
  await page.getByRole('navigation', { name: 'Document menus' }).getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('button', { name: 'Page setup…' }).click()
  await page.getByRole('combobox', { name: 'Size' }).selectOption('a5')
  const ratio = async () => { const box = (await sheet.boundingBox())!; return Math.round(box.width / box.height * 100) }
  await expect.poll(ratio).toBe(70)
  await page.getByRole('button', { name: 'Landscape' }).click()
  await expect.poll(ratio).toBe(142)
  await page.getByRole('button', { name: 'Portrait' }).click()
  await page.getByRole('combobox', { name: 'Size' }).selectOption('letter')
  const left = page.getByRole('textbox', { name: 'Left margin' })
  await left.fill('2')
  await left.press('Enter')
  const handle = page.getByRole('slider', { name: 'Left margin' })
  await expect(handle).toHaveAttribute('aria-valuetext', '2 in')
  await handle.press('ArrowRight')
  await expect(left).toHaveValue('2.06')
  // Hovering waits for the handle to stop moving: the sheet can still be resizing to fit the new paper.
  await handle.hover()
  const box = (await handle.boundingBox())!
  await page.mouse.down()
  await page.mouse.move(box.x - 60, box.y + 5, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => Number(await left.inputValue())).toBeLessThan(1.6)
  await left.fill('40')
  await left.press('Enter')
  await expect(left).toHaveValue('5.5')
  await page.getByRole('button', { name: 'cm', exact: true }).click()
  await expect(left).toHaveValue('13.97')
  await expect(page.getByText('Saved locally')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('slider', { name: 'Left margin' })).toHaveAttribute('aria-valuetext', '13.97 cm')
})

test('adds a title page, scene numbers and a header', async ({ page }) => {
  await openScript(page, longScript(5))
  await page.getByRole('button', { name: 'Writing tools', exact: true }).click()
  await page.getByRole('button', { name: 'Page', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Include a title page' }).check()
  await page.getByRole('textbox', { name: 'Author' }).fill('R. Vale')
  await page.getByRole('checkbox', { name: 'Scene numbers' }).check()
  await page.getByRole('textbox', { name: 'Header text' }).fill('Blue draft')
  await expect(page.getByRole('button', { name: 'Edit title page' })).toContainText('R. Vale')
  await expect(script(page).locator('[data-scene-number="5"]')).toHaveText('INT. WAITING ROOM 5 - NIGHT')
  await expect(page.locator('.page-sheet').first()).toHaveText('Blue draft')
  await expect(page.locator('.page-sheet').nth(1)).toHaveText('Blue draft2.')
  const pages = await page.locator('.page-sheet').count()
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1')
  expect(pdf.match(/\/Type\s*\/Page\b(?!s)/g)).toHaveLength(pages + 1)
})

test('types across a page break and stays responsive in a feature-length script', async ({ page }) => {
  await openScript(page, longScript(330))
  const pages = await page.locator('.page-sheet').count()
  expect(pages).toBeGreaterThan(110)
  await script(page).locator('.script-block').nth(1).click()
  await page.keyboard.press('End')
  const slowest = await page.evaluate(async () => {
    let worst = 0
    for (let index = 0; index < 20; index++) {
      const start = performance.now()
      document.execCommand('insertText', false, 'a')
      await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)))
      worst = Math.max(worst, performance.now() - start)
    }
    return worst
  })
  console.log(`slowest keystroke in ${pages} pages: ${Math.round(slowest)} ms`)
  expect(slowest).toBeLessThan(250)
})
