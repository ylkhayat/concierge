// The Agents view's rows, in plain words. Pure (agentRows.test.ts): the server's /running (runs, worktrees, machines) and
// what the Inbox says waits on you go in; the rows, their sections, the sentence under each and the machines come out.
// Nothing here knows a screen. The words are for the owner, never jargon: "Watching CI on #6001, then revise".
import type { Slot } from '../../../server/pool.ts'
import { short } from '../../time.ts'
import type { Standing } from '../../../shared/workState.ts'

export type Watch = {
  id?: string
  check: string
  then: string
  until: string
  at?: string
  run?: string
  log?: string
  on?: string
  error?: string
}
/** One run as /running gives it. `doing` and `costUsd` are newer than the page: a server that does not send them is fine. */
export type Run = {
  key: string
  kind: 'pr' | 'exec' | 'plan' | 'other'
  id: string
  label: string
  state: string
  since?: string
  machine?: string
  tasks: number
  ended: number
  watches?: Watch[]
  parent?: string
  role?: string
  helpers?: number
  doing?: string
  costUsd?: number
  kids?: import('./graph.ts').Kid[] // what it started, a helper's own under it (newer servers)
  session?: string // its Claude session, for the resume command (newer servers)
  task?: string // what it is for, in a word or two: Revise, Ship (newer servers)
  repo?: string
  /** it says nothing in the middle of its turn: since when, and what it did last (server/launches.ts quietOf) */
  quiet?: { since: string; did?: string }
  /** as silent, but at work: a command has run under it since then */
  runs?: { since: string; cmd?: string }
  /** you asked what it is doing, and what it said to that */
  asked?: { at: string; answer?: string; answeredAt?: string }
}
export type Held = Slot & { pr?: string; label?: string; run?: string }
export type Host = { name: string; up: boolean; here: boolean }
/** What the Inbox says about a run's work: its key there (pr:<id> / ticket:<id>), how it ranks, and why in words. */
export type Asked = { key: string; rank: string; why: string }

export type Mark = 'working' | 'queued' | 'watching' | 'job' | 'finished' | 'failed' | 'asks' | 'silent'
export const SECTIONS = [
  { id: 'needs', label: 'Needs you' },
  { id: 'working', label: 'Working' },
  { id: 'waiting', label: 'Waiting' },
  { id: 'queued', label: 'Queued' },
  { id: 'finished', label: 'Recent' },
] as const
export type SectionId = (typeof SECTIONS)[number]['id']

export type AgentRow = {
  key: string
  ref: string
  title: string
  section: SectionId
  mark: Mark
  depth: 0 | 1 // a side quest sits one step under the run it works for
  parent?: string
  parentRef?: string
  where?: string // "macbookpro, pool 1": the machine and the worktree it holds
  machine?: string // the machine it runs on, short ("macbookpro", never the tailnet's full name)
  pool?: string // the worktree it holds there: "pool 1"
  ask?: Asked // the Inbox's word on it: it asked you something, or its run failed
  run: Run
  vanishedAt?: number // it left the data: kept, dimmed, for a minute
  slotPath?: string // the worktree it held when last seen: a run that left stays drawn there
}

const MIN = 60_000
const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`

/** A run's reference and title: #6001 and its title; a ticket run's ids; a stack pass. */
export function refOf(r: Pick<Run, 'kind' | 'id' | 'label'>): { ref: string; title: string } {
  if (r.kind === 'plan') return { ref: 'plan', title: r.label }
  if (r.kind === 'other') return { ref: 'run', title: r.label }
  if (r.kind === 'pr') {
    const num = r.id.split('#')[1] ?? r.id
    return { ref: `#${num}`, title: r.label.replace(new RegExp(`^#${num}\\s*`), '') || r.label }
  }
  const m = /^((?:[A-Z][A-Z0-9]*-\d+)(?:,\s*[A-Z][A-Z0-9]*-\d+)*)(?::\s*|$)([\s\S]*)$/.exec(r.label)
  if (m) return { ref: m[1].replace(/\s+/g, ' '), title: m[2].replace(/^Go ahead with:\s*-?\s*/i, '') || 'Ship run' }
  const st = /^Stack pass:\s*(.*)$/.exec(r.label)
  return st ? { ref: 'stack', title: st[1] } : { ref: /^[A-Z][A-Z0-9]*-\d+$/.test(r.id) ? r.id : 'run', title: r.label }
}

