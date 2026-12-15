import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'

const kinds = ['scene', 'action', 'character', 'dialogue', 'parenthetical', 'transition']
const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const tableButton = (page: Page) => page.locator('.editor-toolbar').getByRole('button', { name: 'Table', exact: true })
const choose = async (page: Page, name: string) => { await tableButton(page).click(); await page.locator('.table-menu .menu-popover').getByRole('button', { name, exact: true }).click() }
const grid = (page: Page) => script(page).locator('table').first().evaluate(table =>
  Array.from((table as HTMLTableElement).rows).filter(row => !row.classList.contains('page-gap')).map(row => Array.from(row.cells, cell => cell.innerText.trim())))
const cell = (page: Page, row: number, column: number) => script(page).locator('tr:not(.page-gap)').nth(row).locator('td').nth(column)

async function openScript(page: Page, blocks: unknown[], template = 'film') {
  await page.goto('/#/documents')
  const draft = { name: 'Tables', template: { id: template, format: template, name: template, description: template, kinds, blocks: [] }, tabs: [{ id: 'main', name: 'Script', parentId: null, blocks }] }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(250)
}

const table = (rows: string[][], extra = {}) => ({ kind: 'table', text: '', table: { rows: rows.map(cells => cells.map(text => ({ blocks: [{ kind: 'action', text }] }))), ...extra } })

async function insert(page: Page, size = '3 by 2 table') {
  await openScript(page, [{ kind: 'scene', text: 'INT. HARBOR - DAY' }])
  await script(page).locator('.script-block').first().click()
  await choose(page, size)
}

test('inserts a grid, moves with Tab, and saves what is typed', async ({ page }) => {
  await insert(page)
  expect(await grid(page)).toEqual([['', '', ''], ['', '', '']])
  for (const word of ['Shot', 'Sound', 'Notes', 'Wide', 'Gulls']) { await page.keyboard.type(word); await page.keyboard.press('Tab') }
  await page.keyboard.type('int. dawn')
  await page.keyboard.press('Enter')
  await page.keyboard.type('second')
  // Tab in the last cell makes another row.
  await page.keyboard.press('Tab')
  await page.keyboard.type('Close')
  await page.keyboard.press('Shift+Tab')
  expect(await grid(page)).toEqual([['Shot', 'Sound', 'Notes'], ['Wide', 'Gulls', 'int. dawn\nsecond'], ['Close', '', '']])
  await expect(cell(page, 1, 2).locator('[data-script-block="action"]')).toHaveCount(2)
  await expect(page.locator('.save-indicator')).toHaveText(/^Saved/)
  await page.reload()
  await expect(script(page)).toBeVisible()
  expect(await grid(page)).toEqual([['Shot', 'Sound', 'Notes'], ['Wide', 'Gulls', 'int. dawn\nsecond'], ['Close', '', '']])
  // There is always a line to write on after the table.
  await expect(script(page).locator(':scope > .script-block').last()).toHaveAttribute('data-script-block', 'action')
})

