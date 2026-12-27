// Next moves: what an agent offers when it ends its turn, as one to three directions (outcomes you choose between),
// each a short plan of steps from one fixed set of actions. The agent composes them freely; Concierge checks each step
// against its action and runs it itself (a job, a watch, a handover, Publish, a registry action), so only the work that
// needs the agent goes back to it, as one message. A step that fits no action is the agent's work: nothing is lost.
import type { Step } from './reply.ts'

export type Act = 'agent' | 'job' | 'watch' | 'side' | 'handover' | 'publish' | 'action' | 'decide'
export type Need = 'must' | 'should' | 'could'
export type Move = {
  act: Act
  need: Need
  text: string
  why?: string
  hold?: boolean // action smart-rebase: made here and not pushed (a Publish follows in the same plan and pushes it)
  force?: boolean // publish: the branch was rebased, so it lands by a force-push with lease (Concierge's, once you confirm)
  run?: string
  at?: string
  on?: string
  for?: number // job: the command, its git ref, where (vpn or a machine), minutes
  needs?: string[] // job: the conditions it runs under ("VPN", "OpenAI key in apps/ai-core/.env"), what the agent found missing in its session
  check?: string
  cond?: 'ci-green' | 'merged'
  pr?: number
  every?: number // watch: a shell check, or a condition Concierge knows
  to?: string
  brief?: string // handover: a ticket id, "new", or #N (another of your PRs); side: the side quest's brief (at: its base)
  action?: string // action: a registry action's id (actions.ts)
  options?: { label: string; reply?: string; recommended?: boolean }[]
  blocking?: boolean // decide
}
export type Direction = { title: string; why?: string; recommended?: boolean; steps: Move[] }

const ACTS = new Set<Act>(['agent', 'job', 'watch', 'side', 'handover', 'publish', 'action', 'decide'])
const s = (x: unknown, n = 400) => (typeof x === 'string' ? x.trim().slice(0, n) : '')
const num = (x: unknown) => (typeof x === 'number' && x > 0 ? x : undefined)

/** One step checked against its action: what an action needs and lacks drops it (said in `dropped`); an unknown act is the agent's. */
export function moveOf(x: any, dropped: string[]): Move | undefined {
  const text = s(x?.text, 300)
  if (!text) return void dropped.push('a step with no text')
  const act: Act = ACTS.has(x.act) ? x.act : 'agent'
  const need: Need = x.need === 'must' || x.need === 'could' ? x.need : 'should'
  const base = { act, need, text, ...(s(x.why) && { why: s(x.why) }) }
  const miss = (what: string): undefined => {
    dropped.push(`"${text}": a ${act} step needs ${what}`)
    return undefined
  }
  switch (act) {
    case 'job':
      return s(x.run)
        ? {
            ...base,
            run: s(x.run, 4000),
            ...(Array.isArray(x.needs) &&
              x.needs.some((n: unknown) => s(n)) && {
                needs: x.needs
                  .map((n: unknown) => s(n, 80))
                  .filter(Boolean)
                  .slice(0, 6),
              }),
            ...(s(x.at) && { at: s(x.at, 200) }),
            ...(s(x.on) && { on: s(x.on, 60) }),
            ...(num(x.for) && { for: Math.min(720, num(x.for)!) }),
          }
        : miss('a command (run)')
    case 'watch': {
      const cond = x.cond === 'ci-green' || x.cond === 'merged' ? x.cond : undefined
      return s(x.check) || cond
        ? {
            ...base,
            ...(s(x.check) && { check: s(x.check, 1000) }),
            ...(cond && { cond }),
            ...(num(x.pr) && { pr: num(x.pr) }),
            ...(num(x.every) && { every: num(x.every) }),
            ...(num(x.for) && { for: Math.min(720, num(x.for)!) }),
          }
        : miss('a check or a condition (cond)')
    }
    case 'side':
      return { ...base, brief: s(x.brief, 4000) || text, ...(s(x.at) && { at: s(x.at, 200) }) }
    case 'handover':
      return s(x.to) ? { ...base, to: s(x.to, 40), brief: s(x.brief, 4000) || text } : miss('where it goes (to)')
    // an id not in the registry is agent work, never a step that can only fail with "Unknown action"
    // (pr: the PR it is for, when the run holds several: a ticket's or a stack's run names it, prForStep reads it)
    case 'action':
      return !s(x.action)
        ? miss('an action id')
        : ACTIONS.includes(s(x.action, 40))
          ? { ...base, action: s(x.action, 40), ...(num(x.pr) && { pr: num(x.pr) }) }
          : { ...base, act: 'agent' }
    case 'decide': {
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
      return options.length ? { ...base, options, ...(x.blocking === true && { blocking: true }) } : miss('options')
    }
    case 'publish':
      return {
        ...base,
        ...((x.force === true || /\bforce[- ]push|--force/i.test(text)) && { force: true }),
        ...(num(x.pr) && { pr: num(x.pr) }),
      }
    default:
      return base
  }
}

