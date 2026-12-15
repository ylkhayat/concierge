// Your words to a PR's agent, sent the cheapest way that still does the work (reply runs were most of the spend):
// - answer: a question the agent's last report already answers is answered by the small model from that report, with
//   no agent started at all;
// - edit: a small, clear change goes to the mid-size model, capped;
// - change: everything else, the large model as before, capped.
// One small-model call both sorts the message and, when it can, answers it. An edit that fails or hits its cap continues
// once on the large model, in the same conversation, so nothing is redone.
// A reply also starts a fresh, short conversation from the agent's last report instead of replaying a long one, unless
// that conversation is still small or was used a moment ago (its prompt cache is still warm, so continuing is cheap).
import { haiku } from './next.ts'
import { providerFor } from './providers.ts'
import { config, type Job, type Pr } from './store.ts'

export type Route = 'answer' | 'edit' | 'change'
/** Most one reply run may spend, per route (config.replyCaps overrides). A change was capped at $2: a chosen direction
 *  ("Finish the fix") stopped mid-work with "my budget was nearly spent" and was offered again, turn after turn. */
export const capOf = (r: Route) => ({ answer: 0.05, edit: 1, change: 10, ...config.replyCaps })[r]
/** The model per route on a Claude account (undefined: the account's own default, the large one). */
export const modelOf = (r: Route) => (r === 'edit' ? 'sonnet' : undefined)
/** Seconds a new reply waits for more of your messages, so they go to one run. */

// a session this small is cheap to continue whatever its age; past it, only while its cache is warm
const SMALL_SESSION_USD = 1.5,
  WARM_MS = 5 * 60_000
/** Continue the PR's conversation (true) or start a short one from its last report (false). */
export function keepSession(job: Pick<Job, 'sessionCostBefore' | 'lastEndedAt'>, now = Date.now()) {
  if ((job.sessionCostBefore ?? 0) < SMALL_SESSION_USD) return true
  return !!job.lastEndedAt && now - Date.parse(job.lastEndedAt) < WARM_MS
}

