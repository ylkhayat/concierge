import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ciAsk, ciOf, type Check } from './ci.ts'
import { prStatesIn } from './exec.ts'

const run = (
  name: string,
  conclusion: string | null,
  startedAt: string,
  status = conclusion ? 'COMPLETED' : 'IN_PROGRESS',
): Check => ({ __typename: 'CheckRun', name, conclusion, startedAt, status })
const ctx = (context: string, state: string, createdAt = 't1'): Check => ({
  __typename: 'StatusContext',
  context,
  state,
  createdAt,
})

test('no checks at all: nothing to say', () => assert.equal(ciOf('h', []), undefined))

test('all green: success', () =>
  assert.equal(ciOf('h', [run('lint', 'SUCCESS', 't1'), run('test', 'SUCCESS', 't1')])?.state, 'success'))

test('a run cancelled because a newer one replaced it is not red (#5846: 18 CANCELLED, rollup FAILURE)', () => {
  const r = ciOf('h', [
    run('lint', 'CANCELLED', 't1'),
    run('test', 'CANCELLED', 't1'),
    run('lint', 'SUCCESS', 't2'),
    run('test', 'SUCCESS', 't2'),
  ])
  assert.equal(r?.state, 'success')
})

test('only cancelled checks, the new run not reported yet: pending, never red', () =>
  assert.equal(ciOf('h', [run('lint', 'CANCELLED', 't1')])?.state, 'pending'))

test('a cancelled run later than a real verdict does not erase it', () => {
  assert.equal(ciOf('h', [run('test', 'FAILURE', 't1'), run('test', 'CANCELLED', 't2')])?.state, 'failure')
  assert.equal(ciOf('h', [run('test', 'SUCCESS', 't1'), run('test', 'CANCELLED', 't2')])?.state, 'success')
})

test('a re-run that passed replaces the failure it repeats', () =>
  assert.equal(ciOf('h', [run('test', 'FAILURE', 't1'), run('test', 'SUCCESS', 't2')])?.state, 'success'))

test('a re-run still going: pending, the old failure no longer counts', () =>
  assert.equal(ciOf('h', [run('test', 'FAILURE', 't1'), run('test', null, 't2')])?.state, 'pending'))

test('a re-run that failed again is another failure: a new signature', () => {
  const a = ciOf('h', [run('test', 'FAILURE', 't1')]),
    b = ciOf('h', [run('test', 'FAILURE', 't1'), run('test', 'FAILURE', 't2')])
  assert.equal(a?.state, 'failure')
  assert.equal(b?.state, 'failure')
  assert.notEqual(a?.sig, b?.sig)
})

test('the same failure read twice has the same signature, in any order', () => {
  const x = [run('a', 'FAILURE', 't1'), run('b', 'FAILURE', 't1'), run('c', 'SUCCESS', 't1')]
  assert.equal(ciOf('h', x)?.sig, ciOf('h', [...x].reverse())?.sig)
  assert.deepEqual(ciOf('h', x)?.failing, ['a', 'b'])
})

test('a different head with the same failing checks is another failure', () => {
  const x = [run('a', 'FAILURE', 't1')]
  assert.notEqual(ciOf('h1', x)?.sig, ciOf('h2', x)?.sig)
})

test('one red among greens and runs still going: red wins', () =>
  assert.equal(
    ciOf('h', [run('a', 'SUCCESS', 't1'), run('b', null, 't1'), run('c', 'TIMED_OUT', 't1')])?.state,
    'failure',
  ))

test('skipped and neutral checks never decide', () => {
  assert.equal(
    ciOf('h', [run('a', 'SKIPPED', 't1'), run('b', 'NEUTRAL', 't1'), run('c', 'SUCCESS', 't1')])?.state,
    'success',
  )
})

test('commit statuses: error is red, pending runs, success is green', () => {
  assert.equal(ciOf('h', [ctx('deploy', 'ERROR')])?.state, 'failure')
  assert.equal(ciOf('h', [ctx('deploy', 'PENDING')])?.state, 'pending')
  assert.equal(ciOf('h', [ctx('deploy', 'SUCCESS'), run('t', 'SUCCESS', 't1')])?.state, 'success')
})

test('queued (not started) is pending, not green', () =>
  assert.equal(ciOf('h', [run('a', null, '', 'QUEUED')])?.state, 'pending'))

