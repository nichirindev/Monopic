import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:8790', browserName: 'chromium' },
  webServer: {
    command: `node node_modules/wrangler/bin/wrangler.js pages dev dist --ip 127.0.0.1 --port 8790 --persist-to "${process.env.MONOPIC_E2E_DB}" --binding INVITE_SECRET=e2e-fixture-not-a-production-secret`,
    url: 'http://127.0.0.1:8790',
    timeout: 120_000,
  },
})
