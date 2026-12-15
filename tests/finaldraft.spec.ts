import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const lines = (page: Page) => script(page).evaluate(root => Array.from(root.querySelectorAll('.script-block'), block => {
  const copy = block.cloneNode(true) as Element
  copy.querySelectorAll('.page-gap, .continued-speaker').forEach(element => element.remove())
  return `${block.getAttribute('data-script-block')}: ${copy.textContent}`
}))

async function open(page: Page, source: string, name = 'Harbor.fdx') {
  await page.goto('/#/documents')
  await page.getByLabel('Word or Final Draft file').setInputFiles({ name, mimeType: 'application/xml', buffer: Buffer.from(source) })
}

async function exported(page: Page) {
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: /^Final Draft/ }).first().click()
  const download = await waiting
  expect(download.suggestedFilename()).toMatch(/\.fdx$/)
  return readFile(await download.path(), 'utf8')
}

// Laid out the way Final Draft writes its own files.
const source = `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<FinalDraft DocumentType="Script" Template="No" Version="5">
  <Content>
    <Paragraph Number="1" Type="Scene Heading">
      <SceneProperties Length="1/8" Page="1" Title=""/>
      <Text>INT. HARBOR OFFICE - NIGHT</Text>
    </Paragraph>
    <Paragraph Type="Action">
      <Text>Fog &amp; rain. A </Text>
      <Text AdornmentStyle="0" Color="#CCCC1A1A1A1A" Style="Bold+Underline">single lamp</Text>
      <Text> burns.</Text>
    </Paragraph>
    <Paragraph>
      <DualDialogue>
        <Paragraph Type="Character"><Text>MARA</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>Wait.</Text></Paragraph>
        <Paragraph Type="Character"><Text>JONAS</Text></Paragraph>
        <Paragraph Type="Parenthetical"><Text>(quietly)</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>No.</Text></Paragraph>
      </DualDialogue>
    </Paragraph>
    <Paragraph Type="Shot"><Text Style="AllCaps">close on the ledger</Text></Paragraph>
    <Paragraph Alignment="Center" Type="General"><Text>Six hours later</Text></Paragraph>
    <Paragraph Type="Our Custom Type"><Text>Kept as action.</Text></Paragraph>
    <Paragraph Type="Transition"><Text>CUT TO:</Text></Paragraph>
  </Content>
  <TitlePage><Content>
    <Paragraph Alignment="Center" Type="General"><Text></Text></Paragraph>
    <Paragraph Alignment="Center" Type="General"><Text>HARBOR LIGHTS</Text></Paragraph>
    <Paragraph Alignment="Center" Type="General"><Text>Written by</Text></Paragraph>
    <Paragraph Alignment="Center" Type="General"><Text>Ada Example</Text></Paragraph>
    <Paragraph Alignment="Left" Type="General"><Text>ada@example.com</Text></Paragraph>
    <Paragraph Alignment="Right" Type="General"><Text>12 March 2026</Text></Paragraph>
  </Content></TitlePage>
  <ElementSettings Type="Action"><ParagraphSpec Alignment="Left" LeftIndent="1.75" RightIndent="7.25"/></ElementSettings>
  <PageLayout BottomMargin="54" TopMargin="90"><PageSize Height="11.69" Width="8.27"/></PageLayout>
</FinalDraft>`

const imported = ['scene: INT. HARBOR OFFICE - NIGHT', 'action: Fog & rain. A single lamp burns.', 'character: MARA', 'dialogue: Wait.', 'character: JONAS',
  'parenthetical: (quietly)', 'dialogue: No.', 'shot: CLOSE ON THE LEDGER', 'action: Six hours later', 'action: Kept as action.', 'transition: CUT TO:']

