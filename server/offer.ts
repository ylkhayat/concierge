// What a page offers for a piece of work, read from the world as it is now and never stored: the facts, the agent's
// last answer and Concierge's own rules go in, the directions that can be done now come out, and what the agent offered
// that no longer applies is listed with its reason. Before this an offer was the agent's answer kept as it was said: a
// CI watch stayed offered on a PR that conflicted (six hours waiting on checks GitHub never started), "mark ready"
// stayed on a PR that was no longer a draft, and a merged PR still offered its steps. Pure, so every case has a test.
import { createHash } from 'node:crypto'
import type {
  Direction,
  Facts,
  Fit,
  Go,
  Gone,
  Move,
  Now,
  Offer,
  Offered,
  OfferedStep,
  PrFact,
  Replan,
} from './contract.ts'
import { ACTIONS } from './moves.ts'

const hash = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 12)
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const waitsOn = (m: Move) => m.act === 'job' || m.act === 'watch' || m.act === 'side'

/** The PR a step is about: the one it names (in the repo of the PR this answer is about), else that PR itself. */
function prOf(f: Facts, key?: string, n?: number): PrFact | undefined {
  const here = key ? f.prs.find((p) => p.key === key) : undefined
  if (!n) return here
  const repo = here?.repo ?? /^pr:(.+)#\d+$/.exec(key ?? '')?.[1]
  const same = f.prs.filter((p) => p.number === n && (!repo || p.repo === repo))
  return same.length === 1 ? same[0] : undefined // a ticket's answer names no repo: a number two repos share is not guessed
}

// The actions whose registry entry (actions.ts DEFS) asks for a PR of yours, and for its repository on this machine.
const MINE = new Set(['straighten-stack', 'smart-rebase', 'finalize', 'rerun-ci', 'fix-ci', 'ready'])
const CLONE = new Set(['link-stack', 'straighten-stack', 'smart-rebase', 'review-stack', 'crit-restart'])
/** Why a registry action has nothing to do on this PR as it is (undefined: it has). Mirrors each DEFS `applies`, as facts. */
const SPENT: Record<string, (p: PrFact, n: string) => string | undefined> = {
  'smart-rebase': (p, n) =>
    p.rebased
      ? `${n} is rebased here already: Publish pushes it`
      : p.behind || p.mergeable === 'CONFLICTING' || p.stacked
        ? undefined
        : `${n} is up to date with its base`,
  'fix-ci': (p, n) =>
    p.ci === 'red'
      ? undefined
      : p.ci === 'pending'
        ? `CI is running on ${n}: nothing to fix until it ends`
        : p.ci === 'green'
          ? `CI is green on ${n}`
          : `no check failed on ${n}`,
  'rerun-ci': (p, n) =>
    p.ci === 'red' ? undefined : p.ci === 'pending' ? `CI is already running on ${n}` : `no check failed on ${n}`,
  ready: (p, n) => (p.draft ? undefined : `${n} isn't a draft`),
  'link-stack': (p, n) => (p.unlinked ? undefined : `${n} is already linked into its stack`),
  'straighten-stack': (p, n) => (p.tree ? undefined : `${n}'s stack is already one line`),
}

/** The rebase that gets past a conflict, offered in place of the step the conflict blocks. */
const rebase = (m: Move, n: number, what: string, why: string): Move => ({
  act: 'action',
  action: 'smart-rebase',
  need: m.need,
  pr: n,
  text: `Rebase #${n} onto its base`,
  why: `${why}: ${what} can't happen until then`,
})

/**
 * Whether one step can be done as things are: one table, every act. `earlier` are the steps before it in its direction,
 * because a step listed after agent work is for after that work (moves.ts planGo holds it back the same way, so the
 * page and Go agree). A PR the facts don't hold is not judged: the step stays, and Go's own check has the last word.
 */
