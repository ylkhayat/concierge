// One gateway for every small model call (a verdict, a sort, a short structured answer): `ask`. Each is a lean,
// tool-less `claude` call that returns structured output, and each used to be a whole process started from nothing,
// whoever asked and however often. Here they share:
// - today's budget: reached, a call is refused like a run is held;
// - a cap of four at once (each is a whole agent process); one someone is waiting for on screen (`now`) doesn't queue;
// - a cache by content: the same question (account, model, instructions, schema, prompt) asked again within ten
//   minutes is answered from memory, for nothing, and two askers of one question at the same moment share one call;
// - a process started ahead: a kind of question asked twice in five minutes gets its next process started before it
//   is asked (same flags, waiting on stdin for its prompt), so that call skips the tool's own start. One question per
//   process, as before: a process kept across questions would hand each the ones before it (dev/overhaul/launcher.md
//   has what was measured, and why this and not the Agent SDK's streaming input).
// Signed-in accounts only, through spawnAgent like every other launch: nothing here knows a key.
import { createHash } from 'node:crypto'
import { freemem, tmpdir } from 'node:os'
import { reach, type Purpose } from './launch.ts'
import { isTimeout } from './errors.ts'
import { LIMIT_MS, LONG_MS } from './launches.ts'
import {
  kindOf,
  PICK_FLAG,
  providerFor,
  spawnAgent,
  tokensOf,
  type AgentProcess,
  type ProviderId,
} from './providers.ts'
import { addSpend, overBudget } from './store.ts'
import { onText } from './chunks.ts'
import { spawnOn } from './codeRead.ts'

export type Asked<T> = {
  out: T
  costUsd: number
  provider: ProviderId
  tokens?: { input: number; output: number }
  cached?: true
}
export type Question = {
  prompt: string
  schema: object
  system: string
  budget?: number // most it may spend (0.2)
  model?: string // haiku
  provider?: ProviderId // who answers (the account that takes small work)
  picked?: string // the model you picked for this work, in place of `model` (ownPick.ts)
  purpose?: Extract<Purpose, 'small' | 'assistant' | 'conductor' | 'challenge'> // what it is for (the context it starts with is measured by purpose, launch.ts); small
  bare?: boolean // no tools at all (so for haiku); a larger model writing a long answer keeps its reading tools
  onPartial?: (json: string) => void // the answer as it is written, and where the time goes; never cached or shared
  now?: boolean // someone is waiting for it on screen: it doesn't queue behind the cap
  fresh?: boolean // a new answer is wanted (asked again on purpose): not from the cache, and not kept
  tools?: string[] // only these, for a long run with agents of its own (planChallenge.ts): they get no others, and it waits for them
  signal?: AbortSignal // ends it
  work?: import('./launches.ts').Work // what it works for, in the list of what runs
  cwd?: string // where it reads (a repository, with its reading tools): its own process, never one started ahead
  on?: string // the other machine `cwd` is on (codeRead.ts)
}

/** A quick call's CLI without its background traffic (update checks, telemetry): ~1s less a call, most of it at exit. */
export const QUIET = { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' }

// --- what the gateway did, for GET /api/debug/ask: is the cache hit, is the process started ahead used
const stats = {
  asked: 0,
  refused: 0,
  cached: 0,
  shared: 0,
  started: 0,
  ahead: 0,
  failed: 0,
  ms: [] as number[],
  aheadMs: [] as number[],
}
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[Math.floor((s.length - 1) / 2)] : undefined
}
export const askStats = () => ({
  ...stats,
  ms: undefined,
  aheadMs: undefined,
  medianMs: median(stats.ms),
  medianAheadMs: median(stats.aheadMs),
  kept: kept.size,
  waiting: queued.length,
  going,
  standingBy: standby.size,
})

// --- the cap: at most four at once; one someone waits for on screen doesn't queue
const CAP = 4
let going = 0
const queued: (() => void)[] = []
function gate<T>(run: () => Promise<T>, now = false): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      going++
      run()
        .then(resolve, reject)
        .finally(() => {
          going--
          if (going < CAP) queued.shift()?.()
        })
    }
    if (now || going < CAP) start()
    else queued.push(start)
  })
}

// --- the cache, by content
const TTL_MS = 10 * 60_000,
  KEEP = 500
