// The shapes the page sends to the server's write routes: one place, read by the server (to check a body) and by the page
// (for its type). Each is loose on purpose: a field the old page sent that is not named here passes through, and a
// field is only refused when it is there with the wrong type. Behaviour the routes already had (a blank text, a length cap,
// a name that is unknown) stays in the routes, with its own message. Request bodies only; nothing here is what a route answers.
import * as v from 'valibot'

const text = v.optional(v.string())
const flag = v.optional(v.boolean())
const names = v.optional(v.record(v.string(), v.string()))
const list = v.optional(v.array(v.string()))
const some = v.optional(v.looseObject({}))

/** POST /exec: start work on tickets (ids), as stacks the plan makes or one PR. */
// (ids, stacks and note are checked by the route, which says what is wrong with them in its own words)
export const StartRun = v.looseObject({
  ids: v.optional(v.unknown()),
  stacks: v.optional(v.unknown()),
  note: v.optional(v.unknown()),
  prep: v.optional(v.unknown()),
  mode: v.optional(v.unknown()),
  /** start although the tickets' plan waits for another plan (server/plans.ts planHold): the second press */
  anyway: v.optional(v.unknown()),
})
/** POST /exec/action: do one thing with a ticket (note: what you added). */
export const TicketAction = v.looseObject({ id: text, action: text, note: v.nullish(v.string()) })
/**
 * The model for one message, picked by hand (Advanced; server/modelChoice.ts). Absent: Auto, the account and model Settings
 * route the work to. account: one of the accounts (its id); provider: its tool, for "any Codex"; model: one of that
 * account's models (GET /models lists them). Applies to the run this message starts, and to no other.
 */
export const ModelChoice = v.strictObject({
  account: v.optional(v.string()),
  provider: v.optional(v.picklist(['claude', 'openai', 'llama', 'copilot', 'gemini', 'opencode'])),
  model: v.optional(v.string()),
})
export type ModelChoiceBody = v.InferOutput<typeof ModelChoice>
/** POST /pick: the account (and model) for one piece of work (`on`: "pr:<id>", "ticket:<id>", "plan:<id>") from now on;
 *  none puts it back to what the app's settings choose. */
export const PickBody = v.strictObject({ on: v.string(), model: v.optional(ModelChoice) })
/** POST /exec/:run/steer, /exec/:run/reply, /prs/:id/reply: your words to the agent. */
// board: said on the Board slide (shared/board.ts boardHint); never refused, whatever it holds
export const Words = v.looseObject({ text, board: v.optional(v.unknown()), model: v.optional(ModelChoice) })
/** POST /typed: the words you typed in the box, as you send them: a correction for your playbook is quoted from these.
 *  `on`: the box's thread ("pr:<id>", "ticket:<id>", "stack:<id of a PR of it>"). */
export const TypedBody = v.object({ text: v.string(), on: v.string() })
/** POST /prs/:id/threads/:thread/turns: your turn on a review thread, held until the turns are sent together. */
export const ThreadTurn = v.looseObject({ text })
/** POST /prs/:id/notes: your note on a box of the Board, held until the notes are sent together; and
 *  /prs/:id/notes/answer: your answer to a question of the Board, which goes to the agent at once. */
export const BoxNote = v.looseObject({ text, box: v.string(), title: v.optional(v.string()) })
/** POST /prs/:id/notes/ask: have the agent write its own notes on a box. */
export const BoxAsk = v.looseObject({ box: v.string(), title: v.optional(v.string()) })
/** POST /exec/tickets/:id/steer: your words to the ticket's agent, and where they go (to: 'pr' or 'stack'; else the rules say). */
export const TicketWords = v.looseObject({
  text,
  to: text,
  board: v.optional(v.unknown()),
  model: v.optional(ModelChoice),
})
/**
 * POST /frontdesk: words typed with no agent focused (dev/overhaul/front-desk.md). here: the journey key of the page or
 * selection ("pr:<id>", "ticket:<id>", "stack:<id>"); model: the pick for the run these words start, as on a reply.
 */
