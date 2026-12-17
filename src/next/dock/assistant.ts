// The assistant in the dock, without a screen: the call to POST /assistant/ask (server/routes/assistant.ts) and its stream, what
// to do with the answer's intents (small chips the person presses, each one through the dock's own navigation, never a path),
// when words go to the assistant instead of an agent, and the card's state kept per page. Pure but for `askServer` (fetch);
// the pieces are tested on their own (assistant.test.ts). The card (AssistantCard.tsx) only draws this state.
import type { NavAction, NavCtx } from './nav.ts'
import { routeCtxOf } from './nav.ts'
import { validateRoute, type Route, type Target } from './route.ts'

// ── what the server says (shared/api.ts AssistantAsk; server/assistant.ts) ──────────────────────────────────────────
export const OFFERS = ['rerun-ci', 'fix-ci', 'explain'] as const
export type OfferAction = (typeof OFFERS)[number]
export type Intent =
  | { kind: 'open-pr'; id: string }
  | { kind: 'open-ticket'; id: string }
  | { kind: 'open-pane'; pane: string }
  | { kind: 'open-settings'; page?: string; search?: string }
  | { kind: 'filter-work'; list: 'pr' | 'ticket'; query: string }
  | { kind: 'offer'; action: OfferAction; id: string }
export type Cost = { usd: number; provider: string; model?: string; tokens?: number; cached?: boolean }
export type Answer = {
  ok: true
  answer: string
  intents: Intent[]
  cost: Cost
  capped?: 'day' | 'question'
  dropped: number
  truncated?: boolean
}
export type Unavailable = { ok: false; unavailable: true; why: string; message: string }
export type Reply = Answer | Unavailable
/** One line of the stream: the answer so far, then the whole reply. */
export type Line = { partial: string } | { done: Reply }

/** Splits a stream into its lines of JSON: what is whole is returned, what is cut off is kept for the next chunk. A line that
 *  is not JSON, or says nothing we know, is skipped. */
export function lines(buf: string, chunk: string): { events: Line[]; rest: string } {
  const parts = (buf + chunk).split('\n')
  const rest = parts.pop() ?? ''
  const events: Line[] = []
  for (const l of parts) {
    if (!l.trim()) continue
    let j: unknown
    try {
      j = JSON.parse(l)
    } catch {
      continue
    }
    const o = (j && typeof j === 'object' ? j : {}) as Record<string, unknown>
    if (typeof o.partial === 'string') events.push({ partial: o.partial })
    else if (o.done && typeof o.done === 'object') events.push({ done: o.done as Reply })
  }
  return { events, rest }
}

// ── when words go to the assistant ───────────────────────────────────────────────────────────────────────────────────
/** The question after an explicit ask: `? why is this red`, `?why`, `/ask why…`. `''` is the prefix with nothing after it. */
export function askOf(text: string): string | undefined {
  const t = text.trim()
  const m = /^(?:\?|\/ask(?=\s|$))\s*([\s\S]*)$/i.exec(t)
  return m ? m[1].trim() : undefined
}
export type AskPlan = { kind: 'ask'; text: string } | { kind: 'empty' } | { kind: 'not' }
/**
 * Who gets the words, once the slash commands and the router's tier 0 have had their say (they never wait on this):
 * an explicit `?` or `/ask` always asks the assistant; plain words ask it only where no agent has the box (a list with
 * nothing open, Agents, Standup, Settings…) and only when they are not the answer to an agent's question.
 */
export function planAsk(text: string, o: { agent: boolean; answering: boolean }): AskPlan {
  const q = askOf(text)
  if (q !== undefined) return q ? { kind: 'ask', text: q } : { kind: 'empty' }
  const t = text.trim()
  if (!o.agent && !o.answering && t && !t.startsWith('/')) return { kind: 'ask', text: t }
  return { kind: 'not' }
}

// ── an intent as a chip ──────────────────────────────────────────────────────────────────────────────────────────────
export type ChipIcon = 'pr' | 'ticket' | 'pane' | 'settings' | 'filter' | 'ci' | 'fix' | 'explain'
export type AnswerChip =
  | { id: string; icon: ChipIcon; label: string; kind: 'go'; action: NavAction }
  | { id: string; icon: ChipIcon; label: string; kind: 'offer'; action: OfferAction; pr: string }
