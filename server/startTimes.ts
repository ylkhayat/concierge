// How long a start takes, kept for every run: from the moment it was asked for to its place in the queue being taken,
// its process starting (here, or on the machine it was sent to) and its first word. "Is it faster" stays answerable:
// each start is one line in this machine's starts log and the last few hundred are kept in memory, read by
// GET /api/debug/starts with their medians. Cheap: a handful of Date.now() per run, one appended line when it has
// started (or ended without starting).
import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { appendFile } from 'node:fs/promises'
import { join } from 'node:path'
import { mine } from './perMachine.ts'
import { STATE_DIR } from './paths.ts'

/** One start. Every figure is milliseconds; each stage is counted from the end of the one before it. */
export type Start = {
  key: string // the run: a PR's id, exec:<run>, visuals:<pr>…
  kind: string // review, revise, reply, exec…
  at: string // when it was asked for (or put back in the queue)
  on?: string // the machine it was sent to (none: this one)
  waitMs: number // asked → its turn came (the queue, a retry's delay, a plan it waited for)
  prepMs?: number // its turn → its process asked for (its prompt built, a reply sorted when that comes first)
  spawnMs?: number // asked for → the process is there (on another machine: that machine took it)
  workerMs?: number // on another machine: what that machine took to start the process, by its own clock
  firstLineMs?: number // the process there → its first line of output (the tool is up)
  firstWordMs?: number // the process there → the model's first words or tool call
  totalMs?: number // asked → first word: what the person waited
  ended?: string // it ended before its first word: why (a reason code or the error's first words)
}

type Open = {
  key: string
  kind: string
  t0: number
  placed: number
  on?: string
  asked?: number
  spawned?: number
  workerMs?: number
  line?: number
}
const open = new Map<string, Open>()
const KEEP = 500
const recent: Start[] = []
const FILE = () => mine(join(STATE_DIR, 'starts.jsonl'))

// the starts kept from before this process started: the log's tail, read once, before anything is added to it
try {
  const fd = openSync(FILE(), 'r'),
    size = fstatSync(fd).size,
    n = Math.min(size, 200_000),
    buf = Buffer.alloc(n)
  readSync(fd, buf, 0, n, size - n)
  closeSync(fd)
  for (const l of buf
    .toString()
    .split('\n')
    .slice(size > n ? 1 : 0)
    .slice(-KEEP)) {
    try {
      if (l) recent.push(JSON.parse(l) as Start)
    } catch {
      /* a cut line */
    }
  }
} catch {
  /* none yet */
}

function close(o: Open, more: Partial<Start>) {
  open.delete(o.key)
  const s: Start = {
    key: o.key,
    kind: o.kind,
    at: new Date(o.t0).toISOString(),
    ...(o.on && { on: o.on }),
    waitMs: Math.max(0, o.placed - o.t0),
    ...(o.asked !== undefined && { prepMs: o.asked - o.placed }),
    ...(o.spawned !== undefined && { spawnMs: o.spawned - (o.asked ?? o.placed) }),
    ...(o.workerMs !== undefined && { workerMs: o.workerMs }),
    ...(o.line !== undefined && o.spawned !== undefined && { firstLineMs: o.line - o.spawned }),
    ...more,
  }
  recent.push(s)
  if (recent.length > KEEP) recent.shift()
  void appendFile(FILE(), JSON.stringify(s) + '\n').catch(() => {
    /* a measure, never a failure */
  })
  return s
}

const again = new Map<string, number>()
/** It was put back in the queue by hand (run again): its wait counts from now, not from when it was first asked for. */
export function requeued(key: string, now = Date.now()) {
  again.set(key, now)
}
/** When a queued record's wait began: when it was asked for, or when its last go ended and put it back. */
export const since = (t: { queuedAt: string; endedAt?: string }) =>
  Math.max(Date.parse(t.queuedAt) || 0, t.endedAt ? Date.parse(t.endedAt) || 0 : 0)
