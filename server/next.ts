// What a finished agent run is waiting on, so the dashboard can offer the decisions and next moves as buttons instead
// of "go to the terminal". The agent says it itself: its final message ends with a deck-next block (DECIDE_NOTE asks
// for it), read by fromAgent(). Only when that block is missing does a tiny tool-less call read them from the prose.
import { THREADS_NOTE } from './threads.ts'
import { NOTES_NOTE } from './notes.ts'
import { withoutWatch } from './watch.ts'
import { withoutBoard } from '../shared/board.ts'
import { closingBlock } from './closingBlock.ts'
import { checkFields } from './closingSchema.ts'
import { createHash } from 'node:crypto'
import { flowOf, flowAsk, type Picture } from './sequence.ts'
import { type ProviderId } from './providers.ts'
import { watchesCi, type Step } from './reply.ts'
import { directionsOf, toChecklist, type Direction } from './moves.ts'

export type Decision = {
  topic: string
  question: string
  why?: string // what depends on it
  blocking?: boolean // the agent can't go on without it: answered first
  options: { label: string; reply: string; recommended?: boolean }[]
}
export type NextSteps = {
  steps: Step[] // the checklist the Next panel shows (decisions and actions below are the same, for older readers)
  decisions: Decision[]
  actions: { label: string; reply: string; kind: 'go' | 'publish' | 'stop' | 'other' }[]
  for: string // hash of the message these were read from
  provider?: ProviderId // who read it (none: Claude)
  tokens?: { input: number; output: number }
  costUsd: number
  source?: 'agent' | 'read' // the agent's own block, or read from its prose
  directions?: Direction[] // its next moves (moves.ts): outcomes to choose between, each a plan of actions; steps is the first, for older readers
  dropped?: string[] // steps that didn't fit their action, and why (said under the card)
}

