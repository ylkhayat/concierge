// The front desk: the chat box with no agent focused. Words typed there go to the server, which routes them (steers the agent
// already on it, starts a new one, or holds them when unsure: dev/overhaul/front-desk.md). Every running agent is a JOURNEY
// with a seat in the strip left of the box; exactly one thing is focused at a time, an agent or the front desk, and only the
// person's own actions move the focus (a click, Tab, Esc; never what is typed). The focus is not kept anywhere: it IS the item
// the box is bound to, so opening a PR whose agent runs focuses that agent, and closing it is the front desk again.
// Pure rules (desk.test.ts): the seats, the Tab order, what Esc and a message do, the words of a receipt and of the
// speedometer. AgentStrip.tsx draws it, useDesk.ts reads and writes it, ChatDock.tsx binds it.

// ── the contract (dev/overhaul/front-desk.md; the server's types, said again here until both halves are on one branch) ──
export type Journey = {
  key: string // pr:… | ticket:… | stack:…
  kind: 'pr' | 'ticket' | 'stack'
  id: string // the PR id, ticket id or stack key
  label: string // "PR #102", "AC-200", "Stack app#103"
  title?: string
  run?: string // the live run's key (none: nothing runs, the journey is only a known target)
  state: 'running' | 'queued' | 'asks' | 'idle'
  intent?: string
  doing?: string
  since?: string
  members?: string[] // a stack's PR ids; a ticket's PR ids
  worktree?: string
  machine?: string
  costUsd?: number
  tokensPerMin?: number // over the last minute; 0 when idle; absent when not known
}
export type Target = { key: string; kind: Journey['kind']; id: string; label: string; part?: string }
export type Routed = {
  id: string
  text: string
  at: string
  verdict: 'steer' | 'start' | 'held' | 'sent' | 'cancelled' | 'failed'
  target?: Target
  run?: string
  intent?: string
  by: 'rule' | 'model' | 'you'
  why: string
  sendAt?: string // steer/start: when the server sends it unless changed
  options?: (Target | undefined)[] // held: where it could go, best first
  error?: string
}
export type FrontDesk = { ledger: Journey[]; routed: Routed[]; rate: { tokensPerMin: number; usdPerHour?: number } }

// ── journeys and their seats ────────────────────────────────────────────────────────────────────────────────────────
/** How many seats the strip draws; the journeys past them are a count ("+8") and the popover's rows. */
export const SEATS = 4

/** A journey with an agent on it: at work, in the queue, or waiting for the person. A known target with no run has no seat. */
export const live = (j: Journey): boolean => !!j.run && j.state !== 'idle'

/** The page a journey opens (the shell goes to PRs and tickets: a stack is opened at its first PR), none when it has no page. */
export function pageOf(j: Pick<Journey, 'kind' | 'id' | 'members'>): { go: 'pr' | 'ticket'; id: string } | undefined {
  if (j.kind === 'pr') return { go: 'pr', id: j.id }
  if (j.kind === 'ticket') return { go: 'ticket', id: j.id }
  return j.members?.[0] ? { go: 'pr', id: j.members[0] } : undefined
}

/**
 * The seats, kept still: a journey keeps the seat it was given for as long as it lives, so nothing reorders while you Tab and
 * an agent that ends moves no other. Its seat is taken by the first journey waiting past the strip (nothing on screen moves:
 * a count changes), else by the next newcomer, else it stays empty. Newcomers come oldest first; past the strip the list is
 * simply in order of arrival. `prev`: the seats as they were (`undefined`: an empty one).
 */
export function seat(
  prev: readonly (string | undefined)[],
  ledger: readonly Journey[],
  max = SEATS,
): (string | undefined)[] {
  const alive = ledger
    .filter(live)
    .sort((a, b) => (a.since ?? '9').localeCompare(b.since ?? '9') || a.key.localeCompare(b.key))
    .map((j) => j.key)
  const on = new Set(alive)
  const kept = new Set(prev.filter((k): k is string => !!k && on.has(k)))
  const shown: (string | undefined)[] = prev.slice(0, max).map((k) => (k && on.has(k) ? k : undefined))
  const waiting = [
    ...prev.slice(max).filter((k): k is string => !!k && on.has(k)),
    ...alive.filter((k) => !kept.has(k)),
  ]
  for (let i = 0; i < max && waiting.length; i++) if (shown[i] === undefined) shown[i] = waiting.shift()
  const all = [...shown, ...waiting]
  while (all.length && all.at(-1) === undefined) all.pop()
  return all
}