/** The directions of a deck-next block; the recommended one first (the first, when none is). */
export function directionsOf(raw: unknown, dropped: string[] = []): Direction[] {
  const all = Array.isArray(raw) ? raw : []
  if (all.length > 4) dropped.push(`directions: only the first 4 of ${all.length} are kept`)
  const ds = all.slice(0, 4).flatMap((d: any): Direction[] => {
    const title = s(d?.title, 120),
      given = Array.isArray(d?.steps) ? d.steps : [],
      steps = given.slice(0, 12).flatMap((x: any) => moveOf(x, dropped) ?? [])
    if (!title || !steps.length)
      dropped.push(title ? `"${title}": a direction with no step that can be taken` : 'a direction with no title')
    if (given.length > 12) dropped.push(`"${title}": only the first 12 of its ${given.length} steps are kept`)
    return title && steps.length
      ? [{ title, steps, ...(s(d.why) && { why: s(d.why) }), ...(d.recommended === true && { recommended: true }) }]
      : []
  })
  const i = Math.max(
    0,
    ds.findIndex((d) => d.recommended),
  )
  return ds.length
    ? [{ ...ds[i], recommended: true }, ...ds.filter((_, j) => j !== i).map(({ recommended: _, ...d }) => d)]
    : []
}

/** An older checklist as one direction: do is the agent's, ticked should and unticked could; a blocking decision is a must. */
export const fromChecklist = (steps: Step[]): Direction[] =>
  !steps.length
    ? []
    : [
        {
          title: 'Next',
          recommended: true,
          steps: steps.map((x): Move =>
            x.kind === 'decide'
              ? {
                  act: 'decide',
                  need: x.blocking ? 'must' : 'should',
                  text: x.text,
                  options: x.options,
                  ...(x.why && { why: x.why }),
                  ...(x.blocking && { blocking: true }),
                }
              : {
                  act: x.kind === 'publish' ? 'publish' : 'agent',
                  need: x.checked ? 'should' : 'could',
                  text: x.text,
                  ...(x.why && { why: x.why }),
                },
          ),
        },
      ]

/** The recommended direction as an older checklist, for readers from before directions (the stack card, mobile). */
export const toChecklist = (ds: Direction[]): Step[] =>
  (ds[0]?.steps ?? []).map((m): Step =>
    m.act === 'decide'
      ? {
          text: m.text,
          kind: 'decide',
          options: m.options,
          ...(m.why && { why: m.why }),
          ...(m.blocking && { blocking: true }),
        }
      : {
          text: m.text,
          kind: m.act === 'publish' ? 'publish' : 'do',
          checked: m.need !== 'could',
          ...(m.why && { why: m.why }),
        },
  )

/** The action registry's ids (actions.ts DEFS, kept equal by a test): an action step names one of these. */
export const ACTIONS = [
  'link-stack',
  'smart-rebase',
  'merge-stack',
  'finalize',
  'rerun-ci',
  'fix-ci',
  'ready',
  'review-stack',
  'crit-restart',
  'crit-stop',
  'rerun',
  'explain',
  'cancel',
]

/** A watch's condition on a PR, as data Concierge reads with all its endings (conds.ts); a shell check stays the agent's. */
export function condOf(m: Move, pr?: number): import('./conds.ts').Cond | undefined {
  const n = m.pr ?? pr
  return !m.check && n && m.cond ? { kind: m.cond, pr: n } : undefined
}

/** What a go knows about the PRs of the run it was chosen from: its own PR (a PR's go), a ticket run's open PRs of
 *  yours (oldest first), a stack run's PRs (bottom to top). All by number, in the run's repository. */
