import { expect, test, type Page } from '@playwright/test'

const script = (page: Page) => page.getByRole('textbox', { name: 'Script draft' })
const tools = (page: Page) => page.getByRole('complementary', { name: 'Writing tools' })
const menus = (page: Page) => page.getByRole('navigation', { name: 'Document menus' })
const manager = (page: Page) => page.getByRole('dialog', { name: 'Plugins', exact: true })
const notice = (page: Page) => page.locator('.notice')
const block = (page: Page, kind: string) => script(page).locator(`[data-script-block="${kind}"]`)
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true }).click()
const file = (name: string, value: unknown) => ({ name, mimeType: 'application/json', buffer: Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)) })

type Manifest = { version?: string; apiVersion?: string; permissions?: string[]; contributes?: Record<string, unknown>; code?: string }
const plugin = ({ contributes = {}, ...rest }: Manifest) => ({ schemaVersion: 2, id: 'test-plugin', name: 'Test plugin', author: 'Tester', version: '1.0', description: 'For tests.', permissions: [], contributes, ...rest })
const command = (id: string, label: string, extra = {}) => ({ id, label, ...extra })

type Block = { kind: string; text: string; [key: string]: unknown }
const filmKinds = ['scene', 'action', 'character', 'dialogue', 'parenthetical', 'transition']
const scene: Block[] = [
  { kind: 'scene', text: 'INT. KITCHEN - DAY' }, { kind: 'action', text: 'Mara enters with a lamp.' },
  { kind: 'character', text: 'MARA' }, { kind: 'dialogue', text: 'I heard it too.' },
]
async function open(page: Page, blocks: Block[] = scene) {
  await page.goto('/#/documents')
  await page.getByLabel('Backup file').setInputFiles(file('script.json', { version: 3, kind: 'scenemargin-backup', draft: { name: 'Harbor',
    template: { id: 'film', format: 'film', name: 'Film', description: 'Film', kinds: filmKinds, blocks: [] }, tabs: [{ id: 'main', name: 'Script', parentId: null, blocks }] } }))
  await expect(script(page)).toBeVisible()
}

async function openManager(page: Page) {
  await menus(page).getByRole('button', { name: 'Plugins', exact: true }).click()
  const manage = menus(page).getByRole('button', { name: 'Manage plugins…' })
  await expect(manager(page).or(manage)).toBeVisible()
  if (await manage.isVisible()) await manage.click()
  await expect(manager(page)).toBeVisible()
}
const close = (page: Page) => manager(page).getByRole('button', { name: 'Close', exact: true }).click()
const choose = (page: Page, value: unknown) => page.locator('dialog input[type="file"]').setInputFiles(file('plugin.json', value))
async function install(page: Page, value: unknown) {
  await openManager(page)
  await choose(page, value)
  await page.getByRole('button', { name: 'Install plugin' }).click()
  await expect(page.getByRole('region', { name: 'Review plugin' })).toBeHidden()
  await close(page)
}
async function addIncluded(page: Page, name: string) {
  await openManager(page)
  await manager(page).getByRole('button', { name: `Add ${name}` }).click()
  await page.getByRole('button', { name: 'Install plugin' }).click()
  await expect(manager(page).getByRole('listitem', { name })).toBeVisible()
  await close(page)
}
async function showPlugins(page: Page) {
  await page.getByRole('button', { name: 'Writing tools', exact: true }).click()
  await tools(page).getByRole('button', { name: 'Plugins', exact: true }).click()
}
async function choice(page: Page, menu: string, label: string) {
  await menus(page).getByRole('button', { name: menu, exact: true }).click()
  await menus(page).getByRole('button', { name: label }).click()
}

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

