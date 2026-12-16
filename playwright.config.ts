import { defineConfig } from '@playwright/test'

const deployedURL = process.env.SCENEMARGIN_TEST_BASE_URL

export default defineConfig({
  testDir: './tests',
  // The desktop app has its own config: playwright.desktop.config.ts.
  testIgnore: 'desktop/**',
  outputDir: process.env.SCENEMARGIN_TEST_OUTPUT || './test-results',
  timeout: 35_000,
  // Shared CI machines are slower and noisier, so a timing test gets one more try there.
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: deployedURL || 'http://127.0.0.1:4173', browserName: 'chromium', channel: process.env.SCENEMARGIN_TEST_CHANNEL || undefined },
  webServer: deployedURL ? undefined : { command: 'npm run preview -- --port 4173 --strictPort', url: 'http://127.0.0.1:4173', reuseExistingServer: !process.env.CI },
})