/** The key the Inbox gives the work of a run, for each thing it names: a PR's, or each ticket's. */
const inboxKeys = (r: Run): string[] =>
  r.kind === 'pr'
    ? [`pr:${r.id}`]
    : refOf(r)
        .ref.split(', ')
        .filter((x) => /^[A-Z][A-Z0-9]*-\d+$/.test(x))
        .map((x) => `ticket:${x}`)

/** The run's own words, "12m", "1h 04m", "2d 3h": time since `iso`, tabular. */
export function elapsed(iso: string | undefined, now: number): string {
  if (!iso) return ''
  const m = Math.max(0, Math.floor((now - Date.parse(iso)) / MIN))
  return m < 1
    ? 'now'
    : m < 60
      ? `${m}m`
      : m < 1440
        ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
        : `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`
}
const agoWords = (iso: string | undefined, now: number) =>
  !iso || now - Date.parse(iso) < MIN ? 'just now' : `${short(iso, now)} ago`

/** A machine's name as a row shows it: the host, without the tailnet's domain. */
export const hostName = (name: string) => name.split('.')[0]
const poolName = (x: Held) => (x.adhoc ? (x.path.split('/').pop() ?? x.path) : `pool ${x.slot}`)
const repoName = (x: Held) => x.repo.split('/').pop() ?? x.repo
/** The worktree a run holds, if one is known: by its lease first, then by the PR it sits on. */
export const heldBy = (run: Run, slots: Held[]): Held | undefined =>
  slots.find((x) => x.run === run.key) ?? (run.kind === 'pr' ? slots.find((x) => x.pr === run.id && x.busy) : undefined)
/** Every worktree that is a run's (its own, and the one a job of it has). */
export const holdsOf = (run: Run, slots: Held[]): Held[] =>
  slots.filter((x) => x.run === run.key || (run.kind === 'pr' && x.pr === run.id))
export const worktreeName = (x: Held) => `${poolName(x)} · ${repoName(x)}`

/** The rows of the runs, in no order yet (arrange). `asked`: the Inbox's items, to join by PR id / ticket id; none yet is none asked. */
export function rowsOf(runs: Run[], slots: Held[], asked: Asked[] = []): AgentRow[] {
  const by = new Map(asked.filter((a) => a.rank === 'asks' || a.rank === 'failed').map((a) => [a.key, a]))
  const refs = new Map(runs.map((r) => [r.key, refOf(r).ref]))
  return runs.map((run) => {
    const { ref, title } = refOf(run)
    const ask = inboxKeys(run)
      .map((k) => by.get(k))
      .find(Boolean)
    const jobFailed = run.watches?.find((w) => w.run && w.error)
    const slot = heldBy(run, slots),
      where = [run.machine ?? slot?.machine, slot ? poolName(slot) : undefined].filter(Boolean).join(', ') || undefined
    const section: SectionId =
      ask || jobFailed || run.quiet
        ? 'needs'
        : run.state === 'running'
          ? 'working'
          : run.state === 'queued'
            ? 'queued'
            : run.watches?.length || run.tasks > 0
              ? 'waiting'
              : 'finished'
    const job = run.watches?.some((w) => w.run),
      watch = run.watches?.length
    const mark: Mark =
      jobFailed || ask?.rank === 'failed'
        ? 'failed'
        : ask
          ? 'asks'
          : run.quiet
            ? 'silent'
            : section === 'working'
              ? 'working'
              : section === 'queued'
                ? 'queued'
                : section === 'waiting'
                  ? job
                    ? 'job'
                    : watch
                      ? 'watching'
                      : 'job'
                  : 'finished'
    const parentRef = run.parent
      ? (refs.get(run.parent) ?? (run.parent.includes('#') ? `#${run.parent.split('#')[1]}` : undefined))
      : undefined
    const machine = run.machine ?? slot?.machine
    return {
      key: run.key,
      ref,
      title,
      section,
      mark,
      depth: 0,
      parent: run.parent,
      parentRef,
      where,
      machine: machine ? hostName(machine) : undefined,
      pool: slot ? poolName(slot) : undefined,
      ask,
      run,
    }
  })
}

