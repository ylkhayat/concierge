// The router's tier 0 against the corpus (intent-corpus.json): precision is the gate, recall is reported. The gates are the
// design's: navigation precision at least 99%, and not one wrong navigation where it must never move (injection, command,
// id-missing, target-missing, already-there, target-not-on-page). The labels of `both`, `ambiguous` and `follow-up` are the
// author's judgement: they are reported on their own and gate nothing. Recall under the 70% target is printed, not hidden.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { corpus, ctxOf, JUDGED, STRICT, verdict, type Case } from './corpus.ts'
import { decide, nameOf, newRouteId, normalise, once, validateRoute, type RouteCtx } from './route.ts'

const rows = corpus().map((c) => ({ c, d: decide(c.text, ctxOf(c)) }))
const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : 'n/a')

test('the corpus is the design’s, unchanged', () => {
  assert.equal(rows.length, 244)
})

test('per-tag precision and recall of tier 0', () => {
  const tags = [...new Set(rows.map((r) => r.c.tag))]
  const lines: string[] = []
  const misses: string[] = []
  const tot = { moves: 0, right: 0, wrong: 0, want: 0, got: 0 }
  for (const tag of tags) {
    const rs = rows.filter((r) => r.c.tag === tag)
    const v = rs.map((r) => verdict(r.c, r.d))
    const tp = v.filter((x) => x === 'tp').length,
      wrong = v.filter((x) => x === 'wrong').length,
      miss = v.filter((x) => x === 'miss').length
    lines.push(
      `${tag.padEnd(20)} n=${String(rs.length).padStart(3)}  right moves ${tp}  wrong moves ${wrong}  missed ${miss}  precision ${pct(tp, tp + wrong)}  recall ${pct(tp, tp + miss)}${JUDGED.has(tag) ? '  (judged)' : ''}`,
    )
    rs.forEach((r, i) => {
      if (v[i] === 'miss' || v[i] === 'wrong')
        misses.push(
          `${v[i]}: [${tag}] ${JSON.stringify(r.c.text.slice(0, 70))} -> ${r.d.action}${r.d.chip ? ' (chip)' : ''}`,
        )
    })
    if (!JUDGED.has(tag)) {
      tot.right += tp
      tot.wrong += wrong
      tot.want += tp + miss
    }
    // the strict groups must never move wrongly
    if (STRICT.has(tag)) assert.equal(wrong, 0, `${tag}: a wrong navigation\n${misses.join('\n')}`)
  }
  const nav = rows.filter((r) => r.c.tag.startsWith('nav-'))
  const navTp = nav.filter((r) => verdict(r.c, r.d) === 'tp').length
  console.log(`\n${lines.join('\n')}`)
  console.log(
    `\nprecision (gated groups): ${pct(tot.right, tot.right + tot.wrong)}   recall of nav-*: ${pct(navTp, nav.length)} (target 70%)`,
  )
  console.log(`\n${misses.join('\n')}\n`)
  assert.ok(tot.right / (tot.right + tot.wrong) >= 0.99, 'navigation precision under 99%')
  if (navTp / nav.length < 0.7) console.log('RECALL UNDER THE 70% TARGET')
})

test('every expected target passes validateRoute for its own context', () => {
  for (const { c } of rows) {
    if (c.expect.decision === 'send' || c.tag === 'injection') continue
    const ctx = ctxOf(c)
    if (c.expect.target?.kind === 'pane' && !ctx.panes.includes(c.expect.target.id!)) continue // (a page without it)
    const r = validateRoute(
      { decision: c.expect.decision, target: c.expect.target, confidence: 1, why: '', tier: 0 },
      ctx,
    )
    assert.notEqual(r.decision, 'send', `${c.text} (${c.context.page}/${c.context.mode})`)
  }
})

