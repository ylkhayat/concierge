// The dock's instant intent router, tier 0: anchored rules over the page's own whitelist. Pure and synchronous (under 1 ms,
// no I/O, no model): the text you type is read as "go there" only when the WHOLE of it says so, in the words (English,
// German, Arabic transliteration) a person uses for it, and what it names is something this page really offers. Anything
// else is a message to the agent, as it always was. A wrong move costs you your place; a message sent costs nothing, so
// "send" is the default and navigation must earn it: an anchored match, a whitelisted target, a target that is not where
// you already are, and a confidence over the threshold (design: intent-router-design.md).
// Nothing here builds a URL or reads free-form targets from a model: `validateRoute` re-checks every route (the tier-0 ones
// too) against the whitelists, and the caller navigates through the shell's own handlers.

export type TargetKind = 'pane' | 'pr' | 'ticket' | 'settings' | 'filter'
export type Target = { kind: TargetKind; id?: string }
export type Route = {
  decision: 'send' | 'navigate' | 'both'
  target?: Target
  confidence: number // 0..1
  why: string // short, for logs and the chip's tip
  tier: 0 | 1
}

/** What the page offers: the whitelist every target is checked against. */
export type RouteCtx = {
  page: string // 'pr' | 'ticket' | 'stack' | 'plan' | 'work' | 'inbox' | …
  mode?: string // the pane or slide shown now
  panes: readonly string[] // the panes this page offers, in their tab order (relative moves walk it)
  prs: readonly string[] // the pull requests that exist (ids as the shell names them: 'owner/repo#12', or a bare number)
  tickets: readonly string[]
  settings: readonly string[] // 'index' (Settings itself) and the pages' ids
  filters: readonly string[] // the list's filters, a fixed enum ('list' is "back to the list")
  here?: { pr?: string; ticket?: string } // the item open now (not a target)
}

/** Thresholds: at or over NAV, it moves; from CHIP to NAV, it sends and offers a one-tap chip; under CHIP, it sends. */
export const NAV = 0.95
export const CHIP = 0.75
const MAX = 200 // longer words are a message, not a command

const SEND: Route = { decision: 'send', confidence: 0, why: 'not a navigation', tier: 0 }
const send = (why: string): Route => ({ ...SEND, why })

// ── words ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const VERBS = [
  // English
  'show me',
  'show',
  'open up',
  'open',
  'opne',
  'opn',
  'go to',
  'goto',
  'take me to',
  'take me back to',
  'switch to',
  'bring up',
  'jump to',
  'navigate to',
  'back to',
  'return to',
  "what's in",
  'whats in',
  // German
  'zeig mir',
  'zeige mir',
  'zeig',
  'zeige',
  'öffne',
  'oeffne',
  'gehe zu',
  'geh zu',
  'wechsle zu',
  'zurück zu',
  'zurueck zu',
  'zurück zur',
  'zurück zum',
  'zurueck zur',
  'zurueck zum',
  'weiter zum',
  'weiter zur',
  'weiter zu',
  // Arabic, transliterated
  'iftah',
  'ifta7',
  'warrini',
  'warini',
  'ruh3 lel',
  'ruh3 la',
  'ruh3',
  'rou7 lel',
  'yalla',
  'khodni 3ala',
  'khodni la',
]
const ARTICLES = ['the', 'a', 'an', 'das', 'den', 'die', 'dem', 'der', 'el', 'al', 'lel', 'lil']
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const alt = (xs: readonly string[]) =>
  [...xs]
    .sort((a, b) => b.length - a.length)
    .map(esc)
    .join('|')
const HEAD = new RegExp(`^(?:(${alt(VERBS)})\\s+)?(?:(?:${alt(ARTICLES)})\\s+)?(.+)$`)
const SUFFIX = /\s+(?:tab|tabs|view|pane|page|feed|results?|seite|ansicht|settings?|einstellungen)$/

