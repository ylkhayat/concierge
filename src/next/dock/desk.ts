// The front desk: the chat box with no agent focused. Words typed there go to the server, which routes them (steers the agent
// already on it, starts a new one, or holds them when unsure: dev/overhaul/front-desk.md). Every running agent is a JOURNEY
// with a seat in the strip left of the box; exactly one thing is focused at a time, an agent or the front desk, and only the
// person's own actions move the focus (a click, Tab, Esc; never what is typed). The focus is not kept anywhere: it IS the item
// the box is bound to, so opening a PR whose agent runs focuses that agent, and closing it is the front desk again.
// Pure rules (desk.test.ts): the seats, the Tab order, what Esc and a message do, the words of a receipt and of the
// speedometer. presence/AgentSwitch.tsx draws it, useDesk.ts reads and writes it, ChatDock.tsx binds it.

// ── the contract (dev/overhaul/front-desk.md): the server's own types ──
import { afterMove, opened, plain } from '../../../shared/deskWords.ts'
import type { FrontDesk, Journey, Routed, Target } from '../../../shared/frontDesk.ts'
export type { FrontDesk, Journey, Routed, Target }

// ── journeys and their seats ────────────────────────────────────────────────────────────────────────────────────────
/** A guide's seat (guides.ts): the assistant walking the person through something, a journey like an agent's but of the page's
 *  own, with its step count and its colour. It is never a place words are sent to. */
export type GuideSeat = {
  key: string // guide:<n>
  kind: 'guide'
  id: string
  label: string
  title?: string // what was asked
  run: string
  state: 'running' | 'queued' // walking or thinking on screen; waiting for the person to come back to it
  since?: string
  step?: { i: number; n: number } // "1/3"
  hue: number
  page: string // the dock's key of the page it walks
}
/** Who has a seat in the strip: an agent's journey, or a guide. */
export type Seated = Journey | GuideSeat
export const isGuide = (j: Pick<Seated, 'kind'> | undefined): j is GuideSeat => j?.kind === 'guide'

/** How many seats the strip draws; the journeys past them are a count ("+8") and the popover's rows. */
export const SEATS = 3

/** A journey with an agent on it: at work, in the queue, or waiting for the person. A known target with no run has no seat. */
export const live = (j: Pick<Seated, 'run' | 'state'>): boolean => !!j.run && j.state !== 'idle'