const kept = new Map<string, { at: number; value: Asked<unknown> }>()
const flying = new Map<string, Promise<Asked<unknown>>>()
const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex')
/** Forget every kept answer (a test; a change of what the answers depend on). */
export const forgetAnswers = () => {
  kept.clear()
}

/** It ended without an answer; what it cost is in today's spend already. */
export class NoAnswer extends Error {
  costUsd: number
  constructor(why: string, costUsd = 0) {
    super(why)
    this.costUsd = costUsd
  }
}

type Full = Required<Pick<Question, 'budget' | 'model' | 'provider' | 'bare'>> & Question
const full = (q: Question): Full => {
  const model = q.model ?? 'haiku'
  return {
    ...q,
    budget: q.budget ?? 0.2,
    model,
    provider: q.provider ?? providerFor('small'),
    bare: q.bare ?? model === 'haiku',
  }
}

/**
 * Ask the small model one question and get its structured answer. The same question within ten minutes is answered
 * from memory (`cached`, at no cost: a caller that counts spend adds nothing twice); only tool-less questions are kept,
 * since a longer piece written with tools (a card, a plan) is asked again to get another.
 */
export function ask<T>(question: Question): Promise<Asked<T>> {
  const q = full(question)
  stats.asked++
  const share = !q.onPartial && !q.fresh,
    key = share ? sha([q.provider, q.model, q.bare, q.purpose, q.system, q.schema, q.prompt, q.cwd]) : ''
  if (share) {
    const hit = kept.get(key)
    if (hit && Date.now() - hit.at < TTL_MS) {
      stats.cached++
      return Promise.resolve({ ...(hit.value as Asked<T>), costUsd: 0, tokens: undefined, cached: true })
    }
    const same = flying.get(key)
    if (same) {
      stats.shared++
      return same.then((v) => ({ ...(v as Asked<T>), costUsd: 0, tokens: undefined, cached: true as const }))
    }
  }
  // today's budget holds for these too: reached, a small call is refused like a run is held
  if (overBudget()) {
    stats.refused++
    return Promise.reject(new Error('Today’s budget is reached: this waits until tomorrow or a higher budget'))
  }
  const answer = gate(() => call<T>(q), q.now)
  if (!share) return answer
  flying.set(key, answer)
  return answer
    .then((v) => {
      if (q.bare) {
        kept.set(key, { at: Date.now(), value: v })
        if (kept.size > KEEP) kept.delete(kept.keys().next().value!)
      }
      return v
    })
    .finally(() => {
      flying.delete(key)
    })
}

// --- one call: its process (started ahead, or started now), its stream read to the result
const userLine = (text: string) => JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n'
/** Everything a call's process is started with but its prompt: what a process started ahead must match exactly. */
const flagsOf = (q: Full) => [
  '--json-schema',
  JSON.stringify(q.schema),
  '--output-format',
  'stream-json',
  '--verbose',
  ...(q.onPartial ? ['--include-partial-messages'] : []),
  // Haiku: no tools at all. A larger model writing a long answer (a whole skill file) never gets its structured
  // output out with no tools: it keeps its tools, minus everything that changes files or reaches out
  ...(q.bare ? [] : ['--disallowedTools', 'Bash', 'Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch']),
  ...reach({ purpose: q.purpose ?? 'small', provider: q.provider, tools: q.bare ? [] : q.tools, allowed: q.tools }),
  '--disable-slash-commands',
  '--setting-sources',
  '',
  '--no-session-persistence',
  '--model',
  q.model,
  ...(q.picked ? [PICK_FLAG, q.picked] : []),
  '--max-budget-usd',
  String(q.budget),
  '--system-prompt',
  q.system,
]

