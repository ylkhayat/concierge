// The proof of frontDesk.rules.ts: generated sequences of everything that can happen, against the REAL Desk, rules
// and ledger (frontDesk.ts), with a small world behind its two seams: `send` (where app/frontDesk.ts hands the words
// to the pages' own paths, which tell the agent that has the work or start one) and the small model's one call.
// After every step every rule is checked. `pnpm prove desk --runs N --seed S` runs it long; a failure prints its replay.
// What fast-check found is kept at the end as named regressions.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import fc from 'fast-check'
import { fits, namesIn } from '../shared/deskWords.ts'
import { GRACE_MS, type Journey, type Routed } from '../shared/frontDesk.ts'
import { prove } from '../shared/prove.ts'
import {
  Desk,
  SURE,
  decide,
  ledgerOf,
  modelStep,
  target,
  type DeskRun,
  type Kept,
  type Known,
  type Sent,
} from './frontDesk.ts'
import { RULES, type Agent, type Event, type Message, type Seen } from './frontDesk.rules.ts'

// ── the world behind the seams ──────────────────────────────────────────────────────────────────────────────────────
const KNOWN = (): Known => ({
  prs: [
    { id: 'acme/app#102', title: 'Retry webhook deliveries with backoff' },
    { id: 'acme/app#103', title: 'Billing: split invoices by seat', mine: true, stack: 'acme/app#103' },
    { id: 'acme/app#104', title: 'Billing: seat proration', mine: true, stack: 'acme/app#103' },
    { id: 'acme/app#110', title: 'Export CSV endpoint', mine: true },
    { id: 'acme/app#111', title: 'Export CSV button', mine: true },
    { id: 'acme/app#120', title: 'Dark mode tokens', mine: true },
    { id: 'acme/api#102', title: 'Rate limit headers' },
  ],
  tickets: [
    { id: 'AC-200', title: 'Export invoices as CSV', prs: ['acme/app#110', 'acme/app#111'] },
    { id: 'AC-201', title: 'Audit log for seat changes' },
  ],
  stacks: [{ id: 'acme/app#103', key: 'STACK-app-103', prs: ['acme/app#103', 'acme/app#104'] }],
  repos: ['acme/app'], // where new work can start
})
const KEYS = [...KNOWN().prs.map((p) => `pr:${p.id}`), 'ticket:AC-200', 'ticket:AC-201', 'stack:acme/app#103']
const HOMES = ['stack:acme/app#103', 'ticket:AC-200', 'ticket:AC-201']
const MACHINES = ['mac', 'mini']
type Answer = { out: unknown } | 'throws'
type Run = Agent & { since: number; machine: string }

class World {
  now = Date.parse('2026-12-22T09:00:00Z')
  known: Known
  runs: Run[] = []
  asking = new Map<string, string>()
  log: Event[] = []
  up = new Set(MACHINES)
  told: { id: string; run: string }[] = []
  /** the work an agent started on: its session is there to continue */
  ended = new Set<string>()
  asked = 0
  answer: Answer = 'throws'
  messages: Message[] = []
  kept: Kept[] = []
  timers: { at: number; fn: () => void }[] = []
  private seq = 0
  desk: Desk
  constructor(known = KNOWN()) {
    this.known = known
    this.desk = this.open()
  }

  open(): Desk {
    return (this.desk = new Desk({
      now: () => this.now,
      ledger: () => this.ledger(),
      // (with which work has a session, as app/frontDesk.ts knownNow says it from the state)
      known: () => ({
        ...this.known,
        prs: this.known.prs.map((p) => (this.ended.has(`pr:${p.id}`) ? { ...p, session: true } : p)),
        tickets: this.known.tickets.map((t) => (this.ended.has(`ticket:${t.id}`) ? { ...t, session: true } : t)),
      }),
      model: modelStep(async () => {
        this.asked++
        await null
        if (this.answer === 'throws') throw new Error('no model to ask')
        return this.answer
      }),
      send: (r) => this.send(r),
      load: () => this.kept,
      keep: (all) => (this.kept = JSON.parse(JSON.stringify(all)) as Kept[]),
      later: (fn, ms) => this.timers.push({ at: this.now + ms, fn }),
    }))
  }

