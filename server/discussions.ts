// Discussions beside a PR's or a ticket's main conversation, one per question that AI work leaves open:
//   intent         what is this meant to do: an agent works through it with you until you agree on it
//   understanding  what does it do: you ask about the change (Explain beside it), and it checks what you've got
// Each is a resumed agent session in the repository, read-only. Every turn it says where you stand (a few words), keeps
// a running summary, and, when the conclusion should change the work, the steer for the main agent; sending it is
// yours to do. Kept in the state, so a discussion survives a restart and shows on both machines.
import { reach, reachNote } from './launch.ts'
import { keptBody, missing } from './method.ts'
import { randomUUID } from 'node:crypto'
import { appendFile } from 'node:fs'
import { join } from 'node:path'
import { mine } from './perMachine.ts'
import { STATE_DIR } from './paths.ts'
import { tmpdir } from 'node:os'
import { providerFor, spawnAgent } from './providers.ts'
import { haiku, QUIET, type Cards, type IntentCard, type UnderstandingCard } from './next.ts'
import { addSpend, save as persist, state } from './store.ts'
import { stale } from './live.ts'
import { flowAsk, flowOf, type Picture } from './sequence.ts'
import { cardOf, linesOf, placeOld, type Card, type Remark } from './card.ts'
import { onText } from './chunks.ts'
// One target's cards changed: only the pages showing that target read them again (live.ts). It said '/discussions',
// and every open page read every card it had on screen again, for each chunk of a card being written anywhere.
// (A page from before this matches the longer path the same way: by prefix.)
const pathOf = (target: string) => `/discussions?target=${encodeURIComponent(target)}`
const told = (target: string) => stale(pathOf(target))
// kept, and the pages showing it read it again
const save = (target: string) => {
  persist()
  told(target)
}
// A card as it is being written: its first words, shown as they come. Held here, not in the state: each chunk (four a
// second) was a save of the whole entry, sent on to every other machine, for words that are replaced a moment later.
const drafts = new Map<string, { status?: string; short?: string }>()
// What this process is working on now. `busy` in the state outlives a restart; a card nobody is writing any more must
// not stay "writing" for ever (it did: nothing cleared it, and asking again only queued behind it).
const working = new Set<string>()
const CUT_AFTER = { refreshing: 3 * 60_000, answering: 3 * 60_000, reading: 12 * 60_000 }

export type Topic = 'intent' | 'understanding'
export type Stage = 'new' | 'open' | 'converging' | 'concluded'
export type Said = { who: 'you' | 'agent'; text: string; at: string }
export type Discussion = {
  target: string
  topic: Topic
  messages: Said[]
  stage: Stage
  status: string // where you stand, in a few words: "2 open questions", "knows the flow, not the retries"
  summary: string // what is settled so far
  steer?: string // what the main agent should do differently, once it follows from the discussion
  sentAt?: string // when you sent that steer to the main agent
  sessionId?: string
  costUsd: number
  busy?: boolean
  error?: string
  failed?: 'card' | 'answer' // what the error is about: the card couldn't be written (said on its tile), or a question couldn't be answered (said in the chat)
  busyAt?: string // when it began what it is busy with: one busy for longer than that can take was cut off (a restart)
  draft?: { status?: string; short?: string } // the card as it is being written: its first words (added when read, never stored)
  remarks?: Record<string, Remark> // what the reader said on its lines, by the line's id (card.ts linesOf): kept across rewrites
  queued?: string[] // said while it was answering: sent as its next turn
  adr?: Adr // intent's goal: the decision, as an architecture decision record
  actions?: Action[] // what it suggests doing next: a tour or view of Explain, a question for the author or the team
  prs?: { repo: string; number: number }[] // a discussion over several PRs (a stack, a ticket's PRs): which
  perPr?: PerPr[] // and what it settled for each of them
  brief?: Brief // the card: what it knows, written once per version of the work, answered from
  stale?: boolean // computed when read: the work moved on since the card was written
  staleWhy?: 'push' | 'comments' | 'change' // and what moved, where it can be told (a PR's head, or only its feedback)
  phase?: 'refreshing' | 'answering' | 'reading' // while busy: writing the card, answering from it, or reading the code
}
/** A card's knowledge of the work at one version (a PR's head and its feedback): a few words, three lines for the
 *  hover, and the full page. Questions are answered from it; a newer version writes it again first. */
// by 'agent': written by the run that read the code (its block's cards, next.ts), with `card` as it gave it; the
// older fields are filled from it, so a reader that knows only those still reads the same card
// check, edges, within: the quick card's own fields for what its picture has no place for (they were read out of `long`)
export type Brief = {
  version: string
  status: string
  short: string
  long: string
  at: string
  diagram?: Diagram
  by?: 'agent'
  card?: UnderstandingCard | IntentCard
  check?: string
  edges?: string[]
  within?: string
  flow?: Picture
  took?: Record<string, number | undefined> & { total: number }
} // took (ms): its CLI up, the API answering, thinking began, its first words, the end
/** The card as a picture: Understanding's path through the code (before → after over it), Intent's decision as a fork. */
export type Diagram =
  | { kind: 'path'; before: string; after: string; steps: { label: string; file: string; detail: string }[] }
  | {
      kind: 'fork'
      problem: string
      chosen: { label: string; why: string; story?: string }
      setAside: { label: string; why: string; story?: string }[]
      open: string[]
    }
/** What a discussion over several PRs settled for one of them: the decision as it applies there, and its agent's steer. */
export type PerPr = { number: number; decision: string; steer?: string | null; sentAt?: string }
export type Adr = {
  title: string
  status: 'proposed' | 'accepted'
  context: string
  decision: string
  consequences: string
  alternatives?: string
}
export type Action = {
  kind: 'tour' | 'business' | 'technical' | 'norms' | 'ask-author' | 'ask-community' | 'steer' | 'handover'
  label: string
  text?: string
  ticket?: string
}
/** A discussion as a page reads it (viewOf): its brief always carries the one structured card, as `view`. (Not as
 *  `card`: a page loaded before this reads `card` as an agent's own and would drop what only a quick card has.) */
