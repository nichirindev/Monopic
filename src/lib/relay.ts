export type ReturnLink = { kind: 'return'; id: string; token: string }
export type InviteLink = { kind: 'invite'; id: string; turn: number; token: string }
export type Access = ReturnLink | InviteLink
export type Session = {
  id: string; people: number; photosPerPerson: number; submittedTurns: number;
  yourTurn: number; expiresAt: string; phase: 'waiting' | 'ready';
  nextInvite: { turn: number; token: string } | null
}
export type Attempt = {
  link: ReturnLink; invite?: InviteLink; people: number; photosPerPerson: number; turn: number;
  expires: number; pending: boolean
}

const key = 'monopic-access'
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const secret = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/

export function parseLink(hash: string): Access | null {
  const [kind, id, segment, token, ...extras] = hash.replace(/^#/, '').split('/')
  if (!uuid.test(id) || extras.length) return null
  if (kind === 'return' && token === undefined && secret.test(segment)) return { kind, id, token: segment }
  if (kind === 'invite' && (segment === '2' || segment === '3') && secret.test(token)) return { kind, id, turn: Number(segment), token }
  return null
}

export function linkHash(link: Access) {
  return `#${link.kind}/${link.id}/${link.kind === 'invite' ? `${link.turn}/` : ''}${link.token}`
}

export function newAttempt(people: number, photosPerPerson: number, invite?: InviteLink, expires?: string): Attempt {
  return {
    link: { kind: 'return', id: invite?.id ?? crypto.randomUUID(), token: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') },
    invite, people, photosPerPerson, turn: invite?.turn ?? 1, pending: true,
    expires: expires ? Date.parse(expires) : Date.now() + 86_400_000,
  }
}

export function savedAccess(): Attempt[] {
  try {
    const saved: Attempt[] = JSON.parse(localStorage.getItem(key) ?? '[]')
    const current = saved.filter(item => item.expires > Date.now() && Number.isInteger(item.photosPerPerson) &&
      item.photosPerPerson >= 1 && item.photosPerPerson <= 4)
    if (current.length !== saved.length) localStorage.setItem(key, JSON.stringify(current))
    return current
  } catch { return [] }
}

export function remember(attempt: Attempt, session?: Session) {
  try {
    const prior = savedAccess().filter(item => item.link.id !== attempt.link.id || item.turn !== attempt.turn)
    localStorage.setItem(key, JSON.stringify([session ? { ...attempt, pending: false, expires: Date.parse(session.expiresAt) } : attempt, ...prior]))
    return true
  } catch { return false }
}

export function forget(id: string) {
  try {
    localStorage.setItem(key, JSON.stringify(savedAccess().filter(item => item.link.id !== id)))
    return true
  } catch { return false }
}

export class RelayError extends Error {
  readonly code: string
  constructor(code: string) {
    super(code)
    this.code = code
  }
}

async function request(path: string, token: string, body?: FormData) {
  const response = await fetch(`/api/sessions/${path}`, {
    method: body ? 'PUT' : 'GET', headers: { Authorization: `Bearer ${token}` }, body, cache: 'no-store',
    signal: AbortSignal.timeout(body ? 60_000 : 15_000),
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw new RelayError(response.status === 429 ? 'rate_limited' : payload?.code ?? 'network')
  }
  return response
}

export async function readSession(link: Access): Promise<Session> {
  return (await request(link.kind === 'invite' ? `${link.id}?turn=${link.turn}` : link.id, link.token)).json()
}

export async function submitTurn(attempt: Attempt, frames: Blob[]): Promise<Session> {
  const body = new FormData()
  if (attempt.invite) body.append('returnToken', attempt.link.token)
  else {
    body.append('people', String(attempt.people))
    body.append('photosPerPerson', String(attempt.photosPerPerson))
  }
  for (const frame of frames) body.append('frame', frame, 'frame.jpg')
  return (await request(attempt.invite ? `${attempt.link.id}/turns/${attempt.turn}` : attempt.link.id,
    attempt.invite?.token ?? attempt.link.token, body)).json()
}

export async function readFrames(link: ReturnLink, count: number) {
  return Promise.all(Array.from({ length: count }, async (_, index) =>
    (await request(`${link.id}/frames/${index + 1}`, link.token)).blob()))
}
