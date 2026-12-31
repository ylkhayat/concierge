import { type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { appendFile } from 'node:fs/promises'
import { join } from 'node:path'
import { LOG_DIR, state } from '../store.ts'
import { reviewIn } from '../setup.ts'
import { mine, readLines } from '../perMachine.ts'
import { scrub } from '../scrub.ts'
import { withoutWatch } from '../watch.ts'
import { didNote } from '../ledger.ts'
import { boardOps, boardTour, boardVisuals, dropBoardHint, type BoardOp, type TourStep } from '../../shared/board.ts'
import { allocate, refOf } from '../boardVisuals.ts'
import { expandResult, faultsOf, fromAgent, hashOf, proseOf, type NextSteps } from '../next.ts'
import { fromChecklist } from '../moves.ts'
import { noGrant } from '../publish.ts'
import { config } from '../store.ts'

/** Reviewing someone else's PR: proving their change is theirs to do. */
export const REVIEW_NOTE = `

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

/**
 * A run's answer with its closing block written out for its readers (next.ts expandResult). A block that can't be read
 * is kept on the run, with why: the run is asked for it again as it ends. What was left out of one that can is said in
 * its feed.
 */
export function answerOf(
  key: string,
  run: { error?: string; unread?: string; role?: string },
  m: { result?: unknown; num_turns?: number },
): string {
  const text = String(m.result ?? '').trim()
  // a failure, or the empty answer to a stale notification: not one whose block is missing
  if (run.error || (!text && !m.num_turns)) return expandResult(text, run.role)
  const { unread, dropped } = faultsOf(text)
  if (unread) run.unread = unread
  else delete run.unread
  if (dropped.length)
    note(key, {
      at: new Date().toISOString(),
      kind: 'event',
      text: 'Part of its closing block could not be used and was left out.',
      items: dropped.map((label) => ({ label: short(label, 300) })),
    })
  bus.emit('corrections', key, text) // what you corrected in it, for your playbook (routes/corrections.ts)
  return expandResult(text, run.role)
}
/** A run's final words: the prose kept as its summary, and the decisions block it ended with as its next steps.
 *  `before`: what it wrote before it was asked for its block again. */
export function finalWords(result: string, before?: string): { summary: string; next?: NextSteps } {
  const { text, steps } = fromAgent(result.trim())
  const said = scrub(text),
    summary = (before && !said.includes(before) ? `${before}\n\n${said}`.trim() : said).slice(0, 12000)
  return { summary, next: steps && { ...steps, for: hashOf(summary) } }
}

export const bus = new EventEmitter()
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
  moves?: import('../moves.ts').Direction[] // a result: the next moves it offered (its own deck-next block), shown under it
  earlier?: number // the first line of a feed's newest part only (tailOf): how many lines before it weren't sent
  feedId?: string // on that line, in the page: which feed it is of (the page's own note, never stored)
  turn?: string // a planner's reply: the draft changes it made (plans), shown under it
  partKey?: string // in a work's feed, the page: which part this line is of ("pr:<id>", "ticket:<id>"); never stored
  tour?: TourStep[] // the answer as a tour over the Board (its ```board block's {"tour"}, cut from the text: shared/board.ts)
  board?: BoardOp[] // what the agent drew on the Board with these words (its ```board block, cut from the text: shared/board.ts)
  visuals?: { id: string; ref: string }[] // its `visual` ops, each with the ref its page is served at (GET /api/visuals/:ref)
}

// log writes never hold the thread: queued per file (so lines keep their order) and written off it
export const queues = new Map<string, Promise<void>>()
export function append(file: string, text: string) {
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
export const sharedLog = (id: string) => join(LOG_DIR, `${id.replace(/[/#]/g, '_')}.jsonl`)
export const logFile = (id: string) => mine(sharedLog(id))

// one slot per running task: `<pr id>` for review/revise jobs, `<pr id>:explain` for explanations
export const children = new Map<string, Pick<ChildProcess, 'kill'> & Partial<Pick<ChildProcess, 'stdin'>>>()
// runs stopped because what they write to was replaced under them (orchestrator.ts stopReplaced): their end changes nothing
export const orphaned = new Set<string>()
export const feeds = new Map<string, Activity[]>()
// runs whose result is in, kept alive only by a background task the agent started: a restart finds them done
export const resultIn = new Set<string>()
export let stopping = false // the server is going down: runs stay as they are, for the next start to continue
/** The server is going down (said by shutdown, in another module: the name is read-only there). */
export const nowStopping = () => {
  stopping = true
}

// subagents stop with their parent, but their conversations are kept: resumed, each goes on from where it was instead of
// redoing its work (a stack run's 20 helpers re-read 20 CI logs otherwise)
export const SUBAGENTS_RESUME =
  'Your subagents stopped with you, and their conversations are kept: resume each one that had not reported ' +
  'with SendMessage to its agent id, telling it what its worktree now holds, instead of launching a new one. Do not redo what any of them already reported.\n'
// what a run stopped mid-way gets instead of its command, on its own session
export const continuePrompt = (asked: string, key?: string) =>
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

export const short = (s: unknown, n = 160) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n)