export type CardView = Omit<Discussion, 'brief'> & { brief?: Brief & { view: Card } }
export type { Card, Remark }

const ACTIONS = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      kind: {
        type: 'string',
        enum: ['tour', 'business', 'technical', 'norms', 'ask-author', 'ask-community', 'steer', 'handover'],
      },
      label: { type: 'string' },
      text: { type: 'string' },
      ticket: { type: 'string' },
    },
    required: ['kind', 'label'],
  },
}
const ADR = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    status: { type: 'string', enum: ['proposed', 'accepted'] },
    context: { type: 'string' },
    decision: { type: 'string' },
    consequences: { type: 'string' },
    alternatives: { type: 'string' },
  },
  required: ['title', 'status', 'context', 'decision', 'consequences'],
}
const PER_PR = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      number: { type: 'number' },
      decision: { type: 'string' },
      steer: { type: ['string', 'null'] },
    },
    required: ['number', 'decision'],
  },
}
const schemaOf = (topic: Topic, multi: boolean) => ({
  type: 'object',
  properties: {
    reply: { type: 'string' },
    stage: { type: 'string', enum: ['open', 'converging', 'concluded'] },
    status: { type: 'string' },
    summary: { type: 'string' },
    steer: { type: ['string', 'null'] },
    actions: ACTIONS,
    ...(topic === 'intent' && { adr: ADR }),
    ...(multi && { perPr: PER_PR }),
  },
  required: [
    'reply',
    'stage',
    'status',
    'summary',
    'actions',
    ...(topic === 'intent' ? ['adr'] : []),
    ...(multi ? ['perPr'] : []),
  ],
})

// a discussion over several PRs: one decision for all of them, mapped to each
const MULTI =
  "This covers several pull requests together (a stack, bottom first, or the PRs one ticket ships as). Settle it for all of them, then map it: perPr has one entry per PR, by its number, saying what the decision (or what was understood) means for that PR, and steer (an instruction for that PR's own coding agent, if it has to change, else null). The top-level steer is null; the steers go per PR."

// how to discuss is the user's skill (method.ts); what each answer holds is this view's format
const FORMAT: Record<Topic, string> = {
  intent: [
    'Draft the decision record early with status proposed; when the developer agrees with it, set its status to accepted and the stage to concluded.',
    'actions: what to do next: ask-author (text: the question for the PR author or ticket reporter), ask-community (text: the question for the team), steer (text: what the coding agent should change). Every step your reply recommends is also one action here (a change to the work is a steer, a question is an ask): a recommendation without its action leaves the developer nothing to press. Empty only when you recommend nothing.',
    'Return: reply (markdown, at most 30 words, no headings, at most 3 bullets: the developer reads every reply in a busy chat; detail belongs in the record); stage; status (at most 6 words on where the developer stands, e.g. "2 open questions", "record agreed"; a count names what it counts, never a bare "2 open"); summary (1 or 2 plain sentences); steer (the instruction for the coding agent if the decision changes the work, else null); actions; adr.',
  ].join('\n'),
  understanding: [
    'actions: tour (take the guided tour), business, technical or norms (open that view of Explain; label says what to look at there), ask-author or ask-community (text: the question to ask), steer (text: a change for the coding agent, such as a missing test). Every step your reply recommends is also one action here.',
    'Return: reply (markdown, at most 30 words, no headings, at most 3 bullets: the developer reads every reply in a busy chat; detail belongs in the record); stage (concluded once they understand what matters); status (at most 6 words on their grasp, e.g. "knows the flow, not the retries"); summary (what they understand and what is still unclear, 1 to 3 sentences); steer (the changes collected for the coding agent, as one instruction, else null); actions.',
  ].join('\n'),
}

// either discussion can hand a task to another agent: it never says it can't
const HANDOVER =
  'handover (label: the task in 2-5 words; text: the brief for the agent that takes it: what to do, why, and what was decided here; ticket: an existing ticket id when the task belongs to one, else omit): when the developer asks to hand a task over to another agent, or a piece of work belongs outside this PR. Offering it is how you hand over: never say you cannot.'
for (const t of ['intent', 'understanding'] as const)
  FORMAT[t] = FORMAT[t].replace('Every step your reply recommends', `${HANDOVER}\nEvery step your reply recommends`)

const keyOf = (target: string, topic: Topic) => `${target}|${topic}`

/** A Work's cards, from the parts' own (before Works existed): their questions and answers together, in order, and
 *  where the latest one stood. The card itself is written again, for the whole Work, when next asked. */
export function adopt(target: string, from: string[]) {
  for (const topic of ['intent', 'understanding'] as const) {
    if (all()[keyOf(target, topic)]?.messages.length) continue
    const had = from.map((f) => all()[keyOf(f, topic)]).filter((d): d is Discussion => !!d?.messages.length)
    if (!had.length) continue
    const last = [...had].sort((a, b) => a.messages.at(-1)!.at.localeCompare(b.messages.at(-1)!.at)).at(-1)!
    const order = ['new', 'open', 'converging', 'concluded']
    all()[keyOf(target, topic)] = {
      target,
      topic,
      messages: had
        .flatMap((d) => d.messages)
        .sort((a, b) => a.at.localeCompare(b.at))
        .slice(-60),
      stage: had
        .map((d) => d.stage)
        .sort((a, b) => order.indexOf(a) - order.indexOf(b))
        .at(-1)!,
      status: last.status,
      summary: last.summary,
      steer: last.steer,
      sentAt: last.sentAt,
      adr: last.adr,
      actions: last.actions,
      costUsd: had.reduce((n, d) => n + d.costUsd, 0),
    }
  }
  save(target)
}