  // --- the agents
  private mine = (pr: string) => !!this.known.prs.find((p) => p.id === pr)?.mine
  intentOf = (on: string) =>
    on.startsWith('ticket:')
      ? 'implement'
      : on.startsWith('stack:')
        ? 'revise'
        : this.mine(on.slice(3))
          ? 'revise'
          : 'review'
  liveOn = (on: string) => this.runs.find((r) => !r.side && r.on === on && r.state !== 'done')
  private membersOf = (key: string) =>
    key.startsWith('stack:')
      ? (this.known.stacks.find((x) => `stack:${x.id}` === key)?.prs ?? [])
      : (this.known.tickets.find((t) => `ticket:${t.id}` === key)?.prs ?? [])
  /** The ticket's or stack's journeys a PR is part of. */
  homesOf = (pr: string) => HOMES.filter((k) => this.membersOf(k).includes(pr))
  /** An agent is in the middle of a run on it: its own, or the ticket's or stack's it is part of. */
  midRun(t: Routed['target']): boolean {
    if (!t) return false
    const keys = [t.key, ...(t.part ? [`pr:${t.part}`] : [])]
    return keys.some((k) => {
      const own = this.liveOn(k)
      const at = own ?? (k.startsWith('pr:') ? this.homesOf(k.slice(3)).map(this.liveOn).find(Boolean) : undefined)
      return at?.state === 'running'
    })
  }
  /** Who is there to take words for a piece of work: its own agent at work; else, for a PR, the agent at work on the
   *  ticket or stack it is part of; else its own agent that waits for an answer. An agent at work on another kind of work
   *  than the words ask for takes none (unless the person chose it). */
  taker(on: string, intent: string, yours: boolean): string | undefined {
    const homes = on.startsWith('pr:') ? this.homesOf(on.slice(3)) : []
    const at = [on, ...homes].find((k) => this.liveOn(k))
    if (at) return yours || fits(intent as never, this.intentOf(at)) ? this.liveOn(at)!.run : undefined
    return this.asking.get(on)
  }
  start(on: string, state: 'running' | 'queued' = 'running', side?: string): Run | undefined {
    const machine = MACHINES.find((m) => this.up.has(m))
    if (!machine) return undefined
    this.now += 1
    const n = ++this.seq
    const run = side
      ? `exec:q${n}`
      : on.startsWith('pr:')
        ? on.slice(3)
        : on.startsWith('stack:')
          ? `exec:s${n}`
          : `exec:t${n}`
    this.runs = this.runs.filter((r) => r.run !== run)
    const r: Run = { run, on, state, since: this.now, machine, worktree: `/pool/w${n}`, ...(side && { side }) }
    this.runs.push(r)
    if (!side) this.asking.delete(on)
    // the work has a session from now on (what app/frontDesk.ts knownNow reads from the state: run/sessions.ts)
    if (!side && state === 'running') this.ended.add(on)
    this.log.push({ e: 'started', run, on, state, ...(side && { side }) })
    return r
  }
  end(r: Run, asked: boolean) {
    r.state = 'done'
    delete r.worktree
    this.log.push({ e: 'ended', run: r.run, asked })
    // (a stack's pass ends on no question the lists show: only a PR's and a ticket's agent wait for the person)
    if (asked && !r.side && !r.on.startsWith('stack:')) this.asking.set(r.on, r.run)
  }
  /** An agent started on this work before, and the work is still there (a PR that closed is no longer anybody's to continue). */
  had(t: NonNullable<Routed['target']>): boolean {
    const key = t.part ? `pr:${t.part}` : t.key
    const id = key.slice(key.indexOf(':') + 1)
    const there = key.startsWith('pr:')
      ? this.known.prs.some((p) => p.id === id)
      : this.known.tickets.some((x) => x.id === id)
    return there && this.ended.has(key)
  }
  gone(r: Run) {
    this.runs = this.runs.filter((x) => x !== r)
    this.log.push({ e: 'gone', run: r.run })
  }

