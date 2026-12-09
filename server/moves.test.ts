import assert from 'node:assert/strict'
import { test } from 'node:test'
import { directionsOf, fromChecklist, goWake, planGo, toChecklist, condOf, type Direction } from './moves.ts'
import { fromAgent } from './next.ts'

const EVAL: Direction = { title: 'Prove it with the eval', recommended: true, steps: [
  { act: 'job', need: 'must', text: 'Eval on develop', run: 'pnpm eval', at: 'origin/develop', on: 'vpn' },
  { act: 'job', need: 'must', text: 'Eval on this branch', run: 'pnpm eval', on: 'vpn' },
  { act: 'agent', need: 'must', text: 'Compare the counts' },
  { act: 'agent', need: 'could', text: 'Add the two eval cases' },
] }

test('a directions block parses: the recommended first, each step checked against its action, an unknown act is the agent\'s', () => {
  const dropped: string[] = []
  const ds = directionsOf([
    { title: 'Ship now', steps: [{ act: 'watch', need: 'must', text: 'After merge', cond: 'merged', pr: 7 }] },
    { title: 'Prove it', recommended: true, steps: [{ act: 'job', text: 'Eval, no command' }, { act: 'teleport', text: 'Think about it' }] },
  ], dropped)
  assert.deepEqual(ds.map((d) => d.title), ['Prove it', 'Ship now'])
  assert.deepEqual(ds[0].steps, [{ act: 'agent', need: 'should', text: 'Think about it' }])
  assert.equal(ds[1].recommended, undefined)
  assert.match(dropped[0], /a job step needs a command/)
})

test('fromAgent reads directions and keeps the first as a checklist for older readers', () => {
  const r = fromAgent('Done.\n```deck-next\n' + JSON.stringify({ directions: [EVAL] }) + '\n```')
  assert.equal(r.text, 'Done.')
  assert.equal(r.steps!.directions![0].steps.length, 4)
  assert.deepEqual(r.steps!.steps.map((x) => [x.kind, x.checked]), [['do', true], ['do', true], ['do', true], ['do', false]])
})

test('an older checklist is one direction; back again it is the same checklist', () => {
  const steps = [{ text: 'Fix it', kind: 'do' as const, checked: true }, { text: 'Post', kind: 'publish' as const, checked: false }, { text: 'Timeout?', kind: 'decide' as const, blocking: true, options: [{ label: '30 s' }] }]
  const [d] = fromChecklist(steps)
  assert.deepEqual(d.steps.map((m) => [m.act, m.need]), [['agent', 'should'], ['publish', 'could'], ['decide', 'must']])
  assert.deepEqual(toChecklist([d]).map((x) => [x.kind, x.checked ?? null]), [['do', true], ['publish', false], ['decide', null]])
})

