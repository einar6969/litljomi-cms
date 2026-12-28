import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';
import { CMS_PORT } from './e2e/support/local';

// Screenshots of the editor for Einar's look (docs/working.md, "The presentation lane"), not tests:
// `npx playwright test -c playwright.look.config.ts`. One picture is one test (e2e/look/), so one that
// can't be taken fails alone within seconds and the rest are still there. It runs `next dev`, so a
// changed style needs no build; a CMS already on the port is used as it is.
const [cms] = base.webServer as Extract<typeof base.webServer, readonly unknown[]>;

export default defineConfig({
  ...base,
  testDir: 'e2e/look',
  outputDir: 'test-results/look',
  timeout: 45_000,
  // The pictures only read, and must: they are taken side by side on one stack.
  fullyParallel: true,
  workers: 3,
  use: { ...base.use, ...devices['Desktop Chrome'], actionTimeout: 8_000 },
  webServer: { ...cms!, command: `sh ../../tests/integration/scripts/cms-next.sh dev -p ${CMS_PORT} -H 127.0.0.1`, reuseExistingServer: true },
  projects: [
    { name: 'content', testMatch: /content\.setup\.ts$/, timeout: 120_000, teardown: 'content-teardown' },
    { name: 'content-teardown', testMatch: /content\.teardown\.ts$/ },
    { name: 'look', testMatch: /\.look\.ts$/, dependencies: ['content'] },
  ],
});
