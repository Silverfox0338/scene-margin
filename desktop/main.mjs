// Copyright (c) 2026 Silverfox0338. Source-available under the Scene Margin License: see LICENSE.
// Scene Margin's desktop app. Scripts are files in a folder the writer chooses. In local server mode the bundled
// server also runs, privately, for version history, the trash and daily snapshots.
import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, shell, utilityProcess } from 'electron'
import { randomBytes } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { ScriptFolder } from './scripts.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = app.isPackaged ? process.resourcesPath : resolve(here, '..')
const site = join(root, app.isPackaged ? 'site' : 'dist')
const serverEntry = join(root, 'server', 'server.mjs')
const scheme = 'scenemargin'
const origin = `${scheme}://app`
const serverFolderName = 'Scene Margin server'
const modes = { offline: 'Offline (recommended)', server: 'Local server' }
const appId = 'io.github.silverfox0338.scenemargin'
const icon = join(here, '..', 'build', 'icon.png')

// Tests run the app with their own settings folder, mode and scripts folder.
if (process.env.SCENEMARGIN_DESKTOP_USER_DATA) app.setPath('userData', resolve(process.env.SCENEMARGIN_DESKTOP_USER_DATA))
protocol.registerSchemesAsPrivileged([{ scheme, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }])

const primary = app.requestSingleInstanceLock()
if (!primary) app.quit()

/* Settings */
const settingsFile = () => join(app.getPath('userData'), 'desktop.json')
function readSettings() {
  let saved = {}
  try { saved = JSON.parse(readFileSync(settingsFile(), 'utf8')) } catch { /* first launch */ }
  const mode = process.env.SCENEMARGIN_DESKTOP_MODE ?? saved.mode
  const folder = process.env.SCENEMARGIN_DESKTOP_FOLDER ?? saved.folder
  return { ...saved, mode: mode in modes ? mode : undefined, folder: typeof folder === 'string' ? resolve(folder) : undefined }
}
function saveSettings(changes) {
  settings = { ...settings, ...changes }
  mkdirSync(app.getPath('userData'), { recursive: true })
  writeFileSync(settingsFile(), JSON.stringify(settings, null, 2))
}
let settings = {}

/* First launch */
const defaultFolder = () => join(app.getPath('documents'), 'Scene Margin')

async function chooseMode() {
  const { response } = await dialog.showMessageBox({
    type: 'question', title: 'Scene Margin', buttons: [modes.offline, modes.server], defaultId: 0, cancelId: 0, noLink: true,
    message: 'How do you want to run Scene Margin?',
    detail: 'Either way, every script is saved as a file on this computer.\n\n'
      + 'Offline is best when you write on your own. Nothing else runs in the background.\n\n'
      + 'Local server also keeps version history, a 30-day trash and daily snapshots of every script.\n\n'
      + 'You can change this later in the File menu.',
  })
  return response === 1 ? 'server' : 'offline'
}

async function pickFolder(title, defaultPath) {
  const { canceled, filePaths } = await dialog.showOpenDialog({ title, defaultPath, buttonLabel: 'Use this folder', properties: ['openDirectory', 'createDirectory', 'promptToCreate'] })
  return canceled ? undefined : filePaths[0]
}

async function chooseFolder() {
  const suggested = defaultFolder()
  for (;;) {
    const { response } = await dialog.showMessageBox({
      type: 'question', title: 'Scene Margin', buttons: ['Use this folder', 'Choose another folder…'], defaultId: 0, cancelId: 0, noLink: true,
      message: 'Where should your scripts be saved?',
      detail: `Scripts will be saved in:\n${suggested}\n\nYou can choose a folder anywhere, including an external drive. You can move them later from the File menu.`,
    })
    if (response === 0) return suggested
    const picked = await pickFolder('Choose where to save your scripts', suggested)
    if (picked) return picked
  }
}

