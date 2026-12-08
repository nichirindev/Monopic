import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { encode } from 'jpeg-js'
import { convertV4MiniflareOptions, Miniflare } from 'miniflare'

const root = fileURLToPath(new URL('../', import.meta.url))
const secret = 'test-only-secret-for-a-disposable-relay'
const compatibilityDate = '2026-02-26'
const databaseId = '00000000-0000-4000-8000-000000000001'
const token = () => randomBytes(32).toString('base64url')
const url = (id, suffix = '') => `/api/sessions/${id}${suffix}`
const bodyCap = 2 * 1024 * 1024
const frameCap = 384 * 1024
const expireNow = "CAST(round(unixepoch('subsec') * 1000) AS INTEGER)"

function signedInvite(id, turn, expiry) {
  const message = `monopic:invite:v1\0${id}\0${turn}\0${expiry}`
  return { turn, token: createHmac('sha256', secret).update(message).digest('base64url') }
}

let sandbox
let runtime
let origin
let db
let red
let blue
let progressive

function wrangler(...args) {
  const cli = join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js')
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
  })
  assert.equal(result.status, 0, result.error?.message ?? result.stdout + result.stderr)
}

function jpeg(color, size = 1024) {
  const data = Buffer.alloc(size * size * 4, Buffer.from([...color, 255]))
  return encode({ width: size, height: size, data }, 75).data
}

function capSized(frame, tag) {
  // Pad with legal APP segments so distinct images exercise the exact byte cap.
  const parts = [frame.subarray(0, 2)]
  let remaining = frameCap - frame.length
  while (remaining > 0) {
    const size = Math.min(60_000, remaining)
    assert.ok(size >= 4)
    const segment = Buffer.alloc(size, tag)
    segment.writeUInt16BE(0xffef)
    segment.writeUInt16BE(size - 2, 2)
    parts.push(segment)
    remaining -= size
  }
  parts.push(frame.subarray(2))
  return Buffer.concat(parts)
}

before(async () => {
  sandbox = await mkdtemp(join(tmpdir(), 'monopic-relay-'))
  wrangler('pages', 'functions', 'build', '--outdir', join(sandbox, 'pages'))
  wrangler('deploy', '--dry-run', '--config', 'relay/wrangler.toml', '--outdir', join(sandbox, 'purge'))
  const options = { compatibilityDate, modules: true, d1Databases: { DB: databaseId } }
  runtime = new Miniflare(convertV4MiniflareOptions({
    workers: [
      {
        ...options,
        name: 'pages',
        scriptPath: join(sandbox, 'pages', 'index.js'),
        bindings: { INVITE_SECRET: secret },
      },
      {
        ...options,
        name: 'production',
        scriptPath: join(sandbox, 'pages', 'index.js'),
        bindings: { INVITE_SECRET: secret, PUBLIC_HOST: 'monopic.example' },
      },
      { ...options, name: 'purge', scriptPath: join(sandbox, 'purge', 'purge.js') },
    ],
  }))
  origin = await runtime.ready
  db = await runtime.getD1Database('DB', 'pages')
  const migrations = new URL('./migrations/', import.meta.url)
  for (const name of (await readdir(migrations)).filter((name) => name.endsWith('.sql')).sort()) {
    const migration = await readFile(new URL(name, migrations), 'utf8')
    await db.batch(migration.split(';').filter((sql) => sql.trim()).map((sql) => db.prepare(sql)))
  }
  red = jpeg([239, 37, 48])
  blue = jpeg([40, 65, 238])
  progressive = await readFile(new URL('./progressive.jpg', import.meta.url))
})

after(async () => {
  await runtime?.dispose()
  if (sandbox) await rm(sandbox, { recursive: true, force: true })
})

function form(fields, frames) {
  const data = new FormData()
  for (const [name, value] of fields) data.append(name, value)
  for (const frame of frames) data.append('frame', new Blob([frame], { type: 'image/jpeg' }), 'photo.jpg')
  return data
}

function request(path, bearer, options = {}) {
  const headers = new Headers(options.headers)
  if (bearer !== undefined) headers.set('Authorization', `Bearer ${bearer}`)
  return fetch(new URL(path, origin), { ...options, headers })
}

