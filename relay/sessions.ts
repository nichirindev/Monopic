import { NOW_MS } from './database.ts'
import { invalid, multipart, readFrames, RelayError } from './input.ts'

export interface RelayEnv {
  DB: D1Database
  INVITE_SECRET: string
  PUBLIC_HOST?: string
}

interface Session {
  id: string
  people: number
  photos_per_person: number
  expires_at: number
  expired: number
  submitted_turns: number
  return_1: string
  return_2: string | null
  return_3: string | null
}

type GuestTurn = 2 | 3

const LIFETIME_MS = 24 * 60 * 60 * 1000
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const TOKEN = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/
const encoder = new TextEncoder()
const privateHeaders = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
}

function unavailable(): never {
  throw new RelayError(404, 'unavailable')
}

function inviteUsed(): never {
  throw new RelayError(409, 'invite_used')
}

function assertLive(expired: number) {
  if (expired) throw new RelayError(410, 'expired')
}

function encodeToken(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

function validToken(token: string | undefined): token is string {
  return token?.length === 43 && TOKEN.test(token)
}

async function digestToken(token: string): Promise<string> {
  const raw = atob(token.replaceAll('-', '+').replaceAll('_', '/') + '=')
  return encodeToken(await crypto.subtle.digest('SHA-256', Uint8Array.from(raw, (byte) => byte.charCodeAt(0))))
}

function matches(token: string, expected: string | null): boolean {
  return expected !== null && crypto.subtle.timingSafeEqual(encoder.encode(token), encoder.encode(expected))
}

function inviteSecret(env: RelayEnv): string {
  if (!env.INVITE_SECRET) throw new Error('Missing INVITE_SECRET')
  return env.INVITE_SECRET
}

async function signInvite(secret: string, session: Session, turn: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  )
  const message = `monopic:invite:v1\0${session.id}\0${turn}\0${session.expires_at}`
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message))
  return encodeToken(signature)
}

async function findSession(env: RelayEnv, id: string): Promise<Session | null> {
  return env.DB.prepare(`
    SELECT id, people, photos_per_person, expires_at, expires_at <= ${NOW_MS} AS expired,
           CASE WHEN t3.turn IS NOT NULL THEN 3 WHEN t2.turn IS NOT NULL THEN 2 ELSE 1 END AS submitted_turns,
           t1.return_digest AS return_1, t2.return_digest AS return_2, t3.return_digest AS return_3
    FROM grid_sessions
    JOIN grid_turns AS t1 ON t1.session_id = id AND t1.turn = 1
    LEFT JOIN grid_turns AS t2 ON t2.session_id = id AND t2.turn = 2
    LEFT JOIN grid_turns AS t3 ON t3.session_id = id AND t3.turn = 3
    WHERE id = ?
  `).bind(id).first<Session>()
}

function returnTurn(session: Session, digest: string): number {
  const turn = [session.return_1, session.return_2, session.return_3]
    .findIndex((candidate) => matches(digest, candidate)) + 1
  if (!turn) unavailable()
  assertLive(session.expired)
  return turn
}

async function privateSession(env: RelayEnv, id: string, digest: string) {
  const session = await findSession(env, id)
  if (!session) unavailable()
  const turn = returnTurn(session, digest)
  return { session, turn }
}

async function inviteSession(env: RelayEnv, id: string, turn: GuestTurn, token: string): Promise<Session> {
  const secret = inviteSecret(env)
  const session = await findSession(env, id)
  if (!session || !matches(token, await signInvite(secret, session, turn)) || turn > session.people) unavailable()
  assertLive(session.expired)
  if (turn > session.submitted_turns + 1) unavailable()
  return session
}

async function status(env: RelayEnv, session: Session, turn: number, isInvite = false) {
  const waiting = session.submitted_turns < session.people
  let nextInvite = null
  if (!isInvite && waiting && (turn === 1 || turn === session.submitted_turns)) {
    const nextTurn = session.submitted_turns + 1
    nextInvite = { turn: nextTurn, token: await signInvite(inviteSecret(env), session, nextTurn) }
  }

  return Response.json({
    id: session.id,
    people: session.people,
    photosPerPerson: session.photos_per_person,
    submittedTurns: session.submitted_turns,
    yourTurn: turn,
    expiresAt: new Date(session.expires_at).toISOString(),
    phase: waiting ? 'waiting' : 'ready',
    nextInvite,
  }, { headers: privateHeaders })
}

function authenticateCreator(session: Session, digest: string) {
  if (!matches(digest, session.return_1)) unavailable()
  assertLive(session.expired)
}

function insertTurn(
  env: RelayEnv, id: string, turn: number, digest: string, frames: ArrayBuffer[], expiresAt: number | null,
) {
  const [first, second, third, fourth] = frames
  return env.DB.prepare(`
    INSERT INTO grid_turns (session_id, turn, return_digest, frame_1, frame_2, frame_3, frame_4)
    SELECT s.id, ?, ?, ?, ?, ?, ?
    FROM grid_sessions AS s
    WHERE s.id = ? AND s.expires_at > ${NOW_MS}
      AND (? = 1 OR (s.expires_at = ? AND EXISTS (
        SELECT 1 FROM grid_turns WHERE session_id = s.id AND turn = ? - 1
      )))
    ON CONFLICT(session_id, turn) DO NOTHING
  `).bind(turn, digest, first, second ?? null, third ?? null, fourth ?? null, id, turn, expiresAt, turn)
}