/** Creates the folder if it can be created. A missing external drive is the usual reason it can't. */
function reachable(folder) {
  try { mkdirSync(folder, { recursive: true }); return statSync(folder).isDirectory() } catch { return false }
}

async function ensureFolder() {
  while (!reachable(settings.folder)) {
    const { response } = await dialog.showMessageBox({
      type: 'warning', title: 'Scene Margin', buttons: ['Try again', 'Choose another folder…', 'Quit'], defaultId: 0, cancelId: 2, noLink: true,
      message: 'Your scripts folder can’t be reached.',
      detail: `${settings.folder}\n\nIf it’s on an external drive, plug the drive in and try again.`,
    })
    if (response === 2) return false
    if (response === 1) {
      const picked = await pickFolder('Choose where to save your scripts', defaultFolder())
      if (picked) saveSettings({ folder: picked })
    }
  }
  return true
}

/* Scripts */
let scripts
const fromApp = event => event.senderFrame?.url.startsWith(`${origin}/`)
const answer = promise => promise.then(value => ({ value }), error => ({ error: error?.message ?? 'Scripts folder failed.' }))

ipcMain.on('desktop:info', event => { event.returnValue = fromApp(event) ? { mode: settings.mode, folder: settings.folder } : {} })
ipcMain.handle('desktop:set-mode', (event, mode) => {
  if (!fromApp(event) || !(mode in modes)) return { error: 'Not allowed.' }
  if (mode !== settings.mode) { saveSettings({ mode }); restart() }
  return {}
})
ipcMain.handle('desktop:show-folder', async event => {
  if (!fromApp(event)) return { error: 'Not allowed.' }
  const problem = await shell.openPath(settings.folder)
  return problem ? { error: problem } : {}
})
ipcMain.handle('desktop:save-pdf', (event, name) => fromApp(event) ? answer(savePdf(event.sender, name)) : { error: 'Not allowed.' })
ipcMain.handle('desktop:change-folder', event => fromApp(event) ? answer(changeFolder()) : { error: 'Not allowed.' })
ipcMain.handle('drafts:read', event => fromApp(event) ? answer(scripts.read()) : { error: 'Not allowed.' })
ipcMain.handle('drafts:write', (event, id, expected, draft) => fromApp(event) ? answer(scripts.write(id, expected, draft)) : { error: 'Not allowed.' })

/** A deleted script goes to the computer's own trash, where it can still be recovered. */
async function discard(path) {
  try { await shell.trashItem(path) } catch { const { rm } = await import('node:fs/promises'); await rm(path, { force: true }) }
}

/* Local server */
const serverToken = randomBytes(32).toString('base64url')
let server
let quitting = false

function startServer() {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('SCENEMARGIN_')))
  Object.assign(env, {
    SCENEMARGIN_SITE: site, SCENEMARGIN_DATA: join(settings.folder, serverFolderName),
    SCENEMARGIN_HOST: '127.0.0.1', SCENEMARGIN_PORT: '0', SCENEMARGIN_DESKTOP_TOKEN: serverToken,
  })
  const child = utilityProcess.fork(serverEntry, [], { env, stdio: 'pipe', serviceName: 'Scene Margin server' })
  const entry = { child, port: undefined }
  let output = ''
  const keep = chunk => { output = (output + chunk).slice(-4000); process.stdout.write(`[server] ${chunk}`) }
  child.stdout?.on('data', keep)
  child.stderr?.on('data', keep)
  return new Promise((resolveStart, rejectStart) => {
    const timer = setTimeout(() => { child.kill(); rejectStart(new Error('The local server took too long to start.')) }, 20_000)
    child.on('message', message => {
      if (message?.listening) { clearTimeout(timer); entry.port = message.listening; server = entry; resolveStart(entry) }
    })
    child.on('exit', code => {
      clearTimeout(timer)
      if (!entry.port) { rejectStart(new Error(output.trim() || `The local server stopped (code ${code}).`)); return }
      if (server === entry) server = undefined
      if (!quitting) void serverStopped(output)
    })
  })
}