/** The page a journey opens (the shell goes to PRs and tickets: a stack is opened at its first PR), none when it has no page. */
export function pageOf(
  j: Pick<Journey, 'kind' | 'id' | 'members'> | GuideSeat,
): { go: 'pr' | 'ticket'; id: string } | undefined {
  if (j.kind === 'guide') return undefined // (its page is any page of the app: ChatDock goes there by its key)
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
  ledger: readonly Seated[],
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

/** The Tab order: the seated journeys that have a page (a guide always has: the one it walks), in the order of their seats. */
export function orderOf(seats: readonly (string | undefined)[], ledger: readonly Seated[]): string[] {
  const by = new Map(ledger.map((j) => [j.key, j]))
  return seats.filter((k): k is string => !!k && !!by.get(k) && (isGuide(by.get(k)) || !!pageOf(by.get(k)!)))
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

/**
 * Alt+Shift+↓ / ↑: the next (or, `back`, the previous) agent that waits on the person, in the order of the seats, round and
 * round; the front desk is not in this ring. From the front desk or an item nobody works on: the first (the last). Nobody
 * waits, or only the one already focused: `undefined`, and nothing happens.
 */
export function stepAsks(
  order: readonly string[],
  asks: (key: string) => boolean,
  focus: Focus,
  back = false,
): Focus | undefined {
  const n = order.length
  if (!n) return undefined
  const at = focus.at === 'agent' ? order.indexOf(focus.key) : -1
  for (let i = 1; i <= n; i++) {
    // (from nowhere in the order: the first going on, the last going back)
    const k = order[((((at < 0 ? (back ? n : -1) : at) + (back ? -i : i)) % n) + n) % n]
    if (asks(k)) return focus.at === 'agent' && k === focus.key ? undefined : { at: 'agent', key: k }
  }
  return undefined
}

/** Esc in the box, after its menus, the card and a move's Back: from an agent, the front desk. Elsewhere it is not the desk's. */
export const escOf = (focus: Focus): 'desk' | undefined => (focus.at === 'agent' ? 'desk' : undefined)

/** Whether a journey's agent may move the page (the cursor, a tour, the Board's choreography): only the one the box is bound
 *  to, and only while no guide has the page. `here` and `subject` are the dock's keys. An agent that is not focused shows a
 *  badge on its seat instead. */
export const mayMove = (here: string | undefined, subject: string): boolean => here === subject && !wheel.guide
/** Who has the wheel besides the box's own agent: the guide that is shown (guides.ts writes it). While one is, no agent moves
 *  the page: two things never move it at once. */
export const wheel: { guide?: string } = {}

// ── a message ───────────────────────────────────────────────────────────────────────────────────────────────────────
// a question about the app ("what needs me", "why did 104 fail?") is the assistant's, as it was; an instruction is routed
/** The words a question opens with (English, a little German). */
export const ASK_WORDS =
  "what|whats|what's|why|how|where|which|who|when|is|are|does|did|can i|should i|was|wie|warum|wo|wer".split('|')
const ASKS = new RegExp(`^(${ASK_WORDS.join('|')})\\b`, 'i')
/** Words that ask rather than tell: the assistant answers them (the server's router has no verdict for an answer). */
export const isQuestion = (text: string): boolean => {
  // (what wraps the words and what opens them is not what they are: “so why is it red”, "ok, how do I merge")
  return /\?\s*$/.test(plain(text)) || ASKS.test(opened(text)) || afterMove(text).some((t) => ASKS.test(t))
}

/**
 * (Kept for what still reads it: who gets a message is wheel.ts now, on every page.)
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
/** The message is new work (server/frontDesk.ts `newWork`): its ticket is made when it is sent. */
export const isNewWork = (r: Pick<Routed, 'target' | 'options' | 'made'>) =>
  !!r.made || r.target?.kind === 'new' || r.options?.[0]?.kind === 'new'

export function receiptOf(r: Routed): string {
  const to = r.target ? part(r.target) : 'nowhere yet'
  switch (r.verdict) {
    case 'steer':
      return `→ ${to} · steering its agent`
    case 'start':
      return r.target?.kind === 'new'
        ? `→ ${to} · starting an agent`
        : r.continues // (it worked on this before: the same agent goes on, with what it knows)
          ? `→ ${to} · continuing its agent`
          : `→ ${to} · new agent`
    case 'held':
      return isNewWork(r) ? 'New task · which repository?' : `Held · “${cut(r.text, 28)}”`
    case 'sent':
      // (new work: the receipt names the ticket that was made for it)
      return !isNewWork(r)
        ? `Sent → ${to}`
        : /^DRAFT-\d+$/.test(r.target?.id ?? '') // (publishing is off: the task is held here, server/drafts.ts)
          ? `${to} held here · agent started`
          : `${to} created · agent started`
    case 'waits':
      return `Held for ${to} · sent when it stops`
    case 'cancelled':
      return 'Not sent'
    case 'failed':
      return `${isNewWork(r) ? 'Could not start' : 'Not sent'}: ${r.error ?? 'it failed'}`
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
export function placesFor(r: Routed, ledger: readonly Journey[], max = 6, repos: readonly string[] = []): Target[] {
  const out: Target[] = []
  const seen = new Set<string>(r.target && r.verdict !== 'held' ? [`${r.target.key}|${r.target.part ?? ''}`] : [])
  const add = (t: Target | undefined) => {
    if (!t || seen.has(`${t.key}|${t.part ?? ''}`)) return
    seen.add(`${t.key}|${t.part ?? ''}`)
    out.push(t)
  }
  for (const t of r.options ?? []) add(t)
  // new work is always a door: a ticket made in a repository, and an agent on it (at most three, so agents stay in reach)
  for (const repo of repos.slice(0, 3))
    add({ key: `new:${repo}`, kind: 'new', id: repo, label: `New task in ${repo.split('/').pop()}` })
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
export function shortOf(j: Pick<Journey, 'kind' | 'id' | 'label'> | GuideSeat): string {
  // a guide by how far along it is ("1/3"): tabular, so a step moves nothing
  if (j.kind === 'guide') return j.step ? `${j.step.i + 1}/${j.step.n}` : j.label
  if (j.kind === 'ticket') return j.id
  const n = /#(\d+)$/.exec(j.id) ?? /#(\d+)/.exec(j.label)
  return n ? `#${n[1]}` : j.label
}

/** What a journey's agent is doing, in the watch's plain words. */
export function wordsOf(j: Pick<Journey, 'state' | 'doing' | 'intent'> | GuideSeat): string {
  if ('hue' in j)
    return j.step
      ? `step ${j.step.i + 1} of ${j.step.n}`
      : j.state === 'running'
        ? 'looking at the page'
        : 'waiting for you'
  if (j.state === 'asks') return 'waiting for you'
  if (j.state === 'queued') return 'waiting for a machine'
  const d = (j.doing ?? j.intent ?? '').trim().toLowerCase()
  return d ? cut(d, 32) : 'working'
}

/** Where a run is stopped: the Agents page's own cancel (components/Running.tsx baseOf), from the run's key. */
export const stopPath = (run: string): string =>
  run.startsWith('exec:') ? `/exec/${run.slice(5)}/cancel` : `/prs/${encodeURIComponent(run)}/cancel`
