import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Facts, PrFact, TicketFact } from './contract.ts'
import { changed, isAdrPr, prFact, sigOf, ticketFact, type PrEnv } from './facts.ts'
import type { Pr } from './store.ts'

const pr = (over: Partial<Pr> = {}): Pr => ({
  id: 'o/r#12',
  repo: 'o/r',
  number: 12,
  title: 'feat: a thing',
  body: '',
  bodyHtml: '',
  url: '',
  author: { login: 'me', avatar: '' },
  draft: false,
  base: 'main',
  head: 'feat/thing',
  headSha: 'aaaaaaa1',
  additions: 1,
  deletions: 0,
  changedFiles: 1,
  createdAt: '',
  updatedAt: '',
  firstSeenAt: '',
  requested: false,
  closed: false,
  dismissed: false,
  mine: true,
  ...over,
})
const env = (over: Partial<PrEnv> = {}): PrEnv => ({
  fixes: 0,
  drafts: 0,
  checkedOut: true,
  defaultBranch: 'main',
  busy: false,
  isAdr: false,
  tree: false,
  ...over,
})
const fact = (over: Partial<PrFact> = {}): PrFact => ({ ...prFact(pr(), env()), ...over })
const ticket = (over: Partial<TicketFact> = {}): TicketFact => ({
  key: 'ticket:AB-1',
  id: 'AB-1',
  title: 'A ticket',
  state: 'started',
  ...over,
})
const facts = (prs: PrFact[] = [fact()], tickets: TicketFact[] = [ticket()]): Facts => ({ prs, tickets })

test('a PR record reads as a fact: an open PR of yours on the default branch, nothing waiting', () => {
  assert.deepEqual(prFact(pr(), env()), {
    key: 'pr:o/r#12',
    repo: 'o/r',
    number: 12,
    title: 'feat: a thing',
    mine: true,
    state: 'open',
    draft: false,
    head: 'aaaaaaa1',
    base: 'main',
    baseIsDefault: true,
    behind: false,
    mergeable: 'UNKNOWN',
    ci: 'none',
    review: 'none',
    waiting: 0,
    fixes: 0,
    drafts: 0,
    stacked: false,
    unlinked: false,
    tree: false,
    checkedOut: true,
    adr: false,
    busy: false,
  })
})

test('merged wins over closed, and closed alone is closed', () => {
  assert.equal(prFact(pr({ closed: true, merged: true }), env()).state, 'merged')
  assert.equal(prFact(pr({ closed: true, merged: false }), env()).state, 'closed')
  assert.equal(prFact(pr({ closed: true }), env()).state, 'closed')
})

test('CI is read from the checks of this head: red with its signature and failing checks, none for another head', () => {
  const red = prFact(
    pr({ ci: { sha: 'aaaaaaa1', state: 'failure', failing: ['lint', 'test'], sig: 'aaaaaaa1|lint@1,test@1' } }),
    env(),
  )
  assert.deepEqual([red.ci, red.ciSig, red.ciFailing], ['red', 'aaaaaaa1|lint@1,test@1', ['lint', 'test']])
  assert.equal(prFact(pr({ ci: { sha: 'aaaaaaa1', state: 'success' } }), env()).ci, 'green')
  assert.equal(prFact(pr({ ci: { sha: 'aaaaaaa1', state: 'pending' } }), env()).ci, 'pending')
  assert.equal(
    prFact(pr({ ci: { sha: 'an-older-head', state: 'failure', failing: ['lint'], sig: 's' } }), env()).ci,
    'none',
  )
})

