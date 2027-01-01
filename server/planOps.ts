// A plan's shape and the changes made to it (op lines from the planner, your edits, the moves of a scenario): pure, no
// node, so the page applies a scenario's moves to a copy for the what-if view exactly as the server applies them.
import { tiesOf } from './planGround.ts'
export type Kind = 'goal' | 'milestone' | 'epic' | 'ticket'
export type PlanNode = {
  id: string
  kind: Kind
  title: string
  description?: string
  short?: string // its name on the board, 1 to 4 words (the title stays the whole outcome: in Linear, on hover)
  parent?: string // the node it sits under
  priority?: 1 | 2 | 3 | 4 // Linear's: urgent, high, medium, low
  estimate?: number // points
  by?: 'agent' | 'you' // who made it or last changed it
  created?: { id: string; identifier?: string; url: string; node?: string } // made in Linear (a goal: a project; a milestone: a project milestone), or on GitHub (node: the issue's id there, for its project)
  state?: { name: string; type: string } // in Linear: its workflow state (type: backlog, unstarted, started, completed, canceled)
  assignee?: string
  target?: string // a milestone's target date
  refine?: string // what it still needs before someone can pick it up (an open question, a missing decision)
  rank?: number // its place in the order of work (lower first); unset: by priority, then where it sits
  assigneeId?: string // in Linear: who it is assigned to (assignee: their name)
  cutFrom?: string // cut to Later: the node it sat under, to put it back
  synced?: import('./planSync.ts').Synced // as its tracker last had it (planSync.ts): what differs since is pending
  // the planning best practices the planner fills: how much it is worth (RICE, effort being the estimate), what kind of
  // must it is (MoSCoW), and when it belongs (now, next, later)
  rice?: { reach: number; impact: number; confidence: number }
  moscow?: 'must' | 'should' | 'could' | 'wont'
  horizon?: 'now' | 'next' | 'later'
  covers?: string[] // the obligations it covers (readiness.ts: dpia, security-review…)
  risk?: { likelihood: 1 | 2 | 3; impact: 1 | 2 | 3; note: string } // a risk it carries or mitigates, for the register
  // where it comes from in the code (planGround.ts): the finding it answers, and the files it changes or adds
  from?: string
  touches?: string[]
}
// an angle the plan hasn't covered yet (compliance, security, constraints, the clients it touches…): drawn faint on the
// map where it would go, for the product manager to explore with a click
export type Gap = { id: string; area: string; title: string; why: string; under?: string }
export type Link = { from: string; to: string } // `from` has to be done before `to` (Linear: from blocks to)
// quick: a short question and its answer from the small model (plans.ts quickAsk): no planner turn, the draft untouched
export type Said = { who: 'you' | 'agent'; text: string; at: string; turn?: string; quick?: true } // turn: the draft changes this reply made
export type Plan = {
  spun?: { id: string; title: string; turn: string }[] // the plans split out of it, each with the reply that did it (plans.ts spinNow): the conversation shows them there
  refused?: string[] // the planner's changes that didn't go into the draft last turn: told to it at its next (plans.ts draft)
  undo?: number
  redo?: number // steps to undo and redo, as the page gets it (plans.ts withHistory); never kept
  tied?: import('./planTies.ts').Tied[] // the plans tied to it from either end, as the page gets it; never kept
  flow?: import('./planFlow.ts').Flow // where it stands among the others, as the page gets it; never kept
  pending?: import('./planSync.ts').Pending[] // what its tracker does not have yet, as the page gets it; never kept
  id: string
  title: string
  brief: string
  method: 'agile' | 'waterfall'
  skill?: string
  team?: string
  repo?: string // the repository its work is for (owner/repo), as you set it; unset: read from its tickets (plans.ts repoOf)
  org?: string // the organization it is for (orgs.ts planOrg: its compliance profile, its trackers)
  nodes: PlanNode[]
  links: Link[]
  messages: Said[]
  busy?: boolean
  live?: string // the reply as it streams
  cutAt?: string // the message (its time) a restart cut the planner on, run again once (plans.ts resumeCut)
  creating?: boolean
  error?: string
  sessionId?: string
  sessionOn?: string // the account that conversation is on
  costUsd: number
  at: string
  ties?: import('./planTies.ts').Tie[] // the other plans this one feeds, needs, runs beside or replaces (planTies.ts)
  related?: string[] // the links made in Linear ("from>to")
  // the tracker's blocks that reach out of the plan (planFlow.ts): "node>trackerId" (its node blocks that issue) and
  // "trackerId>node" (that issue blocks its node); kept at each read of the tracker
  outside?: string[]
  tiesWritten?: string[] // the ties written to Linear as project dependencies ("kind>plan")
  unwritable?: string[] // dependencies and ties the tracker refused: not asked again at every Write
  toWrite?: Op[] // the planner's other Linear writes (op linear-write) among the plan's changes: made when it is sent
  // in Linear: the project its tickets are in, and the projects Linear says come before it (project dependencies)
  linearProject?: string
  projectBefore?: string[]
  trackedAt?: string // when its tickets' states were last read from the tracker
  waited?: string[] // the plans it was last seen waiting for: one that is done since is announced once
  ghProject?: { id: string; url: string; added: string[] } // on GitHub: the project its issues are in, and which nodes are added
  // an initiative (initiative.ts): a plan that umbrellas projects, each epic of its map one project; `split`: the epics
  // already made projects (epic → plan). A project inside one says so in `within`. In Linear an initiative is a Linear
  // initiative (`linearInitiative`, `linked`: the projects linked to it); on GitHub, `ghProject` holds every project's issues
  kind?: 'initiative'
  within?: string
  // still an idea (ideas.ts): kept here, shaped in conversation, nothing in a tracker; ended by making it a project or an initiative
  idea?: import('./ideas.ts').Idea
  split?: Record<string, string>
  linearInitiative?: { id: string; url: string }
  linked?: string[]
  // an existing Linear project the plan contributes to: its vision and timeline, and whether you lead it (then the
  // plan may rewrite its vision; otherwise it only adds tickets)
  project?: {
    id: string
    name: string
    url: string
    lead: boolean
    leadName?: string
    vision: string
    startDate?: string
    targetDate?: string
    members: number
    syncedAt: string
  }
  // where the code stands for its brief, and the direction you chose (planGround.ts): written before any ticket
  ground?: import('./planGround.ts').Ground
  // its challenge: of its first tickets, or asked for (planChallenge.ts)
  challenge?: import('./planChallenge.ts').Challenge
  // its agreement (prd.ts): the PRD document's text as last read or written, and where it lives in Linear
  prd?: { id?: string; url?: string; text: string; at: string }
  // the PRD as it will be once published: what Concierge added since (where the code stands, decisions), held here
  prdHeld?: { text: string; at: string; product?: boolean } // product: Product's part was rewritten here
  vision?: string // a new vision the agent proposes (only for a project you lead), for you to apply
  // what the agent needs from you, each with options and its pick (answered with a click), and what you could do next:
  // both from its last reply
  account?: import('./modelChoice.ts').Pick // the one you picked for this plan, in place of the app's choice (ownPick.ts)
  asks?: { q: string; options: string[]; pick?: number }[]
  suggest?: string[]
  gaps?: Gap[]
  // the decisions still open, as the planner keeps them (who builds it, who owns a task, a choice nobody made): an
  // unknown stays one, said and listed, instead of a guess. Each with the goal or epic it hangs over
  tbd?: { what: string; under?: string }[]
  people?: number
  pace?: number // the forecast's: people on it, and points each finishes a week
  appetite?: { weeks: number; from: string } // how much time the work is worth (Shape Up): the plan fits its scope into it
  members?: { id: string; name: string }[] // the project's people in Linear, to assign work to
  // moves being tried: applied to a copy for the what-if view, and to the plan (and Linear) only on Apply
  scenario?: { ops: Op[]; at: string; why?: string }
}
// what a change rests on: a lookup (a metric, a ticket, an incident) or what you said, in a few words
export type Because = { source: string; text: string; url?: string }
export type Op = { turn?: string; because?: Because[] } & (
  | ({
      op: 'add'
      id: string
      kind: Kind
      title: string
      parent?: string
      description?: string
      priority?: 1 | 2 | 3 | 4
      estimate?: number
      refine?: string
    } & Best)
  | ({
      op: 'update'
      id: string
      title?: string
      parent?: string
      description?: string
      priority?: 1 | 2 | 3 | 4
      estimate?: number
      kind?: Kind
      refine?: string
    } & Best)
  | { op: 'remove'; id: string }
  // work that leaves this plan for a plan of its own: the new plan is made at once, local only, with these items (and
  // what sits under them), tied to this one (plans.ts spinNow); their removal from this map goes through the draft
  | { op: 'spinoff'; title: string; brief?: string; ids: string[]; tie?: import('./planTies.ts').TieKind }
  | { op: 'link' | 'unlink'; from: string; to: string }
  | { op: 'vision'; text: string } // a new vision for the project (only when you lead it)
  | { op: 'ask'; q: string; options: string[]; pick?: number } // a question for the product manager, with its options
  | { op: 'next'; items: string[] } // what the product manager could do next
  | { op: 'gaps'; items: Omit<Gap, 'id'>[] } // the angles not covered yet (the whole list, each reply)
  | { op: 'tbd'; items: { what: string; under?: string }[] } // the decisions still open (the whole list)
  // a strategic move: where it sits in the order, under which epic, how urgent, who works it, or cut to Later (and
  // back). Unlike update it also moves what is already in Linear (Apply writes it there)
  // a scenario the planner proposes: moves for the product manager to try (never applied by it)
  | { op: 'propose'; ops: Op[]; why?: string }
  | {
      op: 'move'
      id: string
      rank?: number
      estimate?: number
      parent?: string
      priority?: 1 | 2 | 3 | 4
      assignee?: string | null
      assigneeId?: string | null
      cut?: boolean
    }
  // an item already in Linear: its words or its status there (Apply writes it; until then it is the draft's)
  | { op: 'linear'; id: string; title?: string; description?: string; state?: LinearState }
  // anything else in Linear, as one of its own writes (a view, a label, a relation, a milestone, a status post…): kept in
  // the draft with why, made on Apply (plans.ts LINEAR_WRITES says which)
  | { op: 'linear-write'; mutation: string; input: Record<string, unknown>; target?: string; why?: string }
  // the PRD (prd.ts): Product's part rewritten (in the draft, written on Apply), or an engineering decision (added at once)
  | { op: 'prd'; product: string; why?: string }
  | { op: 'challenge'; n: number; did: string; how?: string } // what it did with one change of the challenge (planChallenge.ts tookChange)
  | { op: 'decision'; text: string }
  | { op: 'code' } // it needs the code for this, and it is not in this turn: the turn runs again where it is (machines.ts codeAt)
  // where the code stands and the ways to go (planGround.ts): checked against the repository, kept on the plan and in the PRD
  | { op: 'ground'; findings: unknown; directions: unknown }
  | import('./ideas.ts').IdeaOp // an idea's name, brief, size (ideas.ts)
)
export const LINEAR_STATES = ['triage', 'backlog', 'unstarted', 'started', 'completed', 'canceled'] as const
/** An owner nobody has named yet: the item's assignee, said as such, and no one in Linear. */
export const TBD = 'TBD'
export type LinearState = (typeof LINEAR_STATES)[number]
const STATE_NAME: Record<LinearState, string> = {
  triage: 'Triage',
  backlog: 'Backlog',
  unstarted: 'Todo',
  started: 'In Progress',
  completed: 'Done',
  canceled: 'Canceled',
}