/** A process and what it printed so far: its lines are kept until someone reads them, so one started ahead loses nothing. */
type Proc = {
  child: AgentProcess
  lines: string[]
  onLine?: (l: string) => void
  err: string
  failure?: Error // it could not start, or it was ended for taking too long
  closed: boolean
  onClose?: () => void
}
function reading(child: AgentProcess): Proc {
  const p: Proc = { child, lines: [], err: '', closed: false }
  let buf = ''
  onText(child.stdout, (c) => {
    buf += c
    const ls = buf.split('\n')
    buf = ls.pop()!
    for (const l of ls)
      if (p.onLine) p.onLine(l)
      else p.lines.push(l)
  })
  onText(child.stderr, (c) => {
    p.err = (p.err + c).slice(-500)
  })
  const closed = () => {
    if (!p.closed) {
      p.closed = true
      p.onClose?.()
    }
  }
  child.on('error', (e: Error) => {
    p.failure ??= e
    closed()
  })
  child.on('close', closed)
  child.stdin?.on('error', () => {
    /* it went away first: its close says the rest */
  })
  return p
}
const env = () => ({ ...process.env, ...QUIET })
/** How long the call may take: a larger model writing a long answer needs more than a quick one. */
const limitOf = (q: Full) => (q.bare || q.tools ? LIMIT_MS[q.purpose ?? 'small']! : LONG_MS)

// --- processes started ahead. One per kind of question (its flags), for the two kinds asked most lately; each waits
// 90 s at most, and none is started while memory is short. DECK_STANDBY=0 turns it off.
const AHEAD = process.env.DECK_STANDBY !== '0',
  IDLE_MS = 90_000,
  MOST = 2,
  HOT_MS = 5 * 60_000
const FLOOR_MB = Number(process.env.DECK_STANDBY_MIN_MB ?? 3072)
const standby = new Map<string, { p: Proc; at: number; timer: NodeJS.Timeout }>()
const used = new Map<string, number>() // when each kind of question was last asked
const sigOf = (q: Full) => sha([q.provider, flagsOf(q)])
const drop = (sig: string) => {
  const s = standby.get(sig)
  if (!s) return
  standby.delete(sig)
  clearTimeout(s.timer)
  s.p.child.stdin?.end()
  if (!s.p.closed) s.p.child.kill('SIGTERM')
}
function startAhead(q: Full, sig: string) {
  if (!AHEAD || kindOf(q.provider) !== 'claude' || standby.has(sig) || overBudget() || freemem() / 1048576 < FLOOR_MB)
    return
  if (standby.size >= MOST) drop([...standby.entries()].sort((a, b) => a[1].at - b[1].at)[0][0])
  let p: Proc
  try {
    p = reading(
      spawnAgent(q.provider, ['-p', '--input-format', 'stream-json', ...flagsOf(q)], {
        cwd: tmpdir(),
        env: env(),
        stdin: true,
        purpose: q.purpose ?? 'small',
        limitMs: IDLE_MS + limitOf(q), // it may wait that long before it is asked
      }),
    )
  } catch {
    return
  }
  const timer = setTimeout(() => drop(sig), IDLE_MS)
  timer.unref()
  standby.set(sig, { p, at: Date.now(), timer })
  p.onClose = () => {
    if (standby.get(sig)?.p === p) {
      standby.delete(sig)
      clearTimeout(timer)
    }
  } // it went away while it waited
}
function takeAhead(sig: string): Proc | undefined {
  const s = standby.get(sig)
  if (!s) return
  standby.delete(sig)
  clearTimeout(s.timer)
  s.p.onClose = undefined
  if (s.p.closed || !s.p.child.stdin?.writable) {
    if (!s.p.closed) s.p.child.kill('SIGTERM')
    return
  }
  return s.p
}
/** No process is left waiting when the server goes (each has its own process group: it would outlive it). */
export const stopStandby = () => {
  for (const sig of [...standby.keys()]) drop(sig)
}
process.once('exit', stopStandby)

