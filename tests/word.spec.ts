import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { expect, test, type Page } from '@playwright/test'

type TestBlock = { kind: string; text: string; [key: string]: unknown }
const kinds = ['scene', 'action', 'character', 'dialogue', 'parenthetical', 'transition']
const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
// A 2 by 1 pixel PNG.
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwHwQZGBgAJMAE/G8Q3PgAAAAASUVORK5CYII='

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

const blocks: TestBlock[] = [
  { kind: 'scene', text: 'INT. KITCHEN - DAY', sceneNumber: '12A', synopsis: 'Breakfast goes wrong.' },
  { kind: 'action', text: 'Mara burns the toast. See the recipe.', spans: [{ from: 5, to: 10, formats: ['bold'] }, { from: 15, to: 20, formats: ['italic', 'underline'] }, { from: 26, to: 36, formats: [], href: 'https://example.com/recipe' }] },
  { kind: 'character', text: 'MARA' },
  { kind: 'parenthetical', text: '(to herself)' },
  { kind: 'dialogue', text: 'Not again.\nNever again.' },
  { kind: 'dual', text: '', dual: [[{ kind: 'character', text: 'TOM' }, { kind: 'dialogue', text: 'Left.' }], [{ kind: 'character', text: 'ANN' }, { kind: 'dialogue', text: 'Right.' }]] },
  { kind: 'table', text: '', table: { rows: [[{ blocks: [{ kind: 'action', text: 'Cue' }] }, { blocks: [{ kind: 'action', text: 'Time' }] }], [{ blocks: [{ kind: 'action', text: 'Rain' }] }, { blocks: [{ kind: 'action', text: '0:42' }] }]], widths: [0.75, 0.25] } },
  { kind: 'bullet', text: 'Eggs' },
  { kind: 'checklist', text: 'Milk', checked: true },
  { kind: 'image', text: '', image: { src: pixel, alt: 'A tiny picture' } },
  { kind: 'transition', text: 'CUT TO:' },
  { kind: 'scene', text: 'EXT. GARDEN - NIGHT' },
  { kind: 'action', text: '' },
]
const titlePage = { title: 'Burnt Toast', credit: 'Written by', author: 'Mara Lee', source: '', date: 'December 2026', contact: 'mara@example.com\n555 0100' }

async function openScript(page: Page) {
  await page.goto('/')
  const draft = { name: 'Burnt Toast', template: { id: 'film', format: 'film', name: 'Film', description: 'Film', kinds, blocks: [] },
    tabs: [{ id: 'main', name: 'Script', parentId: null, blocks }], sceneNumbers: true, titlePage }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()
}

async function exportWord(page: Page) {
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.getByRole('button', { name: 'Word (.docx)', exact: true }).click()
  const warning = page.getByRole('dialog', { name: 'Export to Word?' })
  await expect(warning).toContainText('1 synopsis will be left out.')
  const waiting = page.waitForEvent('download')
  await warning.getByRole('button', { name: 'Export anyway' }).click()
  const download = await waiting
  expect(download.suggestedFilename()).toBe('Burnt Toast.docx')
  return readFile(await download.path())
}

test('exports a Word document laid out like the script', async ({ page }) => {
  await openScript(page)
  const files = unzipSync(new Uint8Array(await exportWord(page)))
  const part = (name: string) => strFromU8(files[name])
  const document = part('word/document.xml')
  // One style per element, the page and margins, and the header with page numbers from page 2.
  expect(part('word/styles.xml')).toContain('w:styleId="ScriptCharacter"><w:name w:val="Character"/>')
  expect(part('word/styles.xml')).toMatch(/w:styleId="ScriptCharacter">.*?<w:ind w:left="3168" w:right="0"\/>/)
  expect(document).toContain('<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="2160"')
  expect(document).toContain('<w:pgNumType w:start="1"/><w:titlePg/>')
  expect(part('word/header1.xml')).toContain(' PAGE ')
  expect(part('word/settings.xml')).toContain('<w:docVar w:name="SceneMarginFormat" w:val="film"/>')
  // A scene number in the margin, formatting, a link, the title page and the picture.
  expect(document).toContain('<w:t xml:space="preserve">12A</w:t><w:tab/>')
  expect(document).toContain('<w:rPr><w:b/><w:bCs/></w:rPr><w:t xml:space="preserve">burns</w:t>')
  expect(document).toMatch(/<w:hyperlink r:id="rId\d+"><w:r><w:rPr><w:rStyle w:val="Hyperlink"\/><\/w:rPr><w:t xml:space="preserve">the recipe<\/w:t>/)
  expect(part('word/_rels/document.xml.rels')).toContain('Target="https://example.com/recipe" TargetMode="External"')
  expect(document).toContain('<w:pStyle w:val="TitlePageTitle"/>')
  expect(document).toContain('<wp:extent cx="19050" cy="9525"/>')
  expect(files['word/media/image1.png']).toBeTruthy()
  expect(document).not.toContain('Breakfast goes wrong.')
})

test('a Word file it exported imports as the same script', async ({ page }) => {
  await openScript(page)
  const exported = await exportWord(page)
  await page.goto('/#/documents')
  await page.getByLabel('Word or Final Draft file').setInputFiles({ name: 'Burnt Toast.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: exported })
  await expect(script(page)).toBeVisible()
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download backup' }).click()
  const { draft } = JSON.parse(await readFile(await (await waiting).path(), 'utf8'))

  expect(draft.template.format).toBe('film')
  expect(draft.sceneNumbers).toBe(true)
  expect(draft.titlePage).toEqual(titlePage)
  // Everything but the synopsis, which Word has no place for, comes back.
  expect(draft.tabs[0].blocks).toEqual(blocks.map(({ synopsis, ...block }) => block))
})

test('several tabs come back as several tabs', async ({ page }) => {
  await page.goto('/')
  const draft = { name: 'Notes', template: { id: 'freeform', format: 'freeform', name: 'Freeform', description: 'Freeform', kinds: ['action', 'title', 'section'], blocks: [] },
    tabs: [
      { id: 'main', name: 'Characters', parentId: null, blocks: [{ kind: 'section', text: 'Mara' }, { kind: 'action', text: 'Baker.' }] },
      { id: 'places', name: 'Places', parentId: null, blocks: [{ kind: 'action', text: 'The bakery.', alignment: 'center' }] },
    ] }
  await page.getByLabel('Backup file').setInputFiles({ name: 'test.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 3, kind: 'scenemargin-backup', draft })) })
  await expect(script(page)).toBeVisible()
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Word (all tabs)', exact: true }).click()
  const exported = await readFile(await (await waiting).path())

  await page.goto('/#/documents')
  await page.getByLabel('Word or Final Draft file').setInputFiles({ name: 'Notes.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: exported })
  await expect(script(page)).toBeVisible()
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const backup = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download backup' }).click()
  const imported = JSON.parse(await readFile(await (await backup).path(), 'utf8')).draft
  expect(imported.tabs.map((tab: { name: string; blocks: unknown[] }) => [tab.name, tab.blocks])).toEqual(draft.tabs.map(tab => [tab.name, tab.blocks]))
})