/** The changes to the map itself: what the planner drafts and a scenario holds (the rest are its reply: asks, next steps…). */
export const BOARD = new Set<Op['op']>([
  'add',
  'update',
  'remove',
  'link',
  'unlink',
  'move',
  'linear',
  'linear-write',
  'prd',
])
/** Evidence as kept: at most three, short, and a link only when it is a web one. */
export const becauseOf = (b: unknown): Because[] | undefined => {
  const out = (Array.isArray(b) ? b : [])
    .filter((x) => x?.source && x?.text)
    .slice(0, 3)
    .map((x) => ({
      source: String(x.source).slice(0, 40),
      text: String(x.text).slice(0, 200),
      ...(/^https?:\/\//.test(String(x.url ?? '')) && { url: String(x.url).slice(0, 500) }),
    }))
  return out.length ? out : undefined
}

export const LATER = 'later' // the epic cut work goes under
type Best = {
  short?: string
  rice?: PlanNode['rice']
  moscow?: PlanNode['moscow']
  horizon?: PlanNode['horizon']
  covers?: string[]
  risk?: PlanNode['risk']
  from?: string
  touches?: string[]
}
/** RICE: reach × impact × confidence over effort (the estimate; 1 when unsized). Higher is worth more. */
export const riceOf = (n: PlanNode) =>
  n.rice ? (n.rice.reach * n.rice.impact * n.rice.confidence) / Math.max(1, n.estimate ?? 1) : undefined
const best = (o: Best, g?: import('./planGround.ts').Ground): Best => ({
  ...tiesOf(o, g),
  ...(typeof o.short === 'string' && o.short.trim() && { short: o.short.trim().replace(/\s+/g, ' ').slice(0, 40) }),
  ...(o.rice &&
    [o.rice.reach, o.rice.impact, o.rice.confidence].every((v) => Number.isFinite(Number(v))) && {
      rice: {
        reach: Number(o.rice.reach),
        impact: Number(o.rice.impact),
        confidence: Math.min(1, Math.max(0, Number(o.rice.confidence))),
      },
    }),
  ...(o.moscow && ['must', 'should', 'could', 'wont'].includes(o.moscow) && { moscow: o.moscow }),
  ...(o.horizon && ['now', 'next', 'later'].includes(o.horizon) && { horizon: o.horizon }),
  ...(Array.isArray(o.covers) && {
    covers: o.covers
      .map(String)
      .filter((x) => /^[a-z0-9-]{2,40}$/.test(x))
      .slice(0, 8),
  }),
  ...(o.risk &&
    [1, 2, 3].includes(Number(o.risk.likelihood)) &&
    [1, 2, 3].includes(Number(o.risk.impact)) && {
      risk: {
        likelihood: Number(o.risk.likelihood) as 1,
        impact: Number(o.risk.impact) as 1,
        note: String(o.risk.note ?? '').slice(0, 200),
      },
    }),
})

/** A question asked again while it still waits for you is the same question, as it was asked last. */
export const askedOnce = (asks: NonNullable<Plan['asks']>) =>
  asks.filter((a, i) => !asks.slice(i + 1).some((b) => b.q === a.q))

/** Apply one change to the map; one that doesn't fit (an unknown node, a loop) is skipped. Created nodes keep their link to Linear. */
export function apply(p: Plan, o: Op, by: 'agent' | 'you'): boolean {
  if (o.op === 'ask') {
    const options = Array.isArray(o.options) ? o.options.map(String).filter(Boolean).slice(0, 4) : []
    if (!o.q || options.length < 2) return false
    p.asks = askedOnce([
      ...(p.asks ?? []),
      {
        q: String(o.q).slice(0, 300),
        options: options.map((x) => x.slice(0, 120)),
        ...(Number.isInteger(o.pick) && o.pick! < options.length && { pick: o.pick }),
      },
    ])
    return true
  }
  if (o.op === 'next') {
    p.suggest = (Array.isArray(o.items) ? o.items : [])
      .map(String)
      .filter(Boolean)
      .slice(0, 4)
      .map((x) => x.slice(0, 90))
    return true
  }
  if (o.op === 'tbd') {
    p.tbd = (Array.isArray(o.items) ? o.items : [])
      .filter((x) => x?.what)
      .slice(0, 8)
      .map((x) => ({
        what: String(x.what).slice(0, 90),
        ...(x.under && p.nodes.some((n) => n.id === x.under) && { under: String(x.under) }),
      }))
    if (!p.tbd.length) delete p.tbd
    return true
  }
  if (o.op === 'gaps') {
    const items = Array.isArray(o.items) ? o.items : []
    p.gaps = items
      .filter((g) => g?.title)
      .slice(0, 8)
      .map((g, i) => ({
        id: `gap${i}`,
        area: String(g.area ?? 'other')
          .slice(0, 30)
          .toLowerCase(),
        title: String(g.title).slice(0, 90),
        why: String(g.why ?? '').slice(0, 240),
        ...(g.under && p.nodes.some((n) => n.id === g.under) && { under: g.under }),
      }))
    return true
  }
  if (o.op === 'propose') {
    // only moves, only of what exists: added to whatever is being tried
    const moves = (Array.isArray(o.ops) ? o.ops : [])
      .filter((x): x is Extract<Op, { op: 'move' }> => x?.op === 'move' && p.nodes.some((n) => n.id === x.id))
      .slice(0, 100)
    if (!moves.length) return false
    p.scenario = {
      ops: [...(p.scenario?.ops ?? []), ...moves],
      at: new Date().toISOString(),
      ...(o.why && { why: String(o.why).slice(0, 300) }),
    }
    return true
  }
  if (o.op === 'vision') {
    if (!p.project || p.project.lead) {
      p.vision = String(o.text ?? '').slice(0, 20_000)
      return true
    }
    return false
  }
  const has = (id?: string) => !!id && p.nodes.some((n) => n.id === id)
  const under = (id: string, anc: string): boolean => {
    let n = p.nodes.find((x) => x.id === id)
    for (let i = 0; n && i < 50; i++) {
      if (n.parent === anc) return true
      n = p.nodes.find((x) => x.id === n!.parent)
    }
    return false
  }
  switch (o.op) {
    case 'add': {
      if (!o.id || !o.title) return false
      if (has(o.id)) return apply(p, { ...o, op: 'update' }, by)
      if (p.project && o.kind === 'goal' && p.nodes.some((n) => n.kind === 'goal')) return false // the project is the goal
      p.nodes.push({
        id: o.id,
        kind: o.kind ?? 'ticket',
        title: o.title,
        ...(has(o.parent) && { parent: o.parent }),
        description: o.description,
        priority: o.priority,
        estimate: o.estimate,
        ...(o.refine && { refine: String(o.refine).slice(0, 200) }),
        ...best(o, p.ground),
        by,
      })
      return true
    }
    case 'update': {
      const n = p.nodes.find((x) => x.id === o.id)
      if (!n) return false
      // in its tracker already: it changes here all the same, and the change is written there at the next Write
      // (planSync.ts). Only its short label stays out: its name is its title, as its tracker shows it
      const {
        op: _,
        id: __,
        parent,
        short: _s,
        rice: _r,
        moscow: _m,
        horizon: _h,
        covers: _c,
        risk: _k,
        from: _f,
        touches: _t,
        ...rest
      } = o
      const mine = n.created ? (({ short: _x, ...b }) => b)(best(o, p.ground)) : best(o, p.ground)
      const fields = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined))
      if (n.created && !Object.keys(mine).length && !Object.keys(fields).length && parent === undefined) return false
      Object.assign(n, fields, mine, { by })
      if (n.refine === '') delete n.refine
      if (parent !== undefined) {
        if (!parent) delete n.parent
        else if (has(parent) && parent !== n.id && !under(parent, n.id)) n.parent = parent
      }
      return true
    }
    case 'remove': {
      if (!has(o.id) || p.nodes.find((x) => x.id === o.id)!.created) return false
      const gone = new Set([o.id])
      let grew = true
      while (grew) {
        grew = false
        for (const n of p.nodes)
          if (n.parent && gone.has(n.parent) && !gone.has(n.id)) {
            gone.add(n.id)
            grew = true
          }
      }
      p.nodes = p.nodes.filter((n) => !gone.has(n.id))
      p.links = p.links.filter((l) => !gone.has(l.from) && !gone.has(l.to))
      return true
    }
    case 'link': {
      if (!has(o.from) || !has(o.to) || o.from === o.to || p.links.some((l) => l.from === o.from && l.to === o.to))
        return false
      // no loops: `to` must not already lead to `from`
      const leads = (a: string, b: string, seen = new Set<string>()): boolean =>
        a === b || (!seen.has(a) && (seen.add(a), p.links.some((l) => l.from === a && leads(l.to, b, seen))))
      if (leads(o.to, o.from)) return false
      p.links.push({ from: o.from, to: o.to })
      return true
    }
    case 'unlink': {
      const n = p.links.length
      p.links = p.links.filter((l) => !(l.from === o.from && l.to === o.to))
      return p.links.length < n
    }
    // nothing on the map: Linear's own, made on Apply
    case 'linear-write':
      return typeof o.mutation === 'string' && !!o.input && typeof o.input === 'object'
    // nothing on the map: the PRD's, written on Apply (prd) or at once by plans.ts (decision)
    case 'prd':
      return typeof o.product === 'string' && !!o.product.trim()
    case 'decision':
      return typeof o.text === 'string' && !!o.text.trim()
    case 'linear': {
      // only what is in Linear: a draft item takes update instead
      const n = p.nodes.find((x) => x.id === o.id)
      if (!n?.created) return false
      const title = typeof o.title === 'string' && o.title.trim() ? o.title.trim().slice(0, 250) : undefined
      const state = o.state && (LINEAR_STATES as readonly string[]).includes(o.state) ? o.state : undefined
      if (!title && o.description === undefined && !state) return false
      if (title) n.title = title
      if (typeof o.description === 'string') n.description = o.description
      if (state) n.state = { name: STATE_NAME[state], type: state }
      return true
    }
    case 'move': {
      const n = p.nodes.find((x) => x.id === o.id)
      if (!n || n.kind === 'goal') return false
      if (o.cut === true && !n.cutFrom) {
        // under one Later epic, at the lowest priority: the cut stays visible, and comes back with cut: false
        let later = p.nodes.find((x) => x.id === LATER)
        if (!later) {
          later = { id: LATER, kind: 'epic', title: 'Later: beyond the appetite', priority: 4, by }
          const g = p.nodes.find((x) => x.kind === 'goal')
          if (g) later.parent = g.id
          p.nodes.push(later)
        }
        n.cutFrom = n.parent ?? ''
        n.parent = LATER
        n.priority = 4
      } else if (o.cut === false && n.cutFrom !== undefined) {
        if (n.cutFrom && has(n.cutFrom)) n.parent = n.cutFrom
        else delete n.parent
        delete n.cutFrom
      }
      if (
        o.parent !== undefined &&
        o.parent !== n.parent &&
        has(o.parent) &&
        o.parent !== n.id &&
        !under(o.parent, n.id)
      ) {
        n.parent = o.parent
        delete n.cutFrom
      }
      if (o.rank !== undefined && Number.isFinite(o.rank)) n.rank = o.rank
      if (o.priority !== undefined && [1, 2, 3, 4].includes(o.priority)) n.priority = o.priority
      if (o.estimate !== undefined && Number.isFinite(o.estimate) && o.estimate > 0)
        n.estimate = Math.min(100, Math.round(o.estimate))
      if (o.assignee !== undefined) {
        if (o.assignee) {
          n.assignee = o.assignee
          // to be decided (TBD) is no one in Linear: nothing is assigned there
          if (o.assigneeId && o.assignee !== TBD) n.assigneeId = o.assigneeId
          else delete n.assigneeId
        } else {
          delete n.assignee
          delete n.assigneeId
        }
      }
      n.by = by
      return true
    }
  }
  return false
}

/** A copy of the plan with these changes made: the what-if of a scenario. */
export function applyAll(p: Plan, ops: Op[], by: 'agent' | 'you' = 'you'): Plan {
  const q = structuredClone({ ...p, scenario: undefined })
  for (const o of ops) apply(q, o, by)
  return q
}