test('review, waiting, stack and what the caller knows all land in their fields', () => {
  assert.equal(prFact(pr({ reviewDecision: 'APPROVED' }), env()).review, 'approved')
  assert.equal(prFact(pr({ reviewDecision: 'CHANGES_REQUESTED' }), env()).review, 'changes')
  assert.equal(prFact(pr({ reviewDecision: 'REVIEW_REQUIRED' }), env()).review, 'none')
  assert.equal(prFact(pr({ awaiting: 2, unresolved: 5 }), env()).waiting, 2)
  assert.equal(prFact(pr({ unresolved: 5 }), env()).waiting, 5) // a record from before awaiting was counted
  assert.equal(prFact(pr({ feedbackAt: '2026-01-02T00:00:00Z' }), env()).feedbackAt, '2026-01-02T00:00:00Z')
  const ref = (number: number) => ({
    repo: 'o/r',
    number,
    title: '',
    url: '',
    head: '',
    base: '',
    author: 'me',
    draft: false,
  })
  const f = prFact(
    pr({
      base: 'feat/below',
      behindBase: true,
      mergeable: 'CONFLICTING',
      unlinked: true,
      draft: true,
      mine: false,
      stack: [ref(11), ref(12)],
    }),
    env({ fixes: 2, drafts: 3, checkedOut: false, busy: true, isAdr: true, tree: true }),
  )
  assert.deepEqual(
    [
      f.baseIsDefault,
      f.behind,
      f.mergeable,
      f.unlinked,
      f.draft,
      f.mine,
      f.stacked,
      f.fixes,
      f.drafts,
      f.checkedOut,
      f.busy,
      f.adr,
      f.tree,
    ],
    [false, true, 'CONFLICTING', true, true, false, true, 2, 3, false, true, true, true],
  )
  assert.equal(prFact(pr({ stack: [ref(12)] }), env()).stacked, false)
})

test('an ADR PR is known by its title: the adr scope, or its number in a title not typed as a build', () => {
  for (const title of [
    'docs(adr): retries for the queue',
    'docs(ADR): retries',
    'ADR-0080: retries for the queue',
    'ADR 12 retries',
    'adr0081 retries',
    'docs: ADR-0080 retries',
    'docs(adr-0080): retries',
    'chore(docs,adr): renumber',
  ])
    assert.equal(isAdrPr({ title }), true, title)
  for (const title of [
    'feat: retries for the queue',
    'feat(queue): retries (ADR-0080)',
    'fix: build what ADR-0080 decided',
    'docs: the readme',
    'feat(quadrant): a chart',
    'Add a ladder',
  ])
    assert.equal(isAdrPr({ title }), false, title)
})

test("a ticket's state comes from Linear's state type", () => {
  const of = (stateType: string) => ticketFact({ id: 'AB-1', title: 'A ticket', stateType }).state
  assert.deepEqual(['triage', 'backlog', 'unstarted', 'started', 'completed', 'canceled', 'duplicate'].map(of), [
    'todo',
    'todo',
    'todo',
    'started',
    'done',
    'cancelled',
    'cancelled',
  ])
  assert.deepEqual(ticketFact({ id: 'AB-1', title: 'A ticket', stateType: 'started' }), {
    key: 'ticket:AB-1',
    id: 'AB-1',
    title: 'A ticket',
    state: 'started',
  })
})

test('every field an offer can depend on moves the signature', () => {
  const base = sigOf(facts())
  assert.match(base, /^[0-9a-f]{12}$/)
  assert.equal(sigOf(facts()), base)
  const flips: Partial<PrFact>[] = [
    { state: 'merged' },
    { draft: true },
    { head: 'bbbbbbb2' },
    { base: 'develop' },
    { behind: true },
    { mergeable: 'CONFLICTING' },
    { ci: 'red' },
    { ciSig: 'x' },
    { review: 'approved' },
    { waiting: 1 },
    { feedbackAt: '2026-01-02T00:00:00Z' },
    { fixes: 1 },
    { drafts: 1 },
    { unlinked: true },
    { tree: true },
  ]
  const seen = new Set([base])
  for (const f of flips) {
    const s = sigOf(facts([fact(f)]))
    assert.notEqual(s, base, JSON.stringify(f))
    seen.add(s)
  }
  assert.equal(seen.size, flips.length + 1) // and no two of them read the same
  assert.notEqual(sigOf(facts([fact()], [ticket({ state: 'done' })])), base)
  assert.notEqual(sigOf(facts([fact({ key: 'pr:o/r#13' })])), base)
})

