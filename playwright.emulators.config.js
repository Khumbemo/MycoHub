import { defineConfig, devices } from '@playwright/test';

// Tests that need real accounts and security rules (the admin controls) run
// against the Auth and Firestore emulators. Use `npm run test:admin`, which
// starts the emulators and builds the app in emulator mode first.
export default defineConfig({
  testDir: 'e2e-emulators',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  timeout: 60_000,
  use: {
    baseURL: 'http://127.0.0.1:4175/',
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 860 },
  },
  webServer: {
    command: 'npx vite preview --outDir dist-emulators --port 4175 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:4175/',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
