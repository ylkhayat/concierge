// The end-of-turn check (bin/stop-check.mjs) decides what the small model decided, from what the agent wrote: no model
// call at the end of every turn.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { goalSettings, handGoalSettings } from './exec.ts'
import { stopCheckEnv } from './providers.ts'

type Check = {
  missing: (spec: object, input: object, transcript?: string) => string
  blocksInARow: (transcript: string) => number
}
const { missing, blocksInARow } = (await import(stopCheckEnv.CONCIERGE_STOP_CHECK)) as Check
const block = (o: object) => `Done.\n\n\`\`\`deck-next\n${JSON.stringify(o)}\n\`\`\``
const exec = { done: 'exec', ids: ['AI-1', 'AI-2'], settled: true }

test('a Ship run may stop once every ticket has its outcome, in its closing block, and nothing runs', () => {
  const both = block({
    tickets: [
      { id: 'AI-1', state: 'shipped' },
      { id: 'AI-2', state: 'refined' },
    ],
  })
  assert.equal(missing(exec, { last_assistant_message: both, background_tasks: [] }), '')
  const lines = 'AI-1 feat/x abc123 ready\nAI-2 failed: no access\n\n' + block({ state: 'done' })
  assert.match(missing(exec, { last_assistant_message: lines }), /no outcome yet for AI-1, AI-2/) // a line isn't read
  assert.match(
    missing(exec, { last_assistant_message: block({ tickets: [{ id: 'AI-1', state: 'shipped' }] }) }),
    /AI-2/,
  )
  assert.match(missing(exec, { last_assistant_message: 'I will now run the tests.' }), /no closing deck-next block/)
  assert.match(
    missing(exec, { last_assistant_message: both, background_tasks: [{ description: 'pnpm test' }] }),
    /pnpm test/,
  )
})

test('words after the block do not hold the agent, and one that cannot be read is held with why', () => {
  const side = { done: 'side' }
  assert.equal(
    missing(side, { last_assistant_message: `${block({ state: 'done', why: 'fixed x' })}\n\nTell me if not.` }),
    '',
  )
  assert.match(
    missing(side, { last_assistant_message: 'Done.\n\n```deck-next\n{"state": done}\n```' }),
    /can't be read \(its JSON does not parse/,
  )
})

test('it may stop when it asks the person something it cannot go on without', () => {
  assert.equal(missing(exec, { last_assistant_message: block({ state: 'needs-you', why: 'which API?' }) }), '')
  const decide = block({
    directions: [{ title: 'Pick one', steps: [{ act: 'decide', need: 'must', text: 'A or B' }] }],
  })
  assert.equal(missing(exec, { last_assistant_message: decide }), '')
})

test('each role has its own end, and a review with crit needs its line printed in the run', () => {
  assert.equal(missing({ done: 'prep', settled: true }, { last_assistant_message: block({ prep: 'feat/a' }) }), '')
  assert.match(missing({ done: 'prep', settled: true }, { last_assistant_message: block({ state: 'done' }) }), /prep/)
  assert.equal(missing({ done: 'side' }, { last_assistant_message: block({ state: 'done', why: 'fixed x' }) }), '')
  assert.equal(missing({ done: 'stack' }, { last_assistant_message: block({ state: 'done', prs: [{ n: 1 }] }) }), '')
  assert.match(missing({ done: 'stack' }, { last_assistant_message: block({ state: 'done' }) }), /prs/)
  const review = { done: 'review', crit: true, settled: false }
  assert.match(missing(review, { last_assistant_message: block({ state: 'done' }) }), /crit is not up/)
  assert.equal(
    missing(review, { last_assistant_message: block({ state: 'done' }) }, 'crit is at http://localhost:3123'),
    '',
  )
  // crit keeps running in the background: that is the point
  assert.equal(
    missing(
      { done: 'revise', crit: false, settled: false },
      { last_assistant_message: block({}), background_tasks: [{}] },
    ),
    '',
  )
})

test('it holds an agent at most three times in a row', () => {
  const fb = (c: string) => JSON.stringify({ type: 'user', message: { content: c } })
  const t = [
    fb('Ship AI-1'),
    fb('Stop hook feedback:\nx'),
    JSON.stringify({ type: 'assistant' }),
    fb('<system-reminder>\nThe text below...\nStop hook feedback:\ny'),
  ]
  assert.equal(blocksInARow(t.join('\n')), 2)
  assert.equal(blocksInARow([fb('Stop hook feedback: z'), fb('go on')].join('\n')), 0)
})

test('the hook as Claude Code runs it: blocks with the reason, lets a finished run end, and never holds on bad input', () => {
  const dir = mkdtempSync(join(tmpdir(), 'stop-check-'))
  const transcript = join(dir, 't.jsonl')
  writeFileSync(transcript, JSON.stringify({ type: 'user', message: { content: 'Ship AI-1' } }) + '\n')
  const run = (settings: string, input: string) => {
    const command: string = JSON.parse(settings).hooks.Stop[0].hooks[0].command
    const r = spawnSync('sh', ['-c', command], { input, env: { ...process.env, ...stopCheckEnv }, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    return r.stdout.trim() ? JSON.parse(r.stdout) : undefined
  }
  const ship = goalSettings(['AI-1'])
  const held = run(ship, JSON.stringify({ last_assistant_message: 'Working on it.', transcript_path: transcript }))
  assert.equal(held.decision, 'block')
  assert.match(held.reason, /AI-1/)
  const ok = block({ tickets: [{ id: 'AI-1', state: 'shipped' }] })
  assert.equal(run(ship, JSON.stringify({ last_assistant_message: ok, background_tasks: [] })), undefined)
  assert.equal(run(ship, 'not json'), undefined)
  assert.equal(run(handGoalSettings('review', false), JSON.stringify({ last_assistant_message: block({}) })), undefined)
})