/** The Tab order: the seated journeys that have a page, in the order of their seats. */
export function orderOf(seats: readonly (string | undefined)[], ledger: readonly Journey[]): string[] {
  const by = new Map(ledger.map((j) => [j.key, j]))
  return seats.filter((k): k is string => !!k && !!by.get(k) && !!pageOf(by.get(k)!))
}

// ── the focus ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** What is focused: the front desk (nothing is open), an agent (the open item is a live journey's), or an item nobody works on. */
export type Focus = { at: 'desk' } | { at: 'agent'; key: string } | { at: 'item' }
export const DESK: Focus = { at: 'desk' }

/** The focus, read off the item the box is bound to (`here`: the dock's key of the open page: a PR's id, a ticket's id,
 *  `stack:<key>`). A PR that belongs to a ticket's or a stack's journey focuses that journey. */
export function focusOf(ledger: readonly Journey[], here: string | undefined): Focus {
  if (!here) return DESK
  const mine = (j: Journey) => (j.kind === 'stack' ? `stack:${j.id}` === here : j.id === here)
  const j = ledger.find((x) => live(x) && mine(x)) ?? ledger.find((x) => live(x) && !!x.members?.includes(here))
  return j ? { at: 'agent', key: j.key } : { at: 'item' }
}

/**
 * Tab (and Shift+Tab, `back`): the front desk, then each agent in the order of the seats, then the front desk again.
 * From an item nobody works on, Tab goes to the first agent and Shift+Tab to the last. No agents: `undefined`, and the
 * key is the browser's.
 */
export function step(order: readonly string[], focus: Focus, back = false): Focus | undefined {
  if (!order.length) return undefined
  const ring: Focus[] = [DESK, ...order.map((key): Focus => ({ at: 'agent', key }))]
  if (focus.at === 'item') return back ? ring.at(-1) : ring[1]
  // (an agent that has just ended is no longer in the order: from it, as from the front desk)
  const i = focus.at === 'agent' ? order.indexOf(focus.key) + 1 : 0
  return ring[(i + (back ? ring.length - 1 : 1)) % ring.length]
}

/** Esc in the box, after its menus, the card and a move's Back: from an agent, the front desk. Elsewhere it is not the desk's. */
export const escOf = (focus: Focus): 'desk' | undefined => (focus.at === 'agent' ? 'desk' : undefined)

/** Whether a journey's agent may move the page (the cursor, a tour, the Board's choreography): only the one the box is bound
 *  to. `here` and `subject` are the dock's keys. An agent that is not focused shows a badge on its seat instead. */
export const mayMove = (here: string | undefined, subject: string): boolean => here === subject