test('what no offer depends on leaves the signature alone: busy, the title, a checkout, and the order of members', () => {
  const base = sigOf(facts())
  assert.equal(sigOf(facts([fact({ busy: true })])), base)
  assert.equal(sigOf(facts([fact({ title: 'another title' })], [ticket({ title: 'renamed' })])), base)
  assert.equal(sigOf(facts([fact({ checkedOut: false })])), base)
  const a = fact(),
    b = fact({ key: 'pr:o/r#13', number: 13, waiting: 2 }),
    t1 = ticket(),
    t2 = ticket({ key: 'ticket:AB-2', id: 'AB-2', state: 'todo' })
  assert.equal(sigOf(facts([a, b], [t1, t2])), sigOf(facts([b, a], [t2, t1])))
})

const one = (before: Partial<PrFact>, after: Partial<PrFact>) => changed(facts([fact(before)]), facts([fact(after)]))

test('nothing changed says nothing, and neither does a member that only one reading has', () => {
  assert.deepEqual(changed(facts(), facts()), [])
  assert.deepEqual(one({ busy: false, title: 'a' }, { busy: true, title: 'b' }), [])
  assert.deepEqual(changed(facts([], []), facts()), [])
  assert.deepEqual(changed(facts(), facts([], [])), [])
})

test('each fact that moved is one change, in a plain sentence', () => {
  assert.deepEqual(one({}, { head: 'bbbbbbb2c' }), [
    { key: 'pr:o/r#12', kind: 'push', text: '#12 has a new head (bbbbbbb)' },
  ])
  assert.deepEqual(one({ waiting: 1 }, { waiting: 4 }), [
    { key: 'pr:o/r#12', kind: 'feedback', text: '#12 got 3 new comments' },
  ])
  assert.deepEqual(
    one({}, { waiting: 1 }).map((c) => c.text),
    ['#12 got 1 new comment'],
  )
  assert.deepEqual(one({ feedbackAt: '2026-01-01T00:00:00Z' }, { feedbackAt: '2026-01-02T00:00:00Z' }), [
    { key: 'pr:o/r#12', kind: 'feedback', text: '#12 got new feedback' },
  ])
  assert.deepEqual(
    one({ waiting: 1, feedbackAt: '2026-01-01T00:00:00Z' }, { waiting: 2, feedbackAt: '2026-01-02T00:00:00Z' }).map(
      (c) => c.kind,
    ),
    ['feedback'],
  ) // once, not twice
  assert.deepEqual(one({ waiting: 3 }, { waiting: 1 }), []) // answered: nothing arrived
  assert.deepEqual(one({ mergeable: 'MERGEABLE' }, { mergeable: 'CONFLICTING' }), [
    { key: 'pr:o/r#12', kind: 'conflict', text: '#12 now conflicts with its base' },
  ])
  assert.deepEqual(one({ mergeable: 'CONFLICTING' }, { mergeable: 'MERGEABLE' }), [
    { key: 'pr:o/r#12', kind: 'conflict-gone', text: '#12 no longer conflicts with its base' },
  ])
  assert.deepEqual(one({ mergeable: 'CONFLICTING' }, { mergeable: 'UNKNOWN' }), [])
  assert.deepEqual(one({ mergeable: 'UNKNOWN' }, { mergeable: 'MERGEABLE' }), [])
  assert.deepEqual(one({ base: 'feat/below' }, { base: 'feat/below', behind: true }), [
    { key: 'pr:o/r#12', kind: 'behind', text: '#12 is behind its base (feat/below moved)' },
  ])
  assert.deepEqual(one({}, { review: 'approved' }), [{ key: 'pr:o/r#12', kind: 'approved', text: '#12 was approved' }])
  assert.deepEqual(
    one({ number: 11, adr: true }, { number: 11, adr: true, review: 'approved' }).map((c) => c.text),
    ['#11 (the ADR) was approved'],
  )
  assert.deepEqual(one({ review: 'approved' }, { review: 'changes' }), [
    { key: 'pr:o/r#12', kind: 'changes-requested', text: 'Changes were requested on #12' },
  ])
  assert.deepEqual(one({ review: 'approved' }, { review: 'none' }), [])
  assert.deepEqual(one({}, { fixes: 2 }), [
    { key: 'pr:o/r#12', kind: 'fixes', text: '#12 has 2 fixes waiting for Publish' },
  ])
  assert.deepEqual(
    one({ fixes: 2 }, {}).map((c) => c.kind),
    ['fixes'],
  )
  assert.deepEqual(one({}, { drafts: 1 }), [
    { key: 'pr:o/r#12', kind: 'drafts', text: '#12 has 1 drafted reply not posted yet' },
  ])
  assert.deepEqual(
    one({ drafts: 1 }, {}).map((c) => c.kind),
    ['drafts'],
  )
})

