// Every generated state of the app (matrix.mjs) at window sizes nobody chose:
//   node dev/preview/sizes.mjs                          the run (needs the preview: `pnpm verify:sweep` starts one)
//   node dev/preview/sizes.mjs <state> <WxH@zoom[,WxH@zoom…]> [level] [theme]     one state, loaded at the first
//                                                       size and resized through the rest: what a failure prints
// The run is two passes. The first is the same every time (SWEEP_SEED, default 1): the faults found before, each as it
// was found (sweep-cases.mjs: how to add one is said there), then every state once, in a level and
// a theme drawn for it, loaded and then resized, with no reload, through one size drawn from each band of widths
// (700–1099, 1100–1699, 1700–2599, 2600–3840, and the phone's 360–699) at a height of 600–1600 and a zoom of
// 0.8–1.25 (Settings → Interface size). The second has a seed of its own, printed, and draws states, levels, themes
// and sizes for SWEEP_BUDGET seconds (default 90): what one run did not try, the next does.
// The sizes are fast-check's (its integers lean to the ends of a range), with the edges of the bands mixed in.
// At every size, the rules of src/design/audit/predicates.ts and the kit's `clip` (the header of invariants.mjs says
// each in a line), and no page error. A fault of a kept case fails the run; one at a drawn size, of either pass, is
// printed (FOUND) and does not: a run fails only for what was fixed and came back, never for a size nobody had tried. Both print the command that shows it again. SWEEP_WORKERS (default 4) browsers at once; SWEEP_ROTATE=0 leaves the second pass out, or
// SWEEP_ROTATE=<seed> repeats one; SWEEP_ONLY=<a part of a state's name> runs a part; SWEEP_SHOT=<a folder> keeps a
// picture of every size shown (with one state and one size: the picture of a fault).
import fc from 'fast-check'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { open, sleep } from './cdp.mjs'
import { LEVELS, STATES, THEMES } from './matrix.mjs'
import { take } from './steps.mjs'
import { CASES, caseOf } from './sweep-cases.mjs'

const base = `http://localhost:${process.env.PREVIEW_PORT ?? 5199}`
const WORKERS = +(process.env.SWEEP_WORKERS ?? 4)
const BUDGET = +(process.env.SWEEP_BUDGET ?? 90) * 1000
const SEED = +(process.env.SWEEP_SEED ?? 1)
const ROTATE = process.env.SWEEP_ROTATE ?? String((Math.floor(Date.now() / 1000) % 2147483646) + 1)
const began = Date.now()

// --- the sizes
const EDGES = [360, 699, 700, 820, 1099, 1100, 1440, 1699, 1700, 1919, 1920, 2560, 3440, 3840]
const BANDS = [
  [1100, 1699],
  [700, 1099],
  [1700, 2599],
  [2600, 3840],
  [360, 699], // the phone's app: last, so the desktop's is mounted once
]
const width = ([lo, hi]) =>
  fc.oneof(
    { weight: 3, arbitrary: fc.integer({ min: lo, max: hi }) },
    { weight: 1, arbitrary: fc.constantFrom(...EDGES.filter((e) => e >= lo && e <= hi)) },
  )
const zoom = fc.oneof(
  { weight: 2, arbitrary: fc.constant(1) },
  { weight: 1, arbitrary: fc.integer({ min: 16, max: 25 }).map((n) => n / 20) },
)
const sizeIn = (band) => fc.record({ w: width(band), h: fc.integer({ min: 600, max: 1600 }), z: zoom })
/** A state's turn: a level, a theme, and one size from each band. */
const turn = fc.record({
  level: fc.constantFrom(...LEVELS),
  theme: fc.constantFrom(...THEMES),
  sizes: fc.tuple(...BANDS.map(sizeIn)),
})
const sizeName = (s) => `${s.w}x${s.h}@${s.z}`

