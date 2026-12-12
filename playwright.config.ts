import { defineConfig, devices } from '@playwright/test'

// One config for every browser test. Run `npm run build` first: the
// server is `vite preview`, and the offline journey serves `dist/`.
const reader = {
  serviceWorkers: 'block' as const,
  launchOptions: { chromiumSandbox: true },
}

export default defineConfig({
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  outputDir: './test-results',
  timeout: 60_000,
  expect: { timeout: 8_000 },
  use: {
    baseURL: 'http://127.0.0.1:4173',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'off',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
    timeout: 30_000,
  },
  projects: [
    { name: 'reader-desktop', testDir: './e2e', use: { ...devices['Desktop Chrome'], ...reader, viewport: { width: 1280, height: 900 } } },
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
