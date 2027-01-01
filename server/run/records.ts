// The Run records (runRecord.ts), written: a run is told of as it starts, speaks and ends by the launcher's register
// (launches.ts), and a pull request's or a ticket's run, which may be several processes one after another (a pause, a
// restart), by its own state's moves (lifecycle.ts). What the state holds of a run while it is the work's latest (its
// summary, directions, jobs) is copied onto its record from there, never judged again here. Read by the Agents pages.
import { randomUUID } from 'node:crypto'
import { fleet } from '../fleet.ts'
import { watchers, type Launch } from '../launches.ts'
import { onTransition } from '../lifecycle.ts'
import { pendingFor } from '../worktree/fixes.ts'
import { draftsFor } from '../replies.ts'
import { stale } from '../live.ts'
import {
  cutWords,
  execTask,
  heardOf,
  jobsOf,
  jobTask,
  latestOf,
  offeredOf,
  PURPOSE_TASK,
  SAID_MAX,
  showed,
  tookWay,
  trimRuns,
  windowOf,
  type RunEnd,
  type RunRecord,
} from '../runRecord.ts'
import { parseLine } from './base.ts'
import { scrub } from '../scrub.ts'
import { save, state, type ExecRun, type Job, type Pr } from '../store.ts'

/** Words kept on a record: with no secret in them (a record goes to every machine of the fleet), taken out before they
 *  are cut, as part of one is still a secret. */
const kept = (text: string, max: number) => cutWords(scrub(text), max)
const clean = <T>(x: T): T => JSON.parse(scrub(JSON.stringify(x))) as T
const ENDED = new Set(['done', 'failed', 'cancelled', 'interrupted'])
const records = () => (state.runs ??= {})
export const jobRecord = (p: Pr, j: Job) => `job:${p.id}:${j.queuedAt}`
export const execRecord = (r: ExecRun) => `exec:${r.ids.join(' → ')}:${r.id}`

/** The pull request or ticket run a key names, as the state has it now. */
type Held = { id: string; p?: Pr; job?: Job; run?: ExecRun; rec: Job | ExecRun }
function heldBy(key: string): Held | undefined {
  if (key.startsWith('exec:')) {
    const run = state.execs[key.slice(5)]
    return run && { id: execRecord(run), run, rec: run }
  }
  const p = state.prs[key]
  return p?.job && { id: jobRecord(p, p.job), p, job: p.job, rec: p.job }
}
/** The piece of work a ticket run is for: its ticket; a stack's pass, the pull request the stack stands on; a side
 *  quest, the work of the run it helps. */
function workOfExec(r: ExecRun): string | undefined {
  const id = r.ids[0] ?? ''
  const stack = /^STACK-(.+)-(\d+)$/.exec(id)
  if (stack) {
    const p = Object.values(state.prs).find((x) => x.number === +stack[2] && x.repo.endsWith(`/${stack[1]}`))
    return p && `pr:${p.id}`
  }
  if (r.role === 'side') {
    const up = r.group ?? r.parent
    if (!up) return undefined
    const parent = up.startsWith('exec:') ? state.execs[up.slice(5)] : undefined
    return parent ? (parent === r ? undefined : workOfExec(parent)) : state.prs[up] && `pr:${up}`
  }
  return id ? `ticket:${id}` : undefined
}
/** A ticket's title, from the board (app/runs.ts hands it in). */
let ticketTitle = (_: string): string | undefined => undefined
export const titleOf = (work: string | undefined): string | undefined =>
  work?.startsWith('pr:')
    ? state.prs[work.slice(3)]?.title
    : work?.startsWith('ticket:')
      ? ticketTitle(work.slice(7))
      : work?.startsWith('plan:')
        ? state.plans?.[work.slice(5)]?.title
        : undefined
const saidBy = (said: string | undefined): 'you' | 'concierge' | undefined =>
  !said ? undefined : said.startsWith('Concierge') ? 'concierge' : 'you'