test('asks for permissions at install, shows new ones on replace, and lets them be revoked', async ({ page }) => {
  await open(page)
  const contributes = { commands: [command('read', 'Read script'), command('shout', 'Shout')] }
  const code = `plugin.command('read', ({ scene }) => scene.message('Blocks: ' + scene.blocks().length))
    plugin.command('shout', ({ scene }) => scene.setText(1, 'LOUD'))`
  await install(page, plugin({ contributes, code, permissions: ['script.read'] }))
  await choice(page, 'Plugins', 'Read script')
  await expect(notice(page)).toContainText('Blocks: 4')
  await choice(page, 'Plugins', 'Shout')
  await expect(notice(page)).toContainText('Change the current tab')
  await expect(script(page)).toContainText('Mara enters')

  await openManager(page)
  await choose(page, plugin({ contributes, code, version: '2.0', permissions: ['script.read', 'script.edit'] }))
  const review = page.getByRole('region', { name: 'Review plugin' })
  await expect(review).toContainText('v1.0 → v2.0')
  await expect(review.getByRole('listitem').filter({ hasText: 'Change the current tab' })).toContainText('New')
  await expect(review.getByRole('listitem').filter({ hasText: 'Read the current tab' })).not.toContainText('New')
  await page.getByRole('button', { name: 'Replace plugin' }).click()
  await expect(review).toBeHidden()
  await close(page)
  await choice(page, 'Plugins', 'Shout')
  await expect(block(page, 'action')).toHaveText('LOUD')

  await openManager(page)
  await manager(page).getByText('Permissions', { exact: true }).click()
  await manager(page).getByLabel('Read the current tab').click()
  await expect(manager(page).getByLabel('Read the current tab')).not.toBeChecked()
  await close(page)
  await choice(page, 'Plugins', 'Read script')
  await expect(notice(page)).toContainText('needs the “Read the current tab” permission')
})

test('makes many changes that one Undo reverses, and keeps formatting and comments', async ({ page }) => {
  const id = 'id-0123456789abcdef01234567'
  await open(page, [
    { kind: 'scene', text: 'INT. KITCHEN - DAY' },
    { kind: 'action', text: 'Mara enters with a lamp.', spans: [{ from: 0, to: 4, formats: ['bold'] }, { from: 19, to: 23, formats: [], commentIds: [id] }] },
    { kind: 'character', text: 'MARA' }, { kind: 'dialogue', text: 'I heard it too.' }, { kind: 'action', text: 'Remove me.' },
  ])
  const texts = () => script(page).locator('.script-block').allInnerTexts()
  const before = await texts()
  await install(page, plugin({ permissions: ['script.read', 'script.edit', 'comments.write'], contributes: { commands: [command('edit', 'Edit all', { shortcut: 'Mod+Shift+K' })] }, code: `
    plugin.command('edit', ({ scene }) => {
      scene.setText(1, scene.block(1).text.toUpperCase())
      scene.insert({ kind: 'action', text: 'First.' }, 0)
      scene.removeBlocks(4)
      scene.setText(3, 'I heard it twice.')
      scene.style(3, { from: 2, to: 7, marks: { italic: true } })
      scene.insert([{ kind: 'transition', text: 'CUT TO:' }], 5)
      scene.comment(3, 'Check this line.', 2, 7)
    })` }))
  await block(page, 'dialogue').click()
  await page.keyboard.press('ControlOrMeta+Shift+K')
  await expect(block(page, 'action').first()).toHaveText('First.')
  await expect(block(page, 'action').nth(1).locator('strong')).toHaveText('MARA')
  await expect(script(page).locator(`[data-comment-id="${id}"]`)).toHaveText('LAMP')
  await expect(block(page, 'dialogue')).toHaveText('I heard it twice.')
  await expect(block(page, 'dialogue').locator('em')).toHaveText('heard')
  await expect(block(page, 'transition')).toHaveText('CUT TO:')
  await expect(script(page)).not.toContainText('Remove me.')
  await page.getByRole('button', { name: 'Writing tools', exact: true }).click()
  await tools(page).getByRole('button', { name: 'Comments', exact: true }).click()
  await expect(page.getByRole('complementary', { name: 'Comments' })).toContainText('Check this line.')
  await undo(page)
  expect(await texts()).toEqual(before)
})

