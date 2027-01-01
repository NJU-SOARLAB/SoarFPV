import { defineConfig } from '@playwright/test'
import { browserOptions } from './tools/browser.mjs'

const port = Number(process.env.TEST_PORT || 17785)
const path = '/SoarFPV/'
const baseURL = 'http://127.0.0.1:' + port + path
const launchOptions = browserOptions()
launchOptions.args.push('--disable-audio-output')

export default defineConfig({
  testDir: './e2e',
  outputDir: 'build/pages-test-results',
  testMatch: 'pages.website.ts',
  workers: 1,
  retries: 0,
  timeout: 120000,
  expect: { timeout: 18000 },
  use: { baseURL, browserName: 'chromium', locale: 'en-US', launchOptions, viewport: { width: 1280, height: 800 } },
  webServer: {
    command: `npm run build:pages && vite preview --outDir dist/pages --base ${path} --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    timeout: 100000,
    reuseExistingServer: false,
  },
})