// --- one state at its sizes, in one browser
const CHECK = `(async () => {
  const out = []
  try {
    const m = await import('/src/design/audit/predicates.ts')
    for (const r of ['over', ...m.SCREEN_RULES])
      try { for (const f of await m[r](document)) out.push([r, f.say]) } catch (e) { out.push(['error', r + ' did not run: ' + e]) }
    const main = document.querySelector('.shell-main')
    if (main) for (const s of (await import('/src/dev/stressCheck.ts')).cutWords(main, m.MOVED)) out.push(['clip', s])
  } catch (e) { out.push(['error', 'the checks did not load: ' + e]) }
  return out
})()`
// (a turn starts from an empty browser: what an earlier one kept, an open lane or a pane's focus, is not this one's)
async function show(page, state, level, theme, sizes) {
  const faults = []
  page.logs.length = 0
  await page.send('Page.navigate', { url: 'about:blank' })
  const s = await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('role', ${JSON.stringify(state.role)}); localStorage.setItem('theme', ${JSON.stringify(theme)}); localStorage.setItem('ui-scale', '${sizes[0].z}') } catch {}`,
  })
  await page.size(sizes[0].w, sizes[0].h)
  await page.send('Page.navigate', { url: base + state.path })
  await page.settle(300, 8000, 4)
  await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: s.identifier }).catch(() => {})
  // (a level or a height that does not offer the control has no such state: the page is looked at as it is. That the
  // control is there where it should be is held by verify:ui, which takes the same steps)
  for (const f of (await take(state.steps, page)).filter((f) => f.rule !== 'error'))
    faults.push({ ...f, state: state.name, level, theme, size: sizeName(sizes[0]), path: sizeName(sizes[0]) })
  for (const [i, size] of sizes.entries()) {
    if (i) {
      // (the app reads its zoom again when the window is resized: main.tsx)
      await page.js(`try { localStorage.setItem('ui-scale', '${size.z}') } catch {}`)
      await page.size(size.w, size.h)
      await page.js(`dispatchEvent(new Event('resize'))`)
      await page.settle(200, 3000, 3)
    }
    const found = await page.js(CHECK)
    if (process.env.SWEEP_SHOT) {
      const shot = await page.send('Page.captureScreenshot', { format: 'png' })
      writeFileSync(
        join(process.env.SWEEP_SHOT, `${state.name}-${sizeName(size)}.png`),
        Buffer.from(shot.data, 'base64'),
      )
    }
    // (how the window came to this size is part of the fault: the sizes before it, in order)
    const path = sizes
      .slice(0, i + 1)
      .map(sizeName)
      .join(',')
    for (const [rule, say] of found ?? [['error', 'the page did not answer']])
      faults.push({ rule, say, state: state.name, level, theme, size: sizeName(size), path })
    for (const l of new Set(page.logs.splice(0)))
      faults.push({ rule: 'error', say: l, state: state.name, level, theme, size: sizeName(size), path })
  }
  return faults
}

if (
  !(await fetch(base)
    .then((r) => r.ok)
    .catch(() => false))
) {
  console.error(`no preview at ${base}: run pnpm verify:sweep, or start the mock and vite first`)
  process.exit(1)
}
const config = (body) =>
  fetch(`${base}/api/config`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).catch(() => {})
const levelWas = (
  await fetch(`${base}/api/level`)
    .then((r) => r.json())
    .catch(() => undefined)
)?.level

// --- what to run
const [oneState, oneSize] = process.argv.slice(2)
const only = process.env.SWEEP_ONLY
const states = STATES.filter((s) => (oneState ? s.name === oneState : !only || s.name.includes(only)))
if (!states.length) {
  console.error(`no state named ${oneState ?? only}: the names are those of dev/preview/matrix.mjs STATES`)
  process.exit(1)
}
const passes = [] // { name, jobs: { state, level, theme, sizes }[], budget }
if (oneSize) {
  let job
  try {
    job = caseOf(process.argv.slice(2))
  } catch (e) {
    console.error(e.message)
    process.exit(1)
  }
  passes.push({ name: 'replay', jobs: [job], budget: Infinity })
} else {
  const kept = CASES.map((c) => caseOf(c.split(' '))).filter((c) => states.includes(c.state))
  const fixed = fc.sample(turn, { seed: SEED, numRuns: states.length })
  if (kept.length) passes.push({ name: `${kept.length} kept cases`, jobs: kept, budget: Infinity })
  passes.push({
    name: `seed ${SEED}`,
    jobs: states.map((state, i) => ({ state, ...fixed[i] })),
    budget: Infinity,
    drawn: true, // (what it finds is told, and fails nothing: a state added draws other sizes for those after it)
  })
  if (ROTATE !== '0') {
    const n = states.length * LEVELS.length * THEMES.length
    const drawn = fc.sample(fc.record({ at: fc.nat({ max: states.length - 1 }), turn }), { seed: +ROTATE, numRuns: n })
    passes.push({
      name: `seed ${ROTATE} (this run's own: SWEEP_ROTATE=${ROTATE} repeats it)`,
      jobs: drawn.map((d) => ({ state: states[d.at], ...d.turn })),
      budget: BUDGET,
      drawn: true,
    })
  }
}

