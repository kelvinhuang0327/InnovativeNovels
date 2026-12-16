import { defineConfig, devices } from '@playwright/test'

// One config for every browser test. Run `npm run build` first: the
// journeys and the narrow authoring checks use `vite preview`, and the
// offline journey serves `dist/`. The desktop reader journey stays on the
// dev server because it intercepts the book JSON module request.
const DEV = 'http://127.0.0.1:4173'
const PREVIEW = 'http://127.0.0.1:4174'
const reader = {
  serviceWorkers: 'block' as const,
  launchOptions: { chromiumSandbox: true },
}

export default defineConfig({
  fullyParallel: false,
  workers: process.env.CI ? 2 : 1,
  forbidOnly: true,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  outputDir: './test-results',
  timeout: 60_000,
  expect: { timeout: 8_000 },
  use: {
    baseURL: PREVIEW,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'off',
  },
  webServer: [
    { command: 'npm run dev -- --host 127.0.0.1 --port 4173 --strictPort', url: DEV, reuseExistingServer: false, timeout: 30_000 },
    { command: 'npm run preview -- --host 127.0.0.1 --port 4174 --strictPort', url: PREVIEW, reuseExistingServer: false, timeout: 30_000 },
  ],
  projects: [
    { name: 'reader-desktop', testDir: './e2e', use: { ...devices['Desktop Chrome'], ...reader, baseURL: DEV, viewport: { width: 1280, height: 900 } } },
    {
      name: 'authoring-narrow', testDir: './e2e', testMatch: 'authoring-*.spec.ts',
      use: { ...devices['Desktop Chrome'], ...reader, viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true },
    },
    { name: 'journeys-desktop-chromium', testDir: './tests/e2e', use: devices['Desktop Chrome'] },
    { name: 'journeys-desktop-webkit', testDir: './tests/e2e', use: devices['Desktop Safari'] },
    { name: 'journeys-mobile-chromium', testDir: './tests/e2e', use: devices['Pixel 5'] },
    { name: 'journeys-mobile-webkit', testDir: './tests/e2e', use: devices['iPhone 13'] },
  ],
})