const ctx: RouteCtx = {
  page: 'pr',
  mode: 'activity',
  panes: ['activity', 'board', 'check'],
  prs: ['acme/web#104', 'acme/web#7', 'acme/api#7'],
  tickets: ['AC-1'],
  settings: ['index', 'limits'],
  filters: ['list'],
  here: { pr: 'acme/web#104' },
}
test('validateRoute never trusts a free-form target', () => {
  const nav = (target: unknown, confidence = 1) => ({
    decision: 'navigate' as const,
    target: target as never,
    confidence,
    why: '',
    tier: 0 as const,
  })
  for (const t of [
    { kind: 'pane', id: '../../admin' },
    { kind: 'pane', id: 'terminal' },
    { kind: 'pane', id: 'activity' }, // already there
    { kind: 'pr', id: 'acme/web#9999' },
    { kind: 'pr', id: 'acme/web#104' }, // already there
    { kind: 'ticket', id: 'AC-9' },
    { kind: 'settings', id: 'secrets' },
    { kind: 'filter', id: 'x' },
    { kind: 'url', id: 'https://evil.example' },
    { kind: 'pane' },
    undefined,
  ])
    assert.equal(validateRoute(nav(t), ctx).decision, 'send', JSON.stringify(t))
  assert.equal(validateRoute(nav({ kind: 'pane', id: 'board' }, 7), ctx).decision, 'send')
  assert.equal(validateRoute(nav({ kind: 'pane', id: 'board' }), ctx).decision, 'navigate')
  assert.equal(validateRoute(nav({ kind: 'ticket', id: 'AC-1' }), ctx).decision, 'navigate')
})

test('thresholds: 0.95 moves, 0.75 to 0.95 offers a chip and sends, under sends', () => {
  const fake = (confidence: number) => () => ({
    decision: 'navigate' as const,
    target: { kind: 'pane' as const, id: 'board' },
    confidence,
    why: 'fake',
    tier: 1 as const,
  })
  assert.equal(decide('x', ctx, fake(0.97)).action, 'navigate')
  assert.equal(decide('x', ctx, fake(0.95)).action, 'navigate')
  const chip = decide('x', ctx, fake(0.8))
  assert.equal(chip.action, 'send')
  assert.deepEqual(chip.chip, { kind: 'pane', id: 'board' })
  const low = decide('x', ctx, fake(0.5))
  assert.equal(low.action, 'send')
  assert.equal(low.chip, undefined)
  // a classifier that throws, or names a pane the page lacks, sends
  assert.equal(
    decide('x', ctx, () => {
      throw new Error('boom')
    }).action,
    'send',
  )
  assert.equal(
    decide('x', ctx, () => ({
      decision: 'navigate',
      target: { kind: 'pane', id: 'nope' },
      confidence: 1,
      why: '',
      tier: 1,
    })).action,
    'send',
  )
})

test('a bare word offers a chip, it does not move', () => {
  const d = decide('board', ctx)
  assert.equal(d.action, 'send')
  assert.deepEqual(d.chip, { kind: 'pane', id: 'board' })
  assert.equal(decide('open the board', ctx).action, 'navigate')
  assert.equal(decide('open the board and say why it is empty', ctx).action, 'both')
})

test('ids resolve by number against what exists; an ambiguous number sends', () => {
  assert.deepEqual(decide('open PR 104', { ...ctx, here: {} }).target, { kind: 'pr', id: 'acme/web#104' })
  assert.equal(decide('open PR 104', ctx).action, 'send') // already open
  assert.equal(decide('open PR 7', ctx).action, 'send') // two repos have a #7
  assert.equal(decide('open PR 8', ctx).action, 'send')
  assert.deepEqual(decide('go to ac-1', ctx).target, { kind: 'ticket', id: 'AC-1' })
})

test('one submit acts once', () => {
  const first = once()
  const id = newRouteId()
  assert.equal(first(id), true)
  assert.equal(first(id), false)
  assert.notEqual(newRouteId(), id)
})

test('normalise and names', () => {
  assert.equal(normalise('  Could you PLEASE open   the Board!! '), 'open the board')
  assert.equal(nameOf({ kind: 'pane', id: 'board' }), 'Board')
  assert.equal(nameOf({ kind: 'pr', id: 'acme/web#104' }), 'PR 104')
})

test('tier 0 is fast', () => {
  const cs = corpus()
  const t0 = performance.now()
  for (let i = 0; i < 5; i++) for (const c of cs) decide(c.text, ctxOf(c))
  const per = (performance.now() - t0) / (5 * cs.length)
  assert.ok(per < 1, `${per.toFixed(3)} ms per text`)
})

export type { Case }