const PANES: Record<string, readonly string[]> = {
  board: ['board', 'bord', 'boards'],
  check: ['check', 'checks', 'ci', 'chekc', 'chek', 'check results', 'ci results'],
  explain: ['explain', 'explanation', 'explanations', 'erklärung', 'erklaerung'],
  activity: ['activity', 'aktivität', 'aktivitaet', 'activity feed'],
  stack: ['stack'],
  domain: ['domain'],
  description: ['description', 'desc', 'beschreibung'],
  turns: ['turns', 'turn'],
}
const PANE_WORD = new Map<string, string>()
for (const [id, ws] of Object.entries(PANES)) for (const w of ws) PANE_WORD.set(w, id)
const FUZZY = [...PANE_WORD.keys()].filter((w) => w.length >= 4)

/** The order panes are walked in by next/previous (the tabs: slides first, then the panes). */
const ORDER = ['activity', 'board', 'explain', 'check', 'stack', 'domain', 'description', 'turns', 'ticket']
const NEXT = new Set(['next', 'nächsten', 'naechsten', 'nächste', 'naechste', 'weiter'])
const PREV = new Set(['previous', 'prev', 'vorherigen', 'vorherige', 'letzten'])
const LIST = new Set(['list', 'work list', 'liste', 'the list', 'arbeitsliste', 'inbox list'])
const SETTING_WORD: Record<string, string> = {
  settings: 'index',
  setting: 'index',
  einstellungen: 'index',
  preferences: 'index',
}
const FILTER_WORD: Record<string, string> = {
  red: 'red',
  failing: 'red',
  'failing prs': 'red',
  'red prs': 'red',
  waiting: 'waiting',
  'waiting on me': 'waiting',
}

/** Damerau-Levenshtein distance up to 1 (an insert, a delete, a swap or a replaced letter). */
export function near(a: string, b: string): boolean {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  const x = a.slice(i),
    y = b.slice(i)
  if (a.length === b.length)
    return x.slice(1) === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2))
  return a.length > b.length ? x.slice(1) === y : x === y.slice(1)
}

/** Lower case, one space, no polite padding, no trailing punctuation. */
export function normalise(raw: string): string {
  return raw
    .normalize('NFC')
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/\b(?:please|pls|plz|bitte|kindly)\b/g, ' ')
    .replace(/^\s*(?:could|can|would) you\s+/, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s.!?…,;:]+$/, '')
    .trim()
}

type Hit = { target: Target; confidence: number; why: string }
type Part = { verb?: string; phrase: string }

const part = (n: string): Part | undefined => {
  const ich = /^ich will (?:das |den |die )?(.+) sehen$/.exec(n)
  if (ich) return { verb: 'ich will', phrase: ich[1] }
  const m = HEAD.exec(n)
  return m ? { verb: m[1], phrase: m[2] } : undefined
}

