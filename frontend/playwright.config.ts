import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests: the real client (Vite) against the real Express API
 * running with in-memory test doubles (backend/tests/e2e-server.ts).
 * Supabase Auth and Storage calls are answered by route handlers in
 * e2e/fixtures.ts, so no Supabase project or secrets are needed.
 */
const CLIENT = 'http://localhost:5174';
const API = 'http://localhost:4100';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 60_000,
  use: {
    baseURL: CLIENT,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'npm --prefix ../backend run e2e:server',
      url: `${API}/api/v1/health`,
      reuseExistingServer: !process.env.CI,
      env: { E2E_API_PORT: '4100', E2E_CLIENT_URL: CLIENT, NODE_ENV: 'test' },
      timeout: 60_000,
    },
    {
      command: 'npx vite --port 5174 --strictPort',
      url: CLIENT,
      reuseExistingServer: !process.env.CI,
      env: {
        VITE_SUPABASE_URL: 'https://e2e.supabase.test',
        VITE_SUPABASE_ANON_KEY: 'e2e-anon-key-not-a-secret',
        VITE_API_URL: '/api/v1',
        VITE_API_PROXY_TARGET: API,
      },
      timeout: 60_000,
    },
  ],
});