function call<T>(q: Full, cold = false): Promise<Asked<T>> {
  const sig = sigOf(q),
    t = Date.now()
  const hot = Date.now() - (used.get(sig) ?? 0) < HOT_MS
  used.set(sig, Date.now())
  if (used.size > 200) used.delete(used.keys().next().value!)
  return new Promise<Asked<T>>((resolve, reject) => {
    let p = cold || q.cwd ? undefined : takeAhead(sig)
    const ahead = !!p
    if (p) p.child.stdin!.write(userLine(q.prompt))
    else {
      try {
        p = reading(
          spawnOn(q.on, q.provider, ['-p', q.prompt, ...flagsOf(q)], {
            cwd: q.cwd ?? tmpdir(),
            // (an agent it starts runs in the background by default, and the first result, all we read, would not wait for it)
            env: env(),
            waits: !!q.tools,
            purpose: q.purpose ?? 'small',
            limitMs: limitOf(q),
            signal: q.signal,
            work: q.work,
          }),
        )
      } catch (e) {
        return reject(e as Error)
      }
    }
    stats.started++
    if (ahead) stats.ahead++
    // asked for a second time in five minutes: the next one's process starts now, beside this call
    if (hot && !cold && !q.cwd) startAhead(q, sig)
    const proc = p
    let done: Asked<T> | undefined,
      lost: Pick<Asked<T>, 'costUsd' | 'tokens'> | undefined, // what it cost without an answer
      err = '',
      partial = '',
      ready = false,
      started = false,
      thought = false,
      settled = false,
      heard = false
    const kinds = new Set<string>()
    const settle = () => {
      if (settled) return
      settled = true
      if (done) {
        ;(ahead ? stats.aheadMs : stats.ms).push(Date.now() - t)
        for (const a of [stats.ms, stats.aheadMs]) if (a.length > 200) a.shift()
        return resolve(done)
      }
      // a process started ahead that was gone when its question came (it said nothing at all): asked again, from nothing
      if (ahead && !heard && !isTimeout(proc.failure)) return void call<T>(q, true).then(resolve, reject)
      stats.failed++
      if (lost) addSpend(lost.costUsd, q.provider, lost.tokens) // (an answer is counted by who asked; this has none)
      const why = err || proc.err || 'the small model returned nothing'
      reject((!err && proc.failure) || new NoAnswer(why, lost?.costUsd))
    }
    proc.onLine = (l) => {
      heard = true
      const { onPartial } = q
      // the answer as it is written (its structured output's JSON, so far): for a caller that shows it coming in
      // where its time goes, for a caller that keeps it: the CLI up, the API answering, the model thinking first
      if (onPartial && !ready && l.includes('"subtype":"init"')) {
        ready = true
        onPartial('\u0000up')
      }
      if (onPartial && !started && l.includes('"message_start"')) {
        started = true
        onPartial('\u0000start')
      }
      if (onPartial && !thought && l.includes('"thinking_delta"')) {
        thought = true
        onPartial('\u0000thinking')
      }
      // every other kind of line, the first time it comes (a retry, a rate limit, a status): what else held it
      if (onPartial) {
        try {
          const m = JSON.parse(l),
            k = [m.type, m.subtype ?? m.event?.type].filter(Boolean).join(':')
          if (!kinds.has(k)) {
            kinds.add(k)
            onPartial(`\u0000${k}`)
          }
        } catch {
          /* partial line */
        }
      }
      if (onPartial && l.includes('"input_json_delta"')) {
        try {
          partial += JSON.parse(l).event?.delta?.partial_json ?? ''
          onPartial(partial)
        } catch {
          /* not ours */
        }
        return
      }
      if (!l.includes('"type":"result"')) return
      try {
        const m = JSON.parse(l)
        if (m.structured_output)
          done = { out: m.structured_output, costUsd: m.total_cost_usd ?? 0, provider: q.provider, tokens: tokensOf(m) }
        else {
          err = String(m.result ?? m.subtype)
          lost = { costUsd: m.total_cost_usd ?? 0, tokens: tokensOf(m) }
        }
      } catch {
        /* partial line */
      }
      // the result is the answer: nobody waits for the process to go (its exit took most of a second on some machines)
      if (done || err) {
        proc.child.stdin?.end()
        settle()
        const t2 = setTimeout(() => {
          if (!proc.closed) proc.child.kill('SIGTERM')
        }, 5000)
        t2.unref()
      }
    }
    for (const l of proc.lines.splice(0)) proc.onLine(l)
    proc.onClose = settle
    if (proc.closed) settle()
  })
}

/** One lean, tool-less small-model call that returns structured output (the gateway above, by position: its older name). */
export function haiku<T>(
  prompt: string,
  schema: object,
  system: string,
  budget = 0.2,
  model = 'haiku',
  provider: ProviderId = providerFor('small'),
  bare = model === 'haiku',
  onPartial?: (json: string) => void,
  now = false,
): Promise<Asked<T>> {
  return ask<T>({ prompt, schema, system, budget, model, provider, bare, onPartial, now })
}