export const DeskSay = v.looseObject({ text, here: text, model: v.optional(ModelChoice) })
/** POST /frontdesk/:id: the person's say on a routed message: send it there (to: a journey key; part: one PR of it), cancel it, or send it now. */
export const DeskMove = v.looseObject({ to: text, part: text, cancel: flag, now: flag })
/** POST /settings: what Settings keeps (null for no daily budget). */
// publish: the switch "agents may publish" (server/publish.ts); an older page never sends it, and it stays as it is
export const SettingsBody = v.looseObject({
  timezone: text,
  jobMachine: text,
  maxJobs: v.optional(v.number()),
  replanCapUsd: v.optional(v.number()),
  dailyBudgetUsd: v.nullish(v.number()),
  publish: v.optional(v.boolean()),
})
/** POST /access: who may open it through the tailnet link. */
export const AccessBody = v.looseObject({ logins: v.array(v.string()) })
/** POST /plans: a new plan (appetite in weeks; 0 or none: no appetite). */
export const NewPlanBody = v.looseObject({
  title: v.nullish(v.string()),
  brief: v.nullish(v.string()),
  method: v.nullish(v.picklist(['agile', 'waterfall'])),
  appetite: v.nullish(v.number()),
  org: v.nullish(v.string()),
  /** the repository its work is for (owner/repo): its planner reads it */
  repo: v.nullish(v.string()),
  /** an initiative: a plan that umbrellas projects (server/initiative.ts); none: a project */
  kind: v.nullish(v.picklist(['initiative'])),
  /** a project made inside an initiative (its id) */
  within: v.nullish(v.string()),
  /** still an idea (server/ideas.ts): shaped in conversation, nothing in a tracker */
  idea: v.nullish(v.boolean()),
})
/** POST /plans/:id/drop: an idea set aside, or brought back. */
export const DropBody = v.looseObject({ dropped: v.boolean() })
/** POST /plans/:id/promote: an idea made a project or an initiative (inside the initiative `within`, for a project). */
export const PromoteBody = v.looseObject({
  as: v.picklist(['project', 'initiative']),
  within: v.nullish(v.string()),
})
/** POST /plans/:id/about: the project an idea is about (null: none) and what it does to it. */
export const AboutBody = v.looseObject({
  about: v.nullable(v.string()),
  effect: v.nullish(v.picklist(['supplement', 'reshape', 'separate'])),
})
/** POST /plans/:id/fold: an idea folded into the project it is about. */
export const FoldBody = v.looseObject({ into: v.string() })
/** POST /plans/:id: a change to a plan's own fields (appetite: weeks, or null for none). Only these are kept. */
export const PlanFields = v.looseObject({
  title: text,
  brief: text,
  method: v.optional(v.picklist(['agile', 'waterfall'])),
  skill: text,
  team: text,
  vision: text,
  org: text,
  repo: v.nullish(v.string()),
  people: v.optional(v.number()),
  pace: v.optional(v.number()),
  appetite: v.nullish(v.number()),
  /** the other plans it is tied to (server/planTies.ts): the whole list, replacing the one kept */
  ties: v.optional(v.array(v.looseObject({ to: v.string(), kind: v.string() }))),
  /** the initiative it is part of (its id), or null or '' for none */
  within: v.nullish(v.string()),
})
/** POST /plans/:id/project: the Linear project (or GitHub Project) a plan contributes to. */
export const PlanProject = v.looseObject({ project: text })
/** POST /plans/:id/scenario, /scenario/add, /edit: moves on the board (each op is checked by the plan, not here). */
/**
 * POST /assistant/ask: a question to the read-only assistant, with where the person is (page.view: a place of the shell,
 * target: "pr:<id>" or "ticket:<id>" when one is open, mode: the open pane), the model pick (Advanced only; Basic is
 * always Auto) and the last turns of this conversation (the page keeps them; the server reads three).
 */