test('the CI ask: every red PR with its failing checks, a marked fix per branch, never a push', () => {
  const one = ciAsk('o/r', [{ number: 7, head: 'feat-x', failing: ['lint', 'test (a)'] }], false)
  assert.match(one, /#7 \(feat-x\): lint, test \(a\)/)
  assert.match(one, /git update-ref refs\/concierge\/fix\/<branch> HEAD/)
  assert.match(one, /Don't push/)
  assert.match(one, /gh run rerun <run id> --failed -R o\/r/)
  assert.doesNotMatch(one, /PR #N: marked/) // a single PR ends in prose
  const st = ciAsk(
    'o/r',
    [
      { number: 1, head: 'a' },
      { number: 2, head: 'b', failing: ['x'] },
    ],
    true,
  )
  assert.match(st, /CI fails on 2 PRs/)
  assert.match(st, /#1 \(a\): see its checks/)
  assert.match(st, /inherits from a PR below/)
  assert.match(st, /PR #N: marked/) // the pass's per-PR word feeds byStack
  // every outcome it may write is one exec.ts parses: an unparsed line leaves the PR's state stale
  const words = [...st.matchAll(/`(PR #N: [^`]+)`/g)].map((m) => m[1].replace('#N', '#5'))
  assert.deepEqual(
    words.map((w) => prStatesIn(w)[0]?.state),
    ['marked', 'clean', 'yours'],
  )
})

// #6042: develop broke after the BIMS merge; Fix CI said "nothing to fix on this PR", handed it to #5869's agent (never done)
// and said so again on every click. A person's own agent then found the causes on develop and fixed them on #5869
test('the CI ask owns an inherited failure: base checked, fixed where it came from, never handed off; repeats are causes', () => {
  for (const stacked of [false, true]) {
    const a = ciAsk('o/r', [{ number: 6042, head: 'fix/x', failing: ['backend-2', 'lint'] }], stacked)
    assert.match(a, /never an answer on its own/)
    assert.match(a, /gh run list -b <base> -R o\/r/) // is the base red the same way
    assert.match(a, /on the open PR of mine that brought it in/) // fixed at its source, marked for its Publish
    assert.match(a, /else on this PR as the smallest change/)
    assert.match(a, /Never hand a failure to another PR's agent/)
    assert.match(a, /the same one again is a cause to find/) // runner shutdown three times is not flaky
    assert.match(a, /leave a watch/) // a run in progress: watched, not re-asked
    assert.match(a, /Don't push/)
    assert.doesNotMatch(a, /asked about the same red before/) // a first ask isn't told it failed before
  }
  // the same red, asked again (#6042, four clicks): told its last answer didn't work, per PR and up front
  const again = ciAsk(
    'o/r',
    [
      { number: 6042, head: 'fix/x', failing: ['lint'], again: true },
      { number: 1, head: 'a' },
    ],
    true,
  )
  assert.match(again, /^You were asked about the same red before/)
  assert.match(again, /#6042 \(fix\/x\): lint \(asked before, still the same red\)/)
  assert.match(again, /#1 \(a\): see its checks\n/)
})

test('a repository gate decides: a check it does not wait on (autofix) never turns it red (#5853)', () => {
  const x = [run('autofix', 'FAILURE', 't1'), run('lint', 'SUCCESS', 't1'), run('CI passed', 'SUCCESS', 't2')]
  assert.equal(ciOf('h', x)?.state, 'failure') // without the gate every check counts
  assert.equal(ciOf('h', x, 'CI passed')?.state, 'success')
})

test('the gate red: red, and the failing checks under it are named for the fix (not just the gate)', () => {
  const r = ciOf(
    'h',
    [run('test (a)', 'FAILURE', 't1'), run('lint', 'SUCCESS', 't1'), run('CI passed', 'FAILURE', 't2')],
    'CI passed',
  )
  assert.equal(r?.state, 'failure')
  assert.deepEqual(r?.failing, ['test (a)'])
  assert.match(r!.sig!, /^h\|CI passed@t2$/) // the gate's run is which red this is: a re-run of it is another
})

test('the gate still running, or cancelled with no other verdict: pending; a newer gate run decides', () => {
  assert.equal(ciOf('h', [run('test', 'FAILURE', 't1'), run('CI passed', null, 't2')], 'CI passed')?.state, 'pending')
  assert.equal(ciOf('h', [run('CI passed', 'CANCELLED', 't1')], 'CI passed')?.state, 'pending')
  assert.equal(
    ciOf('h', [run('CI passed', 'FAILURE', 't1'), run('CI passed', 'SUCCESS', 't2')], 'CI passed')?.state,
    'success',
  )
})

test('the gate named but not in this run (not reported yet, or the repo dropped it): every check counts', () => {
  assert.equal(ciOf('h', [run('test', 'FAILURE', 't1')], 'CI passed')?.state, 'failure')
  assert.equal(ciOf('h', [run('test', 'SUCCESS', 't1')], 'CI passed')?.state, 'success')
})