/** Appended to every run's system prompt: end with the decisions as data, not only as prose. */
export const DECIDE_NOTE = `

When you end your turn, close your final message with one fenced block tagged deck-next holding JSON: your next moves.
Concierge hides it from the message and shows it as a card the user picks from, so keep the prose complete on its own.
Offer one to three directions: outcomes the user would choose between (prove it first, ship now, split it out). One is
fine when there is no real fork. Each direction is a short plan of steps, in order, each from this fixed set of actions:
- agent: work you do in your next turn (fix, edit, investigate, write). {"act":"agent","text":"Fix the null check in loader.ts"}
- job: a command Concierge runs for you on the side, in a worktree of its own, then wakes you with its exit code and
  output. For anything you can't or shouldn't run in your session: an eval, a full suite, a load run, anything needing a
  VPN, credentials or a network your sandbox lacks. Not a CI workflow: never look for one to dispatch.
  {"act":"job","text":"Day-prep eval on develop","run":"<exact shell command from the repo root>","at":"origin/develop","on":"vpn","for":40}
  (at: the git ref, this branch by default; on: "vpn" for the user's machine on the VPN, or a machine's name; for: minutes;
  needs: the conditions it runs under, from what you checked here first: try the command or look for its env file and
  keys, and list what is missing in your session, e.g. ["VPN","OpenAI key in apps/ai-core/.env"])
- side: a side quest. A fresh agent of its own (no ticket, its own worktree) fixes a blocker outside your task (a
  broken base, a typing clash, a flaky test, a tool to set up) while you wait, then you are woken with what it did.
  {"act":"side","text":"Fix the @types clash failing typecheck on develop","brief":"<everything it needs: the error, where, what done means>","at":"origin/develop"}
  (at: the ref it starts from; brief: it knows nothing else. It may branch, commit and open its own PR.)
- handover: work that belongs elsewhere. {"act":"handover","text":"Branch-runnable eval workflow","to":"new","brief":"..."}
  (to: an open ticket's id, "new" for a new ticket, or "#N" for another of the user's PRs. Never a ticket that is done,
  cancelled or deleted: work left over from one is "new", its brief starting "Follow-up of AB-123" so the two are linked. "new" once only: after a handover made a ticket, name that ticket's id, or leave the step out)
- publish: push the fixes and post the drafted replies (Concierge's Publish; never do it yourself, and one publish step does both). {"act":"publish","text":"Push and post the 3 replies"}; the branch was rebased (a plain push can't land it): add "force":true, Concierge force-pushes your marked ref with a lease once the person confirms
- action: one of Concierge's actions by id: fix-ci, smart-rebase, rerun-ci, ready, link-stack (puts PRs built on each other into one stack on GitHub), merge-stack (lands a PR and everything open below it, on GitHub). {"act":"action","text":"Rerun the flaky checks","action":"rerun-ci"}
- decide: a choice only the user can make, inside a direction. {"act":"decide","text":"Lookup timeout","options":[{"label":"Keep 30 s","recommended":true},{"label":"10 s"}]}
Every step has need: must (the direction fails without it), should (do it, the user may drop it), could (worth it, off by default).
Jobs and side quests run in parallel; agent steps after them wait until all have ended, then you get every result at once.
\`\`\`deck-next
{"directions":[
 {"title":"Prove it with the eval","recommended":true,"why":"the prompt change can move the counts","steps":[
  {"act":"job","need":"must","text":"Eval on develop","run":"pnpm nx run ai-core:eval -- --case day-prep","at":"origin/develop","on":"vpn","needs":["VPN","OpenAI key in apps/ai-core/.env"],"for":40},
  {"act":"job","need":"must","text":"Eval on this branch","run":"pnpm nx run ai-core:eval -- --case day-prep","on":"vpn","for":40},
  {"act":"agent","need":"must","text":"Compare the counts and write them in the PR"},
  {"act":"agent","need":"could","text":"Add the two eval cases"}]},
 {"title":"Ship now, evaluate after merge","steps":[
  {"act":"agent","need":"should","text":"Say in the PR the eval is unrun"}]}]}
\`\`\`
- One thing per step: never "push and post" or "reply to both" as one.
- Never offer what only the user can do in a browser (reply in crit, merge on GitHub): Concierge offers those itself.
- Never "you run it and paste the result": that is a job. Never a step for the user to run, rerun or wait on something.
- Nobody waits. Never offer, start or do a step that waits for something of unknown length or longer than 4 minutes:
  a reviewer's review or re-review, an approval, CI checks, a merge, a deploy. No watch steps, no "watches", no
  \`gh pr checks --watch\`, no sleep or poll loops, no "then read the new review". Concierge syncs with GitHub and
  comes back to you by itself when any of it happens. What is left once your work is done is nothing:
  {"directions":[]}, and say in one sentence what the PR waits on.
- A job you expect to run longer than 4 minutes (or can't tell) may be offered, never in the recommended direction.
- Never offer a step already done or handed over earlier in this conversation.
- Nothing needed from the user: {"directions":[]}.

The same block carries everything else Concierge acts on, as fields beside "directions". It reads the block only, never
your wording: where another instruction asks for a line (STACK done, SIDE done, PR #N: …, HANDOVER, DECISION:, PREP, a
ticket's outcome line) or a separate block (deck-replies, deck-watch), put it here instead, and write no such line.
- "state": "done" | "needs-you" | "failed", with "why" (one sentence): where your run ends. Always set it.
- "prs": a run over several of the user's PRs, one entry each: {"n":5859,"state":"marked","sha":"9d2ffe4"}
  (state: working, marked, checked, check-failed, clean (nothing to change), needs-you; "note": why, or the question)
- "replies": the replies you drafted: [{"pr":5859,"comment":<the review comment's id>,"body":"…"}]; a comment that
  needs none: {"pr":5859,"comment":<id>,"skip":true,"body":"why"}. Concierge posts them, once. Never post one yourself.
- "watches": only a job to start now without asking: [{"run":"<command>","then":"what you do then"}]. Never a check that waits.
- "handovers": work the user asked you to hand to a ticket's own agent, started now: [{"to":"AB-123","brief":"…"}] (an existing open ticket only; work for a new ticket is a handover step with to "new" in a direction, so the user chooses it)
- "decided": decisions taken in this run that belong in the plan: ["…"]
- "tickets": a run on tickets, one entry each: {"id":"AB-1","state":"shipped","branch":"…","sha":"…"} (state: shipped, ready, refined, failed with "why")
- "cards": on a run about one PR or one ticket, the two cards its page shows, written from what you read for the
  developer who opens that page. Update them whenever the change or the discussion moved; leave the field out on a turn
  where nothing about them changed.
  {"understanding":{"status":"3 behaviours change, tests cover 2","points":[{"text":"…","example":"…","file":"path","lines":"12-40","proof":{"run":"…","result":"pass","evidence":"…"}}],"changed":"…","edges":["…"]},
   "intent":{"status":"Decided; 2 points open","problem":"…","chosen":{"label":"…","why":"…"},"setAside":[{"label":"…","why":"…"}],"watch":["…"],"sources":["ticket AB-1","the PR description","thread on file.ts:20"]}}
  understanding is the solution itself: 3 to 8 points in the order to read them, each one full plain sentence with a
  concrete name, number or format in it; example: a concrete case ("a 600-token result is sent as two appends"); file
  and lines: where to look (leave out when there is no single place). proof: a check you ran in this session that backs
  the point: run (the command or test, at most 200 characters), result "pass" or "fail", evidence (the line of output or
  the test's name, at most 240). A point you did not check has no proof: never invent one. A documents-only change (an ADR, docs): its
  decisions, each with its consequence, at that decision's lines. changed: what moved since the head you last saw in
  this session (leave out on a first run). edges: what it does not cover or how it fails, 0 to 3. Never why it was needed.
  ${flowAsk('point')} Its place in the block: {"understanding":{…,"flow":{"actors":["Caller","Brain","Calendar"],"before":[{"from":0,"to":1,"say":"asks for prep"},{"from":1,"to":2,"say":"lists meetings","mark":"bad","end":"same meeting again"}],"now":[{"from":0,"to":1,"say":"asks for prep"},{"from":1,"to":2,"say":"lists today's meetings","mark":"changed","step":1},{"from":1,"to":1,"say":"marks it done","mark":"new","step":2,"end":"meeting prepared"}]}}}
  intent is the way it was solved: problem (what asked for it, one or two sentences), chosen (the approach and why),
  setAside (the alternatives the material names and why not; never invent one), watch (what to keep an eye on once it
  lands), sources (where each of these comes from). Never a file breakdown.
  status: a fact in 2 to 6 words ("4 decisions, 1 unclear"), never a headline.
${THREADS_NOTE}
${NOTES_NOTE}
Leave out the fields that don't apply.`

