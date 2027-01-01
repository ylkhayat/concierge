// --- what a finished run waits on, and answering it -------------------------------------------
import { reviewStack, type StackItem } from '../stackSteps.ts'
import { hashOf, nextSteps, toSteps, withoutCiWatch, type NextSteps } from '../next.ts'
import { note, enqueueExec } from '../runner.ts'
import { factsFor } from '../factsNow.ts'
import type { Facts, Gone, Now, Replan } from '../contract.ts'
import { MOVES_REMINDER } from '../moves.ts'
import { save, state, type ExecRun, type Pr, addSpend } from '../store.ts'
import { liveFor, memberOf, tellLive } from './drivers.ts'
import { app, workOfMember } from './works.ts'
import { activity } from '../runner.ts'

/** The run's final message: stored since this feature, else the last result in its log. */
// its own answer only: a run that ended with none (stopped, failed before a word) never reads the run before it, whose
// offers came back as if this one had made them
export const finalMessage = (
  job: { summary?: string; startedAt?: string; queuedAt?: string } | undefined,
  feedId: string,
) =>
  job?.summary ??
  [...activity(feedId)].reverse().find((a) => a.kind === 'result' && a.at >= (job?.startedAt ?? job?.queuedAt ?? ''))
    ?.text
/** A read may not pay for a model call: when the steps aren't read yet, it says so, and the page asks for them (a POST). */
export const ASK = Symbol('ask')
export const stepsFor = async (
  holder: { summary?: string; next?: NextSteps; state: string; startedAt?: string; queuedAt?: string } | undefined,
  feedId: string,
) => withoutCiWatch((await stepsOf(holder, feedId)) as NextSteps | null)
export const stepsKnown = (
  holder: { summary?: string; next?: NextSteps; state: string; startedAt?: string; queuedAt?: string } | undefined,
  feedId: string,
) => stepsOf(holder, feedId, false).then((n) => (n === ASK ? ASK : withoutCiWatch(n as NextSteps | null)))
export async function stepsOf(
  holder: { summary?: string; next?: NextSteps; state: string; startedAt?: string; queuedAt?: string } | undefined,
  feedId: string,
  pay = true,
): Promise<NextSteps | null | typeof ASK> {
  if (!holder || holder.state === 'running' || holder.state === 'queued') return null
  const msg = finalMessage(holder, feedId)
  // the agent's own block, or read before (one saved before checklists: its decisions and moves as one)
  if (msg && holder.next?.for === hashOf(msg))
    return holder.next.steps
      ? holder.next
      : { ...holder.next, steps: toSteps(holder.next.decisions, holder.next.actions) }
  if (!msg || msg.length < 40) return null
  if (!pay) return ASK
  // two reads at once share one call (next.ts): its cost is counted once, by whichever comes back first
  const got = await nextSteps(msg)
  if (holder.next?.for !== got.for) {
    holder.next = got
    if (got.costUsd || got.tokens) addSpend(got.costUsd ?? 0, got.provider, got.tokens)
    save()
  }
  return holder.next
}
// each PR has its own agent: one never changes another PR's branch, it names the work and Concierge hands it over
export const OWN_PR =
  'Change only this PR\'s branch. Work that belongs to another of my PRs goes to that PR\'s own agent: offer it as a handover step to that PR ({"act":"handover","to":"#<number>","text":…,"brief":…}) instead of doing it here. Work on someone else\'s PR is never an agent\'s: offer to draft a comment to its author instead. A task I ask you to hand to a ticket\'s agent (or one that belongs to a ticket, not to a PR): write a line HANDOVER <TICKET-ID>: <what to do>, the brief going on over the next lines until a blank one, and Concierge starts that ticket\'s own run with it; never say you can\'t hand over. Work you only suggest handing over is a handover step in your next moves (to: the ticket id, or "new"), so I choose it. Never suggest again a step that was already handed over. '
export const REPLY_NOTE =
  '\n\n(Sent from Concierge: this is my answer to your last message. Carry on from where you stopped. ' +
  OWN_PR +
  'Push, post or submit only if I said so above.' +
  MOVES_REMINDER +
  ')'
export const AFTER_NOTE =
  '\n\n(Sent from Concierge while you were finishing that run: carry on from where you ended, with this in mind. ' +
  'Push, post or submit only if I said so above.' +
  MOVES_REMINDER +
  ')'