async function create(env: RelayEnv, request: Request, id: string, digest: string) {
  const existing = await findSession(env, id)
  if (existing) {
    authenticateCreator(existing, digest)
    return status(env, existing, 1)
  }

  const form = await multipart(request, ['people', 'photosPerPerson'])
  const people = form.get('people')
  const photosPerPerson = form.get('photosPerPerson')
  if ((people !== '2' && people !== '3') ||
      (photosPerPerson !== '1' && photosPerPerson !== '2' && photosPerPerson !== '3' && photosPerPerson !== '4')) invalid()
  const frames = await readFrames(form, Number(photosPerPerson))

  // Require the signing binding before creating any session that will need a handoff.
  inviteSecret(env)
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO grid_sessions (id, people, photos_per_person, expires_at)
      SELECT ?, ?, ?, ${NOW_MS} + ?
      WHERE NOT EXISTS (SELECT 1 FROM sessions WHERE id = ?)
      ON CONFLICT(id) DO NOTHING
    `).bind(id, Number(people), Number(photosPerPerson), LIFETIME_MS, id),
    insertTurn(env, id, 1, digest, frames, null),
  ])

  const current = await findSession(env, id)
  if (!current) unavailable()
  authenticateCreator(current, digest)
  return status(env, current, 1)
}

async function submit(env: RelayEnv, request: Request, id: string, turn: GuestTurn, token: string) {
  const session = await inviteSession(env, id, turn, token)
  const form = await multipart(request, ['returnToken'])
  const returnToken = form.get('returnToken')
  if (typeof returnToken !== 'string' || !validToken(returnToken)) invalid()
  const digest = await digestToken(returnToken)
  if ([session.return_1, session.return_2, session.return_3]
    .some((candidate, index) => index + 1 !== turn && matches(digest, candidate))) invalid()
  const otherTurn = turn === 2 ? 3 : 2
  if (matches(returnToken, token) ||
      (otherTurn <= session.people && matches(returnToken, await signInvite(inviteSecret(env), session, otherTurn)))) invalid()
  if (turn > session.submitted_turns) {
    const frames = await readFrames(form, session.photos_per_person)
    await insertTurn(env, id, turn, digest, frames, session.expires_at).run()
  }

  const current = await inviteSession(env, id, turn, token)
  if (current.expires_at !== session.expires_at) unavailable()
  if (!matches(digest, current[`return_${turn}`])) inviteUsed()
  return status(env, current, turn)
}

async function frame(env: RelayEnv, id: string, slot: string, digest: string) {
  const { session } = await privateSession(env, id, digest)
  if (session.submitted_turns < session.people) throw new RelayError(409, 'not_ready')
  if (!/^(?:[1-9]|1[0-2])$/.test(slot) || Number(slot) > session.people * session.photos_per_person) unavailable()
  const index = Number(slot) - 1
  const turn = Math.floor(index / session.photos_per_person) + 1
  const photo = index % session.photos_per_person + 1

  const result = await env.DB.prepare(`
    SELECT expires_at <= ${NOW_MS} AS expired,
           frame_${photo} AS jpeg
    FROM grid_sessions
    LEFT JOIN grid_turns ON session_id = id AND turn = ? AND expires_at > ${NOW_MS}
    WHERE id = ? AND expires_at = ?
  `).bind(turn, id, session.expires_at).first<{ expired: number; jpeg: number[] | null }>()
  if (!result) unavailable()
  assertLive(result.expired)
  if (!result.jpeg) unavailable()
  return new Response(Uint8Array.from(result.jpeg), {
    headers: { ...privateHeaders, 'Content-Type': 'image/jpeg' },
  })
}

function guestTurn(value: string): GuestTurn {
  if (value === '2') return 2
  if (value === '3') return 3
  invalid()
}

export async function sessionRequest(request: Request, env: RelayEnv, path: string[]) {
  try {
    const url = new URL(request.url)
    if (env.PUBLIC_HOST !== undefined && url.host !== env.PUBLIC_HOST) unavailable()
    const origin = request.headers.get('Origin')
    if (origin !== null && origin !== url.origin) unavailable()

    const [id, resource, item] = path
    if (!id) unavailable()
    if (id.length !== 36 || !UUID_V4.test(id)) invalid()
    const token = /^Bearer +(\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1]
    if (!validToken(token)) unavailable()

    if (path.length === 1 && request.method === 'GET') {
      if (url.search) {
        if (url.search !== '?turn=2' && url.search !== '?turn=3') invalid()
        const turn = guestTurn(url.search.slice(-1))
        const session = await inviteSession(env, id, turn, token)
        if (turn <= session.submitted_turns) inviteUsed()
        return await status(env, session, turn, true)
      }
      const { session, turn } = await privateSession(env, id, await digestToken(token))
      return await status(env, session, turn)
    }
    if (url.search) invalid()
    if (path.length === 1 && request.method === 'PUT') {
      return await create(env, request, id, await digestToken(token))
    }
    if (path.length === 3 && resource === 'turns' && request.method === 'PUT') {
      return await submit(env, request, id, guestTurn(item), token)
    }
    if (path.length === 3 && resource === 'frames' && request.method === 'GET') {
      return await frame(env, id, item, await digestToken(token))
    }
    unavailable()
  } catch (error) {
    const { status, code } = error instanceof RelayError ? error : { status: 500, code: 'internal_error' }
    return Response.json({ code }, { status, headers: privateHeaders })
  }
}
