import { readFileSync } from 'node:fs'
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

export default defineConfig({
  plugins: [react(), licenses()],
  base: './',
  define: { __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync('package.json', 'utf8')).version) },
})