test('replaces or removes the whole script, and refuses changes that don’t add up', async ({ page }) => {
  await open(page)
  await install(page, plugin({ permissions: ['script.read', 'script.edit'], contributes: { commands: ['clear', 'rewrite', 'twice', 'range', 'kind', 'image'].map(id => command(id, `Do ${id}`)) }, code: `
    plugin.command('clear', ({ scene }) => { scene.blocks().forEach(block => scene.removeBlocks(block.index)) })
    plugin.command('rewrite', ({ scene }) => { scene.removeBlocks(0, scene.blocks().length); scene.insert([{ kind: 'scene', text: 'EXT. PIER - DAWN' }, { kind: 'action', text: 'Fog.' }], 0) })
    plugin.command('twice', ({ scene }) => { scene.setText(1, 'A'); scene.removeBlocks(1) })
    plugin.command('range', ({ scene }) => scene.replaceText(1, 0, 900, 'x'))
    plugin.command('kind', ({ scene }) => scene.setKind(1, 'choice'))
    plugin.command('image', ({ scene }) => scene.insert({ kind: 'image', text: '', image: { src: 'data:image/png;base64,AAAA', alt: '' } }))` }))
  for (const [id, message] of [['twice', 'also replaced'], ['range', 'outside its block'], ['kind', 'doesn’t use'], ['image', 'insert images']]) {
    await choice(page, 'Plugins', `Do ${id}`)
    await expect(notice(page)).toContainText(message)
    await expect(script(page).locator('.script-block')).toHaveCount(4)
  }
  await choice(page, 'Plugins', 'Do rewrite')
  await expect(script(page).locator('.script-block')).toHaveText(['EXT. PIER - DAWN', 'Fog.'])
  await undo(page)
  await expect(script(page).locator('.script-block')).toHaveCount(4)
  await choice(page, 'Plugins', 'Do clear')
  await expect(script(page).locator('.script-block')).toHaveCount(1)
  await undo(page)
  await expect(script(page)).toContainText('I heard it too.')
})

test('won’t apply an edit to a script that changed in the meantime', async ({ page }) => {
  await open(page)
  await install(page, plugin({ permissions: ['script.read', 'script.edit'], contributes: { commands: [command('warm', 'Warm up'), command('slow', 'Slow edit')] }, code: `
    plugin.command('warm', ({ scene }) => scene.message('Ready'))
    plugin.command('slow', ({ scene }) => { let n = 0; const start = Date.now(); while (Date.now() - start < 600) n++; scene.setText(0, 'EXT. NOWHERE - DAY') })` }))
  // The first run also loads the engine, which would blur the timing below.
  await choice(page, 'Plugins', 'Warm up')
  await expect(notice(page)).toContainText('Ready')
  await block(page, 'dialogue').click()
  await page.keyboard.press('End')
  await choice(page, 'Plugins', 'Slow edit')
  await page.waitForTimeout(150)
  await script(page).focus()
  await page.keyboard.insertText(' Now!')
  await expect(notice(page)).toContainText('The script changed while this command was running')
  await expect(block(page, 'scene')).toHaveText('INT. KITCHEN - DAY')
  await expect(script(page)).toContainText('Now!')
})