// --- the run: the mock has one level at a time, so a pass shows one level's turns, then the other's
const pages = []
for (let i = 0; i < Math.min(WORKERS, Math.max(...passes.map((p) => p.jobs.length))); i++) pages.push(await open())
// warm the page: the first one from a cold vite compiles for seconds
await pages[0].send('Page.navigate', { url: base + '/' })
await pages[0].settle(500, 40000)
const all = []
let shown = 0,
  sized = 0
// A browser that stops answering (the machine slept, or it crashed) says nothing about the layout: three turns in a
// row with no answer end the run with that one sentence, in place of a fault for every state left.
let silent = 0
const DEAD = 3
for (const pass of passes) {
  let done = 0
  for (const level of LEVELS) {
    const until = Date.now() + pass.budget / LEVELS.length // (each level its share of the pass's time)
    const queue = pass.jobs.filter((j) => j.level === level)
    if (!queue.length) continue
    await config(JSON.stringify({ level }))
    await Promise.all(
      pages.map(async (page) => {
        for (;;) {
          if (Date.now() > until) return
          const job = queue.shift()
          if (!job) return
          const faults = await show(page, job.state, job.level, job.theme, job.sizes).then(
            (f) => ((silent = 0), f),
            (e) => {
              if (/did not answer in \d+s/.test(String(e)) && ++silent >= DEAD) {
                console.error(
                  `The browser stopped answering after ${shown + done} turns (did this machine sleep?). This run says nothing about the layout: run it again.`,
                )
                process.exit(2)
              }
              return [
                {
                  rule: 'error',
                  say: String(e),
                  state: job.state.name,
                  level,
                  theme: job.theme,
                  size: sizeName(job.sizes[0]),
                },
              ]
            },
          )
          all.push(...faults.map((f) => ({ ...f, drawn: !!pass.drawn })))
          done++
          sized += job.sizes.length
        }
      }),
    )
  }
  shown += done
  console.log(`${pass.name}: ${done} of ${pass.jobs.length} turns, ${Math.round((Date.now() - began) / 1000)}s in`)
}
await config(JSON.stringify({ level: levelWas ?? 'basic' }))
for (const p of pages) p.close()

// one line per fault and state: the first size it showed at, and how many more
const by = new Map()
for (const f of all) {
  const k = `${f.rule} ${f.state} ${f.say}`
  const had = by.get(k)
  if (had) had.more++
  else by.set(k, { ...f, more: 0 })
}
for (const f of by.values()) {
  console.log(
    `${f.drawn ? 'FOUND' : 'FAIL'} ${f.rule} ${f.state} ${f.size} ${f.level} ${f.theme}${f.more ? ` (+${f.more} sizes)` : ''}: ${f.say}`,
  )
  console.log(`     pnpm verify:sweep ${f.state} ${f.path} ${f.level} ${f.theme}`)
}
const rules = {}
for (const f of by.values()) rules[f.rule] = (rules[f.rule] ?? 0) + 1
console.log(
  `${STATES.length} states × ${LEVELS.length} levels × ${THEMES.length} themes; this run: ${shown} turns, ${sized} sizes, ${Math.round((Date.now() - began) / 1000)}s: ${by.size} faults${
    by.size
      ? ` (${Object.entries(rules)
          .map(([r, n]) => `${r} ${n}`)
          .join(', ')})`
      : ''
  }`,
)
if (by.size) {
  console.log(
    'Keep a fault that is not in dev/preview/sweep-cases.mjs yet: its command there is replayed on every run.',
  )
  console.log(
    'gap: what is in a pane stops at a fixed width on its far side: give the room to the last pane, past its words. cover: something lies on a control: give each its own grid area or layer. measure: cap running text at the reading column, or give a squeezed block the empty room. dock: the region must scroll, and end clear of the chat box (.dock-clear). field, markdown, push: the line says what to do. The others: as `pnpm verify:ui` says.',
  )
}
// (the kept cases run first: a fault they and a drawn size both show is kept as theirs, and fails)
const failed = [...by.values()].filter((f) => !f.drawn).length
if (by.size > failed) console.log(`${by.size - failed} of them only at drawn sizes (FOUND): told, not failed.`)
process.exit(failed ? 1 : 0)
