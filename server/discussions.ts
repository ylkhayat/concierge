// Discussions beside a PR's or a ticket's main conversation, one per question that AI work leaves open:
//   intent         what is this meant to do: an agent works through it with you until you agree on it
//   understanding  what does it do: you ask about the change (Explain beside it), and it checks what you've got
// Each is a resumed agent session in the repository, read-only. Every turn it says where you stand (a few words), keeps
// a running summary, and, when the conclusion should change the work, the steer for the main agent; sending it is
// yours to do. Kept in the state, so a discussion survives a restart and shows on both machines.
import { reach, reachNote } from './launch.ts'
import { keptBody, missing } from './method.ts'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { providerFor, spawnAgent } from './providers.ts'
import { haiku, QUIET } from './next.ts'
import { save as persist, state } from './store.ts'
import { stale } from './live.ts'
// kept, and every open page showing it reads it again (live.ts)
const save = () => { persist(); stale('/discussions') }

export type Topic = 'intent' | 'understanding'
export type Stage = 'new' | 'open' | 'converging' | 'concluded'
export type Said = { who: 'you' | 'agent'; text: string; at: string }
export type Discussion = {
  target: string; topic: Topic
  messages: Said[]
  stage: Stage
  status: string // where you stand, in a few words: "2 open questions", "knows the flow, not the retries"
  summary: string // what is settled so far
  steer?: string // what the main agent should do differently, once it follows from the discussion
  sentAt?: string // when you sent that steer to the main agent
  sessionId?: string; costUsd: number; busy?: boolean; error?: string
  draft?: { status?: string; short?: string } // the card as it is being written: its first words, shown as they come
  queued?: string[] // said while it was answering: sent as its next turn
  adr?: Adr // intent's goal: the decision, as an architecture decision record
  actions?: Action[] // what it suggests doing next: a tour or view of Explain, a question for the author or the team
  prs?: { repo: string; number: number }[] // a discussion over several PRs (a stack, a ticket's PRs): which
  perPr?: PerPr[] // and what it settled for each of them
  brief?: Brief // the card: what it knows, written once per version of the work, answered from
  stale?: boolean // computed when read: the work moved on since the card was written
  phase?: 'refreshing' | 'answering' | 'reading' // while busy: writing the card, answering from it, or reading the code
}
/** A card's knowledge of the work at one version (a PR's head and its feedback): a few words, three lines for the
 *  hover, and the full page. Questions are answered from it; a newer version writes it again first. */
export type Brief = { version: string; status: string; short: string; long: string; at: string; diagram?: Diagram; took?: Record<string, number | undefined> & { total: number } } // took (ms): its CLI up, the API answering, thinking began, its first words, the end
/** The card as a picture: Understanding's path through the code (before → after over it), Intent's decision as a fork. */
export type Diagram =
  | { kind: 'path'; before: string; after: string; steps: { label: string; file: string; detail: string }[] }
  | { kind: 'fork'; problem: string; chosen: { label: string; why: string; story?: string }; setAside: { label: string; why: string; story?: string }[]; open: string[] }
/** What a discussion over several PRs settled for one of them: the decision as it applies there, and its agent's steer. */
export type PerPr = { number: number; decision: string; steer?: string | null; sentAt?: string }
export type Adr = { title: string; status: 'proposed' | 'accepted'; context: string; decision: string; consequences: string; alternatives?: string }
export type Action = { kind: 'tour' | 'business' | 'technical' | 'norms' | 'ask-author' | 'ask-community' | 'steer' | 'handover'; label: string; text?: string; ticket?: string }