/** A job of unknown length, or longer than 4 minutes: offered, never recommended. */
const slow = (steps: Move[]) => steps.some((m) => m.act === 'job' && !((m.for ?? Infinity) <= 4))
export const NO_WAIT = "Concierge doesn't wait for this: it shows here by itself when GitHub has it"
export function fitOf(m: Move, f: Facts, ctx: { pr?: string; earlier: Move[] }): Fit {
  const target = m.act === 'handover' ? Number(/^#(\d+)$/.exec(m.to ?? '')?.[1]) || undefined : m.pr
  const p = m.act === 'handover' && !target ? undefined : prOf(f, ctx.pr, target),
    n = p ? `#${p.number}` : ''
  const ended = p && p.state !== 'open' ? `${n} was ${p.state}` : undefined
  if (m.act === 'decide') return { fit: 'ok' } // a question to you stands whatever the PR did
  // a ticket that is done or cancelled gets no more work: what is left is a new ticket, a follow-up that names it
  const over =
    m.act === 'handover'
      ? f.tickets.find((t) => t.id === (m.to ?? '').toUpperCase() && (t.state === 'done' || t.state === 'cancelled'))
      : undefined
  if (over)
    return past(
      {
        ...m,
        to: 'new',
        text: `New ticket, a follow-up of ${over.id}: ${m.text}`,
        brief: `Follow-up of ${over.id} (${over.state}).\n\n${m.brief ?? m.text}`,
      },
      `${over.id} is ${over.state} in Linear, so nothing more is handed to it`,
    )
  if (m.act === 'handover')
    return ended && target ? { fit: 'obsolete', why: `${ended}: nothing to hand over to` } : { fit: 'ok' } // a handover away from an ended PR (a follow-up ticket) still makes sense
  if (ended)
    return {
      fit: 'obsolete',
      why: m.act === 'watch' && m.cond === 'merged' && p!.state === 'merged' ? `${n} was merged already` : ended,
    }
  // planGo: agent work listed before the first job, watch or side quest goes first, and those are asked for again after it
  const firstWait = ctx.earlier.findIndex(waitsOn)
  const agentFirst = (firstWait < 0 ? ctx.earlier : ctx.earlier.slice(0, firstWait)).find((x) => x.act === 'agent')
  const agentBefore = ctx.earlier.find((x) => x.act === 'agent')
  switch (m.act) {
    case 'publish': {
      // after agent work it lands that work, which isn't held yet: never judged by today's ledger ("no fix is marked to push")
      if (agentBefore) return { fit: 'deferred', after: agentBefore.text }
      if (!p) return { fit: 'ok' }
      // a force publish lands a rebased branch, which no ledger counts: never judged obsolete by the held fixes
      if (!p.fixes && !p.drafts && !m.force)
        return { fit: 'obsolete', why: 'nothing to push or post: it is all on the branch' }
      if (p.mergeable === 'CONFLICTING' && !m.force)
        return past(
          rebase(
            m,
            p.number,
            'the publish',
            `${n} conflicts with its base, so its fixes can't land until it is rebased`,
          ),
          `${n} conflicts with its base`,
        )
      return { fit: 'ok' }
    }
    case 'action': {
      const id = m.action ?? ''
      if (!ACTIONS.includes(id)) return { fit: 'obsolete', why: `Concierge has no action called ${id || '(none)'}` }
      if (agentBefore) return { fit: 'deferred', after: agentBefore.text } // planGo's `later`: the facts it needs are the ones that work leaves
      if (!p) return { fit: 'ok' }
      if (MINE.has(id) && !p.mine)
        return { fit: 'obsolete', why: `${n} isn't yours: Concierge only does this on your own pull requests` }
      const spent = SPENT[id]?.(p, n)
      if (spent) return { fit: 'obsolete', why: spent }
      if (CLONE.has(id) && !p.checkedOut)
        return { fit: 'blocked', why: `${p.repo} isn't checked out on this machine, so Concierge can't work on ${n}` }
      return { fit: 'ok' }
    }
    case 'watch': {
      if (p && !m.check && m.cond === 'ci-green') {
        if (p.ci === 'green') return { fit: 'obsolete', why: `CI is already green on ${n}` }
        // conds.ts condEnding: a conflict means GitHub starts no checks at all (#6065 waited six hours on "no checks reported")
        if (p.mergeable === 'CONFLICTING' && p.ci === 'none')
          return past(
            rebase(
              m,
              p.number,
              'the wait for CI',
              `${n} conflicts with its base, so GitHub runs no checks on it until it is rebased`,
            ),
            `${n} conflicts with its base, so no CI runs on it`,
          )
        if (!p.baseIsDefault && p.ci === 'none')
          return {
            fit: 'obsolete',
            why: `${n} is stacked on ${p.base}: no CI runs on it until it targets the default branch`,
          }
      }
      // nobody waits: a review, CI, a merge take as long as they take, and the sync brings them when they happen
      return { fit: 'obsolete', why: NO_WAIT }
    }
    case 'job':
    case 'side':
      return agentFirst ? { fit: 'deferred', after: agentFirst.text } : { fit: 'ok' }
    default:
      return { fit: 'ok' } // agent
  }
  // what gets past a block is offered only when it can itself be done: a rebase Concierge can't run is no way forward
  function past(step: Move, why: string): Fit {
    const fit = fitOf(step, f, { pr: ctx.pr, earlier: [] })
    return fit.fit === 'ok'
      ? { fit: 'blocked', why, past: step }
      : { fit: 'blocked', why: `${why}${'why' in fit ? `, and ${fit.why}` : ''}` }
  }
}

const stepOf = (m: Move, after?: string): OfferedStep => ({
  ...m,
  ...(after && { after }),
  id: hash(`${m.act}\n${m.text}\n${m.pr ?? ''}`),
})
const one = (title: string, why: string, m: Omit<Move, 'need'>, recommended = false): Offered => ({
  title,
  why,
  by: 'concierge',
  ...(recommended && { recommended }),
  steps: [stepOf({ need: 'must', ...m })],
})

/**
 * Concierge's own directions, from the facts alone: free, instant, and there the moment the world changes, without an
 * agent run to notice it. Only for your open PRs nothing is at work on; the PR the page is about comes first. At most 3.
 */
export function rulesOf(f: Facts, ctx: { pr?: string }): Offered[] {
  const prs = [...f.prs]
    .sort((a, b) => Number(b.key === ctx.pr) - Number(a.key === ctx.pr))
    .filter((p) => p.mine && p.state === 'open' && !p.busy)
  const adrs = f.prs.filter((p) => p.adr && p.state !== 'closed'),
    builds = f.prs.filter((p) => !p.adr)
  const adrMerged = adrs.some((p) => p.state === 'merged')
  const out: Offered[] = []
  // ponytail: a PrFact doesn't name the ADR's branch, so "was built on the ADR" is read as "not on the default branch";
  // only the first such build gets the ADR wording. Ceiling: a Work whose builds are stacked on something else as well.
  const offAdr = adrMerged
    ? prs.find((p) => !p.adr && !p.baseIsDefault && (p.behind || p.mergeable === 'CONFLICTING'))
    : undefined
  // a stack is rebased as one (smart-rebase takes the whole chain): its PRs that need it are one direction, not one each
  const needs = (p: PrFact) => !p.rebased && (p.mergeable === 'CONFLICTING' || p.behind)
  const stackDone = new Set<string>()
  for (const p of prs)
    if (needs(p)) {
      const n = `#${p.number}`,
        conflict = p.mergeable === 'CONFLICTING'
      const mates =
        p.stacked && p !== offAdr ? prs.filter((x) => x.stacked && x.repo === p.repo && needs(x) && x !== offAdr) : []
      if (mates.length > 1) {
        if (stackDone.has(p.repo)) continue
        stackDone.add(p.repo)
        const names = mates.map((x) => `#${x.number}`).join(', ')
        out.push(
          one(
            `Rebase the stack: ${names} need it`,
            `${names} conflict with or are behind their bases: nothing above them can land until the stack is rebased`,
            { act: 'action', action: 'smart-rebase', pr: p.number, text: `Rebase the stack (${names})` },
          ),
        )
        continue
      }
      out.push(
        p === offAdr
          ? one(
              `The ADR merged: move ${n} onto the default branch`,
              `${n} was built on the ADR's branch, which is merged now`,
              { act: 'action', action: 'smart-rebase', pr: p.number, text: `Rebase ${n} onto the default branch` },
            )
          : one(
              `Rebase ${n} onto its base`,
              conflict
                ? `${n} conflicts with its base: nothing can land and no CI runs until it is rebased`
                : `${p.base} moved past ${n}`,
              { act: 'action', action: 'smart-rebase', pr: p.number, text: `Rebase ${n} onto ${p.base}` },
            ),
      )
    }
  // actions.ts DEFS fix-ci refuses a PR in a stack (a stack's reds go to its one pass), so a stack offers it once, on
  // its lowest red PR. ponytail: facts carry no stack order, so "lowest" is the first in facts.prs of that repo
  // (members are kept bottom to top). A red whose fix is already held for Publish is not offered again: Publish is.
  const red = f.prs.filter((p) => prs.includes(p) && p.ci === 'red' && !p.fixes),
    stackRed = new Set<string>()
  for (const p of red) {
    const n = `#${p.number}`
    if (p.stacked) {
      if (stackRed.has(p.repo)) continue
      stackRed.add(p.repo)
    }
    const more = p.stacked
      ? red.filter((x) => x.stacked && x.repo === p.repo && x !== p).map((x) => `#${x.number}`)
      : []
    out.push(
      one(
        `Fix CI on ${n}`,
        `${p.ciFailing?.length ? `Failing on ${n}: ${p.ciFailing.join(', ')}` : `CI is red on ${n}`}${more.length ? `. ${n} is the lowest red PR of its stack: ${more.join(', ')} above it ${more.length === 1 ? 'is' : 'are'} read again once it is green` : ''}`,
        { act: 'action', action: 'fix-ci', pr: p.number, text: `Fix the failing checks on ${n}` },
      ),
    )
  }
  for (const p of prs)
    if ((p.fixes || p.drafts || p.rebased) && (p.rebased || p.mergeable !== 'CONFLICTING')) {
      const what = [
        p.rebased ? 'push its rebase' : '',
        p.fixes ? `push ${plural(p.fixes, 'fix', 'fixes')}` : '',
        p.drafts ? `post ${plural(p.drafts, 'reply', 'replies')}` : '',
      ]
        .filter(Boolean)
        .join(' and ')
      out.push(
        one(`Publish: ${what} on #${p.number}`, 'They are ready and held until you publish', {
          act: 'publish',
          force: false,
          pr: p.number,
          text: `Publish #${p.number}: ${what}`,
        }),
      )
    }
  for (const p of prs)
    if (p.draft && p.review === 'approved')
      out.push(
        one(`Mark #${p.number} ready`, `#${p.number} is approved and still a draft`, {
          act: 'action',
          action: 'ready',
          pr: p.number,
          text: `Mark #${p.number} ready for review`,
        }),
      )
  for (const p of prs)
    if (p.unlinked)
      out.push(
        one(
          `Link #${p.number} into its stack`,
          `#${p.number} is built on another PR, but GitHub doesn't list it in that stack`,
          { act: 'action', action: 'link-stack', pr: p.number, text: `Link #${p.number} into its stack on GitHub` },
        ),
      )
  for (const p of prs)
    if (p.tree)
      out.push(
        one(`Restack #${p.number}'s stack into one line`, 'Two of its PRs sit on the same base', {
          act: 'action',
          action: 'straighten-stack',
          pr: p.number,
          text: `Restack #${p.number}'s stack into one line`,
        }),
      )
  // An approved ADR with nothing built on it took 20 hours to be noticed: now the approval itself offers the build.
  // Every ADR of the Work must be decided (approved or merged), yours, and with no agent on it.
  const decided =
    adrs.length > 0 && adrs.every((p) => p.mine && !p.busy && (p.state === 'merged' || p.review === 'approved'))
  if (decided && !builds.length) {
    const open = adrs.filter((p) => p.state === 'open'),
      top = open[open.length - 1],
      names = adrs.map((p) => `#${p.number} (${p.title})`).join(', ')
    const on = top
      ? `stacked on #${top.number}'s branch (the ADR is approved and still open, so the build goes on top of it)`
      : 'on the default branch (the ADR is merged)'
    out.push(
      one(
        'The ADR is approved: build it',
        `${adrs.map((p) => `#${p.number}`).join(', ')} ${adrs.length === 1 ? 'is' : 'are'} decided and nothing is built yet`,
        {
          act: 'agent',
          pr: (top ?? adrs[adrs.length - 1]).number,
          text: `Implement what the ADR decided: ${names}. Read it, then open the build as pull request(s) ${on}.`,
        },
        true,
      ),
    )
  }
  // three at most; the one Concierge recommends is never the one cut
  const cut = out.slice(0, 3),
    rec = out.find((d) => d.recommended)
  if (rec && !cut.includes(rec)) cut[2] = rec
  return cut
}

export type OfferInput = {
  facts: Facts
  sig: string // the facts' signature (facts.ts sigOf): what an offer can depend on, so a change in it is a new epoch
  pr?: string // key of the PR this answer is about
  answer?: { id: string; directions: Direction[] }
  go?: Go
  now: Now
  replan?: Replan
}

/** The offer: Concierge's directions first, then the agent's with every step checked against the facts. */
export function offerOf(input: OfferInput): Offer {
  const { facts, pr, answer } = input
  const rules = rulesOf(facts, { pr }),
    gone: Gone[] = [],
    agents: Offered[] = []
  // what a single step does, so an agent's direction that now is a rule's is shown once, as the rule's
  const effect = (s: OfferedStep) => {
    if (s.after) return undefined
    const p = prOf(facts, pr, s.pr),
      at = p?.key ?? `#${s.pr ?? ''}`
    return s.act === 'action'
      ? `action:${s.action}:${at}`
      : s.act === 'publish' && !s.force
        ? `publish:${at}`
        : undefined
  }
  const ruleBy = new Map(
    rules.flatMap((d) => {
      const e = d.steps.length === 1 ? effect(d.steps[0]) : undefined
      return e ? [[e, d] as const] : []
    }),
  )
  let picked: Offered | undefined // the rule that took over the agent's recommended direction
  for (const d of answer?.directions ?? []) {
    const kept: OfferedStep[] = [],
      lost: Gone[] = [],
      swapped: Gone[] = []
    let lostMust = false
    const out = (m: Move, why: string): Gone => ({ dir: d.title, act: m.act, text: m.text, why })
    let waited: string | undefined // a wait that was dropped: what came after it was for its result, and goes with it
    d.steps.forEach((m, i) => {
      if (waited && m.act !== 'decide')
        return void lost.push(out(m, `it came after "${waited}", and Concierge doesn't wait for that`))
      const fit = fitOf(m, facts, { pr, earlier: d.steps.slice(0, i).filter((x) => x.act !== 'watch') })
      if (fit.fit === 'obsolete' && fit.why === NO_WAIT) waited = m.text
      if (fit.fit === 'ok') kept.push(stepOf(m))
      else if (fit.fit === 'deferred') kept.push(stepOf(m, fit.after))
      else if (fit.fit === 'blocked' && fit.past) {
        const s = stepOf(fit.past)
        if (!kept.some((k) => k.id === s.id)) kept.push(s) // two steps blocked by one conflict: one rebase
        swapped.push(out(m, fit.why))
      } else {
        lost.push(out(m, fit.why))
        lostMust ||= m.need === 'must'
      }
    })
    // only questions left of a plan whose must steps are gone: the questions were about that plan
    if (!kept.length || (lostMust && kept.every((s) => s.act === 'decide'))) {
      gone.push(...lost, ...kept.map((s) => out(s, `the rest of "${d.title}" no longer applies`)))
      continue
    }
    const rule = kept.length === 1 ? ruleBy.get(effect(kept[0]) ?? '') : undefined
    if (rule) {
      // the rule's card says it; a step the rule stands in for is still said, never dropped in silence
      gone.push(...lost, ...swapped)
      if (d.recommended) picked ??= rule
      continue
    }
    gone.push(...lost)
    agents.push({
      title: d.title,
      ...(d.why && { why: d.why }),
      ...(d.recommended && !slow(kept) && { recommended: true }),
      by: 'agent',
      steps: kept,
    })
  }
  // one recommendation: the agent's pick (or the rule that replaced it), else Concierge's own, else the first there is
  const all = [...rules, ...agents]
  const rec =
    rules.find((d) => d.recommended) ??
    agents.find((d) => d.recommended) ??
    picked ??
    rules[0] ??
    agents.find((d) => !slow(d.steps)) ??
    agents[0]
  const directions = all.map(({ recommended: _, ...d }): Offered =>
    d.steps === rec?.steps ? { ...d, recommended: true } : d,
  )
  return {
    epoch: hash(`${input.sig}:${answer?.id ?? ''}`),
    now: input.now,
    directions,
    gone,
    ...(input.replan && { replan: input.replan }),
    ...(input.go && { go: input.go }),
  }
}