// --- the cards: cheap and fast. One short call (mid-size model, no tools) writes a card from what is already known;
// a question is answered from the card by the small model; only one the card can't answer reads the code (say).
const LINE =
  'The line between the two cards: a sentence that would stay true with different code is Intent; one that describes the code is Understanding.'
const CARD: Record<Topic, string> = {
  intent: `You write the Intent card of a code change, for its developer: WHY it was built this way, and whether it is what was meant. ${LINE}
status: a fact in 2 to 6 words on where the intent stands, never a headline ("Decided; 2 points open", "Approach chosen over a rewrite").
short: at most 3 plain lines, the gist a developer reads on hover.
long: markdown, about 200 words in all, these bold-labelled parts, each one full plain sentence (each part is read alone): **Problem** (what asked for it: ticket, review, incident), **Decision** (what was chosen and why), **Set aside** (the alternatives the material names and why not; never invent one), **Constraints** (the stack's direction, what reviewers agreed), **Open** (decisions nobody made yet, the review's findings and the threads still open when the material lists them, or "none").
Only what the material says; never retell what the code does.
For the card's picture, a fork: problem (one sentence), chosen (label a few words, why one sentence), setAside (0 to 3 alternatives, each label and why it was set aside, one sentence), open (0 to 3 things still open, one sentence each), within (the constraints it was decided within, one sentence, or empty). Nothing in the material for a part: leave it empty.
Say the concrete thing (a name, a number, a format) wherever the material has one: a sentence that would fit any change says nothing.`,
  understanding: `You write the Understanding card of a code change, for its developer: WHAT the change does now. ${LINE}
status: a fact in 2 to 6 words on what it does, never a headline ("3 behaviours change, tests cover 2", "4 decisions, 1 unclear").
short: at most 3 plain lines, the gist a developer reads on hover.
long: markdown, about 200 words in all, these bold-labelled parts, each one full plain sentence or a short list of them (each part is read alone): **Before → after** (behaviour), **The path** (what the change does, in the order to read it, naming the files; for a change to code: entry point → data → side effects; for a documents-only change (an ADR, docs): its decisions, each with its consequence), **Check this** (the one part to verify before trusting it; a finding of the review when the material lists one, in its own words), **Edges** (failure modes, what it doesn't cover).
Never retell why it was decided.
For the card's picture, a path: before and after (the behaviour, one sentence each), steps (in the order to read them, 3 to 5, each label a few words naming the function, piece or decision, file its repo path or empty, detail one full sentence on what happens there, with a concrete name, number or format in it), check (the one part to verify before trusting it, one sentence, the same as Check this), edges (0 to 3 things it does not cover or ways it fails, one sentence each).
${flowAsk('step')}
Say the concrete thing wherever the material has one: a sentence that would fit any change says nothing.`,
}
const str = { type: 'string' },
  why = {
    type: 'object',
    additionalProperties: false,
    required: ['label', 'why'],
    properties: { label: str, why: str },
  }
// status and short first: they are what the tile shows, and they come in first as the card is written
const msg = {
  type: 'object',
  additionalProperties: false,
  required: ['from', 'to', 'say'],
  properties: {
    from: { type: 'integer' },
    to: { type: 'integer' },
    say: str,
    mark: { type: 'string', enum: ['bad', 'new', 'changed'] },
    end: str,
    step: { type: 'integer' },
  },
}
// (optional: not in `required`; an old reader never asks for it, a model that leaves it out costs nothing)
const FLOW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['actors', 'now'],
  properties: {
    actors: { type: 'array', items: str },
    before: { type: 'array', items: msg },
    now: { type: 'array', items: msg },
  },
}
const CARD_BASE = { status: str, short: str, long: str }
const CARD_SCHEMA: Record<Topic, object> = {
  intent: {
    type: 'object',
    additionalProperties: false,
    required: ['status', 'short', 'long', 'problem', 'chosen', 'setAside', 'open', 'within'],
    properties: {
      ...CARD_BASE,
      problem: str,
      chosen: why,
      setAside: { type: 'array', items: why },
      open: { type: 'array', items: str },
      within: str,
    },
  },
  understanding: {
    type: 'object',
    additionalProperties: false,
    required: ['status', 'short', 'long', 'before', 'after', 'steps', 'check', 'edges'],
    properties: {
      ...CARD_BASE,
      before: str,
      after: str,
      steps: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['label', 'file', 'detail'],
          properties: { label: str, file: str, detail: str },
        },
      },
      check: str,
      edges: { type: 'array', items: str },
      flow: FLOW_SCHEMA,
    },
  },
}
type CardOut = {
  status: string
  short: string
  long: string
  check?: string
  edges?: string[]
  within?: string
  problem?: string
  chosen?: { label: string; why: string; story?: string }
  setAside?: { label: string; why: string; story?: string }[]
  open?: string[]
  before?: string
  after?: string
  steps?: { label: string; file: string; detail: string }[]
  flow?: unknown
}
/** The picture from what the card returned, when there is enough of it to draw. */
export function diagramOf(topic: Topic, o: CardOut): Diagram | undefined {
  if (topic === 'understanding')
    return o.steps?.length
      ? { kind: 'path', before: o.before ?? '', after: o.after ?? '', steps: o.steps.slice(0, 5) }
      : undefined
  return o.chosen?.label
    ? {
        kind: 'fork',
        problem: o.problem ?? '',
        chosen: o.chosen,
        setAside: (o.setAside ?? []).slice(0, 3),
        open: (o.open ?? []).slice(0, 3),
      }
    : undefined
}

