import assert from 'node:assert/strict'
import { test } from 'node:test'
import { VISUAL_MAX } from '../shared/board.ts'
import {
  allocate,
  documentOf,
  drawer,
  entryOf,
  fragmentOf,
  make,
  promptOf,
  refOf,
  VISUAL_CSP,
  visualHeaders,
  type VisualEntry,
} from './boardVisuals.ts'

const at = new Date().toISOString()
const ready: VisualEntry = { state: 'ready', html: '<div class="x">A → B</div>', title: 'Order', at }

test('a ref is a fixed 16-character hex of its seed', () => {
  assert.equal(refOf('run:1|2026-12-20T10:00:00Z|v1'), refOf('run:1|2026-12-20T10:00:00Z|v1'))
  assert.notEqual(refOf('a|v1'), refOf('a|v2'))
  assert.match(refOf('anything'), /^[0-9a-f]{16}$/)
})

test('the three documents: a placeholder, the fragment in the theme, a failure', () => {
  const ref = 'abcdef0123456789'
  for (const doc of [documentOf(undefined, ref, 'dark'), documentOf({ ...ready, state: 'making' }, ref, 'dark')]) {
    assert.match(doc, /^<!DOCTYPE html>/)
    assert.match(doc, /state:'making'/)
    assert.doesNotMatch(doc, /reload/) // the page that holds the frame asks again, never the frame itself
    assert.doesNotMatch(doc, /A → B/)
  }
  const failed = documentOf({ ...ready, state: 'failed' }, ref, 'light')
  assert.match(failed, /state:'failed'/)
  assert.doesNotMatch(failed, /reload|A → B/)
  // ready without html is a failure, not an empty frame
  assert.match(documentOf({ ...ready, html: undefined }, ref, 'light'), /state:'failed'/)
  const light = documentOf(ready, ref, 'light'),
    dark = documentOf(ready, ref, 'dark')
  for (const [doc, fg] of [
    [light, '--fg-1:oklch(0.22 0.01 265)'],
    [dark, '--fg-1:oklch(0.96 0.003 265)'],
  ]) {
    assert.ok(doc.includes(fg))
    for (const v of [
      '--bg:',
      '--fg-2:',
      '--fg-3:',
      '--line:',
      '--accent:',
      '--ok:',
      '--warn:',
      '--bad:',
      '--font:',
      '--mono:',
    ])
      assert.ok(doc.includes(v), v)
    assert.match(doc, /background:transparent/)
    assert.match(doc, /prefers-reduced-motion: reduce/)
    assert.match(doc, /state:'ready',height:document\.documentElement\.scrollHeight/)
    assert.ok(doc.includes('<body><div class="x">A → B</div></body>'))
    // our script runs before the fragment, so a fragment that leaves a tag open can't swallow it
    assert.ok(doc.indexOf('postMessage') < doc.indexOf('A → B'))
  }
  // each theme's own tokens, and no color-scheme (it would paint an opaque page behind the picture)
  assert.match(light, /--bg:oklch\(0\.985/)
  assert.match(dark, /--bg:oklch\(0\.165/)
  assert.doesNotMatch(light + dark, /color-scheme/)
})

test('a ref is never written into a script unescaped', () => {
  const bad = '</script><script>alert(1)</script>'
  for (const e of [undefined, ready, { ...ready, state: 'failed' as const }]) {
    const doc = documentOf(e, bad, 'dark')
    assert.ok(!doc.includes('</script><script>alert'), doc)
    assert.ok(doc.includes('\\u003c/script>'))
  }
})

test('the headers: sandboxed, nothing loads, cached only once ready', () => {
  assert.equal(
    VISUAL_CSP,
    "sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:",
  )
  assert.equal(visualHeaders('making')['Cache-Control'], 'no-store')
  assert.equal(visualHeaders('failed')['Cache-Control'], 'no-store')
  assert.equal(visualHeaders('ready')['Cache-Control'], 'private, max-age=3600')
  assert.equal(visualHeaders('ready')['X-Content-Type-Options'], 'nosniff')
})

test("the maker's answer: a ```html fence stripped, nothing empty, nothing over the cap", () => {
  assert.equal(fragmentOf('```html\n<p>x</p>\n```'), '<p>x</p>')
  assert.equal(fragmentOf('```\n<p>x</p>```'), '<p>x</p>')
  assert.equal(fragmentOf('  <p>x</p>  '), '<p>x</p>')
  assert.equal(fragmentOf('```html\n\n```'), undefined)
  assert.equal(fragmentOf(''), undefined)
  assert.equal(fragmentOf('x'.repeat(VISUAL_MAX + 1)), undefined)
  assert.equal(fragmentOf('x'.repeat(VISUAL_MAX))?.length, VISUAL_MAX)
  assert.match(promptOf({ title: 'T', brief: 'B', context: 'y'.repeat(9000) }), /^Title: T\nWhat it must show: B\n/)
  assert.ok(promptOf({ title: 'T', context: 'y'.repeat(9000) }).length < 6100)
})

test('the maker stores ready, or failed on no answer and on timeout; at most two draw at once', async () => {
  let now = 0,
    most = 0
  drawer.draw = async (prompt, system) => {
    now++
    most = Math.max(most, now)
    await new Promise((r) => setTimeout(r, 20))
    now--
    assert.match(system, /Simplified Technical English/)
    if (prompt.includes('empty')) return '   '
    return '```html\n<b>made</b>\n```'
  }
  const refs = ['aaaa000000000001', 'aaaa000000000002', 'aaaa000000000003', 'aaaa000000000004']
  const out = await Promise.all(refs.map((r, i) => make(r, { title: i === 3 ? 'empty' : 't', context: 'c' })))
  assert.equal(most, 2)
  assert.deepEqual(
    out.map((e) => e.state),
    ['ready', 'ready', 'ready', 'failed'],
  )
  assert.equal((await entryOf(refs[0]))?.html, '<b>made</b>')
  assert.equal((await entryOf(refs[3]))?.state, 'failed')
  // a maker that never answers: failed when its time is up, never left making
  drawer.draw = () => new Promise(() => {})
  drawer.timeoutMs = 30
  assert.equal((await make('aaaa000000000005', { title: 't', context: 'c' })).state, 'failed')
  assert.equal((await entryOf('aaaa000000000005'))?.state, 'failed')
})

test('allocate: the agent’s own html is ready at once; else made once, whatever replays the message', async () => {
  let calls = 0
  drawer.timeoutMs = 1000
  drawer.draw = async () => {
    calls++
    return '<i>drawn</i>'
  }
  await allocate('bbbb000000000001', { title: 'mine', html: '<u>own</u>' }, 'ctx')
  assert.equal((await entryOf('bbbb000000000001'))?.html, '<u>own</u>')
  assert.equal(calls, 0)
  await Promise.all([
    allocate('bbbb000000000002', { title: 't', brief: 'b' }, 'ctx'),
    allocate('bbbb000000000002', { title: 't', brief: 'b' }, 'ctx'),
  ])
  await allocate('bbbb000000000002', { title: 't' }, 'ctx')
  assert.equal(calls, 1)
  const e = await entryOf('bbbb000000000002')
  assert.equal(e?.state, 'ready')
  assert.equal(e?.brief, 'b')
  assert.equal(await entryOf('cccc000000000000'), undefined)
})

test("a stored flow is served in today's player", async () => {
  const { diagramHtml, diagramOf } = await import('../shared/diagram.ts')
  const flow = diagramOf({
    kind: 'flow',
    nodes: [
      { id: 'a', label: 'Caller', col: 0, row: 0 },
      { id: 'b', label: 'Brain', col: 1, row: 0 },
    ],
    scenes: [{ say: 'The caller asks.', moves: [{ path: ['a', 'b'] }] }],
  })!
  const old = diagramHtml(flow).replace('height:100vh', 'max-width:1180px').replace(' data-fit', '')
  assert.doesNotMatch(old, /data-fit/)
  assert.equal(diagramOf(/<script type="application\/json">([\s\S]*?)<\/script>/.exec(old)![1])!.kind, 'flow')
})