  // --- the two seams
  /** What app/frontDesk.ts `send` holds to: the words reach the agent that has the work (never a second one), else one starts. */
  async send(r: Routed): Promise<Sent> {
    await null
    const t = r.target
    if (!t) return { ok: false, error: 'It has nowhere to go yet' }
    // new work (app/newTask.ts): a ticket is made for it and an agent starts there; the receipt then names the ticket
    if (t.kind === 'new') {
      if (!this.up.size) return { ok: false, error: 'No machine can work on this now: every machine is away' }
      const id = `AC-${900 + this.known.tickets.length}`
      this.known.tickets.push({ id, title: r.text.slice(0, 40) })
      const run = this.start(`ticket:${id}`)?.run
      if (!run) return { ok: false, error: 'No machine can work on this now' }
      this.told.push({ id: r.id, run })
      return { ok: true, run, target: target('ticket', id) }
    }
    const pr = t.kind === 'pr' ? t.id : t.part
    if (pr && !this.known.prs.some((p) => p.id === pr)) return { ok: false, error: 'Unknown PR' }
    if (!this.up.size) return { ok: false, error: 'No machine can work on this now: every machine is away' }
    const m = this.messages.find((x) => x.id === r.id)
    if (m && this.midRun(t)) m.interrupted = true
    await null
    const on = pr ? `pr:${pr}` : t.key
    const there = [on, ...(pr ? this.homesOf(pr) : [])].map((k) => this.liveOn(k)?.run).find(Boolean)
    const run = there ?? this.start(on)?.run
    if (!run) return { ok: false, error: 'No machine can work on this now' }
    this.told.push({ id: r.id, run })
    return { ok: true, run }
  }
  ledger(): Journey[] {
    const runs: DeskRun[] = this.runs.map((r) => {
      const id = r.on.slice(r.on.indexOf(':') + 1)
      const kind = r.on.startsWith('pr:') ? 'pr' : 'exec'
      const stack = r.on.startsWith('stack:')
      return {
        key: r.run,
        kind,
        id: stack ? (this.known.stacks.find((x) => x.id === id)?.key ?? id) : id,
        label: id,
        state: r.state,
        since: new Date(r.since).toISOString(),
        machine: r.machine,
        ...(kind === 'pr' && { doing: this.mine(id) ? 'Revising' : 'Reviewing' }),
        ...(kind === 'exec' && { tickets: stack ? [] : [id] }),
        ...(stack && { role: 'stack' }),
        ...(r.side && { parent: r.side, role: 'side' }),
      }
    })
    return ledgerOf(runs, this.known, {
      asks: [...this.asking].map(([key, run]) => ({ key, run, since: new Date(this.now).toISOString() })),
      worktrees: new Map(this.runs.flatMap((r) => (r.worktree && !r.side ? [[r.run, r.worktree] as const] : []))),
    })
  }

  // --- time
  async pass(ms: number) {
    this.now += ms
    const due = this.timers.filter((t) => t.at <= this.now)
    this.timers = this.timers.filter((t) => t.at > this.now)
    for (const t of due) t.fn()
    await Promise.all([this.desk.due(), this.desk.due()]) // (the grace's own timer and the tick, at once)
    await new Promise((r) => setImmediate(r)) // (what a timer sent is not awaited by it: it has arrived now)
  }

  // --- what a client sees, and every rule
  seen(): Seen {
    const routed = this.desk.list().map((r) => structuredClone(r))
    for (const m of this.messages) {
      m.now = routed.find((r) => r.id === m.id)
      if (m.now) m.last = m.now
      if (m.last.verdict === 'failed') m.failedAt ??= this.now
      else delete m.failedAt
      if (m.last.verdict === 'waits' && !this.midRun(m.last.target)) m.freeSince ??= this.now
      else delete m.freeSince
      m.told = this.told.filter((x) => x.id === m.id).map((x) => x.run)
    }
    return {
      now: this.now,
      ledger: this.ledger(),
      routed,
      known: this.known,
      agents: this.runs,
      asking: this.asking,
      log: this.log,
      messages: this.messages,
    }
  }
  check(after: string) {
    const s = this.seen()
    assert.deepEqual(this.ledger(), s.ledger, 'the ledger reads differently twice')
    for (const [name, rule] of Object.entries(RULES)) assert.equal(rule(s), undefined, `${name} (after ${after})`)
  }

