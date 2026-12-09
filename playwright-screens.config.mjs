import { defineConfig } from '@playwright/test';

/**
 * The phone screenshot set for review.
 *
 * It deliberately lives outside tests/e2e: these are not assertions about the
 * app, they are 375 px captures of every learner page for a human to look at.
 * CI runs this config after the normal suite and uploads the folder, so the
 * review link is an artifact rather than a document in the repository.
 */
export default defineConfig({
  testDir: './tests/screens',
  timeout: 240_000,
  retries: 0,
  workers: 1,
  reporter: [['line']],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000',
    headless: true,
    viewport: { width: 375, height: 667 },
  },
  // The E2E suite's own server is stopped when that run exits, so this config
  // starts the production build itself. A server already on the port (a local
  // `npm run dev`) is reused.
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: 'npm run start',
        url: 'http://127.0.0.1:3000',
        reuseExistingServer: true,
        timeout: 120_000,
      },
});
