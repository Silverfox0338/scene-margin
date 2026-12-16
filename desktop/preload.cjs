// Copyright (c) 2026 Silverfox0338. Source-available under the Scene Margin License: see LICENSE.
// Gives the page the few desktop abilities it needs. Runs sandboxed, so it only forwards messages to the main process.
const { contextBridge, ipcRenderer } = require('electron')

/** Main-process answers carry { error } instead of throwing, so the message reaches the page without Electron's prefix. */
async function ask(channel, ...args) {
  const answer = await ipcRenderer.invoke(channel, ...args)
  if (answer && typeof answer === 'object' && 'error' in answer) throw new Error(answer.error)
  return answer?.value
}

const { mode, folder } = ipcRenderer.sendSync('desktop:info')

contextBridge.exposeInMainWorld('sceneMarginDesktop', {
  mode,
  folder,
  setMode: next => ask('desktop:set-mode', next),
  showFolder: () => ask('desktop:show-folder'),
  /** Opens a folder picker. Resolves true when the app is restarting with the new folder. */
  changeFolder: () => ask('desktop:change-folder'),
  readDrafts: () => ask('drafts:read'),
  writeDraft: (id, expected, draft) => ask('drafts:write', id, expected, draft),
  /** Asks where to save, then saves the page as printed. Resolves false when cancelled. */
  savePdf: name => ask('desktop:save-pdf', name),
  /** Calls back with each word chosen from "Add to dictionary" in the right-click menu. Returns a function that stops it. */
  onAddWord: callback => {
    const listener = (_event, word) => { if (typeof word === 'string') callback(word) }
    ipcRenderer.on('spelling:add', listener)
    return () => { ipcRenderer.removeListener('spelling:add', listener) }
  },
})
