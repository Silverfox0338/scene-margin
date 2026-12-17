import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** License files every build ships, by the name the site serves them under. */
const legal = { 'LICENSE.txt': 'LICENSE', 'LICENSE-PLUGIN-API.txt': 'LICENSE-PLUGIN-API', 'THIRD_PARTY_NOTICES.txt': 'THIRD_PARTY_NOTICES.txt' }

function licenses(): Plugin {
  return {
    name: 'scenemargin-licenses',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const source = legal[request.url?.replace(/^\//, '').split('?')[0] as keyof typeof legal]
        if (!source) return next()
        response.setHeader('Content-Type', 'text/plain; charset=utf-8')
        response.end(readFileSync(source))
      })
    },
    generateBundle() {
      for (const [fileName, source] of Object.entries(legal)) this.emitFile({ type: 'asset', fileName, source: readFileSync(source) })
    },
  }
}

/** Writes sw.js, the service worker, with a list of every file the build made so it can store them all. */
function serviceWorker(): Plugin {
  let outDir = 'dist'
  return {
    name: 'scenemargin-service-worker',
    apply: 'build',
    configResolved(config) { outDir = config.build.outDir },
    closeBundle() {
      const all = (folder: string): string[] => readdirSync(folder, { withFileTypes: true })
        .flatMap(entry => entry.isDirectory() ? all(join(folder, entry.name)) : [join(folder, entry.name)])
      const files = all(outDir).map(file => relative(outDir, file).split(sep).join('/')).filter(file => file !== 'sw.js').sort()
      const hash = createHash('sha256')
      for (const file of files) hash.update(file).update(readFileSync(join(outDir, file)))
      const source = readFileSync('scripts/service-worker.js', 'utf8')
        .replace('__FILES__', JSON.stringify(files)).replace('__VERSION__', JSON.stringify(hash.digest('hex').slice(0, 16)))
      writeFileSync(join(outDir, 'sw.js'), source)
    },
  }
}

export default defineConfig({
  plugins: [react(), licenses(), serviceWorker()],
  base: './',
  define: { __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync('package.json', 'utf8')).version) },
})
