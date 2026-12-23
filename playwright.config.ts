import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const mic = resolve(import.meta.dirname, 'e2e/fixtures/wang-xiaoming-flat-ending.wav');

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://localhost:4173',
    viewport: { width: 1360, height: 860 },
    permissions: ['microphone', 'clipboard-read', 'clipboard-write'],
    trace: 'retain-on-failure',
    launchOptions: {
      // Set this only if you want to use a browser that is already installed.
      executablePath: process.env.CHROMIUM_PATH || undefined,
      args: [
        '--autoplay-policy=no-user-gesture-required',
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        `--use-file-for-fake-audio-capture=${mic}%noloop`,
      ],
    },
  },
  webServer: { command: 'npm run preview', url: 'http://localhost:4173', reuseExistingServer: !process.env.CI },
});
