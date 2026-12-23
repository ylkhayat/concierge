// The layout faults the page found in itself, in the browser it is really used in (src/next/audit/live.ts): kept here
// so an agent can read what the live app saw (`pnpm ui:faults [host]`, GET /api/ui/faults). Nothing is shown in the
// app: no alert, no setting.
//   POST /ui/faults   one look's report (shared/uiFaults.ts): refused unless it is exactly that shape, so it holds
//                     rules, the app's own words for where it was, sizes, selectors and boxes, and nothing else
//   GET  /ui/faults   the last KEEP faults, the newest first
// One line a fault: the same rule in the same state at the same window size and zoom is the same line (its count goes
// up, its boxes are the latest). Kept in STATE_DIR/ui-faults.json, this machine's own copy (perMachine.ts).
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Hono as App } from 'hono'
import * as v from 'valibot'
import { stateLine, UiFaultReport, type UiFaultReportBody } from '../../shared/uiFaults.ts'
import { STATE_DIR } from '../paths.ts'
import { mine } from '../perMachine.ts'
import { bodyOf } from './validate.ts'

export const KEEP = 200 // lines kept
const PER_MINUTE = 30 // reports taken a minute, from every tab together

type Fault = UiFaultReportBody['faults'][number]
/** One fault as it is kept: where and at what size, what, when first and last, how often. */
export type UiFaultLine = {
  key: string
  rule: string
  state: string
  win: [number, number]
  zoom: number
  dpr: number
  found: { at: string[]; box: Fault['box'] }[] // what the last look found of this rule: the parts each is about, and its box
  build: string
  ms: number
  first: string
  last: string
  count: number
}

/** The key a fault is one line by: the rule, the state, the window and the zoom. */
export const faultKey = (r: UiFaultReportBody, f: Fault) =>
  `${f.rule} ${stateLine(r.state)} @${r.win[0]}x${r.win[1]} z${r.zoom}`

/** A report's faults put into the lines there are: a known one is counted and refreshed, a new one is added, and the
 *  oldest are dropped past `keep`. The faults of one rule in one report are one line, each with its box. */
export function merge(lines: UiFaultLine[], r: UiFaultReportBody, at: string, keep = KEEP): UiFaultLine[] {
  const by = new Map(lines.map((l) => [l.key, l]))
  const done = new Set<string>()
  for (const f of r.faults) {
    const key = faultKey(r, f)
    if (done.has(key)) continue
    done.add(key)
    const was = by.get(key)
    by.delete(key) // (put back at the end: the newest last)
    by.set(key, {
      key,
      rule: f.rule,
      state: stateLine(r.state),
      win: r.win,
      zoom: r.zoom,
      dpr: r.dpr,
      found: r.faults.filter((x) => x.rule === f.rule).map((x) => ({ at: x.at, box: x.box })),
      build: r.build,
      ms: r.ms,
      first: was?.first ?? at,
      last: at,
      count: (was?.count ?? 0) + 1,
    })
  }
  return [...by.values()].slice(-keep)
}

/** At most `max` in any minute. */
export function limiter(max = PER_MINUTE, now: () => number = Date.now) {
  let times: number[] = []
  return () => {
    const t = now()
    times = times.filter((x) => t - x < 60_000)
    if (times.length >= max) return false
    times.push(t)
    return true
  }
}

export type Deps = { file?: string; now?: () => number; perMinute?: number }

export function uiFaultsRoutes(app: App, d: Deps = {}) {
  const file = d.file ?? mine(join(STATE_DIR, 'ui-faults.json'))
  const now = d.now ?? Date.now
  const allow = limiter(d.perMinute, now)
  let lines: UiFaultLine[] | undefined
  let writing: Promise<void> = Promise.resolve()
  const read = async () =>
    (lines ??= await readFile(file, 'utf8')
      .then((t) => JSON.parse(t) as UiFaultLine[])
      .then((l) => (Array.isArray(l) ? l : []))
      .catch(() => []))
  const save = (l: UiFaultLine[]) =>
    (writing = writing
      .then(async () => {
        const tmp = `${file}.${process.pid}.tmp`
        await mkdir(dirname(file), { recursive: true })
        await writeFile(tmp, JSON.stringify(l))
        await rename(tmp, file)
      })
      .catch((e) => console.warn('ui faults:', (e as Error).message)))

  app.post('/ui/faults', async (c) => {
    if (!allow())
      return c.json({ error: `Too many reports: at most ${d.perMinute ?? PER_MINUTE} a minute`, code: 'busy' }, 429)
    const r = await bodyOf(c, UiFaultReport)
    if (!r.ok) return r.res
    const was = await read()
    lines = merge(was, r.body, new Date(now()).toISOString())
    await save(lines)
    return c.json({ ok: true, kept: lines.length })
  })
  app.get('/ui/faults', async (c) => {
    const all = await read()
    const limit = Math.min(KEEP, Math.max(1, Number(c.req.query('limit')) || KEEP))
    return c.json({ faults: all.slice(-limit).reverse() })
  })
}

/** For a test: whether a body is a report. */
export const isReport = (body: unknown) => v.safeParse(UiFaultReport, body).success