export type StepCtx = { pr?: number; prs?: number[]; stack?: number[] }
/** The actions that act on a stack as a whole, whichever of its PRs they are run from. */
export const STACK_ACTIONS = ['link-stack', 'smart-rebase', 'merge-stack', 'review-stack']
/**
 * The PR a publish or action step is for, from any run, and the scope it runs with. A step that names one (`pr`, or
 * the only #N in its text that the run holds) gets it; a stack run's publish and its stack-wide actions go to its top
 * PR as the whole stack; a ticket's run gets its PR (the newest, when it opened several). Undefined only when the run
 * has no PR at all: the caller's fallback (a ticket whose branch was never pushed: push it and open the PR). Before,
 * a ticket's or a stack's run could end at "an action is for a PR" or hand a publish to an agent that may not push.
 */
export function prForStep(
  m: Pick<Move, 'act' | 'pr' | 'action' | 'text'>,
  ctx: StepCtx,
): { pr: number; scope: 'this' | 'stack' } | undefined {
  const held = [...new Set([...(ctx.stack ?? []), ...(ctx.prs ?? []), ...(ctx.pr ? [ctx.pr] : [])])]
  const inText = [
    ...new Set([...(m.text ?? '').matchAll(/#(\d+)\b/g)].map((x) => Number(x[1])).filter((n) => held.includes(n))),
  ]
  const named = m.pr ?? (inText.length === 1 && held.length > 1 ? inText[0] : undefined)
  if (ctx.stack?.length) {
    const top = ctx.stack.at(-1)!,
      whole = m.act === 'publish' || STACK_ACTIONS.includes(m.action ?? '')
    // the stack's publish and its stack-wide actions are the stack's whatever PR is named; any other action is the named PR's, or every PR's
    return whole || named === undefined
      ? { pr: whole && named !== undefined && ctx.stack.includes(named) ? named : top, scope: 'stack' }
      : { pr: named, scope: 'this' }
  }
  const pr = named ?? ctx.pr ?? ctx.prs?.at(-1)
  return pr === undefined ? undefined : { pr, scope: 'this' }
}

/**
 * A direction you chose, as what Concierge does now and what the agent is told. `ticked`: the steps you kept (a must
 * always is). Concierge's own steps run now; the agent's go in one message with your picks and words. When jobs or
 * watches are among them, the message waits for all of them to end (`waits`), and goes with their results.
 * Agent work listed before a job (fix, then evaluate) goes first: the agent is told to ask for the jobs once done.
 */
export function planGo(
  d: Direction,
  ticked: Record<number, boolean>,
  picks: Record<number, number>,
  words = '',
  again = 0,
) {
  const kept = d.steps
    .map((m, i) => ({ m, i }))
    .filter(({ m, i }) => m.need === 'must' || (ticked[i] ?? m.need === 'should'))
  const waitsOn = (m: Move) => m.act === 'job' || m.act === 'watch' || m.act === 'side'
  const firstWait = kept.findIndex(({ m }) => waitsOn(m))
  const agentFirst = firstWait > 0 && kept.slice(0, firstWait).some(({ m }) => m.act === 'agent')
  // a publish, an action or a handover listed after agent work is for after that work: run at once, a "force-push the
  // rebased branch" went before the agent had made it ("no fix is marked to push"). It stays with the direction: the
  // agent offers it again once its part is done
  const firstAgent = kept.findIndex(({ m }) => m.act === 'agent')
  const later =
    firstAgent < 0
      ? []
      : kept.slice(firstAgent + 1).filter(({ m }) => m.act === 'publish' || m.act === 'action' || m.act === 'handover')
  const side = kept.filter(
    (k) => k.m.act !== 'agent' && k.m.act !== 'decide' && !(agentFirst && waitsOn(k.m)) && !later.includes(k),
  )
  const waits = side.filter(({ m }) => waitsOn(m))
  // the checklist's own wording (reply.ts composeChecklist): a "Go ahead with" line naming another of your PRs still goes to that PR's agent
  const go = kept.filter(({ m }) => m.act === 'agent').map(({ m }) => `- ${m.text}`)
  const decided = kept
    .filter(({ m }) => m.act === 'decide')
    .map(({ m, i }) => {
      const o =
        m.options?.[
          picks[i] ??
            Math.max(
              0,
              m.options.findIndex((x) => x.recommended),
            )
        ]
      return o ? `- ${m.text}: ${o.reply ?? o.label}` : ''
    })
    .filter(Boolean)
  const not = d.steps.filter((m, i) => m.act === 'agent' && !kept.some((k) => k.i === i)).map((m) => `- ${m.text}`)
  const lines = [
    `I chose: ${d.title}.`,
    go.length ? `Go ahead with:\n${go.join('\n')}` : '',
    // the step is the work, to its end: an agent investigated for a minute, handed back "still not implemented" and
    // offered the same direction again, six times over
    go.length
      ? 'Carry these through to done in this turn: make the change and verify it. Hand back when they are done, or when only I can unblock you.'
      : '',
    go.length && again
      ? `This is the ${again + 1}${again === 1 ? 'nd' : again === 2 ? 'rd' : 'th'} time I choose this: each time it came back unfinished and offered again. Do not hand back with it open once more. If something stops you from finishing, say exactly what, as a decide step for me to answer, and don't offer this same direction again.`
      : '',
    decided.length ? `My decisions:\n${decided.join('\n')}` : '',
    not.length ? `Not now (don't do these):\n${not.join('\n')}` : '',
    later.length
      ? `These come after your work and are Concierge's to run, never yours: once your part is done, offer them again in your next moves, recommended:\n${later.map(({ m }) => `- ${m.act}: ${m.text}`).join('\n')}`
      : '',
    agentFirst
      ? `Once that is done, ask Concierge for these as job, watch or side steps in your next moves, recommended: ${kept
          .filter(({ m }) => waitsOn(m))
          .map(({ m }) => {
            const { id: _i, after: _a, ...step } = m as Move & { id?: string; after?: string }
            return JSON.stringify(step)
          })
          .join(', ')}`
      : '',
    words.trim(),
  ].filter(Boolean)
  const hasAgent = kept.some(({ m }) => m.act === 'agent' || m.act === 'decide') || !!words.trim() || agentFirst
  return {
    side: side.map(({ m, i }) => ({ ...m, i })),
    later: later.map(({ m, i }) => ({ ...m, i })),
    waits: waits.length,
    message: hasAgent || waits.length ? lines.join('\n\n') : undefined,
  }
}

/** What a go is, step by step, for the card to follow: sent (the agent's), started, running, done, failed. */
export type GoState = 'sent' | 'started' | 'running' | 'done' | 'failed' | 'held' | 'cancelled'
export type Go = {
  id: string
  dir: string
  at: string
  again?: number
  /* times in a row this same direction was chosen before */ steps: {
    i: number
    act: Act
    text: string
    state: GoState
    watch?: string
    run?: string
    op?: string
    move?: Move
    note?: string
    log?: string
    on?: string
  }[]
  message?: string
  results: string[]
  woke?: string
}

/** The agent's wake once every job, watch and side quest of a go ended: each one's result, then what it was asked to do. */
export const goWake = (g: Go) =>
  `Everything you asked Concierge to run for "${g.dir}" has ended:\n\n${g.results.join('\n\n')}\n\n${g.message ?? 'Carry on with these results.'}`

/** Any hand-back in today's convention: its directions, or an older checklist as one (what every reader is given). */
export const withDirections = <T extends { steps: Step[]; directions?: Direction[] } | null | undefined>(n: T): T =>
  n && !n.directions?.length && n.steps?.length ? { ...n, directions: fromChecklist(n.steps) } : n
/** A direction a page sends back: only one made from an older checklist (agent work, decisions, Publish), never one that runs commands. */
export const safeDirection = (d: unknown): Direction | undefined => {
  const [x] = directionsOf([d])
  return x && x.steps.every((m) => m.act === 'agent' || m.act === 'decide' || m.act === 'publish') ? x : undefined
}

/** Said at the end of every message Concierge sends an agent: a long conversation copies its own older answers, so the
 *  format is repeated where it is read last. */
export const MOVES_REMINDER =
  ' End your turn with your next moves: a deck-next block {"directions":[{"title","recommended","steps":[{"act","need","text",…}]}]} (never the older {"steps":[…]}). A job or watch Concierge still runs for you stays only while your directions list it (same text): leave it out and Concierge cancels it. Something blocked you (a denied command, a failing step, a missing key)? Never stop at "run this yourself": offer the directions that get past it from the same set (a publish step with "force":true for a rebased branch, a job on the VPN machine, a side quest for a blocker outside your task, a handover, a decide). Things drift from the plan (a branch moved or was rebased elsewhere, a rebase conflicted, a step Concierge ran failed): never end at the failure. Read how things are now, say what changed, and offer directions that fit the new state. A command you can\'t run in your session (an eval, a suite, anything needing a VPN, keys or a network you lack) is never "run it and paste": first check here what is missing (try it, look for the env file or key), then offer it as a job step {"act":"job","run":"<exact command>","at":"<git ref>","on":"vpn","needs":["<each condition it needs>"],"for":<minutes>}.'