export function toolLabel(name: string, input: Record<string, unknown>): string {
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
export const REFUSED = /requires? approval|needs approval|was blocked|has been denied|haven't granted|not allowed/i
export const toolResultText = (c: any) =>
  short(typeof c.content === 'string' ? c.content : (c.content ?? []).map((x: any) => x.text ?? '').join(' '), 220)

/** One stream-json line → zero or more feed entries. */
// a connector's tools are named mcp__<its name, anything but letters, digits, _ and - made _>__<tool>
export const usable = (server: string) => {
  const p = `mcp__${server.replace(/[^\w-]/g, '_')}`
  return [
    ...config.agent.allowedTools,
    ...config.exec.allowedTools,
    ...config.exec.actions.flatMap((a) => a.allowedTools ?? []),
  ].some((t) => t === p || t.startsWith(`${p}__`))
}

/**
 * The visuals a message allocates, each with its ref, and each made sure of (stored when the agent wrote it, else drawn:
 * boardVisuals.ts). The ref is seeded with the message's words and the op's id, not with a time: a message is parsed
 * again on every replay, and its last words come twice (the text line, then the result line), and each time it must
 * name the same visual, which is made once.
 */
function visualsOf(text: string): Activity['visuals'] {
  const vs = boardVisuals(text)
  if (!vs.length) return undefined
  const context = proseOf(text).trim()
  return vs.map((x) => {
    const ref = refOf(`${text}\n\u0000${x.id}`)
    void allocate(ref, x, context)
    return { id: x.id, ref }
  })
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
          tour = boardTour(c.text),
          visuals = visualsOf(c.text)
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
            ...(visuals && { visuals }),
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
      tour = m.is_error ? undefined : boardTour(String(m.result ?? '')),
      visuals = m.is_error ? undefined : visualsOf(String(m.result ?? ''))
    return [
      {
        at,
        kind: m.is_error ? 'error' : 'result',
        text: text || m.subtype,
        ...(moves?.length && { moves }),
        ...(board && { board }),
        ...(tour && { tour }),
        ...(visuals && { visuals }),
        ...(typeof m.total_cost_usd === 'number' && { costUsd: m.total_cost_usd }),
        ...(typeof m.duration_ms === 'number' && { ms: m.duration_ms }),
      },
    ]
  }
  return []
}

/** What each refusal in a run's result was: "Bash: git diff …", for the run's summary and its Activity. */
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
export const FEED_CAP = 3000
export const TAIL = 2_000_000 // bytes of a log read back: far more than FEED_CAP entries
export const loading = new Map<string, Promise<Activity[]>>()
export const late = new Map<string, Activity[]>() // notes that arrive while a feed is still being read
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
export const used = new Map<string, { skills: Set<string>; steers: number }>()
export const skillName = (s: string) => s.trim().replace(/^\//, '').split(/\s/)[0]
/** The skill a command starts with (`/review-pr {number}` → review-pr), if it starts with one. */
export const commandSkill = (cmd?: string) => (cmd?.trim().startsWith('/') ? skillName(cmd) : undefined)
/** A run starting: what it uses is counted from here. */
export const useFrom = (key: string) => used.delete(key)
/** A run ending: what it used (its command's own skill too), for its last lifecycle event. */
export function usedBy(key: string, command?: string): { skills: string[]; steers: number } {
  const u = used.get(key)
  used.delete(key)
  const skills = new Set(u?.skills)
  const c = commandSkill(command)
  if (c) skills.add(c)
  return { skills: [...skills], steers: u?.steers ?? 0 }
}
export const ENDS = new Set(['done', 'failed', 'cancelled', 'interrupted'])

/** Add to a feed. `keep`: also write it to the feed's log, so it survives a restart (stream lines are there already). */
// the last thing Concierge itself said on each feed: said once, not again each time the same check comes to the same end
// (one handover line was written 5,271 times in a day, every two minutes). ponytail: in memory, so once more per restart
export const lastSaid = new Map<string, string>()
export function note(to: string, raw: Activity, keep = true) {
  // a pull request's feed is its id: a line told to its work ("pr:o/r#1") is told there, not to a feed nobody reads
  const id = to.replace(/^pr:/, '')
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

/** What this part does when the server starts (server/runner.ts calls each part's, in order). */
export function startRunBase() {
  // what the bus wakes never runs under a click's grant to publish (publish.ts): the click's own call chain has it, the
  // work it only woke (a tick, a pump, a listener's timer) does not
  {
    const emit = bus.emit.bind(bus)
    bus.emit = (...a: Parameters<typeof emit>) => noGrant(() => emit(...a))
  }
}
