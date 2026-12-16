import { defineConfig } from '@playwright/test'

// Drives the Electron app itself, built from dist. Run npm run build first.
export default defineConfig({
  testDir: './tests/desktop',
  outputDir: process.env.SCENEMARGIN_TEST_OUTPUT || './test-results',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
})