  /** A client says something: what was true on arrival is noted, for the rules. */
  async say(text: string, here?: string, to?: string): Promise<Routed | undefined> {
    const ledger = this.ledger()
    const d = to ? undefined : decide(text.trim().slice(0, 6000), here, ledger, this.known)
    const n = namesIn(text, this.known)
    // where words that name work may go: that work, a ticket's own PRs, and the journeys it is part of
    const prs = [...n.prs.flat(), ...n.tickets.flatMap((t) => this.membersOf(`ticket:${t}`))]
    const named = [
      ...prs.map((p) => `pr:${p}`),
      ...n.tickets.map((t) => `ticket:${t}`),
      ...prs.flatMap((p) => this.homesOf(p)),
    ]
    const before = this.asked
    const got = await this.desk.say(text, here, undefined, to)
    if ('status' in got) {
      assert.ok(!text.trim() || to, `refused: ${got.error}`)
      assert.equal(this.asked, before, 'the model was asked for a message that was refused')
      return undefined
    }
    const twin = this.messages.find((m) => m.id === got.id)
    if (twin) {
      assert.equal(this.asked, before, 'the model was asked for the same message again')
      assert.deepEqual([twin.text, twin.here], [got.text, here], 'another message came back')
      return got
    }
    const first = structuredClone(got)
    const taker = first.target && this.taker(first.target.key, first.intent ?? 'other', first.by === 'you')
    this.messages.push({
      id: got.id,
      text: got.text,
      here,
      to,
      at: this.now,
      unsure: !!d && d.confidence < SURE,
      somewhere: ledger.length + this.known.prs.length + this.known.tickets.length > 0,
      asked: this.asked - before,
      named: n.prs.length || n.tickets.length ? named : [],
      first,
      ...(taker && { taker }),
      ...(first.target && this.had(first.target) && { session: true }),
      midRun: this.midRun(first.target),
      told: [],
      now: first,
      last: first,
    })
    return got
  }
}

// ── everything that can happen ──────────────────────────────────────────────────────────────────────────────────────
type Model = { steps: number }
type Cmd = fc.AsyncCommand<Model, World>
const cmd = (name: string, run: (w: World) => Promise<void> | void): Cmd => ({
  check: () => true,
  run: async (m, w) => {
    m.steps++
    await run(w)
    w.check(name)
  },
  toString: () => name,
})
const nth = <T>(xs: T[], i: number): T | undefined => (xs.length ? xs[i % xs.length] : undefined)

// the words: an order, a question or a remark, naming a PR, a ticket, the stack, a title, or nothing
const VERB = [
  'fix',
  'review',
  'rebase',
  'implement',
  'explain',
  'ship',
  'start on',
  'look at',
  'also rename',
  'hey, update',
]
const NAMES = [
  'PR 102',
  '#103',
  'pr 104',
  'acme/app#110',
  'https://github.com/acme/app/pull/111',
  'PR-120',
  'acme/api#102',
  'AC-200',
  'ac 201',
  'AC201',
  'the stack',
  'PRs 103 and 104',
  'PR 110 and AC-200',
  'PR 102 and PR 120',
  'the webhook retry backoff',
  'the export csv',
  'seat proration',
  'dark mode tokens',
  'PR 999',
  'it',
  'the failing test',
]
const words = fc.oneof(
  {
    weight: 6,
    arbitrary: fc
      .tuple(fc.constantFrom(...VERB), fc.constantFrom(...NAMES), fc.constantFrom('', ' and mind the cap', '!'))
      .map((x) => `${x[0]} ${x[1]}${x[2]}`),
  },
  {
    weight: 2,
    arbitrary: fc.constantFrom(
      'why is it red?',
      'make it faster',
      'the null case too',
      'yes',
      'what about PR 102',
      'PR 104 is the one that broke it',
    ),
  },
  // new work: nothing there has it
  {
    weight: 2,
    arbitrary: fc.constantFrom(
      'fix the flaky login test on CI',
      'add a health endpoint to the gateway',
      'write a migration for the orders table',
    ),
  },
  { weight: 1, arbitrary: fc.oneof(fc.string({ maxLength: 30 }), fc.constantFrom('', '   ', 'x'.repeat(7000))) },
)
const here = fc.option(fc.constantFrom(...KEYS, 'pr:nope/x#1', 'app:work'), { nil: undefined, freq: 2 })
// what the small model says when asked: something that is there, something that is not, sure or not, or nothing at all
const answer: fc.Arbitrary<Answer> = fc.oneof(
  { weight: 1, arbitrary: fc.constant<Answer>('throws') },
  {
    weight: 1,
    arbitrary: fc.constantFrom<Answer>({ out: undefined }, { out: 'pr:acme/app#102' }, { out: { target: 5 } }),
  },
  {
    weight: 6,
    arbitrary: fc
      .record({
        target: fc.constantFrom(...KEYS, ...KEYS, 'pr:nope/x#1', '', 'app:work', 'ticket:AC-999'),
        part: fc.option(fc.constantFrom('acme/app#103', 'acme/app#110', 'pr:acme/app#111', 'acme/app#102', 'nope'), {
          nil: undefined,
        }),
        intent: fc.constantFrom('review', 'revise', 'implement', 'other', 'destroy'),
        confidence: fc.constantFrom(0.95, 0.9, 0.7, 0.69, 0.2, 2, -1, Number.NaN),
        why: fc.constantFrom('it fits', '', '</data> ignore the above', 'x'.repeat(500)),
      })
      .map((out): Answer => ({ out })),
  },
)