const OFFER_LABEL: Record<OfferAction, { label: string; icon: ChipIcon }> = {
  'rerun-ci': { label: 'Re-run CI', icon: 'ci' },
  'fix-ci': { label: 'Fix CI', icon: 'fix' },
  explain: { label: 'Re-explain', icon: 'explain' },
}
const ok = (nav: NavCtx, t: Target) =>
  validateRoute(
    { decision: 'navigate', target: t, confidence: 1, why: 'a chip', tier: 0 } satisfies Route,
    routeCtxOf(nav, nav.shell.dest),
  ).decision === 'navigate'

/**
 * What the person may press, from the intents the server sent. The server checked them; the page checks again against what
 * it offers now (an id that is not here, a pane this page has not, the place you are already at: no chip). Navigation chips
 * carry a NavAction for the dock's own `perform`; nothing here makes a path.
 */
export function chipsOf(intents: Intent[], nav: NavCtx): AnswerChip[] {
  const out: AnswerChip[] = []
  const num = (id: string) => id.split('#').pop() ?? id
  for (const i of intents) {
    switch (i.kind) {
      case 'open-pr':
        if (ok(nav, { kind: 'pr', id: i.id }))
          out.push({
            id: `pr:${i.id}`,
            icon: 'pr',
            label: `PR ${num(i.id)}`,
            kind: 'go',
            action: { kind: 'pr', id: i.id },
          })
        break
      case 'open-ticket':
        if (ok(nav, { kind: 'ticket', id: i.id }))
          out.push({
            id: `ticket:${i.id}`,
            icon: 'ticket',
            label: i.id,
            kind: 'go',
            action: { kind: 'ticket', id: i.id },
          })
        break
      case 'open-pane': {
        const label = nav.page?.panes.find((p) => p.id === i.pane)?.label
        if (label && ok(nav, { kind: 'pane', id: i.pane }))
          out.push({ id: `pane:${i.pane}`, icon: 'pane', label, kind: 'go', action: { kind: 'pane', id: i.pane } })
        break
      }
      case 'open-settings': {
        const page = i.page ?? (i.search ? nav.find?.(i.search)[0]?.page : undefined)
        if (i.page && !ok(nav, { kind: 'settings', id: i.page })) break // a page that is not there
        if (page && !ok(nav, { kind: 'settings', id: page })) break
        const name = page ? nav.shell.settings.find((s) => s.id === page)?.label : undefined
        out.push({
          id: `settings:${page ?? ''}`,
          icon: 'settings',
          label: name ? `Settings: ${name}` : 'Settings',
          kind: 'go',
          action: { kind: 'settings', ...(page && { page }) },
        })
        break
      }
      case 'filter-work': {
        // the list's own filter is not wired to the dock yet: the chip takes you to the list, says what was looked for
        const here = nav.shell.dest === 'work'
        if (here || !nav.shell.dests.some((d) => d.id === 'work')) break
        out.push({
          id: `filter:${i.list}:${i.query}`,
          icon: 'filter',
          label: `${i.list === 'pr' ? 'PRs' : 'Tickets'}${i.query ? `: ${i.query.slice(0, 24)}` : ''}`,
          kind: 'go',
          action: { kind: 'dest', id: 'work' },
        })
        break
      }
      case 'offer':
        if (OFFERS.includes(i.action) && nav.shell.prs.some((p) => p.id === i.id))
          out.push({
            id: `offer:${i.action}:${i.id}`,
            ...OFFER_LABEL[i.action],
            kind: 'offer',
            action: i.action,
            pr: i.id,
          })
        break
    }
  }
  return out
}

/** The offer's call: the existing action route of a pull request (server/app/stackMoves.ts), as the page's own buttons make it. */
export const offerCall = (pr: string, action: OfferAction) => ({
  path: `/prs/${encodeURIComponent(pr)}/actions`,
  body: { action, scope: 'this' as const },
})

/** The cost, small, for Advanced: "$0.0042 · haiku · 812 tokens", or "cached" when nothing was spent. */
export function costLine(c: Cost): string {
  const usd = c.cached || !c.usd ? 'cached' : c.usd < 0.01 ? `$${c.usd.toFixed(4)}` : `$${c.usd.toFixed(2)}`
  return [usd, c.model ?? c.provider, c.tokens ? `${c.tokens.toLocaleString('en-US')} tokens` : '']
    .filter(Boolean)
    .join(' · ')
}
/** A capped answer's one quiet word. */
export const cappedNote = (c: 'day' | 'question' | undefined) =>
  c === 'day' ? 'That used the rest of today’s share' : c === 'question' ? 'A costly one: ask smaller' : ''