// --- the cards an agent writes (the block's "cards"): Understanding is the solution, Intent the way it was solved.
// They used to be written blind by a short call that saw 4000 characters of the diff, capped to headlines.
/** A check that backs a point: the command or test that ran, whether it passed, and what showed it. Only a real run. */
export type Proof = { run: string; result: 'pass' | 'fail'; evidence?: string }
export type Point = { text: string; example?: string; file?: string; lines?: string; proof?: Proof }
export type UnderstandingCard = { status: string; points: Point[]; changed?: string; edges: string[]; flow?: Picture }
export type Chosen = { label: string; why: string }
export type IntentCard = {
  status: string
  problem: string
  chosen: Chosen
  setAside: Chosen[]
  watch: string[]
  sources: string[]
}
export type Cards = { understanding?: UnderstandingCard; intent?: IntentCard }

/** The block's cards, as far as they hold: each string cut to its length, each list to its size, and what isn't a
 *  card (no point with a sentence; neither a problem nor an approach) left out, so one bad field never costs both. */
const flowIn = (raw: unknown, points: number) => {
  const flow = flowOf(raw, points)
  return flow ? { flow } : {}
}
export function cardsOf(block: unknown): Cards {
  const c = (block as { cards?: any } | null)?.cards
  if (!c || typeof c !== 'object' || Array.isArray(c)) return {}
  const t = (x: unknown, n: number) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, n) : '')
  const list = (x: unknown, max: number, n = 300) =>
    (Array.isArray(x) ? x : [])
      .map((y) => t(y, n))
      .filter(Boolean)
      .slice(0, max)
  // a proof holds only whole: what ran and how it ended; anything else is no proof
  const proofOf = (x: any): Proof | undefined => {
    const run = t(x?.run, 200),
      evidence = t(x?.evidence, 240)
    return run && (x.result === 'pass' || x.result === 'fail')
      ? { run, result: x.result, ...(evidence && { evidence }) }
      : undefined
  }
  const pick = (x: any): Chosen[] => (t(x?.label, 120) ? [{ label: t(x.label, 120), why: t(x.why, 400) }] : [])
  const out: Cards = {}
  const u = c.understanding,
    points = (Array.isArray(u?.points) ? u.points : [])
      .flatMap((p: any): Point[] => {
        const text = t(p?.text, 400),
          example = t(p?.example, 300),
          file = t(p?.file, 300),
          lines = /^\d+(\s*[-–]\s*\d+)?$/.test(t(p?.lines, 30)) ? t(p.lines, 30) : '',
          proof = proofOf(p?.proof)
        return text
          ? [
              {
                text,
                ...(example && { example }),
                ...(file && { file }),
                ...(file && lines && { lines }),
                ...(proof && { proof }),
              },
            ]
          : []
      })
      .slice(0, 8)
  if (points.length)
    out.understanding = {
      status: t(u.status, 60) || `${points.length} point${points.length === 1 ? '' : 's'}`,
      points,
      ...(t(u.changed, 400) && { changed: t(u.changed, 400) }),
      edges: list(u.edges, 3),
      ...flowIn(u.flow, points.length),
    }
  const i = c.intent,
    problem = t(i?.problem, 400),
    chosen = pick(i?.chosen)[0]
  if (problem || chosen)
    out.intent = {
      status: t(i.status, 60) || (chosen ? 'Approach chosen' : 'No approach named'),
      problem,
      chosen: chosen ?? { label: '', why: '' },
      setAside: (Array.isArray(i.setAside) ? i.setAside : []).flatMap(pick).slice(0, 4),
      watch: list(i.watch, 4),
      sources: list(i.sources, 6, 120),
    }
  return out
}
/** A final message's cards: undefined when it has no block (nothing was said about them), {} when its block leaves
 *  them out (the agent's word that they still hold). */