test('imports a Final Draft script and gives the same script back', async ({ page }) => {
  await open(page, source)
  await expect(script(page)).toBeVisible()
  const check = async () => {
    expect(await lines(page)).toEqual(imported)
    await expect(script(page).locator('.dual-dialogue .dual-side')).toHaveText(['MARAWait.', 'JONAS(quietly)No.'])
    const lamp = script(page).locator('[data-script-block="action"] strong').first()
    await expect(lamp).toHaveText('single lamp')
    await expect(lamp.locator('u').or(script(page).locator('u', { has: page.locator('strong') })).first()).toBeAttached()
    await expect(script(page).getByText('Six hours later')).toHaveCSS('text-align', 'center')
    await expect(script(page).locator('[data-scene-number="1"]')).toHaveCount(1)
    const title = page.locator('.title-sheet')
    for (const text of ['HARBOR LIGHTS', 'Written by', 'Ada Example', 'ada@example.com', '12 March 2026']) await expect(title).toContainText(text)
  }
  await check()
  const sheet = page.locator('.sheet')
  expect(await sheet.evaluate(element => ['--page-width', '--page-height', '--margin-top', '--margin-bottom', '--margin-left', '--margin-right'].map(name => parseFloat(element.style.getPropertyValue(name)).toFixed(2))))
    .toEqual(['8.27', '11.69', '1.25', '0.75', '1.75', '1.02'])
  const written = await exported(page)
  expect(written).toContain('<Paragraph Number="1" Type="Scene Heading"><Text>INT. HARBOR OFFICE - NIGHT</Text></Paragraph>')
  expect(written).toContain('Fog &amp; rain. A </Text><Text Style="Bold+Underline" Color="#CCCC1A1A1A1A">single lamp</Text>')
  expect(written).toContain('<Paragraph><DualDialogue><Paragraph Type="Character"><Text>MARA</Text></Paragraph><Paragraph Type="Dialogue"><Text>Wait.</Text></Paragraph>'
    + '<Paragraph Type="Character"><Text>JONAS</Text></Paragraph>')
  expect(written).toContain('<PageSize Height="11.69" Width="8.27"/>')
  expect(written).toContain('<ParagraphSpec LeftIndent="1.75" RightIndent="7.25"/>')
  await open(page, written, 'Again.fdx')
  await expect(page.getByRole('button', { name: 'Again', exact: true })).toBeVisible()
  await check()
})

test('keeps act breaks, line breaks and unusual characters, and refuses other files', async ({ page }) => {
  await open(page, `<FinalDraft><Content><Paragraph Type="New Act"><Text>ACT ONE</Text></Paragraph><Paragraph Type="Action"><Text>One &lt;two&gt;\nthree \u{1f3ac} “four”</Text></Paragraph></Content></FinalDraft>`)
  await expect(script(page)).toBeVisible()
  expect(await lines(page)).toEqual(['act: ACT ONE', 'action: One <two>three \u{1f3ac} “four”'])
  await expect(script(page).locator('[data-script-block="action"] br')).not.toHaveCount(0)
  expect(await exported(page)).toContain('One &lt;two&gt;\nthree \u{1f3ac} “four”')
  for (const bad of ['not xml', '<Other><Content/></Other>', '<FinalDraft><Content>', '<!DOCTYPE x [<!ENTITY a "b">]><FinalDraft><Content/></FinalDraft>']) {
    await open(page, bad)
    await expect(page.getByRole('alert')).toContainText(/Final Draft|\.fdx/)
    await page.reload()
  }
})