async function json(response, status, code) {
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer')
  const result = await response.json()
  assert.equal(response.status, status, JSON.stringify(result))
  if (code) assert.deepEqual(result, { code })
  return result
}

function create(id, bearer, people, photosPerPerson, frames) {
  return request(url(id), bearer, {
    method: 'PUT',
    body: form([['people', `${people}`], ['photosPerPerson', `${photosPerPerson}`]], frames),
  })
}

function submit(id, invite, returnToken, frames) {
  return request(url(id, `/turns/${invite.turn}`), invite.token, {
    method: 'PUT', body: form([['returnToken', returnToken]], frames),
  })
}

async function assertFrames(id, bearer, frames) {
  for (const [index, expected] of frames.entries()) {
    const response = await request(url(id, `/frames/${index + 1}`), bearer)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'image/jpeg')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected)
  }
}

test('creator can recover a lost response; concurrent creates store only the winning credential and frames', async () => {
  const id = randomUUID()
  const creators = [token(), token()]
  const batches = [[red, blue], [blue, red]]
  const outcomes = await Promise.all(creators.map((bearer, index) => create(id, bearer, 2, 2, batches[index])))
  assert.deepEqual(outcomes.map(({ status }) => status).sort(), [200, 404])
  const winner = outcomes.findIndex(({ status }) => status === 200)
  const creator = creators[winner]
  const start = await json(outcomes[winner], 200)
  const expected = {
    id, people: 2, photosPerPerson: 2, submittedTurns: 1, yourTurn: 1,
    expiresAt: start.expiresAt, phase: 'waiting', nextInvite: start.nextInvite,
  }
  assert.deepEqual(start, expected)
  assert.ok(Math.abs(Date.parse(start.expiresAt) - Date.now() - 86_400_000) < 5_000)
  assert.equal(start.nextInvite.turn, 2)
  assert.match(start.nextInvite.token, /^[A-Za-z0-9_-]{43}$/)

  const stored = await db.prepare('SELECT return_digest FROM grid_turns WHERE session_id = ? AND turn = 1').bind(id).first()
  assert.equal(stored.return_digest, createHash('sha256').update(Buffer.from(creator, 'base64url')).digest('base64url'))
  await json(outcomes[1 - winner], 404, 'unavailable')
  await json(await request(url(id), creators[1 - winner]), 404, 'unavailable')
  assert.deepEqual(await json(await request(url(id), creator), 200), expected)
  const production = await runtime.getWorker('production')
  const auth = { headers: { Authorization: `Bearer ${creator}` } }
  await json(await production.fetch(`https://monopic.pages.dev${url(id)}`, auth), 404, 'unavailable')
  assert.deepEqual(await json(await production.fetch(`https://monopic.example${url(id)}`, auth), 200), expected)
  assert.deepEqual(await json(await create(id, creator, 3, 3, [red]), 200), expected)
  assert.deepEqual(await json(await request(url(id), creator, { method: 'PUT' }), 200), expected)
  await json(await request(url(id, '/frames/1'), creator), 409, 'not_ready')
  await json(await request(url(id, '/frames/1'), start.nextInvite.token), 404, 'unavailable')

  const guest = token()
  const done = await json(await submit(id, start.nextInvite, guest, [progressive, red]), 200)
  assert.equal(done.phase, 'ready')
  assert.equal(done.nextInvite, null)
  await assertFrames(id, guest, [...batches[winner], progressive, red])
  await json(await request(url(id, '/frames/5'), guest), 404, 'unavailable')
})