test('CI: red is news when it turns red or is another red; green when it turns green', () => {
  assert.deepEqual(one({ ci: 'pending' }, { ci: 'red', ciSig: 'a', ciFailing: ['lint', 'test'] }), [
    { key: 'pr:o/r#12', kind: 'ci-red', text: 'CI turned red on #12: lint, test' },
  ])
  assert.deepEqual(one({ ci: 'red', ciSig: 'a' }, { ci: 'red', ciSig: 'a' }), []) // the same red, read again
  assert.deepEqual(one({ ci: 'red', ciSig: 'a' }, { ci: 'red', ciSig: 'b', ciFailing: ['lint'] }), [
    { key: 'pr:o/r#12', kind: 'ci-red', text: 'CI failed again on #12: lint' },
  ])
  assert.deepEqual(one({ ci: 'red', ciSig: 'a' }, { ci: 'green' }), [
    { key: 'pr:o/r#12', kind: 'ci-green', text: 'CI is green on #12' },
  ])
  assert.deepEqual(one({ ci: 'red', ciSig: 'a' }, { ci: 'pending' }), []) // a re-run started: no verdict yet
  assert.deepEqual(one({ ci: 'green' }, { ci: 'green' }), [])
})

test('a PR that was merged or closed says only that', () => {
  assert.deepEqual(one({}, { state: 'merged', head: 'bbbbbbb2', ci: 'green', fixes: 1 }), [
    { key: 'pr:o/r#12', kind: 'merged', text: '#12 was merged into main' },
  ])
  assert.deepEqual(one({}, { state: 'closed' }), [
    { key: 'pr:o/r#12', kind: 'closed', text: '#12 was closed without being merged' },
  ])
  assert.deepEqual(
    one({ state: 'closed' }, { state: 'merged' }).map((c) => c.kind),
    ['merged'],
  ) // the first reading didn't know yet
  assert.deepEqual(one({ state: 'merged' }, { state: 'merged' }), [])
})

test('a ticket done or cancelled in Linear is a change; started is not', () => {
  const t = (before: TicketFact['state'], after: TicketFact['state']) =>
    changed(facts([], [ticket({ state: before })]), facts([], [ticket({ state: after })]))
  assert.deepEqual(t('started', 'done'), [{ key: 'ticket:AB-1', kind: 'ticket-done', text: 'AB-1 is done in Linear' }])
  assert.deepEqual(t('todo', 'cancelled'), [
    { key: 'ticket:AB-1', kind: 'ticket-cancelled', text: 'AB-1 was cancelled in Linear' },
  ])
  assert.deepEqual(t('todo', 'started'), [])
})

test('several PRs: each change names its own', () => {
  const a = fact(),
    b = fact({ key: 'pr:o/r#13', number: 13 })
  assert.deepEqual(
    changed(
      facts([a, b]),
      facts([
        { ...b, mergeable: 'CONFLICTING' },
        { ...a, waiting: 2 },
      ]),
    ).map((c) => [c.key, c.kind]),
    [
      ['pr:o/r#13', 'conflict'],
      ['pr:o/r#12', 'feedback'],
    ],
  )
})