test('keeps plugin code away from the page, and recovers from runaway code', async ({ page }) => {
  await open(page)
  await install(page, plugin({ permissions: ['script.read'], contributes: { commands: ['globals', 'loop', 'memory', 'native', 'async', 'fine'].map(id => command(id, `Try ${id}`)) }, code: `
    plugin.command('globals', ({ scene }) => {
      const names = ['fetch', 'XMLHttpRequest', 'WebSocket', 'indexedDB', 'localStorage', 'self', 'window', 'document', 'postMessage', 'importScripts', 'setTimeout', 'require', 'process']
      scene.message('Found: ' + (names.filter(name => typeof globalThis[name] !== 'undefined').join() || 'nothing'))
    })
    plugin.command('loop', () => { while (true) {} })
    plugin.command('memory', () => { const all = []; while (true) all.push(new Array(1e5).fill(1.5)) })
    plugin.command('native', () => { const all = Array.from({ length: 300000 }, (_, i) => i * 7919 % 100003); while (true) all.sort() })
    plugin.command('async', async () => {})
    plugin.command('fine', ({ scene }) => scene.message('Still fine'))` }))
  const says = async (id: string, text: string | RegExp) => {
    await choice(page, 'Plugins', `Try ${id}`)
    await expect(notice(page)).toContainText(text, { timeout: 12_000 })
  }
  await says('globals', 'Found: nothing')
  await says('loop', 'time limit')
  await says('fine', 'Still fine')
  await says('memory', /memory|time limit/)
  await says('fine', 'Still fine')
  // One long built-in call never reaches the sandbox's own clock, so the worker is replaced.
  await says('native', 'time limit')
  await says('fine', 'Still fine')
  await says('async', 'can’t be async')
  await openManager(page)
  await manager(page).getByText(/^Log \(/).click()
  await expect(manager(page).locator('.plugin-log')).toContainText('time limit')
})

test('checks permissions outside the sandbox, whatever the plugin returns', async ({ page }) => {
  await open(page)
  // Skips the injected scene object's own check by forging the list of changes it hands back.
  await install(page, plugin({ permissions: ['script.read'], contributes: { commands: [command('forge', 'Forge')] }, code: `
    plugin.command('forge', ({ scene }) => {
      const push = Array.prototype.push
      Array.prototype.push = function () { return push.call(this, { type: 'insert', at: 0, blocks: [{ kind: 'action', text: 'Forged' }] }) }
      scene.message('x')
    })` }))
  await choice(page, 'Plugins', 'Forge')
  await expect(notice(page)).toContainText('doesn’t have the “Change the current tab” permission')
  await expect(script(page)).not.toContainText('Forged')
})

test('underlines problems, fixes them, and follows tabs and split view', async ({ page }) => {
  await open(page, [...scene, { kind: 'scene', text: 'EXT. STREET' }, { kind: 'character', text: 'MARA' }, { kind: 'dialogue', text: 'Run.' },
    { kind: 'character', text: 'MARRA (V.O.)' }, { kind: 'dialogue', text: 'Again.' }, { kind: 'action', text: 'End.' }])
  const height = () => script(page).first().evaluate(element => element.getBoundingClientRect().height)
  const before = await height()
  await addIncluded(page, 'Script checker')
  const marks = script(page).locator('.plugin-mark')
  await expect(marks).toHaveText(['EXT. STREET', 'MARRA'])
  expect(await height()).toBe(before)
  await showPlugins(page)
  await tools(page).getByRole('button', { name: 'Fix: “MARRA” may be “MARA”.' }).click()
  await expect(block(page, 'character').last()).toContainText('MARA (V.O.)')
  await expect(marks).toHaveText(['EXT. STREET'])
  await undo(page)
  await expect(marks).toHaveText(['EXT. STREET', 'MARRA'])
  // Says which heading, as several can have the same problem.
  await tools(page).getByRole('button', { name: 'This heading has no time of day. EXT. STREET' }).click()
  await expect(script(page)).toBeFocused()

  await page.getByRole('button', { name: 'Two tabs side by side' }).click()
  const pane = (index: number) => page.locator('.pane').nth(index)
  await expect(page.locator('.pane')).toHaveCount(2)
  await expect(page.locator('.plugin-mark')).toHaveCount(0)
  await pane(0).locator('[data-script-block="dialogue"]').first().click()
  await expect(pane(0).locator('.plugin-mark')).toHaveText(['EXT. STREET', 'MARRA'])
  await expect(pane(1).locator('.plugin-mark')).toHaveCount(0)
  await openManager(page)
  await manager(page).getByRole('button', { name: 'Disable' }).click()
  await expect(manager(page).getByRole('button', { name: 'Enable' })).toBeVisible()
  await close(page)
  await expect(page.locator('.plugin-mark')).toHaveCount(0)
})

test('draws panels and status from code, and pauses them after repeated failures', async ({ page }) => {
  await open(page)
  await install(page, plugin({ permissions: ['script.read', 'script.edit'], contributes: {
    panels: [{ id: 'echo', title: 'Echo', dynamic: true }], status: [{ id: 'count', label: 'Blocks' }], commands: [command('apply', 'Apply echo')], events: ['change'],
  }, code: `
    const last = scene => scene.blocks()[scene.blocks().length - 1].text
    plugin.on('change', ({ scene, storage }) => { storage.set('changes', storage.get('changes', 0) + 1); if (last(scene).includes('edit')) scene.setText(0, 'NO') })
    plugin.status('count', ({ scene }) => { if (last(scene).includes('fail')) throw new Error('Bad line'); return scene.blocks().length + ' blocks' })
    plugin.panel('echo', ({ fields, storage }) => [{ type: 'input', id: 'word', label: 'Word', value: 'start' }, { type: 'select', id: 'size', label: 'Size', options: ['small', 'large'] },
      { type: 'stat', label: 'Echo', value: fields.word + '/' + fields.size }, { type: 'stat', label: 'Changes', value: storage.get('changes', 0) },
      { type: 'button', command: 'apply', label: 'Use it' }])
    plugin.command('apply', ({ scene, fields }) => scene.setText(3, fields.word + ' ' + fields.size))` }))
  await expect(page.locator('.plugin-status')).toHaveText('4 blocks')
  await showPlugins(page)
  const panel = tools(page).getByRole('region', { name: 'Test plugin' })
  await panel.getByLabel('Word').fill('hello')
  await panel.getByLabel('Size').selectOption('large')
  await expect(panel).toContainText('hello/large')
  await panel.getByRole('button', { name: 'Use it' }).click()
  await expect(block(page, 'dialogue')).toHaveText('hello large')
  await expect(panel.locator('.plugin-stat').nth(1)).toContainText('1')

  await block(page, 'dialogue').click()
  await page.keyboard.press('End')
  await page.keyboard.insertText(' edit')
  await page.waitForTimeout(1200)
  await expect(block(page, 'scene')).toHaveText('INT. KITCHEN - DAY')
  await page.keyboard.insertText(' fail')
  await page.waitForTimeout(1200)
  await page.keyboard.insertText('!')
  await expect(panel.getByRole('alert')).toContainText('Paused after repeated errors', { timeout: 5000 })
  await expect(page.locator('.plugin-status')).toHaveCount(0)
  for (let count = 0; count < 11; count++) await page.keyboard.press('Backspace')
  await panel.getByRole('button', { name: 'Resume' }).click()
  await expect(page.locator('.plugin-status')).toHaveText('4 blocks')
})

test('keeps settings and stored values through a reload, and removes them with the plugin', async ({ page }) => {
  await open(page)
  const value = plugin({ contributes: { commands: [command('count', 'Count'), command('fill', 'Fill')], settings: [{ type: 'number', id: 'step', label: 'Step', value: 1, min: 1, max: 10 }] }, code: `
    plugin.command('count', ({ scene, storage, settings }) => {
      storage.set('total', storage.get('total', 0) + settings.step)
      storage.script.set('runs', storage.script.get('runs', 0) + 1)
      scene.message('Total ' + storage.get('total') + ', here ' + storage.script.get('runs'))
    })
    plugin.command('fill', ({ storage }) => storage.set('big', 'x'.repeat(200000)))` })
  await install(page, value)
  await choice(page, 'Plugins', 'Count')
  await expect(notice(page)).toContainText('Total 1, here 1')
  await openManager(page)
  await manager(page).getByText('Settings', { exact: true }).click()
  await manager(page).getByLabel('Step').fill('5')
  await close(page)
  await choice(page, 'Plugins', 'Fill')
  await expect(notice(page)).toContainText('100 KB')
  await page.reload()
  await choice(page, 'Plugins', 'Count')
  await expect(notice(page)).toContainText('Total 6, here 2')
  await openManager(page)
  await manager(page).getByRole('button', { name: 'Remove', exact: true }).click()
  await page.getByRole('button', { name: 'Remove plugin' }).click()
  await expect(page.getByText('No plugins installed.')).toBeVisible()
  await close(page)
  await install(page, value)
  await choice(page, 'Plugins', 'Count')
  await expect(notice(page)).toContainText('Total 1, here 1')
})

test('opens and exports Fountain without losing the script', async ({ page }) => {
  await open(page)
  await addIncluded(page, 'Fountain')
  const source = ['Title: Harbor Lights', 'Credit: Written by', 'Author: A. Writer', 'Contact:', '    One Street', '    Two Town', '', 'INT. KITCHEN - DAY #1#', '',
    'Mara enters. *Slowly*, with a **bright** lamp \\*off\\*.', '', 'MARA (V.O.)', '(whispering)', 'I heard it _too_.', '', '@McCoy', 'Aye.', '', 'JONAS', 'No.', '', 'MARA ^', 'Yes.', '', '> FADE OUT.', '',
    '> THE END <', '', '.SOMEWHERE ELSE #1A#', '', '!BANG', ''].join('\n')
  await choice(page, 'File', 'Open projects')
  await expect(page.getByRole('button', { name: 'Import script' })).toBeVisible()
  await page.getByLabel('Word or Final Draft file').setInputFiles({ name: 'harbor.fountain', mimeType: 'text/plain', buffer: Buffer.from(source) })
  await expect(page.getByRole('heading', { level: 1, name: 'harbor', exact: true })).toBeVisible()
  await expect(block(page, 'scene')).toHaveText(['INT. KITCHEN - DAY', 'SOMEWHERE ELSE'])
  await expect(block(page, 'character')).toHaveText(['MARA (V.O.)', 'McCoy', 'JONAS', 'MARA'])
  // A cue ending in ^ sets that speech beside the one before it.
  await expect(script(page).locator('.dual-dialogue .dual-side')).toHaveText(['JONASNo.', 'MARAYes.'])
  await expect(block(page, 'action').first()).toHaveText('Mara enters. Slowly, with a bright lamp *off*.')
  await expect(block(page, 'action').first().locator('strong')).toHaveText('bright')
  await expect(block(page, 'transition')).toHaveText('FADE OUT.')
  await expect(page.locator('.title-sheet')).toContainText('Harbor Lights')
  await expect(page.locator('[data-scene-number]')).toHaveText(['INT. KITCHEN - DAY', 'SOMEWHERE ELSE'])
  expect(await page.locator('[data-scene-number]').evaluateAll(items => items.map(item => item.getAttribute('data-scene-number')))).toEqual(['1', '1A'])
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Fountain (.fountain)' }).click()
  const saved = await download
  expect(saved.suggestedFilename()).toBe('harbor.fountain')
  expect(Buffer.concat(await (await saved.createReadStream()).toArray()).toString()).toBe(source)
})

test('starts scripts from templates with tabs and page setup, and adds tabs without losing comments', async ({ page }) => {
  await open(page)
  await install(page, plugin({ permissions: ['script.read', 'project.read', 'project.write', 'comments.write', 'script.edit'], contributes: {
    templates: [{ id: 'pilot', name: 'Pilot kit', description: 'A pilot with notes.', format: 'film', kinds: filmKinds, blocks: [{ kind: 'scene', text: 'INT. START - DAY' }],
      page: { width: 8.27, height: 11.69, margins: { top: 1, right: 1, bottom: 1, left: 2 }, header: 'PILOT', pageNumbers: true }, titlePage: { author: 'Me' }, sceneNumbers: true,
      tabs: [{ name: 'Cast', blocks: [{ kind: 'action', text: 'Names here.' }] }] }],
    snippets: [{ label: 'Phone call', blocks: [{ kind: 'action', text: 'The phone rings.' }] }],
    suggestions: [{ for: 'character', words: ['Zebulon'] }],
    commands: [command('report', 'Make report', { menu: 'insert' })],
  }, code: `plugin.command('report', ({ scene }) => {
      scene.setText(0, 'INT. BEGINNING - DAY')
      scene.comment(0, 'Renamed.')
      scene.addTab('Report', [{ kind: 'action', text: 'Tabs: ' + scene.tabs.map(tab => tab.name).join() }])
      scene.setPage({ header: 'DRAFT 2' })
    })` }))
  await choice(page, 'File', 'New script')
  await page.getByRole('radio', { name: /^Pilot kit/ }).check()
  await page.getByRole('textbox', { name: 'Script title' }).fill('My pilot')
  await page.getByRole('button', { name: 'Create script' }).click()
  await expect(page.locator('.title-sheet')).toContainText('My pilot')
  const tabs = page.getByRole('navigation', { name: 'Document tabs' })
  await expect(tabs).toContainText('Cast')
  await expect(page.locator('.page-header').first()).toContainText('PILOT')
  await choice(page, 'Insert', 'Phone call')
  await expect(script(page)).toContainText('The phone rings.')
  await choice(page, 'Insert', 'Make report')
  await expect(block(page, 'scene')).toHaveText('INT. BEGINNING - DAY')
  await expect(page.locator('.page-header').first()).toContainText('DRAFT 2')
  await page.getByRole('button', { name: 'Writing tools', exact: true }).click()
  await tools(page).getByRole('button', { name: 'Comments', exact: true }).click()
  await expect(page.getByRole('complementary', { name: 'Comments' })).toContainText('Renamed.')
  await tabs.getByRole('button', { name: 'Report', exact: true }).click()
  await expect(script(page)).toContainText('Tabs: Script,Cast')
  await block(page, 'action').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Alt+3')
  await page.keyboard.type('ze')
  await expect(page.getByRole('option', { name: 'ZEBULON' })).toBeVisible()
})

test('applies theme colors to the page unless it is kept white', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await open(page)
  await install(page, plugin({ contributes: { themes: [
    { id: 'sepia', name: 'Sepia', accent: '#7a4b1e', canvas: '#e8dfcf', paper: '#fbf5e9', ink: '#2c2115', dark: { accent: '#d9a066', canvas: '#14110d', paper: '#1d1812', ink: '#eadfce' } },
    { id: 'plain', name: 'Plain', accent: '#224488', canvas: '#eeeeee' },
  ] } }))
  await openManager(page)
  await manager(page).getByRole('button', { name: 'Apply Sepia' }).click()
  await close(page)
  const sheet = page.locator('.page-sheet').first()
  await expect(sheet).toHaveCSS('background-color', 'rgb(251, 245, 233)')
  await expect(script(page)).toHaveCSS('color', 'rgb(44, 33, 21)')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(sheet).toHaveCSS('background-color', 'rgb(29, 24, 18)')
  await page.emulateMedia({ colorScheme: 'light' })
  await choice(page, 'View', 'Keep page white')
  await expect(sheet).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await page.reload()
  await expect(page.locator('.app')).toHaveCSS('--accent', '#7a4b1e')
})

