// What the state costs to open, load and save: run on a COPY of a state database (it copies the file you name into a
// temporary folder first and never opens the original).   node dev/overhaul/storage-bench.ts <state.db or a snapshot>
// With no file: a synthetic state of the size the real one has (dev/overhaul/storage.md has the numbers it follows).
import { copyFileSync, mkdtempSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { StateDb } from '../../server/db.ts'
import { entriesOf, put, settled } from '../../server/merge.ts'
import { quiet, Saver } from '../../server/saves.ts'

const ms = (t: number) => Math.round((performance.now() - t) * 10) / 10
const dir = mkdtempSync(join(tmpdir(), 'cc-bench-')),
  file = join(dir, 'state.db')
const src = process.argv[2]
if (src) copyFileSync(src, file)
let t = performance.now()
const db = new StateDb(file)
const open = ms(t)
if (!src) {
  // 250 fixes of ~230 KB (patch text), 1600 runs of ~8 KB, 900 PRs of ~8.5 KB, 6500 small entries: ~83 MB
  const pad = (n: number) => 'x'.repeat(n),
    old = '2026-01-01T00:00:00.000Z',
    rows: { key: string; value: string }[] = []
  for (let i = 0; i < 250; i++)
    rows.push({
      key: `fixes/f${i}`,
      value: JSON.stringify({
        id: `f${i}`,
        state: i < 240 ? 'landed' : 'pending',
        at: old,
        ...(i < 240 && { endedAt: old }),
        patch: pad(230_000),
      }),
    })
  for (let i = 0; i < 1600; i++)
    rows.push({
      key: `execs/e${i}`,
      value: JSON.stringify({ id: `e${i}`, state: 'done', queuedAt: old, endedAt: old, summary: pad(8000) }),
    })
  for (let i = 0; i < 900; i++)
    rows.push({
      key: `prs/o/r#${i}`,
      value: JSON.stringify({ id: `o/r#${i}`, closed: i < 800, updatedAt: old, body: pad(8500) }),
    })
  for (let i = 0; i < 6500; i++)
    rows.push({ key: `background/b${i}`, value: JSON.stringify([{ id: i, text: pad(600) }]) })
  db.write(rows)
  db.trim()
}
t = performance.now()
const rows = db.all()
const read = ms(t)
t = performance.now()
const state: Record<string, unknown> = {}
let bytes = 0
for (const [k, j] of rows) {
  put(state, k, JSON.parse(j))
  bytes += j.length
}
const parse = ms(t)
t = performance.now()
const last = new Map<string, string>()
for (const [k, v] of entriesOf(state)) last.set(k, JSON.stringify(v))
const first = ms(t)

/** store.ts's changes(), as it is on main. */
function scan(whole: boolean) {
  const now = Date.now(),
    out: { key: string; value: string }[] = []
  let looked = 0,
    chars = 0
  for (const [k, v] of entriesOf(state)) {
    if (!whole && last.has(k) && settled(k, v, now)) continue
    const j = JSON.stringify(v)
    looked++
    chars += j.length
    if (last.get(k) !== j) {
      out.push({ key: k, value: j })
      last.set(k, j)
    }
  }
  return { out, looked, chars }
}
const time = (f: () => void, n = 5) => {
  const all: number[] = []
  for (let i = 0; i < n; i++) {
    const t0 = performance.now()
    f()
    all.push(performance.now() - t0)
  }
  all.sort((a, b) => a - b)
  return Math.round(all[Math.floor(n / 2)] * 10) / 10
}
const usual = scan(false),
  whole = scan(true)
const usualMs = time(() => scan(false)),
  wholeMs = time(() => scan(true))
// as it is now (saves.ts): a save that doesn't say what changed, the passes over the quiet entries that follow it, and
// a save that names the one entry it changed (a run's update of a few kilobytes), written to the database
const saver = new Saver(state, last)
saver.changes(Date.now(), true)
const busy: number[] = [],
  busyRead = { entries: 0, chars: 0 }
for (let i = 0; i < 5; i++) {
  saver.unnamed()
  const t0 = performance.now()
  saver.changes()
  busy.push(performance.now() - t0)
  if (!i) Object.assign(busyRead, saver.read)
  while (saver.owes()) saver.changes()
}
saver.unnamed()
saver.changes()
const slices: number[] = []
let sliceChars = 0
while (saver.owes()) {
  const t0 = performance.now()
  saver.changes()
  slices.push(performance.now() - t0)
  sliceChars = Math.max(sliceChars, saver.read.chars)
}
let busyChars = 0,
  busyEntries = 0
for (const [k, v] of entriesOf(state))
  if (!quiet(k, v)) {
    busyChars += last.get(k)!.length
    busyEntries++
  }
const med = (a: number[]) => Math.round([...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] * 10) / 10,
  max = (a: number[]) => Math.round(Math.max(...a) * 10) / 10
const key = [...rows.keys()].find((k) => k.startsWith('execs/')) ?? [...rows.keys()][0]
let n = 0,
  wrote = 0
const oneMs = time(() => {
  ;(state as any)[key.split('/')[0]][key.slice(key.indexOf('/') + 1)].benchTick = ++n
  saver.touch(key)
  const c = saver.changes()
  wrote = c[0].value!.length
  db.write(c)
  saver.commit(c)
}, 21)
const size = (f: string) => {
  try {
    return statSync(f).size
  } catch {
    return 0
  }
}
const mb = (c: number) => Math.round(c / 1e5) / 10
console.log(
  JSON.stringify({
    source: src ? 'a copy of a state database' : 'synthetic',
    entries: rows.size,
    jsonMB: mb(bytes),
    fileMB: mb(size(file)),
    openMs: open,
    readRowsMs: read,
    parseMs: parse,
    firstStringifyMs: first,
    before: {
      saveMs: usualMs,
      entriesRead: usual.looked,
      MBread: mb(usual.chars),
      wholeEvery30sMs: wholeMs,
      wholeMBread: mb(whole.chars),
    },
    after: {
      saveUnnamedMs: med(busy),
      withFirstSlice: { entriesRead: busyRead.entries, MBread: mb(busyRead.chars) },
      busyAlone: { entries: busyEntries, MB: mb(busyChars) },
      quietSlices: slices.length,
      quietSliceMs: { median: med(slices), max: max(slices) },
      quietSliceMaxMB: mb(sliceChars),
      saveNamedMs: oneMs,
      namedBytesWritten: wrote * 2 /* the entry and its line in the change log */,
    },
  }),
)
db.close()