// words for an exec run that was wrapping up: once it ends, its session goes on with them (on a re-read of the run,
// so its cost then is the one carried over)
// byYou: your words (most callers); a wake Concierge delivers (a watch ended, a job) is not. A Go's push order for a ticket
// with no PR yet (goWith) is your click: the run it starts may publish (pushGrant, for that one start)
export const pushGrant = new Set<string>()
export const continueExec =
  (run: ExecRun, byYou = true) =>
  (t: string): boolean => {
    const r = state.execs[run.id] ?? run
    // another run of its Work is at work by now (its PR's agent, on the same branch): that one is told, and this
    // session is not resumed beside it
    const other = liveFor(`exec:${r.id}`)
    if (
      other &&
      tellLive(
        other,
        `${t}\n\n(Meant for ${r.ids.join(', ')}'s run, which has ended: you are at work on the same piece of work, so it comes to you.)`,
      ) !== 'idle'
    )
      return true
    if (
      enqueueExec(r.ids, r.repo, false, {
        label: 'Your steer',
        prompt: t + AFTER_NOTE,
        resume: r.sessionId,
        said: t,
        costBefore: (r.costBefore ?? 0) + (r.costUsd ?? 0),
        allowedTools: r.allowedTools,
        // a stack's agent stays one: fenced, its replies and PR states read, its end the end of what you started
        ...(r.role === 'stack' && { role: 'stack' as const }),
        ...(r.helps && { helps: r.helps }),
        ...((byYou || (r.helpers?.length && r.byYou)) && { byYou: true }),
        ...(pushGrant.has(`exec:${r.id}`) && { publish: true }),
      })
    )
      return true
    note(`exec:${r.id}`, {
      at: new Date().toISOString(),
      kind: 'error',
      text: `Your words didn't reach it (the ticket is busy again): ${t.slice(0, 200)}`,
    })
    return false // (a wake is kept and tried again: wakeKey)
  }

/**
 * What a PR or a ticket's run offers you now: the one reading of it. The card shows it and Go runs from it, so a go can
 * only run what was shown (the go endpoints read the agent's raw answer before, past every rule applied here). `turn`
 * names the answer it was made from: a go for another turn is refused with the offer as it is now.
 */
export type Offer = { steps: NextSteps | null; turn?: string; gone?: Gone[]; now?: Now; replan?: Replan }
/**
 * The offer as the page and Go read it (offer.ts): the agent's directions checked step by step against the facts as
 * they are now, Concierge's own directions first (a conflict offers the rebase, held fixes offer Publish, an approved
 * ADR offers the build), what no longer applies listed with why, and the one sentence of who has the move. `turn` is
 * the epoch: it changes when a fact an offer can depend on changes, when the agent answers again, and when the
 * directions themselves change (a PR going busy drops a rule), so a Go can only run the card that was on the page.
 */
export function factsOn({ p, run }: { p?: Pr; run?: ExecRun }): Facts {
  const own = p
    ? [`pr:${p.id}`, ...(p.stack ?? []).map((x) => `pr:${x.repo}#${x.number}`)]
    : [...run!.prs.map((x) => `pr:${x.repo}#${x.number}`), ...run!.ids.map((id) => `ticket:${id}`)]
  const work = workOfMember(p ? `pr:${p.id}` : (memberOf(`exec:${run!.id}`) ?? `ticket:${run!.ids[0]}`)).members.map(
    (m) => m.key,
  )
  return factsFor([...new Set([...own, ...(work.length <= 12 ? work : [])])])
}

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startAnswers() {
  // a stack's waiting steps, read together: which are the same action and which can't both happen (stackSteps.ts)
  app.post('/stacks/steps-review', async (c) => {
    const { items } = await c.req.json<{ items?: StackItem[] }>().catch(() => ({ items: undefined }))
    if (
      !Array.isArray(items) ||
      items.length > 200 ||
      items.some((x) => typeof x?.id !== 'string' || typeof x.text !== 'string')
    )
      return c.json({ error: 'items: the steps, each with an id and its text' }, 400)
    const r = await reviewStack(
      items.map((x) => ({
        id: x.id,
        pr: Number(x.pr) || 0,
        text: x.text.slice(0, 500),
        kind: String(x.kind ?? 'do'),
        options: Array.isArray(x.options) ? x.options.slice(0, 6).map(String) : undefined,
      })),
    )
    if (r.costUsd || r.tokens) {
      addSpend(r.costUsd, r.provider, r.tokens)
      save()
    }
    return c.json({ duplicates: r.duplicates, conflicts: r.conflicts })
  })
}