export const AssistantAsk = v.looseObject({
  text,
  page: v.optional(
    v.looseObject({
      view: text,
      target: text,
      mode: text,
      start: v.optional(text),
      startWhy: v.optional(text),
      kept: v.optional(text), // a kept answer (GET /assistant/kept), asked for again
      // what is on the screen, for the cursor to point at (src/next/cursor/places.ts): the server clips and scrubs it
      places: v.optional(
        v.array(v.looseObject({ at: v.string(), what: v.optional(v.string()), open: v.optional(v.boolean()) })),
      ),
    }),
  ),
  model: v.optional(ModelChoice),
  history: v.optional(v.array(v.looseObject({ q: v.string(), a: v.string() }))),
})
/** POST /plans/:id/ask: a quick question about the plan, or about one stream or ticket of it (about: its id). */
export const PlanAsk = v.looseObject({ text, about: v.optional(v.string()) })
export const PlanOps = v.looseObject({ ops: v.optional(v.array(v.looseObject({}))) })
/** POST /plan-rules: a workspace's planning rules; only those sent change. */
export const PlanRulesBody = v.looseObject({ owner: text, rules: some })
/** POST /workspaces: add (on) or take away a workspace. */
export const WorkspaceBody = v.looseObject({ owner: text, on: flag })
/** POST /orgs: where an organization manages its work. */
export const TrackerBody = v.looseObject({ owner: text, tracker: text })
/** POST /pins and /aside: bookmark (on) or drop one (key: "pr:<id>" or "ticket:<id>"). */
export const PinBody = v.looseObject({ key: v.string(), on: flag })
/** POST /snooze: away until it changes, or until a time (ISO); on: false brings it back. */
export const SnoozeBody = v.looseObject({ key: v.string(), on: flag, until: text })
export const AskBody = v.object({ key: v.string() })
/** POST /lane: the lane of what is being typed (asked: what it answers). */
export const LaneBody = v.looseObject({ text: v.string(), asked: text })
/** POST /auto-start: review what arrives without being asked. */
export const AutoStartBody = v.looseObject({ on: flag })
/** POST /config: the settings that live in the config file; every part is optional, only those sent change. */
export const ConfigBody = v.looseObject({
  visuals: v.optional(v.looseObject({ orgs: names, repos: names })),
  mergeOnGreen: list,
  reviewIn: v.optional(v.picklist(['crit', 'concierge'])),
  /** owner/repo (or its link) your standing corrections are added to; empty: none are taken (server/corrections.ts) */
  playbook: text,
  repos: names,
  repoAccounts: names,
  review: text,
  revise: text,
  stack: text,
  workspaces: v.optional(v.array(v.looseObject({}))),
  linearDesktop: flag,
  /** The agent sandbox: off (runs not sandboxed), log (hosts logged, nothing confined; the default) or enforce (server/sandbox.ts) */
  sandbox: v.optional(v.picklist(['off', 'log', 'enforce'])),
  /** Hosts the sandbox lets agents reach, beyond its table */
  sandboxHosts: v.optional(
    v.pipe(
      v.array(v.pipe(v.string(), v.regex(/^(\*\.)?[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/i), v.maxLength(253))),
      v.maxLength(100),
    ),
  ),
  /** Basic or Advanced (server/level.ts) */
  level: v.optional(v.picklist(['basic', 'advanced'])),
  /** A public age key (age1...) the keys file is encrypted to in backups; empty takes it away (server/secretsBackup.ts) */
  secretsRecipient: v.optional(v.pipe(v.string(), v.regex(/^(age1[a-z0-9]+)?$/), v.maxLength(2000))),
  terminal: text,
  explainBudgetUsd: v.optional(v.number()),
  skillAutoBudgetUsd: v.optional(v.number()),
  exec: some,
  compliance: some,
  orgCompliance: v.optional(v.looseObject({ owner: v.string(), compliance: v.nullable(v.looseObject({})) })),
  skills: names,
  skillSource: text,
  skillSources: list,
})

/** POST /prs/:id/visuals: capture now, say something about the screens, stop it, or turn this PR on or off (override: null follows its repository). */
export const VisualsBody = v.looseObject({
  say: text,
  capture: flag,
  cancel: flag,
  override: v.optional(v.nullable(v.picklist(['on', 'off']))),
})
/** POST /visuals/repos/:owner/:name: set the Storybook up, draw its map (board), say something, or stop. */
export const VisualsRepoBody = v.looseObject({ setup: flag, board: flag, say: text, cancel: flag })
/** POST /visuals/chat/:view/:owner/:name: a message in the Components or Tokens conversation, or stop it. */
export const ChatBody = v.looseObject({ say: text, cancel: flag })
/** POST /visuals/tokens/:owner/:name/draft: one change (set), drop one or all, say what to change, or make the PR (confirm). */
export const DraftBody = v.looseObject({
  say: text,
  discard: flag,
  confirm: flag,
  set: v.optional(v.looseObject({ book: text, name: text, theme: text, value: text, was: text })),
  drop: v.optional(v.looseObject({ book: text, name: text, theme: text })),
})
/** POST /visuals/snaps/:slug/:sha: a screen as it rendered (the route checks what it is). */
export const SnapBody = v.looseObject({ book: text, story: text, html: text })

export type StartRunBody = v.InferOutput<typeof StartRun>
export type WordsBody = v.InferOutput<typeof Words>
/** POST /usage: what was used on a page (src/next/kit/usage.ts), kept on this machine. */
export const Usage = v.looseObject({
  events: v.pipe(
    v.array(
      v.looseObject({
        at: v.string(),
        what: v.pipe(v.string(), v.maxLength(120)),
        id: v.optional(v.pipe(v.string(), v.maxLength(200))),
        s: v.optional(v.number()),
      }),
    ),
    v.maxLength(200),
  ),
})

/** POST /level/reset: one custom setting back to automatic (server/level.ts). */
export const LevelReset = v.looseObject({ id: v.string() })

// --- the conductor (server/routes/conductor.ts) -----------------------------------------------------------------------------
const ids = v.optional(v.pipe(v.array(v.pipe(v.string(), v.minLength(1), v.maxLength(80))), v.maxLength(30)))
const Targets = v.looseObject({ tickets: ids, prs: ids, repo: v.optional(v.pipe(v.string(), v.maxLength(120))) })
const Caps = v.object({
  usd: v.optional(v.pipe(v.number(), v.minValue(0.1), v.maxValue(500))),
  runs: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(100))),
})
const StepSpec = v.object({
  id: v.string(),
  kind: v.picklist(['start_run', 'reply_to_run', 'drive_stack', 'restack', 'land', 'wait_for', 'ask_user', 'report']),
  args: v.optional(v.record(v.string(), v.unknown())),
  after: v.optional(v.array(v.string())),
})
/**
 * POST /conductors: a goal and what it is about; caps are Advanced; `approve` starts it at once (else it is a draft to
 * approve). `model` is the pick for the model's calls (plan, decisions, report): Advanced only, Basic is always Auto.
 */
