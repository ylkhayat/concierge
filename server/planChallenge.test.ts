// A new project's one challenge (planChallenge.ts): which plans get it, and the whole way through the planner with a
// stand-in CLI (no model is called): its first tickets, the challenge, what the planner is told and says it did.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import type { Plan } from './plans.ts'

const tmp = mkdtempSync(join(tmpdir(), 'rd-challenge-'))
process.env.XDG_STATE_HOME = join(tmp, 'state')
process.env.XDG_CONFIG_HOME = join(tmp, 'config')
process.env.HOME = join(tmp, 'home')
process.env.DECK_STANDBY = '0'
process.env.DECK_CLONES = join(tmp, 'clones')
process.env.STAND_IN = tmp
for (const k of ['DECK_MACHINE', 'DECK_ROLE', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'LINEAR_API_KEY'])
  delete process.env[k]
for (const s of ['challenge-plan', 'plan-project']) {
  mkdirSync(join(tmp, 'home/.claude/skills', s), { recursive: true })
  writeFileSync(join(tmp, 'home/.claude/skills', s, 'SKILL.md'), `---\nname: ${s}\n---\nThe method of ${s}.`)
}
mkdirSync(join(tmp, 'bin'))
// what each kind of run answers is a file, so a test says it: `planner` (its lines, one file per turn), `challenge`
writeFileSync(
  join(tmp, 'bin', 'claude'),
  `#!/usr/bin/env node
const fs = require('node:fs'), dir = process.env.STAND_IN, args = process.argv.slice(2), out = (m) => console.log(JSON.stringify(m))
if (args.includes('--version')) { console.log('0.0.0'); process.exit(0) }
const isChallenge = args.includes('--json-schema')
fs.appendFileSync(dir + '/runs', JSON.stringify({ kind: isChallenge ? 'challenge' : 'planner', args, home: process.env.CLAUDE_CONFIG_DIR, wait: process.env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS }) + '\\n')
if (isChallenge) {
  const c = JSON.parse(fs.readFileSync(dir + '/challenge', 'utf8'))
  if (c === 'hang') setInterval(() => {}, 1000)
  else if (c === 'fail') { console.error('it broke'); process.exit(1) }
  else if (c === 'capped') out({ type: 'result', subtype: 'error_max_budget_usd', is_error: true, total_cost_usd: 3 })
  else out({ type: 'result', is_error: false, structured_output: c, total_cost_usd: 0.7 })
} else {
  const turns = JSON.parse(fs.readFileSync(dir + '/planner', 'utf8')), text = turns.shift() ?? 'Nothing more.'
  fs.writeFileSync(dir + '/planner', JSON.stringify(turns))
  if (text === '!gone') { console.error('No conversation found with session ID: x'); process.exit(1) }
  if (text === '!hang') return setInterval(() => {}, 1000)
  out({ type: 'result', is_error: false, result: text, total_cost_usd: 0.1 })
}
`,
)
chmodSync(join(tmp, 'bin', 'claude'), 0o755)
process.env.PATH = `${join(tmp, 'bin')}:${process.env.PATH}`