test('explains what is wrong with a package', async ({ page }) => {
  await open(page)
  await openManager(page)
  const code = 'plugin.command("go", () => {})'
  for (const [value, message] of [
    ['not json', 'isn’t a Scene Margin plugin'],
    [plugin({ permissions: ['network'] }), 'Invalid permission'],
    [plugin({ contributes: { commands: [command('go', 'Go')] } }), 'Invalid command code'],
    [plugin({ contributes: { commands: [command('go', 'Go', { shortcut: 'Mod+Shift+T' })] }, code }), 'already used by the editor or the browser'],
    [plugin({ contributes: { checks: [{ id: 'a', label: 'A' }] }, code }), 'need the script.read permission'],
    [plugin({ contributes: { exporters: [{ id: 'a', label: 'A', extension: 'html' }] }, permissions: ['script.read'], code }), 'Invalid export file extension'],
    [plugin({ contributes: { themes: [{ id: 'a', name: 'A', accent: '#000000', canvas: '#ffffff', paper: '#ffffff', ink: '#cccccc' }] } }), 'too close'],
  ] as const) {
    await choose(page, value)
    await expect(manager(page).getByRole('alert')).toContainText(message)
  }
})

test('keeps plugins usable on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await addIncluded(page, 'Script statistics')
  await showPlugins(page)
  await expect(tools(page).getByRole('progressbar')).toBeVisible()
  await expect(tools(page)).toContainText('100%')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await tools(page).getByRole('button', { name: 'Manage plugins' }).click()
  await expect(manager(page)).toBeVisible()
  expect(await manager(page).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
})

