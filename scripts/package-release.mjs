// Packs a built site and the server into release/scene-margin-VERSION.zip, ready to unzip and run.
// Usage: npm run build && npm run package
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { zipSync } from 'fflate'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
if (!existsSync('dist/index.html')) {
  console.error('Run npm run build first.')
  process.exit(1)
}

const top = `scene-margin-${version}`
const files = {}
const add = (path, data) => { files[`${top}/${path}`] = [data, { mtime: new Date('2026-01-01T00:00:00Z') }] }

function addFolder(folder, under) {
  for (const name of readdirSync(folder).sort()) {
    const path = join(folder, name)
    if (statSync(path).isDirectory()) addFolder(path, under)
    else add(`${under}/${relative('dist', path).replace(/\\/g, '/')}`, readFileSync(path))
  }
}

addFolder('dist', 'site')
add('server.mjs', readFileSync('server/server.mjs'))
for (const file of ['LICENSE', 'LICENSE-PLUGIN-API', 'THIRD_PARTY_NOTICES.txt']) add(file, readFileSync(file))
add('START.txt', new TextEncoder().encode(`Scene Margin ${version}
Scene Margin by Silverfox0338. Source-available under the Scene Margin License (see LICENSE).

Platforms
  Scene Margin is Windows-focused: tested on Windows in Edge and Chromium.
  The server runs anywhere Node 24 does. A Windows desktop app is on the Releases page.

Run it
  You need Node 24 or later. Nothing else needs installing.
  In this folder, run:

    node server.mjs

  Then open http://127.0.0.1:8787/ and choose a passphrase straight away.
  Whoever visits first sets it.

  Scripts are stored in the data folder next to server.mjs. Back it up.

Options
  --host ADDRESS --port PORT     Where to listen. The default is 127.0.0.1:8787.
  --tls-cert FILE --tls-key FILE Serve HTTPS with your own certificate.
  --behind-proxy                 When Caddy or nginx handles HTTPS in front.
  --allow-host NAME              Answer requests for your own domain name.
  --backup-dir FOLDER            Copy daily snapshots to another drive.

  node server.mjs reset-passphrase clears a forgotten passphrase.

The README at https://github.com/Silverfox0338/scene-margin explains each option.
`))

mkdirSync('release', { recursive: true })
const output = join('release', `${top}.zip`)
writeFileSync(output, zipSync(files, { level: 9 }))
console.log(`Wrote ${output} with ${Object.keys(files).length} files.`)