test('validates credentials, multipart limits and decodability before storing anything', async () => {
  const id = randomUUID()
  const creator = token()
  await json(await request(url(id)), 404, 'unavailable')
  await json(await request(url(id), `${creator.slice(0, 42)}B`), 404, 'unavailable')
  await json(await request(url(id.toUpperCase()), creator), 400, 'invalid_input')
  const foreign = await request(url(id), creator, { headers: { Origin: 'https://other.example' } })
  await json(foreign, 404, 'unavailable')
  assert.equal(foreign.headers.get('access-control-allow-origin'), null)
  for (const count of [0, 5, '01', '1\n']) {
    await json(await create(id, creator, 2, count, [red]), 400, 'invalid_input')
  }
  await json(await create(id, creator, 1, 1, [red]), 400, 'invalid_input')
  await json(await create(id, creator, 4, 1, [red]), 400, 'invalid_input')
  await json(await create(id, creator, 3, 2, [red]), 400, 'invalid_input')
  await json(await create(id, creator, 2, 1, [red, blue]), 400, 'invalid_input')
  await json(await create(id, creator, 2, 1, [Buffer.alloc(frameCap + 1)]), 413, 'too_large')
  await json(await request(url(id), creator, {
    method: 'PUT', body: form([['people', '2'], ['people', '2'], ['photosPerPerson', '1']], [red]),
  }), 400, 'invalid_input')
  await json(await request(url(id), creator, {
    method: 'PUT', body: form([['people', '2'], ['photosPerPerson', '1'], ['unknown', '1']], [red]),
  }), 400, 'invalid_input')
  await json(await request(url(id), creator, {
    method: 'PUT', body: form([['people', '2'], ['rows', '2']], [red]),
  }), 400, 'invalid_input')
  const eoi = Buffer.from([0xff, 0xd9])
  const scan = red.indexOf(Buffer.from([0xff, 0xda]))
  const malformed = [
    Buffer.from('not a jpeg'),
    jpeg([1, 2, 3], 64),
    Buffer.concat([red.subarray(0, scan), eoi]),
    Buffer.concat([red.subarray(0, scan + 30), eoi]),
  ]
  for (const frame of malformed) {
    await json(await create(id, creator, 2, 1, [frame]), 400, 'invalid_input')
  }
  const oversize = Buffer.alloc(bodyCap + 1)
  const declaredBody = request(url(id), creator, {
    method: 'PUT',
    headers: { 'Content-Type': 'multipart/form-data; boundary=relay-test' },
    body: oversize,
  })
  await assert.doesNotReject(async () => json(await declaredBody, 413, 'too_large'), 'declared body limit')
  const streamedBody = request(url(id), creator, {
    method: 'PUT',
    headers: { 'Content-Type': 'multipart/form-data; boundary=relay-test' },
    body: (async function* () {
      yield oversize.subarray(0, bodyCap / 2)
      yield oversize.subarray(bodyCap / 2)
    })(),
    duplex: 'half',
  })
  await assert.doesNotReject(async () => json(await streamedBody, 413, 'too_large'), 'streamed body limit')
  await json(await request(url(id), creator), 404, 'unavailable')
  const start = await json(await create(id, creator, 2, 1, [red]), 200)
  assert.equal(start.photosPerPerson, 1)
  const guest = token()
  const ready = await json(await submit(id, start.nextInvite, guest, [blue]), 200)
  assert.equal(ready.photosPerPerson, 1)
  await assertFrames(id, guest, [red, blue])
})

