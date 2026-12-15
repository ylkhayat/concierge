import test from 'node:test'
import assert from 'node:assert/strict'
import { fitOf, offerOf, rulesOf, type OfferInput } from './offer.ts'
import { prKey, type Direction, type Facts, type Move, type Now, type PrFact } from './contract.ts'

const pr = (over: Partial<PrFact> = {}): PrFact => {
  const number = over.number ?? 12,
    repo = over.repo ?? 'o/r'
  return {
    key: prKey(repo, number),
    repo,
    number,
    title: `AB-1 change ${number}`,
    mine: true,
    state: 'open',
    draft: false,
    head: 'aaa',
    base: 'main',
    baseIsDefault: true,
    behind: false,
    mergeable: 'MERGEABLE',
    ci: 'pending',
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
    ...over,
  }
}
const facts = (...prs: PrFact[]): Facts => ({ prs, tickets: [] })
const KEY = prKey('o/r', 12)
const now: Now = { who: 'nobody', state: 'done', line: 'Nothing waits on you here', tone: 'ok' }
const step = (act: Move['act'], text: string, over: Partial<Move> = {}): Move => ({ act, need: 'must', text, ...over })
const ciWatch = step('watch', 'Wait for CI', { cond: 'ci-green' })
const dir = (title: string, steps: Move[], recommended = false): Direction => ({
  title,
  steps,
  ...(recommended && { recommended }),
})
const offer = (f: Facts, directions: Direction[] = [], over: Partial<OfferInput> = {}) =>
  offerOf({ facts: f, sig: 's1', pr: KEY, answer: { id: 'a1', directions }, now, ...over })
const acts = (o: ReturnType<typeof offer>) =>
  o.directions.map((d) => `${d.by}:${d.steps.map((s) => s.action ?? s.act).join('+')}`)

