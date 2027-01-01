// Every format Concierge parses from a run is stated in the prompt Concierge sends, so a skill no longer has to state it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CONTRACTS, contractNote, contractsIn } from './skillContracts.ts'
import { stackContract } from './stackSkill.ts'
import { MULTI_NOTE, handoversIn, outcomesIn } from './exec.ts'
import { handoverNote } from './run/execRuns.ts'
import { DECIDE_NOTE } from './next.ts'
import { REPLIES_NOTE, repliesIn } from './replies.ts'
import { WATCH_NOTE } from './watch.ts'
import { WT_NOTE } from './worktree/pool.ts'
import { PROTOCOL, opOf } from './plans.ts'
import { SCREEN } from './visuals.ts'
import { normOf } from './crit.ts'
import { waitsOnYou } from './github.ts'
import { CRIT_URL } from './run/orchestrator.ts'

// the prompt text each contract is stated in
const STATED: Record<string, string> = {
  'exec-outcome': contractNote('exec') + MULTI_NOTE,
  handover: handoverNote() + stackContract(),
  'stack-end': stackContract(),
  'stack-pr-state': stackContract(),
  'fix-ref': stackContract(),
  'worktree-pool': WT_NOTE + stackContract(),
  'deck-next': DECIDE_NOTE,
  'deck-replies': REPLIES_NOTE,
  'deck-watch': WATCH_NOTE,
  'crit-url': contractNote('review', { crit: true }) + contractNote('revise', { crit: true }),
  'norm-finding': contractNote('review'),
  'blocking-badge': contractNote('review'),
  'verdict-badges': contractNote('revise'),
  'plan-op': PROTOCOL,
  'blueprint-shots': SCREEN,
  'slide-limits': contractNote('explainChange'),
}

test('every contract has its format stated in the prompt Concierge sends', () => {
  assert.deepEqual(Object.keys(STATED).sort(), CONTRACTS.map((c) => c.id).sort())
  for (const c of CONTRACTS) assert.ok(STATED[c.id].includes(c.format), `${c.id}: "${c.format}" is not in its prompt`)
})

test('each format, written as stated, is read by its parser', () => {
  assert.deepEqual(outcomesIn('AB-12 ab-12-fix 1a2b3c4 shipped\nAB-13 refined\nAB-14 failed: no repro'), {
    'AB-12': { outcome: 'shipped', branch: 'ab-12-fix', sha: '1a2b3c4' },
    'AB-13': { outcome: 'refined' },
    'AB-14': { outcome: 'failed', reason: 'no repro' },
  })
  assert.deepEqual(handoversIn('HANDOVER AB-9: build the export', ['AB-1']), [
    { id: 'AB-9', brief: 'build the export' },
  ])
  assert.equal(opOf('@op {"op":"add","id":"t1"}')?.op, 'add')
  assert.equal(
    repliesIn('```deck-replies\n[{"pr":3,"comment":7,"body":"![fixed] done"}]\n```')[0]?.body,
    '![fixed] done',
  )
  assert.equal('crit is at http://localhost:4567'.match(CRIT_URL)?.[1], '4567')
  const norm = normOf({
    id: 'c1',
    author: 'Claude Code',
    body: '![norm] **Name it**\n\nNorm: names are nouns\nSource: <https://x.dev/guide>\nAlign: rename it',
  })
  assert.equal(norm?.norm, 'names are nouns')
  assert.equal(norm?.fix, 'rename it')
  assert.equal(waitsOnYou({ author: { login: 'rev' }, body: "![won't fix] kept on purpose" }, 'me'), false)
})

test('a line of a skill is matched to the contracts it carries', () => {
  assert.deepEqual(
    contractsIn('End with `STACK done` or `STACK needs you: …`').map((c) => c.id),
    ['stack-end'],
  )
  assert.deepEqual(
    contractsIn('<ID> <branch> <short-sha> shipped').map((c) => c.id),
    ['exec-outcome'],
  )
  assert.deepEqual(contractsIn('Read the code first.'), [])
})
