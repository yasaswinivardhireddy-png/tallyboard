import { defineConfig, devices } from '@playwright/test';

const PORT = 8940;
const DEMO_PORT = 8941;

/** CI runs all three browser engines. On a developer's machine the installed Edge is enough and needs no download. */
const engines = process.env.CI
  ? [
      { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
      { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
      { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    ]
  : [{ name: 'edge', use: { ...devices['Desktop Edge'], channel: 'msedge' } }];

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 3 : 6,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }], ['json', { outputFile: 'reports/e2e.json' }]] : 'list',
  expect: { timeout: 10_000 },
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'retain-on-failure' },
  projects: engines,
  webServer: [
    {
      command: 'node --disable-warning=ExperimentalWarning apps/server/src/main.ts',
      url: `http://127.0.0.1:${PORT}/healthz`,
      env: { PORT: String(PORT), DATABASE: ':memory:', REQUESTS_PER_MINUTE: '100000', SESSIONS_PER_MINUTE: '100000' },
      reuseExistingServer: false,
    },
    {
      // The live demo is a folder of files, served from a sub-path the way GitHub Pages does it.
      command: 'node scripts/serve-demo.ts',
      url: `http://127.0.0.1:${DEMO_PORT}/tallyboard/`,
      env: { PORT: String(DEMO_PORT) },
      reuseExistingServer: false,
    },
  ],
});