/** The record of a pull request's or a ticket's run, made the first time it is told of. */
function openHeld(h: Held, key: string): RunRecord {
  const had = records()[h.id]
  if (had) return had
  const { p, job, run, rec } = h,
    work = p ? `pr:${p.id}` : workOfExec(run!)
  const by =
    (job?.auto && 'concierge') || (saidBy(rec.said) ?? (run?.byYou ? 'you' : run?.auto ? 'concierge' : undefined))
  return (records()[h.id] = {
    id: h.id,
    key,
    task: job ? jobTask(job) : execTask(run!),
    ...(work && { work }),
    title: titleOf(work) ?? run?.label ?? run?.ids.join(', ') ?? key,
    repo: p?.repo ?? run?.repo,
    ...((rec.said || by) && { asked: { ...(rec.said && { text: kept(rec.said, 2000) }), ...(by && { by }) } }),
    provider: rec.provider ?? 'claude',
    ...(rec.sessionId && { session: rec.sessionId }),
    at: rec.startedAt ?? new Date().toISOString(),
  })
}
/** Put on the record what the state holds of its run now. Returns whether that said anything new. */
function copyHeld(r: RunRecord, h: Held): boolean {
  const was = JSON.stringify(r)
  const { p, rec } = h
  if (rec.summary) r.said = kept(rec.summary, SAID_MAX)
  const next = 'next' in rec ? rec.next : undefined
  if (next?.directions?.length) r.offered = offeredOf(clean(next.directions), r.offered)
  if (r.key) {
    const tasks = state.background?.[r.key]?.map((t) => ({ ...t, cmd: scrub(t.cmd) }))
    const jobs = jobsOf(tasks, r.at, r.jobs)
    if (jobs) r.jobs = jobs
  }
  if (rec.error && r.ended === 'failed') r.error = scrub(rec.error).slice(0, 300)
  // (what it did is taken into the ledgers in the moments after it ends; later the ledgers say what came after it)
  if (p && r.endedAt && Date.now() - Date.parse(r.endedAt) < 2 * 60_000) {
    const fixes = pendingFor(state.fixes, p.id).length,
      replies = draftsFor(state.replies, p.id).length,
      asks = !!next?.directions?.some((d) => d.steps.some((s) => s.act === 'decide'))
    if (fixes || replies || asks)
      r.left = { ...(fixes && { fixes }), ...(replies && { replies }), ...(asks && { asks: true }) }
  }
  return JSON.stringify(r) !== was
}
const told = (r: RunRecord, gone: string[] = []) => {
  save(...[r.id, ...gone].map((id) => `runs/${id}`))
  stale('/agents', '/runs')
}
function end(r: RunRecord, how: RunEnd, at: string, error?: string) {
  r.ended = how
  r.endedAt = at
  if (error) r.error = scrub(error).slice(0, 300)
  told(r, trimRuns(records())) // (those that went are named too, or they stay on disk and on the other machines)
}

// the record each launch of this process writes to, and what its stream said that is not on it yet
const mineNow = new Map<string, { id: string; cost?: number; over?: boolean; text?: string; bad?: string }>()
/** Kinds with no record: a quick call (no tools, one answer) is counted in the register only; the guide's answers and
 *  the conductor's own questions are kept where they are asked (assistant.ts Kept, conductor.ts). */
const PASSING = new Set(['small', 'assistant', 'conductor'])

function started(l: Launch) {
  if (PASSING.has(l.purpose) || !fleet.mayWrite()) return
  const key = l.work?.key,
    h = key && l.purpose === 'agent' ? heldBy(key) : undefined
  let r: RunRecord
  if (h && !ENDED.has(h.rec.state)) {
    r = openHeld(h, key!)
    r.provider = l.provider
    if (h.rec.machine) r.machine = h.rec.machine
  } else {
    // (a discussion of a whole Work, or of a stack, is about its first pull request)
    const about = l.work?.about?.replace(/^stack:/, 'pr:'),
      work = /^plan:/.test(key ?? '') ? key : /^(pr|ticket):/.test(about ?? '') ? about : undefined
    const id = `run:${randomUUID()}`
    r = records()[id] = {
      id,
      ...(key && { key }),
      task: PURPOSE_TASK[l.purpose] ?? 'Work',
      ...(work && { work }),
      title: titleOf(work) ?? l.work?.label ?? PURPOSE_TASK[l.purpose] ?? 'Work',
      ...(work?.startsWith('pr:') && { repo: work.slice(3).split('#')[0] }),
      ...(l.work?.asked && { asked: { text: kept(l.work.asked, 2000), by: 'you' as const } }),
      provider: l.provider,
      ...((l.on ?? fleet.machine) && { machine: l.on ?? fleet.machine }),
      at: l.at,
    }
  }
  delete r.endedAt
  delete r.ended
  delete r.error
  mineNow.set(l.id, { id: r.id })
  told(r)
}
function said(l: Launch, m: Parameters<NonNullable<(typeof watchers)[0]['said']>>[1], raw: string) {
  const at = mineNow.get(l.id),
    r = at && state.runs?.[at.id]
  if (!r) return
  const h = heardOf(m)
  if (h.session) r.session = h.session
  if (h.model) r.model = h.model
  if (h.context) r.context = { ...h.context, ...(r.context?.of && { of: r.context.of }) }
  if (m.type === 'result') {
    at.over = true
    if (h.costUsd !== undefined) at.cost = h.costUsd
    if (m.is_error) at.bad = h.text ?? String(m.subtype ?? 'it failed')
    else if (h.text) at.text = h.text
    if (h.turns && !r.id.startsWith('job:') && !r.id.startsWith('exec:')) r.turns = (r.turns ?? 0) + h.turns
    const of = windowOf(m, r.model)
    if (of && r.context) r.context.of = of
  }
  // what it puts on the Board, as the page reads it (run/base.ts parseLine): the answer to what was asked
  if (raw.includes('```board'))
    for (const a of parseLine(raw)) {
      const titles = new Map(
        (a.board ?? []).flatMap((o) => (o.op === 'visual' ? [[o.id, scrub(o.title)] as const] : [])),
      )
      if (showed(r, { tour: a.tour && clean(a.tour), visuals: a.visuals, titles }, r.asked?.text ?? r.title, a.at))
        told(r)
    }
}
function ended(l: Launch, failed?: Error) {
  const at = mineNow.get(l.id),
    r = at && state.runs?.[at.id]
  mineNow.delete(l.id)
  if (!r) return
  // a pull request's or a ticket's ends when its own state says so: a process that ended may go on in another
  if (r.id.startsWith('job:') || r.id.startsWith('exec:')) return void save(`runs/${r.id}`)
  if (at.text) r.said = kept(at.text, SAID_MAX)
  if (at.cost) r.costUsd = (r.costUsd ?? 0) + at.cost
  const now = new Date().toISOString()
  if (at.over && !at.bad) end(r, 'done', now)
  else if (l.byYou) end(r, 'cancelled', now)
  else if (at.bad || (failed && failed.name !== 'AbortError')) end(r, 'failed', now, at.bad ?? failed?.message)
  else end(r, 'interrupted', now) // (killed, or gone without a word: nobody chose that)
}