export function cardsIn(message: string): Cards | undefined {
  const fields = closingBlock(message)?.fields
  return fields && cardsOf(fields)
}

/** Without what pushes or posts: on your own PRs that is Smart publish's, one button, never an agent's step (it can't
 *  push; ticked, it found nothing landed and asked again). The rest (fixes, decisions) stays. */
export const noPublish = (n: NextSteps): NextSteps => ({
  ...n,
  steps: n.steps.filter((s) => s.kind !== 'publish'),
  actions: n.actions.filter((a) => a.kind !== 'publish'),
})
/** Only the decisions: on a PR of a stack, work to do is the stack's pass's (it reads the open steps from the PR), and
 *  orange is kept for what only you can decide. */
export const decisionsOnly = (n: NextSteps): NextSteps => ({
  ...n,
  steps: n.steps.filter((s) => s.kind === 'decide'),
  actions: [],
})

const s = (x: unknown, n = 400) => (typeof x === 'string' ? x.trim().slice(0, n) : '')
const KINDS = new Set(['go', 'publish', 'stop', 'other'])

/**
 * The one block is the whole answer. Beside its directions, the deck-next block says where the run stands (`state`),
 * what it did on each PR of a stack (`prs`), its drafted replies, what to watch, what it hands over, what it decided
 * and each ticket's outcome. Concierge acts on the block, never on how the prose around it is worded.
 * ponytail: each field is written out here as the line or block the readers of those facts already take (PR #N:, STACK
 * done, HANDOVER, deck-replies…), put before the block; one reader per fact in place of those lines once no session
 * still writes them.
 */