test('four cap-sized photos per person are atomic, ordered and private across all three turns', async () => {
  const id = randomUUID()
  const creator = token()
  const middle = [token(), token()]
  const last = token()
  const photos = Array.from({ length: 16 }, (_, index) => capSized([red, blue, progressive][index % 3], index))
  const creatorFrames = photos.slice(0, 4)
  const lastFrames = photos.slice(12)
  const start = await json(await create(id, creator, 3, 4, creatorFrames), 200)
  assert.equal(start.photosPerPerson, 4)
  const futureInvite = signedInvite(id, 3, Date.parse(start.expiresAt))
  await json(await request(url(id, '?turn=3'), futureInvite.token), 404, 'unavailable')
  const active = await json(await request(url(id, '?turn=2'), start.nextInvite.token), 200)
  assert.equal(active.yourTurn, 2)
  assert.equal(active.photosPerPerson, 4)
  assert.equal(active.nextInvite, null)
  await json(await submit(id, { ...start.nextInvite, token: token() }, middle[0], [red]), 404, 'unavailable')
  await json(await submit(id, start.nextInvite, creator, [red]), 400, 'invalid_input')
  await json(await submit(id, start.nextInvite, start.nextInvite.token, [red]), 400, 'invalid_input')
  await json(await submit(id, start.nextInvite, futureInvite.token, []), 400, 'invalid_input')
  await json(await request(url(id, '/turns/2'), start.nextInvite.token, {
    method: 'PUT', body: form([['returnToken', middle[0]], ['photosPerPerson', '1']], [red]),
  }), 400, 'invalid_input')
  await json(await submit(id, start.nextInvite, token(), [red, red, red]), 400, 'invalid_input')
  await json(await submit(id, start.nextInvite, token(), [red, red, red, red, red]), 400, 'invalid_input')
  await json(await submit(id, start.nextInvite, middle[0], [red, red, red, red.subarray(0, 100)]), 400, 'invalid_input')
  await json(await request(url(id), middle[0]), 404, 'unavailable')
  assert.deepEqual(await json(await request(url(id, '?turn=2'), start.nextInvite.token), 200), active)

  const batches = [photos.slice(4, 8), photos.slice(8, 12)]
  const raced = await Promise.all(middle.map((bearer, index) => submit(id, start.nextInvite, bearer, batches[index])))
  assert.deepEqual(raced.map(({ status }) => status).sort(), [200, 409])
  const winner = raced.findIndex(({ status }) => status === 200)
  const middleStatus = await json(raced[winner], 200)
  await json(raced[1 - winner], 409, 'invite_used')
  await json(await request(url(id), middle[1 - winner]), 404, 'unavailable')
  await json(await request(url(id, '?turn=2'), start.nextInvite.token), 409, 'invite_used')
  await json(await request(url(id), start.nextInvite.token), 404, 'unavailable')
  await json(await submit(id, start.nextInvite, creator, []), 400, 'invalid_input')
  assert.deepEqual(await json(await submit(id, start.nextInvite, middle[winner], [blue]), 200), middleStatus)
  assert.deepEqual(await json(await submit(id, start.nextInvite, middle[winner], []), 200), middleStatus)
  assert.equal(middleStatus.submittedTurns, 2)
  assert.equal(middleStatus.nextInvite.turn, 3)
  assert.deepEqual((await json(await request(url(id), creator), 200)).nextInvite, middleStatus.nextInvite)
  await json(await request(url(id, '/frames/1'), middleStatus.nextInvite.token), 404, 'unavailable')
  await json(await submit(id, middleStatus.nextInvite, start.nextInvite.token, [blue]), 400, 'invalid_input')

  const done = await json(await submit(id, middleStatus.nextInvite, last, lastFrames), 200)
  assert.equal(done.submittedTurns, 3)
  assert.equal(done.phase, 'ready')
  assert.equal(done.nextInvite, null)
  assert.equal(done.expiresAt, start.expiresAt)
  assert.deepEqual(await json(await submit(id, middleStatus.nextInvite, last, [red]), 200), done)
  assert.deepEqual(await json(await submit(id, start.nextInvite, middle[winner], []), 200), {
    ...done, yourTurn: 2,
  })
  for (const [index, bearer] of [creator, middle[winner], last].entries()) {
    const ready = await json(await request(url(id), bearer), 200)
    assert.equal(ready.yourTurn, index + 1)
    assert.equal(ready.phase, 'ready')
    assert.equal(ready.nextInvite, null)
    await assertFrames(id, bearer, [...creatorFrames, ...batches[winner], ...lastFrames])
  }
  for (const bearer of [start.nextInvite.token, middleStatus.nextInvite.token, token()]) {
    await json(await request(url(id, '/frames/1'), bearer), 404, 'unavailable')
  }
  for (const slot of ['0', '01', '13']) {
    await json(await request(url(id, `/frames/${slot}`), last), 404, 'unavailable')
  }
})