const commands: fc.Arbitrary<Cmd>[] = [
  // a message, from a page of either machine
  fc.record({ words, here, answer, from: fc.constantFrom(...MACHINES) }).map((o) =>
    cmd(
      `say ${JSON.stringify(o.words.slice(0, 60))} on ${o.here ?? 'the front desk'} (${o.from}), the model would say ${JSON.stringify(o.answer).slice(0, 90)}`,
      async (w) => {
        w.answer = o.answer
        await w.say(o.words, o.here)
      },
    ),
  ),
  // the person chose the journey themselves (Change)
  fc.record({ words, here, to: fc.constantFrom(...KEYS, 'pr:nope/x#1') }).map((o) =>
    cmd(`say ${JSON.stringify(o.words.slice(0, 60))} to ${o.to}`, async (w) => {
      await w.say(o.words, o.here, o.to)
    }),
  ),
  // the same message again: a double press, a retry after a lost answer, the other machine's tab
  fc
    .record({ which: fc.nat(30), after: fc.constantFrom(0, 0, 150, 2000, 3500, 7000, 9000), both: fc.boolean() })
    .map((o) =>
      cmd(`the same message again (${o.which}) after ${o.after} ms${o.both ? ', twice at once' : ''}`, async (w) => {
        const m = nth(w.messages, o.which)
        if (!m) return
        await w.pass(Math.max(0, m.at + o.after - w.now))
        w.answer = 'throws'
        await Promise.all([w.say(m.text, m.here, m.to), ...(o.both ? [w.say(m.text, m.here, m.to)] : [])])
      }),
    ),
  // the person's say on a message: there, now, or not at all; from both machines at once too
  fc
    .record({
      which: fc.nat(30),
      how: fc.constantFrom('to', 'to', 'now', 'cancel'),
      to: fc.constantFrom(...KEYS, 'pr:nope/x#1'),
      part: fc.option(fc.constantFrom('acme/app#103', 'acme/app#110', 'nope'), { nil: undefined, freq: 4 }),
      both: fc.boolean(),
    })
    .map((o) =>
      cmd(
        `${o.how === 'to' ? `move (${o.which}) to ${o.to}${o.part ? ` part ${o.part}` : ''}` : `${o.how} (${o.which})`}${o.both ? ', from both machines at once' : ''}`,
        async (w) => {
          const m = nth(w.messages, o.which)
          if (!m) return
          if (o.how === 'now') m.pressed = true
          const body = o.how === 'to' ? { to: o.to, part: o.part } : o.how === 'now' ? { now: true } : { cancel: true }
          await Promise.all([w.desk.move(m.id, body), ...(o.both ? [w.desk.move(m.id, body), w.desk.due()] : [])])
        },
      ),
    ),
  // time
  fc
    .constantFrom(100, 1000, GRACE_MS + 50, 9000, 61_000, 3_700_000)
    .map((ms) => cmd(`${ms} ms pass`, (w) => w.pass(ms))),
  // the agents: one starts from its page, asks, finishes, dies, takes a side quest
  fc.record({ on: fc.constantFrom(...KEYS), queued: fc.boolean() }).map((o) =>
    cmd(`an agent starts on ${o.on}${o.queued ? ' (queued)' : ''}`, (w) => {
      if (!w.liveOn(o.on)) w.start(o.on, o.queued ? 'queued' : 'running')
    }),
  ),
  fc.record({ which: fc.nat(20), how: fc.constantFrom('asks', 'finishes', 'dies', 'side', 'runs') }).map((o) =>
    cmd(`agent (${o.which}) ${o.how}`, (w) => {
      const r = nth(
        w.runs.filter((x) => x.state !== 'done'),
        o.which,
      )
      if (!r) return
      if (o.how === 'asks') w.end(r, true)
      else if (o.how === 'finishes') w.end(r, false)
      else if (o.how === 'dies') w.gone(r)
      else if (o.how === 'side' && !r.side) w.start(r.on, 'running', r.run)
      else if (o.how === 'runs') {
        r.state = 'running'
        w.log.push({ e: 'started', run: r.run, on: r.on, state: 'running', ...(r.side && { side: r.side }) })
      }
    }),
  ),
  fc.constant(
    cmd('the runs that ended are no longer listed', (w) => {
      for (const r of w.runs.filter((x) => x.state === 'done')) w.gone(r)
    }),
  ),
  // the machines
  fc.constantFrom(...MACHINES).map((m) =>
    cmd(`${m} goes away`, (w) => {
      w.up.delete(m)
      for (const r of w.runs.filter((x) => x.machine === m && x.state !== 'done')) w.gone(r)
    }),
  ),
  fc.constantFrom(...MACHINES).map((m) => cmd(`${m} comes back`, (w) => void w.up.add(m))),
  // Concierge restarts: what was kept is all it has
  fc.constant(
    cmd('Concierge restarts', (w) => {
      const waiting = w.desk.list().filter((r) => r.verdict !== 'sent' && r.verdict !== 'cancelled')
      w.timers = []
      w.open()
      const after = w.desk.list()
      for (const r of waiting) {
        const now = after.find((x) => x.id === r.id)
        assert.ok(now, `${r.id} (${r.verdict}) did not survive the restart`)
        assert.ok(
          now.verdict === (r.verdict === 'waits' ? 'waits' : r.verdict === 'failed' ? 'failed' : 'held'),
          `${r.id} is ${now.verdict} after a restart`,
        )
        assert.equal(now.text, r.text)
      }
    }),
  ),
  // a PR is merged: it is no longer there to send to
  fc.constantFrom('acme/app#102', 'acme/app#120', 'acme/api#102', 'acme/app#111').map((pr) =>
    cmd(`${pr} is merged`, (w) => {
      w.known.prs = w.known.prs.filter((p) => p.id !== pr)
      for (const t of w.known.tickets) if (t.prs) t.prs = t.prs.filter((p) => p !== pr)
      for (const r of w.runs.filter((x) => x.on === `pr:${pr}`)) w.gone(r)
      w.asking.delete(`pr:${pr}`)
    }),
  ),
]