const ACTIONS = { type: 'array', items: { type: 'object', properties: {
  kind: { type: 'string', enum: ['tour', 'business', 'technical', 'norms', 'ask-author', 'ask-community', 'steer', 'handover'] },
  label: { type: 'string' }, text: { type: 'string' }, ticket: { type: 'string' },
}, required: ['kind', 'label'] } }
const ADR = { type: 'object', properties: {
  title: { type: 'string' }, status: { type: 'string', enum: ['proposed', 'accepted'] },
  context: { type: 'string' }, decision: { type: 'string' }, consequences: { type: 'string' }, alternatives: { type: 'string' },
}, required: ['title', 'status', 'context', 'decision', 'consequences'] }
const PER_PR = { type: 'array', items: { type: 'object', properties: {
  number: { type: 'number' }, decision: { type: 'string' }, steer: { type: ['string', 'null'] },
}, required: ['number', 'decision'] } }
const schemaOf = (topic: Topic, multi: boolean) => ({ type: 'object', properties: {
  reply: { type: 'string' },
  stage: { type: 'string', enum: ['open', 'converging', 'concluded'] },
  status: { type: 'string' },
  summary: { type: 'string' },
  steer: { type: ['string', 'null'] },
  actions: ACTIONS,
  ...(topic === 'intent' && { adr: ADR }),
  ...(multi && { perPr: PER_PR }),
}, required: ['reply', 'stage', 'status', 'summary', 'actions', ...(topic === 'intent' ? ['adr'] : []), ...(multi ? ['perPr'] : [])] })

// a discussion over several PRs: one decision for all of them, mapped to each
const MULTI = 'This covers several pull requests together (a stack, bottom first, or the PRs one ticket ships as). Settle it for all of them, then map it: perPr has one entry per PR, by its number, saying what the decision (or what was understood) means for that PR, and steer (an instruction for that PR\'s own coding agent, if it has to change, else null). The top-level steer is null; the steers go per PR.'

// how to discuss is the user's skill (method.ts); what each answer holds is this view's format
const FORMAT: Record<Topic, string> = {
  intent: [
    'Draft the decision record early with status proposed; when the developer agrees with it, set its status to accepted and the stage to concluded.',
    'actions: what to do next: ask-author (text: the question for the PR author or ticket reporter), ask-community (text: the question for the team), steer (text: what the coding agent should change). Every step your reply recommends is also one action here (a change to the work is a steer, a question is an ask): a recommendation without its action leaves the developer nothing to press. Empty only when you recommend nothing.',
    'Return: reply (markdown, at most 30 words, no headings, at most 3 bullets: the developer reads every reply in a busy chat; detail belongs in the record); stage; status (at most 6 words on where the developer stands, e.g. "2 open questions", "record agreed"); summary (1 or 2 plain sentences); steer (the instruction for the coding agent if the decision changes the work, else null); actions; adr.',
  ].join('\n'),
  understanding: [
    'actions: tour (take the guided tour), business, technical or norms (open that view of Explain; label says what to look at there), ask-author or ask-community (text: the question to ask), steer (text: a change for the coding agent, such as a missing test). Every step your reply recommends is also one action here.',
    'Return: reply (markdown, at most 30 words, no headings, at most 3 bullets: the developer reads every reply in a busy chat; detail belongs in the record); stage (concluded once they understand what matters); status (at most 6 words on their grasp, e.g. "knows the flow, not the retries"); summary (what they understand and what is still unclear, 1 to 3 sentences); steer (the changes collected for the coding agent, as one instruction, else null); actions.',
  ].join('\n'),
}

// either discussion can hand a task to another agent: it never says it can't
const HANDOVER = 'handover (label: the task in 2-5 words; text: the brief for the agent that takes it: what to do, why, and what was decided here; ticket: an existing ticket id when the task belongs to one, else omit): when the developer asks to hand a task over to another agent, or a piece of work belongs outside this PR. Offering it is how you hand over: never say you cannot.'
for (const t of ['intent', 'understanding'] as const) FORMAT[t] = FORMAT[t].replace('Every step your reply recommends', `${HANDOVER}\nEvery step your reply recommends`)

const keyOf = (target: string, topic: Topic) => `${target}|${topic}`

/** A Work's cards, from the parts' own (before Works existed): their questions and answers together, in order, and
 *  where the latest one stood. The card itself is written again, for the whole Work, when next asked. */