function resolve(p: Part, ctx: RouteCtx): Hit | Route | undefined {
  const verbed = !!p.verb
  let phrase = p.phrase.trim()
  const strong = verbed ? 0.99 : undefined // a verb and a known target
  // an id: a PR by its number, a ticket by its key
  const pr = /^(?:(?:pr|pull request|pullrequest)\s*#?\s*|#\s*)(\d{1,7})$/.exec(phrase)
  if (pr) {
    const hits = ctx.prs.filter((id) => id === pr[1] || id.endsWith(`#${pr[1]}`))
    if (hits.length !== 1) return send(hits.length ? 'more than one PR has that number' : `no PR ${pr[1]} here`)
    const explicit = /^(?:pr|pull)/.test(phrase)
    return { target: { kind: 'pr', id: hits[0] }, confidence: strong ?? (explicit ? 0.96 : 0.8), why: `PR ${pr[1]}` }
  }
  const tk = /^(?:ticket\s+)?([a-z]{2,6} ?\d{1,6})$/.exec(phrase)
  if (tk && /\d/.test(tk[1])) {
    const key = tk[1].replace(/^([a-z]+) ?(\d+)$/, '$1-$2').toUpperCase()
    const hit = ctx.tickets.find((id) => id.toUpperCase() === key)
    if (!hit) return send(`no ticket ${key} here`)
    return {
      target: { kind: 'ticket', id: hit },
      confidence: strong ?? (phrase.startsWith('ticket') ? 0.96 : 0.8),
      why: key,
    }
  }
  // the way back to the list
  if (!verbed && /^(?:go back|geh zurück|geh zurueck)$/.test(phrase))
    return { target: { kind: 'filter', id: 'list' }, confidence: 0.96, why: 'back' }
  const back = /^(?:back|zurück|zurueck|ruh3|return)$/.test(phrase)
  if (back && !verbed) return { target: { kind: 'filter', id: 'list' }, confidence: 0.9, why: 'back' }
  if (LIST.has(phrase) && verbed && /back|zur|ruh3|return/.test(p.verb!))
    return { target: { kind: 'filter', id: 'list' }, confidence: 0.99, why: 'back to the list' }
  const strip = phrase.replace(SUFFIX, '')
  const suffixed = strip !== phrase
  // settings: itself, or one of its pages
  if (SETTING_WORD[strip] && (verbed || suffixed))
    return { target: { kind: 'settings', id: 'index' }, confidence: strong ?? 0.96, why: 'Settings' }
  if (ctx.settings.includes(strip) && (verbed || suffixed) && strip !== 'index')
    return { target: { kind: 'settings', id: strip }, confidence: strong ?? 0.96, why: `Settings: ${strip}` }
  // next and previous
  const rel = /^(\S+?)(?: (?:tab|pane|view))?$/.exec(strip)?.[1]
  if (rel && (NEXT.has(rel) || PREV.has(rel))) {
    const order = ctx.panes.slice().sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
    const at = order.indexOf(ctx.mode ?? '')
    const to = at < 0 ? undefined : order[at + (NEXT.has(rel) ? 1 : -1)]
    if (!to) return send('no pane that way')
    return {
      target: { kind: 'pane', id: to },
      confidence: verbed || suffixed ? 0.99 : 0.9,
      why: NEXT.has(rel) ? 'next pane' : 'previous pane',
    }
  }
  // a pane by name
  const word = strip.replace(/^pr /, (m) => (PANE_WORD.has(strip.slice(m.length)) ? '' : m))
  let id = PANE_WORD.get(word)
  let fuzzy = false
  if (!id && word.length >= 4) {
    const f = FUZZY.find((w) => near(w, word))
    if (f) {
      id = PANE_WORD.get(f)
      fuzzy = true
    }
  }
  if (id) {
    const conf = verbed || suffixed ? (fuzzy ? 0.96 : 0.99) : fuzzy ? 0.7 : 0.8
    return {
      target: { kind: 'pane', id },
      confidence: suffixed && !verbed ? Math.min(conf, 0.96) : conf,
      why: `${id} pane`,
    }
  }
  return undefined
}

const FILTER = /^(?:filter(?: the list)? to|show only|nur) (.+)$/

/** What the words name, as a Hit (a target and how sure), or a send with its reason. */
function read(n: string, ctx: RouteCtx): Hit | Route | undefined {
  const f = FILTER.exec(n)
  if (f) {
    const id = FILTER_WORD[f[1]]
    return id ? { target: { kind: 'filter', id }, confidence: 0.99, why: `filter: ${id}` } : undefined
  }
  const p = part(n)
  return p ? resolve(p, ctx) : undefined
}
const isHit = (x: Hit | Route | undefined): x is Hit => !!x && 'target' in x && !('decision' in x)
const CLAUSE = /\s(?:and then|and|then|und dann|und)\s/g

/** The whole text as a Route: the router's tier 0. */
export function route0(text: string, ctx: RouteCtx): Route {
  if (!text || text.length > MAX || /[\n\r]/.test(text.trim()) || text.trim().startsWith('/'))
    return send('not a short single line')
  const n = normalise(text)
  if (!n) return send('empty')
  // "show me the board you drew": asks about the board and wants it open: both
  const drew =
    /^(show me|show|open|zeig mir|zeig) (?:the |das )?(\w+?)(?: tab| view)? you (?:drew|made|wrote|created|generated|drew up)(?: earlier| before| last time)?$/.exec(
      n,
    )
  if (drew) {
    const h = resolve({ verb: drew[1], phrase: drew[2] }, ctx)
    if (isHit(h))
      return {
        decision: 'both',
        target: h.target,
        confidence: Math.min(h.confidence, 0.97),
        why: `${h.why}, and a question`,
        tier: 0,
      }
  }
  // a navigation with a clause beside it ("open the board and tell me why", "rebase, then go to the board"): both
  for (const m of n.matchAll(CLAUSE)) {
    const left = n.slice(0, m.index),
      right = n.slice(m.index + m[0].length)
    const l = part(left),
      r = part(right)
    const lh = l?.verb ? read(left, ctx) : undefined,
      rh = r?.verb ? read(right, ctx) : undefined
    if (isHit(lh) && !isHit(rh) && !rh && right.split(' ').length >= 1)
      return {
        decision: 'both',
        target: lh.target,
        confidence: Math.min(lh.confidence, 0.97),
        why: `${lh.why}, then the rest`,
        tier: 0,
      }
    if (isHit(rh) && !isHit(lh) && !lh && !left.includes('?'))
      return {
        decision: 'both',
        target: rh.target,
        confidence: Math.min(rh.confidence, 0.97),
        why: `${rh.why}, after the rest`,
        tier: 0,
      }
  }
  const h = read(n, ctx)
  if (!h) return send('no navigation in it')
  if (!isHit(h)) return h
  return { decision: 'navigate', target: h.target, confidence: h.confidence, why: h.why, tier: 0 }
}

/** Every route is checked against what the page offers; any failure makes it a plain send. Run for tier 0 and for
 *  anything that comes from elsewhere (the server re-runs it on a model's answer: never trust a free-form target). */
export function validateRoute(r: Route, ctx: RouteCtx): Route {
  if (r.decision === 'send') return r
  const t = r.target
  const no = (why: string): Route => ({ decision: 'send', confidence: 0, why, tier: r.tier })
  if (!t || typeof t.kind !== 'string') return no('no target')
  if (!(r.confidence >= 0 && r.confidence <= 1)) return no('bad confidence')
  const id = t.id
  switch (t.kind) {
    case 'pane':
      if (!id || !ctx.panes.includes(id)) return no('the page has no such pane')
      if (id === ctx.mode) return no('already there')
      return r
    case 'pr':
      if (!id || !ctx.prs.includes(id)) return no('no such PR')
      if (id === ctx.here?.pr) return no('already there')
      return r
    case 'ticket':
      if (!id || !ctx.tickets.includes(id)) return no('no such ticket')
      if (id === ctx.here?.ticket) return no('already there')
      return r
    case 'settings':
      if (!id || !ctx.settings.includes(id)) return no('no such settings page')
      return r
    case 'filter':
      if (!id || !ctx.filters.includes(id)) return no('no such filter')
      return r
    default:
      return no('unknown target')
  }
}

export type Decision = {
  action: 'send' | 'navigate' | 'both'
  target?: Target
  chip?: Target // 0.75 to 0.95: sent as it is, with a one-tap "Open Board?"
  route: Route
}

/** The final say: thresholds over a validated route. The chip never navigates by itself. */
export function decide(text: string, ctx: RouteCtx, classify: (t: string, c: RouteCtx) => Route = route0): Decision {
  let r: Route
  try {
    r = validateRoute(classify(text, ctx), ctx)
  } catch {
    r = send('the router failed')
  }
  if (r.decision !== 'send' && r.confidence >= NAV) return { action: r.decision, target: r.target, route: r }
  if (r.decision !== 'send' && r.confidence >= CHIP) return { action: 'send', chip: r.target, route: r }
  return { action: 'send', route: r }
}

/** One id per submit: whatever a router says late is for a submit that is gone, and may only become a chip. */
let seq = 0
export const newRouteId = () => `r${++seq}`
export function once() {
  const done = new Set<string>()
  return (id: string): boolean => {
    if (done.has(id)) return false
    done.add(id)
    if (done.size > 50) done.delete(done.values().next().value as string)
    return true
  }
}

/** The label of what a target is, for the "Moved to Board" note and the chip. */
export function nameOf(t: Target, label: (t: Target) => string | undefined = () => undefined): string {
  const l = label(t)
  if (l) return l
  if (t.kind === 'filter') return t.id === 'list' ? 'the list' : `the ${t.id} filter`
  if (t.kind === 'settings') return t.id === 'index' ? 'Settings' : `Settings: ${t.id}`
  if (t.kind === 'pr') return `PR ${t.id?.split('#').pop()}`
  if (t.kind === 'ticket') return t.id ?? 'ticket'
  return (t.id ?? '').replace(/^./, (c) => c.toUpperCase())
}