export function expandResult(message: string, role?: string): string {
  const block = closingBlock(message)
  if (!block?.fields) return message
  const r = checkFields(block.fields).fields
  const one = (x: unknown, n = 600) => s(x, n).replace(/\s*\n\s*/g, ' '),
    arr = (x: unknown) => (Array.isArray(x) ? x : [])
  const lines: string[] = []
  for (const p of arr(r.prs)) {
    const n = Number(p?.n ?? p?.pr),
      st = s(p?.state, 20).toLowerCase(),
      note = one(p?.note ?? p?.why),
      sha = s(p?.sha, 40)
    const word = (
      {
        working: 'working',
        marked: `marked ${sha}`,
        checked: `checked ${sha}`,
        'check-failed': `check failed: ${note}`,
        failed: `check failed: ${note}`,
        clean: 'nothing to change',
        yours: `needs you: ${note}`,
        'needs-you': `needs you: ${note}`,
      } as Record<string, string>
    )[st]
    if (Number.isInteger(n) && word) lines.push(`PR #${n}: ${word.trim()}`)
  }
  for (const t of arr(r.tickets)) {
    const id = s(t?.id, 40),
      st = s(t?.state, 20).toLowerCase()
    if (!id) continue
    if (st === 'shipped' || st === 'ready') lines.push(`${id} ${s(t.branch, 200)} ${s(t.sha, 40)} ${st}`)
    else if (st === 'refined') lines.push(`${id} refined`)
    else if (st === 'failed') lines.push(`${id} failed: ${one(t.why ?? t.note)}`)
  }
  if (s(r.prep, 200)) lines.push(`PREP ${s(r.prep, 200)}`)
  for (const d of arr(r.decided)) if (one(d)) lines.push(`DECISION: ${one(d, 1000)}`)
  // "new" is no ticket to start a run on: it becomes a direction on the card (a new ticket is made when you choose it).
  // It was written out as "HANDOVER NEW:", which no reader took, so the run ended with nothing offered
  const fresh = arr(r.handovers).filter((h) => s(h?.to, 40).toLowerCase() === 'new' && s(h?.brief, 4000))
  if (fresh.length) {
    r.handovers = arr(r.handovers).filter((h) => !fresh.includes(h))
    r.directions = [
      ...arr(r.directions),
      ...fresh.map((h, i) => ({
        title: fresh.length > 1 ? `Hand it to a new ticket (${i + 1})` : 'Hand it to a new ticket',
        ...(!arr(r.directions).length && !i && { recommended: true }),
        steps: [
          {
            act: 'handover',
            need: 'must',
            to: 'new',
            text: one(s(h.title, 120) || s(h.brief, 4000).split('\n')[0], 120),
            brief: s(h.brief, 4000),
          },
        ],
      })),
    ]
  }
  for (const h of arr(r.handovers))
    if (s(h?.to, 40) && s(h?.brief, 4000))
      lines.push(
        '',
        `HANDOVER ${s(h.to, 40).toUpperCase()}: ${s(h.brief, 4000)
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .join('\n')}`,
        '',
      )
  const st = s(r.state, 20).toLowerCase(),
    why = one(r.why)
  if (role === 'stack' && st) lines.push(st === 'done' ? 'STACK done' : `STACK needs you: ${why || 'see its report'}`)
  if (role === 'side' && st)
    lines.push(st === 'done' ? `SIDE done: ${why || 'see its report'}` : `SIDE failed: ${why || 'see its report'}`)
  const blocks: string[] = []
  if (arr(r.replies).length) blocks.push('```deck-replies\n' + JSON.stringify(r.replies) + '\n```')
  if (arr(r.watches).length) blocks.push('```deck-watch\n' + JSON.stringify(r.watches) + '\n```')
  // the block as changed above (its new directions) is the one read on
  const from = message.slice(block.at),
    rest = fresh.length ? from.replace(block.raw, () => JSON.stringify(r)) : from
  if (!lines.length && !blocks.length && !fresh.length) return message
  return `${message.slice(0, block.at).trimEnd()}\n\n${[...lines, ...blocks].join('\n')}\n${rest}`
}

/** A final message without its deck-next block: what the feed and the summary show. */
// and without its deck-replies block: data for Concierge (replies.ts), shown raw in the chat before
export const proseOf = (message: string) =>
  around(withoutWatch(withoutBoard(message)).replace(/\n?```deck-replies[^\n]*\n[\s\S]*?\n```/g, ''))
/** What was written before the block and after it (a bare link there, the PR's, is not prose). One cut off before its
 *  end stays: what follows its fence may be prose. */
function around(message: string) {
  const block = closingBlock(message)
  if (!block || block.end === undefined) return message.trimEnd()
  const after = message.slice(block.end).replace(/^(?:\s*<?https?:\/\/\S+>?)+\s*$/, '')
  return [message.slice(0, block.at).trimEnd(), after.trim()].filter(Boolean).join('\n\n')
}

/** The one time an agent is asked for its closing block again, with what was wrong. */
export const askBlock = (why: string) =>
  `(From Concierge.) The closing block of your last answer could not be read: ${why}. Nothing in it was acted on. Send the whole deck-next block again now, corrected: every field your answer needs ("state", "directions", and the others that apply), as one JSON object between \`\`\`deck-next and \`\`\`. Only the block: what you wrote around it is kept. Do no other work in this turn.`

