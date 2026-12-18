import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { buildFacts, buildPrompt, explain, loadOverlay, type callClaude } from './explain.ts'
import { config } from './config.ts'
import type { Pr } from './store.ts'

// a repo with one change of two files, as origin/main + a head
const repo = mkdtempSync(join(tmpdir(), 'rd-split-'))
const sh = (...a: string[]) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' }).trim()
const put = (p: string, body: string) => {
  mkdirSync(join(repo, dirname(p)), { recursive: true })
  writeFileSync(join(repo, p), body)
}
sh('init', '-q', '-b', 'main')
sh('config', 'user.email', 't@t')
sh('config', 'user.name', 't')
put('apps/web/src/a.ts', 'export const a = 1\n')
put('apps/web/src/b.ts', 'export const b = 1\n')
sh('add', '-A')
sh('commit', '-qm', 'base')
sh('update-ref', 'refs/remotes/origin/main', 'HEAD')
put('apps/web/src/a.ts', 'export const a = 2\n')
put('apps/web/src/b.ts', 'export const b = 2\n')
sh('add', '-A')
sh('commit', '-qm', 'pr')
const head = sh('rev-parse', 'HEAD')
config.repos['acme/web'] = repo

const pr = {
  id: 'acme/web#7',
  repo: 'acme/web',
  number: 7,
  title: 'Two',
  body: '',
  author: { login: 'me' },
  base: 'main',
  head: 'feat',
  headSha: head,
} as unknown as Pr

const tourOut = {
  overlay: {
    business: { headline: 'Two bumps', what: 'w', why: 'y', who: 'u', risk: 'low', riskWhy: 'r' },
    tour: {
      story: {
        push: 'p',
        dimension: 'users',
        solution: 's',
        before: { shapes: [], caption: '' },
        after: { shapes: [], caption: '' },
        questions: [],
      },
      overview: { what: 'o', why: 'y', who: 'u' },
      focus: 'f',
      steps: [
        {
          title: 'Bumps',
          kind: 'core',
          what: 'w',
          why: 'y',
          check: [],
          paths: ['apps/web/src/a.ts', 'apps/web/src/b.ts'],
        },
      ],
      outOfScope: [],
    },
  },
}
const detailOut = {
  nodes: [],
  overlay: {
    touched: ['a', 'b'].map((x) => ({ path: `apps/web/src/${x}.ts`, change: 'modified', after: 'two', why: 'bump' })),
    impact: [],
    flows: [],
  },
}
const levelsOut = {
  overlay: {
    levels: { nodes: [{ id: 'n1', level: 4, dim: 'logic', title: 't', after: 'x', why: 'y' }], links: [], files: [] },
    cards: { problem: 'p', before: 'b', approach: 'a', result: 'r', risk: 'k' },
  },
}
const NEWCOMER = { terms: [] }

type Rec = { part: string; model?: string; budget: number; schemaKeys: string[] }
function stub(over: Partial<Record<string, () => unknown>> = {}) {
  const calls: Rec[] = []
  const call: typeof callClaude = (async (
    prompt: string,
    _cwd: string,
    _s: unknown,
    _p: unknown,
    schema: any,
    budget: number,
    _sys: string,
    model?: string,
  ) => {
    const keys = Object.keys(schema.properties.overlay?.properties ?? {})
    const part = schema.required?.includes('terms')
      ? 'newcomer'
      : !schema.properties.overlay
        ? 'levelsOld'
        : keys.includes('tour')
          ? 'tour'
          : keys.includes('touched')
            ? 'detail'
            : keys.includes('levels')
              ? 'levels'
              : 'newcomer'
    calls.push({ part, model, budget, schemaKeys: keys })
    const out =
      over[part]?.() ??
      { tour: tourOut, detail: detailOut, levels: levelsOut, newcomer: NEWCOMER, levelsOld: levelsOut.overlay.levels }[
        part
      ]
    if (out instanceof Error) throw out
    return { result: out, cost: 0.1, provider: 'claude' }
  }) as never
  return { call, calls }
}
const how = (async (_f: string, f = '') => f) as never

test('explain writes the tour first, then the rest, as one explanation; the parts are their own calls', async () => {
  const s = stub()
  const writes: { ok: boolean; pending?: string[]; hasLevels: boolean }[] = []
  const o = await explain(pr, {
    progress: () => {},
    call: s.call,
    method: how,
    landed: (_p, ok) => {
      const w = loadOverlay(pr)!
      writes.push({ ok, pending: w.pending, hasLevels: !!w.levels })
    },
  })
  assert.deepEqual(
    s.calls
      .map((c) => c.part)
      .filter((p) => p !== 'newcomer')
      .sort(),
    ['detail', 'levels', 'tour'],
  )
  assert.ok(s.calls.every((c) => c.schemaKeys.length <= 3)) // none asked for the whole
  const total = s.calls.filter((c) => c.part !== 'newcomer').reduce((n, c) => n + c.budget, 0)
  assert.ok(total <= (config.explainBudgetUsd ?? 1.5) + 1e-9) // the knob is the most the explanation may spend
  assert.equal(writes.length, 3)
  assert.equal(writes[0].pending?.length, 2) // after the first part: the tour is readable, the rest named as coming
  const w = loadOverlay(pr)!
  assert.equal(w.pending, undefined)
  assert.equal(w.business.headline, 'Two bumps')
  assert.equal(w.touched.length, 2)
  assert.ok(w.levels && w.cards?.problem === 'p')
  assert.equal(o.iteration, 1)
  assert.ok(Math.abs(o.costUsd - 0.4) < 1e-9) // three parts and the newcomer pass
  assert.ok(s.calls.some((c) => c.part === 'newcomer'))
})