test("a conflict: Concierge offers the rebase first, and the agent's CI watch becomes that rebase, never a watch", () => {
  const f = facts(pr({ mergeable: 'CONFLICTING', ci: 'none' }))
  const fit = fitOf(ciWatch, f, { pr: KEY, earlier: [] })
  assert.equal(fit.fit, 'blocked')
  assert.deepEqual(fit.fit === 'blocked' && [fit.past?.act, fit.past?.action, fit.past?.pr, fit.past?.need], [
    'action',
    'smart-rebase',
    12,
    'must',
  ])
  // alone, the replaced watch is the rule's rebase: shown once, as Concierge's, and the watch is said, not dropped in silence
  const o = offer(f, [dir('Wait for CI', [ciWatch], true)])
  assert.deepEqual(acts(o), ['concierge:smart-rebase'])
  assert.equal(o.directions[0].recommended, true)
  assert.match(o.gone[0].why, /conflicts with its base/)
  // with more to do after it, the agent's direction stays, the rebase in the watch's place
  const o2 = offer(f, [
    dir('CI then merge', [
      ciWatch,
      step('watch', 'Wait for CI again', { cond: 'ci-green', pr: 12 }),
      step('agent', 'Tell the reviewers'),
    ]),
  ])
  assert.deepEqual(acts(o2), ['concierge:smart-rebase', 'agent:smart-rebase+agent']) // two watches blocked by one conflict: one rebase
  assert.ok(!o2.directions.some((d) => d.steps.some((s) => s.act === 'watch')))
  // a rebase Concierge can't run is no way past it: the watch is gone, with both reasons
  const o3 = offer(facts(pr({ mergeable: 'CONFLICTING', ci: 'none', checkedOut: false })), [
    dir('Wait for CI', [ciWatch]),
  ])
  assert.ok(!o3.directions.some((d) => d.by === 'agent'))
  assert.match(o3.gone[0].why, /conflicts.*isn't checked out/)
})

test("a stacked PR: no CI runs on it, so the agent's CI watch is gone with that reason", () => {
  const o = offer(facts(pr({ base: 'feat/below', baseIsDefault: false, stacked: true, ci: 'none' })), [
    dir('Wait for CI', [ciWatch]),
  ])
  assert.deepEqual(o.directions, [])
  assert.deepEqual(
    o.gone.map((g) => [g.dir, g.act]),
    [['Wait for CI', 'watch']],
  )
  assert.match(o.gone[0].why, /#12 is stacked on feat\/below: no CI runs/)
  assert.equal(fitOf(ciWatch, facts(pr({ ci: 'none' })), { pr: KEY, earlier: [] }).fit, 'obsolete') // nobody waits: the sync brings it
  assert.match(
    (fitOf(ciWatch, facts(pr({ ci: 'green' })), { pr: KEY, earlier: [] }) as { why: string }).why,
    /already green/,
  )
  assert.equal(
    fitOf(step('watch', 'Deploy is up', { check: 'curl -sf localhost' }), facts(pr({ ci: 'green' })), {
      pr: KEY,
      earlier: [],
    }).fit,
    'obsolete',
  ) // nor for a shell check
})

test('a merged PR offers nothing: everything the agent offered is gone, saying it was merged', () => {
  const o = offer(facts(pr({ state: 'merged', fixes: 2, behind: true })), [
    dir('Publish', [step('publish', 'Push the fixes'), step('action', 'Mark ready', { action: 'ready' })], true),
    dir('Watch', [
      ciWatch,
      step('watch', 'Until merged', { cond: 'merged' }),
      step('agent', 'Then tidy up'),
      step('job', 'Run the suite', { run: 'npm test' }),
    ]),
  ])
  assert.deepEqual(o.directions, [])
  assert.equal(o.gone.length, 6)
  for (const g of o.gone) assert.match(g.why, /#12 was merged/)
  assert.match(
    (fitOf(step('agent', 'Fix it'), facts(pr({ state: 'closed' })), { pr: KEY, earlier: [] }) as { why: string }).why,
    /#12 was closed/,
  )
  // a question to you and a handover away from it still stand; a handover to a merged PR doesn't
  const f = facts(pr({ state: 'merged' }), pr({ number: 13, state: 'merged' }))
  assert.equal(
    fitOf(step('decide', 'Keep the flag?', { options: [{ label: 'Yes' }] }), f, { pr: KEY, earlier: [] }).fit,
    'ok',
  )
  assert.equal(fitOf(step('handover', 'Follow up', { to: 'new' }), f, { pr: KEY, earlier: [] }).fit, 'ok')
  assert.equal(fitOf(step('handover', 'Carry on there', { to: '#13' }), f, { pr: KEY, earlier: [] }).fit, 'obsolete')
})

test("publish: gone when nothing is held; with fixes it is Concierge's, and the agent's same publish is not shown twice", () => {
  const pub = dir('Publish', [step('publish', 'Push and reply')], true)
  const none = offer(facts(pr()), [pub])
  assert.deepEqual(none.directions, [])
  assert.match(none.gone[0].why, /nothing to push or post/)
  const held = offer(facts(pr({ fixes: 2, drafts: 1 })), [pub])
  assert.deepEqual(acts(held), ['concierge:publish'])
  assert.equal(held.directions[0].title, 'Publish: push 2 fixes and post 1 reply on #12')
  assert.equal(held.directions[0].steps[0].force, false)
  assert.equal(held.directions[0].recommended, true) // the agent's pick, now the rule's
  assert.deepEqual(held.gone, [])
  // a force-push is not the rule's publish: it stays the agent's
  assert.deepEqual(
    acts(
      offer(facts(pr({ fixes: 1 })), [
        dir('Force', [step('publish', 'Force-push the rebased branch', { force: true })]),
      ]),
    ),
    ['concierge:publish', 'agent:publish'],
  )
  // held fixes on a conflicting PR: the rebase, not a publish that can't land
  const stuck = offer(facts(pr({ fixes: 1, mergeable: 'CONFLICTING' })), [pub])
  assert.deepEqual(acts(stuck), ['concierge:smart-rebase'])
})

test('an action is checked against the facts: ready on a PR that is no draft is gone with the reason', () => {
  const o = offer(facts(pr()), [dir('Ready', [step('action', 'Mark it ready', { action: 'ready' })])])
  assert.deepEqual(o.directions, [])
  assert.match(o.gone[0].why, /#12 isn't a draft/)
  const fit = (action: string, over: Partial<PrFact> = {}, m: Partial<Move> = {}) =>
    fitOf(step('action', 'x', { action, ...m }), facts(pr(over), pr({ number: 13, draft: true })), {
      pr: KEY,
      earlier: [],
    })
  assert.equal(fit('ready', { draft: true }).fit, 'ok')
  assert.equal(fit('ready', {}, { pr: 13 }).fit, 'ok') // the PR it names, not the one the answer is about
  assert.match((fit('smart-rebase') as { why: string }).why, /up to date with its base/)
  assert.equal(fit('smart-rebase', { behind: true }).fit, 'ok')
  assert.deepEqual(fit('smart-rebase', { behind: true, checkedOut: false }), {
    fit: 'blocked',
    why: "o/r isn't checked out on this machine, so Concierge can't work on #12",
  })
  assert.equal(fit('smart-rebase', { behind: true, mine: false }).fit, 'obsolete')
  assert.equal(fit('fix-ci', { ci: 'red' }).fit, 'ok')
  assert.match((fit('fix-ci', { ci: 'green' }) as { why: string }).why, /CI is green on #12/)
  assert.equal(fit('rerun-ci', { ci: 'none' }).fit, 'obsolete')
  assert.equal(fit('link-stack').fit, 'obsolete')
  assert.equal(fit('link-stack', { unlinked: true }).fit, 'ok')
  assert.equal(fit('straighten-stack').fit, 'obsolete')
  assert.equal(fit('straighten-stack', { tree: true }).fit, 'ok')
  assert.equal(fit('explain').fit, 'ok')
  assert.match((fit('teleport') as { why: string }).why, /Concierge has no action called teleport/)
})

test('a step after agent work waits for it: job, agent, publish keeps the publish, after the agent step', () => {
  const steps = [
    step('job', 'Run the eval', { run: 'npm run eval' }),
    step('agent', 'Fix what the eval shows'),
    step('publish', 'Push the fix'),
  ]
  const o = offer(facts(pr()), [dir('Eval and fix', steps)])
  assert.deepEqual(
    o.directions[0].steps.map((s) => [s.act, s.after]),
    [
      ['job', undefined],
      ['agent', undefined],
      ['publish', 'Fix what the eval shows'],
    ],
  )
  assert.deepEqual(o.gone, [])
  // planGo's agentFirst: agent work before the first job holds every job, watch and side quest back
  const first = [
    step('agent', 'Fix it'),
    step('job', 'Evaluate', { run: 'npm run eval' }),
    step('side', 'Fix the lockfile'),
  ]
  assert.deepEqual(
    first.map((m, i) => fitOf(m, facts(pr()), { pr: KEY, earlier: first.slice(0, i) })),
    [{ fit: 'ok' }, { fit: 'deferred', after: 'Fix it' }, { fit: 'deferred', after: 'Fix it' }],
  )
  assert.equal(fitOf(steps[0], facts(pr()), { pr: KEY, earlier: [] }).fit, 'ok')
})

test('an approved ADR with nothing built offers the build, recommended; a merged one moves the build off its branch', () => {
  const adr = pr({ number: 5, adr: true, review: 'approved', title: 'ADR: one queue' })
  const [d] = rulesOf(facts(adr), { pr: adr.key })
  assert.equal(d.title, 'The ADR is approved: build it')
  assert.equal(d.by, 'concierge')
  assert.equal(d.recommended, true)
  assert.deepEqual(
    d.steps.map((s) => s.act),
    ['agent'],
  )
  assert.match(d.steps[0].text, /stacked on #5's branch/)
  assert.match(rulesOf(facts({ ...adr, state: 'merged' }), {})[0].steps[0].text, /on the default branch/)
  assert.equal(
    offer(facts(adr), [dir('Wait for review', [step('agent', 'Answer the last comment')])], { pr: adr.key })
      .directions[0].recommended,
    true,
  )
  assert.deepEqual(rulesOf(facts({ ...adr, review: 'none' }), {}), []) // not decided yet
  assert.deepEqual(rulesOf(facts(adr, pr()), {}), []) // a build exists
  // never cut by the three-direction limit
  assert.ok(rulesOf(facts({ ...adr, behind: true, ci: 'red', drafts: 1, draft: true }), {}).some((x) => x.recommended))
  const moved = rulesOf(
    facts({ ...adr, state: 'merged' }, pr({ baseIsDefault: false, base: 'adr/one-queue', behind: true })),
    { pr: KEY },
  )
  assert.deepEqual(
    moved.map((x) => [x.title, x.steps[0].action]),
    [['The ADR merged: move #12 onto the default branch', 'smart-rebase']],
  )
})

test("Concierge's rules, in order, three at most, only on your open PRs nothing is at work on", () => {
  const titles = (...prs: PrFact[]) => rulesOf(facts(...prs), { pr: KEY }).map((d) => d.title)
  assert.deepEqual(titles(pr({ behind: true, ci: 'red', drafts: 1, draft: true, review: 'approved' })), [
    'Rebase #12 onto its base',
    'Fix CI on #12',
    'Publish: post 1 reply on #12',
  ])
  assert.deepEqual(titles(pr({ draft: true, review: 'approved', unlinked: true, tree: true })), [
    'Mark #12 ready',
    'Link #12 into its stack',
    "Restack #12's stack into one line",
  ])
  assert.deepEqual(
    titles(
      pr({ behind: true, busy: true }),
      pr({ number: 13, behind: true, mine: false }),
      pr({ number: 14, behind: true, state: 'closed' }),
    ),
    [],
  )
  // a stack's reds: Fix CI once, on the lowest, naming the rest
  const stack = rulesOf(facts(pr({ stacked: true, ci: 'red' }), pr({ number: 13, stacked: true, ci: 'red' })), {
    pr: prKey('o/r', 13),
  })
  assert.deepEqual(
    stack.map((d) => d.title),
    ['Fix CI on #12'],
  )
  assert.match(stack[0].why!, /lowest red PR of its stack: #13/)
  assert.deepEqual(titles(pr({ ci: 'red', fixes: 1 })), ['Publish: push 1 fix on #12']) // its fix is held: Publish, not another fix
})

test('the epoch follows the facts and the answer: equal inputs, equal epoch', () => {
  const f = facts(pr())
  assert.equal(offer(f).epoch, offer(f).epoch)
  assert.notEqual(offer(f).epoch, offer(f, [], { sig: 's2' }).epoch)
  assert.notEqual(offer(f).epoch, offer(f, [], { answer: { id: 'a2', directions: [] } }).epoch)
  assert.notEqual(offer(f).epoch, offer(f, [], { answer: undefined }).epoch)
  const replan = { state: 'due' as const, why: 'new comments' },
    go = { id: 'g', dir: 'd', at: 't', steps: [], results: [] }
  const o = offer(f, [], { replan, go })
  assert.deepEqual([o.now, o.replan, o.go], [now, replan, go])
})

test('a direction with only an obsolete step disappears; one with an ok step keeps it and lists the other as gone', () => {
  const ready = step('action', 'Mark it ready', { action: 'ready', need: 'should' })
  const o = offer(facts(pr()), [
    dir('Ready', [ready], true),
    dir('Tell and ready', [
      step('agent', 'Tell the reviewers'),
      { ...ready, text: 'Then mark it ready' },
      step('decide', 'Squash?', { options: [{ label: 'Yes' }] }),
    ]),
  ])
  assert.deepEqual(acts(o), ['agent:agent+ready+decide'])
  assert.equal(o.directions[0].steps[1].after, 'Tell the reviewers')
  // the step after agent work waits for it (not judged yet); the lone one is gone
  assert.deepEqual(
    o.gone.map((g) => [g.dir, g.text]),
    [['Ready', 'Mark it ready']],
  )
  const o2 = offer(facts(pr()), [dir('Ready and tell', [ready, step('agent', 'Tell the reviewers')])])
  assert.deepEqual(acts(o2), ['agent:agent'])
  assert.deepEqual(
    o2.gone.map((g) => [g.dir, g.act, g.text]),
    [['Ready and tell', 'action', 'Mark it ready']],
  )
  assert.equal(o2.directions[0].recommended, true) // the only one left
  assert.ok(o2.directions[0].steps[0].id)
  // only questions left of a plan whose must step is gone: gone as a whole
  const o3 = offer(facts(pr()), [
    dir('Ready', [{ ...ready, need: 'must' }, step('decide', 'Squash?', { options: [{ label: 'Yes' }] })]),
  ])
  assert.deepEqual(o3.directions, [])
  assert.equal(o3.gone.length, 2)
})

test('nobody waits: a wait for a review is dropped with what came after it, and a long job is never the recommended way', () => {
  const o = offer(facts(pr({ ci: 'green' })), [
    dir(
      'Wait for the re-review',
      [
        step('watch', 'They review #12 again', { check: 'gh api x' }),
        step('agent', 'Read the new review and fix what it raises'),
      ],
      true,
    ),
  ])
  assert.deepEqual(o.directions, [])
  assert.deepEqual(
    o.gone.map((g) => g.act),
    ['watch', 'agent'],
  )
  const j = offer(facts(pr({ ci: 'green' })), [
    dir('Eval', [step('job', 'Eval', { run: 'x', for: 40 })], true),
    dir('Quick', [step('job', 'Lint', { run: 'y', for: 2 })]),
  ])
  assert.deepEqual(
    j.directions.map((d) => [d.title, !!d.recommended]),
    [
      ['Eval', false],
      ['Quick', true],
    ],
  )
})

test('a handover to a ticket that is done or cancelled becomes a new follow-up ticket that names it', () => {
  const f: Facts = { prs: [pr()], tickets: [{ key: 'ticket:AB-1', id: 'AB-1', title: 't', state: 'cancelled' }] }
  const o = offer(f, [
    dir('Hand it on', [step('handover', 'Tidy the prompts', { to: 'ab-1', brief: 'Drop the old wording' })]),
  ])
  const s = o.directions.flatMap((d) => d.steps).find((x) => x.act === 'handover')!
  assert.equal(s.to, 'new')
  assert.match(s.brief!, /^Follow-up of AB-1 \(cancelled\)/)
  assert.match(s.text, /follow-up of AB-1/)
})

test('a PR rebased here and held offers Publish for it, never the rebase again', () => {
  const o = offer(facts(pr({ behind: true, mergeable: 'CONFLICTING', rebased: true })))
  const texts = o.directions.flatMap((d) => d.steps.map((x) => `${x.act}:${x.text}`)).join(' | ')
  assert.match(texts, /publish:Publish #\d+: push its rebase/)
  assert.doesNotMatch(texts, /Rebase #/)
})
