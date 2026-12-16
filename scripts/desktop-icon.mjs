// Draws build/icon.png, the desktop app's icon, from public/icon.svg. electron-builder makes the Windows and macOS icons from it.
// Run it after changing the icon: npm run desktop:icon
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const size = 1024
const svg = readFileSync('public/icon.svg', 'utf8')
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`)
  mkdirSync('build', { recursive: true })
  await page.locator('svg').screenshot({ path: 'build/icon.png', omitBackground: true })
  console.log('Wrote build/icon.png.')
} finally {
  await browser.close()
}
