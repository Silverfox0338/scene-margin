// Packs a plugin folder (plugin.json and main.js) into one .scenemargin-plugin.json file.
// Usage: node scripts/pack-plugin.mjs FOLDER [OUTPUT_FOLDER]
//        node scripts/pack-plugin.mjs --included    (rebuilds public/plugins from plugins/)
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

function pack(folder, output) {
  const manifest = JSON.parse(readFileSync(join(folder, 'plugin.json'), 'utf8'))
  if (!/^[a-z][a-z0-9-]*$/.test(manifest.id ?? '')) throw new Error(`${folder}: plugin.json needs an id of lowercase letters, numbers and hyphens.`)
  if (manifest.schemaVersion === 2 && manifest.apiVersion === undefined) console.warn(`${folder}: plugin.json has no apiVersion, so Scene Margin treats it as plugin API 1.0.`)
  const main = join(folder, 'main.js')
  if (existsSync(main)) {
    manifest.code = readFileSync(main, 'utf8').replace(/\r\n/g, '\n')
    try { new Function(manifest.code) } catch (error) { throw new Error(`${main}: ${error.message}`) }
  }
  const file = `${manifest.id}.scenemargin-plugin.json`
  writeFileSync(join(output, file), `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(`Packed ${file}`)
  return { id: manifest.id, file, name: manifest.name, description: manifest.description }
}

const [folder, output = '.'] = process.argv.slice(2)
try {
  if (folder === '--included') {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
    const target = join(root, 'public', 'plugins')
    const index = readdirSync(join(root, 'plugins')).sort().map(name => pack(join(root, 'plugins', name), target))
    writeFileSync(join(target, 'index.json'), `${JSON.stringify(index, null, 2)}\n`)
  } else if (folder) pack(resolve(folder), resolve(output))
  else throw new Error('Give the folder that holds plugin.json and main.js.')
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