export const NewConductor = v.looseObject({
  goal: v.pipe(v.string(), v.minLength(1), v.maxLength(2000)),
  targets: v.optional(Targets),
  caps: v.optional(Caps),
  model: v.optional(ModelChoice),
  approve: v.optional(v.boolean()),
})
/** POST /conductors/plan (dev): the plan the planner would write, nothing made. */
export const ConductorPlanAsk = v.looseObject({
  goal: v.pipe(v.string(), v.minLength(1), v.maxLength(2000)),
  targets: v.optional(Targets),
  model: v.optional(ModelChoice),
})
/**
 * POST /conductors/:id/steps/:step/press: raiseUsd / raiseRuns for a cap, answer for a question, `choose` for a step that
 * offers options (needs.options: retry, retry_large, skip, stop); nothing for a press.
 */
export const ConductorPress = v.looseObject({
  raiseUsd: v.optional(v.pipe(v.number(), v.minValue(0), v.maxValue(500))),
  raiseRuns: v.optional(v.pipe(v.number(), v.minValue(0), v.maxValue(100))),
  answer: v.optional(v.pipe(v.string(), v.maxLength(500))),
  choose: v.optional(v.picklist(['retry', 'retry_large', 'skip', 'stop'])),
})
/** PUT /conductors/:id/plan (Advanced): the whole list of steps; steps that started stay as they are. */
export const ConductorPlanEdit = v.object({ steps: v.pipe(v.array(StepSpec), v.minLength(1), v.maxLength(40)) })
/** PUT /conductors/:id/caps (Advanced). */
export const ConductorCaps = Caps