test('the same head again costs nothing: the cache holds', async () => {
  const s = stub()
  const o = await explain(pr, { progress: () => {}, call: s.call, method: how })
  assert.equal(s.calls.length, 0)
  assert.equal(o.iteration, 1)
})

test('a part failing leaves a readable tour with the rest named; the retry runs only that part', async () => {
  const repo2 = { ...pr, number: 8, id: 'acme/web#8' } as Pr
  const s = stub({ detail: () => new Error('model fell over'), levels: () => new Error('cut off') })
  const o = await explain(repo2, { progress: () => {}, call: s.call, method: how })
  assert.equal(o.tour?.steps.length, 1)
  // the levels failed on their own call and were drawn the old way, from the tour; the detail is what is left
  assert.deepEqual(loadOverlay(repo2)!.pending, ['detail'])
  const again = stub()
  const r = await explain(repo2, { progress: () => {}, call: again.call, method: how })
  // the levels come from the explanation by the old route once the detail is there; the detail is asked again
  assert.ok(again.calls.some((c) => c.part === 'detail'))
  assert.ok(!again.calls.some((c) => c.part === 'levels'))
  assert.ok(!again.calls.some((c) => c.part === 'tour'))
  assert.equal(r.iteration, 1) // the same iteration: a retry, not a new push
  assert.equal(loadOverlay(repo2)!.pending, undefined)
  assert.equal(loadOverlay(repo2)!.touched.length, 2)
})

test('no tour, no explanation: the others are not waited for and nothing is written', async () => {
  const p3 = { ...pr, number: 9, id: 'acme/web#9' } as Pr
  const s = stub({ tour: () => new Error('no tour') })
  await assert.rejects(explain(p3, { progress: () => {}, call: s.call, method: how }), /no tour|empty/)
  assert.equal(loadOverlay(p3), undefined)
})

test('the small model: its whole answer is kept; a bad one is written again by the large one', async () => {
  const tiny = { ...pr, number: 10, id: 'acme/web#10' } as Pr
  config.explainTier = 'small'
  try {
    const good = stub()
    await explain(tiny, { progress: () => {}, call: good.call, method: how })
    assert.ok(good.calls.filter((c) => c.part !== 'newcomer').every((c) => c.model === 'haiku'))
    const p11 = { ...pr, number: 11, id: 'acme/web#11' } as Pr
    let n = 0
    const bad = stub({
      tour: () => (n++ === 0 ? { overlay: { business: { headline: '', what: '' }, tour: { steps: [] } } } : tourOut),
    })
    await explain(p11, { progress: () => {}, call: bad.call, method: how })
    const tours = bad.calls.filter((c) => c.part === 'tour')
    assert.deepEqual(
      tours.map((c) => c.model),
      ['haiku', undefined],
    ) // small first, large after
    assert.equal(loadOverlay(p11)!.business.headline, 'Two bumps')
  } finally {
    delete config.explainTier
  }
})

test('the prompt of a part asks only for its fields; the one pass is unchanged; a digest goes in when given', async () => {
  const { facts } = await buildFacts(repo, sh('rev-parse', 'origin/main'), head, [])
  const o = { pr, base: 'b', head, facts, needSkeleton: false, sig: '', nodes: {}, asks: [], askTouched: ['x.ts'] }
  const all = buildPrompt(o)
  const tour = buildPrompt({ ...o, part: 'tour' })
  const detail = buildPrompt({ ...o, part: 'detail' })
  const levels = buildPrompt({ ...o, part: 'levels', digest: 'DIGEST-TEXT' })
  for (const k of ['overlay.touched', 'overlay.business', 'overlay.impact', 'overlay.flows', 'overlay.tour'])
    assert.ok(all.includes(`\`${k}\``))
  assert.ok(
    tour.includes('`overlay.tour`') && tour.includes('`overlay.business`') && !tour.includes('`overlay.touched`'),
  )
  assert.ok(
    detail.includes('`overlay.touched`') && detail.includes('`overlay.flows`') && !detail.includes('`overlay.tour`'),
  )
  assert.ok(levels.includes('`overlay.levels`') && levels.includes('DIGEST-TEXT') && !levels.includes('`overlay.tour`'))
  assert.ok(!all.includes('digest'))
  assert.ok(all.indexOf('`overlay.touched`') < all.indexOf('`overlay.business`')) // the order it always had
})

after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref()) // the app's modules keep timers