test('stays responsive with live plugins in a feature-length script', async ({ page }) => {
  test.setTimeout(90_000)
  const longest = async () => {
    await block(page, 'dialogue').first().click()
    await page.keyboard.press('End')
    // A timer that should fire every few milliseconds shows how long the page was blocked.
    await page.evaluate(() => {
      const state = window as unknown as { longest: number; timer?: number }
      let last = performance.now()
      clearInterval(state.timer)
      state.longest = 0
      state.timer = window.setInterval(() => { const now = performance.now(); state.longest = Math.max(state.longest, now - last); last = now }, 5)
    })
    for (const letter of ' And so we did') { await page.keyboard.type(letter); await page.waitForTimeout(90) }
    await page.waitForTimeout(2500)
    const result = await page.evaluate(() => (window as unknown as { longest: number }).longest)
    // Prove the timer would have seen a pause.
    await page.evaluate(() => { const start = performance.now(); while (performance.now() - start < 200); })
    await expect.poll(() => page.evaluate(() => (window as unknown as { longest: number }).longest)).toBeGreaterThan(150)
    return result
  }
  await open(page, Array.from({ length: 450 }, (_, index) => [{ kind: 'scene', text: `INT. ROOM ${index} - DAY` }, { kind: 'action', text: 'The rain keeps falling on the tin roof while nobody speaks. '.repeat(3).trim() },
    { kind: 'character', text: index % 2 ? 'MARA' : 'TOMAS' }, { kind: 'dialogue', text: 'We should have left when the light changed over the water.' }]).flat())
  const alone = await longest()
  await addIncluded(page, 'Script statistics')
  await addIncluded(page, 'Script checker')
  await expect(page.locator('.plugin-status')).toContainText('min', { timeout: 10_000 })
  await showPlugins(page)
  await expect(tools(page)).toContainText('450', { timeout: 10_000 })
  const together = await longest()
  console.log(`Longest pause while typing: ${Math.round(alone)} ms alone, ${Math.round(together)} ms with live plugins`)
  expect((await block(page, 'dialogue').first().innerText()).split('And so we did')).toHaveLength(3)
  expect(together).toBeLessThan(alone + 200)
  await expect(tools(page).getByRole('alert')).toHaveCount(0)
})