/** What a fresh conversation is handed instead of the old one: the last report and what it waited on. */
export function brief(pr: Pr, job: Pick<Job, 'lastWords' | 'lastSteps'>) {
  const last = (job.lastWords ?? pr.lastSaid?.summary ?? '').trim()
  return (
    `(A fresh conversation on ${pr.url} ("${pr.title}", branch ${pr.head} into ${pr.base}), to keep it short: your earlier one on this PR is summed up by what you last reported.` +
    (last ? `\n\nYour last report:\n${last.slice(-5000)}` : '') +
    (job.lastSteps?.length
      ? `\n\nThe steps it left for me (my message below answers them):\n${job.lastSteps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
      : '') +
    "\n\nRead only what this message needs (git log, the diff of the files it names, gh for threads); don't re-review the PR.)"
  )
}

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['route'],
  properties: {
    route: { type: 'string', enum: ['answer', 'edit', 'change'] },
    answer: { type: 'string' },
  },
}
const SYSTEM = `You sort a person's message to the coding agent working on one pull request, given the agent's last report.
- answer: the message only asks something (why, what, whether, status) AND the report fully answers it. A request phrased as a question ("can you…", "can't you…", "could you check…", "did you try…") is never "answer": it asks the agent to try, even when the report says it couldn't. Then write the answer in "answer": short, plain, from the report only. If the report doesn't settle it, it is not "answer".
- edit: a small, clear change or action: rename, move, drop or reword something, pick an option the report offered, answer or resolve a review thread, push, rebase, re-run checks.
- change: anything else: new behaviour, a bug to find, a design decision to carry out, several files of real work, or unclear.
Return only the structured output.`

/** A request worded as a question ("can't you pull the transcript?"): the agent must try it, never be answered for. And
 *  "what next?": its next moves are the agent's to compose (moves.ts), never restated from its last report. */
export const asksToTry = (said: string) =>
  /\bwhat(?:'s| is)? next\b|\bnext (?:moves?|steps?)\b|\bwhat (?:should|do|can) (?:we|i|you) do\b|\bhow (?:do|can|should) we (?:proceed|move on|go on)\b|\b(can|could|can't|cannot|couldn't|would|will|won't)\s+(you|it|we)\b|\b(did|have) you (try|tried|check|checked|look|looked)\b|^\s*(please|try|check|look|use|pull|read|fetch|open|search)\b/i.test(
    said,
  )

// --- where a reply most likely goes, from its words alone: nothing is waited for when they say it plainly
// A message that only asks ("why did the test fail?") may be answered from the last report with no agent at all: the
// small model decides that, and nothing starts before it has. A short instruction that opens with a small, clear act
// starts at once on the edit lane, and real work at once on the large model: the agent's first word no longer waits
// for a model call that only sorts the message.
const ASKS =
  /\?\s*$|^\s*(?:why|what|when|where|who|whom|which|how|is|are|was|were|does|do|did|has|have|had|am|should|shall|any)\b/i
const SMALL_ACT =
  /^\s*(?:please\s+|ok(?:ay)?[,.]?\s+|yes[,.]?\s+)?(?:rename|reword|rephrase|move|drop|remove|delete|revert|undo|push|rebase|re-?run|retry|resolve|reply|answer|pick|take|go with|use option|option\s+\w+|do it|go ahead|go on|continue|proceed|yes|ok(?:ay)?|ship it|merge|approve|fix the typo|typo)\b/i
const REAL_WORK =
  /\b(?:implement|build|add support|support for|refactor|redesign|rewrite|rework|investigate|debug|find out|figure out|root cause|migrat\w+|new feature|architecture|end[- ]to[- ]end|across the (?:code|repo))\b/i
/**
 * The lane a reply's own words point to, read at once (no model): 'answer' when it only asks something (the last
 * report may answer it), 'edit' for a short instruction that opens with a small act, 'change' for real work (long, in
 * several parts, or named as such). Undefined when the words don't say: then the small model sorts it first, as before.
 */
export function likelyRoute(said: string): Route | undefined {
  const t = said.trim()
  if (!t) return undefined
  if (!asksToTry(t) && ASKS.test(t)) return 'answer'
  if (t.length > 600 || t.split(/\n\s*\n/).length > 2 || REAL_WORK.test(t)) return 'change'
  if (t.length <= 240 && !t.includes('\n') && SMALL_ACT.test(t) && !/\?/.test(t)) return 'edit'
  return undefined
}

/** Sort one message (and answer it when the last report can). Any failure: the full agent, as before. */
export async function routeReply(
  pr: Pr,
  said: string,
  job: Pick<Job, 'lastWords' | 'lastSteps'>,
): Promise<{ route: Route; answer?: string; costUsd: number }> {
  const last = (job.lastWords ?? pr.lastSaid?.summary ?? '').trim()
  const prompt =
    `PR #${pr.number}: ${pr.title}\n\nThe agent's last report:\n${last.slice(-4000) || '(none yet)'}` +
    (job.lastSteps?.length ? `\n\nThe steps it asked about:\n${job.lastSteps.join('\n')}` : '') +
    `\n\nThe person's message:\n${said.slice(0, 3000)}`
  try {
    const { out, costUsd } = await haiku<{ route: Route; answer?: string }>(
      prompt,
      SCHEMA,
      SYSTEM,
      0.05,
      'haiku',
      providerFor('small', pr.repo),
    )
    // ponytail: wording guard on top of the model's sort; a cheap miss only costs one agent turn
    const route = out.route === 'answer' && (!out.answer?.trim() || asksToTry(said)) ? 'edit' : out.route
    return { route, ...(route === 'answer' && { answer: out.answer!.trim() }), costUsd }
  } catch {
    return { route: 'change', costUsd: 0 }
  }
}