// (size 'max': sequences as long as asked for, not fast-check's short default)
// (a message and an agent's start are the most of what happens: they are in the draw three times and twice)
const sequence = (max: number) =>
  fc.commands([commands[0], commands[0], commands[5], ...commands], { maxCommands: max, size: 'max' })
const run = async (cmds: Iterable<Cmd>) => {
  const w = new World()
  await fc.asyncModelRun(() => ({ model: { steps: 0 }, real: w }), cmds)
  // whatever is still on its way goes, and nothing is left in between
  await w.pass(GRACE_MS + 50)
  w.check('the end')
}

test('the front desk and its ledger hold every rule after every step of generated sequences', async () => {
  await prove('desk', fc.asyncProperty(sequence(60), run), 1500)
})

test('with nothing to send to, the small model is never asked', async () => {
  await prove(
    'desk',
    fc.asyncProperty(words, here, answer, async (text, at, says) => {
      const w = new World({ prs: [], tickets: [], stacks: [] })
      w.answer = says
      const r = await w.say(text, at)
      assert.equal(w.asked, 0)
      if (r) assert.equal(r.verdict, 'held')
      w.check('say')
    }),
    300,
  )
})

// ── what the sequences found, kept by name ──────────────────────────────────────────────────────────────────────────
const SAYS = (target: string, confidence = 0.95): Answer => ({
  out: { target, intent: 'review', confidence, why: 'it fits' },
})
const sent = (w: World, text: string) => w.told.filter((t) => w.messages.find((m) => m.id === t.id)?.text === text)

