import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MARK, postReplies, recordReplies, repliesIn, type Reply } from './replies.ts'

test('replies: parsed from the last block, recorded once, posted to the right place with the marker', async () => {
  const text = 'done\n```deck-replies\n[{"pr":7,"comment":11,"body":"fixed in abc"},{"pr":7,"body":"thanks"},{"pr":"x","body":"bad"}]\n```\n'
  const list = repliesIn(text)
  assert.deepEqual(list, [{ pr: 7, comment: 11, body: 'fixed in abc' }, { pr: 7, body: 'thanks' }])
  const ledger: Record<string, Reply> = {}
  assert.equal(recordReplies(ledger, 'o/r', list, 'run1'), 2)
  assert.equal(recordReplies(ledger, 'o/r', list, 'run1'), 0) // the same block read again
  assert.equal(recordReplies(ledger, 'o/r', [{ pr: 7, comment: 11, body: 'fixed in def' }]), 1) // a newer draft replaces
  assert.equal(Object.keys(ledger).length, 2)

  const calls: { path: string; body: string }[] = []
  let refused = false
  const send = async (_m: 'POST', path: string, b: unknown) => {
    if (!refused && path.includes('/issues/')) { refused = true; throw new Error('GitHub: You have exceeded a secondary rate limit') }
    calls.push({ path, body: (b as { body: string }).body }); return { html_url: `https://x/${calls.length}` }
  }
  assert.deepEqual(await postReplies(ledger, { repo: 'o/r', number: 7, id: 'o/r#7' }, send, 0, 0), { posted: 2, failed: 0 })
  assert.deepEqual(calls.map((c) => c.path).sort(), ['/repos/o/r/issues/7/comments', '/repos/o/r/pulls/7/comments/11/replies'])
  assert.ok(calls.every((c) => c.body.startsWith(`${MARK}\n\n`)))
  assert.ok(calls.some((c) => c.body.endsWith('fixed in def')))
  assert.deepEqual(await postReplies(ledger, { repo: 'o/r', number: 7, id: 'o/r#7' }, send, 0, 0), { posted: 0, failed: 0 }) // posted once
})