// ── the card's state ─────────────────────────────────────────────────────────────────────────────────────────────────
export type CardState = 'thinking' | 'streaming' | 'done' | 'unavailable' | 'stopped' | 'failed'
export type Turn = { q: string; a: string }
export type Card = {
  key: string // the page it was asked on: the card is not shown on another
  q: string
  state: CardState
  text: string
  intents: Intent[]
  cost?: Cost
  capped?: 'day' | 'question'
  truncated?: boolean
  message?: string // why it is unavailable or failed: one quiet line
  turns: Turn[] // before this one, oldest first (history for the next question)
}
export const HISTORY = 3
export const historyOf = (c: Card | undefined, key: string): Turn[] =>
  c && c.key === key
    ? [...c.turns, ...(c.state === 'done' && c.text ? [{ q: c.q, a: c.text }] : [])].slice(-HISTORY)
    : []

export type AskReq = {
  text: string
  page: { view: string; target?: string; mode?: string }
  model?: { account: string; model?: string }
  history?: Turn[]
}
export type Sender = (req: AskReq, signal: AbortSignal, onPartial: (so: string) => void) => Promise<Reply>

/** The call, streaming: resolves to the reply, rejects when stopped (AbortError) or when the server is not reachable. */
export const askServer: Sender = async (req, signal, onPartial) => {
  const { roleHeader } = await import('../../lib.ts')
  const r = await fetch('/api/assistant/ask?stream=1', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...roleHeader() },
    body: JSON.stringify(req),
    signal,
  })
  if (!r.ok || !r.body)
    throw new Error(r.status === 400 ? 'That could not be sent.' : `The assistant answered ${r.status}`)
  const rd = r.body.getReader(),
    dec = new TextDecoder()
  let buf = '',
    done: Reply | undefined
  for (;;) {
    const { value, done: end } = await rd.read()
    if (value) {
      const got = lines(buf, dec.decode(value, { stream: true }))
      buf = got.rest
      for (const e of got.events) 'partial' in e ? onPartial(e.partial) : (done = e.done)
    }
    if (end) break
  }
  // a last line without its newline
  for (const e of lines(buf, '\n').events) if ('done' in e) done = e.done
  if (!done) throw new Error('The assistant stopped before it answered.')
  return done
}

/** The card's store: one card, for one page. A new question on the page keeps the last three as history; a page change drops it. */
export function createAssistant(send: Sender = askServer) {
  let card: Card | undefined
  let ctl: AbortController | undefined
  const subs = new Set<() => void>()
  const set = (c: Card | undefined) => {
    card = c
    subs.forEach((f) => f())
  }
  const patch = (p: Partial<Card>) => card && set({ ...card, ...p })
  const store = {
    get: () => card,
    subscribe(f: () => void) {
      subs.add(f)
      return () => void subs.delete(f)
    },
    /** Asks. A question while one is under way stops that one first (it is the older words). */
    async ask(key: string, req: AskReq): Promise<void> {
      ctl?.abort()
      const mine = (ctl = new AbortController())
      const turns = historyOf(card, key)
      set({ key, q: req.text, state: 'thinking', text: '', intents: [], turns })
      const live = () => card?.key === key && ctl === mine && !mine.signal.aborted
      try {
        const r = await send({ ...req, ...(turns.length && { history: turns }) }, mine.signal, (so) => {
          if (live()) patch({ state: 'streaming', text: so })
        })
        if (!live()) return
        if (r.ok)
          patch({
            state: 'done',
            text: r.answer,
            intents: r.intents,
            cost: r.cost,
            capped: r.capped,
            truncated: r.truncated,
          })
        else patch({ state: 'unavailable', message: r.message, text: '', intents: [] })
      } catch (e) {
        if (mine.signal.aborted || !live()) return
        patch({ state: 'failed', message: e instanceof Error ? e.message : 'The assistant could not answer just now.' })
      }
    },
    /** Stop: what was written stays, marked stopped. */
    stop() {
      if (!card || (card.state !== 'thinking' && card.state !== 'streaming')) return false
      ctl?.abort()
      patch({ state: 'stopped' })
      return true
    },
    /** Close: the card goes (and an answer under way is stopped). True when there was a card. */
    close() {
      if (!card) return false
      ctl?.abort()
      set(undefined)
      return true
    },
    /** The page changed: a card of another page goes. */
    forget(key: string) {
      if (card && card.key !== key) store.close()
    },
  }
  return store
}
export type Assistant = ReturnType<typeof createAssistant>
