import { defineConfig } from '@playwright/test';

const production = process.env.PIXETHER_PRODUCTION === '1';
const unitOnly = process.env.PIXETHER_UNIT === '1';

export default defineConfig({
  testMatch: production
    ? process.env.PIXETHER_LIVE === '1'
      ? '**/browser/live-api.spec.ts'
      : '**/browser/production.spec.ts'
    : '**/*.spec.ts',
  testIgnore: production ? [] : ['**/browser/production.spec.ts', '**/browser/live-api.spec.ts'],
  testDir: 'tests',
  timeout: 180000,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    browserName: 'chromium',
    channel: process.env.PIXETHER_BROWSER || 'msedge',
    headless: true,
    viewport: { width: 1440, height: 900 },
    launchOptions: {
      args:
        process.env.PIXETHER_DEFAULT_GPU === '1'
          ? []
          : ['--enable-unsafe-webgpu', '--disable-gpu-sandbox'],
    },
    video: 'off',
  },
  webServer: unitOnly
    ? undefined
    : {
        command: production ? 'npm run preview -- --port 4173' : 'npm run dev -- --port 4173',
        url: 'http://127.0.0.1:4173/',
        reuseExistingServer: false,
        timeout: 60000,
      },
});
