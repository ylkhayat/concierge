import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Hono } from 'hono'
import type { UiFaultReportBody } from '../../shared/uiFaults.ts'
import { isReport, KEEP, limiter, merge, uiFaultsRoutes, type UiFaultLine } from './uiFaults.ts'

const report = (over: Partial<UiFaultReportBody> = {}): UiFaultReportBody => ({
  v: 1,
  build: '812-1a2b3c4',
  state: {
    route: 'work',
    view: '',
    open: 'pr',
    slide: 'board',
    pane: 'check',
    layer: '',
    arr: 'ultra',
    level: 'advanced',
    theme: 'dark',
    focus: true,
    chat: true,
    aside: false,
  },
  win: [3440, 1322],
  zoom: 1.15,
  dpr: 2,
  ms: 7.4,
  faults: [
    {
      rule: 'overlap',
      at: ['div.work > aside.work-lane', 'div.work > section.work-panel'],
      box: [2100, 48, 420, 1100],
    },
  ],
  ...over,
})
const fresh = (d: { perMinute?: number; now?: () => number } = {}) => {
  const file = join(mkdtempSync(join(tmpdir(), 'ui-faults-')), 'ui-faults.json')
  const app = new Hono()
  uiFaultsRoutes(app, { file, ...d })
  const post = (body: unknown) =>
    app.request('/ui/faults', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  const get = async (q = '') => (await (await app.request(`/ui/faults${q}`)).json()) as { faults: UiFaultLine[] }
  return { app, file, post, get }
}

test('a report is kept and read back, the newest first, and written to the state file', async () => {
  const { post, get, file } = fresh()
  assert.equal((await post(report())).status, 200)
  assert.equal((await post(report({ win: [1440, 900] }))).status, 200)
  const { faults } = await get()
  assert.deepEqual(
    faults.map((f) => f.win[0]),
    [1440, 3440],
  )
  assert.equal(faults[1].state, 'work/-/pr/board/check/-/ultra/advanced/dark+focus+chat')
  assert.equal(faults[1].rule, 'overlap')
  assert.deepEqual(faults[1].found, [
    { at: ['div.work > aside.work-lane', 'div.work > section.work-panel'], box: [2100, 48, 420, 1100] },
  ])
  assert.equal((JSON.parse(readFileSync(file, 'utf8')) as unknown[]).length, 2)
  assert.equal((await get('?limit=1')).faults.length, 1)
})

test('the same rule in the same state at the same size is one line, counted', async () => {
  const { post, get } = fresh()
  await post(report())
  await post(
    report({
      ms: 9,
      faults: [
        { rule: 'overlap', at: ['div.a'], box: [1, 2, 400, 4] },
        { rule: 'overlap', at: ['div.b'], box: [5, 6, 7, 8] },
      ],
    }),
  )
  await post(report({ zoom: 1 })) // another zoom is another line
  await post(report({ faults: [{ rule: 'clip', at: [], box: [0, 0, 1, 1] }] })) // and so is another rule
  const { faults } = await get()
  assert.equal(faults.length, 3)
  const twice = faults.find((f) => f.rule === 'overlap' && f.zoom === 1.15)!
  assert.equal(twice.count, 2)
  assert.deepEqual(
    twice.found.map((x) => x.at[0]),
    ['div.a', 'div.b'],
  ) // what the latest look found, each with its box
})

test('only the last lines are kept', () => {
  let lines: UiFaultLine[] = []
  for (let i = 0; i < KEEP + 25; i++) lines = merge(lines, report({ win: [1000 + i, 900] }), new Date(i).toISOString())
  assert.equal(lines.length, KEEP)
  assert.equal(lines[0].win[0], 1025)
  assert.equal(lines.at(-1)!.win[0], 1000 + KEEP + 24)
})

test('a body that could carry a name or a word of the page is refused', async () => {
  const { post, get } = fresh({ perMinute: 1000 })
  const r = report()
  const bad: [string, unknown][] = [
    ['an unknown field', { ...r, title: 'Fix the login page' }],
    ['a field of a fault', { ...r, faults: [{ ...r.faults[0], text: 'Fix the login page' }] }],
    ['a field of the state', { ...r, state: { ...r.state, id: 'acme/app#12' } }],
    ['a state that is a name', { ...r, state: { ...r.state, pane: 'acme/app#12' } }],
    ['a state with a ticket in it', { ...r, state: { ...r.state, open: 'AC-12' } }],
    ['a selector with words', { ...r, faults: [{ rule: 'clip', at: ['div "Fix the login"'], box: [0, 0, 1, 1] }] }],
    ['a selector with an id', { ...r, faults: [{ rule: 'clip', at: ['div#acme-app-12'], box: [0, 0, 1, 1] }] }],
    ['a selector with an attribute', { ...r, faults: [{ rule: 'clip', at: ['a[href="/x"]'], box: [0, 0, 1, 1] }] }],
    ['a selector with capitals', { ...r, faults: [{ rule: 'clip', at: ['div.Acme'], box: [0, 0, 1, 1] }] }],
    ['a rule with words', { ...r, faults: [{ rule: 'the title is cut', at: [], box: [0, 0, 1, 1] }] }],
    ['a build that is a branch', { ...r, build: 'feature/secret-thing' }],
    ['a box that is not numbers', { ...r, faults: [{ rule: 'clip', at: ['div'], box: ['a', 0, 1, 1] }] }],
    ['no fault', { ...r, faults: [] }],
    ['too many faults', { ...r, faults: Array.from({ length: 13 }, () => r.faults[0]) }],
    ['another version', { ...r, v: 2 }],
    ['not an object', [r]],
    ['not JSON', '{"v":1,'],
  ]
  for (const [what, body] of bad) {
    const res = await post(body)
    assert.equal(res.status, 400, what)
    assert.equal(((await res.json()) as { code: string }).code, 'invalid', what)
  }
  assert.equal((await get()).faults.length, 0)
  assert.equal(isReport(r), true)
})

test('reports are taken at a bounded rate, and again a minute later', async () => {
  let t = 1_000_000
  const { post, get } = fresh({ perMinute: 3, now: () => t })
  for (let i = 0; i < 3; i++) assert.equal((await post(report({ win: [1000 + i, 900] }))).status, 200)
  assert.equal((await post(report({ win: [2000, 900] }))).status, 429)
  assert.equal((await get()).faults.length, 3)
  t += 61_000
  assert.equal((await post(report({ win: [2000, 900] }))).status, 200)
  const allow = limiter(2, () => t)
  assert.deepEqual([allow(), allow(), allow()], [true, true, false])
})