test('adds, removes, merges and splits cells, and undoes each step', async ({ page }) => {
  await openScript(page, [{ kind: 'action', text: 'Before' }, table([['a', 'b'], ['c', 'd']]), { kind: 'action', text: 'After' }])
  await cell(page, 0, 1).click()
  await choose(page, 'Insert column right')
  expect(await grid(page)).toEqual([['a', 'b', ''], ['c', 'd', '']])
  await choose(page, 'Insert row above')
  expect(await grid(page)).toEqual([['', '', ''], ['a', 'b', ''], ['c', 'd', '']])
  // The script takes focus back on the next frame; an undo pressed before then would go to the menu button.
  await expect(script(page)).toBeFocused()
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  expect(await grid(page)).toEqual([['a', 'b'], ['c', 'd']])
  await cell(page, 0, 0).click()
  await choose(page, 'Delete row')
  expect(await grid(page)).toEqual([['c', 'd']])
  await expect(script(page)).toBeFocused()
  await page.keyboard.press('Control+z')
  // Drag over two cells, format both, then merge them.
  const from = (await cell(page, 0, 0).boundingBox())!
  const to = (await cell(page, 0, 1).boundingBox())!
  await page.mouse.move(from.x + 20, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + 40, to.y + to.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect(script(page).locator('.selectedCell')).toHaveCount(2)
  await page.getByRole('button', { name: 'Bold', exact: true }).click()
  await page.getByRole('combobox', { name: 'Paragraph alignment' }).selectOption('center')
  await expect(script(page).locator('td strong')).toHaveText(['a', 'b'])
  await expect(cell(page, 0, 0).locator('.script-block')).toHaveCSS('text-align', 'center')
  await expect(cell(page, 0, 1).locator('.script-block')).toHaveCSS('text-align', 'center')
  await expect(cell(page, 1, 0).locator('.script-block')).not.toHaveCSS('text-align', 'center')
  await choose(page, 'Merge cells')
  await expect(cell(page, 0, 0)).toHaveAttribute('colspan', '2')
  expect(await grid(page)).toEqual([['a\nb'], ['c', 'd']])
  await page.reload()
  await expect(cell(page, 0, 0)).toHaveAttribute('colspan', '2')
  await cell(page, 0, 0).click()
  await choose(page, 'Split cell')
  expect((await grid(page))[0]).toHaveLength(2)
  await choose(page, 'Delete table')
  await expect(script(page).locator('table')).toHaveCount(0)
  await expect(script(page)).toHaveText('BeforeAfter')
  await expect(script(page)).toBeFocused()
  await page.keyboard.press('Control+z')
  await expect(script(page).locator('table')).toHaveCount(1)
})

test('drags a column wider at any zoom and keeps the width', async ({ page }) => {
  await openScript(page, [{ kind: 'action', text: 'Before' }, table([['a', 'b'], ['c', 'd']]), { kind: 'action', text: 'After' }])
  const share = async () => (await cell(page, 0, 0).boundingBox())!.width / (await script(page).locator('table').boundingBox())!.width
  for (const [zoom, target] of [['75', .7], ['125', .3]] as const) {
    await page.getByRole('combobox', { name: 'Zoom' }).selectOption(zoom)
    const whole = (await script(page).locator('table').boundingBox())!
    const first = (await cell(page, 0, 0).boundingBox())!
    await page.mouse.move(first.x + first.width - 1, first.y + 8)
    await page.mouse.down()
    await page.mouse.move(whole.x + whole.width * target, first.y + 8, { steps: 5 })
    await page.mouse.up()
    await expect.poll(share).toBeCloseTo(target, 1)
  }
  await expect(page.locator('.column-guide')).toHaveCount(0)
  await expect(page.locator('.save-indicator')).toHaveText(/^Saved/)
  await page.reload()
  await expect.poll(share).toBeCloseTo(.3, 1)
  await cell(page, 0, 0).click()
  await choose(page, 'Insert column left')
  await expect(script(page).locator('col')).toHaveCount(3)
  await choose(page, 'Even out columns')
  await expect.poll(share).toBeCloseTo(1 / 3, 1)
})

test('divides a long table between rows, the same on screen and in print', async ({ page }) => {
  const rows = Array.from({ length: 70 }, (_, index) => [`Row ${index + 1}`, index % 4 ? 'Short.' : 'A longer note that wraps across more than one line of its cell. '.repeat(2).trim()])
  await openScript(page, [{ kind: 'scene', text: 'INT. HARBOR - DAY' }, table(rows), { kind: 'action', text: 'After the table.' }, ...Array.from({ length: 30 }, (_, index) => ({ kind: 'action', text: `Line ${index + 1}.` }))])
  const count = await page.locator('.page-sheet').count()
  expect(count).toBeGreaterThan(3)
  for (const zoom of ['75', '100', '125']) {
    await page.getByRole('combobox', { name: 'Zoom' }).selectOption(zoom)
    await page.waitForTimeout(80)
    expect(await page.evaluate(() => {
      const zoom = Number(getComputedStyle(document.querySelector('.sheet')!).zoom)
      const areas = Array.from(document.querySelectorAll('.page-sheet'), sheet => { const { top, bottom } = sheet.getBoundingClientRect(); return { top: top + 96 * zoom - 2, bottom: bottom - 96 * zoom + 2 } })
      return Array.from(document.querySelectorAll('[aria-label="Script draft"] tr:not(.page-gap), [aria-label="Script draft"] > .script-block'))
        .filter(element => { const { top, bottom } = element.getBoundingClientRect(); return !areas.some(area => top >= area.top && bottom <= area.bottom) }).map(element => element.textContent)
    }), `zoom ${zoom}`).toEqual([])
  }
  const onScreen = await page.evaluate(() => {
    const sheets = Array.from(document.querySelectorAll('.page-sheet'), sheet => sheet.getBoundingClientRect())
    return sheets.map(sheet => Array.from(document.querySelectorAll('[aria-label="Script draft"] tr:not(.page-gap)')).filter(row => { const { top } = row.getBoundingClientRect(); return top > sheet.top && top < sheet.bottom }).length)
  })
  const printed = await page.evaluate(() => {
    window.dispatchEvent(new Event('beforeprint'))
    const root = document.querySelector<HTMLElement>('.print-pages')!
    root.style.cssText += ';display:block;position:absolute;left:0;top:0;width:8.5in'
    const bodies = Array.from(root.querySelectorAll<HTMLElement>('.print-body'))
    const result = { rows: bodies.map(body => body.querySelectorAll('tr').length), tallest: Math.max(...bodies.map(body => body.getBoundingClientRect().height)) }
    window.dispatchEvent(new Event('afterprint'))
    return result
  })
  expect(printed.rows).toEqual(onScreen)
  expect(printed.rows.reduce((sum, value) => sum + value, 0)).toBe(70)
  expect(printed.tallest).toBeLessThanOrEqual(9 * 96 + 1)
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1')
  expect(pdf.match(/\/Type\s*\/Page\b(?!s)/g)).toHaveLength(count)
})

test('finds, replaces and comments inside cells', async ({ page }) => {
  await openScript(page, [{ kind: 'action', text: 'A lamp.' }, table([['Old lamp', 'x'], ['y', 'lamp']]), { kind: 'action', text: 'End.' }])
  await page.keyboard.press('Control+h')
  await page.getByPlaceholder('Find in script').fill('lamp')
  await expect(page.locator('.match-count')).toContainText('3')
  await page.getByPlaceholder(/replace/i).fill('lantern')
  await page.getByRole('button', { name: /^Replace all/i }).click()
  expect(await grid(page)).toEqual([['Old lantern', 'x'], ['y', 'lantern']])
  await page.keyboard.press('Escape')
  await cell(page, 0, 1).locator('.script-block').dblclick()
  await page.getByRole('button', { name: 'Add comment', exact: true }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('Check this')
  await page.getByRole('dialog').getByRole('button', { name: /comment/i }).last().click()
  await expect(cell(page, 0, 1).locator('.comment-anchor')).toHaveText('x')
  await page.reload()
  await expect(cell(page, 0, 1).locator('.comment-anchor')).toHaveText('x')
})

test('pastes a table from another program', async ({ page }) => {
  await openScript(page, [{ kind: 'action', text: 'Here' }])
  await script(page).locator('.script-block').first().click()
  await page.keyboard.press('End')
  await script(page).evaluate(element => {
    const data = new DataTransfer()
    data.setData('text/html', '<html><body><table><thead><tr><th>Name</th><th>Age</th></tr></thead><tbody><tr><td colspan="2"><p><b>Mara</b></p></td></tr></tbody></table></body></html>')
    data.setData('text/plain', 'Name\tAge\nMara')
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  expect(await grid(page)).toEqual([['Name', 'Age'], ['Mara']])
  await expect(cell(page, 0, 0).locator('.script-block')).toHaveAttribute('data-script-block', 'action')
  await expect(cell(page, 1, 0).locator('strong')).toHaveText('Mara')
})

test('exports tables as lines, and brings Word tables in as tables', async ({ page }) => {
  await openScript(page, [table([['Shot', 'Sound'], ['Wide', 'Gulls']]), { kind: 'action', text: 'End.' }])
  const save = async (name: string) => {
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    const waiting = page.waitForEvent('download')
    await page.getByRole('button', { name, exact: true }).click()
    return readFile(await (await waiting).path(), 'utf8')
  }
  expect(await save('Plain text')).toContain('Shot\tSound\nWide\tGulls\n\nEnd.')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.getByRole('button', { name: 'Final Draft (.fdx)', exact: true }).click()
  const warning = page.getByRole('dialog', { name: 'Export to Final Draft?' })
  await expect(warning).toContainText('1 table will become plain lines of text')
  const waiting = page.waitForEvent('download')
  await warning.getByRole('button', { name: 'Export anyway' }).click()
  const written = await readFile(await (await waiting).path(), 'utf8')
  expect(written).toContain('<Paragraph Type="Action"><Text>Shot | Sound</Text></Paragraph>\n<Paragraph Type="Action"><Text>Wide | Gulls</Text></Paragraph>')
  await expect(warning).toBeHidden()

  const w = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`
  const c = (text: string, props = '') => `<w:tc><w:tcPr>${props}</w:tcPr>${w(text)}</w:tc>`
  const word = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${w('Intro')}<w:tbl><w:tblGrid><w:gridCol w:w="1000"/><w:gridCol w:w="3000"/></w:tblGrid>
    <w:tr>${c('Wide title', '<w:gridSpan w:val="2"/>')}</w:tr><w:tr>${c('Tall', '<w:vMerge w:val="restart"/>')}${c('One')}</w:tr><w:tr>${c('', '<w:vMerge/>')}${c('Two')}</w:tr></w:tbl></w:body></w:document>`
  await page.goto('/#/documents')
  await page.getByLabel('Word or Final Draft file').setInputFiles({ name: 'Grid.docx', mimeType: 'application/octet-stream', buffer: Buffer.from(zipSync({ 'word/document.xml': strToU8(word) })) })
  await expect(page.getByRole('button', { name: 'Grid', exact: true })).toBeVisible()
  expect(await grid(page)).toEqual([['Wide title'], ['Tall', 'One'], ['Two']])
  await expect(cell(page, 1, 0)).toHaveAttribute('rowspan', '2')
  const widths = await cell(page, 1, 0).evaluate(element => element.getBoundingClientRect().width / element.closest('table')!.getBoundingClientRect().width)
  expect(widths).toBeCloseTo(.25, 1)
})

test('says what an export will lose before writing the file', async ({ page }) => {
  await openScript(page, [table([['Shot', 'Sound']]), { kind: 'bullet', text: 'Pack light' },
    { kind: 'action', text: 'See the site.', spans: [{ from: 4, to: 12, formats: [], href: 'https://example.com/' }] }])
  const menu = async (name: string) => {
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    await page.getByRole('button', { name, exact: true }).click()
  }
  let downloads = 0
  page.on('download', () => { downloads++ })
  await menu('Final Draft (.fdx)')
  const warning = page.getByRole('dialog', { name: 'Export to Final Draft?' })
  await expect(warning.locator('li')).toHaveText([
    /^1 table will become plain lines/, 'Bullet paragraphs will become Action, with the bullet, number or box typed in front.', '1 link will keep its text but lose the web address.'])
  await warning.getByRole('button', { name: 'Cancel' }).click()
  await expect(warning).toBeHidden()
  expect(downloads).toBe(0)

  await menu('Plain text')
  const text = page.getByRole('dialog', { name: 'Export to Plain text?' })
  await expect(text.locator('li')).toHaveText(['1 link will keep its text but lose the web address.'])
  const waiting = page.waitForEvent('download')
  await text.getByRole('button', { name: 'Export anyway' }).click()
  expect(await readFile(await (await waiting).path(), 'utf8')).toContain('See the site.')
})

test('exports straight away when nothing is lost, keeping the margins', async ({ page }) => {
  await openScript(page, [{ kind: 'scene', text: 'INT. HARBOR - DAY' }, { kind: 'action', text: 'Gulls.' }])
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Final Draft (.fdx)', exact: true }).click()
  expect(await readFile(await (await waiting).path(), 'utf8')).toContain('<ElementSettings Type="Action"><ParagraphSpec LeftIndent="1.50" RightIndent="7.50"/></ElementSettings>')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})
