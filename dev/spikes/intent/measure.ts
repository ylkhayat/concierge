// A spike: is a local sentence-embedding step better at reading a message's intent than the front desk's regex
// (server/frontDesk.ts intentOf)? Measured before anything is adopted; FINDINGS.md has the numbers and the decision.
//
//   mkdir /tmp/hf && npm i --prefix /tmp/hf @huggingface/transformers        (not a dependency of the project)
//   SPIKE_MODULES=/tmp/hf node dev/spikes/intent/measure.ts [model ...]
//
// data.json: sentences per front-desk intent (review, revise, implement, explain, ship, plan, other): the ones of
// src/next/dock/intent-corpus.json that are words to an agent, labelled by hand, plus others in English and German.
// Every third sentence of each intent is held out; the rest are the examples a message is compared with (nearest one wins).
// The models are downloaded once into SPIKE_CACHE (a temp folder unless given); the sentences never leave the machine.
import { execSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { intentOf } from '../../../server/frontDesk.ts'

const data = JSON.parse(readFileSync(new URL('./data.json', import.meta.url), 'utf8')) as Record<string, string[]>
const train: { text: string; intent: string }[] = [],
  test: { text: string; intent: string }[] = []
for (const [intent, texts] of Object.entries(data))
  texts.forEach((text, i) => (i % 3 === 2 ? test : train).push({ text, intent }))
const pct = (n: number, of: number) => `${((100 * n) / of).toFixed(1)}%`
const german = (t: string) => /[äöüß]|\b(?:den|das|mach|bitte|und|mit|ein|dem|der|die|zuerst|mir)\b/i.test(t)

console.log(`examples ${train.length}, held out ${test.length} (${test.filter((t) => german(t.text)).length} German)`)
const regexOk = test.filter((t) => intentOf(t.text) === t.intent)
console.log(`regex (intentOf)            ${pct(regexOk.length, test.length)}`)
console.log(
  `  missed: ${test
    .filter((t) => !regexOk.includes(t))
    .map((t) => `"${t.text}" → ${intentOf(t.text)} (${t.intent})`)
    .join('; ')}`,
)

const modules = process.env.SPIKE_MODULES
if (!modules) {
  console.log('SPIKE_MODULES is not set: the regex only')
  process.exit(0)
}
const entry = createRequire(join(modules, 'x.js')).resolve('@huggingface/transformers')
const t0 = performance.now()
const { pipeline, env } = await import(pathToFileURL(entry).href)
const importMs = performance.now() - t0
env.cacheDir = process.env.SPIKE_CACHE ?? mkdtempSync(join(tmpdir(), 'intent-spike-'))
console.log(
  `package: import ${importMs.toFixed(0)} ms, installed ${
    execSync(`du -sh ${join(modules, 'node_modules')}`)
      .toString()
      .split('\t')[0]
  }`,
)

const dot = (a: Float32Array, b: Float32Array) => a.reduce((s, x, i) => s + x * b[i], 0)
for (const model of process.argv.slice(2).length
  ? process.argv.slice(2)
  : ['Xenova/all-MiniLM-L6-v2', 'Xenova/paraphrase-multilingual-MiniLM-L12-v2']) {
  const t1 = performance.now()
  const embed = await pipeline('feature-extraction', model, { dtype: 'q8' })
  const one = async (s: string) => (await embed(s, { pooling: 'mean', normalize: true })).data as Float32Array
  await one('warm up')
  const loadMs = performance.now() - t1 // (with the files already on disk on a second run: the cold load; the first run adds the download)
  const t2 = performance.now()
  const ex = await Promise.all(train.map(async (t) => ({ ...t, v: await one(t.text) })))
  const indexMs = performance.now() - t2
  const times: number[] = []
  let ok = 0,
    okDe = 0
  const missed: string[] = []
  for (const t of test) {
    const t3 = performance.now()
    const v = await one(t.text)
    let best = ex[0],
      top = -1
    for (const e of ex) {
      const s = dot(v, e.v)
      if (s > top) [best, top] = [e, s]
    }
    times.push(performance.now() - t3)
    if (best.intent === t.intent) {
      ok++
      if (german(t.text)) okDe++
    } else missed.push(`"${t.text}" → ${best.intent} (${t.intent})`)
  }
  times.sort((a, b) => a - b)
  const size = execSync(`du -sh ${join(env.cacheDir, model)} 2>/dev/null || echo "?"`)
    .toString()
    .split('\t')[0]
    .trim()
  console.log(
    `${model}\n  accuracy ${pct(ok, test.length)} (German ${okDe}/${test.filter((t) => german(t.text)).length}); load ${loadMs.toFixed(0)} ms; ` +
      `${train.length} examples embedded in ${indexMs.toFixed(0)} ms; per message median ${times[times.length >> 1].toFixed(1)} ms, p95 ${times[Math.floor(times.length * 0.95)].toFixed(1)} ms; model files ${size}`,
  )
  console.log(`  missed: ${missed.join('; ')}`)
}
