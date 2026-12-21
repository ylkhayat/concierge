import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MARK, postReplies, recordReplies, repliesIn, type Reply } from './replies.ts'

test('replies: parsed from the last block, recorded once, posted to the right place with the marker', async () => {
  const text =
    'done\n```deck-replies\n[{"pr":7,"comment":11,"body":"fixed in abc"},{"pr":7,"body":"thanks"},{"pr":"x","body":"bad"}]\n```\n'
  const list = repliesIn(text)
  assert.deepEqual(list, [
    { pr: 7, comment: 11, body: 'fixed in abc' },
    { pr: 7, body: 'thanks' },
  ])
  const ledger: Record<string, Reply> = {}
  assert.equal(recordReplies(ledger, 'o/r', list, 'run1'), 2)
  assert.equal(recordReplies(ledger, 'o/r', list, 'run1'), 0) // the same block read again
  assert.equal(recordReplies(ledger, 'o/r', [{ pr: 7, comment: 11, body: 'fixed in def' }]), 1) // a newer draft replaces
  assert.equal(Object.keys(ledger).length, 2)

  const calls: { path: string; body: string }[] = []
  let refused = false
  const send = async (_m: 'POST' | 'PATCH', path: string, b: unknown) => {
    if (!refused && path.includes('/issues/')) {
      refused = true
      throw new Error('GitHub: You have exceeded a secondary rate limit')
    }
    calls.push({ path, body: (b as { body: string }).body })
    return { html_url: `https://x/${calls.length}` }
  }
  assert.deepEqual(await postReplies(ledger, { repo: 'o/r', number: 7, id: 'o/r#7' }, send, 0, 0), {
    posted: 2,
    failed: 0,
  })
  assert.deepEqual(calls.map((c) => c.path).sort(), [
    '/repos/o/r/issues/7/comments',
    '/repos/o/r/pulls/7/comments/11/replies',
  ])
  assert.ok(calls.every((c) => c.body.startsWith(`${MARK}\n\n`)))
  assert.ok(calls.some((c) => c.body.endsWith('fixed in def')))
  assert.deepEqual(await postReplies(ledger, { repo: 'o/r', number: 7, id: 'o/r#7' }, send, 0, 0), {
    posted: 0,
    failed: 0,
  }) // posted once
})

test('every waiting comment covered: a reply on its thread, a PR-level reply, or a skip; the rest is uncovered', async () => {
  const { skippedOf, uncovered } = await import('./replies.ts')
  const refs = [
    { id: 'A', db: 12, thread: 10 },
    { id: 'B', db: 22, thread: 20 },
    { id: 'C', db: 30 },
    { id: 'D', db: 40, thread: 40 },
  ]
  const list = repliesIn(
    '```deck-replies\n[{"pr":1,"comment":20,"skip":true,"body":"a thanks"},{"pr":1,"comment":10,"body":"fixed"}]\n```',
  )
  assert.deepEqual(
    list.map((d) => !!d.skip),
    [true, false],
  )
  const skipped = skippedOf(refs, list)
  assert.deepEqual(skipped, ['B'])
  const ledger: Record<string, Reply> = {}
  recordReplies(ledger, 'o/r', list) // the skip isn't a reply to post
  assert.equal(Object.keys(ledger).length, 1)
  assert.deepEqual(
    uncovered(refs, Object.values(ledger), (id) => skipped.includes(id)).map((r) => r.id),
    ['C', 'D'],
  )
  recordReplies(ledger, 'o/r', [{ pr: 1, body: 'on the PR' }])
  assert.deepEqual(
    uncovered(refs, Object.values(ledger), (id) => skipped.includes(id)).map((r) => r.id),
    ['D'],
  )
})

test('a posted reply is never drafted or posted again', async () => {
  const ledger: Record<string, Reply> = {}
  recordReplies(ledger, 'o/r', [
    { pr: 3, comment: 5, body: 'fixed in abc' },
    { pr: 3, body: 'all done' },
  ])
  const sent: string[] = []
  const send = async (_m: 'POST' | 'PATCH', path: string) => {
    sent.push(path)
    return { html_url: 'u' }
  }
  let saves = 0
  await postReplies(
    ledger,
    { repo: 'o/r', number: 3, id: 'o/r#3' },
    send,
    0,
    0,
    async () => [],
    () => {
      saves++
    },
  )
  assert.equal(sent.length, 2)
  assert.equal(saves, 2) // saved after each
  // the agent lists them again, the thread one reworded: nothing new was said since, so no new draft
  const since = () => '2000-01-01T00:00:00.000Z'
  assert.equal(
    recordReplies(
      ledger,
      'o/r',
      [
        { pr: 3, comment: 5, body: 'fixed in abc, as said' },
        { pr: 3, body: 'all  done' },
      ],
      'run2',
      since,
    ),
    0,
  )
  // new feedback on that thread after our reply: a new reply there is a draft again
  assert.equal(
    recordReplies(ledger, 'o/r', [{ pr: 3, comment: 5, body: 'second round' }], 'run3', () => '9999'),
    1,
  )
  // found on GitHub already (a post that timed out here): marked posted, not sent
  const r = await postReplies(ledger, { repo: 'o/r', number: 3, id: 'o/r#3' }, send, 0, 0, async () => [
    { in_reply_to_id: 5, body: `${MARK}\n\nsecond round`, html_url: 'there' },
  ])
  assert.deepEqual(r, { posted: 1, failed: 0 })
  assert.equal(sent.length, 2)
})

test('a reply drafted again with only its commit changed corrects the one already there, never a second reply', async () => {
  const ledger: Record<string, Reply> = {
    a: {
      id: 'a',
      pr: 'o/r#7',
      comment: 5,
      body: 'Fixed in 8cad790516: the skill is on by default.',
      at: '2026-01-01T00:00:00Z',
      state: 'draft',
    },
  }
  const calls: [string, string][] = []
  const send = async (m: string, path: string) => {
    calls.push([m, path])
    return { html_url: 'u' }
  }
  const seen = async () => [
    { id: 99, in_reply_to_id: 5, html_url: 'old', body: `${MARK}\n\nFixed in d66dc2c639: the skill is on by default.` },
  ]
  assert.deepEqual(await postReplies(ledger, { repo: 'o/r', number: 7, id: 'o/r#7' }, send as never, 0, 0, seen), {
    posted: 1,
    failed: 0,
  })
  assert.deepEqual(calls, [['PATCH', '/repos/o/r/pulls/comments/99']])
  assert.equal(ledger.a.url, 'old')
})

test("a reply is marked with the agent that drafted it, Claude Code's badge when none is named (as before)", async () => {
  const { marked } = await import('./replies.ts')
  assert.ok(marked('Fixed.').startsWith(`${MARK}\n\n`))
  assert.ok(marked('Fixed.', 'Codex').startsWith('[![Generated by Codex]('))
  assert.equal(marked(`${MARK}\n\nFixed.`, 'Codex'), `${MARK}\n\nFixed.`, 'one marker only')
  const ledger: Record<string, Reply> = {}
  recordReplies(ledger, 'o/r', [{ pr: 1, comment: 5, body: 'Fixed.' }], 'run', () => undefined, 'Codex')
  assert.equal(Object.values(ledger)[0].agent, 'Codex')
  const calls: { body: string }[] = []
  await postReplies(
    ledger,
    { repo: 'o/r', number: 1, id: 'o/r#1' },
    async (_m, _p, b) => (calls.push(b as { body: string }), {}),
    0,
  )
  assert.ok(calls[0].body.startsWith('[![Generated by Codex]('))
})
