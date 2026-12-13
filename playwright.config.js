import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PORT) || 5173;
const baseURL = `http://localhost:${PORT}/olympiad-studio/`;

export default defineConfig({
  testDir: './tests/e2e/specs',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }]
  ],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 1280, height: 800 },
    actionTimeout: 15_000,
    navigationTimeout: 30_000
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } }
  ],
  webServer: {
    // dev:raw, not dev: Playwright must own and kill this process itself. The
    // `npm run dev` wrapper is idempotent and would skip starting when a stale
    // server is still listening, leaving the suite pointed at old code.
    command: 'npm run dev:raw -- --port 5173 --strictPort',
    url: baseURL,
    reuseExistingServer: true,
    stdout: 'ignore',
    stderr: 'pipe',
    timeout: 120_000
  }
});