import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

// The same specs in WebKit, Safari's engine: `npx playwright test -c playwright.webkit.config.ts <spec> …`.
// Not part of the suite; docs/working.md, "Testing", says which changes call for it.
export default defineConfig({
  ...base,
  projects: base.projects!.map((project) =>
    project.name === 'chromium' ? { ...project, name: 'webkit', use: { ...devices['Desktop Safari'] } } : project,
  ),
});