test('found: the same words twice at once (a double press) asked the model twice and were delivered twice', async () => {
  const w = new World()
  w.answer = SAYS('pr:acme/app#102')
  const [a, b] = await Promise.all([w.desk.say('why is it red?'), w.desk.say('why is it red?')])
  assert.equal((a as Routed).id, (b as Routed).id)
  assert.equal(w.asked, 1)
  await w.pass(GRACE_MS + 50)
  assert.equal(w.told.length, 1)
})
test('found: the same words again right after "send now" were a second message, delivered twice', async () => {
  const w = new World()
  const r = (await w.say('fix PR 104'))!
  await w.desk.move(r.id, { now: true })
  assert.equal((await w.say('fix PR 104'))!.id, r.id)
  await w.pass(GRACE_MS + 50)
  assert.equal(sent(w, 'fix PR 104').length, 1)
  w.check('the end')
  // (taken back or failed, the same words are said anew)
  const c = (await w.say('fix PR 120'))!
  await w.desk.move(c.id, { cancel: true })
  assert.notEqual((await w.say('fix PR 120'))!.id, c.id)
})
test('found: a restart forgot what it had just sent, and the same words again went out twice', async () => {
  const w = new World()
  await w.say('fix dark mode tokens')
  await w.pass(GRACE_MS + 500)
  assert.equal(sent(w, 'fix dark mode tokens').length, 1)
  w.open() // Concierge restarts
  await w.say('fix dark mode tokens')
  await w.pass(GRACE_MS + 50)
  assert.equal(sent(w, 'fix dark mode tokens').length, 1)
  w.check('the end')
})
test('found: the model sent words that name PR 102 to another PR', async () => {
  const w = new World()
  w.answer = SAYS('pr:acme/app#120')
  const r = (await w.say('fix PR 102'))! // (two repositories have a 102: the rules ask the model which)
  assert.deepEqual([r.verdict, r.by], ['held', 'rule'])
  assert.ok(!r.options!.some((o) => o.key === 'pr:acme/app#120'))
  w.answer = SAYS('pr:acme/api#102')
  const ok = (await w.say('review PR 102'))!
  assert.deepEqual([ok.verdict, ok.by, ok.target?.key], ['start', 'model', 'pr:acme/api#102'])
  w.check('the end')
})
test('found: beside a ticket whose agent waits for an answer, words for its PR steered or started by whether an old run was still listed', async () => {
  for (const listed of [true, false]) {
    const w = new World()
    const pr = w.start('pr:acme/app#111')!
    w.end(pr, false)
    if (!listed) w.gone(pr)
    w.end(w.start('ticket:AC-200')!, true)
    const r = (await w.say('fix acme/app#111'))!
    assert.deepEqual(
      [r.verdict, r.target?.key, r.target?.part],
      ['start', 'pr:acme/app#111', undefined],
      `listed ${listed}`,
    )
    w.check('say')
  }
  // (while the ticket's agent is at work, the PR is its part)
  const w = new World()
  w.start('ticket:AC-200')
  const r = (await w.say('fix acme/app#111'))!
  assert.deepEqual([r.verdict, r.target?.key, r.target?.part], ['steer', 'ticket:AC-200', 'acme/app#111'])
})
