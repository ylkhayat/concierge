// Manual benchmark of the dock's intent router over the corpus: node dev/bench/route.mjs [--tag nav-pane] [--misses]
// Never in CI. It runs tier 0 (the rules, src/next/dock/route.ts) and prints the confusion matrix, per-tag errors and the
// latency of the rule path (p50, p95, in ms, over 20 rounds of the corpus, warm). A later classifier (embedding, Ollama) plugs
// in as `classify` (text, ctx) => Route, the same shape as route0: set CLASSIFIER=./path/to/module.mjs (default export), and its
// numbers print beside tier 0's, cold start included. Output is local only.
import { corpus, ctxOf, JUDGED, verdict } from '../../src/next/dock/corpus.ts'
import { decide, route0 } from '../../src/next/dock/route.ts'

const args = process.argv.slice(2)
const only = args.includes('--tag') ? args[args.indexOf('--tag') + 1] : undefined
const cases = corpus().filter((c) => !only || c.tag === only)
const classifiers = { 'tier 0 (rules)': route0 }
if (process.env.CLASSIFIER) {
  const t0 = performance.now()
  const mod = await import(process.env.CLASSIFIER)
  classifiers[`${process.env.CLASSIFIER} (cold start ${(performance.now() - t0).toFixed(0)} ms)`] = mod.default
}
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : 'n/a')
for (const [name, classify] of Object.entries(classifiers)) {
  console.log(`\n=== ${name}: ${cases.length} cases`)
  const lat = []
  const rows = []
  for (let round = 0; round < 20; round++)
    for (const c of cases) {
      const t = performance.now()
      const d = decide(c.text, ctxOf(c), classify)
      lat.push(performance.now() - t)
      if (round === 0) rows.push({ c, d, v: verdict(c, d) })
    }
  // confusion: expected (rows) against what the router finally did (columns)
  const cols = ['send', 'navigate', 'both']
  console.log(`expected \\ did   ${cols.map((x) => x.padEnd(9)).join('')}`)
  for (const want of cols) {
    const rs = rows.filter((r) => r.c.expect.decision === want)
    console.log(
      `${want.padEnd(16)} ${cols.map((x) => String(rs.filter((r) => r.d.action === x).length).padEnd(9)).join('')}`,
    )
  }
  const tags = [...new Set(rows.map((r) => r.c.tag))]
  console.log('\ntag                  n   right  wrong  missed  precision  recall')
  for (const tag of tags) {
    const rs = rows.filter((r) => r.c.tag === tag)
    const n = (v) => rs.filter((r) => r.v === v).length
    console.log(
      `${(tag + (JUDGED.has(tag) ? '*' : '')).padEnd(20)} ${String(rs.length).padStart(3)}  ${String(n('tp')).padStart(5)}  ${String(n('wrong')).padStart(5)}  ${String(n('miss')).padStart(6)}  ${pct(n('tp'), n('tp') + n('wrong')).padStart(9)}  ${pct(n('tp'), n('tp') + n('miss')).padStart(6)}`,
    )
  }
  console.log('(* the author’s judgement: reported, not a gate)')
  if (args.includes('--misses'))
    for (const r of rows.filter((r) => r.v === 'miss' || r.v === 'wrong'))
      console.log(
        `${r.v}: [${r.c.tag}] ${JSON.stringify(r.c.text.slice(0, 80))} -> ${r.d.action}${r.d.chip ? ' (chip)' : ''}`,
      )
  lat.sort((a, b) => a - b)
  console.log(
    `\nlatency per text: p50 ${lat[Math.floor(lat.length * 0.5)].toFixed(4)} ms, p95 ${lat[Math.floor(lat.length * 0.95)].toFixed(4)} ms, max ${lat.at(-1).toFixed(3)} ms`,
  )
}
