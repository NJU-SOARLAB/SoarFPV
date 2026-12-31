import { defineConfig } from '@playwright/test'
import { browserOptions } from './tools/browser.mjs'

const port = Number(process.env.TEST_PORT || 17783)
const launchOptions = browserOptions()
// Let Chromium clock the real Web Audio graph even on workers without a
// physical audio device. This test-only sink keeps samples off host speakers.
launchOptions.args.push('--disable-audio-output')
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  workers: 1,
  retries: 0,
  expect: { timeout: 12_000 },
  use: {
    baseURL: 'http://127.0.0.1:' + port + '/soarfpv/',
    launchOptions,
    browserName: 'chromium',
    locale: 'en-US',
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run build && node dist/server.mjs',
    env: { PORT: String(port), HOST: '127.0.0.1' },
    url: 'http://127.0.0.1:' + port + '/soarfpv/healthz',
    timeout: 100_000,
    reuseExistingServer: false,
  },
})