/** Why an answer's closing block can't be acted on, in a few words, and what was left out of one that can. */
export function faultsOf(message: string): { unread?: string; dropped: string[] } {
  const block = closingBlock(message)
  if (!block) return { unread: 'there is no deck-next block in it', dropped: [] }
  if (!block.fields) return { unread: block.error, dropped: [] }
  const { fields, dropped } = checkFields(block.fields)
  directionsOf(fields.directions, dropped)
  return { dropped }
}

/**
 * Split a final message into its prose and the decisions block it closes with. steps is undefined when there is no
 * block, it doesn't parse, or none of its directions held (then the prose is read the old way); `for` is left to the
 * caller, who hashes what it keeps.
 */
export function fromAgent(message: string): { text: string; steps?: Omit<NextSteps, 'for'> } {
  message = withoutBoard(message) // (the Board's block is the page's, and may stand after this one)
  const block = closingBlock(message)
  if (!block) return { text: message }
  const text = around(message)
  if (!block.fields) return { text }
  const raw = checkFields(block.fields).fields
  // next moves: the directions, and the first one as a checklist for older readers
  if (block.fields.directions) {
    const dropped: string[] = [],
      directions = directionsOf(raw.directions, dropped)
    // it offered some and none held: that is not its word that nothing is left
    if (!directions.length && !(raw.directions && !raw.directions.length)) return { text }
    return {
      text,
      steps: {
        ...fromSteps(toChecklist(directions)),
        directions,
        ...(dropped.length && { dropped }),
        costUsd: 0,
        source: 'agent',
      },
    }
  }
  if (Array.isArray(raw.steps)) return { text, steps: { ...fromSteps(raw.steps), costUsd: 0, source: 'agent' } }
  const decisions = (Array.isArray(raw.decisions) ? raw.decisions : [])
    .flatMap((d: any): Decision[] => {
      const options = (Array.isArray(d?.options) ? d.options : []).flatMap((o: any) =>
        s(o?.label, 200)
          ? [
              {
                label: s(o.label, 200),
                reply: s(o.reply, 2000) || s(o.label, 200),
                ...(o.recommended === true && { recommended: true }),
              },
            ]
          : [],
      )
      return s(d?.question) && options.length
        ? [
            {
              topic: s(d.topic, 60) || 'Decision',
              question: s(d.question),
              ...(s(d.why) && { why: s(d.why) }),
              ...(d.blocking === true && { blocking: true }),
              options,
            },
          ]
        : []
    })
    .sort((a, b) => Number(!!b.blocking) - Number(!!a.blocking))
  const actions = (Array.isArray(raw.actions) ? raw.actions : []).flatMap((a: any) =>
    s(a?.label, 80)
      ? [
          {
            label: s(a.label, 80),
            reply: s(a.reply, 2000) || s(a.label, 80),
            kind: (KINDS.has(a.kind) ? a.kind : 'other') as NextSteps['actions'][number]['kind'],
          },
        ]
      : [],
  )
  return { text, steps: { steps: toSteps(decisions, actions), decisions, actions, costUsd: 0, source: 'agent' } }
}

