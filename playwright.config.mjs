import { defineConfig, devices } from '@playwright/test';

// Locally: PW_CHANNEL=msedge (or chrome) uses an installed browser.
// CI: Playwright's own Chromium.
const channel = process.env.PW_CHANNEL;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://127.0.0.1:4517', trace: 'off' },
  projects: [{ name: channel || 'chromium', use: { ...devices['Desktop Chrome'], ...(channel ? { channel } : {}) } }],
  webServer: {
    command: 'node scripts/serve.mjs 4517',
    url: 'http://127.0.0.1:4517',
    reuseExistingServer: false,
  },
});
