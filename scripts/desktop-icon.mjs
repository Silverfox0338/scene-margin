// Draws the app icons from public/icon.svg: build/icon.png for the desktop app, which electron-builder makes the Windows
// and macOS icons from, and public/icon-192.png and icon-512.png for installing the web app.
// Run it after changing the icon: npm run desktop:icon
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const sizes = { 'build/icon.png': 1024, 'public/icon-192.png': 192, 'public/icon-512.png': 512 }
const svg = readFileSync('public/icon.svg', 'utf8')
const browser = await chromium.launch()
try {
  mkdirSync('build', { recursive: true })
  for (const [path, size] of Object.entries(sizes)) {
    const page = await browser.newPage({ viewport: { width: size, height: size } })
    await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`)
    await page.locator('svg').screenshot({ path, omitBackground: true })
    await page.close()
    console.log(`Wrote ${path}.`)
  }
} finally {
  await browser.close()
}