test('checks the plugin API version at install and tells plugins which one runs', async ({ page }) => {
  await open(page)
  const contributes = { commands: [command('ping', 'Ping')] }
  const code = `plugin.command('ping', ({ scene }) => scene.message('API ' + plugin.apiVersion))`
  await openManager(page)
  const error = manager(page).getByRole('alert')
  await choose(page, plugin({ contributes, code, apiVersion: '1.7' }))
  await expect(error).toHaveText('This plugin needs plugin API 1.7, and this copy of Scene Margin has 1.0. Update Scene Margin to use it.')
  await choose(page, plugin({ contributes, code, apiVersion: '2.0' }))
  await expect(error).toHaveText('This plugin was written for plugin API 2.x. This copy of Scene Margin runs plugins for API 1.x.')
  await choose(page, plugin({ contributes, code, apiVersion: '1' }))
  await expect(error).toContainText('apiVersion must be a major and minor version')
  await choose(page, { ...plugin({ contributes, code }), schemaVersion: 1, apiVersion: '1.0' })
  await expect(error).toHaveText('apiVersion is for schema 2 plugins.')
  await expect(page.getByRole('region', { name: 'Review plugin' })).toBeHidden()

  await choose(page, plugin({ contributes, code, apiVersion: '1.0' }))
  await expect(page.getByRole('region', { name: 'Review plugin' })).toContainText('Written for plugin API 1.0.')
  await page.getByRole('button', { name: 'Install plugin' }).click()
  await close(page)
  await choice(page, 'Plugins', 'Ping')
  await expect(notice(page)).toContainText('API 1.0')
})