/** Its turn came: it leaves the queue for `on` (none: this machine). `t0`: when it was asked for or last put back. */
export function placed(key: string, kind: string, t0: number, on?: string, now = Date.now()) {
  const from = Math.max(t0, again.get(key) ?? 0)
  again.delete(key)
  open.set(key, { key, kind, t0: Math.min(from || now, now), placed: now, ...(on && { on }) })
}
/** Where a start that has no first word yet stands, for the page to say at once: its workspace and prompt are being made,
 *  its process is being asked for, or it is up and reading the task. Nothing once it has spoken (or never started). */
export type Stage = 'preparing' | 'starting' | 'reading'
export function stageOf(key: string): Stage | undefined {
  const o = open.get(key)
  if (!o) return
  return o.asked === undefined ? 'preparing' : o.spawned === undefined ? 'starting' : 'reading'
}
/** Whether a start of `key` is being timed (its turn came and its first word hasn't). */
export const timing = (key: string) => open.has(key)
/** Its process is being asked for (spawn here, or the call to the other machine). */
export function asked(key: string, now = Date.now()) {
  const o = open.get(key)
  if (o && o.asked === undefined) o.asked = now
}
/** Its process is there. `workerMs`: what the other machine took, by its own clock. */
export function spawned(key: string, workerMs?: number, now = Date.now()) {
  const o = open.get(key)
  if (!o) return
  o.spawned ??= now
  if (workerMs !== undefined) o.workerMs = workerMs
}
/** A line of its output: the first one, and the first that is the model's own (`word`), which is the start's end. */
export function output(key: string, word: boolean, now = Date.now()): Start | undefined {
  const o = open.get(key)
  if (!o) return
  o.spawned ??= now
  o.line ??= now
  if (word) return close(o, { firstWordMs: now - o.spawned, totalMs: now - o.t0 })
}
/** It ended. Nothing to say when its first word came; otherwise the start is kept with why it never got there.
 *  `answered`: it ended with the person's answer and no process at all (a reply answered from the last report). */
export function ended(key: string, why: string, answered = false, now = Date.now()): Start | undefined {
  const o = open.get(key)
  if (o) return close(o, { ended: why.slice(0, 80), ...(answered && { totalMs: now - o.t0 }) })
}

const median = (xs: number[]) => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b)
  return s.length ? s[Math.floor((s.length - 1) / 2)] : undefined
}
const p90 = (xs: number[]) => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b)
  return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * 0.9))] : undefined
}
/** The recent starts, newest first, and their medians per kind and place (here, or on another machine). */
export function starts(limit = 100): {
  summary: Record<
    string,
    {
      n: number
      started: number
      waitMs?: number
      prepMs?: number
      spawnMs?: number
      firstLineMs?: number
      firstWordMs?: number
      totalMs?: number
      totalP90?: number
    }
  >
  starts: Start[]
} {
  const groups = new Map<string, Start[]>()
  for (const s of recent) {
    const k = `${s.kind} ${s.on ? 'elsewhere' : 'here'}`
    groups.set(k, [...(groups.get(k) ?? []), s])
  }
  const num = (xs: Start[], f: (s: Start) => number | undefined) =>
    median(xs.map(f).filter((x): x is number => x !== undefined))
  const summary = Object.fromEntries(
    [...groups].map(([k, xs]) => [
      k,
      {
        n: xs.length,
        started: xs.filter((s) => s.totalMs !== undefined).length,
        waitMs: num(xs, (s) => s.waitMs),
        prepMs: num(xs, (s) => s.prepMs),
        spawnMs: num(xs, (s) => s.spawnMs),
        firstLineMs: num(xs, (s) => s.firstLineMs),
        firstWordMs: num(xs, (s) => s.firstWordMs),
        totalMs: num(xs, (s) => s.totalMs),
        totalP90: p90(xs.flatMap((s) => (s.totalMs === undefined ? [] : [s.totalMs]))),
      },
    ]),
  )
  return { summary, starts: recent.slice(-limit).reverse() }
}
