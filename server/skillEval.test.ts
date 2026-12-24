// A change to a skill is tried on the skill's own past runs before it is offered: the task a run leaves, the cases
// picked, the blind judge's answer read as a verdict, and the gate on publishing.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  budgetOf,
  flipped,
  gradeOf,
  judgePrompt,
  mayPublish,
  pickCases,
  replayPrompt,
  taskArgs,
  taskLine,
  tasksIn,
  testedOf,
  type Case,
  type Outcome,
  type Task,
} from './skillEval.ts'

const ARGS = [
  '-p',
  'Review PR 7',
  '--output-format',
  'stream-json',
  '--verbose',
  '--model',
  'opus',
  '--session-id',
  'abc',
]
const task = (at: string, prompt = 'Review PR 7'): Task => ({
  at,
  cwd: '/clones/app',
  prompt,
  args: ['--model', 'opus'],
})

test('a run leaves its task: its words and flags, without what names its session; a continued session leaves none', () => {
  assert.deepEqual(taskArgs(ARGS), ['--model', 'opus'])
  assert.equal(taskArgs([...ARGS, '--resume', 'abc']), undefined)
  const line = taskLine({
    at: '2026-12-01T10:00:00.000Z',
    cwd: '/clones/app',
    prompt: 'Review PR 7',
    args: ARGS,
    kind: 'review',
  })
  assert.deepEqual(tasksIn(['{"type":"assistant"}', line.trim(), '{"type":"concierge-task"']), [
    {
      at: '2026-12-01T10:00:00.000Z',
      cwd: '/clones/app',
      prompt: 'Review PR 7',
      args: ['--model', 'opus'],
      kind: 'review',
    },
  ])
  assert.equal(taskLine({ at: 'x', cwd: '/c', prompt: 'go on', args: ['-p', 'go on', '--resume', 's'] }), '')
  assert.equal(taskLine({ at: 'x', cwd: '/c', prompt: ' ', args: ['-p', ' '] }), '')
})

test('the cases are finished runs with their task, the newest first, one an item', () => {
  const run = (item: string, day: number, to = 'done') => ({
    item,
    startedAt: `2026-12-0${day}T10:00:00.000Z`,
    at: `2026-12-0${day}T10:20:00.000Z`,
    to,
    costUsd: day,
  })
  const tasks: Record<string, Task[]> = {
    a: [task('2026-12-01T09:59:40.000Z', 'first'), task('2026-12-05T10:00:01.000Z', 'second')],
    b: [task('2026-12-04T10:00:00.000Z')],
    c: [task('2026-12-03T10:00:00.000Z')],
    e: [task('2026-12-07T10:00:00.000Z')],
  }
  const picked = pickCases(
    // a ran twice (one scenario); d left no task (before this existed); e failed
    [run('a', 1), run('a', 5), run('b', 4), run('c', 3), run('d', 6), run('e', 7, 'failed')],
    (i) => tasks[i] ?? [],
  )
  assert.deepEqual(
    picked.map((c) => [c.item, c.task.prompt, c.was.costUsd]),
    [
      ['a', 'second', 5],
      ['b', 'Review PR 7', 4],
      ['c', 'Review PR 7', 3],
    ],
  )
  assert.deepEqual([budgetOf(0.1), budgetOf(0.9), budgetOf(9), budgetOf()], [0.5, 1.35, 3, 1.5])
})

test('a replay is the task as it was, told which copy of the skill to follow; a pasted copy is swapped', () => {
  const body = 'Read the diff, then write findings with a file and a line each. '.repeat(5).trim()
  const live = [{ path: 'SKILL.md', text: `---\nname: review-pr\n---\n${body}\n` }]
  const made = [{ path: 'SKILL.md', text: '---\nname: review-pr\n---\nRead the diff. Write findings.\n' }]
  const t = task('x', `Review PR 7.\n\n${body}\n\nEnd with a deck-next block.`)
  const p = replayPrompt(t, { name: 'review-pr', dir: '/tmp/e/after/review-pr' }, live, made)
  assert.match(p, /read \/tmp\/e\/after\/review-pr\/SKILL\.md and follow it/)
  assert.match(p, /Review PR 7\.\n\nRead the diff\. Write findings\.\n\nEnd with a deck-next block\./)
  assert.ok(!p.includes(body))
  // the arm without the change reads the task untouched
  assert.ok(replayPrompt(t, { name: 'review-pr', dir: '/tmp/e/before/review-pr' }, live, live).endsWith(t.prompt))
})

