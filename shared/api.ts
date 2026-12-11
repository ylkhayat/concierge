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
export const StartRun = v.looseObject({ ids: v.optional(v.unknown()), stacks: v.optional(v.unknown()), note: v.optional(v.unknown()), prep: v.optional(v.unknown()), mode: v.optional(v.unknown()) })
/** POST /exec/action: do one thing with a ticket (note: what you added). */
export const TicketAction = v.looseObject({ id: text, action: text, note: v.nullish(v.string()) })
/** POST /exec/:run/steer, /exec/:run/reply, /prs/:id/reply: your words to the agent. */
export const Words = v.looseObject({ text })
/** POST /exec/tickets/:id/steer: your words to the ticket's agent, and where they go (to: 'pr' or 'stack'; else the rules say). */
export const TicketWords = v.looseObject({ text, to: text })
/** POST /settings: what Settings keeps (null for no daily budget). */
export const SettingsBody = v.looseObject({ timezone: text, jobMachine: text, maxJobs: v.optional(v.number()), replanCapUsd: v.optional(v.number()), dailyBudgetUsd: v.nullish(v.number()) })
/** POST /access: who may open it through the tailnet link. */
export const AccessBody = v.looseObject({ logins: v.array(v.string()) })
/** POST /pins and /aside: bookmark (on) or drop one (key: "pr:<id>" or "ticket:<id>"). */
export const PinBody = v.looseObject({ key: v.string(), on: flag })
/** POST /lane: the lane of what is being typed (asked: what it answers). */
export const LaneBody = v.looseObject({ text: v.string(), asked: text })
/** POST /auto-start: review what arrives without being asked. */
export const AutoStartBody = v.looseObject({ on: flag })
/** POST /config: the settings that live in the config file; every part is optional, only those sent change. */
export const ConfigBody = v.looseObject({
  visuals: v.optional(v.looseObject({ orgs: names, repos: names })), mergeOnGreen: list, reviewIn: v.optional(v.picklist(['crit', 'concierge'])),
  repos: names, repoAccounts: names, review: text, revise: text, stack: text, workspaces: v.optional(v.array(v.looseObject({}))), linearDesktop: flag,
  terminal: text, explainBudgetUsd: v.optional(v.number()), exec: some, compliance: some,
  orgCompliance: v.optional(v.looseObject({ owner: v.string(), compliance: v.nullable(v.looseObject({})) })), skills: names, skillSource: text, skillSources: list,
})

export type StartRunBody = v.InferOutput<typeof StartRun>
export type WordsBody = v.InferOutput<typeof Words>
