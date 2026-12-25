import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 45_000,
  retries: 1,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000',
    headless: true,
  },
  /**
   * The suite runs in Chromium, as before. `tests/e2e/week-mobile-text.spec.mjs`
   * is the exception: it reproduces a phone-only layout bug, so it runs in the
   * two phone engines the report names — Android Chrome and iPhone WebKit — and
   * once on a desktop viewport. Each of those projects is scoped to that one
   * spec, so no other suite doubles its runtime.
   */
  projects: [
    { name: 'chromium', testIgnore: /week-mobile-text\.spec\.mjs|week-steps-phone\.spec\.mjs/ },
    {
      // The phone layout specs: task 16b's reading text, and task 27's steps.
      name: 'android-chrome',
      testMatch: /week-mobile-text\.spec\.mjs|week-steps-phone\.spec\.mjs/,
      use: { ...devices['Pixel 7'] },
    },
    {
      // The real password sign-in, the questions Safari asks before a learner
      // leaves an unsaved recording, typing before the page is ready, and the
      // Listen button in Review run in WebKit as well as Chromium.
      name: 'iphone-webkit',
      testMatch: /week-mobile-text\.spec\.mjs|week-steps-phone\.spec\.mjs|sign-in\.spec\.mjs|kept-recording\.spec\.mjs|early-typing\.spec\.mjs|review-word-audio\.spec\.mjs/,
      use: { ...devices['iPhone 13'] },
    },
    {
      name: 'desktop-chromium',
      testMatch: /week-mobile-text\.spec\.mjs/,
      use: { viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: 'npm run start',
        url: 'http://127.0.0.1:3000',
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
