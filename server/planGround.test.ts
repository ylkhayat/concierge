import assert from 'node:assert/strict'
import { test } from 'node:test'
import { groundMd, groundNote, groundOf, held, pathOf, tiesOf } from './planGround.ts'
import type { Op, Plan } from './planOps.ts'

const repo = new Set(['server/accounts.ts', 'server/signin.ts', 'src/settings/Accounts.tsx'])
const has = (p: string) => repo.has(p)
const RAW = {
  findings: [
    {
      id: 'f1',
      kind: 'exists',
      text: 'Accounts are added and removed through one route file',
      files: ['server/accounts.ts'],
    },
    {
      id: 'f2',
      kind: 'missing',
      text: 'No account can be paused',
      files: ['./server/signin.ts:42', 'server/pause.ts'],
    },
    { id: 'f3', kind: 'blocks', text: 'The page is one 1,500 line file', files: ['src/settings/Accounts.tsx#L10-L40'] },
  ],
  directions: [
    {
      id: 'd1',
      title: 'Shortest: a paused flag',
      how: 'One field on the account, read where runs are placed',
      cost: '2 days',
      leaves: 'No history of pauses',
    },
    {
      id: 'd2',
      title: 'With seams: an account state machine',
      how: 'States with their moves, then the flag on it',
      cost: '5 days',
      leaves: 'Nothing',
    },
  ],
}
const plan = (over: Partial<Plan> = {}) => ({ nodes: [], ...over }) as unknown as Plan
const add = (over: object = {}): Op =>
  ({ op: 'add', id: 't1', kind: 'ticket', title: 'Pause an account', ...over }) as Op

test('an assessment keeps each finding with the files that are really there, and needs directions to choose between', () => {
  const { ground, refused } = groundOf(RAW, has, 'abc123def456', '2026-12-25T00:00:00Z')
  assert.deepEqual(refused, [])
  assert.deepEqual(
    ground!.findings.map((f) => [f.id, f.kind, f.files]),
    [
      ['f1', 'exists', ['server/accounts.ts']],
      ['f2', 'missing', ['server/signin.ts']], // the line number is dropped, the file that is not there too
      ['f3', 'blocks', ['src/settings/Accounts.tsx']],
    ],
  )
  assert.equal(ground!.sha, 'abc123def456')
  assert.equal(ground!.chosen, undefined)
})

test('a finding with nothing in the repository behind it is refused, and said why', () => {
  const r = groundOf(
    {
      ...RAW,
      findings: [
        ...RAW.findings,
        { id: 'f4', text: 'Billing already handles it', files: ['server/billing.ts'] },
        { id: 'f5', text: 'It is simple' },
      ],
    },
    has,
    'abc',
    'now',
  )
  assert.deepEqual(
    r.ground!.findings.map((f) => f.id),
    ['f1', 'f2', 'f3'],
  )
  assert.match(r.refused[0], /finding f4: server\/billing\.ts is not in the repository/)
  assert.match(r.refused[1], /finding f5: it names no file/)
  // nothing real at all, or one way only: no assessment
  assert.equal(
    groundOf({ findings: [{ text: 'x', files: ['nope.ts'] }], directions: RAW.directions }, has, 'a', 'n').ground,
    undefined,
  )
  // one way only: what was read is kept, and the directions are asked again
  const one = groundOf({ ...RAW, directions: [RAW.directions[0]] }, has, 'a', 'n')
  assert.equal(one.ground!.findings.length > 0, true)
  assert.equal(one.ground!.directions.length, 1)
  assert.match(one.refused.at(-1)!, /findings are kept.*at least two directions/)
  // then only the directions come, named the planner's own way: the findings stay
  const two = groundOf(
    { directions: [{ name: 'Shortest', summary: 'a flag' }, 'More control: a table'] },
    has,
    'a',
    'n',
    one.ground,
  )
  assert.deepEqual(two.ground!.findings, one.ground!.findings)
  assert.deepEqual(
    two.ground!.directions.map((d) => [d.title, d.how]),
    [
      ['Shortest', 'a flag'],
      ['More control: a table', ''],
    ],
  )
  assert.deepEqual(two.refused, [])
})

test('a path never leaves the repository', () => {
  assert.equal(pathOf('../../etc/passwd'), undefined)
  assert.equal(pathOf('/etc/passwd'), undefined)
  assert.equal(pathOf('server/'), undefined)
  assert.equal(pathOf('./server/a.ts:12'), 'server/a.ts')
})