test('expiry denies authenticated access on the deadline and scheduled purge is idempotent during active work', async () => {
  const expiredId = randomUUID()
  const waitingId = randomUUID()
  const activeId = randomUUID()
  const creator = token()
  const guest = token()
  const start = await json(await create(expiredId, creator, 2, 1, [red]), 200)
  await json(await submit(expiredId, start.nextInvite, guest, [blue]), 200)
  await json(await create(waitingId, creator, 3, 1, [red]), 200)
  const active = await json(await create(activeId, creator, 2, 3, [red, progressive, blue]), 200)
  assert.equal(active.photosPerPerson, 3)
  const { results: expired } = await db.prepare(`
    UPDATE grid_sessions SET expires_at = ${expireNow} WHERE id IN (?, ?) RETURNING id, expires_at
  `).bind(expiredId, waitingId).all()
  const oldInvite = signedInvite(expiredId, 2, expired.find(({ id }) => id === expiredId).expires_at)
  const waitingInvite = signedInvite(waitingId, 2, expired.find(({ id }) => id === waitingId).expires_at)

  await json(await request(url(expiredId), token()), 404, 'unavailable')
  await json(await request(url(expiredId), creator), 410, 'expired')
  await json(await create(expiredId, creator, 2, 1, [red]), 410, 'expired')
  await json(await request(url(expiredId, '?turn=2'), oldInvite.token), 410, 'expired')
  await json(await submit(expiredId, oldInvite, guest, [blue]), 410, 'expired')
  await json(await request(url(expiredId, '/frames/1'), guest), 410, 'expired')
  await json(await request(url(expiredId, '/frames/1'), oldInvite.token), 404, 'unavailable')
  await json(await request(url(waitingId, '/frames/1'), creator), 410, 'expired')
  await json(await request(url(waitingId, '?turn=2'), waitingInvite.token), 410, 'expired')

  const purge = await runtime.getWorker('purge')
  const [firstPurge, finalTurn] = await Promise.all([
    purge.scheduled({ cron: '0 * * * *' }),
    submit(activeId, active.nextInvite, guest, [blue, red, progressive]),
  ])
  assert.equal(firstPurge.outcome, 'ok')
  await json(finalTurn, 200)
  assert.equal((await purge.scheduled({ cron: '0 * * * *' })).outcome, 'ok')
  const sessions = await db.prepare('SELECT id FROM grid_sessions WHERE id IN (?, ?, ?)').bind(expiredId, waitingId, activeId).all()
  assert.deepEqual(sessions.results, [{ id: activeId }])
  const turns = await db.prepare('SELECT turn FROM grid_turns WHERE session_id IN (?, ?)').bind(expiredId, waitingId).all()
  assert.deepEqual(turns.results, [])
  await json(await request(url(expiredId, '/frames/1'), guest), 404, 'unavailable')
  await assertFrames(activeId, guest, [red, progressive, blue, blue, red, progressive])

  const recreated = await json(await create(expiredId, creator, 2, 1, [red]), 200)
  assert.notEqual(oldInvite.token, recreated.nextInvite.token)
  await json(await request(url(expiredId, '?turn=2'), oldInvite.token), 404, 'unavailable')
  await json(await submit(expiredId, oldInvite, guest, [blue]), 404, 'unavailable')
  await json(await submit(expiredId, recreated.nextInvite, guest, [blue]), 200)
})

test('legacy sessions retire from the API and retain their rows until normal expiry and purge', async () => {
  const id = randomUUID()
  const creator = token()
  const digest = createHash('sha256').update(Buffer.from(creator, 'base64url')).digest('base64url')
  const expiresAt = Date.now() + 60_000
  await db.prepare(`
    INSERT INTO sessions (id, people, rows, expires_at, submitted_turns, return_1, frame_1, frame_2)
    VALUES (?, 2, 3, ?, 1, ?, ?, ?)
  `).bind(id, expiresAt, digest, red, blue).run()

  const invite = signedInvite(id, 2, expiresAt)
  await json(await request(url(id), creator), 404, 'unavailable')
  await json(await request(url(id, '?turn=2'), invite.token), 404, 'unavailable')
  await json(await request(url(id, '/frames/1'), creator), 404, 'unavailable')
  await json(await create(id, creator, 2, 1, [red]), 404, 'unavailable')

  const purge = await runtime.getWorker('purge')
  assert.equal((await purge.scheduled({ cron: '0 * * * *' })).outcome, 'ok')
  const legacy = await db.prepare('SELECT expires_at, frame_1 FROM sessions WHERE id = ?').bind(id).first()
  assert.equal(legacy.expires_at, expiresAt)
  assert.deepEqual(Buffer.from(legacy.frame_1), red)

  await db.prepare(`UPDATE sessions SET expires_at = ${expireNow} WHERE id = ?`).bind(id).run()
  assert.equal((await purge.scheduled({ cron: '0 * * * *' })).outcome, 'ok')
  assert.equal(await db.prepare('SELECT id FROM sessions WHERE id = ?').bind(id).first(), null)
  const recreated = await json(await create(id, creator, 2, 1, [red]), 200)
  assert.notEqual(recreated.nextInvite.token, invite.token)
  await json(await submit(id, invite, token(), [blue]), 404, 'unavailable')
})