export function adopt(target: string, from: string[]) {
  for (const topic of ['intent', 'understanding'] as const) {
    if (all()[keyOf(target, topic)]?.messages.length) continue
    const had = from.map((f) => all()[keyOf(f, topic)]).filter((d): d is Discussion => !!d?.messages.length)
    if (!had.length) continue
    const last = [...had].sort((a, b) => (a.messages.at(-1)!.at).localeCompare(b.messages.at(-1)!.at)).at(-1)!
    const order = ['new', 'open', 'converging', 'concluded']
    all()[keyOf(target, topic)] = {
      target, topic,
      messages: had.flatMap((d) => d.messages).sort((a, b) => a.at.localeCompare(b.at)).slice(-60),
      stage: had.map((d) => d.stage).sort((a, b) => order.indexOf(a) - order.indexOf(b)).at(-1)!,
      status: last.status, summary: last.summary, steer: last.steer, sentAt: last.sentAt, adr: last.adr, actions: last.actions,
      costUsd: had.reduce((n, d) => n + d.costUsd, 0),
    }
  }
  save()
}

// --- the cards: cheap and fast. One short call (mid-size model, no tools) writes a card from what is already known;
// a question is answered from the card by the small model; only one the card can't answer reads the code (say).
const LINE = 'The line between the two cards: a sentence that would stay true with different code is Intent; one that describes the code is Understanding.'
const CARD: Record<Topic, string> = {
  intent: `You write the Intent card of a code change, for its developer: WHY it was built this way, and whether it is what was meant. ${LINE}
status: 2 to 5 words on where the intent stands ("Decided: no fallback", "2 decisions open").
short: at most 3 short plain lines, the gist a developer reads on hover.
long: markdown, at most 70 words, these bold-labelled parts, each one short line (each part is read alone, as one slide): **Problem** (what asked for it: ticket, review, incident), **Decision** (what was chosen), **Set aside** (alternatives and why), **Constraints** (the stack's direction, what reviewers agreed), **Open** (decisions nobody made yet, or "none").
Only what the material says; never retell what the code does.
For the card's picture, a fork: problem (at most 8 words), chosen (label at most 5 words, why one short sentence), setAside (0 to 2 alternatives, each label and why it was set aside, one short sentence), open (0 to 2 decisions nobody made, at most 8 words each). Nothing in the material for a part: leave it empty.
Be brief everywhere: the card is read at a glance, and it is written while the developer waits.`,
  understanding: `You write the Understanding card of a code change, for its developer: WHAT the change does now. ${LINE}
status: 2 to 5 words on what it does ("Calls read one envelope").
short: at most 3 short plain lines, the gist a developer reads on hover.
long: markdown, at most 70 words, these bold-labelled parts, each one short line (each part is read alone, as one slide): **Before → after** (behaviour), **The path** (entry point → data → side effects, naming the files), **Check this** (the one part to verify before trusting it), **Edges** (failure modes, what it doesn't cover).
Never retell why it was decided.
For the card's picture, a path: before and after (the behaviour, at most 8 words each), steps (the path in order, 3 to 4, each label at most 4 words naming the function or piece, file its repo path or empty, detail at most 12 words on what happens there).
Be brief everywhere: the card is read at a glance, and it is written while the developer waits.`,
}
const str = { type: 'string' }, why = { type: 'object', additionalProperties: false, required: ['label', 'why'], properties: { label: str, why: str } }
// status and short first: they are what the tile shows, and they come in first as the card is written
const CARD_BASE = { status: str, short: str, long: str }
const CARD_SCHEMA: Record<Topic, object> = {
  intent: { type: 'object', additionalProperties: false, required: ['status', 'short', 'long', 'problem', 'chosen', 'setAside', 'open'],
    properties: { ...CARD_BASE, problem: str, chosen: why, setAside: { type: 'array', items: why }, open: { type: 'array', items: str } } },
  understanding: { type: 'object', additionalProperties: false, required: ['status', 'short', 'long', 'before', 'after', 'steps'],
    properties: { ...CARD_BASE, before: str, after: str, steps: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['label', 'file', 'detail'], properties: { label: str, file: str, detail: str } } } } },
}
type CardOut = { status: string; short: string; long: string; problem?: string; chosen?: { label: string; why: string; story?: string }; setAside?: { label: string; why: string; story?: string }[]; open?: string[]; before?: string; after?: string; steps?: { label: string; file: string; detail: string }[] }
/** The picture from what the card returned, when there is enough of it to draw. */
export function diagramOf(topic: Topic, o: CardOut): Diagram | undefined {
  if (topic === 'understanding') return o.steps?.length ? { kind: 'path', before: o.before ?? '', after: o.after ?? '', steps: o.steps.slice(0, 5) } : undefined
  return o.chosen?.label ? { kind: 'fork', problem: o.problem ?? '', chosen: o.chosen, setAside: (o.setAside ?? []).slice(0, 3), open: (o.open ?? []).slice(0, 3) } : undefined
}
const ANSWER = { type: 'object', additionalProperties: false, required: ['fromCard', 'answer'], properties: { fromCard: { type: 'boolean' }, answer: { type: 'string' } } }
const ANSWER_SYSTEM = 'You answer a developer\'s question from one card about a code change, and only from it. fromCard: true when the card holds the answer; then answer in at most 40 words of plain markdown, direct, no preamble. When the card does not hold it (it needs the code itself, or something the card never says), fromCard false and answer empty. Return only the structured output.'
/** One string field of a JSON object still being written: what it says so far, or undefined before it starts. */
export function fieldSoFar(json: string, name: string): string | undefined {
  const m = new RegExp(`"${name}"\\s*:\\s*"`).exec(json)
  if (!m) return undefined
  let raw = '', i = m.index + m[0].length
  for (; i < json.length; i++) { const c = json[i]; if (c === '\\') { if (i + 1 >= json.length) break; raw += c + json[++i]; continue } if (c === '"') break; raw += c }
  try { return JSON.parse(`"${raw.replace(/\\u[0-9a-fA-F]{0,3}$/, '')}"`) } catch { return raw }
}
const repoOf = (target: string) => /^(?:pr|stack):([^#]+)#/.exec(target)?.[1]

/**
 * Ask a card (or, with no words, have it written): written again first when the work moved on since (`version`), then
 * answered from it. A question it can't answer goes to the discussion agent that reads the code (say), whose answer is
 * added to the card so the next one like it is cheap.
 */
export function ask(target: string, topic: Topic, text: string, ctx: { context: string; version: string; cwd?: string; shared?: string; prs?: { repo: string; number: number }[] }) {
  const k = keyOf(target, topic)
  const d = all()[k] ?? discussionsOf(target)[topic]
  if (d.busy) { if (text) { d.messages.push({ who: 'you', text, at: new Date().toISOString() }); (d.queued ??= []).push(text) } all()[k] = d; save(); return }
  const stale = !d.brief || d.brief.version !== ctx.version
  if (!text && !stale) return
  if (text) d.messages.push({ who: 'you', text, at: new Date().toISOString() })
  Object.assign(d, { busy: true, error: undefined, phase: stale ? 'refreshing' : 'answering', stage: d.stage === 'new' ? 'open' : d.stage })
  all()[k] = d; save()
  const small = providerFor('small', repoOf(target))
  void (async () => {
    try {
      if (stale) {
        // written from what it is given, in an empty folder: no tools (each turn carried their definitions, and it could
        // wander looking for files that aren't there). Should no answer come out that way, once more with them
        const input = `${ctx.context}${ctx.shared ? `\n\n---\nSettled in the other card:\n${ctx.shared}` : ''}`
        // its status and gist show on the tile as they are written (a few times a second), the rest when it is done
        let shown = 0
        const draft = (json: string) => {
          if (json.startsWith('\u0000')) { marks[json.slice(1)] ??= Date.now() - t0; return } // where its time went
          // whole: the card is shown now. The CLI may still take a turn after it (seconds, on the main machine) before
          // it ends with what it cost; that is only counted when it comes
          if (!done && json.trimEnd().endsWith('}')) { try { const o = JSON.parse(json) as CardOut; if (o.status) { put(o); if (!text) Object.assign(d, { busy: false, phase: undefined }); save(); return } } catch { /* not yet */ } }
          const status = fieldSoFar(json, 'status'), short = fieldSoFar(json, 'short')
          if ((status === d.draft?.status && short === d.draft?.short) || Date.now() - shown < 250) return
          first ??= Date.now() - t0
          d.draft = { status, short }; shown = Date.now(); save()
        }
        const t0 = Date.now(), marks: Record<string, number> = {}; let first: number | undefined, done = false
        const put = (out: CardOut) => {
          done = true; d.draft = undefined
          d.brief = { version: ctx.version, status: out.status, short: out.short, long: out.long, at: new Date().toISOString(), diagram: diagramOf(topic, out), took: { ...marks, first, shown: Date.now() - t0, total: 0 } }
          Object.assign(d, { status: out.status, summary: out.short, phase: text ? 'answering' : d.phase })
        }
        const { out, costUsd } = await haiku<CardOut>(input, CARD_SCHEMA[topic], CARD[topic], 0.4, 'sonnet', small, true, draft, true)
          .catch(() => haiku<CardOut>(input, CARD_SCHEMA[topic], CARD[topic], 0.4, 'sonnet', small, false, undefined, true))
        if (!done) put(out)
        if (d.brief?.took) d.brief.took.total = Date.now() - t0
        d.costUsd += costUsd
        save()
      }
      if (text) {
        const { out, costUsd } = await haiku<{ fromCard: boolean; answer: string }>(`The ${topic} card:\n${d.brief!.long}\n\nThe developer asks:\n${text}`, ANSWER, ANSWER_SYSTEM, 0.05, 'haiku', small, true, undefined, true)
        d.costUsd += costUsd
        if (out.fromCard && out.answer.trim()) d.messages.push({ who: 'agent', text: out.answer.trim(), at: new Date().toISOString() })
        else {
          // beyond the card: the agent that reads the code answers, and what it says joins the card
          Object.assign(d, { busy: false, phase: undefined }); save()
          say(target, topic, text, ctx.context, ctx.cwd, ctx.shared, ctx.prs, false, (reply) => {
            if (d.brief && reply) d.brief.long = `${d.brief.long}\n\n**Asked:** ${text.slice(0, 200)}\n${reply}`
          })
          all()[k] = d; save(); return
        }
      }
    } catch (e) { d.error = `The card couldn't be written: ${(e as Error).message}`.slice(0, 300) }
    Object.assign(d, { busy: false, phase: undefined, draft: undefined }); save()
    const next = d.queued?.splice(0)
    if (next?.length) { d.messages.splice(-next.length); ask(target, topic, next.join('\n\n'), ctx) }
  })()
}
const all = () => (state.discussions ??= {})

/** A target's discussions, as they stand: one per topic, empty when not started. */
export function discussionsOf(target: string): Record<Topic, Discussion> {
  const blank = (topic: Topic): Discussion => ({ target, topic, messages: [], stage: 'new', status: 'not discussed', summary: '', costUsd: 0 })
  return { intent: all()[keyOf(target, 'intent')] ?? blank('intent'), understanding: all()[keyOf(target, 'understanding')] ?? blank('understanding') }
}

/**
 * Your words to a discussion; the agent answers in the background (the page polls). `context` (what the work is: the
 * ticket, the PR, the main agent's last word) goes with the first message, and again when it changed since.
 */
export function say(target: string, topic: Topic, text: string, context: string, cwd?: string, shared = '', prs?: { repo: string; number: number }[], echo = true, then?: (reply: string) => void) {
  const k = keyOf(target, topic)
  const d = all()[k] ?? discussionsOf(target)[topic]
  // still answering: this waits its turn and goes right after (the other discussion is not held up either way)
  if (d.busy) { d.messages.push({ who: 'you', text, at: new Date().toISOString() }); (d.queued ??= []).push(text); all()[k] = d; save(); return }
  const first = !d.sessionId
  const multi = !!prs && prs.length > 1
  if (multi) d.prs = prs
  if (echo) d.messages.push({ who: 'you', text, at: new Date().toISOString() })
  Object.assign(d, { busy: true, phase: 'reading', error: undefined, stage: d.stage === 'new' ? 'open' : d.stage })
  all()[k] = d; save()
  const how = keptBody(topic)
  if (!how) { d.busy = false; d.error = missing(topic); save(); return }
  // what the other discussion settled goes with every message: it may have moved since
  const prompt = `${first ? `${context}\n\n---\n\n` : ''}${shared ? `Settled in the other discussion:\n${shared}\n\n---\n\n` : ''}${text}`
  const sessionId = d.sessionId ?? randomUUID()
  const child = spawnAgent(providerFor('review'), [
    '-p', prompt, '--output-format', 'json', '--json-schema', JSON.stringify(schemaOf(topic, multi)),
    '--append-system-prompt', `${how}\n\n${FORMAT[topic]}${multi ? `\n${MULTI}` : ''}${reachNote('discussion', repoOf(target) ?? prs?.[0]?.repo)}`,
    // it reads code and git; connectors only the ones you let into discussions (Settings → Connections): each starts
    // before its first word and its tools' definitions go with every turn, ~3s and ~6x the cost a turn (launch.ts reach)
    ...reach({ purpose: 'discussion', provider: providerFor('review'), repo: repoOf(target) ?? prs?.[0]?.repo, allowed: ['Read', 'Grep', 'Glob', 'Bash(git diff:*)', 'Bash(git log:*)', 'Bash(git show:*)', 'Bash(git fetch:*)'] }),
    '--disable-slash-commands', '--setting-sources', '',
    // Sonnet: a discussion is many short turns, and the default (largest) model spends a turn's budget before answering
    '--model', 'sonnet', '--max-budget-usd', '1',
    ...(first ? ['--session-id', sessionId] : ['--resume', sessionId]),
  ], { cwd: cwd ?? tmpdir(), env: { ...process.env, ...QUIET }, purpose: 'discussion' })
  let out = '', err = ''
  child.stdout.on('data', (c: Buffer) => { out += c })
  child.stderr.on('data', (c: Buffer) => { err = (err + c).slice(-400) })
  const finish = (fail?: string) => {
    d.busy = false; d.phase = undefined
    if (fail) { d.error = fail; save(); return }
    try {
      const m = JSON.parse(out.trim().split('\n').pop()!) as { structured_output?: { reply: string; stage: Stage; status: string; summary: string; steer?: string | null; actions?: Action[]; adr?: Adr; perPr?: PerPr[] }; total_cost_usd?: number; result?: string }
      const o = m.structured_output
      if (!o) throw new Error(m.result || 'no answer')
      d.messages.push({ who: 'agent', text: o.reply, at: new Date().toISOString() })
      then?.(o.reply)
      Object.assign(d, { sessionId, stage: o.stage, status: o.status, summary: o.summary, actions: o.actions ?? [], costUsd: d.costUsd + (m.total_cost_usd ?? 0), ...(o.adr && { adr: o.adr }) })
      // a new steer is a new thing to send; the same one already sent stays sent
      if (o.steer && o.steer !== d.steer) Object.assign(d, { steer: o.steer, sentAt: undefined })
      // per PR: a steer that changed is to send again; one sent and unchanged stays sent
      if (o.perPr) d.perPr = o.perPr.map((x) => { const was = d.perPr?.find((y) => y.number === x.number); return { ...x, sentAt: was && was.steer === x.steer ? was.sentAt : undefined } })
    } catch (e) { d.error = `The agent's answer couldn't be read: ${(e as Error).message}`.slice(0, 300) }
    save()
    // what was said while it answered: one turn for all of it, already in the conversation
    const next = d.queued?.splice(0)
    if (next?.length) say(target, topic, next.join('\n\n'), context, cwd, shared, prs, false)
  }
  child.on('error', (e) => finish(e.message))
  child.on('close', (code) => finish(code && !out.trim() ? (err || `it stopped (${code})`) : undefined))
}

/** What a discussion settled, for the other one and the main chat: its summary, and its record once it has one. */
export function settled(d: Discussion): string {
  if (!d.messages.length) return ''
  return `${d.topic === 'intent' ? 'Intent' : 'Understanding'} (${d.status}): ${d.summary}`
    + (d.adr ? `\nDecision record (${d.adr.status}): ${d.adr.title}. Decision: ${d.adr.decision} Consequences: ${d.adr.consequences}` : '')
    + (d.perPr?.length ? `\nFor each PR: ${d.perPr.map((x) => `#${x.number}: ${x.decision}`).join('; ')}` : '')
}

/** You sent its steer to the main agent. */
export function markSent(target: string, topic: Topic, number?: number) {
  const d = all()[keyOf(target, topic)]
  if (!d) return
  const at = new Date().toISOString()
  if (number === undefined) d.sentAt = at
  else { const x = d.perPr?.find((y) => y.number === number); if (x) x.sentAt = at }
  save()
}

/** Start the discussion over: its messages, summary and session go. */
export function reset(target: string, topic: Topic) {
  delete all()[keyOf(target, topic)]; save()
}