async function serverStopped(output) {
  const { response } = await dialog.showMessageBox(window ?? undefined, {
    type: 'warning', title: 'Scene Margin', buttons: ['Restart the server', 'Keep writing'], defaultId: 0, cancelId: 1, noLink: true,
    message: 'The local server stopped.',
    detail: `Your scripts are still saved in your scripts folder, so you can keep writing. Version history and the trash are unavailable until the server runs again.\n\n${output.trim().split('\n').slice(-3).join('\n')}`,
  })
  if (response === 0) startServer().catch(error => dialog.showErrorBox('The local server could not start', error.message))
}

function stopServer() {
  const current = server
  if (!current) return Promise.resolve()
  server = undefined
  return new Promise(done => {
    const timer = setTimeout(() => { current.child.kill(); done() }, 5000)
    current.child.once('exit', () => { clearTimeout(timer); done() })
    current.child.postMessage('stop')
  })
}

/* The app's own address: site files, and /api passed on to the local server */
function siteResponse(pathname) {
  let name
  try { name = decodeURIComponent(pathname) } catch { return new Response('Not found', { status: 404 }) }
  if (name.includes('\0') || name.split('/').some(part => part.startsWith('.'))) return new Response('Not found', { status: 404 })
  let file = resolve(site, `.${name.endsWith('/') ? `${name}index.html` : name}`)
  if (!file.startsWith(site + sep)) return new Response('Not found', { status: 404 })
  if (!existsSync(file) || !statSync(file).isFile()) {
    if (extname(file)) return new Response('Not found', { status: 404 })
    file = join(site, 'index.html')
  }
  return net.fetch(pathToFileURL(file).toString())
}

async function apiResponse(request, url) {
  if (!server?.port) {
    const error = settings.mode === 'server' ? 'The local server isn’t running.' : 'Offline mode has no server.'
    return Response.json({ error }, { status: settings.mode === 'server' ? 502 : 404 })
  }
  const headers = { 'X-SceneMargin-Desktop': serverToken }
  const type = request.headers.get('content-type')
  if (type) headers['Content-Type'] = type
  const body = ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer()
  try {
    const reply = await fetch(`http://127.0.0.1:${server.port}${url.pathname}${url.search}`, { method: request.method, headers, body, signal: AbortSignal.timeout(30_000) })
    return new Response(await reply.arrayBuffer(), { status: reply.status, headers: { 'Content-Type': reply.headers.get('content-type') ?? 'application/json' } })
  } catch {
    return Response.json({ error: 'The local server can’t be reached.' }, { status: 502 })
  }
}

function serveApp() {
  protocol.handle(scheme, request => {
    const url = new URL(request.url)
    if (url.host !== 'app') return new Response('Not found', { status: 404 })
    if (url.pathname.startsWith('/api/')) return apiResponse(request, url)
    return siteResponse(url.pathname)
  })
}

/* Window */
let window

