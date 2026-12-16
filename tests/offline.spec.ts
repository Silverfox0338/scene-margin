import { expect, test } from '@playwright/test'

test.beforeEach(({ page }) => { page.on('pageerror', error => { throw error }) })

test('can be installed, and opens with scripts while offline', async ({ page, context }) => {
  await page.goto('/')
  const manifest = await (await page.request.get('/manifest.webmanifest')).json()
  expect(manifest).toMatchObject({ name: 'Scene Margin', display: 'standalone', start_url: './' })
  for (const icon of manifest.icons) expect((await page.request.get(`/${icon.src}`)).ok()).toBe(true)

  // Write something, and wait until every file of the app is stored.
  await page.getByRole('button', { name: 'Untitled script' }).first().click().catch(() => {})
  const script = page.getByRole('textbox', { name: 'Script draft' })
  await expect(script).toBeVisible()
  await script.click()
  await page.keyboard.type('Written before going offline.')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).length)).toBe(1)

  await context.setOffline(true)
  await page.reload()
  await expect(script).toContainText('Written before going offline.')
  await page.keyboard.type(' And after.')
  // Parts of the app that hadn't been opened yet load from the stored copy too.
  await page.getByRole('navigation', { name: 'Document menus' }).getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('button', { name: 'About Scene Margin' }).click()
  await expect(page.getByRole('dialog', { name: /About/ })).toBeVisible()
  await context.setOffline(false)
})