/** Rows in their places: the sections in their order, oldest first inside one (a new agent lands at the END, nothing
 *  above it moves), and a side quest right under the run it works for, one step in. */
export function arrange(rows: AgentRow[]): AgentRow[] {
  const keys = new Set(rows.map((r) => r.key))
  const order = (a: AgentRow, b: AgentRow) =>
    (a.run.since ?? '9').localeCompare(b.run.since ?? '9') || a.key.localeCompare(b.key)
  const sect = (r: AgentRow) => SECTIONS.findIndex((s) => s.id === r.section)
  const kids = new Map<string, AgentRow[]>()
  for (const r of rows)
    if (r.parent && keys.has(r.parent) && r.parent !== r.key) kids.set(r.parent, [...(kids.get(r.parent) ?? []), r])
  const roots = rows
    .filter((r) => !r.parent || !keys.has(r.parent) || r.parent === r.key)
    .sort((a, b) => sect(a) - sect(b) || order(a, b))
  const out: AgentRow[] = [],
    seen = new Set<string>()
  const put = (r: AgentRow, depth: 0 | 1, section: SectionId) => {
    if (seen.has(r.key)) return
    seen.add(r.key)
    out.push({ ...r, depth, section })
    for (const k of (kids.get(r.key) ?? []).sort(order)) put(k, 1, section)
  }
  for (const r of roots) put(r, 0, r.section)
  for (const r of rows) put(r, 0, r.section) // a loop of parents (never meant): nothing is lost
  return out
}

/** A run that left the data stays where it was for a minute, dimmed, "Finished just now". `prev`: the rows as drawn last
 *  time (with the ones kept). Returns `live` plus the kept ones, unarranged. */
export const VANISH_MS = 60_000
export function keepVanished(live: AgentRow[], prev: AgentRow[], now: number): AgentRow[] {
  const here = new Set(live.map((r) => r.key))
  const kept = prev
    .filter((r) => !here.has(r.key))
    .map((r) => (r.vanishedAt ? r : { ...r, vanishedAt: now, mark: 'finished' as const }))
    .filter((r) => now - r.vanishedAt! < VANISH_MS)
  return [...live, ...kept]
}