/** You went one way of an offer (app/alertsFeed.ts goWith): said on the run that made it. */
export function tookDirection(key: string, title: string, at: string) {
  const r = fleet.mayWrite() ? latestOf(state.runs ?? {}, key) : undefined
  if (!r) return
  tookWay(r, scrub(title), at)
  told(r)
}
/** Records of runs whose work still has them as its latest: what the state learned since (a job that ended, the
 *  direction you took, the fixes collected) is put on them. */
export function refreshRuns() {
  if (!fleet.mayWrite() || !state.runs) return
  const changed: string[] = []
  for (const r of Object.values(state.runs)) {
    if (!r.key || !/^(job|exec):/.test(r.id) || Date.now() - Date.parse(r.endedAt ?? r.at) > 2 * 86_400_000) continue
    const h = heldBy(r.key)
    if (h?.id === r.id && copyHeld(r, h)) changed.push(`runs/${r.id}`)
  }
  if (!changed.length) return
  save(...changed)
  stale('/agents', '/runs')
}
/** The open records nothing is at work behind: their run ended while no server saw it (a restart, a machine lost). */
export function looseRecords(): RunRecord[] {
  const live = new Set([...mineNow.values()].map((x) => x.id))
  return Object.values(state.runs ?? {}).filter((r) => {
    if (r.endedAt || live.has(r.id)) return false
    const h = r.key ? heldBy(r.key) : undefined
    return !(h?.id === r.id && !ENDED.has(h.rec.state))
  })
}
/** Close such a record as its work has it, else as cut. */
export function endLoose(id: string) {
  const r = state.runs?.[id]
  if (!r) return
  const h = r.key ? heldBy(r.key) : undefined,
    own = h?.id === r.id ? h : undefined
  if (own) copyHeld(r, own)
  const how = own && ENDED.has(own.rec.state) ? (own.rec.state as RunEnd) : 'interrupted'
  end(r, how, own?.rec.endedAt ?? new Date().toISOString(), own?.rec.error)
}

/** Listen, once: from here on every run of this server has its record. */
let listening = false
export function keepRuns(titles?: typeof ticketTitle) {
  if (titles) ticketTitle = titles
  if (listening) return
  listening = true
  watchers.push({ started, said, ended })
  onTransition.push((entity, id, run, from, to, facts) => {
    if ((entity !== 'job' && entity !== 'exec') || !fleet.mayWrite()) return
    const rid = `${entity}:${id}:${run}`,
      key = entity === 'job' ? id : `exec:${run}`,
      h = heldBy(key),
      own = h?.id === rid ? h : undefined
    // (one that never started has nothing to look back at)
    const r = to === 'running' && own ? openHeld(own, key) : state.runs?.[rid]
    if (!r) return
    if (from === 'running') {
      if (facts.costUsd) r.costUsd = Math.round(((r.costUsd ?? 0) + facts.costUsd) * 10_000) / 10_000
      if (facts.turns) r.turns = (r.turns ?? 0) + facts.turns
    }
    if (facts.skills?.length) r.skills = facts.skills
    if (facts.steers) r.steers = facts.steers
    if (!ENDED.has(to)) {
      delete r.endedAt
      delete r.ended
      delete r.error
      return told(r)
    }
    end(r, to as RunEnd, own?.rec.endedAt ?? new Date().toISOString(), own?.rec.error)
    if (own) copyHeld(r, own)
    // its last words are read and its fixes collected just after this move
    setTimeout(refreshRuns, 3000).unref()
  })
}
