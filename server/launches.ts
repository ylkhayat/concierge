// Every model run of this process, from the moment its agent is started to the moment it ends (providers.ts spawnAgent
// writes both): the one place that knows what is at work, whoever started it. The list of what runs (app/ticketBoard.ts
// runningRuns) reads it, so nothing works without showing: a run its own engine already lists (a PR's, a ticket's, a
// plan's) is found by what it works for and not listed twice; the rest are listed by what they are for.
//
// What a run works for is said where the work starts, not where the agent is spawned: `forWork(work, fn)` gives every
// run started inside `fn` that work (through awaits too), so a call ten functions down needs no new parameter.
import { AsyncLocalStorage } from 'node:async_hooks'
import type { EventEmitter } from 'node:events'
import type { Readable } from 'node:stream'
import { timedOut } from './errors.ts'
import { asText } from './chunks.ts'
import type { Purpose } from './launch.ts'
import { stale } from './live.ts'
import { scrub } from './scrub.ts'

/** What a run works for: `key` names the thing as the list of runs does (a PR's id, exec:<run>, plan:<id>), `label` says
 *  it. `about`: the piece of work it is about (`pr:<id>`, `ticket:<id>`), when it runs beside that work's own agent;
 *  `asked`: the words it was started with. */
export type Work = { key?: string; label?: string; about?: string; asked?: string }
/** `heardAt`: when it last said or did something. `did`: its last step. `resting`: its turn is over, so its silence says
 *  nothing. `byYou`: it was stopped at your word. `open`: the command it waits on now, and since when. `busy`: whether anything runs under it (background.ts
 *  busyUnder, on the machine it is on), the check its own watch goes by. `asked`: you asked what it is doing, and what it said to that. */
export type Launch = {
  id: string
  purpose: string
  provider: string
  at: string
  heardAt: string
  work?: Work
  did?: string
  resting?: boolean
  byYou?: boolean
  open?: { cmd: string; at: string }
  busy?: () => Promise<boolean>
  on?: string // the other machine it runs on
  asked?: { at: string; answer?: string; answeredAt?: string }
}
/** One line of a run's own stream, parsed (Claude Code's stream-json, or another tool's translated to it). */
export type Line = {
  type?: string
  subtype?: string
  parent_tool_use_id?: string | null
  message?: {
    model?: string
    content?: {
      type: string
      text?: string
      name?: string
      input?: Record<string, unknown>
      id?: string
      tool_use_id?: string
    }[]
    usage?: Record<string, number>
  }
  [k: string]: unknown
}
/** Told of each run as it starts, speaks and ends (run/records.ts keeps the Run records from it). `raw`: the line as written. */
export type Watcher = {
  started?: (l: Launch) => void
  said?: (l: Launch, m: Line, raw: string) => void
  ended?: (l: Launch, failed?: Error) => void
}
export const watchers: Watcher[] = []

const live = new Map<string, Launch>()
const ctx = new AsyncLocalStorage<Work>()
let n = 0

/** Run `fn` with every model run it starts marked as working for `work`. */
export const forWork = <T>(work: Work, fn: () => T): T => ctx.run(work, fn)

/** A quick structured call (a summary, a verdict, a sign-in probe) that nobody named: counted, never listed as an agent at work. */
export const listed = (l: Launch) => l.purpose !== 'small' || !!l.work

/** A run started: returns what to call when it ends. `key`: what it works for, when the caller knows it itself. A
 *  caller that says no purpose is a probe or a quick call (`small`). `out`: what it writes, read here for what every
 *  run says of itself (when it last spoke, its last step). */
export function launched(l: {
  purpose?: string
  provider: string
  key?: string
  work?: Work
  out?: Readable
  busy?: () => Promise<boolean>
  child?: Stops
  signal?: AbortSignal
  on?: string
}): (e?: unknown) => void {
  const id = `l${++n}`,
    ours = ctx.getStore() ?? l.work,
    { key: said, ...more } = { ...ctx.getStore(), ...l.work },
    key = l.key ?? said,
    work: Work | undefined = ours || key ? { ...more, ...(key && { key }) } : undefined,
    at = new Date().toISOString()
  const row: Launch = {
    id,
    purpose: l.purpose ?? 'small',
    provider: l.provider,
    at,
    heardAt: at,
    ...(work && { work }),
    ...(l.busy && { busy: l.busy }),
    ...(l.on && { on: l.on }),
  }
  live.set(id, row)
  heedStop(row, l.child, l.signal)
  // (one that says no purpose is another machine's run, started for it here, or a probe: that machine keeps its record)
  const told = l.purpose && listed(row) ? watchers : []
  if (listed(row)) stale('/running', '/frontdesk')
  for (const w of told) w.started?.(row)
  if (l.out && listed(row)) hear(row, l.out, told)
  return (e) => {
    if (!live.delete(id)) return
    if (listed(row)) stale('/running', '/frontdesk')
    for (const w of told) w.ended?.(row, e instanceof Error ? e : undefined)
  }
}

// (no secret reaches a page: taken out before the words are cut, as part of one is still a secret)
const words = (v: unknown) =>
  typeof v === 'string' && v.trim() ? scrub(v).replace(/\s+/g, ' ').trim().slice(0, 160) : ''
/** A step of a run in a few words: its command, or the file or the thing it is on. */
const stepOf = (c: { name?: string; input?: Record<string, unknown> }) => {
  const i = c.input ?? {}
  return [i.command, i.file_path, i.pattern, i.description, i.skill, i.url].map(words).find(Boolean) ?? words(c.name)
}
/** Read a run's stream beside whoever started it. Only from when they read it: a listener of ours alone would start the
 *  stream, and the first lines would be gone before they listened. */
