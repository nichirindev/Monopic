import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const directory = resolve('.wrangler')
await mkdir(directory, { recursive: true })
const database = await mkdtemp(join(directory, 'e2e-'))
const env = { ...process.env, MONOPIC_E2E_DB: database, WRANGLER_SEND_METRICS: 'false' }

function run(cli, args) {
  const result = spawnSync(process.execPath, [cli, ...args], { stdio: 'inherit', env })
  if (result.error) throw result.error
  return result.status ?? 1
}

try {
  process.exitCode = run('node_modules/wrangler/bin/wrangler.js', ['d1', 'migrations', 'apply', 'DB', '--local', '--force', '--persist-to', database])
    || run('node_modules/@playwright/test/cli.js', ['test', ...process.argv.slice(2)])
} finally {
  await rm(database, { recursive: true, force: true, maxRetries: 5 })
}