const lead = (text: string) => {
  const w = text.replace(/[.:;,]+$/, '').split(' ')
  return (
    w
      .slice(0, 5)
      .join(' ')
      .replace(/[.:;,]+$/, '') + (w.length > 5 ? '…' : '')
  )
}
const where = (p: { file?: string; lines?: string }) => (p.file ? ` (${p.file}${p.lines ? `:${p.lines}` : ''})` : '')
/**
 * An agent's card as the card the pages read: `card` is what it wrote; status, short, long and the picture are filled
 * from it, in the shapes their readers already take (the tile, the hover, the bold-labelled parts, the answers given
 * from `long`), so nothing has to know a card's author to show it.
 */
export function briefFromCard(topic: Topic, card: UnderstandingCard | IntentCard, version: string, now: string): Brief {
  const base = { version, at: now, by: 'agent' as const, card, status: card.status }
  if (topic === 'understanding') {
    const c = card as UnderstandingCard
    return {
      ...base,
      short: c.points
        .slice(0, 2)
        .map((p) => p.text)
        .join('\n'),
      long: [
        `**Before → after** ${c.points[0].text}`,
        `**The path**\n${c.points.map((p, i) => `${i + 1}. ${p.text}${where(p)}${p.example ? ` For example: ${p.example}` : ''}`).join('\n')}`,
        ...(c.changed ? [`**Since the last version** ${c.changed}`] : []),
        ...(c.edges.length ? [`**Edges** ${c.edges.join(' ')}`] : []),
      ].join('\n'),
      diagram: {
        kind: 'path',
        before: '',
        after: c.points[0].text,
        steps: c.points.map((p) => ({ label: lead(p.text), file: p.file ?? '', detail: p.text })),
      },
    }
  }
  const c = card as IntentCard,
    chosen = c.chosen.label ? `${c.chosen.label}${c.chosen.why ? `: ${c.chosen.why}` : ''}` : ''
  return {
    ...base,
    short: [c.problem, chosen].filter(Boolean).join('\n'),
    long: [
      ...(c.problem ? [`**Problem** ${c.problem}`] : []),
      ...(chosen ? [`**Decision** ${chosen}`] : []),
      ...(c.setAside.length
        ? [`**Set aside** ${c.setAside.map((x) => `${x.label}${x.why ? ` (${x.why})` : ''}`).join('; ')}`]
        : []),
      `**Open** ${c.watch.join(' ') || 'none'}`,
      ...(c.sources.length ? [`**Sources** ${c.sources.join('; ')}`] : []),
    ].join('\n'),
    ...(c.chosen.label && {
      diagram: { kind: 'fork' as const, problem: c.problem, chosen: c.chosen, setAside: c.setAside, open: c.watch },
    }),
  }
}
/**
 * A run on `target` ended with its block: the cards it wrote become the target's, for the version the work is at now.
 * One it left out stays, and (an agent's own) is counted as written for this version too: leaving it out is its word
 * that nothing about it changed, and a run's end alone must not send the card back to the blind call.
 */
export function takeCards(target: string, cards: Cards, version: string, now = new Date().toISOString()) {
  for (const topic of ['intent', 'understanding'] as const) {
    const card = cards[topic],
      k = keyOf(target, topic),
      d = all()[k] ?? discussionsOf(target)[topic]
    if (card) {
      d.brief = briefFromCard(topic, card, version, now)
      Object.assign(d, { status: d.brief.status, summary: d.brief.short, stage: d.stage === 'new' ? 'open' : d.stage })
      // a blind call still writing it: its answer is dropped when it comes (ask's put), and the tile is free now
      if (d.busy && d.phase === 'refreshing') {
        Object.assign(d, { busy: false, phase: undefined, draft: undefined })
        drafts.delete(k)
      }
      all()[k] = d
    } else if (d.brief?.by === 'agent') d.brief.version = version
  }
  save(target)
}

/** What moved between the version a card was written for and now: a PR's head (a push), or only its feedback. */
export function movedSince(was: string, now: string): 'push' | 'comments' | 'change' {
  const a = was.split(':'),
    b = now.split(':')
  if (was.includes(',') || now.includes(',') || !/^[0-9a-f]{7,40}$/.test(a[0]) || !/^[0-9a-f]{7,40}$/.test(b[0]))
    return 'change' // several PRs, or a ticket's run
  return a[0] !== b[0] ? 'push' : 'comments'
}
const DOC = /\.(mdx?|txt|rst|adoc)$/i
/** A change that is documents only (an ADR, docs): its card is about what they decide, so they are read whole. */
export const docsOnly = (files: string[]) => files.length > 0 && files.every((f) => DOC.test(f))

const ANSWER = {
  type: 'object',
  additionalProperties: false,
  required: ['fromCard', 'answer'],
  properties: { fromCard: { type: 'boolean' }, answer: { type: 'string' } },
}
const ANSWER_SYSTEM =
  "You answer a developer's question from one card about a code change, and only from it. fromCard: true when the card holds the answer; then answer in at most 40 words of plain markdown, direct, no preamble. When the card does not hold it (it needs the code itself, or something the card never says), fromCard false and answer empty. Return only the structured output."