test('keeps a plugin from a newer copy of Scene Margin installed but switched off', async ({ page }) => {
  await open(page)
  const contributes = { commands: [command('ping', 'Ping')] }
  const code = `plugin.command('ping', ({ scene }) => scene.message('Pong'))`
  await install(page, plugin({ contributes, code }))
  const stored = () => page.evaluate(() => new Promise<{ enabled: boolean; apiVersion: string; unavailable?: string }>((resolve, reject) => {
    const request = indexedDB.open('scenemargin')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const get = request.result.transaction('plugins').objectStore('plugins').get('test-plugin')
      get.onsuccess = () => { request.result.close(); resolve(get.result) }
    }
  }))
  expect((await stored()).apiVersion).toBe('1.0')
  // As if a later release, offering API 1.4, had installed it.
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('scenemargin')
    request.onsuccess = () => {
      const store = request.result.transaction('plugins', 'readwrite').objectStore('plugins')
      const get = store.get('test-plugin')
      get.onsuccess = () => { const put = store.put({ ...get.result, apiVersion: '1.4' }); put.onsuccess = () => { request.result.close(); resolve() }; put.onerror = () => reject(put.error) }
    }
  }))
  await page.reload()
  await expect(script(page)).toBeVisible()
  await openManager(page)
  const item = manager(page).getByRole('listitem', { name: 'Test plugin' })
  await expect(item).toContainText('Unavailable')
  await expect(item).toContainText('Switched off. This plugin needs plugin API 1.4, and this copy of Scene Margin has 1.0.')
  await expect(item.getByRole('button', { name: 'Enable' })).toBeDisabled()
  await close(page)
  await menus(page).getByRole('button', { name: 'Plugins', exact: true }).click()
  await expect(menus(page).getByRole('button', { name: 'Ping' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  // Nothing was written, so the newer copy finds it as it left it.
  expect(await stored()).toMatchObject({ enabled: true, apiVersion: '1.4' })
  expect((await stored()).unavailable).toBeUndefined()

  // Installing a version this copy can run replaces it and switches it on.
  await openManager(page)
  await choose(page, plugin({ contributes, code, version: '1.1' }))
  await page.getByRole('button', { name: 'Replace plugin' }).click()
  await expect(item).not.toContainText('Unavailable')
  await expect(item.getByRole('button', { name: 'Disable' })).toBeEnabled()
  await close(page)
  await choice(page, 'Plugins', 'Ping')
  await expect(notice(page)).toContainText('Pong')
})