// ── a message ───────────────────────────────────────────────────────────────────────────────────────────────────────
// a question about the app ("what needs me", "why did 104 fail?") is the assistant's, as it was; an instruction is routed
const ASKS = /^(what|whats|what's|why|how|where|which|who|when|is|are|does|did|can i|should i|was|wie|warum|wo|wer)\b/i
/** Words that ask rather than tell: the assistant answers them (the server's router has no verdict for an answer). */
export const isQuestion = (text: string): boolean => {
  const t = text.trim()
  return /\?\s*$/.test(t) || ASKS.test(t)
}

/**
 * What a message does, given the focus. At the front desk of a server that has one: an instruction is routed, a question is
 * the assistant's. With an agent focused, an item open, or on an older server: what the box did before there was a desk
 * (`today`: the agent of the page, or the assistant where no page has the box).
 */
export function sendOf(o: { on: boolean; focus: Focus; text: string }): 'route' | 'today' {
  if (!o.on || o.focus.at !== 'desk') return 'today'
  return o.text.trim() && !isQuestion(o.text) ? 'route' : 'today'
}

// ── the receipt ─────────────────────────────────────────────────────────────────────────────────────────────────────
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const part = (t: Target) => (t.part ? `PR #${t.part.split('#').pop()} of ${t.label}` : t.label)

/** One line for what the front desk decided: "→ PR #102 · steering its agent", "→ AC-200 · new agent". */
export function receiptOf(r: Routed): string {
  const to = r.target ? part(r.target) : 'nowhere yet'
  switch (r.verdict) {
    case 'steer':
      return `→ ${to} · steering its agent`
    case 'start':
      return `→ ${to} · new agent`
    case 'held':
      return `Held · “${cut(r.text, 28)}”`
    case 'sent':
      return `Sent → ${to}`
    case 'cancelled':
      return 'Not sent'
    case 'failed':
      return `Not sent: ${r.error ?? 'it failed'}`
  }
}

/** The whole seconds left before the server sends it (0: it is going now). */
export const leftOf = (r: Pick<Routed, 'sendAt'>, now: number): number =>
  r.sendAt ? Math.max(0, Math.ceil((Date.parse(r.sendAt) - now) / 1000)) : 0

/** The message whose receipt the box shows: the newest one decided and not yet sent. */
export const pendingOf = (routed: readonly Routed[]): Routed | undefined =>
  [...routed].filter((r) => r.verdict === 'steer' || r.verdict === 'start').sort((a, b) => b.at.localeCompare(a.at))[0]

/** The messages waiting at the front desk for the person, oldest first. */
export const heldOf = (routed: readonly Routed[]): Routed[] =>
  routed.filter((r) => r.verdict === 'held').sort((a, b) => a.at.localeCompare(b.at))

/** Where else a message could go (Change, and a held message's choices): its own options first, then the agents at work,
 *  then the other known targets; never where it already goes; at most `max`. */
export function placesFor(r: Routed, ledger: readonly Journey[], max = 6): Target[] {
  const out: Target[] = []
  const seen = new Set<string>(r.target && r.verdict !== 'held' ? [`${r.target.key}|${r.target.part ?? ''}`] : [])
  const add = (t: Target | undefined) => {
    if (!t || seen.has(`${t.key}|${t.part ?? ''}`)) return
    seen.add(`${t.key}|${t.part ?? ''}`)
    out.push(t)
  }
  for (const t of r.options ?? []) add(t)
  for (const j of [...ledger.filter(live), ...ledger.filter((x) => !live(x))])
    add({ key: j.key, kind: j.kind, id: j.id, label: j.label })
  return out.slice(0, max)
}

/** What the person tells the server about a routed message (POST /api/frontdesk/:id). */
export const sayTo = (t: Target): { to: string; part?: string } => ({ to: t.key, ...(t.part && { part: t.part }) })

// ── the speedometer ─────────────────────────────────────────────────────────────────────────────────────────────────
/** Tokens a minute in at most four characters, for a slot that never changes width: "0", "840", "8.5k", "12k", "124k", "1.2M". */
export function rateOf(n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n)) return '–'
  const v = Math.max(0, Math.round(n))
  if (v < 1000) return String(v)
  if (v < 9950) return `${(v / 1000).toFixed(1)}k`
  if (v < 999_500) return `${Math.round(v / 1000)}k`
  if (v < 9_950_000) return `${(v / 1_000_000).toFixed(1)}M`
  return `${Math.min(999, Math.round(v / 1_000_000))}M`
}
/** "$3.10/h" (none when the server does not say). */
export const costOf = (usd: number | undefined): string | undefined =>
  usd === undefined || !Number.isFinite(usd) ? undefined : `$${usd.toFixed(2)}/h`

/** A seat's few characters: "#102", "AC-200" (a stack by its first number: its name is the tip's). */
export function shortOf(j: Pick<Journey, 'kind' | 'id' | 'label'>): string {
  if (j.kind === 'ticket') return j.id
  const n = /#(\d+)$/.exec(j.id) ?? /#(\d+)/.exec(j.label)
  return n ? `#${n[1]}` : j.label
}

/** What a journey's agent is doing, in the watch's plain words. */
export function wordsOf(j: Pick<Journey, 'state' | 'doing' | 'intent'>): string {
  if (j.state === 'asks') return 'waiting for you'
  if (j.state === 'queued') return 'waiting for a machine'
  const d = (j.doing ?? j.intent ?? '').trim().toLowerCase()
  return d ? cut(d, 32) : 'working'
}

/** Where a run is stopped: the Agents page's own cancel (components/Running.tsx baseOf), from the run's key. */
export const stopPath = (run: string): string =>
  run.startsWith('exec:') ? `/exec/${run.slice(5)}/cancel` : `/prs/${encodeURIComponent(run)}/cancel`