/** A checklist from the agent's (or the reader's) steps, with the older decisions and actions filled from it. */
export function fromSteps(raw: unknown[]): Pick<NextSteps, 'steps' | 'decisions' | 'actions'> {
  const steps = raw
    .flatMap((x: any): Step[] => {
      const text = s(x?.text, 300),
        kind = x?.kind === 'publish' || x?.kind === 'decide' ? x.kind : 'do'
      if (!text) return []
      if (kind === 'decide') {
        const options = (Array.isArray(x.options) ? x.options : []).flatMap((o: any) =>
          s(o?.label, 200)
            ? [
                {
                  label: s(o.label, 200),
                  ...(s(o.reply, 2000) && { reply: s(o.reply, 2000) }),
                  ...(o.recommended === true && { recommended: true }),
                },
              ]
            : [],
        )
        return options.length
          ? [
              {
                text,
                kind,
                options,
                ...(s(x.why) && { why: s(x.why) }),
                ...(x.blocking === true && { blocking: true }),
              },
            ]
          : []
      }
      return [{ text, kind, checked: x.checked === true, ...(s(x.why) && { why: s(x.why) }) }]
    })
    .sort((a, b) => Number(b.kind === 'decide' && !!b.blocking) - Number(a.kind === 'decide' && !!a.blocking))
  return {
    steps,
    decisions: steps
      .filter((x) => x.kind === 'decide')
      .map((x) => ({
        topic: x.text.slice(0, 60),
        question: x.text,
        ...(x.why && { why: x.why }),
        ...(x.blocking && { blocking: true }),
        options: x.options!.map((o) => ({
          label: o.label,
          reply: o.reply ?? o.label,
          ...(o.recommended && { recommended: true }),
        })),
      })),
    actions: steps
      .filter((x) => x.kind !== 'decide')
      .map((x) => ({
        label: x.text.slice(0, 80),
        reply: x.text,
        kind: x.kind === 'publish' ? ('publish' as const) : ('go' as const),
      })),
  }
}
/** An older hand-back as a checklist: its moves unticked (they were alternatives), its decisions as they were. */
export function toSteps(decisions: Decision[], actions: NextSteps['actions']): Step[] {
  return [
    ...decisions.map((d): Step => ({
      text: d.question || d.topic,
      kind: 'decide',
      options: d.options,
      ...(d.why && { why: d.why }),
      ...(d.blocking && { blocking: true }),
    })),
    ...actions
      .filter((a) => a.kind !== 'stop')
      .map((a): Step => ({ text: a.label, kind: a.kind === 'publish' ? 'publish' : 'do', checked: false })),
  ]
}

const str = { type: 'string' }
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['steps'],
  properties: {
    steps: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text', 'kind'],
        properties: {
          text: str,
          kind: { enum: ['do', 'publish', 'decide'] },
          checked: { type: 'boolean' },
          why: str,
          blocking: { type: 'boolean' },
          options: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['label'],
              properties: { label: str, reply: str, recommended: { type: 'boolean' } },
            },
          },
        },
      },
    },
  },
}

const PROMPT = (
  msg: string,
) => `Below is the final message an AI coding agent left for its user. Turn what it is waiting on into a checklist of steps.
- One step per line, each one thing: split "push and post" or "reply to both" into separate steps.
- kind: do (work it offers to do next: fix, edit, investigate, run), publish (anything that pushes, posts, comments or submits), decide (a choice only the user can make, with the concrete options it offered as options, its own pick recommended).
- checked: true when the agent recommends doing that step now.
- A yes/no permission it asks for is a do or publish step, not a decision.
Only what the message actually offers or asks; an empty list when it asks nothing.

<message>
${msg.slice(0, 12000)}
</message>`

export const hashOf = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 12)
/** A step's wording as a hash: lower case, punctuation and spacing aside, so the same words match however they're set. */
export const stepHash = (text: string) =>
  hashOf(
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}#]+/gu, ' ')
      .trim(),
  )

const inflight = new Map<string, Promise<NextSteps>>()

/** Read the asks out of `message`. Cached per message by the caller via `for`; concurrent calls share one run. */
export function nextSteps(message: string): Promise<NextSteps> {
  const h = hashOf(message)
  if (!inflight.has(h)) {
    inflight.set(
      h,
      ask(message)
        .then((r) => ({ ...r, for: h }))
        .finally(() => setTimeout(() => inflight.delete(h), 1000)),
    )
  }
  return inflight.get(h)!
}

function ask(message: string): Promise<Omit<NextSteps, 'for'>> {
  return haiku<{ steps: unknown[] }>(
    PROMPT(message),
    SCHEMA,
    'You turn what a message asks into a checklist. Return only the structured output.',
  ).then(({ out, costUsd, provider, tokens }) => ({
    ...fromSteps(out.steps ?? []),
    costUsd,
    provider,
    tokens,
    source: 'read' as const,
  }))
}

// The small-model call itself lives in ask.ts (one gateway: the budget, a cap, a cache by content, a process started
// ahead); `haiku` is its older name, kept for its callers.
export { haiku, QUIET } from './ask.ts'
import { haiku } from './ask.ts'

export const withoutCiWatch = <T extends { steps?: { text: string }[] } | null | undefined>(n: T): T =>
  n?.steps?.some((x) => watchesCi(x.text)) ? { ...n, steps: n.steps.filter((x) => !watchesCi(x.text)) } : n