function openWindow() {
  const bounds = settings.window ?? {}
  window = new BrowserWindow({
    width: bounds.width ?? 1320, height: bounds.height ?? 880, x: bounds.x, y: bounds.y, minWidth: 720, minHeight: 480,
    show: false, title: 'Scene Margin', backgroundColor: '#f6f4ef',
    // Packaged Windows and macOS builds also carry the icon in the program itself. This one shows in the title bar and taskbar, and when run from the source.
    ...(existsSync(icon) ? { icon } : {}),
    webPreferences: { preload: join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  })
  if (bounds.maximized) window.maximize()
  window.once('ready-to-show', () => window.show())
  window.on('close', () => {
    saveSettings({ window: { ...window.getNormalBounds(), maximized: window.isMaximized() } })
  })
  window.on('closed', () => { window = undefined })
  window.webContents.on('context-menu', (_event, params) => showContextMenu(window, params))
  window.webContents.on('before-input-event', (event, input) => { if (shortcut(window, input)) event.preventDefault() })
  void window.loadURL(`${origin}/`)
}

/** Saves what the page would print as a PDF, at the paper size and margins the script sets. */
async function savePdf(contents, name) {
  const base = (typeof name === 'string' ? name : '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/[. ]+$/, '').slice(0, 100) || 'Script'
  const window = BrowserWindow.fromWebContents(contents)
  const choice = await dialog.showSaveDialog(window, {
    title: 'Save as PDF', defaultPath: join(lastPdfFolder ?? app.getPath('documents'), `${base}.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }],
  })
  if (choice.canceled || !choice.filePath) return false
  const pdf = await contents.printToPDF({ preferCSSPageSize: true, printBackground: true, generateDocumentOutline: true })
  await writeFile(choice.filePath, pdf)
  lastPdfFolder = dirname(choice.filePath)
  return true
}
let lastPdfFolder

/** Spelling suggestions and the usual editing commands, which a browser gives on its own but Electron leaves to the app. */
function showContextMenu(target, params) {
  const items = []
  if (params.misspelledWord) {
    for (const suggestion of params.dictionarySuggestions.slice(0, 6)) items.push({ label: suggestion, click: () => target.webContents.replaceMisspelling(suggestion) })
    if (!params.dictionarySuggestions.length) items.push({ label: 'No suggestions', enabled: false })
    // Into the script's own list, which travels with it in backups and to other computers.
    items.push({ label: 'Add to dictionary', click: () => target.webContents.send('spelling:add', params.misspelledWord) }, { type: 'separator' })
  }
  if (params.isEditable) items.push({ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { type: 'separator' }, { role: 'selectAll' })
  else if (params.selectionText.trim()) items.push({ role: 'copy' })
  if (params.linkURL && /^https?:/.test(params.linkURL)) items.push({ type: 'separator' }, { label: 'Open link in browser', click: () => shell.openExternal(params.linkURL) })
  if (items.length) Menu.buildFromTemplate(items).popup({ window: target })
}

/** Windows and Linux have no menu bar, so the shortcuts it gave are handled here. macOS keeps its menu. */
function shortcut(target, input) {
  if (process.platform === 'darwin' || input.type !== 'keyDown') return false
  const contents = target.webContents
  const key = input.key.toLowerCase()
  if (input.control && !input.alt && !input.shift && (key === '=' || key === '+')) contents.setZoomLevel(contents.getZoomLevel() + 0.5)
  else if (input.control && !input.alt && input.shift && key === '+') contents.setZoomLevel(contents.getZoomLevel() + 0.5)
  else if (input.control && !input.alt && key === '-') contents.setZoomLevel(contents.getZoomLevel() - 0.5)
  else if (input.control && !input.alt && key === '0') contents.setZoomLevel(0)
  else if (key === 'f11' && !input.control && !input.alt) target.setFullScreen(!target.isFullScreen())
  else if (!app.isPackaged && (key === 'f12' || (input.control && input.shift && key === 'i'))) contents.toggleDevTools()
  else return false
  return true
}

/** Pages of the app stay in the app. Web links open in the writer's own browser. */
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event, url) => {
    if (url.startsWith(`${origin}/`)) return
    event.preventDefault()
    if (/^https?:/.test(url)) void shell.openExternal(url)
  })
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`${origin}/`)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true } }
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  contents.on('will-attach-webview', event => event.preventDefault())
})

/* Menu */
function restart() {
  app.relaunch()
  app.quit()
}

async function switchModeFromMenu(mode) {
  if (mode === settings.mode) return
  const { response } = await dialog.showMessageBox(window, {
    type: 'question', title: 'Scene Margin', buttons: [`Restart in ${modes[mode]} mode`, 'Cancel'], defaultId: 0, cancelId: 1, noLink: true,
    message: `Switch to ${modes[mode]} mode?`,
    detail: mode === 'server'
      ? 'Scene Margin will restart and run its server in the background. Your scripts stay in the same folder, and the server adds version history, a 30-day trash and daily snapshots.'
      : 'Scene Margin will restart without its server. Your scripts stay in the same folder. Version history and the trash stay in the server folder until you switch back.',
  })
  if (response === 0) { saveSettings({ mode }); restart() }
}

/** Returns whether the app is restarting with the new folder. */
async function changeFolder() {
  const picked = await pickFolder('Choose a new scripts folder', settings.folder)
  if (!picked || resolve(picked) === settings.folder) return false
  const { response } = await dialog.showMessageBox(window, {
    type: 'question', title: 'Scene Margin', buttons: ['Copy my scripts there', 'Just switch to it', 'Cancel'], defaultId: 0, cancelId: 2, noLink: true,
    message: 'Use this folder for your scripts?',
    detail: `${picked}\n\nCopy your scripts there to keep working on them. Just switch to it to open the scripts already in that folder, such as on an external drive you used before.\n\nThe current folder isn’t changed or deleted:\n${settings.folder}`,
  })
  if (response === 2) return false
  if (response === 0) {
    await stopServer()
    try {
      mkdirSync(picked, { recursive: true })
      for (const name of readdirSync(settings.folder)) {
        if (name.endsWith('.scenemargin.json') || name === serverFolderName) cpSync(join(settings.folder, name), join(picked, name), { recursive: true, force: false, errorOnExist: false })
      }
    } catch (error) {
      dialog.showErrorBox('Your scripts could not be copied', `${error.message}\n\nScene Margin will keep using the current folder.`)
      restart()
      return true
    }
  }
  saveSettings({ folder: resolve(picked) })
  restart()
  return true
}

/** Windows and Linux get no menu bar: the app's own Storage dialog has its settings. macOS always shows a menu, so it keeps a short one. */
function buildMenu() {
  if (process.platform !== 'darwin') { Menu.setApplicationMenu(null); return }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    {
      label: 'File',
      submenu: [
        { label: 'Mode', submenu: Object.entries(modes).map(([mode, label]) => ({ label, type: 'radio', checked: settings.mode === mode, click: () => void switchModeFromMenu(mode).then(buildMenu) })) },
        { type: 'separator' },
        { label: 'Show scripts folder', click: () => void shell.openPath(settings.folder) },
        { label: 'Change scripts folder…', click: () => void changeFolder() },
        { type: 'separator' },
        { role: 'close' },
      ],
    },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }])] },
    { role: 'windowMenu' },
  ]))
}

/* Start and stop */
app.on('second-instance', () => {
  if (!window) return
  if (window.isMinimized()) window.restore()
  window.focus()
})

app.on('window-all-closed', () => app.quit())

app.on('before-quit', event => {
  quitting = true
  if (!server) return
  event.preventDefault()
  void stopServer().then(() => app.quit())
})

if (process.platform === 'win32') app.setAppUserModelId(appId)

app.whenReady().then(async () => {
  if (!primary) return
  settings = readSettings()
  if (!settings.mode) saveSettings({ mode: await chooseMode() })
  if (!settings.folder) saveSettings({ folder: resolve(await chooseFolder()) })
  if (!await ensureFolder()) { app.quit(); return }
  scripts = new ScriptFolder(settings.folder, discard)
  serveApp()
  if (settings.mode === 'server') {
    try { await startServer() } catch (error) {
      const { response } = await dialog.showMessageBox({
        type: 'error', title: 'Scene Margin', buttons: ['Write offline this time', 'Quit'], defaultId: 0, cancelId: 1, noLink: true,
        message: 'The local server could not start.',
        detail: `${error.message}\n\nYou can still write offline. Your scripts are saved in the same folder either way.`,
      })
      if (response === 1) { app.quit(); return }
    }
  }
  buildMenu()
  openWindow()
})
