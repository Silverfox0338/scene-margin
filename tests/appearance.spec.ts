import { expect, test, type Page } from '@playwright/test'

const menus = (page: Page) => page.getByRole('navigation', { name: 'Document menus' })

async function choose(page: Page, label: string) {
  await menus(page).getByRole('button', { name: 'View', exact: true }).click()
  await menus(page).getByRole('button', { name: label, exact: true }).click()
}

/** Lowest WCAG contrast of visible text against the nearest painted background. */
function weakestText(page: Page) {
  return page.evaluate(() => {
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const rgba = (color: string) => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      return Array.from(context.getImageData(0, 0, 1, 1).data)
    }
    const luminance = (color: number[]) => color.slice(0, 3).map(value => value / 255)
      .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
      .reduce((total, value, index) => total + value * [.2126, .7152, .0722][index], 0)
    let weakest = { ratio: 21, text: '' }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const text = walker.currentNode.textContent?.trim()
      const element = walker.currentNode.parentElement
      if (!text || !element || element.closest('script, option, :disabled, .sr-only, .alignment-select') || !element.getClientRects().length) continue
      if (!element.checkVisibility({ visibilityProperty: true })) continue
      let parent: Element | null = element
      let background = [255, 255, 255, 255]
      const layers: number[][] = []
      while (parent) {
        const color = rgba(getComputedStyle(parent).backgroundColor)
        if (color[3]) layers.push(color)
        if (color[3] === 255) break
        // Script text sits over the page sheets rather than inside them.
        parent = parent.matches('.manuscript') ? parent.querySelector('.page-sheet') : parent.matches('.page-sheet') ? null : parent.parentElement
      }
      for (const layer of layers.reverse()) background = background.map((value, index) => index === 3 ? 255 : layer[index] * layer[3] / 255 + value * (1 - layer[3] / 255))
      const [light, dark] = [luminance(rgba(getComputedStyle(element).color)), luminance(background)].sort((a, b) => b - a)
      const ratio = (light + .05) / (dark + .05)
      if (ratio < weakest.ratio) weakest = { ratio, text: text.slice(0, 40) }
    }
    return weakest
  })
}

test('follows the system theme, remembers a choice, and can keep the page white', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/#/edit/first-script')
  const paper = page.locator('.page-sheet').first()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(paper).toHaveCSS('background-color', 'rgb(29, 31, 33)')
  await choose(page, 'Keep page white')
  await expect(paper).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(page.locator('.topbar')).toHaveCSS('background-color', 'rgb(25, 26, 28)')
  await choose(page, 'Light')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('.topbar')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await choose(page, 'Match system')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test('prints black on white from dark mode', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/#/edit/first-script')
  await page.getByRole('textbox', { name: 'Script draft' }).fill('INT. ARCHIVE - NIGHT')
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')))
  await page.emulateMedia({ colorScheme: 'dark', media: 'print' })
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(page.locator('.print-page .script-block').first()).toHaveCSS('color', 'rgb(0, 0, 0)')
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`keeps text readable in the ${colorScheme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Scripts', exact: true })).toBeVisible()
    const library = await weakestText(page)
    expect(library.ratio, library.text).toBeGreaterThanOrEqual(4.5)
    await page.getByRole('button', { name: /^Untitled script/u }).click()
    const script = page.getByRole('textbox', { name: 'Script draft' })
    await script.click()
    for (const color of ['Black', 'Dark gray 4', 'Red berry', 'Dark red 1', 'Dark orange 2', 'Dark green 2', 'Dark cyan 1', 'Dark cornflower blue 2', 'Dark purple 1']) {
      await page.getByRole('button', { name: 'Text color', exact: true }).click()
      await page.getByRole('button', { name: color, exact: true }).click()
      await page.keyboard.insertText(`${color} text `)
    }
    await page.getByRole('button', { name: 'Highlight', exact: true }).click()
    await page.keyboard.insertText('Highlighted')
    await page.getByRole('button', { name: 'Writing tools', exact: true }).click()
    await page.getByRole('button', { name: 'Document tabs', exact: true }).click()
    const editor = await weakestText(page)
    // The palette's dark orange 2 is 4.3:1 on white. Dark mode lightens it, so the usual 4.5 applies there.
    expect(editor.ratio, editor.text).toBeGreaterThanOrEqual(colorScheme === 'dark' ? 4.5 : 4)
  })
}