const { challengeDue, challengeNote, tookChange } = await import('./planChallenge.ts')
const P = await import('./plans.ts')
const { config, state, db, spentToday } = await import('./store.ts')
type Run = { kind: string; args: string[]; home?: string; wait?: string }
const runs = (kind: string): Run[] => {
  try {
    return readFileSync(join(tmp, 'runs'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as Run)
      .filter((r) => r.kind === kind)
  } catch {
    return []
  }
}
const says = (challenge: unknown, ...planner: string[]) => {
  writeFileSync(join(tmp, 'challenge'), JSON.stringify(challenge))
  writeFileSync(join(tmp, 'planner'), JSON.stringify(planner))
}
const until = async (what: string, ok: () => unknown) => {
  for (let i = 0; i < 800; i++) {
    if (ok()) return
    await new Promise((r) => setTimeout(r, 25))
  }
  assert.fail(`never: ${what}`)
}
beforeEach(() => {
  rmSync(join(tmp, 'runs'), { force: true })
  state.plans = {}
})
after(() => {
  db?.close()
  rmSync(tmp, { recursive: true, force: true })
})

const PITCH = '@op {"op":"prd","product":"Seats are paid for and idle."}'
const TICKET = '@op {"op":"add","id":"t1","kind":"ticket","title":"Ask five customers"}'
const conclusion = (verdict: string) => ({
  verdict,
  why: 'The first release is too big.',
  changes: [
    { about: 'tickets', title: 'Start with one team', detail: 'It shows whether anyone pauses.' },
    { about: 'design', title: 'Name the event', detail: 'Billing waits for it.' },
  ],
  open: ['How many leave'],
  reviewers: 3,
  independent: true,
})
const TOOK = '@op {"op":"challenge","n":2,"did":"asked","how":"It is question 1"}'
const drafts = (p: Plan) => (p.scenario?.ops ?? []).filter((o) => o.op === 'add').map((o) => 'id' in o && o.id)
const make = () => P.newPlan('Seat pausing', 'Let admins pause a seat.')

test('only a new project with no ticket is challenged, once', () => {
  const p = make()
  assert.ok(challengeDue(p, [p]))
  const ticket = { id: 't', kind: 'ticket' as const, title: 'x' }
  for (const [why, over] of Object.entries({
    idea: { idea: true },
    initiative: { kind: 'initiative' },
    'an existing project': { project: { id: 'x', name: 'X' } },
    'already challenged': { challenge: { state: 'done', at: '', tries: 1 } },
    'already in Linear': { linearProject: 'x' },
    'partly in Linear': { nodes: [{ id: 'g', kind: 'goal', title: 'x', created: { identifier: 'X-1', url: '' } }] },
    'already broken down': { nodes: [...p.nodes, ticket] },
  }))
    assert.equal(challengeDue({ ...p, ...over } as Plan, [p]), false, why)
  const from = (id: string, child: string, over = {}) =>
    ({ ...p, id, spun: [{ id: child }], ...over }) as unknown as Plan
  const was = { challenge: { state: 'done', at: '', tries: 1 } }
  assert.equal(challengeDue(p, [p, from('big', p.id, was)]), false, 'split from one that was challenged')
  assert.equal(challengeDue(p, [p, from('big', p.id)]), false, 'split from one that will be')
  assert.equal(challengeDue(p, [p, from('mid', p.id, { idea: true }), from('big', 'mid', was)]), false, 'twice split')
  assert.ok(challengeDue(p, [p, from('big', p.id, { project: { id: 'x', name: 'X' } })]), 'split from an older project')
})

test('the first tickets are challenged, and the planner changes the draft from what came of it', async () => {
  says(conclusion('change'), `The plan.\n${PITCH}\n${TICKET}`, `Changed.\n${TOOK}`)
  const p = make(),
    before = spentToday()
  await P.talk(p.id, 'Break this down.')
  await until('the planner', () => p.challenge?.told && !p.busy)
  assert.ok(drafts(p).includes('t1'))
  assert.equal(runs('challenge').length, 1)
  assert.equal(runs('planner').length, 2)
  // the run only reads, waits for the agents it starts, and has a limit
  const { args, wait } = runs('challenge')[0]
  const tools = args.slice(args.indexOf('--tools') + 1)
  assert.deepEqual(tools.slice(0, 4), ['Read', 'Grep', 'Glob', 'Agent'])
  assert.ok(tools[4].startsWith('--'))
  assert.ok(args.includes('--strict-mcp-config'))
  assert.equal(args[args.indexOf('--max-budget-usd') + 1], '3')
  assert.equal(wait, '1')
  assert.match(args[1], /The method of challenge-plan[\s\S]*Seats are paid for and idle[\s\S]*t1 \[ticket\] Ask five/)
  assert.match(
    runs('planner')[1].args.join('\n'),
    /Start with changes[\s\S]*2\. Name the event: Billing waits for it\./,
  )
  assert.deepEqual(JSON.parse(JSON.stringify(p.challenge?.took)), [null, { did: 'asked', how: 'It is question 1' }])
  for (const o of [
    { n: 3, did: 'taken' },
    { n: 0, did: 'taken' },
    { n: 1, did: 'maybe' },
  ])
    assert.equal(tookChange(p.challenge, o), false)
  assert.ok(Math.abs(p.costUsd - 0.9) < 1e-9)
  assert.ok(Math.abs(spentToday() - before - 0.7) < 1e-9) // (today's budget counts it)
  // once: more words, more tickets, no other challenge
  await P.talk(p.id, 'Add one more.')
  await until('the reply', () => !p.busy)
  assert.equal(runs('challenge').length, 1)
})

test('a pitch with no ticket yet is not challenged', async () => {
  says(conclusion('change'), PITCH)
  const p = make()
  await P.talk(p.id, 'Write it down.')
  await until('the reply', () => !p.busy)
  assert.equal(p.challenge, undefined)
})

test('a rethink waits for your words, and only then goes on', async () => {
  says(conclusion('rethink'), TICKET, 'Going on.')
  const p = make()
  await P.talk(p.id, 'Break this down.')
  await until('the question', () => p.asks?.length)
  assert.deepEqual(p.asks![0].options, P.RETHINK)
  assert.equal(runs('planner').length, 1)
  assert.equal(challengeNote(p.challenge), '')
  await P.talk(p.id, 'Go on anyway')
  await until('the planner', () => p.challenge?.told && !p.busy)
  assert.match(runs('planner')[1].args.join('\n'), /Conclusion: Rethink/)
  assert.equal(runs('challenge').length, 1)
})

test('one that fails or is skipped leaves the plan as it is', async () => {
  for (const how of ['fail', 'hang']) {
    rmSync(join(tmp, 'runs'), { force: true })
    says(how, TICKET)
    const p = make()
    await P.talk(p.id, 'Break this down.')
    await until('the challenge', () => p.challenge && runs('challenge').length)
    if (how === 'hang') P.skipChallenge(p.id)
    await until('its end', () => p.challenge?.state !== 'running')
    assert.equal(p.challenge?.state, how === 'fail' ? 'failed' : 'skipped')
    assert.match(p.messages.at(-1)!.text, /was not challenged/)
    assert.ok(!p.busy)
    assert.equal(runs('planner').length, 1)
  }
})

test('one that reaches its limit is counted, and says so', async () => {
  says('capped', TICKET)
  const p = make(),
    before = spentToday()
  await P.talk(p.id, 'Break this down.')
  await until('its end', () => p.challenge?.state === 'failed')
  assert.equal(p.challenge?.error, 'it reached its limit of $3')
  assert.ok(Math.abs(p.costUsd - 3.1) < 1e-9)
  assert.ok(Math.abs(spentToday() - before - 3) < 1e-9)
})

test('what the planner asked you is still there when the challenge ends, and your answer goes with it', async () => {
  const asks = '@op {"op":"ask","q":"Who builds it?","options":["Web","Platform"]}'
  says(conclusion('start'), `${TICKET}\n${asks}`, 'On.')
  const p = make()
  await P.talk(p.id, 'Break this down.')
  await until('its end', () => p.challenge?.state === 'done')
  assert.equal(p.asks?.length, 1)
  assert.match(runs('challenge')[0].args[1], /not answered yet:\n- Who builds it\?/)
  await P.talk(p.id, 'Web')
  await until('the planner', () => p.challenge?.told && !p.busy)
  assert.match(runs('planner')[1].args.join('\n'), /The plan was challenged/)
})

test('cut by a restart it runs again once, then is given up', async () => {
  says(conclusion('start'), 'On.')
  const p = make()
  p.challenge = { state: 'running', at: '', tries: 1 }
  assert.equal(P.planWorking(p.id), false)
  P.resumeCut(p.id)
  assert.equal(P.planWorking(p.id), true)
  assert.equal(p.challenge.tries, 2)
  await until('its end', () => p.challenge?.told && !p.busy)
  const q = make()
  q.challenge = { state: 'running', at: '', tries: 2 }
  P.resumeCut(q.id)
  assert.equal(q.challenge.state, 'failed')
})

test('one you ask for judges the plan as it stands; skipped, the one before it is still there', async () => {
  says(conclusion('change'), 'The first ticket should be smaller.')
  const p = make()
  await assert.rejects(P.challengeNow(p.id), /nothing to challenge/)
  p.nodes.push({ id: 'old', kind: 'ticket', title: 'Pause a seat', state: { name: 'In Progress', type: 'started' } })
  await P.challengeNow(p.id)
  assert.equal(p.challenge?.state, 'running')
  await assert.rejects(P.challengeNow(p.id), /already/)
  await until('the planner', () => p.challenge?.told && !p.busy)
  assert.match(runs('challenge')[0].args[1], /old \[ticket, In Progress\] Pause a seat[\s\S]*under way/)
  says('hang')
  await P.challengeNow(p.id)
  P.skipChallenge(p.id)
  assert.equal(p.challenge?.conclusion?.verdict, 'change')
  assert.equal(p.busy, false)
  // pressed again at once: the run skipped before it never ends this one
  says(conclusion('start'), 'Fine as it is.')
  await P.challengeNow(p.id)
  await until('the second', () => p.challenge?.conclusion?.verdict === 'start' && p.challenge.told && !p.busy)
  assert.equal(runs('planner').length, 2)
  p.idea = {} as NonNullable<Plan['idea']>
  await assert.rejects(P.challengeNow(p.id), /Only a project/)
})

// a repository the plan is for, in Concierge's own clone, and the place its commits are made in
const git = (dir: string, ...a: string[]) =>
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' }).trim()
function code() {
  const work = mkdtempSync(join(tmp, 'work-')),
    hub = `${work}.git`,
    clone = join(tmp, 'clones', work.split('/').pop()!)
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', hub])
  execFileSync('git', ['init', '-q', '-b', 'main', work])
  git(work, 'remote', 'add', 'origin', hub)
  const commit = (text: string) => {
    writeFileSync(join(work, 'seat.ts'), text)
    git(work, 'add', '-A')
    git(work, 'commit', '-qm', text)
    git(work, 'push', '-q', 'origin', 'HEAD:main')
    return git(work, 'rev-parse', 'HEAD')
  }
  const sha = commit('one')
  execFileSync('git', ['clone', '-q', hub, clone], { stdio: 'ignore' })
  config.repos = { 'acme/seats': clone }
  return { commit, sha }
}
const ground = (sha: string) =>
  ({
    sha,
    at: '2026-01-01T00:00:00Z',
    findings: [{ id: 'f1', kind: 'changes', text: 'Seats have no state', files: ['seat.ts'] }],
    directions: [
      { id: 'd1', title: 'Short' },
      { id: 'd2', title: 'Long' },
    ],
    chosen: 'd1',
  }) as unknown as NonNullable<Plan['ground']>

test('a plan whose code moved is brought up to date first, then challenged against the code as it is now', async () => {
  const { commit, sha } = code()
  says(conclusion('start'), 'Nothing needs to change.', 'On.')
  const p = make()
  p.nodes.push({ id: 't1', kind: 'ticket', title: 'Pause a seat' })
  p.repo = 'acme/seats'
  p.ground = ground(sha)
  await P.keepDeps(p.id)
  p.asks = [{ q: 'Who builds it?', options: ['Web'] }]
  const now = commit('two')
  await P.challengeNow(p.id)
  await until('the update', () => p.challenge?.step === 'update')
  await until('its end', () => p.challenge?.state === 'done')
  assert.match(
    runs('planner')[0].args.join('\n'),
    /these files changed: seat\.ts[\s\S]*rests on changed since you wrote it/,
  )
  assert.match(runs('challenge')[0].args[1], new RegExp(`main as GitHub has it now \\(${now.slice(0, 9)}\\)`))
  assert.deepEqual(p.challenge?.read, { repo: 'acme/seats', branch: 'main', sha: now, pulls: [] })
  assert.equal(p.challenge?.step, undefined)
  assert.equal(p.asks?.[0].q, 'Who builds it?') // still asked
  assert.equal((await P.prdView(p.id)).stale, false)
  // asked again with nothing moved: straight to the reviewers
  p.asks = []
  await P.challengeNow(p.id)
  await until('the second', () => p.challenge?.told && !p.busy)
  assert.equal(runs('challenge').length, 2)
  assert.equal(runs('planner').length, 2)
  config.repos = {}
})

test('the update keeps what you were asked when its session is gone, and its cost is in the day; skipped, it stops', async () => {
  const { commit, sha } = code()
  const plan = async () => {
    const p = make()
    p.nodes.push({ id: 't1', kind: 'ticket', title: 'Pause a seat' })
    p.repo = 'acme/seats'
    p.ground = ground(sha)
    await P.keepDeps(p.id)
    p.asks = [{ q: 'Who builds it?', options: ['Web'] }]
    return p
  }
  says(conclusion('start'), '!gone', 'Nothing needs to change.')
  const p = await plan()
  p.sessionId = 'from-another-machine'
  commit('two')
  const spent = spentToday()
  await P.challengeNow(p.id)
  await until('its end', () => p.challenge?.state === 'done')
  assert.equal(runs('planner').length, 2)
  assert.equal(p.asks?.[0].q, 'Who builds it?')
  assert.match(runs('challenge')[0].args[1], /Who builds it/)
  assert.ok(!p.messages.some((m) => m.who === 'you')) // (Concierge's own words are not yours)
  assert.ok(Math.abs(spentToday() - spent - p.costUsd) < 1e-9)
  // skipped while the planner is at it: that turn ends, nobody reviews, and nothing failed
  says(conclusion('start'), '!hang')
  rmSync(join(tmp, 'runs'))
  const q = await plan()
  await P.challengeNow(q.id)
  await until('the update', () => q.challenge?.step === 'update' && runs('planner').length === 1)
  P.skipChallenge(q.id)
  await until('its turn to end', () => !q.busy)
  assert.equal(q.error, undefined)
  assert.equal(q.challenge?.state, 'skipped')
  assert.equal(runs('challenge').length, 0)
  config.repos = {}
})

test('the account picked for a plan runs its planner and its challenge, in a new conversation told what was said', async () => {
  const { setOwnPick } = await import('./ownPick.ts')
  const home = join(tmp, 'second')
  config.level = 'advanced'
  config.accounts = [{ id: 'second', label: 'Second', kind: 'claude', home }]
  says(conclusion('start'), 'Hello.', `The plan.\n${PITCH}\n${TICKET}`, 'Noted.')
  const p = make()
  await P.talk(p.id, 'Only admins may pause.')
  await until('the first turn', () => !p.busy && p.sessionId)
  const before = p.sessionId
  setOwnPick(`plan:${p.id}`, { account: 'second', model: 'haiku' })
  await P.talk(p.id, 'Break this down.')
  await until('the challenge', () => p.challenge?.state === 'done' && !p.busy)
  const [one, two] = runs('planner'),
    [challenge] = runs('challenge'),
    model = (r: Run) => r.args[r.args.indexOf('--model') + 1]
  assert.deepEqual([one.home === home, two.home === home, challenge.home === home], [false, true, true])
  assert.deepEqual([model(two), model(challenge)], ['haiku', 'haiku'])
  assert.ok(two.args.includes('--session-id') && p.sessionId !== before)
  assert.match(two.args.join('\n'), /Them: Only admins may pause\./)
  config.accounts = undefined
  config.level = 'basic'
})

test('a turn that can not start leaves the plan free', async () => {
  const { sha } = code()
  const p = make()
  p.repo = 'acme/seats'
  p.ground = ground(sha)
  p.skill = 'no-such-skill'
  await assert.rejects(P.talk(p.id, 'Go on'))
  assert.equal(p.busy, false)
  assert.ok(P.planWorking(p.id) && p.error)
  config.repos = {}
})

test('without the code it is not challenged, and says why; a turn that needs it says so and runs again with it', async () => {
  const { sha } = code()
  const there = config.repos
  config.repos = { 'acme/seats': join(tmp, 'nowhere') }
  says(conclusion('start'), '@op {"op":"code"}', 'It has no state today.')
  const p = make()
  p.nodes.push({ id: 't1', kind: 'ticket', title: 'Pause a seat' })
  p.repo = 'acme/seats'
  p.ground = ground(sha)
  await P.challengeNow(p.id)
  await until('its end', () => p.challenge?.state === 'failed')
  assert.match(p.challenge!.error!, /acme\/seats isn't on this machine/)
  assert.equal(runs('challenge').length, 0)
  // what it knows is from Concierge; the code is asked for
  const turn = P.talk(p.id, 'Does a seat have a state?')
  await turn
  config.repos = there
  await until('the answer', () => p.messages.at(-1)?.text === 'It has no state today.')
  const [first, second] = runs('planner').map((r) => r.args.join('\n'))
  assert.match(first, /Its code is not in this turn[\s\S]*Seats have no state/)
  assert.match(second, /The code of acme\/seats is in your working directory[\s\S]*Does a seat have a state/)
  config.repos = {}
})

test('with no such skill installed, nothing is held and nothing is started', async () => {
  const skill = join(tmp, 'home/.claude/skills/challenge-plan')
  rmSync(skill, { recursive: true })
  says('fail', `Done.\n${PITCH}\n${TICKET}`)
  const p = make()
  await P.talk(p.id, 'Break this down.')
  await until('the ticket', () => drafts(p).includes('t1') && !p.busy)
  assert.equal(p.challenge, undefined)
  assert.equal(runs('challenge').length, 0)
})