test('a go: jobs run, the agent\'s steps wait for them in one message; a could step stays off unless ticked', () => {
  const g = planGo(EVAL, {}, {})
  assert.deepEqual(g.side.map((m) => m.text), ['Eval on develop', 'Eval on this branch'])
  assert.equal(g.waits, 2)
  assert.match(g.message!, /Go ahead with:\n- Compare the counts/); assert.match(g.message!, /Not now \(don't do these\):\n- Add the two eval cases/)
  assert.match(planGo(EVAL, { 3: true }, {}).message!, /- Compare the counts\n- Add the two eval cases/)
  // a must can't be dropped
  assert.equal(planGo(EVAL, { 0: false }, {}).side.length, 2)
})

test('agent work before a job goes first, and the agent is told to ask for the jobs once done', () => {
  const d: Direction = { title: 'Fix then prove', steps: [{ act: 'agent', need: 'must', text: 'Fix the prompt' }, EVAL.steps[1]] }
  const g = planGo(d, {}, {})
  assert.equal(g.side.length, 0); assert.equal(g.waits, 0)
  assert.match(g.message!, /Fix the prompt/); assert.match(g.message!, /ask Concierge for these/); assert.match(g.message!, /"run":"pnpm eval"/)
})

test('a decision\'s pick goes in the message, the recommended one by default', () => {
  const d: Direction = { title: 'T', steps: [{ act: 'decide', need: 'must', text: 'Timeout', options: [{ label: '30 s', recommended: true }, { label: '10 s' }] }] }
  assert.match(planGo(d, {}, {}).message!, /Timeout: 30 s/)
  assert.match(planGo(d, {}, { 0: 1 }).message!, /Timeout: 10 s/)
})

test('a watch\'s condition is a gh check on the PR; the wake carries every result', () => {
  assert.deepEqual(condOf({ act: 'watch', need: 'must', text: 'x', cond: 'merged' }, 5), { kind: 'merged', pr: 5 })
  assert.equal(condOf({ act: 'watch', need: 'must', text: 'x', cond: 'ci-green' }), undefined) // no PR to watch
  assert.equal(condOf({ act: 'watch', need: 'must', text: 'x', cond: 'ci-green', check: 'true' }, 5), undefined) // the agent's own check stays a check
  assert.match(goWake({ id: 'g', dir: 'Prove it', at: '', steps: [], results: ['A: 12', 'B: 15'], message: 'Compare' }), /A: 12\n\nB: 15\n\nCompare/)
})

test('a job carries the conditions the agent found it needs; every message to an agent repeats the moves format', async () => {
  const [d] = directionsOf([{ title: 'T', steps: [{ act: 'job', text: 'Eval', run: 'pnpm eval', on: 'vpn', needs: ['VPN', '', 'OpenAI key'] }] }])
  assert.deepEqual(d.steps[0].needs, ['VPN', 'OpenAI key'])
  const { MOVES_REMINDER } = await import('./moves.ts')
  assert.match(MOVES_REMINDER, /never the older \{"steps"/); assert.match(MOVES_REMINDER, /"act":"job"/); assert.match(MOVES_REMINDER, /check here what is missing/)
})

test('a publish of a rebased branch is a force-push', () => {
  const [d] = directionsOf([{ title: 'T', steps: [{ act: 'publish', text: 'Force-push the rebased branch (--force-with-lease)' }, { act: 'publish', text: 'Post the replies' }, { act: 'publish', text: 'Land it', force: true }] }])
  assert.deepEqual(d.steps.map((m) => !!m.force), [true, false, true])
})

test('a side quest is a step Concierge starts, and the agent after it waits for it', () => {
  const [d] = directionsOf([{ title: 'Unblock', steps: [{ act: 'side', need: 'must', text: 'Fix the typing clash', at: 'origin/develop' }, { act: 'agent', need: 'must', text: 'Push' }] }])
  assert.equal(d.steps[0].brief, 'Fix the typing clash'); assert.equal(d.steps[0].at, 'origin/develop')
  const p = planGo(d, {}, {})
  assert.deepEqual(p.side.map((m) => m.act), ['side']); assert.equal(p.waits, 1)
})

test('action steps name a registry action; any other id is agent work', async () => {
  const { ACTIONS, directionsOf: dOf } = await import('./moves.ts')
  const { actionsFor } = await import('./actions.ts')
  const ids = actionsFor({ id: 'o/r#1', repo: 'o/r', number: 1 } as any).map((a: any) => a.id)
  assert.deepEqual([...ACTIONS].sort(), [...ids].sort())
  const [d] = dOf([{ title: 't', steps: [{ need: 'must', act: 'action', action: 'relink', text: 'x' }, { need: 'must', act: 'action', action: 'link-stack', text: 'y' }] }])
  assert.deepEqual(d.steps.map((m: any) => m.act), ['agent', 'action'])
})

test('a publish listed after agent work waits for that work; one with nothing before it runs now', () => {
  const d = (steps: any[]) => ({ title: 't', steps })
  const a = planGo(d([{ act: 'job', need: 'must', text: 'eval', run: 'x' }, { act: 'agent', need: 'must', text: 'read it' }, { act: 'publish', need: 'must', text: 'force-push', force: true }]) as Direction, {}, {})
  assert.deepEqual(a.side.map((m) => m.act), ['job'])
  assert.deepEqual(a.later.map((m) => m.text), ['force-push'])
  assert.match(a.message!, /offer them again/)
  const b = planGo(d([{ act: 'publish', need: 'must', text: 'push' }, { act: 'agent', need: 'must', text: 'then this' }]) as Direction, {}, {})
  assert.deepEqual(b.side.map((m) => m.act), ['publish']); assert.deepEqual(b.later, [])
})