const out = (result: string, costUsd = 1): Outcome => ({ ok: true, result, costUsd, turns: 9 })
const cases: Case[] = ['a@1', 'b@2', 'c@3', 'd@4'].map((id) => ({
  id,
  item: id.split('@')[0],
  at: 'x',
  task: task('x'),
  was: {},
}))

test('the judge does not know which attempt has the change, and its answer is read back the right way round', () => {
  // (both orders are met among the cases, or the judge could learn that A is always the change)
  assert.deepEqual([...new Set(cases.map((c) => flipped(c.id)))].sort(), [false, true])
  for (const c of cases) {
    const before = out('BEFORE'),
      after = out('AFTER', 0.6)
    const p = judgePrompt(c, before, after)
    const afterIs = p.indexOf('AFTER') < p.indexOf('BEFORE') ? 'a' : 'b',
      beforeIs = afterIs === 'a' ? 'b' : 'a'
    assert.equal(afterIs === 'a', flipped(c.id))
    const j = (better: 'a' | 'b' | 'same', doneAfter = true) => ({
      a: { done: afterIs === 'a' ? doneAfter : true },
      b: { done: afterIs === 'b' ? doneAfter : true, missing: ['x'] },
      better,
      why: 'because',
    })
    assert.equal(gradeOf(c, j(afterIs), before, after).verdict, 'better')
    assert.equal(gradeOf(c, j(beforeIs), before, after).verdict, 'worse')
    assert.equal(gradeOf(c, j('same'), before, after).verdict, 'same')
    // the change no longer finishes what the skill finished before: worse, whatever the judge preferred
    assert.equal(gradeOf(c, j(afterIs, false), before, after).verdict, 'worse')
    assert.equal(gradeOf(c, j('same'), before, after).after.costUsd, 0.6)
  }
})

test('one case worse holds the change back, for the edits it was tested with', () => {
  const g = (verdict: 'better' | 'same' | 'worse', id = 'a') => ({
    id,
    item: id,
    verdict,
    why: 'It skipped the reproduction the task asks for',
    before: { done: true, costUsd: 1 },
    after: { done: verdict !== 'worse', costUsd: 0.5 },
  })
  const worse = testedOf([g('better'), g('worse', 'b'), g('same', 'c')], { result: 'h1', costUsd: 4.2 })
  assert.equal(worse.verdict, 'worse')
  assert.match(worse.why, /^Worse on 1 of 3 past runs: It skipped/)
  assert.deepEqual(worse.perRun, { before: 1, after: 0.5 })
  assert.equal(mayPublish(worse, 'h1').ok, false)
  assert.match(mayPublish(worse, 'h1').why!, /publish anyway/)
  // other edits taken since: that set was never tested, so the old verdict does not hold it
  assert.equal(mayPublish(worse, 'h2').ok, true)
  assert.equal(testedOf([g('better'), g('same', 'b')], { result: 'h', costUsd: 1 }).verdict, 'better')
  assert.equal(testedOf([g('same')], { result: 'h', costUsd: 1 }).verdict, 'same')
  const none = testedOf([], { result: 'h', costUsd: 0, skipped: ['a: its checkout is gone'] })
  assert.equal(none.verdict, 'none')
  assert.equal(none.why, 'a: its checkout is gone')
  assert.equal(mayPublish(none, 'h').ok, true)
  assert.equal(mayPublish(undefined, 'h').ok, true)
})