/** One string field of a JSON object still being written: what it says so far, or undefined before it starts. */
export function fieldSoFar(json: string, name: string): string | undefined {
  const m = new RegExp(`"${name}"\\s*:\\s*"`).exec(json)
  if (!m) return undefined
  let raw = '',
    i = m.index + m[0].length
  for (; i < json.length; i++) {
    const c = json[i]
    if (c === '\\') {
      if (i + 1 >= json.length) break
      raw += c + json[++i]
      continue
    }
    if (c === '"') break
    raw += c
  }
  try {
    return JSON.parse(`"${raw.replace(/\\u[0-9a-fA-F]{0,3}$/, '')}"`)
  } catch {
    return raw
  }
}
const repoOf = (target: string) => /^(?:pr|stack):([^#]+)#/.exec(target)?.[1]

/**
 * Ask a card (or, with no words, have it written): written again first when the work moved on since (`version`), then
 * answered from it. A question it can't answer goes to the discussion agent that reads the code (say), whose answer is
 * added to the card so the next one like it is cheap.
 */
export function ask(
  target: string,
  topic: Topic,
  text: string,
  ctx: {
    context: string
    version: string
    cwd?: string
    shared?: string
    prs?: { repo: string; number: number }[]
    agentRun?: boolean
  },
) {
  const k = keyOf(target, topic)
  const d = all()[k] ?? discussionsOf(target)[topic]
  // (busy in the state, with nobody here working on it: a restart cut it. It starts again instead of queueing behind nothing)
  if (d.busy && working.has(k)) {
    if (text) {
      d.messages.push({ who: 'you', text, at: new Date().toISOString() })
      ;(d.queued ??= []).push(text)
    }
    all()[k] = d
    save(target)
    return
  }
  // the work moved on and an agent is on it (running or queued): its card comes with its answer, written from the code.
  // Until then the card it has stays, and answers; the blind call is for a target no run is on
  const stale = !d.brief || (d.brief.version !== ctx.version && !ctx.agentRun)
  if (!text && !stale) return
  if (text) d.messages.push({ who: 'you', text, at: new Date().toISOString() })
  Object.assign(d, {
    busy: true,
    busyAt: new Date().toISOString(),
    error: undefined,
    failed: undefined,
    draft: undefined,
    phase: stale ? 'refreshing' : 'answering',
    stage: d.stage === 'new' ? 'open' : d.stage,
  })
  working.add(k)
  all()[k] = d
  save(target)
  const small = providerFor('small', repoOf(target))
  void (async () => {
    let on: 'card' | 'answer' = 'card'
    try {
      if (stale) {
        // written from what it is given, in an empty folder: no tools (each turn carried their definitions, and it could
        // wander looking for files that aren't there). Should no answer come out that way, once more with them
        const input = `${ctx.context}${ctx.shared ? `\n\n---\nSettled in the other card:\n${ctx.shared}` : ''}`
        // its status and gist show on the tile as they are written (a few times a second), the rest when it is done
        let shown = 0
        const draft = (json: string) => {
          if (json.startsWith('\u0000')) {
            marks[json.slice(1)] ??= Date.now() - t0
            return
          } // where its time went
          // whole: the card is shown now. The CLI may still take a turn after it (seconds, on the main machine) before
          // it ends with what it cost; that is only counted when it comes
          if (!done && json.trimEnd().endsWith('}')) {
            try {
              const o = JSON.parse(json) as CardOut
              if (o.status) {
                put(o)
                if (!text) Object.assign(d, { busy: false, phase: undefined })
                save(target)
                return
              }
            } catch {
              /* not yet */
            }
          }
          const status = fieldSoFar(json, 'status'),
            short = fieldSoFar(json, 'short'),
            had = drafts.get(k)
          if ((status === had?.status && short === had?.short) || Date.now() - shown < 250) return
          first ??= Date.now() - t0
          // not saved: only told, to the pages showing this target
          drafts.set(k, { status, short })
          shown = Date.now()
          told(target)
        }
        const t0 = Date.now(),
          marks: Record<string, number> = {}
        let first: number | undefined,
          done = false
        const put = (out: CardOut) => {
          done = true
          drafts.delete(k)
          if (d.brief?.by === 'agent' && d.brief.version === ctx.version) return // an agent wrote it meanwhile, from the code: that one stays
          d.brief = {
            version: ctx.version,
            status: out.status,
            short: out.short,
            long: out.long,
            at: new Date().toISOString(),
            diagram: diagramOf(topic, out),
            ...moreOf(out),
            took: { ...marks, first, shown: Date.now() - t0, total: 0 },
          }
          Object.assign(d, { status: out.status, summary: out.short, phase: text ? 'answering' : d.phase })
        }
        const { out, costUsd } = await haiku<CardOut>(
          input,
          CARD_SCHEMA[topic],
          CARD[topic],
          0.4,
          'sonnet',
          small,
          true,
          draft,
          true,
        ).catch(() =>
          haiku<CardOut>(input, CARD_SCHEMA[topic], CARD[topic], 0.4, 'sonnet', small, false, undefined, true),
        )
        if (!done) put(out)
        if (d.brief?.took && d.brief.by !== 'agent') d.brief.took.total = Date.now() - t0
        d.costUsd += costUsd
        save(target)
      }
      if (text) {
        on = 'answer'
        const { out, costUsd } = await haiku<{ fromCard: boolean; answer: string }>(
          `The ${topic} card:\n${d.brief!.long}\n\nThe developer asks:\n${text}`,
          ANSWER,
          ANSWER_SYSTEM,
          0.05,
          'haiku',
          small,
          true,
          undefined,
          true,
        )
        d.costUsd += costUsd
        if (out.fromCard && out.answer.trim())
          d.messages.push({ who: 'agent', text: out.answer.trim(), at: new Date().toISOString() })
        else {
          // beyond the card: the agent that reads the code answers, and what it says joins the card
          Object.assign(d, { busy: false, phase: undefined })
          working.delete(k)
          save(target)
          say(target, topic, text, ctx.context, ctx.cwd, ctx.shared, ctx.prs, false, (reply) => {
            if (d.brief && reply) d.brief.long = `${d.brief.long}\n\n**Asked:** ${text.slice(0, 200)}\n${reply}`
          })
          all()[k] = d
          save(target)
          return
        }
      }
    } catch (e) {
      d.error =
        `${on === 'card' ? "The card couldn't be written" : "It couldn't answer"}: ${(e as Error).message}`.slice(
          0,
          300,
        )
      d.failed = on
    }
    Object.assign(d, { busy: false, phase: undefined, draft: undefined })
    drafts.delete(k)
    working.delete(k)
    save(target)
    const next = d.queued?.splice(0)
    if (next?.length) {
      d.messages.splice(-next.length)
      ask(target, topic, next.join('\n\n'), ctx)
    }
  })()
}
const all = () => (state.discussions ??= {})

/** A target's discussions, as they stand: one per topic, empty when not started. */
export function discussionsOf(target: string): Record<Topic, Discussion> {
  const blank = (topic: Topic): Discussion => ({
    target,
    topic,
    messages: [],
    stage: 'new',
    status: 'not discussed',
    summary: '',
    costUsd: 0,
  })
  return {
    intent: all()[keyOf(target, 'intent')] ?? blank('intent'),
    understanding: all()[keyOf(target, 'understanding')] ?? blank('understanding'),
  }
}

/**
 * Your words to a discussion; the agent answers in the background (the page polls). `context` (what the work is: the
 * ticket, the PR, the main agent's last word) goes with the first message, and again when it changed since.
 */
export function say(
  target: string,
  topic: Topic,
  text: string,
  context: string,
  cwd?: string,
  shared = '',
  prs?: { repo: string; number: number }[],
  echo = true,
  then?: (reply: string) => void,
) {
  const k = keyOf(target, topic)
  const d = all()[k] ?? discussionsOf(target)[topic]
  // still answering: this waits its turn and goes right after (the other discussion is not held up either way)
  if (d.busy && working.has(k)) {
    d.messages.push({ who: 'you', text, at: new Date().toISOString() })
    ;(d.queued ??= []).push(text)
    all()[k] = d
    save(target)
    return
  }
  const first = !d.sessionId
  const multi = !!prs && prs.length > 1
  if (multi) d.prs = prs
  if (echo) d.messages.push({ who: 'you', text, at: new Date().toISOString() })
  Object.assign(d, {
    busy: true,
    busyAt: new Date().toISOString(),
    phase: 'reading',
    error: undefined,
    failed: undefined,
    stage: d.stage === 'new' ? 'open' : d.stage,
  })
  all()[k] = d
  save(target)
  const how = keptBody(topic)
  if (!how) {
    d.busy = false
    d.error = missing(topic)
    d.failed = 'answer'
    save(target)
    return
  }
  working.add(k)
  // what the other discussion settled goes with every message: it may have moved since
  const prompt = `${first ? `${context}\n\n---\n\n` : ''}${shared ? `Settled in the other discussion:\n${shared}\n\n---\n\n` : ''}${text}`
  const sessionId = d.sessionId ?? randomUUID()
  // (for the launcher's register, launches.ts: what it is about and what you asked)
  const work = {
    label: topic === 'intent' ? 'Discussing the intent' : 'Discussing how it works',
    about: target,
    asked: text,
  }
  const child = spawnAgent(
    providerFor('review'),
    [
      '-p',
      prompt,
      '--output-format',
      'json',
      '--json-schema',
      JSON.stringify(schemaOf(topic, multi)),
      '--append-system-prompt',
      `${how}\n\n${FORMAT[topic]}${multi ? `\n${MULTI}` : ''}${reachNote('discussion', repoOf(target) ?? prs?.[0]?.repo)}`,
      // it reads code and git; connectors only the ones you let into discussions (Settings → Connections): each starts
      // before its first word and its tools' definitions go with every turn, ~3s and ~6x the cost a turn (launch.ts reach)
      ...reach({
        purpose: 'discussion',
        provider: providerFor('review'),
        repo: repoOf(target) ?? prs?.[0]?.repo,
        allowed: [
          'Read',
          'Grep',
          'Glob',
          'Bash(git diff:*)',
          'Bash(git log:*)',
          'Bash(git show:*)',
          'Bash(git fetch:*)',
        ],
      }),
      '--disable-slash-commands',
      '--setting-sources',
      '',
      // Sonnet: a discussion is many short turns, and the default (largest) model spends a turn's budget before answering
      '--model',
      'sonnet',
      '--max-budget-usd',
      '1',
      ...(first ? ['--session-id', sessionId] : ['--resume', sessionId]),
    ],
    { cwd: cwd ?? tmpdir(), env: { ...process.env, ...QUIET }, purpose: 'discussion', work },
  )
  let out = '',
    err = ''
  onText(child.stdout, (c) => {
    out += c
  })
  onText(child.stderr, (c) => {
    err = (err + c).slice(-400)
  })
  const began = Date.now()
  let done = false
  const finish = (fail?: string) => {
    if (done) return // (its error came first: the close after it says nothing more)
    done = true
    d.busy = false
    d.phase = undefined
    working.delete(k)
    // how long an answer took, kept on this machine with what is used (usage.jsonl): the number to bring down
    appendFile(
      mine(join(STATE_DIR, 'usage.jsonl')),
      JSON.stringify({
        at: new Date().toISOString(),
        what: `answer:${topic}${fail ? ':failed' : ''}`,
        id: target,
        s: Math.round((Date.now() - began) / 1000),
      }) + '\n',
      () => {},
    )
    if (fail) {
      d.error = fail
      d.failed = 'answer'
      save(target)
      return
    }
    try {
      const m = JSON.parse(out.trim().split('\n').pop()!) as {
        structured_output?: {
          reply: string
          stage: Stage
          status: string
          summary: string
          steer?: string | null
          actions?: Action[]
          adr?: Adr
          perPr?: PerPr[]
        }
        total_cost_usd?: number
        result?: string
      }
      const o = m.structured_output
      if (!o) throw new Error(m.result || 'no answer')
      d.messages.push({ who: 'agent', text: o.reply, at: new Date().toISOString() })
      then?.(o.reply)
      Object.assign(d, {
        sessionId,
        stage: o.stage,
        status: o.status,
        summary: o.summary,
        actions: o.actions ?? [],
        costUsd: d.costUsd + (m.total_cost_usd ?? 0),
        ...(o.adr && { adr: o.adr }),
      })
      // a new steer is a new thing to send; the same one already sent stays sent
      if (o.steer && o.steer !== d.steer) Object.assign(d, { steer: o.steer, sentAt: undefined })
      // per PR: a steer that changed is to send again; one sent and unchanged stays sent
      if (o.perPr)
        d.perPr = o.perPr.map((x) => {
          const was = d.perPr?.find((y) => y.number === x.number)
          return { ...x, sentAt: was && was.steer === x.steer ? was.sentAt : undefined }
        })
    } catch (e) {
      d.error = `The agent's answer couldn't be read: ${(e as Error).message}`.slice(0, 300)
      d.failed = 'answer'
    }
    save(target)
    // what was said while it answered: one turn for all of it, already in the conversation
    const next = d.queued?.splice(0)
    if (next?.length) say(target, topic, next.join('\n\n'), context, cwd, shared, prs, false)
  }
  child.on('error', (e) => finish(e.message))
  child.on('close', (code) => finish(code && !out.trim() ? err || `it stopped (${code})` : undefined))
}

/**
 * A reply the app already has (the stored tour, tourReply.ts): the two messages are added, its action offered, and no
 * run starts. Nothing is spent. A discussion that is busy answering is left alone (false), so its turn is not mixed up.
 */
export function sayLocal(target: string, topic: Topic, text: string, reply: string, actions: Action[]): boolean {
  const k = keyOf(target, topic)
  const d = all()[k] ?? discussionsOf(target)[topic]
  if (d.busy) return false
  const at = new Date().toISOString()
  d.messages.push({ who: 'you', text, at }, { who: 'agent', text: reply, at })
  Object.assign(d, { stage: d.stage === 'new' ? 'open' : d.stage, actions, error: undefined, failed: undefined })
  all()[k] = d
  save(target)
  return true
}

/** What a discussion settled, for the other one and the main chat: its summary, and its record once it has one. */
export function settled(d: Discussion): string {
  if (!d.messages.length) return ''
  return (
    `${d.topic === 'intent' ? 'Intent' : 'Understanding'} (${d.status}): ${d.summary}` +
    (d.adr
      ? `\nDecision record (${d.adr.status}): ${d.adr.title}. Decision: ${d.adr.decision} Consequences: ${d.adr.consequences}`
      : '') +
    (d.perPr?.length ? `\nFor each PR: ${d.perPr.map((x) => `#${x.number}: ${x.decision}`).join('; ')}` : '')
  )
}

/** You sent its steer to the main agent. */
export function markSent(target: string, topic: Topic, number?: number) {
  const d = all()[keyOf(target, topic)]
  if (!d) return
  const at = new Date().toISOString()
  if (number === undefined) d.sentAt = at
  else {
    const x = d.perPr?.find((y) => y.number === number)
    if (x) x.sentAt = at
  }
  save(target)
}

/** Start the discussion over: its messages, summary and session go. */
// (keep: the version the work is at. A card an agent wrote for it stays: the blind call that follows a Start over
// knows less than the run that read the code did)
export function reset(target: string, topic: Topic, keep?: string) {
  const k = keyOf(target, topic),
    b = all()[k]?.brief,
    remarks = all()[k]?.remarks
  delete all()[k]
  drafts.delete(k)
  if (b?.by === 'agent' && b.version === keep)
    all()[k] = { ...discussionsOf(target)[topic], stage: 'open', status: b.status, summary: b.short, brief: b }
  // what the reader said on its lines is theirs: starting the card over doesn't drop it
  if (remarks && Object.keys(remarks).length) all()[k] = { ...(all()[k] ?? discussionsOf(target)[topic]), remarks }
  save(target)
}

// --- how a page reads a discussion -----------------------------------------------------------------------------------

/**
 * A discussion as a page shows it: its brief with the one structured card (card.ts), whether the work moved on since
 * (`version`: what the work is at now), the draft being written, and `busy` only while somebody is on it: one busy for
 * longer than its work can take, on a machine that isn't doing it, was cut off, and says so.
 */
export function viewOf(d: Discussion, version?: string, now = Date.now()): CardView {
  const k = keyOf(d.target, d.topic),
    { brief, draft: _stored, ...rest } = d
  const since = d.busyAt ? now - Date.parse(d.busyAt) : undefined
  // (no busyAt: set busy by a machine from before this, or one cut before it; it is nobody's work here)
  const busy = !!d.busy && (working.has(k) || (since !== undefined && since < CUT_AFTER[d.phase ?? 'answering']))
  const cut = !!d.busy && !busy && since !== undefined
  const stale = !!brief && !!version && brief.version !== version
  const draft = busy ? drafts.get(k) : undefined
  return {
    ...rest,
    busy,
    ...(busy ? {} : { phase: undefined }),
    ...(cut &&
      !d.error &&
      (d.phase === 'refreshing'
        ? { error: 'It was cut off before it finished (a restart). Write it again.', failed: 'card' as const }
        : { error: 'The answer was cut off (a restart). Ask again.', failed: 'answer' as const })),
    ...(draft && { draft }),
    stale,
    ...(stale && { staleWhy: movedSince(brief.version, version!) }),
    ...(brief && { brief: { ...brief, view: cardOf(d.topic, brief) } }),
  }
}
/** The quick card's own fields beside its picture. */
const moreOf = (o: CardOut) => ({
  ...(flowOf(o.flow, o.steps?.length) && { flow: flowOf(o.flow, o.steps?.length) }),
  ...(o.check?.trim() && { check: o.check.trim() }),
  ...(o.edges?.length && {
    edges: o.edges
      .map((x) => x.trim())
      .filter(Boolean)
      .slice(0, 3),
  }),
  ...(o.within?.trim() && { within: o.within.trim() }),
})

// --- remarks: what the reader says on a card's lines --------------------------------------------------------------------

const stored = (target: string, topic: Topic) => (all()[keyOf(target, topic)] ??= discussionsOf(target)[topic])
/** A remark on one line (by its id), with the line as it read; no words takes it off. Changing one already sent makes it new again. */
export function remark(
  target: string,
  topic: Topic,
  line: string,
  text: string,
  on = '',
  now = new Date().toISOString(),
) {
  const words = text.trim().slice(0, 2000)
  if (!words && !all()[keyOf(target, topic)]?.remarks?.[line]) return
  const d = stored(target, topic),
    had = d.remarks?.[line]
  if (!words) delete d.remarks![line]
  else if (had?.text !== words)
    (d.remarks ??= {})[line] = {
      text: words,
      on: on.replace(/\s+/g, ' ').trim().slice(0, 400) || had?.on || '',
      at: now,
    }
  save(target)
}
const REMARK_SYSTEM = `You answer a reader's short remark on one line of a card that explains a piece of work (a pull request or a ticket).
Answer in one or two short sentences, plain words, no preamble, no praise, no repeating the remark. Say what is so; when you cannot tell from the card, say what would settle it.
"steer": only when the remark means the work itself should change (something to fix, add, drop or check in the code or the plan), one imperative sentence the work's agent can act on as it stands, naming the file or the thing. Otherwise leave it out. A question, an agreement or a note is not a steer.`
const REMARK_SCHEMA = {
  type: 'object',
  properties: { answer: { type: 'string' }, steer: { type: 'string' } },
  required: ['answer'],
  additionalProperties: false,
}
/**
 * Your words on a line, answered there: a short exchange kept with the line, answered by the small model from the card
 * (cents, seconds, no agent run). An answer that means the work should change carries a steer, and the steer is offered
 * as a step of the PR's or ticket's plan (steersOf) until its agent has run.
 */
export function remarkSay(
  target: string,
  topic: Topic,
  line: string,
  text: string,
  on = '',
  now = new Date().toISOString(),
): Promise<void> {
  const words = text.trim().slice(0, 600)
  if (!words) return Promise.resolve()
  const d = stored(target, topic),
    had = d.remarks?.[line]
  const r: Remark = ((d.remarks ??= {})[line] = {
    ...had,
    text: words,
    on: on.replace(/\s+/g, ' ').trim().slice(0, 400) || had?.on || '',
    at: now,
    sentAt: now,
    busy: true,
    said: [
      ...(had?.said ?? (had?.text ? [{ by: 'you' as const, text: had.text, at: had.at }] : [])),
      { by: 'you' as const, text: words, at: now },
    ].slice(-12),
  })
  save(target)
  const card = d.brief
    ? linesOf(cardOf(topic, d.brief))
        .map((l) => `- ${l.text}`)
        .join('\n')
    : '(no card written yet)'
  const prompt = `The ${topic === 'intent' ? 'Intent (how it was done and why)' : 'Understanding (what the change is)'} card:\n${card}\n\nThe line the remark is on:\n"${r.on}"\n\nThe exchange on this line so far:\n${r.said!.map((t) => `${t.by === 'you' ? 'Reader' : 'You'}: ${t.text}`).join('\n')}\n\nAnswer the reader's last remark.`
  return haiku<{ answer: string; steer?: string }>(prompt, REMARK_SCHEMA, REMARK_SYSTEM, 0.03)
    .then(
      ({ out, costUsd, provider, tokens }) => {
        if (costUsd) addSpend(costUsd, provider, tokens)
        const at = new Date().toISOString(),
          steer = out.steer?.replace(/\s+/g, ' ').trim().slice(0, 300)
        r.said = [
          ...r.said!,
          {
            by: 'agent' as const,
            text:
              String(out.answer ?? '')
                .trim()
                .slice(0, 500) || 'Noted.',
            at,
          },
        ].slice(-12)
        if (steer) r.steer = { text: steer, at }
      },
      (e: Error) => {
        r.said = [
          ...r.said!,
          {
            by: 'agent' as const,
            text: `Not answered: ${String(e.message).split('\n')[0].slice(0, 160)}`,
            at: new Date().toISOString(),
          },
        ]
      },
    )
    .finally(() => {
      delete r.busy
      save(target)
    })
}
/** The steers remarks put into the plan on these targets, newest first: each with the line it came from. */
export function steersOf(targets: string[], since = ''): { text: string; at: string; on: string }[] {
  const out: { text: string; at: string; on: string }[] = []
  for (const t of targets)
    for (const topic of ['intent', 'understanding'] as const)
      for (const r of Object.values(all()[keyOf(t, topic)]?.remarks ?? {}))
        if (r.steer && r.steer.at > since) out.push({ ...r.steer, on: r.on })
  return out.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 3)
}
/** The remarks a browser kept before they were stored here (by the line's own words), taken once onto the card's lines. */
export function takeOldRemarks(
  target: string,
  topic: Topic,
  old: Record<string, string>,
  now = new Date().toISOString(),
) {
  if (!old || typeof old !== 'object' || !Object.values(old).some((v) => typeof v === 'string' && v.trim())) return
  const d = stored(target, topic)
  d.remarks = placeOld(d.brief ? linesOf(cardOf(topic, d.brief)) : [], d.remarks ?? {}, old, now)
  save(target)
}
/** The remarks not sent yet went to the agent. */
export function remarksSent(target: string, topic: Topic, now = new Date().toISOString()) {
  const d = all()[keyOf(target, topic)]
  if (!d?.remarks) return
  for (const r of Object.values(d.remarks)) r.sentAt ??= now
  save(target)
}