test('turns script notes into comments and comments back into script notes', async ({ page }) => {
  // One note sits inside its paragraph, one points into the dual dialogue by position, and one belongs to no text.
  await open(page, `<FinalDraft DocumentType="Script" Version="5"><Content>
    <Paragraph Type="Scene Heading"><Text>INT. DOCK - NIGHT</Text></Paragraph>
    <Paragraph Type="Action"><ScriptNote ID="1"><Paragraph><Text>Too quiet?</Text></Paragraph></ScriptNote><Text>Rain hammers the pier.</Text></Paragraph>
    <Paragraph><DualDialogue>
      <Paragraph Type="Character"><Text>MARA</Text></Paragraph><Paragraph Type="Dialogue"><Text>Wait for me.</Text></Paragraph>
      <Paragraph Type="Character"><Text>JONAS</Text></Paragraph><Paragraph Type="Dialogue"><Text>Never.</Text></Paragraph>
    </DualDialogue></Paragraph>
  </Content>
  <ScriptNotes>
    <ScriptNote ID="2" Position="46" Range="46,4"><Paragraph><Text>Stronger verb.</Text></Paragraph><Paragraph><Text>Or cut it.</Text></Paragraph></ScriptNote>
    <ScriptNote ID="3"><Paragraph><Text>Check the running time.</Text></Paragraph></ScriptNote>
  </ScriptNotes></FinalDraft>`, 'Dock.fdx')
  await expect(script(page)).toBeVisible()
  const panel = page.getByRole('complementary', { name: 'Comments' })
  const check = async () => {
    await expect(script(page).locator('.comment-anchor')).toHaveText(['Rain hammers the pier.', 'Wait'])
    await expect(script(page).locator('.dual-side .comment-anchor')).toHaveText('Wait')
    if (!await panel.isVisible()) {
      await page.getByRole('navigation', { name: 'Document menus' }).getByRole('button', { name: 'View', exact: true }).click()
      await page.getByRole('navigation', { name: 'Document menus' }).getByRole('button', { name: 'Comments', exact: true }).click()
    }
    for (const text of ['Too quiet?', 'Stronger verb.\nOr cut it.', 'Check the running time.']) await expect(panel.getByText(text, { exact: true })).toBeVisible()
  }
  await check()
  await panel.locator('li', { hasText: 'Check the running time.' }).getByRole('button', { name: 'Resolve' }).click()

  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.getByRole('button', { name: 'Final Draft (.fdx)', exact: true }).click()
  const warning = page.getByRole('dialog', { name: 'Export to Final Draft?' })
  await expect(warning).toContainText('1 resolved comment will become open script notes.')
  await expect(warning).not.toContainText('left out')
  const waiting = page.waitForEvent('download')
  await warning.getByRole('button', { name: 'Export anyway' }).click()
  const written = await readFile(await (await waiting).path(), 'utf8')
  expect(written).toMatch(/<ScriptNote Created="[^"]+" ID="\d" Position="18" Range="18,22"><Paragraph><Text>Too quiet\?<\/Text><\/Paragraph><\/ScriptNote>/)
  expect(written).toMatch(/Position="46" Range="46,4"><Paragraph><Text>Stronger verb.<\/Text><\/Paragraph><Paragraph><Text>Or cut it.<\/Text><\/Paragraph>/)
  expect(written).toMatch(/ID="\d"><Paragraph><Text>Check the running time.<\/Text>/)

  await open(page, written, 'Again.fdx')
  await expect(page.getByRole('button', { name: 'Again', exact: true })).toBeVisible()
  await check()
})

test('prints element types in capitals when Final Draft’s settings say so', async ({ page }) => {
  // Final Draft keeps scene headings, names and transitions as typed, and capitalizes them through the element's settings.
  const caps = (type: string, style: string) => `<ElementSettings Type="${type}"><FontSpec Font="Courier" Size="12" Style="${style}"/></ElementSettings>`
  await open(page, `<FinalDraft DocumentType="Script" Version="1"><Content>
    <Paragraph Type="Scene Heading"><Text>int. dock - night</Text></Paragraph>
    <Paragraph Type="Action"><Text>Rain on the pier.</Text></Paragraph>
    <Paragraph><DualDialogue>
      <Paragraph Type="Character"><Text>Mara (v.o.)</Text></Paragraph><Paragraph Type="Dialogue"><Text>Wait.</Text></Paragraph>
      <Paragraph Type="Character"><Text>jonas</Text></Paragraph><Paragraph Type="Dialogue"><Text>No.</Text></Paragraph>
    </DualDialogue></Paragraph>
    <Paragraph Type="Transition"><Text>Smash cut to:</Text></Paragraph>
  </Content>${caps('Scene Heading', 'AllCaps')}${caps('Action', '')}${caps('Character', 'Bold+AllCaps')}${caps('Dialogue', '')}${caps('Transition', 'AllCaps')}</FinalDraft>`)
  await expect(script(page)).toBeVisible()
  expect(await lines(page)).toEqual(['scene: INT. DOCK - NIGHT', 'action: Rain on the pier.', 'character: MARA (V.O.)', 'dialogue: Wait.', 'character: JONAS',
    'dialogue: No.', 'transition: SMASH CUT TO:'])
})
