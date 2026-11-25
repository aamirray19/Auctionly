import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:3214';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 105_000,
  expect: { timeout: 12_000 },
  workers: 1,
  use: {
    baseURL,
    trace: 'retain-on-failure',
    actionTimeout: 15_000,
    launchOptions: { executablePath: process.env.AUCTIONLY_CHROMIUM_EXECUTABLE },
  },
  webServer: {
    command: 'npm run dev -- --port 3214',
    url: baseURL,
    timeout: 90_000,
    reuseExistingServer: process.env.AUCTIONLY_E2E_REUSE_SERVER === '1',
    env: { AUCTIONLY_E2E: '1', SUPABASE_URL: '', NEXT_TELEMETRY_DISABLED: '1' },
  },
});