test('a ticket waits for the assessment, then for the direction, and names its finding', () => {
  const g = groundOf(RAW, has, 'abc', 'now').ground!
  assert.match(held(plan(), add(), true)!, /no ticket before the code is read/)
  assert.match(
    held(plan({ ground: g }), add(), true)!,
    /no ticket before a direction is chosen \(Shortest: a paused flag \/ With seams/,
  )
  const chosen = plan({ ground: { ...g, chosen: 'd1' } })
  assert.match(held(chosen, add(), true)!, /say which finding it comes from/)
  assert.match(held(chosen, add({ from: 'f9' }), true)!, /one of f1, f2, f3/)
  assert.equal(held(chosen, add({ from: 'f2' }), true), undefined)
  // what is not a ticket is never held: the goal and the epics can be drawn while the code is read
  assert.equal(held(plan(), add({ kind: 'epic', id: 'e1' }), true), undefined)
  assert.equal(held(plan(), { op: 'ask', q: 'Which?', options: ['a', 'b'] }, true), undefined)
})

test('a plan with no repository to read, or with tickets from before, goes on as it was', () => {
  assert.equal(held(plan(), add(), false), undefined)
  const old = plan({ nodes: [{ id: 't0', kind: 'ticket', title: 'From before' }] } as Partial<Plan>)
  assert.equal(held(old, add(), true), undefined)
  assert.match(groundNote(undefined, true, true), /drafted before its code was read[\s\S]*op ground/)
  assert.equal(groundNote(undefined, false, false), '')
})

test("a ticket keeps its finding and the files it touches; the PRD's part says what was read and what was chosen", () => {
  const g = { ...groundOf(RAW, has, 'abc123def456', 'now').ground!, chosen: 'd2' }
  assert.deepEqual(tiesOf({ from: 'f2', touches: ['server/pause.ts', '../x', 'server/pause.ts'] }, g), {
    from: 'f2',
    touches: ['server/pause.ts'],
  })
  assert.deepEqual(tiesOf({ from: 'nope' }, g), {})
  const md = groundMd(g)
  assert.match(md, /_Read at commit abc123def\._/)
  assert.match(md, /\*\*The plan adds\*\*\n- No account can be paused \(`server\/signin\.ts`\)/)
  assert.match(md, /\*\*Chosen: With seams: an account state machine\*\*/)
  assert.match(groundNote(g, true, false), /d2: With seams: an account state machine \(CHOSEN\)/)
  assert.match(
    groundNote({ ...g, chosen: undefined, moved: ['server/signin.ts'] }, true, false),
    /these files changed: server\/signin\.ts[\s\S]*No direction is chosen yet/,
  )
})

test("the PRD keeps where the code stands between Product's part and the decisions, and each part survives the others changing", async () => {
  const { compose, partsOf, withCode, withDecision, withProduct } = await import('./prd.ts')
  let t = compose('Pause accounts', 'Admins can pause an account.')
  t = withDecision(t, '- 2026-12-25: a flag on the account (planner)')
  t = withCode('Pause accounts', t, '_Read at commit abc._\n\n**There**\n- one route file (`server/accounts.ts`)')
  assert.deepEqual(partsOf(t), {
    product: 'Admins can pause an account.',
    code: '_Read at commit abc._\n\n**There**\n- one route file (`server/accounts.ts`)',
    eng: '- 2026-12-25: a flag on the account (planner)',
  })
  t = withProduct('Pause accounts', t, 'Admins can pause and resume.')
  t = withDecision(t, '- 2026-12-26: resume is the same route (planner)')
  const x = partsOf(t)
  assert.equal(x.product, 'Admins can pause and resume.')
  assert.match(x.code, /one route file/)
  assert.match(x.eng, /a flag on the account[\s\S]*resume is the same route/)
  // a PRD from before has no such part, and reads as it did
  assert.deepEqual(partsOf(compose('Old', 'Agreed.', '- a decision')), {
    product: 'Agreed.',
    eng: '- a decision',
    code: '',
  })
})

test('what Concierge holds for the PRD is merged into the document as it is when you publish, and counted until then', async () => {
  const { compose, heldOf, mergeHeld, partsOf, withCode, withDecision } = await import('./prd.ts')
  const live = compose('Pause', 'Admins can pause.', '- 2026-12-01: keep data (dev)')
  // held: the code part and one new decision, made from an older copy of the document
  let held = withCode('Pause', live, '**There**\n- one route file (`server/accounts.ts`)')
  held = withDecision(held, '- 2026-12-25: a flag on the account (planner)')
  assert.deepEqual(heldOf(live, held), { product: false, code: true, decisions: 1 })
  assert.deepEqual(heldOf(live, undefined), { product: false, code: false, decisions: 0 })
  // meanwhile someone edited Product's part and added a decision in the document itself
  const now = compose(
    'Pause',
    'Admins and owners can pause.',
    '- 2026-12-01: keep data (dev)\n- 2026-12-20: no email (dev)',
  )
  const out = partsOf(mergeHeld('Pause', now, held))
  assert.equal(out.product, 'Admins and owners can pause.')
  assert.match(out.code, /one route file/)
  assert.equal(
    out.eng,
    '- 2026-12-01: keep data (dev)\n- 2026-12-20: no email (dev)\n- 2026-12-25: a flag on the account (planner)',
  )
  // once published nothing is held
  assert.deepEqual(heldOf(mergeHeld('Pause', now, held), held), { product: false, code: false, decisions: 0 })
  // Product's part rewritten here (a draft you applied) is held too, and is the one published
  const { withProduct } = await import('./prd.ts')
  const mine = withProduct('Pause', held, 'Only owners can pause.')
  assert.equal(heldOf(now, mine, true).product, true)
  assert.equal(partsOf(mergeHeld('Pause', now, mine, true)).product, 'Only owners can pause.')
  assert.equal(partsOf(mergeHeld('Pause', now, mine)).product, 'Admins and owners can pause.')
})

test('a finding says how the plan stands to the code: what it changes is told apart from what it builds on', async () => {
  const { groundMd } = await import('./planGround.ts')
  const g = groundOf(
    {
      findings: [
        { id: 'a', kind: 'exists', text: 'Seats are counted in one place', files: ['server/a.ts'] },
        {
          id: 'b',
          kind: 'changes',
          text: 'A removed member is deleted',
          plan: 'Members are kept, paused',
          files: ['server/a.ts'],
        },
      ],
      directions: ['Shortest', 'With seams'],
    },
    () => true,
    'abc',
    'n',
  ).ground!
  assert.deepEqual(
    g.findings.map((f) => [f.kind, f.plan]),
    [
      ['exists', undefined],
      ['changes', 'Members are kept, paused'],
    ],
  )
  const md = groundMd(g)
  assert.match(md, /\*\*The plan changes\*\*\n- A removed member is deleted → Members are kept, paused/)
  assert.ok(md.indexOf('The plan changes') < md.indexOf('The plan builds on'))
})

test('the files of a finding are read however the planner named them, or from the paths in its sentence', () => {
  const has = (f: string) => ['apps/core/run.py', 'apps/core/prep.py'].includes(f)
  const g = groundOf(
    {
      findings: [
        { id: 'a', text: 'Calls start with a meeting list', file: 'apps/core/run.py' },
        { id: 'b', text: 'Prep is cached', evidence: '`apps/core/prep.py`, apps/core/run.py:40' },
        { id: 'c', text: 'The cap is in `apps/core/run.py`' },
        { id: 'd', text: 'Nothing names a file here', where: 'the backend' },
      ],
      directions: ['Shortest', 'With seams'],
    },
    has,
    'abc',
    'n',
  )
  assert.deepEqual(
    g.ground!.findings.map((f) => f.files),
    [['apps/core/run.py'], ['apps/core/prep.py', 'apps/core/run.py'], ['apps/core/run.py']],
  )
  assert.match(g.refused[0], /finding d: .*not in the repository/)
})

test('directions are not exclusive: a mix is a share of one whole for each, the heaviest is the chosen one, and the planner is told the proportion', async () => {
  const { mixOf, mixWords, groundNote, groundMd } = await import('./planGround.ts')
  const g = groundOf(
    {
      findings: [{ id: 'a', text: 'x', files: ['a.ts'] }],
      directions: [
        { id: 'd1', title: 'Shortest', how: 'a flag', lean: 80, serves: '[[Knows me]]' },
        { id: 'd2', title: 'With seams', how: 'a table', lean: '0.2' },
      ],
    },
    () => true,
    'abc',
    'n',
  ).ground!
  // the planner's lean, as it said it
  assert.deepEqual(
    g.directions.map((d) => d.lean),
    [80, 20],
  )
  assert.equal(g.directions[0].serves, '[[Knows me]]')
  assert.equal(mixOf(g, { d1: 0, d2: 0 }), undefined)
  const m = mixOf(g, { d1: 100, d2: 30, nope: 100 })!
  // shares of one whole: they add to 100
  assert.deepEqual(m, { mix: { d1: 77, d2: 23 }, chosen: 'd1' })
  const { shares } = await import('./planGround.ts')
  assert.deepEqual(shares([1, 1, 1]), [34, 33, 33])
  assert.deepEqual(shares([0, 0]), [0, 0])
  const mixed = { ...g, ...m }
  assert.equal(mixWords(mixed), '77% "Shortest", 23% "With seams"')
  assert.match(groundNote(mixed, true, false), /shares of the effort now: 77% "Shortest", 23% "With seams"/)
  assert.match(groundMd(mixed), /\*\*23%: With seams\*\*/)
  // one kept on the old steps (all of one, a little of another) reads as shares
  assert.equal(mixWords({ ...g, mix: { d1: 100, d2: 25 }, chosen: 'd1' }), '80% "Shortest", 20% "With seams"')
})
