import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// its own state folder: what the store opens and writes must never reach the real one
process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'rd-github-'))
const { dropStaleNext, bodyReviews, closedFrom, threadsOf } = await import('./github.ts')

test('a review that is only text waits on you until you answer or they review again', () => {
  const k = (state: string, at: string, body = 'Why this?') => ({
    databaseId: 1,
    state,
    submittedAt: at,
    body,
    author: { login: 'sam' },
  })
  const me = (at: string) => ({ databaseId: 2, state: 'COMMENTED', submittedAt: at, body: '', author: { login: 'me' } })
  assert.equal(bodyReviews([k('COMMENTED', '2026-11-04T12:00:00Z')], '', 'me').length, 1)
  assert.equal(
    bodyReviews([k('CHANGES_REQUESTED', '2026-11-02T10:00:00Z'), me('2026-11-02T11:00:00Z')], '', 'me').length,
    0,
  ) // answered in threads
  assert.equal(
    bodyReviews([k('CHANGES_REQUESTED', '2026-11-02T10:00:00Z'), k('APPROVED', '2026-11-02T12:00:00Z', 'ok')], '', 'me')
      .length,
    0,
  ) // superseded
  assert.equal(bodyReviews([k('COMMENTED', '2026-11-04T12:00:00Z')], '2026-11-04T13:00:00Z', 'me').length, 0) // answered on the PR
})

test("a run's next steps go once the PR moves on after it, not for the run's own push", () => {
  const steps = {
    steps: [{ text: 'Ask', kind: 'do', checked: true }],
    decisions: [],
    actions: [{ label: 'Ask', reply: 'Ask', kind: 'go' }],
    for: 'h',
  }
  const pr = (endedAt: string) => ({ job: { state: 'done', endedAt, next: structuredClone(steps) } }) as any
  const end = Date.parse('2026-11-05T22:21:58Z')
  const own = pr('2026-11-05T22:21:58Z')
  dropStaleNext(own, end + 60_000)
  assert.equal(own.job.next.steps.length, 1)
  const later = pr('2026-11-05T22:21:58Z')
  dropStaleNext(later, end + 3_600_000)
  assert.deepEqual([later.job.next.steps, later.job.next.actions, later.job.next.for], [[], [], 'h'])
})

test("a PR's end is GitHub's word and GitHub's time: merged is merged, and the date is never when it was noticed", () => {
  const p = { updatedAt: '2026-11-03T09:00:00Z' }
  assert.deepEqual(
    closedFrom({ state: 'MERGED', mergedAt: '2026-11-02T10:00:00Z', closedAt: '2026-11-02T10:00:01Z' }, p),
    { closed: true, merged: true, closedAt: '2026-11-02T10:00:00Z' },
  )
  assert.deepEqual(closedFrom({ state: 'CLOSED', mergedAt: null, closedAt: '2026-11-02T11:00:00Z' }, p), {
    closed: true,
    merged: false,
    closedAt: '2026-11-02T11:00:00Z',
  })
  // a date stamped earlier by the server (a restart's "now") gives way to GitHub's
  assert.equal(
    closedFrom(
      { state: 'MERGED', mergedAt: '2026-11-02T10:00:00Z' },
      { ...p, closed: true, closedAt: '2026-11-09T00:00:00Z' },
    ).closedAt,
    '2026-11-02T10:00:00Z',
  )
  // still open on GitHub and watched (the search lagged): it stays open, with no closing date left from before
  assert.deepEqual(closedFrom({ state: 'OPEN' }, { ...p, closedAt: '2026-11-01T00:00:00Z' }), {
    closed: false,
    merged: undefined,
    closedAt: undefined,
  })
  // its repository left the watch list, or GitHub can't show it: closed here, as of GitHub's last change to it
  assert.deepEqual(closedFrom({ state: 'OPEN' }, p, false), {
    closed: true,
    merged: false,
    closedAt: '2026-11-03T09:00:00Z',
  })
  assert.deepEqual(closedFrom(undefined, p), { closed: true, merged: false, closedAt: '2026-11-03T09:00:00Z' })
})

test('every review thread for the board: where, who, first words, the critiqued lines, who spoke when', () => {
  const [t, r] = threadsOf(
    [
      {
        isResolved: false,
        isOutdated: false,
        path: 'a.ts',
        line: 48,
        startLine: 42,
        first: {
          nodes: [
            {
              databaseId: 7,
              author: { login: 'rev', avatarUrl: 'x' },
              body: 'Keep **one** skip.',
              createdAt: '1',
              url: 'u',
              diffHunk: '@@ -1 +1 @@\n a\n-b\n+c',
            },
          ],
        },
        talk: {
          nodes: [
            { author: { login: 'rev' }, createdAt: '1' },
            { author: { login: 'me' }, body: '> Keep one skip.\n\nDone, in `skip.ts`.', createdAt: '2' },
          ],
        },
        comments: { nodes: [] },
      },
      { isResolved: true, first: { nodes: [] }, comments: { nodes: [] } },
    ] as never,
    'me',
  )
  assert.deepEqual(t, {
    thread: 7,
    url: 'u',
    path: 'a.ts',
    line: 48,
    start: 42,
    resolved: false,
    by: 'rev',
    at: '1',
    said: 'Keep one skip.',
    full: 'Keep **one** skip.', // (whole, as written: the thread pane reads it)
    hunk: ' a\n-b\n+c',
    talk: [
      { by: 'rev', at: '1' },
      { by: 'me', at: '2', mine: true, said: 'Done, in `skip.ts`.' }, // (a reply's own words, without the line it quotes)
    ],
  })
  assert.deepEqual(r, { resolved: true, talk: [] }) // an older answer without the new fields: fewer facts, never wrong ones
})