function hear(row: Launch, out: Readable, told: Watcher[]) {
  let buf = ''
  const open = new Map<string, { cmd: string; at: string }>() // its commands that have not come back yet, oldest first
  const read = asText()
  const on = (chunk: Buffer | string) => {
    row.heardAt = new Date().toISOString()
    buf += read(chunk)
    const lines = buf.split('\n')
    buf = lines.pop()!
    for (const raw of lines) {
      // (a part of a message still being written: the whole message follows)
      if (!raw.startsWith('{') || raw.startsWith('{"type":"stream_event"')) continue
      let m: Line
      try {
        m = JSON.parse(raw) as Line
      } catch {
        continue
      }
      if (m.type === 'result') {
        row.resting = true
        open.clear()
      }
      if (m.type === 'assistant' && !m.parent_tool_use_id) {
        row.resting = false
        for (const c of m.message?.content ?? []) {
          if (c.type === 'tool_use') {
            row.did = stepOf(c)
            const cmd = words(c.input?.command)
            if (cmd && c.id) open.set(c.id, { cmd, at: row.heardAt })
          } else if (c.type === 'text' && c.text?.trim() && row.asked && !row.asked.answer)
            Object.assign(row.asked, { answer: scrub(c.text).trim().slice(0, 600), answeredAt: row.heardAt })
        }
      }
      if (m.type === 'user' && Array.isArray(m.message?.content))
        for (const c of m.message.content) if (c.type === 'tool_result' && c.tool_use_id) open.delete(c.tool_use_id)
      row.open = [...open.values()][0]
      for (const w of told) w.said?.(row, m, raw)
    }
  }
  const wait = (event: string | symbol) => {
    if (event !== 'data') return
    out.off('newListener', wait)
    out.on('data', on)
  }
  out.on('newListener', wait)
}

/** How long a run may say nothing before it reads as not responding: a turn's longest quiet step (a test suite, a long
 *  answer being thought out) is mostly shorter. Sooner than what stops it by itself (run/oneRun.ts HANG_MS). */
export const QUIET_MS = 9 * 60_000
/** A run gone silent in the middle of its turn. Something runs under it (a test suite, a build): it is at work, and
 *  `runs` says since when and on which command, when that is known. Nothing does: it is not responding (`quiet`), with
 *  what it did last. A check that says nothing within `ms`, or can't be made, says it is busy: never on a guess. */
export async function quietOf(
  l: Launch,
  now = Date.now(),
  ms = 3000,
): Promise<{ quiet?: { since: string; did?: string }; runs?: { since: string; cmd?: string } }> {
  if (l.resting || now - Date.parse(l.heardAt) < QUIET_MS) return {}
  const late = new Promise<true>((r) => setTimeout(() => r(true), ms).unref())
  const busy = l.busy ? await Promise.race([l.busy().catch(() => true), late]) : true
  return busy
    ? { runs: { since: l.open?.at ?? l.heardAt, ...(l.open && { cmd: l.open.cmd }) } }
    : { quiet: { since: l.heardAt, ...(l.did && { did: l.did }) } }
}
/** What stops a run at your word (a Cancel, a Stop) is done in here: a run ended any other way was cut off. */
let you = false
type Stops = { kill(sig?: NodeJS.Signals | number): boolean }
/** See who ends a run: by its own `kill`, or the signal it was started with. */
function heedStop(row: Launch, child?: Stops, signal?: AbortSignal) {
  const mark = () => void (row.byYou ||= you)
  signal?.addEventListener('abort', mark, { once: true })
  if (!child) return
  const kill = child.kill
  child.kill = function (sig) {
    mark()
    return kill.call(this, sig)
  }
}
export function byYou<T>(stop: () => T): T {
  you = true
  try {
    return stop()
  } finally {
    you = false
  }
}
/** The run at work under this key. */
export const launchOf = (key: string): Launch | undefined =>
  [...live.values()].findLast((l) => l.work?.key === key && l.purpose !== 'small')

/** The runs at work now, oldest first. */
export const launchesNow = (): Launch[] => [...live.values()]

const MIN = 60_000
/** The longest a run of each purpose may take. A call that hangs is ended then, so nothing waits behind it for ever. */
export const LIMIT_MS: Record<Purpose, number | undefined> = {
  agent: undefined, // a pull request's or a ticket's run: its own watch ends it (run/prRuns.ts, run/execRuns.ts)
  small: 2 * MIN,
  assistant: 5 * MIN,
  conductor: 5 * MIN,
  discussion: 10 * MIN,
  explain: 30 * MIN,
  planner: 30 * MIN,
  challenge: 30 * MIN,
  chore: 90 * MIN,
}
/** A `small` call that writes a long answer or reads a lot first (a stack's tour, a card, a page drawn). */
export const LONG_MS = 10 * MIN

/**
 * End a run that passes its limit: whoever waits for it gets the timeout as its 'error' at once, then its 'close'.
 * A run that says no purpose has no limit here: another machine's run started for it, or a probe with its own.
 */
export function endLate(
  child: EventEmitter & { kill(): boolean },
  purpose?: Purpose,
  ms = purpose && LIMIT_MS[purpose],
) {
  if (!purpose || !ms) return
  const timer = setTimeout(() => {
    child.kill()
    child.emit('error', timedOut(ms))
  }, ms).unref()
  child.once('close', () => clearTimeout(timer))
}

/** What a run with no words of its own is doing, by its purpose. */
export const PURPOSE_DOING: Record<string, string> = {
  agent: 'Working',
  discussion: 'Discussing',
  planner: 'Planning',
  challenge: 'Challenging the plan',
  explain: 'Reading the code',
  small: 'Working',
  assistant: 'Answering',
  conductor: 'Conducting',
  chore: 'Working',
}
