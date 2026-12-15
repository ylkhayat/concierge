import { currentRole, slot } from './roles.ts'
import { reach } from './launch.ts'
import { copilotProblem, geminiSignedIn } from './providers.ts'
import { UNTRUSTED_ARGS, UNTRUSTED_NOTE, untrustedEnv } from './untrusted.ts'
import { type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { appendFile, readdir, stat } from 'node:fs/promises'
import { freemem, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { explain, loadOverlay, mapBase } from './explain.ts'
import { issueNote, issueOf, shipIssuesPrompt } from './issues.ts'
import {
  execCommand,
  furthest,
  goalSettings,
  handGoalSettings,
  handoversIn,
  MULTI_NOTE,
  outcomesIn,
  phaseOf,
  prLinksIn,
  prStatesIn,
  stackLinesIn,
  type Phase,
} from './exec.ts'
import { defaultBranch, refreshOne, runOwns } from './github.ts'
import { fill } from './config.ts'
import {
  baselineId,
  boardPrompt,
  capturePrompt,
  chatPrompt,
  hasSet,
  setsOf,
  setupPrompt,
  shotsDir,
  slugOf,
  VISUALS_DIR,
  type ChatView,
} from './visuals.ts'
import { tokensFor } from './tokens.ts'
import {
  STATE_DIR,
  config,
  isFollowUp,
  type BaseTask,
  type ExecRun,
  type ExplainTask,
  type Job,
  type JobState,
  LOG_DIR,
  MAX_CONTINUES,
  overBudget,
  save,
  slow,
  spentToday,
  state,
  type JobKind,
  type Pr,
  addSpend,
  runCap,
} from './store.ts'
import { authFailed, cantPay, checkClaudeAuth } from './claudeLogin.ts'
import { planNote } from './router.ts'
import { missingOn } from './connections.ts'
import { markUsed, skillsIn, skillsNote } from './orgSkills.ts'
import { normsNote } from './norms.ts'
import { CLAUDE_HOME, agentHomesReady } from './agentHome.ts'

import { cloneState, reviewIn } from './setup.ts'
import { noCrit, NO_CRIT_INSTRUCTIONS, NO_CRIT_REVISE, ownReviewKey } from './crit.ts'
import { directionNote } from './stackDirection.ts'
import { brief, capOf, keepSession, likelyRoute, modelOf, routeReply } from './replyRoute.ts'
import {
  accountOf,
  accounts,
  available,
  chosenFor,
  codexWindowsOf,
  kindOf,
  limitedUntil,
  limitUntil,
  llamaPulling,
  markLimited,
  openaiAuth,
  providerFor,
  identityOf,
  spawnAgent,
  tokensOf,
  watchClaudePlan,
  type ProviderId,
  type Work,
} from './providers.ts'
import { eventsSync, eventsWritten, stateEpoch, transition } from './lifecycle.ts'
import { fleet } from './fleet.ts'
import { mine, readLines } from './perMachine.ts'
import { scrub } from './scrub.ts'
import { busyUnder, newRun, watch as watchBackground } from './background.ts'
import {
  ask as askMachine,
  heldWhy,
  lookAt,
  machines,
  markFull,
  onRoom,
  place,
  route,
  slotsHere,
  signInFor,
  token,
  whyNowhere,
} from './machines.ts'
import { brokenCli, mayHeal, repairOnce, PACKAGE, type Repaired } from './cliRepair.ts'
import { call, remoteAgent } from './worker.ts'
import { drain, harvest, record, repair, type Harvest } from './fixes.ts'
import { recordReplies, repliesIn, skippedOf } from './replies.ts'
import { WATCH_NOTE, watchesIn, withoutWatch } from './watch.ts'
import { markNotWaiting } from './judge.ts'
import { retryDelay, whyEnded } from './outcome.ts'
import { didNote } from './ledger.ts'
import { STOP_AT, limitHit, refusedForLimit, spentText, spentWindow, windowsOf } from './usage.ts'
import { sharedNow } from './sharedEnv.ts'
import { keptMethod, skillBody, skillFor } from './method.ts'
import { boardOps, boardTour, dropBoardHint, type BoardOp, type TourStep } from '../shared/board.ts'
import { cardsIn, DECIDE_NOTE, expandResult, fromAgent, hashOf, proseOf, type Cards, type NextSteps } from './next.ts'
import { fromChecklist } from './moves.ts'
import { stackNote } from './side.ts'
import { sideOnlyEnv, WT_NOTE } from './gate.ts'
import { every } from './every.ts'
import { gateOn, mayPublish, noGrant, OFF_NOTE, ON_NOTE, publishOn } from './publish.ts'
import * as times from './startTimes.ts'

/** Reviewing someone else's PR: proving their change is theirs to do. */
const REVIEW_NOTE = `

This is someone else's pull request: you review it, you don't do its work. Never offer to run its evals, tests, benchmarks or CI, to fix its code or to wait on anything (no job, watch, side or handover steps): what is unproven or unmeasured is a finding for the author, asking them for it. Your next moves are about the review only: post the findings, approve, request changes, or a decision you need from the person.`
/** The same, held whatever the agent offered: a review's moves never run the author's work. */
export function reviewOnly(n: NextSteps | undefined): NextSteps | undefined {
  if (!n?.directions) return n
  const own = new Set(['job', 'watch', 'side', 'handover'])
  const directions = n.directions
    .filter((d) => !d.steps.some((m) => own.has(m.act) && m.need === 'must'))
    .map((d) => ({ ...d, steps: d.steps.filter((m) => !own.has(m.act)) }))
    .filter((d) => d.steps.length)
  return { ...n, directions }
}

/** A run's final words: the prose kept as its summary, and the decisions block it ended with as its next steps. */
function finalWords(result: string): { summary: string; next?: NextSteps } {
  const { text, steps } = fromAgent(result.trim())
  const summary = scrub(text).slice(0, 12000)
  return { summary, next: steps && { ...steps, for: hashOf(summary) } }
}

export const bus = new EventEmitter()
// what the bus wakes never runs under a click's grant to publish (publish.ts): the click's own call chain has it, the
// work it only woke (a tick, a pump, a listener's timer) does not
{
  const emit = bus.emit.bind(bus)
  bus.emit = (...a: Parameters<typeof emit>) => noGrant(() => emit(...a))
}

export type Activity = {
  at: string
  kind: 'text' | 'tool' | 'denied' | 'result' | 'error' | 'section' | 'you' | 'event' // you: what you did or said; event: from outside (a push, comments)
  lane?: 'intent' | 'understanding' // a turn of a discussion beside the work (discussions.ts), shown in the same conversation
  who?: string // an event's actor
  tool?: string
  text: string
  plan?: { skills: { name: string; why: string }[]; steps: string[]; env?: string; by: string } // an event: the run's plan, before it starts
  todos?: { text: string; state: 'pending' | 'in_progress' | 'completed' }[] // a TodoWrite: the agent's own plan as it stands now
  // an event's data, kept apart from its sentence so the feed shows the sentence and lists these under it
  items?: { label: string; detail?: string }[] // e.g. background tasks: what each is, and its command
  names?: string[] // e.g. connectors that didn't start
  skill?: string // a skill it loaded: readable on hover
  costUsd?: number
  ms?: number // a result: what the turn cost, and how long it took
  moves?: import('./moves.ts').Direction[] // a result: the next moves it offered (its own deck-next block), shown under it
  earlier?: number // the first line of a feed's newest part only (tailOf): how many lines before it weren't sent
  feedId?: string // on that line, in the page: which feed it is of (the page's own note, never stored)
  turn?: string // a planner's reply: the draft changes it made (plans), shown under it
  partKey?: string // in a work's feed, the page: which part this line is of ("pr:<id>", "ticket:<id>"); never stored
  tour?: TourStep[] // the answer as a tour over the Board (its ```board block's {"tour"}, cut from the text: shared/board.ts)
  board?: BoardOp[] // what the agent drew on the Board with these words (its ```board block, cut from the text: shared/board.ts)
}

// log writes never hold the thread: queued per file (so lines keep their order) and written off it
const queues = new Map<string, Promise<void>>()
function append(file: string, text: string) {
  const next = (queues.get(file) ?? Promise.resolve())
    .then(() => appendFile(file, text))
    .catch(() => {
      /* no log yet */
    })
  queues.set(file, next)
  next.then(() => {
    if (queues.get(file) === next) queues.delete(file)
  })
}
// a feed's log: this machine appends to its own copy (perMachine.ts); a feed reads every machine's, in time order
const sharedLog = (id: string) => join(LOG_DIR, `${id.replace(/[/#]/g, '_')}.jsonl`)
const logFile = (id: string) => mine(sharedLog(id))

// one slot per running task: `<pr id>` for review/revise jobs, `<pr id>:explain` for explanations
export const children = new Map<string, Pick<ChildProcess, 'kill'> & Partial<Pick<ChildProcess, 'stdin'>>>()
const feeds = new Map<string, Activity[]>()
// runs whose result is in, kept alive only by a background task the agent started: a restart finds them done
const resultIn = new Set<string>()
let stopping = false // the server is going down: runs stay as they are, for the next start to continue

// subagents stop with their parent, but their conversations are kept: resumed, each goes on from where it was instead of
// redoing its work (a stack run's 20 helpers re-read 20 CI logs otherwise)
export const SUBAGENTS_RESUME =
  'Your subagents stopped with you, and their conversations are kept: resume each one that had not reported ' +
  'with SendMessage to its agent id, telling it what its worktree now holds, instead of launching a new one. Do not redo what any of them already reported.\n'
// what a run stopped mid-way gets instead of its command, on its own session
const continuePrompt = (asked: string, key?: string) =>
  `Your process was stopped mid-run (a Concierge restart, a pause, or the person stopping it). ` +
  `Continue the same task from where you left off. It was: ${asked}\n\n` +
  'Your last steps may or may not have landed, so look before you act: re-read the files, worktree and git state you were changing. ' +
  'Anything already posted, pushed, commented or moved on GitHub or Linear counts as done: never do it twice.\n' +
  (key ? didNote(activity(key)) : '') +
  (reviewIn() === 'concierge'
    ? 'Processes you started are gone (background shells and tasks, dev servers): start again only what you still need. There is no crit here: never start it. '
    : 'Processes you started are gone (the crit daemon, background shells and tasks, dev servers): start again only what you still need. ') +
  SUBAGENTS_RESUME +
  (reviewIn() === 'concierge' ? '' : 'The crit port is pinned, so its URL stays the same. ') +
  'If git reports an index.lock and no git is running, remove the lock.\n' +
  'Then finish exactly as the original instructions say, including how to end your turn.'

const short = (s: unknown, n = 160) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n)

function toolLabel(name: string, input: Record<string, unknown>): string {
  switch (name) {
    case 'Bash':
      return short(input.description || input.command)
    case 'Read':
    case 'Write':
    case 'Edit':
      return short(input.file_path)
    case 'Grep':
    case 'Glob':
      return short(input.pattern)
    case 'Skill':
      return short(input.skill)
    case 'Agent':
      return short(input.description)
    default:
      return short(Object.values(input).find((v) => typeof v === 'string') ?? JSON.stringify(input), 100)
  }
}

// a tool call Claude Code refused: no permission, outside the working directories, or it would have needed approval
const REFUSED = /requires? approval|needs approval|was blocked|has been denied|haven't granted|not allowed/i
const toolResultText = (c: any) =>
  short(typeof c.content === 'string' ? c.content : (c.content ?? []).map((x: any) => x.text ?? '').join(' '), 220)

/** One stream-json line → zero or more feed entries. */
// a connector's tools are named mcp__<its name, anything but letters, digits, _ and - made _>__<tool>
const usable = (server: string) => {
  const p = `mcp__${server.replace(/[^\w-]/g, '_')}`
  return [
    ...config.agent.allowedTools,
    ...config.exec.allowedTools,
    ...config.exec.actions.flatMap((a) => a.allowedTools ?? []),
  ].some((t) => t === p || t.startsWith(`${p}__`))
}

export function parseLine(line: string): Activity[] {
  let m: any
  try {
    m = JSON.parse(line)
  } catch {
    return []
  }
  const at = m.timestamp ?? new Date().toISOString()
  if (m.type === 'review-deck') return m.activity ? [m.activity] : [{ at, kind: 'section', text: m.section }]
  if (m.type === 'assistant' && !m.parent_tool_use_id) {
    return (m.message?.content ?? []).flatMap((c: any): Activity[] => {
      // what it says keeps its lines: it is markdown, which the feed renders
      if (c.type === 'text' && proseOf(c.text).trim()) {
        const board = boardOps(c.text),
          tour = boardTour(c.text)
        return [
          {
            at,
            kind: 'text',
            text: proseOf(c.text)
              .trim()
              .replace(/\n{3,}/g, '\n\n')
              .slice(0, 6000),
            ...(board && { board }),
            ...(tour && { tour }),
          },
        ]
      }
      if (c.type === 'tool_use')
        return [
          {
            at,
            kind: 'tool',
            tool: c.name.replace(/^mcp__\w+?__/, ''),
            text: (c.input?.run_in_background ? 'in the background: ' : '') + toolLabel(c.name, c.input ?? {}),
            ...(c.name === 'TodoWrite' &&
              Array.isArray(c.input?.todos) && {
                todos: c.input.todos.slice(0, 30).map((t: any) => ({
                  text: String(t.content ?? t.activeForm ?? '').slice(0, 160),
                  state: ['in_progress', 'completed'].includes(t.status) ? t.status : 'pending',
                })),
              }),
          },
        ]
      return []
    })
  }
  // a tool that failed or was refused, the moment it happens (the run's result only lists the refusals at the end,
  // all stamped with its time): without this a failed call reads as a success in the feed
  if (m.type === 'user' && !m.parent_tool_use_id) {
    return (m.message?.content ?? []).flatMap((c: any): Activity[] => {
      if (c.type !== 'tool_result' || !c.is_error) return []
      const text = toolResultText(c)
      return [{ at, kind: REFUSED.test(text) ? 'denied' : 'error', text }]
    })
  }
  // connectors that didn't start: an agent that needs one fails later for a reason it never names. Only the ones an
  // agent may use: a synced plugin's Gmail that no allowlist mentions failing changes nothing
  if (m.type === 'system' && m.subtype === 'init') {
    const failed = (m.mcp_servers ?? [])
      .filter((s: any) => s.status === 'failed' && usable(s.name))
      .map((s: any) => s.name)
    return failed.length
      ? [
          {
            at,
            kind: 'event',
            text: `${failed.length === 1 ? 'A connector' : `${failed.length} connectors`} didn't start: the agent can't use ${failed.length === 1 ? 'it' : 'them'} this run.`,
            names: failed,
          },
        ]
      : []
  }
  if (m.type === 'result') {
    const text = proseOf(String(m.result ?? '')).trim()
    if (!text && !m.is_error) return [] // an empty 0-turn result (stale task notification): nothing to show
    const n = m.is_error ? undefined : fromAgent(withoutWatch(String(m.result ?? ''))).steps,
      moves = n && (n.directions?.length ? n.directions : fromChecklist(n.steps))
    const board = m.is_error ? undefined : boardOps(String(m.result ?? '')),
      tour = m.is_error ? undefined : boardTour(String(m.result ?? ''))
    return [
      {
        at,
        kind: m.is_error ? 'error' : 'result',
        text: text || m.subtype,
        ...(moves?.length && { moves }),
        ...(board && { board }),
        ...(tour && { tour }),
        ...(typeof m.total_cost_usd === 'number' && { costUsd: m.total_cost_usd }),
        ...(typeof m.duration_ms === 'number' && { ms: m.duration_ms }),
      },
    ]
  }
  return []
}

/** What each refusal in a run's result was: "Bash: git diff …", for the run's summary and its alert. */
export const refusalsOf = (r: any): string[] =>
  (r?.permission_denials ?? [])
    .map((d: any) => `${d.tool_name}: ${toolLabel(d.tool_name, d.tool_input ?? {})}`)
    .slice(0, 20)

/**
 * Stream lines carry no time of their own, so a reloaded log would date them all "now". Each line written gets its
 * arrival time as its first field. Tracks line starts across chunks, so a chunk that begins mid-line is left alone.
 */
export function stamper() {
  let atStart = true
  return (chunk: Buffer | string) => {
    const text = String(chunk),
      now = JSON.stringify(new Date().toISOString())
    let out = ''
    for (let i = 0; i < text.length; i++) {
      if (atStart && text[i] === '{' && !text.startsWith('{"timestamp"', i)) {
        out += `{"timestamp":${now},`
        atStart = false
        continue
      }
      out += text[i]
      atStart = text[i] === '\n'
    }
    return out
  }
}

// a feed keeps every chapter (each run adds one, nothing is wiped); this many entries stay in memory and on screen
const FEED_CAP = 3000
const TAIL = 2_000_000 // bytes of a log read back: far more than FEED_CAP entries
const loading = new Map<string, Promise<Activity[]>>()
const late = new Map<string, Activity[]>() // notes that arrive while a feed is still being read
/**
 * A feed, read off the thread the first time: the log's tail, after its queued writes, parsed in slices that let
 * other work through. Every route that shows a feed awaits this.
 */
export function loadActivity(id: string): Promise<Activity[]> {
  if (feeds.has(id)) return Promise.resolve(feeds.get(id)!)
  if (!loading.has(id))
    loading.set(
      id,
      (async () => {
        await (queues.get(logFile(id)) ?? Promise.resolve())
        const text = await readLines(sharedLog(id), TAIL)
        const lines = text.split('\n'),
          items: Activity[] = []
        for (let i = 0; i < lines.length; i += 400) {
          for (const l of lines.slice(i, i + 400))
            for (const a of parseLine(l)) items.push({ ...a, text: scrub(a.text) })
          await new Promise((r) => setImmediate(r))
        }
        const seen = new Set(items.map((a) => a.at + a.text))
        const feed = [...items, ...(late.get(id) ?? []).filter((a) => !seen.has(a.at + a.text))].slice(-FEED_CAP)
        feeds.set(id, feed)
        late.delete(id)
        loading.delete(id)
        return feed
      })(),
    )
  return loading.get(id)!
}
/** What a feed holds between two times, read without keeping it (the Skills views go through many old runs). */
export async function activityBetween(id: string, from: string, to: string): Promise<Activity[]> {
  const inside = (a: Activity) => a.at >= from && a.at <= to
  if (feeds.has(id)) return feeds.get(id)!.filter(inside)
  const text = await readLines(sharedLog(id), TAIL).catch(() => '')
  const lines = text.split('\n'),
    out: Activity[] = []
  for (let i = 0; i < lines.length; i += 400) {
    for (const l of lines.slice(i, i + 400))
      for (const a of parseLine(l)) if (inside(a)) out.push({ ...a, text: scrub(a.text) })
    await new Promise((r) => setImmediate(r))
  }
  return out
}

/**
 * The newest part of a feed: about its last `n` lines, back to the start of the run they are in (a run is shown whole or
 * not at all), behind one line that says how many came before. A page opening an item needs its latest run, not the
 * three thousand lines of everything that ever ran on it; the rest is a click away.
 */
export function tailOf(feed: Activity[], n: number): Activity[] {
  if (!(n > 0) || feed.length <= n) return feed
  let i = feed.length - n
  while (i > 0 && feed[i].kind !== 'section') i--
  return i <= 0 ? feed : [{ at: feed[i].at, kind: 'event', text: '', earlier: i }, ...feed.slice(i)]
}

/** A feed if it is in memory; otherwise empty for now, and read in the background. Never waits. */
export function activity(id: string): Activity[] {
  if (feeds.has(id)) return feeds.get(id)!
  void loadActivity(id)
  return []
}

// what each running run used, gathered as its activity arrives: the skills it loaded and your words while it worked.
// Read once when it ends, into the lifecycle log, where the Skills views count them.
const used = new Map<string, { skills: Set<string>; steers: number }>()
const skillName = (s: string) => s.trim().replace(/^\//, '').split(/\s/)[0]
/** The skill a command starts with (`/review-pr {number}` → review-pr), if it starts with one. */
export const commandSkill = (cmd?: string) => (cmd?.trim().startsWith('/') ? skillName(cmd) : undefined)
/** A run starting: what it uses is counted from here. */
const useFrom = (key: string) => used.delete(key)
/** A run ending: what it used (its command's own skill too), for its last lifecycle event. */
function usedBy(key: string, command?: string): { skills: string[]; steers: number } {
  const u = used.get(key)
  used.delete(key)
  const skills = new Set(u?.skills)
  const c = commandSkill(command)
  if (c) skills.add(c)
  return { skills: [...skills], steers: u?.steers ?? 0 }
}
const ENDS = new Set(['done', 'failed', 'cancelled', 'interrupted'])

/** Add to a feed. `keep`: also write it to the feed's log, so it survives a restart (stream lines are there already). */
// the last thing Concierge itself said on each feed: said once, not again each time the same check comes to the same end
// (one handover line was written 5,271 times in a day, every two minutes). ponytail: in memory, so once more per restart
const lastSaid = new Map<string, string>()
export function note(id: string, raw: Activity, keep = true) {
  const a = { ...raw, text: scrub(raw.kind === 'you' ? dropBoardHint(raw.text) : raw.text) } // no secret reaches a log or the page (nor the Board's note: it is for the agent)
  if (a.kind === 'event' || a.kind === 'error') {
    const k = `${a.kind}:${a.text}`
    if (lastSaid.get(id) === k) return
    lastSaid.set(id, k)
  } else if (a.kind === 'you' || a.kind === 'result') lastSaid.delete(id) // a new turn: the same line after it is news again
  if ((a.kind === 'tool' && a.tool === 'Skill' && a.text) || a.skill || a.kind === 'you') {
    const u = used.get(id) ?? { skills: new Set<string>(), steers: 0 }
    if (a.kind === 'tool' && a.tool === 'Skill') u.skills.add(skillName(a.text))
    if (a.skill) u.skills.add(a.skill)
    if (a.kind === 'you') u.steers++
    used.set(id, u)
  }
  if (keep) append(logFile(id), JSON.stringify({ type: 'review-deck', activity: a }) + '\n')
  const feed = feeds.get(id)
  if (feed) {
    feed.push(a)
    if (feed.length > FEED_CAP) feed.splice(0, feed.length - FEED_CAP)
  } else if (loading.has(id)) late.set(id, [...(late.get(id) ?? []), a])
  bus.emit('activity', id, a)
  // an exec run's lines also belong to each of its tickets' timelines
  if (id.startsWith('exec:'))
    for (const t of state.execs[id.slice(5)]?.ids ?? []) bus.emit('activity', `ticket:${t}`, a)
}

// --- one agent session per PR and per ticket: every run continues it, so context and prompt cache are reused ---
/** The session for a PR id or ticket id: recorded, else the PR's last job, else the ticket's latest run. */
/** A ticket's whole timeline: every run that worked on it, oldest first, each opening with its own chapter heading. */
export async function ticketActivity(id: string): Promise<Activity[]> {
  const runs = Object.values(state.execs)
    .filter((r) => r.ids.includes(id) && (r.startedAt || r.state === 'queued'))
    .sort((a, b) => (a.startedAt ?? a.queuedAt).localeCompare(b.startedAt ?? b.queuedAt))
  const feeds = await Promise.all(runs.map((r) => loadActivity(`exec:${r.id}`)))
  return runs
    .flatMap((r, i) => {
      // every run opens its own chapter; runs from before chapters were kept get a heading made from the run itself
      const feed = feeds[i]
      const head: Activity = {
        at: r.startedAt ?? r.queuedAt,
        kind: 'section',
        text: r.label ? `${r.label} · ${r.ids.join(' → ')}` : `Ship ${r.ids.join(' → ')}`,
      }
      return feed[0]?.kind === 'section' ? feed : [head, ...feed]
    })
    .slice(-FEED_CAP)
}

export function sessionOf(key: string): { id: string; total: number; provider?: ProviderId } | undefined {
  // a stack's own key: its latest run's session only when that run was stopped mid-way (it goes on where it was). After a
  // run that ended, a new answer starts a fresh session: a resumed one read its last scope ("this run is for #3787") over
  // the new prompt and left the other PRs undone
  if (key.startsWith('STACK-')) {
    const top = Object.values(state.execs)
      .filter((r) => r.ids.includes(key) && r.startedAt)
      .sort((a, b) => b.queuedAt.localeCompare(a.queuedAt))[0]
    return top && STOPPED.has(top.state)
      ? { id: top.sessionId, total: (top.costBefore ?? 0) + (top.costUsd ?? 0), provider: top.provider }
      : undefined
  }
  if (state.sessions[key]) return state.sessions[key]
  const job = state.prs[key]?.job
  if (job) return { id: job.sessionId, total: job.sessionCostUsd ?? job.costUsd ?? 0, provider: job.provider }
  const run = Object.values(state.execs)
    .filter((r) => r.ids.includes(key) && r.startedAt)
    .sort((a, b) => b.queuedAt.localeCompare(a.queuedAt))[0]
  if (run) return { id: run.sessionId, total: (run.costBefore ?? 0) + (run.costUsd ?? 0), provider: run.provider }
}
/** After a run: these PRs/tickets now own `id` (a stack run's session goes to the tickets that had none). */
export function remember(keys: string[], id: string, total: number, provider: ProviderId = 'claude') {
  for (const k of keys)
    if (!state.sessions[k] || state.sessions[k].id === id)
      state.sessions[k] = { id, total, ...(provider !== 'claude' && { provider }) }
}
// a session belongs to the provider it was started on: another one can't continue it
const sameProvider = (s: { provider?: ProviderId } | undefined, p: ProviderId) => !!s && (s.provider ?? 'claude') === p

export function enqueue(pr: Pr, kind: JobKind = 'review', prompt?: string, said?: string, after?: string) {
  // your words for a PR whose run is back in the queue (it was requeued just as they were due): kept with it, never dropped
  if (pr.job?.state === 'queued' && kind === 'reply' && said) {
    ;(pr.job.heldWords ??= []).push(said)
    note(pr.id, { at: new Date().toISOString(), kind: 'you', text: said })
    save()
    bus.emit('change')
    return
  }
  // a run still working: words reach it another way (tell). One that finished but whose process is still closing
  // (a background task like a crit wait): queued, it starts once that process is gone instead of being dropped
  if ((children.has(pr.id) && pr.job?.state === 'running') || pr.job?.state === 'queued') return
  const now = new Date().toISOString()
  const prev = pr.job
  // who runs it: a follow-up stays with its session's provider; fresh work goes to the one set for it (providers.ts)
  const provider = isFollowUp(kind) ? (prev?.provider ?? 'claude') : providerFor(pr.mine ? 'revise' : 'review', pr.repo)
  const own = sessionOf(pr.id),
    mine = sameProvider(own, provider) ? own : undefined
  pr.job = !isFollowUp(kind)
    ? // a fresh review/revise still continues the PR's one session, when it has one on this provider
      {
        ...(mine
          ? {
              kind,
              sessionId: mine.id,
              resumed: true,
              sessionCostBefore: mine.total,
              state: 'queued' as const,
              headSha: pr.headSha,
              queuedAt: now,
              roundAt: now,
            }
          : {
              kind,
              sessionId: randomUUID(),
              state: 'queued' as const,
              headSha: pr.headSha,
              queuedAt: now,
              roundAt: now,
            }),
        // run again on the head already reviewed: that review stands (its findings are still in crit) until this one
        // finishes; cancelled or failed, the PR doesn't fall back to "not reviewed"
        ...(prev?.reviewDone &&
          prev.headSha === pr.headSha && {
            reviewDone: true,
            critPort: prev.critPort,
            critKey: prev.critKey,
            critCwd: prev.critCwd,
          }),
      }
    : // follow-ups continue the same session, so the agent keeps its findings and context; your words on a PR no run
      // has touched start one (the PR's own session, when it has one)
      !prev
      ? {
          kind,
          prompt,
          sessionId: own?.id ?? randomUUID(),
          resumed: !!own,
          sessionCostBefore: own?.total ?? 0,
          state: 'queued',
          headSha: pr.headSha,
          queuedAt: now,
          roundAt: now,
        }
      : {
          kind,
          prompt,
          sessionId: prev!.sessionId,
          reviewDone: prev!.reviewDone,
          roundAt: prev!.roundAt,
          critPort: prev!.critPort,
          critKey: prev!.critKey,
          lastWords: prev!.summary,
          lastEndedAt: prev!.endedAt,
          lastSteps: prev!.next?.steps.map((x) => x.text).filter(Boolean),
          state: 'queued',
          headSha: prev!.headSha,
          queuedAt: now,
          // what the session had cost before this run: its total as last reported (a run that ended with no result reported none)
          sessionCostBefore:
            (own?.id === prev!.sessionId ? own.total : undefined) ??
            prev!.sessionCostUsd ??
            prev!.sessionCostBefore ??
            0,
        }
  if (provider !== 'claude') pr.job.provider = provider
  if (said) pr.job.said = said
  if (currentRole() !== 'developer') pr.job.as = currentRole()
  if (after) pr.job.after = after
  // your words start a run at once: more of them reach it between its steps (tell), or join it while it is queued
  // what you sent shows in the conversation now, not once it starts (a queue, a full plan window can make that minutes)
  if (said) {
    note(pr.id, { at: now, kind: 'section', text: LABEL[kind] }, false)
    append(logFile(pr.id), JSON.stringify({ type: 'review-deck', section: LABEL[kind], timestamp: now }) + '\n')
    note(pr.id, { at: now, kind: 'you', text: said })
    pr.job.shown = true
  }
  transition('job', pr.id, now, pr.job, 'queued', said ? 'you asked' : 'queued', {}, { kind })
  save()
  bus.emit('change')
  pump()
}

// runs you stopped: their close handler ends them as cancelled before anything else it might read in their exit
const cancelled = new Set<string>()
// near the end of the plan's window (usage.ts): runs are stopped and go back in the queue, to continue their session
// once it resets
const paused = new Set<string>()

// --- the orchestrator: when a better account can take work again (the one set for it, or one higher in the fallback
// order), what runs on another moves there. Claude Code accounts (Claude, and Llama through Ollama) keep a conversation
// as a file in their folder: copied across, a run continues the same conversation on the new one. Codex's can't move,
// so work on OpenAI moves only before it has started.
const moving = new Map<string, ProviderId>() // stopped to move: where to
// a reply started at once as a small edit that the small model, sorting it beside the agent, read as real work: stopped
// to go on with the large model (replyRoute.ts likelyRoute)
const redirected = new Set<string>()
// Claude Code itself (a Claude account, or Llama through Ollama): takes its prompt on stdin and keeps a conversation as
// a file that can be carried to another such account. Codex and Copilot take the prompt once, as an argument
const isClaudeCode = (p: ProviderId) => kindOf(p) === 'claude' || kindOf(p) === 'llama'
const rank = (p: ProviderId, work: Work, repo?: string) => {
  const order = [chosenFor(work, repo), ...(config.providers?.fallback ?? [])]
  const i = order.indexOf(p)
  return i < 0 ? order.length : i
}
const folderOf = (p: ProviderId) => accountOf(p).home ?? CLAUDE_HOME
/** Copy a Claude Code conversation into another account's folder (its projects/<dir>/<id>.jsonl), so it resumes there. */
async function carry(session: string, from: ProviderId, to: ProviderId): Promise<boolean> {
  if (folderOf(from) === folderOf(to)) return true
  const { readdir, copyFile, mkdir } = await import('node:fs/promises')
  const src = join(folderOf(from), 'projects')
  for (const dir of await readdir(src).catch(() => [] as string[])) {
    const file = join(src, dir, `${session}.jsonl`)
    if (!existsSync(file)) continue
    await mkdir(join(folderOf(to), 'projects', dir), { recursive: true })
    await copyFile(file, join(folderOf(to), 'projects', dir, `${session}.jsonl`))
    return true
  }
  return false
}
async function rebalance() {
  const items: {
    key: string
    repo?: string
    t: {
      provider?: ProviderId
      sessionId: string
      state: string
      resumed?: boolean
      resume?: string
      replyTo?: string
      continuing?: boolean
      kind?: string
    }
    work: Work
    label: string
  }[] = [
    ...Object.values(state.prs)
      .filter((p) => p.job && (p.job.state === 'queued' || p.job.state === 'running'))
      .map((p) => ({
        key: p.id,
        repo: p.repo,
        t: p.job!,
        work: (p.mine ? 'revise' : 'review') as Work,
        label: `#${p.number}`,
      })),
    ...Object.values(state.execs)
      .filter((r) => r.state === 'queued' || r.state === 'running')
      .map((r) => ({ key: runKey(r), repo: r.repo, t: r, work: 'exec' as Work, label: r.ids.join(' → ') })),
  ]
  for (const { key, repo, t, work, label } of items) {
    const now = t.provider ?? 'claude',
      lead = providerFor(work, repo)
    if (lead === now || !available(lead) || rank(lead, work, repo) >= rank(now, work, repo) || moving.has(key)) continue
    const claudeCode = isClaudeCode(now) && isClaudeCode(lead)
    const started = !fresh(t) || t.state === 'running'
    if (started && !claudeCode) continue // a Codex or Copilot conversation can't move, and Claude's can't move to them: it finishes where it is
    if (started && !(await carry(t.sessionId, now, lead))) continue // its conversation isn't on disk yet: next time
    if (t.state === 'running') {
      moving.set(key, lead)
      note(key, {
        at: new Date().toISOString(),
        kind: 'event',
        text: `${accountOf(lead).label} can take work again: moving this run there, in the same conversation.`,
      })
      console.log(`orchestrator: ${label} moves from ${now} to ${lead}`)
      children.get(key)?.kill('SIGTERM')
    } else {
      if (lead === 'claude') delete t.provider
      else t.provider = lead
      note(key, {
        at: new Date().toISOString(),
        kind: 'event',
        text: `Moved to ${accountOf(lead).label}, which can take work again.`,
      })
      save()
      bus.emit('change')
      bus.emit('exec')
    }
  }
}
every('rebalance', () => rebalance(), 30_000)
/**
 * A Claude account's plan windows as its agents last reported them: the first account's is `usage`, others' by id.
 * The first account runs on the shared Claude token: windows reported before that token was last set are another
 * plan's (the token was replaced), and count for nothing until its own runs report.
 */
export const usageOf = (p: ProviderId) => {
  const u = p === 'claude' ? state.usage : state.usageBy?.[p]
  if (!u) return undefined
  // reported under another sign-in (or before sign-ins were noted): another plan's windows
  const who = identityOf(p)
  if (who) return u.who === who ? u : undefined
  // not read yet (just started): the first account's still can't be from before its token was set
  const set = p === 'claude' ? sharedNow().CLAUDE_CODE_OAUTH_TOKEN?.at : undefined
  return !set || u.at >= set ? u : undefined
}
/** How full a plan window may get before its agents pause (0–1): Settings → Accounts, else 95%. */
export const stopAt = () => (config.providers?.stopAt ?? STOP_AT * 100) / 100
export const planSpent = (p: ProviderId = 'claude') => spentWindow(usageOf(p), Date.now(), stopAt())
watchClaudePlan((p) => !!planSpent(p))
/**
 * A plan held for a full window is never asked again, so a limit you lifted meanwhile (extra usage, a raised cap) would
 * go unseen until the window's own reset. Every few minutes each held Claude account gets one tiny question: its
 * answer carries the plan's windows as they are now. Refused costs nothing; answered costs a fraction of a cent.
 */
export function probePlan(p: ProviderId): Promise<void> {
  return new Promise((done) => {
    const ac = new AbortController(),
      timer = setTimeout(() => ac.abort(), 90_000)
    let out = ''
    try {
      const child = spawnAgent(
        p,
        [
          '-p',
          'Reply with the single word: ok',
          '--output-format',
          'stream-json',
          '--verbose',
          ...reach({ purpose: 'small', provider: p, tools: [] }),
          '--model',
          'haiku',
          '--max-budget-usd',
          '0.1',
        ],
        { cwd: tmpdir(), signal: ac.signal },
      )
      child.stdout.on('data', (d: Buffer) => {
        out += d
      })
      child.on('error', () => {
        clearTimeout(timer)
        done()
      })
      child.on('close', () => {
        clearTimeout(timer)
        for (const l of out.split('\n')) {
          try {
            const m = JSON.parse(l)
            if (m.type === 'rate_limit_event') sawLimit(m.rate_limit_info, p)
            if (m.type === 'result') answered(p, m)
          } catch (e) {
            if (!(e instanceof SyntaxError)) console.warn('accounts: plan check:', (e as Error).message)
          }
        }
        done()
      })
    } catch {
      clearTimeout(timer)
      done()
    }
  })
}
/** The probe's own answer: a real one lifts a limit the account was held for; a refusal keeps (or starts) it. */
function answered(p: ProviderId, m: { is_error?: boolean; result?: unknown }) {
  const text = String(m.result ?? ''),
    refused = limitHit(text) && (m.is_error || refusedForLimit(text))
  if (refused) {
    if (!planSpent(p) && !limitedUntil(p)) {
      markLimited(p, Date.now() + 60 * 60_000)
      bus.emit('health')
    }
    return
  }
  if (!m.is_error && text.trim() && limitedUntil(p)) {
    markLimited(p, 0)
    console.log(`accounts: ${accountOf(p).label} answers again: its limit is lifted`)
    reroute()
  }
}
setInterval(() => {
  if (!fleet.elsewhere())
    for (const a of accounts()) if (a.kind === 'claude' && (planSpent(a.id) || limitedUntil(a.id))) void probePlan(a.id)
}, 5 * 60_000).unref()
/** An agent reported the plan's windows: keep them, and stop the agents once one is nearly used up. */
function sawLimit(info: any, p: ProviderId = 'claude') {
  if (kindOf(p) !== 'claude') return
  const was = !!planSpent(p)
  const now = { ...windowsOf(info, usageOf(p)), who: identityOf(p) }
  if (p === 'claude') state.usage = now
  else state.usageBy = { ...state.usageBy, [p]: now }
  save()
  const s = planSpent(p)
  // it had no room and now has (a reset, a raised limit, extra usage switched on): decided again at once
  if (!s) {
    if (was) {
      console.log(`accounts: ${accountOf(p).label}'s plan can take work again`)
      reroute()
    }
    return
  }
  if (!was) {
    console.log(`pausing agents: ${spentText(s)}`)
    bus.emit('health')
  }
  // a run whose result is in is only winding down; explanations and the map finish their step and wait in the queue
  // only runs on this account: the others have their own limits
  pauseOn(p)
}
const pauseOn = (p: ProviderId) => {
  for (const [key, child] of children)
    if (
      !key.endsWith(':explain') &&
      !key.startsWith('base:') &&
      !resultIn.has(key) &&
      !paused.has(key) &&
      (runningOn.get(key) ?? 'claude') === p
    ) {
      paused.add(key)
      child.kill('SIGTERM')
    }
}
/**
 * The accounts' settings changed (the pause point, the order, who takes what): decide again now, not at the next
 * report or tick. Runs on a plan that is now past the pause point stop and wait (or move), what waited on a plan that
 * now has room starts, and work on a stand-in goes back to the account ahead of it.
 */
export function reroute() {
  for (const a of accounts()) if (a.kind === 'claude' && planSpent(a.id)) pauseOn(a.id)
  void rebalance()
    .catch((e) => console.warn('orchestrator:', (e as Error).message))
    .finally(() => {
      pump()
      bus.emit('health')
      bus.emit('change')
      bus.emit('exec')
    })
}
/** Was this run ended by the plan (paused here, or refused by Claude)? Then it goes back in the queue. */
function pausedBy(wasPaused: boolean, e: Ended, error?: string, provider: ProviderId = 'claude') {
  if (wasPaused && !e.resulted) return true
  if (!limitHit(error)) return false
  // refused, and no plan window says why (a monthly spend limit, extra usage run out, a window not reported yet): the
  // account is at its limit for the next hour, so nothing is started on it again at once. It is asked every few
  // minutes meanwhile (probePlan), so a limit you lift is noticed without waiting the hour out
  if (kindOf(provider) === 'claude' && !planSpent(provider) && !limitedUntil(provider)) {
    markLimited(provider, Date.now() + 60 * 60_000)
    console.log(
      `accounts: ${accountOf(provider).label} refused for its limit (${(error ?? '').slice(0, 80)}): held for an hour, asked again every few minutes`,
    )
    bus.emit('health')
  }
  return true
}
const pausedNote = (provider: ProviderId = 'claude') =>
  provider !== 'claude'
    ? `Paused: ${accountOf(provider).label} reached its limit. It continues where it left off once it can.`
    : `Paused: ${planSpent() ? spentText(planSpent()!) : "the Claude plan's limit is reached"}. It continues where it left off after that.`
const SHUT_OUT_MS = 15 * 60_000
/** A ticket run's id: 64 random bits, and never one in use (eight hex characters collided once a few thousand runs were kept, and the newer run silently took the older one's place). */
const runId = () => {
  let id: string
  do id = randomUUID().replace(/-/g, '').slice(0, 16)
  while (state.execs[id])
  return id
}
// a run that lost its connection goes on after a wait that grows with each time in a row (outcome.ts retryDelay), and
// the queue is looked at again the moment that wait is over
const netNote = (ms: number) =>
  `It lost its connection to the AI (the network dropped, or a reply never came): it continues where it left off in ${ms < 50_000 ? `${Math.max(1, Math.round(ms / 1000))} seconds` : 'a minute or two'}.`
const later = (ms: number) => {
  setTimeout(() => pump(), ms + 250).unref()
  return new Date(Date.now() + ms).toISOString()
}
const waited = (t: { notBefore?: string }) => !t.notBefore || t.notBefore <= new Date().toISOString()
function startOver(
  t: {
    sessionId: string
    provider?: ProviderId
    resumed?: boolean
    resume?: string
    costBefore?: number
    sessionCostBefore?: number
  },
  key: string,
) {
  note(key, {
    at: new Date().toISOString(),
    kind: 'event',
    text: `${t.provider ?? 'claude'} couldn't sign in or be paid: it starts over${(config.providers?.fallback ?? []).length ? ' on the next provider that can take it' : ' once it can run again'}.`,
  })
  t.sessionId = randomUUID()
  delete t.provider
  t.resumed = false
  delete t.resume
  t.costBefore = 0
  t.sessionCostBefore = 0
}
// which provider each running agent is on (none: Claude)
const runningOn = new Map<string, ProviderId>()

/** Repair the `claude` CLI where a run ran (cliRepair.ts): here, or on the machine that took it (its worker does it there). */
async function repairCli(machine?: string): Promise<Repaired> {
  if (!machine || machine === fleet.machine || !machines.has(machine)) return repairOnce()
  const [answer] = await askMachine<Repaired>('repair-cli', {}, machine)
  return answer?.[1] ?? { ok: false, error: `${machine} didn't answer (it may run an older Concierge)` }
}
const cliWhere = (machine?: string) => (machine && machine !== fleet.machine ? machine : 'this machine')
const cliBroken = (where: string, why?: string) =>
  `The claude CLI on ${where} can't start and Concierge couldn't repair it${why ? ` (${why})` : ''}. On that machine: npm install -g ${PACKAGE}`

export function cancel(pr: Pr) {
  // queued, or marked running with no process behind it here (it died without its end being written, so Stop killed
  // nothing and the page said "working" for hours, with "Run stopped" each time): the stop itself ends it
  if (pr.job?.state === 'queued' || (pr.job?.state === 'running' && !children.has(pr.id)))
    transition(
      'job',
      pr.id,
      pr.job.queuedAt,
      pr.job,
      'cancelled',
      'cancelled by you',
      pr.job.state === 'running' ? { endedAt: new Date().toISOString() } : {},
      { kind: pr.job.kind },
    )
  if (children.has(pr.id)) cancelled.add(pr.id)
  children.get(pr.id)?.kill('SIGTERM') // the close handler marks it cancelled
  save()
  bus.emit('change')
}

// what an agent should know about the agent on the other side of its work (a PR's ticket, a ticket's PRs): set by
// the server, which knows both boards; appended to the agent's system prompt when it starts
let linkNote: (of: { pr?: Pr; ticketIds?: string[] }) => string = () => ''
export const setLinkNote = (f: typeof linkNote) => {
  linkNote = f
}

// Memory runs out before the slots do: a few reviews, each with its typecheck and connectors, fill a small VM, and a
// machine that swaps freezes this server along with them. So the queue holds while too little is free (one run may
// always start), and looks again every 30s, since memory frees up without any event to say so.
const LOW_MB = 1536
let held = false
every('pump', () => pump(), 30_000)

/** Why queued work isn't starting, in a few words, or nothing when it isn't waiting on anything. */
/** Why an account can't take work now, in a few words ("7-day plan window full until Fri 02:00"); none when it can. */
export function whyNot(p: ProviderId): { why: string; until?: number } | undefined {
  if (available(p)) return undefined
  const a = accountOf(p),
    plan = a.kind === 'claude' ? planSpent(p) : undefined
  if (plan) return { why: `${plan.which} plan window full`, until: plan.w.resetsAt * 1000 }
  if (a.kind === 'openai' && openaiAuth(p) === 'none') return { why: 'not signed in' }
  if (a.kind === 'copilot' && copilotProblem()) return { why: copilotProblem()! }
  if (a.kind === 'gemini' && !geminiSignedIn(p)) return { why: 'not signed in with Google' }
  if (a.kind === 'llama') {
    const pulling = llamaPulling(p)
    return {
      why: pulling.length ? `downloading ${pulling.join(' and ')}` : 'its Ollama is not running, or lacks its models',
    }
  }
  const until = limitedUntil(p)
  if (until) return { why: 'at its limit', until }
  const budget = config.providers?.budgets?.[p]
  return { why: budget ? `over its $${budget} budget for today` : 'unavailable' }
}
/** An account's plan windows as last reported: a Claude account's from its runs, an OpenAI one's from Codex's files. */
export const windowsFor = (p: ProviderId) =>
  kindOf(p) === 'claude' ? usageOf(p) : kindOf(p) === 'openai' ? codexWindowsOf(p) : undefined

/** Who takes each kind of fresh work now: the chosen account, or the fallback standing in for it, and why. */
export function routing() {
  return (['review', 'revise', 'exec', 'small'] as Work[]).map((work) => {
    const chosen = chosenFor(work),
      using = providerFor(work)
    const w = whyNot(chosen)
    return {
      work,
      chosen,
      using,
      label: accountOf(using).label,
      chosenLabel: accountOf(chosen).label,
      why: w?.why,
      until: w?.until,
      stuck: !available(using),
    }
  })
}

// the machine you work on keeps to its few slots (Settings → Machines), and no other machine has room: what holds the
// queue then, said plainly (it read "starts in a moment" while 20 runs waited on a cap of 3)
function workCapped(): string | undefined {
  const me = fleet.machine,
    cap = state.settings.workSlots ?? 1
  if (!me || state.settings.workMachine !== me) return
  const here = [...children.values()].filter((c) => !(c as { machine?: string }).machine).length
  if (here < cap) return
  const other = [...machines.values()].some((m) => m.status && m.status.slots > Math.max(m.status.running, 0))
  return other
    ? undefined
    : `${me} is the machine you work on, so it runs ${cap} at a time (Settings → Machines), and no other machine is up`
}
// one driver per stack: while a stack's own run works it, its PRs' runs wait (index.ts sets who decides); they took
// turns with it otherwise, each leaving the other's PRs alone
let stackHolds: (p: Pr) => string | undefined = () => undefined
export const setStackHolds = (f: (p: Pr) => string | undefined) => {
  stackHolds = f
}
export function waitReason(): string | undefined {
  const queued =
    Object.values(state.prs).filter((p) => p.job?.state === 'queued' || p.explain?.state === 'queued').length +
    Object.values(state.execs).filter((r) => r.state === 'queued').length +
    Object.values(state.base).filter((t) => t.state === 'queued').length
  if (!queued) return undefined
  if (fleet.elsewhere()) return `${fleet.elsewhere()} runs it now: nothing starts here`
  if (overBudget()) return `today's budget is spent ($${spentToday().toFixed(2)} of $${state.settings.dailyBudgetUsd})`
  const plan = planSpent()
  if (plan && !(['review', 'revise', 'exec'] as Work[]).some((w) => available(providerFor(w))))
    return `${spentText(plan)}: ${queued} queued until then`
  if (held) return `under ${(LOW_MB / 1024).toFixed(1)} GB of memory free: ${queued} queued until more is`
  if (children.size >= state.settings.maxJobs) return `all ${state.settings.maxJobs} slots busy: ${queued} queued`
  const capped = workCapped()
  if (capped) return `${capped}: ${queued} queued`
  return undefined
}

/**
 * Why this queued work hasn't started, for its own page: its account first (out, at its limit, its plan window full),
 * then the PR below it in its stack, a retry it waits out, and then whatever holds every run (waitReason). `until`:
 * when it should start, when that is known.
 */
export function queuedWhy(
  t: Parameters<typeof waitingOn>[0] & { notBefore?: string },
  work: Work,
  below?: string,
  repo?: string,
): { why: string; until?: number; signIn?: { machine: string; account: string } } {
  const acct = waitingOn(t, work, repo)
  // signIn: a sign-in on one machine is all it waits for, made from the line itself (the page's Sign in button)
  if (acct)
    return {
      why: `${acct.label} can't take it now: ${acct.why}`,
      until: acct.until,
      ...('signIn' in acct && acct.signIn && { signIn: acct.signIn }),
    }
  if (below) return { why: `it starts after ${below}, below it in its stack` }
  if (t.notBefore && t.notBefore > new Date().toISOString())
    return {
      why: (t as { gathering?: boolean }).gathering
        ? 'it waits a moment for more of your messages'
        : 'it tries again shortly',
      until: Date.parse(t.notBefore),
    }
  return { why: waitReason() ?? 'it starts in a moment' }
}

// the agents' Claude folder is still being set up (the first start after it became Concierge's own): runs wait for it
let homeReady = false
void agentHomesReady().then(() => {
  homeReady = true
  pump()
})
/** Explanations and codebase maps read the checkout on this machine (the main server) themselves: only once it has it. */
const hereHas = (repo: string) => !fleet.machine || !(repo in cloneState())
/** What a queued explanation of `repo` waits for, on a control plane without its checkout. */
const explainWaits = (repo: string) => {
  const held = heldWhy(repo)
  if (held) return `Waiting: ${held}`
  const on = route(repo).allowed.filter((m) => m !== fleet.machine)
  return `Waiting: explanations are written on the machine that runs Concierge, and ${repo} isn't checked out on ${fleet.machine}${on.length ? ` (it is allowed on ${on.join(' and ')})` : ''}`
}
/** A planned review waits while the PR below it is at work, or queued ahead of it (two waiting on each other: neither waits). */
const waitsBelow = (p: Pr) => {
  const b = state.prs[p.job?.after ?? '']?.job
  return !!b && (b.state === 'running' || (b.state === 'queued' && b.after !== p.id))
}
export function pump() {
  noGrant(pumpNow)
}
function pumpNow() {
  if (!homeReady) return
  // another machine runs it now (fleet.ts), and this one stops shortly
  if (fleet.elsewhere()) return bus.emit('health')
  // a finished run whose process is still closing (a background task held it open) blocks the next run of its PR:
  // after two minutes of that, it is ended, so your words never wait on it for long
  for (const p of Object.values(state.prs))
    if (p.job?.state === 'queued' && children.has(p.id) && Date.now() - Date.parse(p.job.queuedAt) > 120_000)
      children.get(p.id)?.kill('SIGTERM')
  if (overBudget()) return bus.emit('health') // queued jobs wait for tomorrow or a higher cap
  // an update waiting for a quiet moment never holds runs: it swaps when idle or after 30 minutes, and what that stops resumes
  // each waits on its own provider: fresh work can go to another one (fallback); a session waits for the one it is on
  // what runs here, and what this control plane sent to each other machine (fleet: machines.ts)
  const out = new Map<string, number>()
  let here = 0
  for (const c of children.values()) {
    const m = (c as { machine?: string }).machine
    if (m) out.set(m, (out.get(m) ?? 0) + 1)
    else here++
  }
  const short = here > 0 && freemem() / 1048576 < LOW_MB // ponytail: a fixed floor; per-run estimates if it ever matters
  if (short !== held) {
    held = short
    console.log(short ? `queue held: under ${LOW_MB} MB free` : 'queue resumed: memory is free again')
    bus.emit('held', short)
  }
  if (short && !machines.size) return
  // reviews and explanations share the parallel cap, oldest first; the codebase map only takes what is left
  // place: work that may run on any machine with its checkout (the matrix: machines.ts route); the rest runs here
  const waiting: {
    prio: number
    at: string
    go: (on?: string) => void
    exec?: ExecRun
    place?: { repo: string; provider: ProviderId; prefer?: string; review?: boolean }
  }[] = [
    ...Object.values(state.prs).flatMap((p) => [
      // a planned review waits while the one below it in its stack is still queued or running
      ...(p.job?.state === 'queued' &&
      !children.has(p.id) &&
      !waitsBelow(p) &&
      !landing(p) &&
      !stackHolds(p) &&
      canRun(p.job, p.mine ? 'revise' : 'review', p.repo) &&
      waited(p.job)
        ? [
            {
              prio: 0,
              at: p.job.queuedAt,
              go: (on?: string) => start(p, on),
              place: {
                repo: p.repo,
                provider: p.job.provider ?? providerFor(p.mine ? 'revise' : 'review', p.repo),
                prefer: p.job.machine,
                review: true,
              },
            },
          ]
        : []),
      // a capture of its screens (visuals.ts): after the reviews, on a machine that has the checkout (its session is
      // where it ran before); someone else's PR runs fenced, as a review of it does
      ...(p.visuals?.state === 'queued' &&
      !children.has(`visuals:${p.id}`) &&
      available(p.visuals.provider ?? providerFor('review', p.repo))
        ? [
            {
              prio: 1,
              at: p.visuals.queuedAt,
              go: (on?: string) => void startVisuals(p, on),
              place: {
                repo: p.repo,
                provider: p.visuals.provider ?? providerFor('review', p.repo),
                prefer: p.visuals.machine,
                review: !p.mine,
              },
            },
          ]
        : []),
      // an explanation waits while one below it in the stack is still being written: it reads theirs
      ...(p.explain?.state === 'queued' &&
      !below(p).some((b) => b.explain?.state === 'queued' || b.explain?.state === 'running') &&
      available(providerFor('review', p.repo)) &&
      hereHas(p.repo)
        ? [{ prio: 0, at: p.explain.queuedAt, go: () => startExplain(p) }]
        : []),
    ]),
    // a repository's Storybook set up (Design): on a machine with its checkout, like a run of its tickets
    ...Object.entries(state.visualsSetup ?? {})
      .filter(
        ([repo, t]) =>
          t.state === 'queued' && !children.has(`setup:${repo}`) && available(t.provider ?? providerFor('exec', repo)),
      )
      .map(([repo, t]) => ({
        prio: 1,
        at: t.queuedAt,
        go: (on?: string) => void startSetup(repo, on),
        place: { repo, provider: t.provider ?? providerFor('exec', repo), prefer: t.machine },
      })),
    // Design's Components and Tokens conversations: like the setup's, on a machine with the checkout
    ...Object.entries(state.designChats ?? {})
      .filter(
        ([k, t]) =>
          t.state === 'queued' &&
          !children.has(`design-${k}`) &&
          available(t.provider ?? providerFor('exec', k.slice(k.indexOf(':') + 1))),
      )
      .map(([k, t]) => {
        const repo = k.slice(k.indexOf(':') + 1)
        return {
          prio: 1,
          at: t.queuedAt,
          go: (on?: string) => void startChat(k.slice(0, k.indexOf(':')) as ChatView, repo, on),
          place: { repo, provider: t.provider ?? providerFor('exec', repo), prefer: t.machine },
        }
      }),
    ...Object.values(state.execs)
      .filter((r) => r.state === 'queued' && !r.planning && canRun(r, 'exec', r.repo) && waited(r))
      .map((r) => ({ prio: 0, at: r.queuedAt, go: (on?: string) => startExec(r, on), exec: r })),
    ...Object.entries(state.base)
      .filter(([repo, t]) => t.state === 'queued' && available(providerFor('review', repo)) && hereHas(repo))
      .map(([repo, t]) => ({ prio: 1, at: t.queuedAt, go: () => startBase(repo) })),
  ].sort((a, b) => a.prio - b.prio || a.at.localeCompare(b.at))
  // explanations and the codebase map are written here, in the checkout: queued without it, they say what they wait for
  for (const p of Object.values(state.prs))
    if (p.explain?.state === 'queued' && !hereHas(p.repo)) {
      const why = explainWaits(p.repo)
      if (p.explain.step !== why) {
        p.explain.step = why
        bus.emit('change')
      }
    }
  const slots = Math.min(state.settings.maxJobs, slotsHere(state.settings.maxJobs))
  for (const w of waiting) {
    const p: { repo: string; provider: ProviderId; prefer?: string; review?: boolean } | undefined = w.exec
      ? { repo: w.exec.repo, provider: w.exec.provider ?? providerFor('exec', w.exec.repo), prefer: w.exec.machine }
      : w.place
    if (!p) {
      if (short || here >= state.settings.maxJobs) continue
      here++
      w.go()
      continue
    }
    // the machine its repository's route picks (the main server when it has the checkout), with room and the account
    // signed in as itself; the machine it ran on before first, where its worktree and session are
    // publishing off and enforced: only a machine whose build enforces it takes a run (an older one would let it publish)
    const to = place(
      p.prefer,
      { running: here, slots, freeMb: short ? 0 : freemem() / 1048576, lacks: p.repo in cloneState() },
      out,
      p.provider,
      p.repo,
      p.review,
      gateOn() && !publishOn(),
    )
    if (to === undefined) continue
    if (!to || to === fleet.machine) {
      here++
      w.go()
    } else {
      out.set(to, (out.get(to) ?? 0) + 1)
      w.go(to)
    }
  }
}

/** A run ended: the fixes it marked go into the ledger. Collected on the machine it ran on (a worker answers
 *  `fixes-out` with patch text), recorded here. Each one said on the PR it is for. Never throws. */
export async function collectFixes(
  repo: string,
  since: string,
  key: string,
  on?: { name: string; base: string },
  heads: string[] = [],
) {
  try {
    const got = on
      ? await call<{ head: string; sha: string; got: Harvest }[]>(
          on.base,
          token(),
          'POST',
          '/x/fixes-out',
          { repo, since, heads },
          180_000,
        )
      : await drain(config.repos[repo], since, heads)
    if (!got.length) return
    state.fixes ??= {}
    for (const g of got) {
      const p = Object.values(state.prs).find((x) => x.repo === repo && x.head === g.head && !x.closed)
      if (!p) continue
      const r = record(state.fixes, p.id, g.head, g.got, { run: key, ...(on && { machine: on.name }) })
      const text =
        r === 'spent'
          ? `The fix marked at ${g.sha.slice(0, 9)} is already in the PR: nothing to land`
          : r === 'missing'
            ? `A fix was marked at ${g.sha.slice(0, 9)}, but Concierge couldn't take it: ${'missing' in g.got ? g.got.missing : ''}`
            : r === 'same'
              ? ''
              : `Fix taken for Publish: ${r.subjects.join('; ').slice(0, 300)} (${r.commits.length} commit${r.commits.length === 1 ? '' : 's'})`
      if (text) note(`pr:${p.id}`, { at: new Date().toISOString(), kind: r === 'missing' ? 'error' : 'event', text })
    }
    save()
    bus.emit('change')
  } catch (e) {
    console.warn(`fixes: couldn't collect after ${key}: ${(e as Error).message}`)
  }
}
/** Once at start: pending fixes taken before harvest knew where the agent started (fixes.ts) are taken again from their
 *  last commit, so a fix holds only the agent's commits, not the PR's own old copies. Never throws. */
export async function reharvestPending() {
  // patches the old trim cut short (fixes.ts patchOf): rebuilt from their commits, and a failed one is pending again
  for (const f of Object.values(state.fixes ?? {}).filter((x) => x.state === 'pending' || x.state === 'failed')) {
    const dir = config.repos[f.pr.split('#')[0]]
    if (dir && (await repair(dir, f).catch(() => false)))
      note(`pr:${f.pr}`, {
        at: new Date().toISOString(),
        kind: 'event',
        text: `Fix repaired (${f.subjects.join('; ').slice(0, 200)}): its patch had been saved cut short, so Publish couldn't apply it. It waits for Publish again`,
      })
  }
  // a pending copy of a fix that already ended (taken again by an earlier restart, fixes.ts record): the copy goes
  const all = Object.values(state.fixes ?? {})
  for (const f of all.filter((x) => x.state === 'pending')) {
    const was = all.find(
      (o) =>
        o !== f &&
        o.pr === f.pr &&
        ['landed', 'spent', 'failed'].includes(o.state) &&
        f.commits.every((c) => o.commits.includes(c)),
    )
    if (was)
      Object.assign(f, {
        state: 'superseded',
        endedAt: new Date().toISOString(),
        why: `a copy of ${was.id}, ${was.state} already`,
      })
  }
  for (const f of Object.values(state.fixes ?? {}).filter((x) => x.state === 'pending')) {
    const dir = config.repos[f.pr.split('#')[0]],
      last = f.commits.at(-1)
    if (!dir || !last) continue
    const h = await harvest(dir, f.head, last).catch(() => undefined)
    if (!h || 'missing' in h) continue // not this clone's to tell: left as it is
    if ('spent' in h) {
      Object.assign(f, { state: 'spent', endedAt: new Date().toISOString(), why: 'already in the PR' })
      continue
    }
    if (h.commits.length === f.commits.length) continue
    note(`pr:${f.pr}`, {
      at: new Date().toISOString(),
      kind: 'event',
      text: `Fix taken again: ${h.commits.length} of its ${f.commits.length} commits are the agent's (${h.subjects.join('; ').slice(0, 200)}); the rest were the PR's own`,
    })
    Object.assign(f, h)
  }
  save()
  bus.emit('change')
}
// held by a tool run on this PR (pipeline.ts locks): a land holds every PR it covers, so one above its tip still starts
const landing = (p: Pr) => state.ops?.[p.id]?.state === 'running'

/** The tracked PRs below this one in its stack, bottom first: its explanation builds on theirs. */
export const below = (pr: Pr): Pr[] => {
  const i = pr.stack?.findIndex((s) => s.number === pr.number) ?? -1
  return i > 0
    ? pr
        .stack!.slice(0, i)
        .map((s) => state.prs[`${s.repo}#${s.number}`])
        .filter((p): p is Pr => !!p && !p.closed)
    : []
}
const explainedNow = (p: Pr) => p.explain?.state === 'done' && p.explain.headSha === p.headSha

export function enqueueExplain(pr: Pr, fresh = false) {
  if (!config.repos[pr.repo] || children.has(`${pr.id}:explain`) || pr.explain?.state === 'queued') return
  // a stacked PR is explained on top of the ones below: those missing or out of date go first (pump keeps the order)
  for (const b of below(pr)) if (!explainedNow(b) && b.explain?.state !== 'running') enqueueExplain(b)
  const queuedAt = new Date().toISOString()
  pr.explain = transition(
    'explain',
    pr.id,
    queuedAt,
    { ...pr.explain, headSha: pr.headSha, fresh, queuedAt, error: undefined, step: 'Queued' } as ExplainTask,
    'queued',
    'queued',
  )
  save()
  bus.emit('change')
  pump()
}

function startExplain(pr: Pr) {
  const key = `${pr.id}:explain`
  const task = pr.explain!
  const ctrl = new AbortController()
  children.set(key, { kill: () => (ctrl.abort(), true) })
  const ev = (to: JobState, cause: string, extra: Partial<ExplainTask> = {}) =>
    transition('explain', pr.id, task.queuedAt, task, to, cause, extra, { costUsd: task.costUsd })
  ev('running', 'started', { startedAt: new Date().toISOString(), endedAt: undefined, costUsd: undefined })
  save()
  bus.emit('change')
  let last = 0
  const progress = (step: string) => {
    task.step = step
    if (Date.now() - last > 400) {
      last = Date.now()
      bus.emit('change')
    } // throttle list pushes
  }
  explain(pr, { fresh: task.fresh, signal: ctrl.signal, progress, below: below(pr) })
    .then((o) => {
      // a cached overlay for this head costs nothing and keeps its iteration
      const ran = o.createdAt >= task.startedAt!
      task.costUsd = ran ? o.costUsd : 0
      ev('done', ran ? 'explained' : 'cached', { iteration: o.iteration, step: undefined })
      if (ran && o.costUsd) addSpend(o.costUsd, providerFor('review', pr.repo))
    })
    .catch((e: Error) =>
      ctrl.signal.aborted
        ? ev('cancelled', 'cancelled', { step: undefined })
        : ev('failed', 'error', { error: e.message.slice(0, 400), step: undefined }),
    )
    .finally(() => {
      children.delete(key)
      task.endedAt = new Date().toISOString()
      save()
      bus.emit('change')
      bus.emit('explained', pr.id, task)
      pump()
    })
}

export const mapping = (repo: string) => ['running', 'queued'].includes(state.base[repo]?.state ?? '')

/** Explain once the codebase map is ready: now if it is, else after the map (starting it if needed). */
export function explainAfterBase(pr: Pr, startMap: boolean) {
  pr.explainAfterBase = true
  if (startMap && !mapping(pr.repo)) enqueueBase(pr.repo)
  save()
  bus.emit('change')
}

export function enqueueBase(repo: string, under?: string) {
  if (!config.repos[repo] || children.has(`base:${repo}`) || state.base[repo]?.state === 'queued') return
  const queuedAt = new Date().toISOString()
  state.base[repo] = transition(
    'base',
    repo,
    queuedAt,
    { ...state.base[repo], under, queuedAt, error: undefined, step: 'Queued' } as BaseTask,
    'queued',
    under ? `map ${under}` : 'queued',
  )
  save()
  bus.emit('health')
  pump()
}

export function cancelBase(repo: string) {
  children.get(`base:${repo}`)?.kill('SIGTERM')
  const t = state.base[repo]
  if (t?.state === 'queued') transition('base', repo, t.queuedAt, t, 'cancelled', 'cancelled by you')
  save()
  bus.emit('health')
}

function startBase(repo: string) {
  const key = `base:${repo}`,
    task = state.base[repo],
    ctrl = new AbortController()
  children.set(key, { kill: () => (ctrl.abort(), true) })
  const ev = (to: JobState, cause: string, extra: Partial<BaseTask> = {}) =>
    transition('base', repo, task.queuedAt, task, to, cause, extra, { costUsd: task.costUsd })
  ev('running', 'started', {
    startedAt: new Date().toISOString(),
    endedAt: undefined,
    done: 0,
    total: undefined,
    costUsd: 0,
  })
  save()
  bus.emit('health')
  let last = 0,
    charged = 0
  const charge = (usd: number) => {
    addSpend(usd - charged, providerFor('review', repo))
    charged = usd
  } // spend counts as batches finish
  defaultBranch(repo)
    .then((branch) => {
      task.branch = branch
      return mapBase(repo, config.repos[repo], branch, {
        signal: ctrl.signal,
        overBudget: () => overBudget() || !available(providerFor('review', repo)),
        under: task.under,
        progress: (step, done, total, cost) => {
          Object.assign(task, { step, done, total, costUsd: cost })
          charge(cost)
          if (Date.now() - last > 400) {
            last = Date.now()
            bus.emit('health')
            bus.emit('change')
          }
        },
      })
    })
    .then(() => ev('done', 'mapped', { step: undefined }))
    .catch((e: Error) =>
      ctrl.signal.aborted
        ? ev('cancelled', 'cancelled', { step: undefined })
        : ev('failed', 'error', { error: e.message.slice(0, 300), step: undefined }),
    )
    .finally(() => {
      children.delete(key)
      task.endedAt = new Date().toISOString()
      // explanations waiting on this map run now (fresh, so they use it); a failed map releases them too
      for (const p of Object.values(state.prs))
        if (p.repo === repo && p.explainAfterBase && task.state !== 'cancelled') {
          p.explainAfterBase = false
          enqueueExplain(p, !!loadOverlay(p))
        }
      save()
      bus.emit('health')
      bus.emit('change')
      pump()
    })
}

export const cancelExplain = (pr: Pr) => {
  children.get(`${pr.id}:explain`)?.kill('SIGTERM')
  if (pr.explain?.state === 'queued')
    transition('explain', pr.id, pr.explain.queuedAt, pr.explain, 'cancelled', 'cancelled by you')
  save()
  bus.emit('change')
}

const LABEL: Record<JobKind, string> = {
  review: 'Review',
  revise: 'Revise',
  post: 'Posting review to GitHub',
  approve: 'Approving on GitHub',
  publish: 'Pushing fixes and posting replies',
  reply: 'Your reply',
}
// Running a PR's tests runs its code, in a container that holds your tokens: only on your own PRs (revise), and only
// one targeted repro at a time; whole suites, typecheck and lint are the PR's CI. A review of someone else's PR reads
// the code and its CI results instead.
const RUN_TESTS = [
  'Bash(uv run:*)',
  'Bash(uv sync:*)',
  'Bash(timeout:*)',
  'Bash(pnpm exec vitest:*)',
  'Bash(*/.venv/bin/pytest:*)',
]
const CRIT_URL = /(?:crit daemon at|[Cc]rit is (?:open |up )?at) \*{0,2}https?:\/\/[\w.-]+:(\d{4,5})/

// --- one agent run, whatever it is for: spawn it, log and read its stream, end it after its result, say how it ended ---

type Ended = {
  code: number | null
  signal: NodeJS.Signals | null
  resulted: boolean
  turns: number
  stderr: string
  cancelled: boolean
  hung?: boolean
  why?: string
} // why: the code its failure carried, when it had one (worker.ts: 'busy', 'lost'), read by outcome.ts before any wording
const STALL_MS = 15 * 60_000 // no output at all for this long: said in the feed and alerted, once per silence
// silent this long mid-turn with nothing running under it: it waits on a model reply that never comes (a dropped
// connection). Stopped and continued in the same session, like a network drop (at most MAX_CONTINUES in a row)
const HANG_MS = 20 * 60_000
export const HUNG =
  'The agent hung: no output for 20 minutes and nothing running under it (its connection to the AI likely dropped)'
const WAIT_MS = 40 * 60_000 // a turn that ended on background work waits this long for it (a nested /revise is capped at 25)

/**
 * The part every agent run shares. The result event is the real end of a run: a background task the agent started
 * (like a crit wait) can keep the process alive afterwards, so it gets a moment and is then ended. On a resumed session
 * Claude may first answer a stale background-task notification with an empty 0-turn result, then start a fresh turn
 * for our prompt: only a result with turns counts, and any new turn after a result cancels the pending stop.
 */
// --- visuals: a PR's screens, before and after (visuals.ts) ------------------------------------------------------------
const visualsKey = (pr: Pr) => `visuals:${pr.id}`
/**
 * Capture a PR's screens: now (Capture now), on its own (a new commit on a PR that changes what people see), or because
 * you said something about them, which goes on in the agent's own session. While one runs, your words reach it at once.
 */
export function enqueueVisuals(pr: Pr, o: { said?: string; auto?: boolean } = {}): 'queued' | 'told' | 'busy' | 'no' {
  if (!config.repos[pr.repo] || pr.closed) return 'no'
  const t = pr.visuals,
    key = visualsKey(pr)
  if (t?.state === 'running') {
    if (!o.said) return 'busy'
    const how = tell(key, o.said, () => {
      enqueueVisuals(pr, { said: o.said })
    })
    if (how === 'idle') {
      enqueueAgain(pr, o)
      return 'queued'
    }
    return 'told'
  }
  if (t?.state === 'queued') {
    if (o.said) {
      t.said = [t.said, o.said].filter(Boolean).join('\n\n')
      note(key, { at: new Date().toISOString(), kind: 'you', text: o.said })
      save()
      bus.emit('change')
    }
    return o.said ? 'told' : 'busy'
  }
  enqueueAgain(pr, o)
  return 'queued'
}
function enqueueAgain(pr: Pr, o: { said?: string; auto?: boolean }) {
  const prev = pr.visuals
  pr.visuals = {
    state: 'queued',
    headSha: pr.headSha,
    queuedAt: new Date().toISOString(),
    ...(o.said && { said: o.said }),
    ...(o.auto && { auto: true }),
    ...(prev?.sessionId && { sessionId: prev.sessionId }),
    ...(prev?.machine && { machine: prev.machine }),
    ...(prev?.provider && { provider: prev.provider }),
  }
  save()
  bus.emit('change')
  pump()
}
/** Stop a capture that is queued or running. */
export function cancelVisuals(pr: Pr) {
  const t = pr.visuals
  if (!t) return
  if (t.state === 'queued') {
    t.state = 'cancelled'
    t.endedAt = new Date().toISOString()
    save()
    bus.emit('change')
    return
  }
  children.get(visualsKey(pr))?.kill('SIGTERM')
}

/** A Design method as your skill says it (Settings → Skills), when it is installed here: else Concierge's own words. */
const how = (f: 'visuals' | 'blueprint' | 'storybook') => skillBody(skillFor(f)).catch(() => undefined)

async function startVisuals(pr: Pr, on?: string) {
  const t = pr.visuals!,
    key = visualsKey(pr),
    now = new Date().toISOString()
  const method = await how('visuals')
  const where = on ?? fleet.machine
  // your words go on in the agent's own session, where it ran before; anywhere else it starts over with them
  const again = !!t.sessionId && !!t.said && (!t.machine || t.machine === where)
  const sid = again ? t.sessionId! : randomUUID()
  Object.assign(t, {
    state: 'running',
    startedAt: now,
    endedAt: undefined,
    error: undefined,
    costUsd: undefined,
    summary: undefined,
    headSha: pr.headSha,
    sessionId: sid,
    machine: where,
    provider: t.provider ?? providerFor('review', pr.repo),
  })
  note(key, {
    at: now,
    kind: 'section',
    text: t.auto ? `Visuals · new commit ${pr.headSha.slice(0, 7)}` : `Visuals · ${pr.headSha.slice(0, 7)}`,
  })
  if (t.said) note(key, { at: now, kind: 'you', text: t.said })
  if (on) note(key, { at: now, kind: 'event', text: `Runs on ${on}.` })
  save()
  bus.emit('change')
  const out = shotsDir(pr.id, pr.headSha)
  runAgent({
    key,
    label: `Visuals #${pr.number}`,
    cwd: config.repos[pr.repo],
    repo: pr.repo,
    on,
    provider: t.provider,
    untrusted: !pr.mine,
    onSession: (id) => {
      if (t.sessionId !== id) {
        t.sessionId = id
        save()
      }
    },
    args: [
      '-p',
      capturePrompt({ pr, out, files: pr.ui?.files ?? [], said: t.said, again, how: method }),
      ...(again ? ['--resume', sid] : ['--session-id', sid]),
      '--output-format',
      'stream-json',
      '--verbose',
      '--allowedTools',
      'Bash',
      'Read',
      'Write',
      'Edit',
      'Glob',
      'Grep',
      '--add-dir',
      VISUALS_DIR,
      '--max-budget-usd',
      '4',
    ],
    onResult: (m) => {
      t.costUsd = m.total_cost_usd ?? 0
      const text = String(m.result ?? '').trim()
      if (m.is_error) t.error = short(text || m.subtype, 400)
      else if (text) t.summary = text.slice(0, 2000)
    },
    onEnd: (e) => {
      t.endedAt = new Date().toISOString()
      addSpend(t.costUsd ?? 0, t.provider)
      delete t.said // heard: the next words start a turn of their own
      // ran here without saving its images: it didn't capture (another machine's come over by themselves, replica.ts)
      if (!e.cancelled && !t.error && where === fleet.machine && !hasSet(pr.id, t.headSha))
        t.error = 'It ended without saving its screenshots'
      t.state = e.cancelled ? 'cancelled' : t.error ? 'failed' : 'done'
      note(key, {
        at: t.endedAt,
        kind: t.state === 'failed' ? 'error' : 'event',
        text:
          t.state === 'done'
            ? `Captured${t.costUsd ? ` ($${t.costUsd.toFixed(2)})` : ''}.`
            : t.state === 'cancelled'
              ? 'You stopped it.'
              : `It didn't capture: ${t.error}`,
      })
      save()
      bus.emit('change')
      bus.emit('visuals', pr.id)
      pump()
    },
    onError: (err) => {
      Object.assign(t, { state: 'failed', error: err.message, endedAt: new Date().toISOString() })
      note(key, { at: t.endedAt!, kind: 'error', text: `It didn't start: ${err.message}` })
      save()
      bus.emit('change')
      pump()
    },
  })
}

/** Set a repository's Storybook up and take its first shot (setupPrompt); your words reach a running one at once. */
export function enqueueSetup(repo: string, said?: string, board = false): 'queued' | 'told' | 'busy' | 'no' {
  if (!config.repos[repo]) return 'no'
  const all = (state.visualsSetup ??= {}),
    t = all[repo],
    key = `setup:${repo}`
  if (t?.state === 'running') {
    if (!said) return 'busy'
    return tell(key, said, () => {
      enqueueSetup(repo, said)
    }) === 'idle'
      ? 'busy'
      : 'told'
  }
  if (t?.state === 'queued') return 'busy'
  all[repo] = {
    state: 'queued',
    headSha: '',
    queuedAt: new Date().toISOString(),
    ...(said && { said }),
    ...(board && { board }),
    ...(t?.sessionId && { sessionId: t.sessionId }),
    ...(t?.machine && { machine: t.machine }),
    ...(t?.prUrl && { prUrl: t.prUrl }),
  }
  save()
  bus.emit('change')
  pump()
  return 'queued'
}
export function cancelSetup(repo: string) {
  const t = state.visualsSetup?.[repo]
  if (t?.state === 'queued') {
    t.state = 'cancelled'
    save()
    bus.emit('change')
    return
  }
  children.get(`setup:${repo}`)?.kill('SIGTERM')
}
async function startSetup(repo: string, on?: string) {
  const t = state.visualsSetup![repo],
    key = `setup:${repo}`,
    now = new Date().toISOString(),
    where = on ?? fleet.machine
  // your words, or the board alone, go on in the session that set it up (it knows the repository), where that ran
  const again = !!t.sessionId && (!!t.said || !!t.board) && t.machine === where
  const last = t.board ? (await setsOf(baselineId(repo)).catch(() => []))[0]?.sha : undefined
  const [setup, map] = await Promise.all([how('storybook'), how('blueprint')])
  const sid = again ? t.sessionId! : randomUUID()
  Object.assign(t, {
    state: 'running',
    startedAt: now,
    endedAt: undefined,
    error: undefined,
    costUsd: undefined,
    summary: undefined,
    sessionId: sid,
    machine: where,
    provider: t.provider ?? providerFor('exec', repo),
  })
  note(key, { at: now, kind: 'section', text: t.board ? `Blueprint for ${repo}` : `Storybook for ${repo}` })
  if (t.said) note(key, { at: now, kind: 'you', text: t.said })
  if (on) note(key, { at: now, kind: 'event', text: `Runs on ${on}.` })
  save()
  bus.emit('change')
  const dir = join(VISUALS_DIR, slugOf(baselineId(repo)))
  runAgent({
    key,
    label: `Storybook ${repo}`,
    cwd: config.repos[repo],
    repo,
    on,
    provider: t.provider,
    publish: true, // you started it, and it exists to open the PR that sets Storybook up: your click is its right (publish.ts)
    onSession: (id) => {
      if (t.sessionId !== id) {
        t.sessionId = id
        save()
      }
    },
    args: [
      '-p',
      t.board
        ? boardPrompt({ repo, dir, last, said: t.said, how: map })
        : again
          ? `${t.said}\n\nGo on with the Storybook and its map with that in mind.`
          : setupPrompt({ repo, dir, said: t.said, how: setup, map }),
      ...(again ? ['--resume', sid] : ['--session-id', sid]),
      '--output-format',
      'stream-json',
      '--verbose',
      '--allowedTools',
      ...config.exec.allowedTools,
      'Bash',
      'Read',
      'Write',
      'Edit',
      'Glob',
      'Grep',
      'Skill',
      '--add-dir',
      VISUALS_DIR,
      '--max-budget-usd',
      '25',
    ],
    onResult: (m) => {
      t.costUsd = m.total_cost_usd ?? 0
      const text = String(m.result ?? '').trim()
      if (m.is_error) t.error = short(text || m.subtype, 400)
      else if (text) t.summary = text.slice(0, 2000)
      const pr = text.match(/^PR (https:\/\/\S+)/m)?.[1]
      if (pr) t.prUrl = pr
    },
    onEnd: (e) => {
      t.endedAt = new Date().toISOString()
      addSpend(t.costUsd ?? 0, t.provider)
      delete t.said
      const wasBoard = !!t.board
      delete t.board
      t.state = e.cancelled ? 'cancelled' : t.error ? 'failed' : 'done'
      note(key, {
        at: t.endedAt,
        kind: t.state === 'failed' ? 'error' : 'event',
        text:
          t.state === 'done'
            ? wasBoard
              ? 'The blueprint is made.'
              : `Storybook set up${t.prUrl ? `: ${t.prUrl}` : ''}, and its first shot taken.`
            : t.state === 'cancelled'
              ? 'You stopped it.'
              : `It didn't finish: ${t.error}`,
      })
      save()
      bus.emit('change')
      bus.emit('visuals', repo)
      pump()
    },
    onError: (err) => {
      Object.assign(t, { state: 'failed', error: err.message, endedAt: new Date().toISOString() })
      save()
      bus.emit('change')
      pump()
    },
  })
}

/** What you say in Design's Components or Tokens view: its own conversation about the repository; your words reach a running one at once. */
export function enqueueChat(view: ChatView, repo: string, said: string): 'queued' | 'told' | 'busy' | 'no' {
  if (!config.repos[repo]) return 'no'
  const all = (state.designChats ??= {}),
    id = `${view}:${repo}`,
    t = all[id],
    key = `design-${id}`
  if (t?.state === 'running')
    return tell(key, said, () => {
      enqueueChat(view, repo, said)
    }) === 'idle'
      ? 'busy'
      : 'told'
  if (t?.state === 'queued') {
    t.said = t.said ? `${t.said}\n\n${said}` : said
    note(key, { at: new Date().toISOString(), kind: 'you', text: said })
    save()
    return 'told'
  }
  all[id] = {
    state: 'queued',
    headSha: '',
    queuedAt: new Date().toISOString(),
    said,
    ...(t?.sessionId && { sessionId: t.sessionId }),
    ...(t?.machine && { machine: t.machine }),
    ...(t?.prUrl && { prUrl: t.prUrl }),
  }
  note(key, { at: all[id].queuedAt, kind: 'you', text: said })
  save()
  bus.emit('change')
  pump()
  return 'queued'
}
export function cancelChat(view: ChatView, repo: string) {
  const t = state.designChats?.[`${view}:${repo}`]
  if (t?.state === 'queued') {
    t.state = 'cancelled'
    save()
    bus.emit('change')
    return
  }
  children.get(`design-${view}:${repo}`)?.kill('SIGTERM')
}
/** What Design read of a repository, for its Components or Tokens conversation: the components the map found, or each app's tokens. */
async function chatContext(view: ChatView, repo: string): Promise<string> {
  if (view === 'tokens') {
    const { books } = await tokensFor(repo)
    if (!books.length) return 'No tokens read yet (no built Storybook with a stylesheet): read them from the code.'
    return books
      .map(
        (b) =>
          `${b.book} (themes: ${b.themes.join(', ')}):\n${b.tokens
            .map(
              (t) =>
                `  ${t.name} [${t.kind}] ${Object.entries(t.values)
                  .map(([th, v]) => `${th}=${v}`)
                  .join(' ')} · read ${t.uses}×`,
            )
            .join('\n')}`,
      )
      .join('\n\n')
      .slice(0, 12_000)
  }
  const set = (await setsOf(baselineId(repo)).catch(() => []))[0]
  const parts = set?.impact?.changed ?? []
  if (!parts.length) return 'No components read yet: find them in the code and its stories.'
  const on = (name: string) => set!.shots.filter((x) => x.domain && x.marks?.some((m) => m.part === name)).length
  return parts
    .map((c) => `  ${c.name} (${c.kind}) ${c.file} · on ${on(c.name)} of the map's screens`)
    .join('\n')
    .slice(0, 12_000)
}
async function startChat(view: ChatView, repo: string, on?: string) {
  const id = `${view}:${repo}`,
    t = state.designChats![id],
    key = `design-${id}`,
    now = new Date().toISOString(),
    where = on ?? fleet.machine
  const again = !!t.sessionId && t.machine === where
  const said = t.said ?? ''
  const sid = again ? t.sessionId! : randomUUID()
  Object.assign(t, {
    state: 'running',
    startedAt: now,
    endedAt: undefined,
    error: undefined,
    costUsd: undefined,
    summary: undefined,
    sessionId: sid,
    machine: where,
    provider: t.provider ?? providerFor('exec', repo),
  })
  if (on) note(key, { at: now, kind: 'event', text: `Runs on ${on}.` })
  save()
  bus.emit('change')
  const prompt = again ? said : chatPrompt({ view, repo, said, context: await chatContext(view, repo) })
  runAgent({
    key,
    label: `${view === 'tokens' ? 'Tokens' : 'Components'} ${repo}`,
    cwd: config.repos[repo],
    repo,
    on,
    provider: t.provider,
    publish: true, // your words in Design's conversation, which opens its change as a PR: your click is its right (publish.ts)
    onSession: (x) => {
      if (t.sessionId !== x) {
        t.sessionId = x
        save()
      }
    },
    args: [
      '-p',
      prompt,
      ...(again ? ['--resume', sid] : ['--session-id', sid]),
      '--output-format',
      'stream-json',
      '--verbose',
      '--allowedTools',
      ...config.exec.allowedTools,
      'Bash',
      'Read',
      'Write',
      'Edit',
      'Glob',
      'Grep',
      'Skill',
      '--add-dir',
      VISUALS_DIR,
      '--max-budget-usd',
      '10',
    ],
    onResult: (m) => {
      t.costUsd = m.total_cost_usd ?? 0
      const text = String(m.result ?? '').trim()
      if (m.is_error) t.error = short(text || m.subtype, 400)
      else if (text) t.summary = text.slice(0, 2000)
      const pr = text.match(/^PR (https:\/\/\S+)/m)?.[1]
      if (pr) t.prUrl = pr
    },
    onEnd: (e) => {
      t.endedAt = new Date().toISOString()
      addSpend(t.costUsd ?? 0, t.provider)
      delete t.said
      t.state = e.cancelled ? 'cancelled' : t.error ? 'failed' : 'done'
      if (t.state !== 'done')
        note(key, {
          at: t.endedAt,
          kind: t.state === 'failed' ? 'error' : 'event',
          text: t.state === 'cancelled' ? 'You stopped it.' : `It didn't finish: ${t.error}`,
        })
      save()
      bus.emit('change')
      pump()
    },
    onError: (err) => {
      Object.assign(t, { state: 'failed', error: err.message, endedAt: new Date().toISOString() })
      note(key, { at: t.endedAt!, kind: 'error', text: `It didn't start: ${err.message}` })
      save()
      bus.emit('change')
      pump()
    },
  })
}

// each run's right to publish as it started (publish.ts), for the page: a run keeps the right it started with
const rights = new Map<string, boolean>()
export const runRight = (key: string): boolean | undefined => rights.get(key)
export function runAgent(o: {
  key: string
  label: string
  args: string[]
  cwd: string
  on?: string // another machine runs it (machines.ts): its worker gets the same arguments
  provider?: ProviderId // who runs it (none: Claude)
  onSession?: (id: string) => void // the provider named its session (Codex picks its own id)
  onMessage?: (m: any, line: string) => void // each stream line, parsed, before the feed gets it
  onResult: (r: any) => void // the run's result event (cost, denials, its final words)
  onEnd: (e: Ended) => void // the process is gone, and the server isn't going down
  onError: (e: Error) => void
  repo?: string // the repository it works in: its workspace decides which connections it may use (launch.ts reach)
  sideOnly?: boolean // a stacked PR of yours: its pushes may go to side branches only, the land alone moves the PR (gate.ts)
  untrusted?: boolean // it reads work by someone else (their PR): its secrets kept to what it needs, and its tools fenced (untrusted.ts)
  publish?: boolean // a publishing click started it (Post, Approve, Push & reply, a Go's push, a Storybook PR): it may publish whatever the switch says (publish.ts)
  onNote?: boolean // you started it by talking: with publishing on, it is told Concierge publishes what it marks (publish.ts ON_NOTE)
}) {
  noGrant(() => runAgentNow(o))
}
function runAgentNow(o: Parameters<typeof runAgent>[0]) {
  newRun(o.key) // what ended in the background before is history; what still runs stays in view
  // Claude: the prompt goes in on stdin, which stays open until the run's last result: a nudge can join it mid-run
  // (tell()). Codex takes its prompt once: words for it wait until it ends
  const provider = o.provider ?? 'claude'
  // may it publish (publish.ts)? Decided here, once, for wherever it runs: the switch, or the click that started it
  const publish = mayPublish(undefined) || o.publish === true
  rights.set(o.key, publish)
  // a tool that can't be held to a list of tools (Codex, Copilot, Gemini) gets no agent run while it may not publish:
  // its own connectors could write where no flag reaches
  if (!publish && !isClaudeCode(provider))
    return o.onError(
      new Error(
        `Publishing is off, and ${accountOf(provider).label} can't be held to reading only (it takes no list of refused tools): this run waits for publishing to be on, or for a Claude account to take it.`,
      ),
    )
  // what it is told about publishing: off, one fixed line on every run
  if (!publish) o = { ...o, args: withNote(o.args, OFF_NOTE) }
  else if (o.onNote && gateOn() && publishOn()) o = { ...o, args: withNote(o.args, `\n\n${ON_NOTE}`) }
  const m = o.on ? machines.get(o.on) : undefined
  // a repository whose runs must start in a folder of it (its own hooks refuse the root): that folder, in whichever checkout
  const sub = o.repo ? config.startIn?.[o.repo] : undefined
  if (sub) o = { ...o, cwd: join(o.cwd, sub) }
  // when it ends, the fixes it marked go into the ledger, collected where it ran (fixes.ts): Publish lands from there
  const began = new Date().toISOString()
  const collected = <P extends { on(e: 'close', f: () => void): unknown }>(child: P) => {
    if (o.repo && config.repos[o.repo]) {
      const repo = o.repo
      child.on('close', () => {
        const own = state.prs[o.key]
        void collectFixes(
          repo,
          began,
          o.key,
          m ? { name: m.name, base: m.base } : undefined,
          own?.mine && !own.closed ? [own.head] : [],
        )
      })
    }
    return child
  }
  const start = (args: string[], stdin: boolean) =>
    m
      ? collected(
          remoteAgent(m.name, m.base, token(), {
            provider,
            args,
            cwd: o.cwd,
            stdin,
            label: o.label,
            untrusted: o.untrusted,
            sideOnly: o.sideOnly,
            runFor: o.key,
            publish,
          }),
        )
      : collected(
          spawnAgent(provider, o.untrusted ? [...args, ...UNTRUSTED_ARGS] : args, {
            cwd: o.cwd,
            stdin,
            purpose: 'agent',
            publish,
            env: {
              ...(o.untrusted ? untrustedEnv() : o.sideOnly ? sideOnlyEnv() : process.env),
              CONCIERGE_RUN_FOR: o.key,
            },
          }),
        )
  // its part of the connection bank (bank.ts): every run, on whichever account. Not a review of someone else's PR,
  // which is kept away from your keys
  // what it may reach (launch.ts): every connection in for agents and its workspace; someone else's PR, none of the bank
  const banked = (args: string[]) => [
    ...args,
    ...reach({ purpose: 'agent', provider, repo: o.repo, ...(o.untrusted && { bank: false as const }) }),
  ]
  // a start that nobody timed from its queue (a capture, a setup) is timed from here
  if (!times.timing(o.key)) times.placed(o.key, o.label.split(' ')[0].toLowerCase(), Date.now(), o.on)
  times.asked(o.key)
  let child
  if (isClaudeCode(provider)) {
    // Claude Code, on a Claude account or on Ollama
    const at = o.args.indexOf('-p'),
      prompt = o.args[at + 1]
    const args = [...o.args.slice(0, at + 1), ...o.args.slice(at + 2), '--input-format', 'stream-json']
    child = start(banked(args), true)
    child.stdin!.on('error', () => {}) // it went away first: its close says the rest
    child.stdin!.write(userLine(prompt))
  } else child = start(banked(o.args), false)
  runningOn.set(o.key, provider)
  children.set(o.key, child)
  // the process is there (on another machine: it took the run, and says what its own spawn took)
  child.once('spawn', () => times.spawned(o.key))
  child.once('worker-spawn', (ms: number) => times.spawned(o.key, ms))
  let timed = true // until its first word
  let buf = '',
    stderr = '',
    resulted = false,
    turns = 0,
    lastOut = Date.now(),
    stalled = false,
    hung = false
  let stopTimer: ReturnType<typeof setTimeout> | undefined
  // what the agent left running in the background, from Claude's own stream (task id → what it is): a turn that ends
  // while one runs (a nested /revise, a test suite) is waiting for it, and Claude picks up again when it finishes
  const pending = new Map<string, { label: string; detail?: string }>(),
    cmds = new Map<string, string>()
  let waiting = false
  const usedHere = new Set<string>() // company skills this run loaded, counted once each
  const stamp = stamper()
  const watch = setInterval(() => {
    if (!hung && !waiting && !resulted && Date.now() - lastOut >= HANG_MS)
      void ('busy' in child ? (child as { busy: () => Promise<boolean> }).busy() : busyUnder(child.pid)).then(
        (busy) => {
          if (busy || hung || Date.now() - lastOut < HANG_MS) return
          hung = true
          note(o.key, {
            at: new Date().toISOString(),
            kind: 'event',
            text: 'No output for 20 minutes and nothing running under it: its connection to the AI likely dropped. Restarting it in the same conversation.',
          })
          child.kill('SIGTERM')
        },
      )
    if (stalled || waiting || Date.now() - lastOut < STALL_MS) return
    stalled = true
    note(o.key, {
      at: new Date().toISOString(),
      kind: 'event',
      text: `No output for ${STALL_MS / 60_000} minutes: the agent may be stuck (a hung command, or waiting on a background task). Stop it under Running if it doesn't move.`,
    })
    bus.emit('stalled', o.key, o.label)
  }, 60_000)
  watch.unref()
  // how long handling a piece of agent output holds the thread (scrub, parse, log): measured to the end of the event
  child.stdout!.prependListener('data', () => {
    const t = performance.now()
    queueMicrotask(() => slow(`agent output ${o.key}`, t))
  })
  child.stdout!.on('data', (chunk: Buffer) => {
    lastOut = Date.now()
    stalled = false
    buf += chunk
    const lines = buf.split('\n')
    buf = lines.pop()!
    if (lines.length) append(logFile(o.key), scrub(stamp(lines.join('\n') + '\n')))
    for (const line of lines) {
      let m: any
      try {
        m = JSON.parse(line)
      } catch {
        continue
      }
      if (timed && (m.type === 'assistant' || m.type === 'result')) {
        timed = false
        times.output(o.key, true)
      } else if (timed) times.output(o.key, false)
      if (resulted && (m.type === 'assistant' || (m.type === 'system' && m.subtype === 'init'))) {
        clearTimeout(stopTimer)
        resulted = false
        waiting = false
        resultIn.delete(o.key) // a new turn started after that result
      }
      if (m.type === 'assistant')
        for (const c of m.message?.content ?? [])
          if (c.type === 'tool_use') cmds.set(c.id, String(c.input?.command ?? c.input?.description ?? ''))
      if (m.type === 'system' && m.subtype === 'task_started' && m.is_backgrounded)
        pending.set(m.task_id, {
          label: String(m.description ?? '').trim() || 'A background task',
          detail: cmds.get(m.tool_use_id) || undefined,
        })
      if (m.type === 'system' && m.subtype === 'task_notification') pending.delete(m.task_id)
      if (m.type === 'system' && m.subtype === 'background_tasks_changed' && Array.isArray(m.tasks)) {
        const now = new Map<string, { label: string; detail?: string }>(
          m.tasks.map((t: any) => [
            t.task_id,
            pending.get(t.task_id) ?? { label: String(t.description ?? 'A background task') },
          ]),
        )
        pending.clear()
        now.forEach((v, k) => pending.set(k, v))
      }
      if (m.type === 'rate_limit_event') sawLimit(m.rate_limit_info, provider)
      if (m.type === 'system' && m.subtype === 'init' && kindOf(provider) === 'openai' && m.session_id)
        o.onSession?.(m.session_id) // Codex names its own
      // a provider that says it hit its limit can't take work until it said it can again
      if (m.type === 'result' && m.provider && limitHit(String(m.result ?? '')))
        markLimited(m.provider, limitUntil(String(m.result)))
      // can't sign in, or can't be paid (a subscription that ended): out of the rotation for a while, so fresh work goes
      // to the fallback; tried again after
      if ((m.type === 'result' || m.type === 'assistant') && (authFailed(line) || cantPay(line))) {
        if (provider === 'claude') void checkClaudeAuth() // the first account's login has a token to fall back to
        markLimited(provider, Date.now() + SHUT_OUT_MS)
      }
      watchBackground(o.key, m) // what it starts to keep running: shown with the run, stoppable
      for (const n of skillsIn(m))
        if (!usedHere.has(n)) {
          usedHere.add(n)
          markUsed(n, o.label)
          note(o.key, { at: new Date().toISOString(), kind: 'event', text: `Loaded the company skill ${n}`, skill: n })
        }
      o.onMessage?.(m, line)
      if (m.type === 'result') {
        o.onResult(m)
        if (m.num_turns || String(m.result ?? '').trim()) {
          turns += m.num_turns ?? 1
          resulted = true
          clearTimeout(stopTimer)
          // a crit session stays up for you to read: never waited on. Anything else gets its time, up to WAIT_MS
          const on = [...pending.values()].filter((d) => !/\bcrit\b/i.test(`${d.label} ${d.detail ?? ''}`))
          waiting = on.length > 0
          if (waiting) {
            note(o.key, {
              at: new Date().toISOString(),
              kind: 'event',
              text: `Its turn ended with ${on.length === 1 ? 'a task' : `${on.length} tasks`} still running in the background; it goes on once ${on.length === 1 ? 'it finishes' : 'they finish'}.`,
              items: on.map((d) => ({
                label: d.label.slice(0, 160),
                ...(d.detail && { detail: d.detail.replace(/\s+/g, ' ').slice(0, 400) }),
              })),
            })
            stopTimer = setTimeout(() => {
              note(o.key, {
                at: new Date().toISOString(),
                kind: 'event',
                text: `Still running after ${WAIT_MS / 60_000} minutes: stopped.`,
              })
              child.kill('SIGTERM')
            }, WAIT_MS)
          } else {
            child.stdin?.end()
            resultIn.add(o.key)
            stopTimer = setTimeout(() => child.kill('SIGTERM'), 5000)
          }
        }
      }
      for (const a of parseLine(line)) note(o.key, a, false)
    }
  })
  child.stderr!.on('data', (c: Buffer) => {
    stderr = (stderr + c).slice(-2000)
  })
  child.on('close', (code, signal) => {
    clearInterval(watch)
    if (buf) {
      append(logFile(o.key), scrub(stamp(buf + '\n')))
      buf = ''
    } // the last line, if it had no newline
    children.delete(o.key)
    runningOn.delete(o.key)
    resultIn.delete(o.key)
    if (timed)
      times.ended(o.key, failed ?? (signal ? `signal ${signal}` : code === null ? 'never started' : `exit ${code}`))
    // a run of ours ended on another machine: how much room it has now is asked at once, and what waits is placed there
    if (m) void lookAt(m.name)
    if (stopping) return // the server is going down: shutdown() saved it as it stands
    o.onEnd({
      code,
      signal,
      resulted,
      turns,
      stderr,
      cancelled: cancelled.delete(o.key),
      hung,
      ...(failed && { why: failed }),
    })
    const later = afterward.get(o.key)
    afterward.delete(o.key)
    if (state.afterWords?.[o.key]) {
      delete state.afterWords[o.key]
      save()
    }
    later?.then(later.texts.join('\n\n'))
  })
  // a failure that says what it is (worker.ts): a machine that answered "full" has no room as of now, so the run is
  // placed elsewhere at once
  let failed: string | undefined
  child.on('error', (e: Error & { code?: unknown; status?: import('./worker.ts').WorkerStatus }) => {
    if (typeof e.code === 'string') failed = e.code
    if (e.code === 'busy' && m) markFull(m.name, e.status)
    o.onError(e)
  })
}
// a machine has more room than it had: what waits for room is placed now, not at the next look
onRoom(() => pump())

const userLine = (text: string) => JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n'
const NUDGE_NOTE = '\n\n(Sent from Concierge while you work. Nothing was stopped: keep going with this in mind.)'

// words for a run that was already wrapping up: they go to its session as soon as it ends. The words themselves are
// kept with the state too (afterWords), so a restart in that moment gives them at the next start (heldAfter, below)
const afterward = new Map<string, { texts: string[]; then: (text: string) => void }>()

/** The words kept for runs that were finishing when the server stopped: taken (and forgotten here), for the start to give them. */
/** A run's flags with a line added to what it is told beside the prompt (--append-system-prompt; one is added when none). */
export function withNote(args: string[], note: string): string[] {
  const at = args.indexOf('--append-system-prompt')
  return at >= 0 && at + 1 < args.length
    ? [...args.slice(0, at + 1), args[at + 1] + note, ...args.slice(at + 2)]
    : [...args, '--append-system-prompt', note.trim()]
}

export function heldAfter(): [string, string][] {
  const out = Object.entries(state.afterWords ?? {}).map(([k, texts]) => [k, texts.join('\n\n')] as [string, string])
  if (out.length) {
    state.afterWords = {}
    save()
  }
  return out
}

/**
 * Tell a running agent something without ever stopping it: it reads your words between its steps ('now'). One already
 * wrapping up gets them the moment it ends, through `then` ('after'). 'idle' when nothing runs under that key.
 */
export function tell(key: string, text: string, then: (text: string) => void, shown = false): 'now' | 'after' | 'idle' {
  const child = children.get(key)
  if (!child) return 'idle'
  const at = new Date().toISOString()
  if (child.stdin?.writable && !resultIn.has(key)) {
    child.stdin.write(userLine(text + NUDGE_NOTE))
    if (!shown) note(key, { at, kind: 'you', text }) // shown: already in the feed (sent while it was queued)
  } else {
    const w = afterward.get(key)
    if (w) w.texts.push(text)
    else afterward.set(key, { texts: [text], then })
    ;((state.afterWords ??= {})[key] ??= []).push(text)
    save()
    note(key, { at, kind: 'event', text: "It's finishing up: your words go to it the moment it ends." })
  }
  bus.emit('change')
  bus.emit('exec')
  return afterward.has(key) ? 'after' : 'now'
}

/** Fresh work: no session of its own to continue yet (a reply or a resume has one, and stays on its provider). */
const fresh = (t: {
  provider?: ProviderId
  continuing?: boolean
  resumed?: boolean
  resume?: string
  replyTo?: string
  kind?: string
}) => !t.continuing && !t.resumed && !t.resume && !t.replyTo && !(t.kind && isFollowUp(t.kind as JobKind))
/**
 * Every run goes to the account the order picks now (providerFor), a reply as much as fresh work: the order you set is
 * the one that is used. May it start now: that account can take work.
 */
const canRun = (_t: Parameters<typeof fresh>[0], work: Work, repo?: string) => available(providerFor(work, repo))
/** What queued work waits for, when it can't start: the account the order picks, why, and until when. */
export function waitingOn(t: Parameters<typeof fresh>[0], work: Work, repo?: string) {
  // several machines: none that may have the repository can take it (machines.ts whyNowhere)
  const acct = t.provider ?? providerFor(work, repo)
  const nowhere = repo ? whyNowhere(repo, acct) : undefined
  if (nowhere) return { label: 'Machines', why: nowhere, until: undefined, signIn: signInFor(repo!, acct) }
  if (canRun(t, work, repo)) {
    const c = workCapped()
    return c ? { label: 'Machines', why: c, until: undefined } : undefined
  }
  const p = providerFor(work, repo),
    w = whyNot(p)
  return { label: accountOf(p).label, why: w?.why ?? 'busy', until: w?.until }
}
/**
 * Put work on the account the order picks now, when it is on another one. Fresh work just moves. Work that continues
 * a conversation is handed to a new session there with what the last one said (`handoff`): a session belongs to the
 * account it ran on. (Between two Claude Code accounts the orchestrator copies the conversation across instead, when it
 * gets there first: rebalance.)
 */
function settle(
  t: Parameters<typeof fresh>[0],
  work: Work,
  key: string,
  handoff?: (prev: ProviderId) => void,
  repo?: string,
) {
  const prev = t.provider ?? 'claude',
    p = providerFor(work, repo)
  if (p === prev || !available(p)) return
  const why = available(prev)
    ? `${accountOf(p).label} is ahead of it in the order`
    : `${accountOf(prev).label} can't run now (${whyNot(prev)?.why ?? 'its limit or budget'})`
  note(key, {
    at: new Date().toISOString(),
    kind: 'event',
    text: `${why}: ${accountOf(p).label} takes it${fresh(t) ? '' : ', in a new session handed what the last one said'}.`,
  })
  if (!fresh(t)) handoff?.(prev)
  if (p === 'claude') delete t.provider
  else t.provider = p
  // it moved, so it no longer waits for the window it was paused on: its start said "the plan's window has room again"
  // in the same second as "OpenAI takes it"
  delete (t as { pausedAt?: string }).pausedAt
}
/**
 * For a run on another account than the first: which one, and the connectors it lacks that the first has, so the agent
 * says "this account has no Sentry" instead of guessing at authorization, and works around it.
 */
function accountNote(p: ProviderId | undefined, key: string): string {
  if (!p || p === 'claude') return ''
  const missing = missingOn(p),
    label = accountOf(p).label
  // the connectors it lacks go apart from the sentence: the feed lists them under it, folded, instead of one long line
  note(key, {
    at: new Date().toISOString(),
    kind: 'event',
    text: `Runs on ${label}${missing.length ? `, without ${missing.length} connector${missing.length === 1 ? '' : 's'} the usual account has` : ''}.`,
    ...(missing.length && { names: missing }),
  })
  return (
    `\n\nThis run is on the ${label} account, not the usual one.` +
    (missing.length
      ? ` It has none of these connectors the usual account has: ${missing.join(', ')}. When the task needs one, say plainly that this account doesn't have it (not that it isn't authorized), do what you can without it, and list what to check once the usual account can run it.`
      : '')
  )
}

/** The note a new session gets when it takes over another's work: what that one last said, and to read the rest. */
const handoffNote = (prev: ProviderId, last?: string) =>
  `(Picking up from an earlier session on ${accountOf(prev).label}, which can't continue right now.` +
  (last?.trim() ? ` Its last message was:\n\n${last.trim().slice(0, 4000)}\n\n` : ' ') +
  'Read the current state (the PR, its threads, the ticket) before you act.)'

function start(pr: Pr, on?: string) {
  const cwd = config.repos[pr.repo]
  const job = pr.job!
  times.placed(pr.id, job.kind, times.since(job), on) // how long this start takes is kept (startTimes.ts)
  job.machine = on ?? fleet.machine // where its session lives now: a follow-up goes back there
  settle(
    job,
    pr.mine ? 'revise' : 'review',
    pr.id,
    (prev) => {
      // a new session: a follow-up carries the last words and its own; a review or revise starts its command again
      if (isFollowUp(job.kind)) job.prompt = `${handoffNote(prev, job.lastWords)}\n\n${job.prompt ?? ''}`
      Object.assign(job, { sessionId: randomUUID(), resumed: false, continuing: false, sessionCostBefore: 0 })
    },
    pr.repo,
  )
  // the messages that came while it gathered: one run reads them all (they are in the feed already)
  if (job.kind === 'reply' && !job.continuing && job.heldWords?.length) {
    job.prompt = `${job.prompt ?? ''}\n\nAnd then I added:\n${job.heldWords.join('\n\n')}`
    delete job.heldWords
  }
  delete job.gathering
  delete job.notBefore
  const ev = (to: JobState, cause: string, extra: Partial<Job> = {}) => {
    if (to === 'running' && cause !== 'continued') useFrom(pr.id)
    const cmd = job.kind === 'review' || job.kind === 'revise' ? slot(job.kind, job.as ?? 'developer') : undefined
    return transition('job', pr.id, job.queuedAt, job, to, cause, extra, {
      kind: job.kind,
      costUsd: job.costUsd,
      turns,
      refused: job.refused?.length,
      ...(ENDS.has(to) && usedBy(pr.id, cmd)),
    })
  }
  let turns: number | undefined
  let spoke = false // the agent said or did something this run: its conversation is on disk
  const startedAt = new Date().toISOString(),
    wasPaused = !!job.pausedAt
  ev('running', job.continuing ? 'continued' : 'started', {
    startedAt,
    endedAt: undefined,
    error: undefined,
    costUsd: undefined,
    refused: undefined,
    denials: [],
    pausedAt: undefined,
  })
  let asked = isFollowUp(job.kind)
    ? job.prompt!
    : fill(slot(job.kind as 'review' | 'revise', job.as ?? 'developer'), { number: pr.number, repo: pr.repo })
  // reviews read in Concierge (no crit, or you chose so): the findings go where crit keeps a review, so the page shows them
  if (!pr.mine) asked += REVIEW_NOTE
  if (reviewIn() === 'concierge' && !pr.mine) {
    job.critKey ??= ownReviewKey(pr)
    asked += noCrit(pr, job.critKey)
  }
  // every turn on your own PR, not only the first: a reply or a go resumed the session with no word of it, and the
  // agent planned "prepare Crit" and waited on a worktree for it with crit turned off
  else if (reviewIn() === 'concierge') asked += NO_CRIT_REVISE
  // how a change of its reaches the PR, said on every turn: it committed seven commits on a branch of its own, was told
  // pushing is Concierge's, and nothing had told it how Concierge finds them
  if (pr.mine)
    asked += `\n\n(${publishOn() && job.said && gateOn() ? ON_NOTE : "You never push this PR's branch and never post on GitHub: both are Concierge's Publish."} Whenever you commit a change for this PR, in the same turn mark it for Publish from the worktree that has the commit: \`git update-ref refs/concierge/fix/${pr.head} HEAD\`. Concierge takes the marked commits when your turn ends and Publish lands them. Then offer a publish step in your next moves.)`
  if (wasPaused)
    note(pr.id, {
      at: startedAt,
      kind: 'event',
      text: "The plan's window has room again: it continues where it left off.",
    })
  else if (job.continuing)
    note(pr.id, {
      at: startedAt,
      kind: 'event',
      text: `It continues where it left off${job.continued ? ` (restart ${job.continued} of ${MAX_CONTINUES})` : ''}.`,
    })
  else if (job.shown) note(pr.id, { at: startedAt, kind: 'event', text: 'Started.' })
  else {
    note(pr.id, { at: startedAt, kind: 'section', text: LABEL[job.kind] }, false) // the line below writes it
    append(
      logFile(pr.id),
      JSON.stringify({ type: 'review-deck', section: LABEL[job.kind], timestamp: startedAt }) + '\n',
    )
    if (job.said) note(pr.id, { at: startedAt, kind: 'you', text: job.said }) // your words, as you wrote them
  }
  save()
  bus.emit('change')
  bus.emit('started', pr.id, job)

  const go = () =>
    runAgent({
      key: pr.id,
      label: `${LABEL[job.kind]} #${pr.number}`,
      cwd,
      repo: pr.repo,
      provider: job.provider,
      on,
      // Post, Approve, Push & reply: your click started it, and is its right to publish (publish.ts)
      publish: job.kind === 'post' || job.kind === 'approve' || job.kind === 'publish',
      sideOnly: !!pr.mine && (pr.stack?.length ?? 0) > 1, // a stack is pushed together by Publish (side.ts stackNote)
      onSession: (id) => {
        if (job.sessionId !== id) {
          job.sessionId = id
          save()
        }
      },
      args: [
        ...(job.continuing
          ? ['-p', continuePrompt(asked, pr.id), '--resume', job.sessionId]
          : isFollowUp(job.kind)
            ? ['-p', asked, ...(job.resumed === false ? ['--session-id', job.sessionId] : ['--resume', job.sessionId])]
            : ['-p', asked, ...(job.resumed ? ['--resume', job.sessionId] : ['--session-id', job.sessionId])]),
        '--output-format',
        'stream-json',
        '--verbose',
        // a reply: capped for its route, and the mid-size model for a small edit (replyRoute.ts)
        ...(job.kind === 'reply' && job.route
          ? [
              '--max-budget-usd',
              String((job.resumed === false && !job.continuing ? 0 : (job.sessionCostBefore ?? 0)) + capOf(job.route)),
              ...(modelOf(job.route) && accountOf(job.provider ?? 'claude').kind === 'claude'
                ? ['--model', modelOf(job.route)!]
                : []),
            ]
          : // a run on a conversation of its own: what is left of today's budget (store.ts runCap), which was checked only
            // before a start. One that continues a conversation isn't capped here: the tools count the whole
            // conversation's cost, and a figure for "before" that is a little off would stop it as it starts
            !job.continuing && !job.resumed && !isFollowUp(job.kind)
            ? runCap()
            : []),
        '--allowedTools',
        ...config.agent.allowedTools,
        ...(pr.mine ? RUN_TESTS : []),
        // its goal: reach you (crit up with its findings or replies, and next steps for you), not stop on the way
        ...((job.kind === 'review' || job.kind === 'revise') && accountOf(job.provider ?? 'claude').kind === 'claude'
          ? ['--settings', handGoalSettings(job.kind, reviewIn() !== 'concierge')]
          : []),
        '--append-system-prompt',
        (reviewIn() === 'concierge'
          ? NO_CRIT_INSTRUCTIONS
          : { review: config.agent.review.instructions, revise: config.agent.revise.instructions })[
          pr.mine ? 'revise' : 'review'
        ] +
          linkNote({ pr }) +
          directionNote(pr) +
          normsNote(pr.repo) +
          (pr.mine ? stackNote(pr) + WATCH_NOTE : '') +
          WT_NOTE +
          DECIDE_NOTE +
          keptMethod('everyRun') +
          devlogs +
          skillsNote() +
          accountNote(job.provider, pr.id) +
          (pr.mine ? '' : UNTRUSTED_NOTE),
        ...devlogArgs(),
      ],
      untrusted: !pr.mine,
      onMessage: (m, line) => {
        if (m.type === 'assistant') spoke = true
        const port = line.match(CRIT_URL)?.[1]
        if (port && job.critPort !== Number(port)) {
          job.critPort = Number(port)
          save()
          bus.emit('change')
        }
      },
      onResult: (r) => {
        if (/budget/i.test(String(r.subtype ?? ''))) job.capped = true
        if (r.num_turns) job.continued = 0 // it got somewhere: the restarts before that no longer count as "in a row"
        // Claude reports a resumed session's running total, so this run cost the difference; Codex reports this run's own
        const total = r.provider ? (job.sessionCostBefore ?? 0) + (r.total_cost_usd ?? 0) : (r.total_cost_usd ?? 0)
        job.sessionCostUsd = total
        remember([pr.id], job.sessionId, total, job.provider)
        job.costUsd = Math.max(0, total - (job.sessionCostBefore ?? 0))
        job.tokens = tokensOf(r)
        job.denials = (r.permission_denials ?? []).map((d: any) => d.tool_name)
        job.refused = refusalsOf(r)
        if (r.is_error || refusedForLimit(String(r.result ?? ''))) job.error = short(r.result ?? r.subtype, 400)
        if (typeof r.result === 'string') r.result = expandResult(r.result) // the block is the answer (next.ts)
        if (String(r.result ?? '').trim() && !refusedForLimit(String(r.result))) {
          // a refusal is not the agent's answer: nothing to read next steps from
          ;({ summary: job.summary, next: job.next } = finalWords(String(r.result)))
          if (!pr.mine) job.next = reviewOnly(job.next)
          // the replies it drafted for your PR: held in the ledger, posted by Concierge (replies.ts), never by the run
          if (pr.mine) {
            const d = repliesIn(String(r.result)).filter((x) => x.pr === pr.number)
            if (d.length)
              recordReplies((state.replies ??= {}), pr.repo, d, undefined, (id) => state.prs[id]?.feedbackAt)
          }
          // kept on the PR too: the job's slot is taken by the next run (a reply, a re-run), whatever that one ends as
          if (job.summary) pr.lastSaid = { summary: job.summary, at: new Date().toISOString(), kind: job.kind }
          // the Intent and Understanding cards it wrote, from the code it read (routes/discussions.ts keeps them)
          const cards = cardsIn(String(r.result))
          if (cards) bus.emit('cards', `pr:${pr.id}`, cards)
          // its own word that nothing is left (an empty deck-next block), kept apart: next is trimmed later for other reasons
          job.leftNothing = job.next?.source === 'agent' && !job.next.steps.length
          // it saw what waited and found nothing to do: those comments, by id, aren't offered for another Fix on their own
          if (job.leftNothing && pr.mine) pr.settledIds = [...(pr.waitingIds ?? [])]
          // a task it was asked to hand to a ticket's own agent (HANDOVER <id>: brief): that ticket's run starts (index.ts)
          const hs = handoversIn(String(r.result), [])
          if (hs.length) bus.emit('pr-handovers', pr, hs)
          if (/DECISION:/i.test(String(r.result))) bus.emit('pr-decisions', pr, String(r.result))
          // what it left to watch (watch.ts): only a run on your own PR may set one, its check is a command Concierge runs
          const ws = pr.mine ? watchesIn(String(r.result)) : []
          if (ws.length) bus.emit('watches', pr.id, pr.repo, ws)
        }
      },
      onEnd: (e) => {
        turns = e.turns
        job.endedAt = new Date().toISOString()
        addSpend(job.costUsd ?? 0, job.provider, job.tokens)
        const told = (kind: 'error' | 'event', text: string) => note(pr.id, { at: job.endedAt!, kind, text })
        // why it was stopped, taken (and forgotten) once: left behind, a flag would explain away the next real failure
        const wasPaused = paused.delete(pr.id),
          moveTo = moving.get(pr.id)
        moving.delete(pr.id)
        if (e.cancelled) {
          // you stopped it: that is the whole story, whatever its exit says
          ev('cancelled', 'cancelled by you', { continuing: false })
          save()
          bus.emit('change')
          bus.emit('finished', pr.id, job)
          pump()
          return
        }
        if (redirected.delete(pr.id) && !e.resulted) {
          // started at once as a small edit, and sorted as real work a moment later: the large model takes it. It goes on
          // in its conversation when that is on disk (it was there before, or the agent already spoke); one stopped before
          // its first word in a conversation of its own starts that conversation again, with the same words
          const kept = spoke || job.resumed !== false
          ev('queued', 'redirected', {
            continuing: kept,
            route: 'change',
            escalated: true,
            capped: false,
            error: undefined,
            ...(!kept && { sessionId: randomUUID() }),
          })
          told(
            'event',
            'More than a quick edit: the large model takes it' + (kept ? ', in the same conversation.' : '.'),
          )
          save()
          bus.emit('change')
          pump()
          return
        }
        if (moveTo && !e.resulted) {
          // stopped to move to the account that leads now (one that finished first has nothing to move): it continues there, same conversation
          const to = moveTo
          if (to === 'claude') delete job.provider
          else job.provider = to
          ev('queued', 'moved', {
            continuing: true,
            error: undefined,
            sessionCostBefore: e.resulted ? job.sessionCostUsd : job.sessionCostBefore,
          })
          told('event', `Moved to ${accountOf(to).label}: it continues the same conversation there.`)
          save()
          bus.emit('change')
          pump()
          return
        }
        if (e.hung && !e.resulted) job.error = HUNG
        const why = whyEnded(job.error, e.stderr, e.why) // how it ended, as a code (outcome.ts): what follows goes by it
        if (why === 'no-room') {
          // it never started: placed again at once, on a machine that has room (that one is known to be full now), nothing counted against it
          ev('queued', 'no room', { error: undefined })
          save()
          bus.emit('change')
          pump()
          return
        }
        if (why === 'network' && (job.continued ?? 0) < MAX_CONTINUES) {
          const wait = retryDelay(job.continued ?? 0)
          ev('queued', 'network', {
            continuing: true,
            continued: (job.continued ?? 0) + 1,
            error: undefined,
            notBefore: later(wait),
            sessionCostBefore: e.resulted ? job.sessionCostUsd : job.sessionCostBefore,
          })
          told('event', netNote(wait))
          save()
          bus.emit('change')
          return
        }
        if (why === 'shut-out') {
          // refused because its account can't be paid or signed in: back in the queue, where it goes to the next account in
          // the order (a follow-up in a new session handed what the last one said, at its start)
          if (fresh({ kind: job.kind })) startOver(job, pr.id)
          else
            note(pr.id, {
              at: job.endedAt!,
              kind: 'event',
              text: `${accountOf(job.provider ?? 'claude').label} refused it (${short(job.error!, 120)}): it goes to the next account in the order.`,
            })
          ev('queued', 'provider unavailable', { continuing: false, error: undefined })
          save()
          bus.emit('change')
          pump()
          return
        }
        if (pausedBy(wasPaused, e, job.error, job.provider)) {
          // what this part cost is counted now, so the next part counts from here
          ev('queued', 'plan limit', {
            continuing: true,
            pausedAt: job.endedAt,
            error: undefined,
            sessionCostBefore: e.resulted ? job.sessionCostUsd : job.sessionCostBefore,
          })
          told('event', pausedNote(job.provider))
          save()
          bus.emit('change')
          pump()
          return
        }
        if (
          !e.resulted &&
          whyEnded(undefined, e.stderr) === 'session-gone' &&
          (job.resumed || job.continuing || isFollowUp(job.kind))
        ) {
          delete state.sessions[pr.id]
          // a review/revise just starts over in a new session (a restart may have stopped it before its session was
          // saved); a follow-up needs the old one, so say so
          if (!isFollowUp(job.kind)) {
            ev('queued', 'session gone', {
              sessionId: randomUUID(),
              resumed: false,
              continuing: false,
              sessionCostBefore: 0,
              error: undefined,
            })
            told('event', 'Its agent session is gone (Claude cleaned it up): starting over in a new one.')
          } else if (job.resumed !== false) {
            // a follow-up whose conversation isn't on this machine (cleaned up, or kept on the machine that ran it before):
            // a new one, handed what the agent last said, instead of a failure you have to re-run
            const last = job.lastWords ?? pr.lastSaid?.summary
            job.prompt = `(Your earlier conversation on this PR isn't available any more, so this is a new one.${last ? ` What you said last:\n\n${last.trim().slice(0, 4000)}\n\n` : ' '}Read the current state (the PR, its threads, the ticket) before you act.)\n\n${job.prompt ?? ''}`
            ev('queued', 'session gone', {
              sessionId: randomUUID(),
              resumed: false,
              continuing: false,
              sessionCostBefore: 0,
              error: undefined,
            })
            told('event', 'Its earlier conversation is gone: it starts a new one, handed what the agent said last.')
          } else {
            job.error = 'The agent session is gone (Claude cleaned it up). Re-run to start a new one.'
            ev('failed', 'session gone', { continuing: false })
            told('error', job.error)
          }
          save()
          bus.emit('change')
          pump()
          return
        }
        // a small edit that turned out bigger: once, on the large model, continuing the same conversation
        if (job.kind === 'reply' && job.route === 'edit' && !job.escalated && (job.capped || job.error) && !e.signal) {
          ev('queued', 'escalated', {
            continuing: true,
            route: 'change',
            escalated: true,
            capped: false,
            error: undefined,
            sessionCostBefore: e.resulted ? job.sessionCostUsd : job.sessionCostBefore,
          })
          told('event', 'More than a quick edit: it continues on the large model, in the same conversation.')
          save()
          bus.emit('change')
          pump()
          return
        }
        if (job.capped)
          job.error = `Stopped at its $${capOf(job.route ?? 'change')} limit for one reply, to keep costs down. Reply "continue" to let it go on.`
        job.continuing = false
        if (e.signal && !e.resulted) {
          // killed without a word (you stopping it was handled above): out of memory, or stopped from outside. A failure
          // you are told about, not a cancel that reads as if nothing went wrong
          job.error ??= `The agent was killed (${e.signal}) before it finished: the machine ran out of memory, or something outside stopped it. Run it again.`
          ev('failed', `killed (${e.signal})`)
          told('error', job.error)
        } else if ((e.code === 0 || e.resulted) && !job.error && e.turns === 0) {
          // the agent ended without doing anything (a review as much as a reply): say so instead of "done"
          job.error = isFollowUp(job.kind)
            ? 'The agent session ended without acting, so nothing was posted. Try again.'
            : 'The agent ended without doing anything, so nothing was reviewed. Run it again.'
          ev('failed', 'ended without acting')
          told('error', job.error)
        } else if ((e.code === 0 || e.resulted) && !job.error) {
          ev('done', 'result', isFollowUp(job.kind) ? {} : { reviewDone: true })
        } else if ((brokenCli(e.stderr) || brokenCli(job.error)) && e.turns === 0 && mayHeal(pr.id)) {
          // the CLI itself couldn't start: repaired where it ran, and this goes again (Stop meanwhile ends it: cancel())
          const where = cliWhere(job.machine)
          told(
            'event',
            `The claude CLI on ${where} can't start (its native binary is missing). Concierge is repairing it, then runs this again.`,
          )
          save()
          bus.emit('change')
          void repairCli(job.machine)
            .catch((err: Error): Repaired => ({ ok: false, error: err.message }))
            .then((r) => {
              if (pr.job !== job || job.state !== 'running') return
              if (r.ok) {
                ev('queued', 'cli repaired', { error: undefined })
                told('event', `Repaired (${r.how}). Running it again.`)
              } else {
                job.error = cliBroken(where, r.error)
                ev('failed', 'cli broken')
                told('error', job.error)
              }
              save()
              bus.emit('change')
              if (!r.ok) bus.emit('finished', pr.id, job)
              pump()
            })
          return
        } else {
          job.error ??= brokenCli(e.stderr)
            ? cliBroken(cliWhere(job.machine))
            : short(e.stderr, 400) || `claude exited with code ${e.code}`
          ev('failed', e.resulted ? 'error result' : `exit ${e.code}`)
          told('error', job.error)
        }
        save()
        bus.emit('change')
        bus.emit('finished', pr.id, job)
        pump()
      },
      onError: (e) => {
        job.error = e.message
      },
    })
  if (job.kind !== 'reply' || job.continuing || job.route) return void go()
  // a long conversation gone cold costs its whole length again on every turn: a short one from its last report instead
  const shorten = () => {
    if (job.resumed === false || keepSession(job)) return
    asked = job.prompt = `${brief(pr, job)}\n\n${job.prompt ?? ''}`
    Object.assign(job, { sessionId: randomUUID(), resumed: false, sessionCostBefore: 0 })
    note(pr.id, {
      at: new Date().toISOString(),
      kind: 'event',
      text: 'A fresh, short conversation from its last report (the earlier one was long).',
    })
  }
  const said = job.prompt ?? job.said ?? ''
  const sort = () =>
    routeReply(pr, said, job).then((r) => {
      if (r.costUsd) addSpend(r.costUsd, providerFor('small', pr.repo))
      return r
    })
  // a new reply whose words say where it goes starts at once (replyRoute.ts likelyRoute): real work on the large model
  // with nothing sorted at all, a small edit with the small model sorting it beside the agent, which is stopped and
  // sent on to the large model only when that reads it as real work
  const likely = likelyRoute(said)
  if (likely === 'edit' || likely === 'change') {
    job.route = likely
    shorten()
    save()
    go()
    if (likely === 'edit')
      void sort().then((r) => {
        // still this run, still before its result: a run that already answered is left to finish
        if (
          r.route !== 'change' ||
          pr.job !== job ||
          job.state !== 'running' ||
          job.startedAt !== startedAt ||
          job.route !== 'edit' ||
          !children.has(pr.id) ||
          resultIn.has(pr.id)
        )
          return
        redirected.add(pr.id)
        children.get(pr.id)?.kill('SIGTERM')
      })
    return
  }
  // one that only asks, or whose words don't say: sorted (and answered, when the last report already answers it) before any agent starts
  void sort().then((r) => {
    if (job.state !== 'running') return // stopped while it was being sorted
    job.route = r.route
    if (r.answer) {
      const at = new Date().toISOString()
      Object.assign(job, { summary: r.answer, costUsd: r.costUsd, endedAt: at })
      pr.lastSaid = { summary: r.answer, at, kind: job.kind }
      note(pr.id, { at, kind: 'text', text: r.answer })
      note(pr.id, { at, kind: 'event', text: 'Answered from its last report: no agent needed.' })
      ev('done', 'answered')
      times.ended(pr.id, 'answered', true)
      save()
      bus.emit('change')
      bus.emit('finished', pr.id, job)
      pump()
      return
    }
    shorten()
    save()
    go()
  })
}

export const running = () => children.size
export function stopAll() {
  for (const c of children.values()) c.kill('SIGTERM')
}

/**
 * The server is going down (a deploy): stop every agent without waiting, and leave each run the way the next start
 * should find it. One still working stays running, so the next start continues its session (store.ts picks it up);
 * one whose result is already in was only waiting on a background task, so it is done.
 */
/**
 * Runs the last server marked done while it was stopping: what follows a finish (the alert, a prep handing over to its
 * tickets, a stack's submit, a handover) never happened, because nothing was left to do it. Said again now, once.
 */
export function followUnfollowed() {
  for (const pr of Object.values(state.prs))
    if (pr.job?.unfollowed) {
      delete pr.job.unfollowed
      bus.emit('finished', pr.id, pr.job)
    }
  for (const r of Object.values(state.execs))
    if (r.unfollowed) {
      delete r.unfollowed
      bus.emit('exec-finished', r)
    }
  save()
}
export function shutdown() {
  stopping = true
  const now = new Date().toISOString()
  eventsSync() // what's recorded from here on is written at once: the process won't be around to finish a queue
  for (const pr of Object.values(state.prs))
    if (pr.job?.state === 'running' && resultIn.has(pr.id)) {
      transition(
        'job',
        pr.id,
        pr.job.queuedAt,
        pr.job,
        'done',
        'result (server stopping)',
        { endedAt: now, continuing: false, unfollowed: true, ...(isFollowUp(pr.job.kind) ? {} : { reviewDone: true }) },
        { kind: pr.job.kind, costUsd: pr.job.costUsd, refused: pr.job.refused?.length },
      )
      if (pr.job.costUsd) addSpend(pr.job.costUsd, pr.job.provider, pr.job.tokens)
    }
  for (const r of Object.values(state.execs))
    if (r.state === 'running' && resultIn.has(runKey(r))) {
      transition(
        'exec',
        r.ids.join(' → '),
        r.id,
        r,
        'done',
        'result (server stopping)',
        { phase: 'done', endedAt: now, continuing: false, unfollowed: true },
        { kind: r.label ?? 'exec', costUsd: r.costUsd, refused: r.refused?.length },
      )
      if (r.costUsd) addSpend(r.costUsd, r.provider, r.tokens)
    }
  // stopped by a deploy, not dying on its own: the next start continues it without counting it toward the limit
  for (const pr of Object.values(state.prs)) if (pr.job?.state === 'running') pr.job.deployStop = true
  for (const r of Object.values(state.execs)) if (r.state === 'running') r.deployStop = true
  stopAll()
}

/** After shutdown(): the agents gone (their close handlers write each one's last line) and every log line on disk. */
export async function drained(ms = 5000) {
  const end = Date.now() + ms // Docker allows 10s after its SIGTERM before it kills the container
  while (children.size && Date.now() < end) await new Promise((r) => setTimeout(r, 100))
  await Promise.race([
    Promise.allSettled([...queues.values(), eventsWritten()]),
    new Promise((r) => setTimeout(r, Math.max(0, end - Date.now()))),
  ])
}

// --- exec runs: ship Linear tickets with the configured command (e.g. /my-exec) ---------------

const runKey = (r: ExecRun) => `exec:${r.id}`
/** Where the exec command keeps a repo's ticket worktrees: <clones>/worktrees/<repo name>. */
const execWorktrees = (repo: string) => join(dirname(config.repos[repo]), 'worktrees', repo.split('/').pop()!)
/** Is any of these tickets already queued or running? */
// the tickets of runs queued or running, from one pass over the runs, kept until a run changes state (a new run is
// queued through a state change too):
// the board asks for each of its tickets on every rebuild (profiled: a pass over every run per ticket)
let busyIds: { epoch: number; at: number; ids: Set<string> } | undefined
export const ticketBusy = (id: string) => {
  if (!busyIds || busyIds.epoch !== stateEpoch || Date.now() - busyIds.at > 2000) {
    busyIds = {
      epoch: stateEpoch,
      at: Date.now(),
      ids: new Set(
        Object.values(state.execs)
          .filter((r) => r.state === 'queued' || r.state === 'running')
          .flatMap((r) => r.ids),
      ),
    }
  }
  return busyIds.ids.has(id)
}

export function enqueueExec(
  ids: string[],
  repo: string,
  auto = false,
  action?: {
    label?: string
    prompt?: string
    resume?: string
    costBefore?: number
    allowedTools?: string[]
    said?: string
    batch?: string
    role?: ExecRun['role']
    brief?: string
    byYou?: boolean
    publish?: boolean
  },
): ExecRun | undefined {
  if (
    !ids.length ||
    ids.some(ticketBusy) ||
    !config.repos[repo] ||
    (!config.exec.command && !action && !ids.every((id) => issueOf(id)))
  )
    return undefined
  // continue the first ticket's session; an explicit resume (a reply to a run) wins
  // a reply stays with its run's provider; fresh work goes to the one set for Exec, continuing its session if it has one there
  const provider = action?.resume
    ? (Object.values(state.execs).find((r) => r.sessionId === action.resume)?.provider ?? 'claude')
    : providerFor('exec', repo)
  const was = action?.resume ? undefined : sessionOf(ids[0]),
    own = sameProvider(was, provider) ? was : undefined
  const as = currentRole()
  const run: ExecRun = {
    ...(as !== 'developer' && { as }),
    id: runId(),
    ids,
    repo,
    sessionId: action?.resume ?? own?.id ?? randomUUID(),
    state: 'queued',
    auto,
    ...action,
    ...(provider !== 'claude' && { provider }),
    ...(action?.resume && { replyTo: action.resume }), // a reply: its session is the point, never swapped for a new one
    ...(own && { resume: own.id, costBefore: own.total }),
    queuedAt: new Date().toISOString(),
    phases: {},
    outcomes: {},
    prs: [],
    stack: [],
  }
  state.execs[run.id] = run
  transition(
    'exec',
    ids.join(' → '),
    run.id,
    run,
    'queued',
    action?.said ? 'you asked' : auto ? 'auto' : 'queued',
    {},
    { kind: run.label ?? 'exec' },
  )
  if (run.said) {
    // in the conversation now, not once it starts
    note(`exec:${run.id}`, {
      at: run.queuedAt,
      kind: 'section',
      text: run.label ? `${run.label} · ${run.ids.join(' → ')}` : `Ship ${run.ids.join(' → ')}`,
    })
    note(`exec:${run.id}`, { at: run.queuedAt, kind: 'you', text: run.said })
    run.shown = true
  }
  // fresh work on a ticket is planned (its skills and setup, router.ts) beside its start, never before it: the run
  // starts at once, and a plan that comes in after its instructions were written is told to it between its steps
  // (planBeside). Only a tool that takes no words mid-run (Codex, Copilot) still waits for its plan, a minute at most
  if (planner && !action?.resume && !action?.prompt) {
    if (isClaudeCode(provider)) {
      planning.add(run.id)
      void planner(run)
        .catch(() => {})
        .finally(() => planBeside(run))
    } else {
      run.planning = true
      const done = () => {
        if (!run.planning) return
        run.planning = false
        save()
        bus.emit('exec')
        pump()
      }
      setTimeout(done, 60_000).unref() // a plan that takes too long: it starts without one
      void planner(run)
        .catch(() => {})
        .finally(done)
    }
  }
  save()
  bus.emit('exec')
  pump()
  return run
}
/** Plans a fresh ticket run (set by the server, which has the tickets). */
let planner: ((run: ExecRun) => Promise<void>) | undefined
export const planRunsWith = (f: (run: ExecRun) => Promise<void>) => {
  planner = f
}
// the runs being planned beside their start, and those of them whose instructions were written before the plan was in:
// the plan is theirs to be told
const planning = new Set<string>(),
  unplanned = new Set<string>()
/** A run's plan is in (or there is none). One that started without it is told now, between its steps; one still in the queue gets it with its instructions. */
function planBeside(run: ExecRun) {
  const key = runKey(run),
    child = children.get(key),
    late = unplanned.delete(run.id)
  planning.delete(run.id)
  save()
  bus.emit('exec')
  if (!late || !run.plan || run.state !== 'running' || !child?.stdin?.writable || resultIn.has(key)) return
  const text = planNote(run.plan).trim()
  if (text) child.stdin.write(userLine(`(From Concierge, while you work; nothing was stopped.) ${text}`))
}

// The person's dev servers' recent output, kept by bin/devlog on their machine and synced here: listed for every run,
// and readable to it, so an agent reads what their server said instead of guessing. Re-read every minute, off the thread.
const DEVLOGS = join(STATE_DIR, 'devlogs')
let devlogs = ''
async function readDevlogs() {
  const found: string[] = []
  for (const m of await readdir(DEVLOGS).catch(() => [] as string[])) {
    for (const f of await readdir(join(DEVLOGS, m)).catch(() => [] as string[])) {
      const st = await stat(join(DEVLOGS, m, f)).catch(() => undefined)
      if (st?.isFile())
        found.push(
          `- ${join(DEVLOGS, m, f)}: ${f.replace(/\.log$/, '')} on ${m}, last written ${Math.max(0, Math.round((Date.now() - st.mtimeMs) / 60_000))} min ago`,
        )
    }
  }
  devlogs = found.length
    ? `\n\nTheir local servers' recent output, newest at the end (timestamped), kept on their machine by devlog. When it matters what a server of theirs did, read it first:\n${found.join('\n')}`
    : ''
}
void readDevlogs()
every('devlogs', () => readDevlogs(), 60_000)
const devlogArgs = () => (devlogs ? ['--add-dir', DEVLOGS] : [])

/**
 * Put a run that stopped without finishing (failed, killed by restarts, cancelled) back in the queue: the same run, so a
 * prep still hands over to its tickets and a batch still submits. One that had started continues its own session
 * (sending its command again could re-post or re-push what it already did); one that never started starts as it was.
 */
export function runAgain(key: string): string | undefined {
  const again = {
    continued: 0,
    error: undefined,
    alerted: undefined,
    endedAt: undefined,
    pausedAt: undefined,
    notBefore: undefined,
    planning: undefined,
  }
  if (key.startsWith('exec:')) {
    const r = state.execs[key.slice(5)]
    if (!r || !STOPPED.has(r.state)) return 'That run is not stopped'
    if (r.ids.some(ticketBusy)) return `${r.ids.find(ticketBusy)} already has a run going`
    // its conversation is gone for good (that is why it failed): continuing it would fail the same way, so it starts a new one
    const lost = GONE_SAID.test(r.error ?? '')
    transition(
      'exec',
      r.ids.join(' → '),
      r.id,
      r,
      'queued',
      'you ran it again',
      {
        ...again,
        continuing: !lost && !!r.startedAt,
        ...(lost && { sessionId: randomUUID(), resume: undefined, replyTo: undefined, costBefore: 0 }),
      },
      { kind: r.label ?? 'exec' },
    )
    note(key, { at: new Date().toISOString(), kind: 'event', text: 'You ran it again.' })
    times.requeued(key)
    save()
    bus.emit('exec')
    pump()
    return
  }
  const pr = state.prs[key],
    job = pr?.job
  if (!pr || !job || !STOPPED.has(job.state)) return 'That run is not stopped'
  const lost = GONE_SAID.test(job.error ?? '')
  // its conversation is gone: the new one is handed what the agent said last, so a reply still lands in context
  if (lost && isFollowUp(job.kind)) {
    const last = job.lastWords ?? pr.lastSaid?.summary
    job.prompt = `(Your earlier conversation on this PR isn't available any more, so this is a new one.${last ? ` What you said last:\n\n${last.trim().slice(0, 4000)}\n\n` : ' '}Read the current state (the PR, its threads, the ticket) before you act.)\n\n${job.prompt ?? ''}`
  }
  transition(
    'job',
    pr.id,
    job.queuedAt,
    job,
    'queued',
    'you ran it again',
    {
      ...again,
      continuing: !lost && !!job.startedAt,
      ...(lost && { sessionId: randomUUID(), resumed: false, sessionCostBefore: 0 }),
    },
    { kind: job.kind },
  )
  note(pr.id, { at: new Date().toISOString(), kind: 'event', text: 'You ran it again.' })
  times.requeued(pr.id)
  save()
  bus.emit('change')
  pump()
}
export const STOPPED = new Set<string>(['failed', 'interrupted', 'cancelled'])
const GONE_SAID = /no agent session any ?more|session (is )?gone/i // the error a run is left with when its conversation was cleaned up

export function cancelExec(id: string) {
  const run = state.execs[id]
  if (!run) return
  // (as cancel above: a run marked running with no process here is ended by the stop)
  if (run.state === 'queued' || (run.state === 'running' && !children.has(runKey(run))))
    transition(
      'exec',
      run.ids.join(' → '),
      run.id,
      run,
      'cancelled',
      'cancelled by you',
      run.state === 'running' ? { endedAt: new Date().toISOString() } : {},
      { kind: run.label ?? 'exec' },
    )
  if (children.has(runKey(run))) cancelled.add(runKey(run))
  children.get(runKey(run))?.kill('SIGTERM')
  save()
  bus.emit('exec')
}

// work for another ticket gets that ticket's own run, so its progress shows there and not on this one
const handoverNote = (ids: string[]) => `

Where a build goes: one Work is one linear stack on GitHub, never a tree. Its ADR PRs first, in their order, then the
builds, each new PR on top of the stack's current top (the last PR in it), never on the default branch and never beside
a PR that already sits on the same base. Two tickets with an ADR each, already stacked ADR → ADR: the first build goes on
the second ADR, the next build on that build. Then link the whole line on GitHub (gh stack link <every PR, bottom first>)
so it shows as one stack. A PR you find beside the line (based on an ADR another PR also sits on) is restacked onto the
top (rebase, push with --force-with-lease, retarget its base) and linked. Don't ask which base: the top is the base.
A pre-push check that fails in code your change doesn't touch (it fails on the base too) is not a reason to stop: fix
it in a commit of its own when it's small, else end with directions past it (the push as a publish step, a handover
to fix the base). Never stop at "say so and I'll do it".
A build that needs another part of the Work (its schema, its module) is never failed for it: build on your own ADR
anyway, bringing that part in. When its build branch is pushed (see where the parts stand), base on it or merge it in
and go on. While it is still being made, do what doesn't need it, then end with directions: a watch step until its branch
is pushed ({"act":"watch","check":"git ls-remote --exit-code origin <its branch>"}), then the agent step that builds on
it. An approved ADR PR is a fine base to build on; say which parts the stack holds, in order.

This run is for ${ids.join(', ')}. When you are asked (or about to) build, fix or ship work that belongs to another
ticket, one with its own id (a follow-up you filed, one the person names, "stack it now"), don't do that work here.
Finish what belongs to ${ids.join(', ')}, then end your final message with one line per such ticket:
HANDOVER <ID>: <what to do there, with everything a fresh agent needs: the decisions made, the branch or PR to build on, the order>
and stop. Concierge assigns that ticket to the person and starts its own run with your brief. Only for work wanted now:
what they said to do later stays a note on the ticket.
Scope moves count too, and they are often said in passing, mid-sentence: "part of AI-12", "this belongs to <link>",
"keep this ticket only about X". Read every ticket id or Linear link in the message as a possible move: the part it
points at (a comment, a requirement, a case) leaves ${ids.join(', ')}. Hand it over as above, with that part spelled out,
take it out of this ticket's scope, and say in your reply what moved where. Unsure whether they meant a move? Ask in
one line; never decide that nothing moves.
A run that leaves commits for ${ids.join(', ')} that are not pushed, or pushed with no PR (you were told not to push yet,
or stopped before it), ends with \`<ID> <branch> <sha> ready\` for it, also after refining: never "refined" alone, or
nobody sees there is work to open a PR for.`

/** What opens a reply sent on in a new conversation, because the one it answered is gone (runner.ts, session gone). */
export const goneNote = (ids: string[], last?: string) =>
  `(Your earlier conversation on ${ids.join(', ')} isn't available any more, so this is a new one.` +
  (last?.trim() ? ` What you said last:\n\n${last.trim().slice(0, 4000)}\n\n` : ' ') +
  'Read the current state (the ticket, its branch and worktree, its PRs) before you act.)\n\n'

function startExec(run: ExecRun, on?: string) {
  const key = runKey(run)
  times.placed(key, run.role ? `exec-${run.role}` : 'exec', times.since(run), on)
  settle(
    run,
    'exec',
    key,
    (prev) => {
      const before = Object.values(state.execs).find(
        (r) => r.id !== run.id && r.sessionId === (run.replyTo ?? run.resume),
      )
      if (run.prompt) run.prompt = `${handoffNote(prev, before?.summary)}\n\n${run.prompt}`
      Object.assign(run, { sessionId: randomUUID(), continuing: false, costBefore: 0 })
      delete run.resume
      delete run.replyTo
    },
    run.repo,
  )
  const now = new Date().toISOString(),
    wasPaused = !!run.pausedAt
  let turns: number | undefined
  let cards: Cards | undefined // what its answer wrote for the ticket's two cards (next.ts cardsIn)
  const ev = (to: JobState, cause: string, extra: Partial<ExecRun> = {}) => {
    if (to === 'running' && cause !== 'continued') useFrom(key)
    return transition('exec', run.ids.join(' → '), run.id, run, to, cause, extra, {
      kind: run.label ?? 'exec',
      costUsd: run.costUsd,
      turns,
      refused: run.refused?.length,
      ...(ENDS.has(to) && usedBy(key, config.exec.command)),
    })
  }
  // a continued run keeps its start, so its chapter stays where it was in the ticket's timeline
  ev('running', run.continuing ? 'continued' : 'started', {
    startedAt: run.continuing && run.startedAt ? run.startedAt : now,
    endedAt: undefined,
    error: undefined,
    costUsd: undefined,
    denials: [],
    refused: undefined,
    pausedAt: undefined,
  })
  if (wasPaused)
    note(key, { at: now, kind: 'event', text: "The plan's window has room again: it continues where it left off." })
  else if (run.continuing)
    note(key, {
      at: now,
      kind: 'event',
      text: `It continues where it left off${run.continued ? ` (restart ${run.continued} of ${MAX_CONTINUES})` : ''}.`,
    })
  else if (run.shown && !run.opened) note(key, { at: run.startedAt!, kind: 'event', text: 'Started.' })
  else if (!run.opened) {
    note(key, {
      at: run.startedAt!,
      kind: 'section',
      text: run.label ? `${run.label} · ${run.ids.join(' → ')}` : `Ship ${run.ids.join(' → ')}`,
    })
    if (run.said) note(key, { at: run.startedAt!, kind: 'you', text: run.said })
  } else note(key, { at: run.startedAt!, kind: 'event', text: 'The database is connected; starting.' })
  bus.emit('exec-started', run)
  save()
  bus.emit('exec')

  // a fresh run's direction (your note when you picked the tickets) rides along with the command
  // an issue isn't the exec command's (it reads Linear): it ships the plain way
  const cmd = slot('exec', run.as ?? 'developer'),
    issues = run.ids.every((id) => issueOf(id))
  const asked =
    (run.prompt ??
      (issues ? shipIssuesPrompt(run.ids) : execCommand(cmd, run.ids)) +
        (run.said ? `\n\nMy direction for these tickets, follow it: ${run.said}` : '') +
        (run.brief ?? '')) + issueNote(run.ids)
  let last = 0
  const checking = new Set<string>()
  const changed = () => {
    if (Date.now() - last > 400) {
      last = Date.now()
      bus.emit('exec')
    }
  }
  // said: the agent's own words. What a tool printed (a file it read, a log) is looked at for its PRs only: a HANDOVER
  // line, a deck-watch block or a DECISION in a file is not the agent handing over, watching or deciding
  const read = (text: string, final = false, said = true) => {
    Object.assign(run.outcomes, outcomesIn(text))
    // a stack run's word on each of its PRs goes into that PR's own state, and its history says so (CLAUDE.md "One
    // state per PR")
    if (run.role === 'stack')
      for (const s of prStatesIn(text)) {
        const p = state.prs[`${run.repo}#${s.n}`]
        if (!p || (p.byStack?.run === run.id && p.byStack.state === s.state && p.byStack.sha === s.sha)) continue
        p.byStack = { run: run.id, at: new Date().toISOString(), head: p.headSha, ...s }
        const what = {
          working: 'is working on it',
          marked: `marked its fixes for Publish (${s.sha ?? 'committed'})`,
          checked: `checked its fixes${s.sha ? ` (${s.sha})` : ''}: they hold`,
          'check-failed': `found its fixes don't hold yet: ${s.note ?? ''}`,
          clean: 'found nothing to change in it',
          yours: `needs you on it: ${s.note ?? ''}`,
        }[s.state]
        note(`pr:${p.id}`, { at: p.byStack.at, kind: 'event', text: `The stack's agent ${what}` })
        bus.emit('change')
      }
    // the replies it drafted: Concierge posts them after Publish (replies.ts)
    // from its final message only: a block in a message on the way, or in a file it read, is not what it drafted
    if (run.role === 'stack' && final) {
      const d = repliesIn(text)
      if (d.length && recordReplies((state.replies ??= {}), run.repo, d, run.id, (pr) => state.prs[pr]?.feedbackAt)) {
        save()
        bus.emit('change')
      }
      // a comment it said needs no reply stops waiting on you, as Nothing to answer would (by id: a new one counts again)
      for (const n of new Set(d.filter((x) => x.skip).map((x) => x.pr))) {
        const p = state.prs[`${run.repo}#${n}`],
          ids = skippedOf(
            p?.waitingRefs ?? [],
            d.filter((x) => x.pr === n),
          )
        if (ids.length) {
          markNotWaiting(ids)
          note(`pr:${p!.id}`, {
            at: new Date().toISOString(),
            kind: 'event',
            text: `The stack's agent said ${ids.length === 1 ? 'a comment needs' : `${ids.length} comments need`} no reply`,
          })
          void refreshOne(p!.id).catch(() => {})
          bus.emit('change')
        }
      }
    }
    // a linked PR is the run's only when GitHub says so (runOwns): a run cites other PRs while it investigates
    for (const p of prLinksIn(text))
      if (!run.prs.some((x) => x.url === p.url) && !checking.has(p.url)) {
        checking.add(p.url)
        void runOwns(run, p).then((own) => {
          if (own && !run.prs.some((x) => x.url === p.url)) {
            run.prs.push(p)
            save()
            bus.emit('exec')
          }
        })
      }
    for (const l of stackLinesIn(text)) if (!run.stack.includes(l)) run.stack.push(l)
    // a stack's run drives every PR of it (the prompt keeps PR work its own); what it hands over is new work you asked
    // for, started only once every PR is worked (index.ts: not while the stack ended early)
    if (said)
      for (const h of handoversIn(text, run.ids))
        run.handovers = [...(run.handovers ?? []).filter((x) => x.id !== h.id), h]
    if (said) {
      const ws = watchesIn(text)
      if (ws.length) bus.emit('watches', key, run.repo, ws)
    } // what it left to watch (watch.ts)
    // its DECISION lines go into its tickets' plan's PRD (index.ts)
    if (said && /DECISION:/i.test(text)) bus.emit('decisions', run.ids, text, `${run.ids.join(', ')} run`)
  }
  run.machine = on ?? fleet.machine
  if (on) note(key, { at: new Date().toISOString(), kind: 'event', text: `Runs on ${on}.` })
  if (planning.has(run.id) && !run.plan) unplanned.add(run.id) // its plan, when it comes after this, is told to it (planBeside)
  runAgent({
    key,
    label: `${run.label ?? 'Ship'} ${run.ids.join(' → ')}`,
    cwd: config.repos[run.repo],
    repo: run.repo,
    on,
    sideOnly: run.role === 'stack',
    publish: run.publish,
    onNote: !!run.byYou,
    provider: run.provider,
    onSession: (id) => {
      if (run.sessionId !== id) {
        run.sessionId = id
        save()
      }
    },
    args: [
      ...(run.continuing
        ? ['-p', continuePrompt(asked, key), '--resume', run.sessionId]
        : ['-p', asked, ...(run.resume ? ['--resume', run.resume] : ['--session-id', run.sessionId])]),
      '--output-format',
      'stream-json',
      '--verbose',
      ...(!run.continuing && !run.resume ? runCap() : []),
      '--allowedTools',
      ...(run.allowedTools ?? config.exec.allowedTools),
      // the exec command keeps its worktrees next to the repo (<clones>/worktrees/<repo>/<ticket>): outside the working
      // directory, so without this every read in the agent's own worktree is refused
      ...(existsSync(execWorktrees(run.repo)) ? ['--add-dir', execWorktrees(run.repo)] : []),
      // its goal: keep going until every ticket has its outcome, or it needs you (claude only: the others have no hooks)
      ...(accountOf(run.provider ?? 'claude').kind === 'claude' ? ['--settings', goalSettings(run.ids, run.role)] : []),
      '--append-system-prompt',
      linkNote({ ticketIds: run.ids }) +
        WATCH_NOTE +
        WT_NOTE +
        handoverNote(run.ids) +
        (run.ids.length > 1 && !run.role ? MULTI_NOTE : '') +
        DECIDE_NOTE +
        keptMethod('everyRun') +
        devlogs +
        skillsNote() +
        accountNote(run.provider, key) +
        planNote(run.plan),
      ...devlogArgs(),
    ],
    onMessage: (m) => {
      if (m.type === 'assistant')
        for (const c of m.message?.content ?? []) {
          if (c.type === 'text') read(c.text)
          if (c.type === 'tool_use') {
            const input = JSON.stringify(c.input ?? {})
            const ph = phaseOf(c.name, input)
            if (ph) {
              run.phase = furthest(run.phase as Phase, ph)
              for (const id of run.ids)
                if (input.includes(id) || input.toLowerCase().includes(id.toLowerCase()))
                  run.phases[id] = furthest(run.phases[id] as Phase, ph)!
            }
          }
        }
      if (m.type === 'user')
        for (const c of m.message?.content ?? [])
          if (c.type === 'tool_result')
            read(typeof c.content === 'string' ? c.content : JSON.stringify(c.content), false, false)
      changed()
    },
    onResult: (m) => {
      if (m.num_turns) run.continued = 0 // it got somewhere: the restarts before that no longer count as "in a row"
      // Claude reports a resumed session's running total; Codex this run's own
      const total = m.provider ? (run.costBefore ?? 0) + (m.total_cost_usd ?? 0) : (m.total_cost_usd ?? 0)
      run.costUsd = Math.max(0, total - (run.costBefore ?? 0))
      run.tokens = tokensOf(m)
      remember(run.ids, run.sessionId, total, run.provider)
      run.denials = (m.permission_denials ?? []).map((d: any) => d.tool_name)
      run.refused = refusalsOf(m)
      const text = expandResult(String(m.result ?? '').trim(), run.role) // the block is the answer (next.ts)
      if (m.is_error || refusedForLimit(text)) run.error = short(m.result ?? m.subtype, 400)
      if (text && !refusedForLimit(text)) {
        ;({ summary: run.summary, next: run.next } = finalWords(text))
        read(text, true)
        cards = cardsIn(text)
      }
    },
    onEnd: (e) => {
      turns = e.turns
      run.endedAt = new Date().toISOString()
      // one ticket's own run: its cards, kept once the run has its end (a ticket's card is written for a run and its end)
      if (cards && run.ids.length === 1 && !run.role) bus.emit('cards', `ticket:${run.ids[0]}`, cards)
      addSpend(run.costUsd ?? 0, run.provider, run.tokens)
      const told = (kind: 'error' | 'event', text: string) => note(key, { at: run.endedAt!, kind, text })
      const finished = () => {
        save()
        bus.emit('exec')
        bus.emit('exec-finished', run)
        pump()
      }
      const wasPaused = paused.delete(key),
        moveTo = moving.get(key)
      moving.delete(key) // taken once, as for a PR's run
      if (e.cancelled) {
        ev('cancelled', 'cancelled by you', { continuing: false })
        return finished()
      } // that's the whole story
      if (moveTo && !e.resulted) {
        // one that finished first has nothing to move
        const to = moveTo
        if (to === 'claude') delete run.provider
        else run.provider = to
        ev('queued', 'moved', {
          continuing: true,
          error: undefined,
          costBefore: e.resulted ? (run.costBefore ?? 0) + (run.costUsd ?? 0) : run.costBefore,
        })
        told('event', `Moved to ${accountOf(to).label}: it continues the same conversation there.`)
        return finished()
      }
      if (e.hung && !e.resulted) run.error = HUNG
      const why = whyEnded(run.error, e.stderr, e.why) // how it ended, as a code (outcome.ts): what follows goes by it
      if (why === 'no-room') {
        // it never started: placed again at once, on a machine that has room, nothing counted against it
        ev('queued', 'no room', { error: undefined })
        return finished()
      }
      if (why === 'network' && (run.continued ?? 0) < MAX_CONTINUES) {
        const wait = retryDelay(run.continued ?? 0)
        ev('queued', 'network', {
          continuing: true,
          continued: (run.continued ?? 0) + 1,
          error: undefined,
          notBefore: later(wait),
          costBefore: e.resulted ? (run.costBefore ?? 0) + (run.costUsd ?? 0) : run.costBefore,
        })
        told('event', netNote(wait))
        return finished()
      }
      if (why === 'shut-out') {
        if (!run.replyTo && !run.resume) startOver(run, key)
        else
          note(key, {
            at: run.endedAt!,
            kind: 'event',
            text: `${accountOf(run.provider ?? 'claude').label} refused it (${short(run.error!, 120)}): it goes to the next account in the order.`,
          })
        ev('queued', 'provider unavailable', { continuing: false, error: undefined })
        return finished()
      }
      if (pausedBy(wasPaused, e, run.error, run.provider)) {
        ev('queued', 'plan limit', {
          continuing: true,
          pausedAt: run.endedAt,
          error: undefined,
          costBefore: e.resulted ? (run.costBefore ?? 0) + (run.costUsd ?? 0) : run.costBefore,
        })
        told('event', pausedNote(run.provider))
        save()
        bus.emit('exec')
        pump()
        return
      }
      if (!e.resulted && (run.resume || run.continuing) && whyEnded(undefined, e.stderr) === 'session-gone') {
        for (const id of run.ids)
          if (state.sessions[id]?.id === (run.resume ?? run.sessionId)) delete state.sessions[id]
        if (run.replyTo) {
          // a reply (yours, or a result Concierge owed it: a watch that held, a job's output) to a conversation that is
          // gone: a new one, handed what the agent said last and the words themselves, as a PR's follow-up gets. It ended
          // here before ("The run you replied to has no agent session any more"), and a watch's result then reached
          // nobody for six and a half hours. Once: the new run has nothing to resume, so it can't come back here
          const before = Object.values(state.execs)
            .filter((r) => r.id !== run.id && r.sessionId === run.replyTo && r.summary)
            .sort((a, b) => (a.endedAt ?? '').localeCompare(b.endedAt ?? ''))
            .at(-1)
          run.prompt = goneNote(run.ids, before?.summary) + (run.prompt ?? run.said ?? '')
          ev('queued', 'session gone', {
            resume: undefined,
            replyTo: undefined,
            continuing: false,
            costBefore: 0,
            sessionId: randomUUID(),
            error: undefined,
          })
          told(
            'event',
            'Its earlier conversation is gone: it starts a new one, handed what the agent said last and these words.',
          )
          save()
          bus.emit('exec')
          pump()
          return
        }
        // it only continued the ticket's earlier session (or a restart stopped it before its session was saved): start over
        ev('queued', 'session gone', {
          resume: undefined,
          continuing: false,
          costBefore: 0,
          sessionId: randomUUID(),
          error: undefined,
        })
        told('event', 'Its agent session is gone (Claude cleaned it up): starting over in a new one.')
        save()
        bus.emit('exec')
        pump()
        return
      }
      run.continuing = false
      if (e.signal && !e.resulted) {
        run.error ??= `The agent was killed (${e.signal}) before it finished: the machine ran out of memory, or something outside stopped it. Run it again.`
        ev('failed', `killed (${e.signal})`)
        told('error', run.error)
      } else if ((e.code === 0 || e.resulted) && !run.error && e.turns > 0) ev('done', 'result', { phase: 'done' })
      else if ((brokenCli(e.stderr) || brokenCli(run.error)) && e.turns === 0 && mayHeal(key)) {
        // (as a PR's job above: the CLI is repaired where the run ran, and the run goes again)
        const where = cliWhere(run.machine)
        told(
          'event',
          `The claude CLI on ${where} can't start (its native binary is missing). Concierge is repairing it, then runs this again.`,
        )
        save()
        bus.emit('exec')
        void repairCli(run.machine)
          .catch((err: Error): Repaired => ({ ok: false, error: err.message }))
          .then((r) => {
            if (state.execs[run.id] !== run || run.state !== 'running') return
            if (r.ok) {
              ev('queued', 'cli repaired', { error: undefined })
              told('event', `Repaired (${r.how}). Running it again.`)
              save()
              bus.emit('exec')
              pump()
              return
            }
            run.error = cliBroken(where, r.error)
            ev('failed', 'cli broken')
            told('error', run.error)
            finished()
          })
        return
      } else {
        run.error ??= brokenCli(e.stderr)
          ? cliBroken(cliWhere(run.machine))
          : short(e.stderr, 400) || `exited with code ${e.code}`
        ev('failed', e.resulted ? 'error result' : `exit ${e.code}`)
        told('error', run.error) // a failed exec run says so in its feed too
      }
      finished()
    },
    onError: (e) => {
      run.error = e.message
    },
  })
}

// The logs of the runs a restart left to continue, read now: each is told what it already sent out (ledger.ts), which
// is read from its log, and that has to be in memory by the time it starts.
for (const p of Object.values(state.prs)) if (p.job?.continuing) void loadActivity(p.id).catch(() => {})
for (const r of Object.values(state.execs)) if (r.continuing) void loadActivity(`exec:${r.id}`).catch(() => {})
