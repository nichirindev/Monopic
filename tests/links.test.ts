import assert from 'node:assert/strict'
import { test } from 'node:test'
import { linkHash, newAttempt, parseLink } from '../src/lib/relay.ts'

test('return and invite links accept canonical credentials and reject extra segments', () => {
  const { link } = newAttempt(2, 2)
  assert.deepEqual(parseLink(linkHash(link)), link)
  const invite = { ...link, kind: 'invite' as const, turn: 2 }
  assert.deepEqual(parseLink(linkHash(invite)), invite)
  assert.equal(parseLink(`${linkHash(invite)}/`), null)
  assert.equal(parseLink(linkHash({ ...invite, turn: 1 })), null)
  assert.equal(parseLink(`${linkHash(link).slice(0, -1)}B`), null)
})
