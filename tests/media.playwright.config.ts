import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: 'media.spec.ts',
  outputDir: './test-results/media',
  use: { baseURL: 'http://127.0.0.1:8789' },
  webServer: {
    command: 'npm run dev -- --port 8789 --strictPort',
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    url: 'http://127.0.0.1:8789',
  },
})