/** A run that says nothing because a command of its is still going: which, and for how long. */
const busyWords = (x: NonNullable<Run['runs']>, now: number) =>
  `running ${x.cmd ? `\`${x.cmd}\`` : 'a command'} for ${elapsed(x.since, now)}`
const upper = (s: string) => s[0].toUpperCase() + s.slice(1)

/** What a row says under its title: what it is doing now, then where. Plain words. */
export function lineOf(r: AgentRow, now: number): string {
  if (r.vanishedAt) return 'Finished just now'
  const run = r.run,
    job = run.watches?.find((w) => w.run),
    failed = run.watches?.find((w) => w.run && w.error),
    watch = run.watches?.find((w) => !w.run)
  const cmds = Math.max(0, run.tasks - (run.helpers ?? 0)),
    help = run.helpers ? n(run.helpers, 'helper') : ''
  const parts: string[] = []
  const giveUp = (w: Watch) => {
    const left = Date.parse(w.until) - now
    return left > 0 ? `gives up in ${elapsedLeft(left)}` : ''
  }
  if (r.ask) parts.push(r.ask.why)
  else if (failed) parts.push(`Its job failed: ${failed.run}`)
  else if (run.quiet)
    parts.push(
      `Nothing from it for ${elapsed(run.quiet.since, now)}`,
      ...(run.quiet.did ? [`last: ${run.quiet.did}`] : []),
    )
  else if (run.state === 'running')
    parts.push(
      run.runs ? upper(busyWords(run.runs, now)) : (run.doing ?? 'Working'),
      ...(r.where ? [r.where] : []),
      ...(help ? [help] : []),
    )
  else if (run.state === 'queued') parts.push('Queued')
  else if (job)
    parts.push(`Running a job: ${job.run}${job.on ? `, on ${job.on}` : ''}`, ...(giveUp(job) ? [giveUp(job)] : []))
  else if (watch) parts.push(`Watching ${watch.check}, then ${watch.then}`, ...(giveUp(watch) ? [giveUp(watch)] : []))
  else if (cmds) parts.push(`${n(cmds, 'command')} running in the background`, ...(help ? [help] : []))
  else if (help) parts.push(`${n(run.helpers!, 'helper agent')} at work`)
  else parts.push(`Finished ${agoWords(run.since, now)}`, ...(run.ended ? [`${n(run.ended, 'command')} ended`] : []))
  if (r.parentRef) parts.push(`for ${r.parentRef}`)
  return parts.join(' · ')
}
/** A row's quiet phrase after its title: what it does now, in a few words (where it runs and for how long are the
 *  row's own columns, so they are not said here). */
const silentWords = (run: Run, now = Date.now()) =>
  [`nothing for ${elapsed(run.quiet!.since, now)}`, run.quiet!.did && `last: ${run.quiet!.did}`]
    .filter(Boolean)
    .join(', ')
export function hintOf(r: AgentRow): string {
  if (r.vanishedAt) return 'Finished just now'
  const run = r.run,
    failed = run.watches?.find((w) => w.run && w.error),
    job = run.watches?.find((w) => w.run),
    watch = run.watches?.find((w) => !w.run)
  const cmds = Math.max(0, run.tasks - (run.helpers ?? 0))
  if (r.ask) return r.ask.why
  if (failed) return `Its job failed: ${failed.run}`
  if (run.quiet) return silentWords(run)
  if (run.state === 'running')
    return [
      run.runs ? busyWords(run.runs, Date.now()) : (run.doing ?? 'Working'),
      run.helpers ? n(run.helpers, 'helper') : '',
    ]
      .filter(Boolean)
      .join(' · ')
  if (run.state === 'queued') return 'Queued'
  if (job) return `Running a job: ${job.run}`
  if (watch) return `Watching ${watch.check}, then ${watch.then}`
  if (cmds) return `${n(cmds, 'command')} in the background`
  if (run.helpers) return `${n(run.helpers, 'helper agent')} at work`
  return run.ended ? `Finished · ${n(run.ended, 'command')} ended` : 'Finished'
}

/** How a run stands, in the words and the mark every list uses (shared/workState.ts). */
export function standingOf(r: AgentRow): Standing {
  if (r.vanishedAt) return { state: 'done' }
  const watch = r.run.watches?.find((w) => !w.run),
    job = r.run.watches?.some((w) => w.run)
  switch (r.mark) {
    case 'failed':
      return { state: 'failed' }
    case 'asks':
      return { state: 'asks' }
    case 'silent':
      return { state: 'silent' }
    case 'working':
      return { state: 'working' }
    case 'queued':
      return { state: 'queued' }
    case 'finished':
      return { state: 'done' }
    default:
      return {
        state: 'waiting',
        what: job ? 'a job' : watch ? (/\bCI\b/.test(watch.check) ? 'CI' : 'a check') : 'a command',
      }
  }
}
/** What a run is for, in a word or two. A server from before it said so: by its kind. */
export const taskOf = (r: AgentRow): string =>
  r.run.task ?? (r.run.kind === 'plan' ? 'Plan' : r.run.kind === 'exec' ? 'Ship' : 'Work')
/** A repository's short name: "app", never "acme/app". */
export const repoShort = (repo?: string) => repo?.split('/').pop() ?? ''
/** The quiet words of a row: the repository, then what it does, when its state's word does not say that already. */
export const noteOf = (r: AgentRow): string => {
  // ("Failed · while running checks": its word is in the row's state already)
  const doing = r.mark === 'queued' || r.vanishedAt ? '' : hintOf(r).replace(/^(failed|asks you|working)( · |$)/i, '')
  // (what it said when you asked says more than its last step)
  const said = r.mark === 'working' && r.run.asked?.answer
  if (said) return [repoShort(r.run.repo), `it says: ${said}`].filter(Boolean).join(' · ')
  return [repoShort(r.run.repo), /^finished$/i.test(doing) ? '' : doing].filter(Boolean).join(' · ')
}

/** What the row shows in its place column: "macbookpro · pool 1", or the machine alone. */
export const placeOf = (r: Pick<AgentRow, 'machine' | 'pool'>): string =>
  [r.machine, r.pool].filter(Boolean).join(' · ')

/** "60m", "1h 04m": a span left, as a clock reads it. */
const elapsedLeft = (ms: number) => {
  const m = Math.max(1, Math.round(ms / MIN))
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

/** The state in one word, for the detail's chip. */
export const stateWord = (r: AgentRow): string =>
  r.vanishedAt
    ? 'Finished'
    : r.mark === 'failed'
      ? 'Failed'
      : r.mark === 'silent'
        ? 'Not responding'
        : r.mark === 'asks'
          ? 'Asked you'
          : r.mark === 'working'
            ? 'Working'
            : r.mark === 'queued'
              ? 'Queued'
              : r.mark === 'watching'
                ? 'Watching'
                : r.mark === 'job'
                  ? 'Running a job'
                  : 'Finished'

/** The sentence beside the heading: "3 working · 1 queued · 2 of 4 worktrees in use". */
export function summaryOf(runs: Run[], slots: Held[]): string {
  const working = runs.filter((r) => r.state === 'running').length,
    queued = runs.filter((r) => r.state === 'queued').length
  const inUse = slots.filter((x) => x.busy).length
  const parts = [
    working ? `${working} working` : '',
    queued ? `${queued} queued` : '',
    slots.length ? `${inUse} of ${slots.length} worktrees in use` : '',
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : 'Nothing is working'
}

/** The sections that have rows, with their counts (a row that left is kept but not counted). */
export function sectionsOf(rows: AgentRow[]) {
  return SECTIONS.map((s) => ({ ...s, rows: rows.filter((r) => r.section === s.id) }))
    .filter((s) => s.rows.length)
    .map((s) => ({ ...s, count: s.rows.filter((r) => !r.vanishedAt).length }))
}

export type Machine = {
  name: string
  up: boolean
  here: boolean
  jobs: boolean
  inUse: number
  total: number
  slots: { path: string; name: string; busy: boolean; holder?: { key: string; ref: string }; idle: string }[]
}
/** One card per machine: the ones the server lists as hosts and the ones a worktree names. */
export function machinesOf(
  slots: Held[],
  hosts: Host[],
  jobsOn: string | undefined,
  runs: Run[],
  now: number,
): Machine[] {
  const names = [...new Set([...hosts.map((h) => h.name), ...slots.map((x) => x.machine)])]
  return names
    .map((name) => {
      const host = hosts.find((h) => h.name === name),
        mine = slots
          .filter((x) => x.machine === name)
          .sort(
            (a, b) =>
              a.repo.localeCompare(b.repo) ||
              Number(!!a.adhoc) - Number(!!b.adhoc) ||
              a.slot - b.slot ||
              a.path.localeCompare(b.path),
          )
      return {
        name,
        up: host ? host.up : true,
        here: !!host?.here,
        jobs: jobsOn === name,
        inUse: mine.filter((x) => x.busy).length,
        total: mine.length,
        slots: mine.map((x) => {
          const run = x.busy
            ? (runs.find((r) => r.key === x.run) ??
              (x.pr ? runs.find((r) => r.kind === 'pr' && r.id === x.pr) : undefined))
            : undefined
          return {
            path: x.path,
            name: `${poolName(x)} · ${repoName(x)}`,
            busy: x.busy,
            holder: run ? { key: run.key, ref: refOf(run).ref } : undefined,
            idle: x.busy ? 'in use' : x.since ? `free · idle ${short(x.since, now)}` : 'free · never used',
          }
        }),
      }
    })
    .sort((a, b) => Number(b.jobs) - Number(a.jobs) || a.name.localeCompare(b.name))
}

/** How a machine is marked: up is green; down is a quiet grey, unless jobs are meant to run on it (then it needs you). */
export const machineTone = (m: Pick<Machine, 'up' | 'jobs'>): 'ok' | 'wait' | 'idle' =>
  m.up ? 'ok' : m.jobs ? 'wait' : 'idle'

/** "All 4 worktrees are free" / "No worktree is known": the empty state's second line. */
export const freeLine = (slots: Held[]): string =>
  !slots.length
    ? 'No worktree is known yet'
    : slots.every((x) => !x.busy)
      ? `${slots.length === 1 ? 'The worktree is' : `All ${slots.length} worktrees are`} free`
      : `${slots.filter((x) => x.busy).length} of ${slots.length} worktrees in use`

/** Which feed holds a run's activity (live.ts): a PR's by its id, a ticket run's by its key. */
export const feedKeyOf = (r: Run) => (r.kind === 'pr' ? r.id : r.key)
