// A stack's next moves, as one offer. Each PR of a stack has its own ways forward (its agent's, and Concierge's rules);
// twenty PRs make twenty cards. Here they are read together into one card with one Go, the same card a single PR has:
// a small model picks and orders the PRs' own steps into a few directions (what first, what together, what after what),
// and may add a step no PR offered. Each step names the PR steps it came from (shown as chips), and those are what a Go
// runs, each on its own PR, by the same road as a Go pressed there. The model only arranges; it never writes a command.
import type { Gone, Offered, OfferedStep } from './contract.ts'
import type { Go, Move } from './moves.ts'

export type Member = { pr: number; id: string; title: string; directions: Offered[] } // bottom of the stack first
export type From = { pr: number; text: string }
/** A step of the stack's card: `use` its sources ("<pr>:<direction>:<step>"), `waits` the steps (by index) it comes after. */
export type StackStep = OfferedStep & { from?: From[]; order?: number; use?: string[]; waits?: number[] }
export type Combined = {
  directions: {
    title: string
    why?: string
    recommended?: boolean
    steps: { text: string; use?: string[]; after?: number[] }[]
  }[]
}

export const SYSTEM = `You arrange the next moves of a stack of pull requests into one plan. Each PR (bottom of the stack first) offers its own ways forward; each way has steps with ids like "6064:0:1".
Return 1 to 3 directions (ways forward for the whole stack), the one you would take marked recommended, each with a title of a few words and why in one sentence.
A direction's steps, in the order to run them: text (what happens, in plain words, naming the PR as #n), use (the ids of the PR steps it stands for: one or several when PRs offer the same thing; take a PR's steps from one of its ways, never mix two ways of the same PR), after (the indexes, from 0, of this direction's steps that must end before it starts; steps with no unmet after run at the same time).
A stack is built bottom up: what changes a lower PR (a rebase, a fix, a publish) comes before the same on a PR above it, unless they are independent (CI fixes on different files, replies). Never put two steps of the same PR at the same time.
A step with no use is your own: something the whole stack needs that no PR offered (it goes to the stack's agent as words). Add one only when the offers leave a real gap.
Leave out a PR's step that another step makes pointless. Never include a step that waits (for a review, CI, a merge): nobody waits, GitHub syncs bring those. Never invent an id.`

const str = { type: 'string' }
export const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['directions'],
  properties: {
    directions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'why', 'recommended', 'steps'],
        properties: {
          title: str,
          why: str,
          recommended: { type: 'boolean' },
          steps: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['text', 'use', 'after'],
              properties: {
                text: str,
                use: { type: 'array', items: str },
                after: { type: 'array', items: { type: 'number' } },
              },
            },
          },
        },
      },
    },
  },
}

/** What the model reads: every PR's ways and steps, each step under its id. */
export function promptOf(members: Member[]): string {
  return members
    .map(
      (m) =>
        `${m.pr ? `#${m.pr}` : 'STACK'} ${m.title}\n${m.directions.map((d, i) => `  way ${i}${d.recommended ? ' (recommended)' : ''}${d.by === 'concierge' ? " (Concierge's own)" : ''}: ${d.title}${d.why ? `: ${d.why}` : ''}\n${d.steps.map((s, j) => `    ${m.pr}:${i}:${j} [${s.act}, ${s.need}] ${s.text}${s.after ? ` (after: ${s.after})` : ''}`).join('\n')}`).join('\n')}`,
    )
    .join('\n\n')
}

const srcOf = (members: Member[], ref: string): { m: Member; s: OfferedStep } | undefined => {
  const [pr, d, s] = ref.split(':').map(Number),
    m = members.find((x) => x.pr === pr),
    step = m?.directions[d]?.steps[s]
  return m && step ? { m, s: step } : undefined
}
/** Each step's place in the run: 1 for what starts at once, then one more than the latest step it waits for. Same number: together. */
export function orderOf(steps: { waits?: number[] }[]): number[] {
  const out: number[] = []
  const at = (i: number, seen: number[]): number =>
    out[i] ??
    (out[i] = seen.includes(i)
      ? 1
      : 1 + Math.max(0, ...(steps[i].waits ?? []).filter((j) => j !== i && steps[j]).map((j) => at(j, [...seen, i]))))
  steps.forEach((_, i) => at(i, []))
  return out
}

/** The model's arrangement as the card's directions: unknown ids dropped, an emptied step with it, waits kept in range. */
export function build(members: Member[], c: Combined): Offered[] {
  const out: Offered[] = []
  for (const d of (c.directions ?? []).slice(0, 3)) {
    const kept = (d.steps ?? [])
      .slice(0, 40)
      .map((s, i) => ({
        s,
        i,
        srcs: [...new Set(s.use ?? [])].map((r) => ({ r, x: srcOf(members, r) })).filter((y) => y.x),
      }))
      .filter(({ s, srcs }) => String(s.text ?? '').trim() && (srcs.length || !(s.use ?? []).length)) // every id unknown: not a step of its own, dropped
    const at = new Map(kept.map((k, n) => [k.i, n]))
    const steps: StackStep[] = kept.map(({ s, srcs }, n) => {
      const first = srcs[0]?.x?.s
      return {
        // what it is, from its sources: one PR step keeps its own kind; several, or none, is work shown as the first's or the agent's
        act: first?.act ?? 'agent',
        need: 'must',
        text: String(s.text).trim().slice(0, 300),
        id: `stack:${n}`,
        ...(srcs.length && {
          use: srcs.map((y) => y.r),
          from: srcs.map((y) => ({ pr: y.x!.m.pr, text: y.x!.s.text })),
        }),
        waits: [
          ...new Set((s.after ?? []).map((j) => at.get(j)).filter((j): j is number => j !== undefined && j !== n)),
        ],
      }
    })
    if (!steps.length) continue
    const order = orderOf(steps)
    steps.forEach((s, n) => {
      s.order = order[n]
      if (s.waits?.length) s.after = s.waits.map((j) => steps[j].text).join('; ')
      else delete s.waits
    })
    out.push({
      title:
        String(d.title ?? '')
          .trim()
          .slice(0, 80) || 'Next',
      ...(d.why && { why: String(d.why).slice(0, 300) }),
      ...(d.recommended && { recommended: true }),
      by: 'concierge',
      steps,
    })
  }
  if (out.length && !out.some((d) => d.recommended)) out[0].recommended = true
  return out.filter((d, i) => out.findIndex((x) => x.title === d.title) === i)
}

/** With no model (one PR offers anything, or the reading failed): each PR's recommended way, bottom first, one PR after the other. */
export function plain(members: Member[]): Offered[] {
  const steps: Combined['directions'][number]['steps'] = [],
    said = new Set<string>()
  for (const m of members) {
    const i = Math.max(
        0,
        m.directions.findIndex((d) => d.recommended),
      ),
      d = m.directions[i]
    if (!d) continue
    const before = steps.length ? [steps.length - 1] : []
    // (the same Concierge move offered by several PRs, a stack's one Publish, is one step)
    d.steps.forEach((s, j) => {
      if (s.act === 'decide' || (s.act !== 'agent' && said.has(s.act + s.text))) return
      said.add(s.act + s.text)
      steps.push({
        text: m.pr ? `#${m.pr}: ${s.text}` : s.text,
        use: [`${m.pr}:${i}:${j}`],
        after: j ? [steps.length - 1] : before,
      })
    })
  }
  return build(members, {
    directions: steps.length ? [{ title: "Each PR's next move, bottom first", recommended: true, steps }] : [],
  })
}

/** What changes when any PR's offer does: the model reads again only then. */
export const sigOf = (members: Member[]) =>
  members
    .map((m) => `${m.pr}:${m.directions.map((d) => `${d.title}|${d.steps.map((s) => s.id).join()}`).join(';')}`)
    .join('\n')

// --- running it ------------------------------------------------------------------------------------------------------
/** A stack go's step: the PR moves it runs (kept as they were when you pressed Go: the PRs' offers move on), and where each went. */
export type StackGoStep = Go['steps'][number] & {
  waits?: number[]
  moves?: { pr: string; m: Move }[]
  own?: boolean
  went?: Record<string, string>
}
export type StackGo = Omit<Go, 'steps'> & { steps: StackGoStep[]; anchor: string }

/** The moves a step runs, per PR id, from the offers as they are at the press: found by what they say, not where they sat. */
export function movesOf(members: Member[], from: From[] = []): { pr: string; m: Move }[] {
  const seen = new Set<string>()
  return from.flatMap((f) => {
    const mem = members.find((x) => x.pr === f.pr),
      step = mem?.directions.flatMap((d) => d.steps).find((x) => x.text === f.text)
    if (!mem || !step) return []
    const { id: _id, after: _after, why: _why, ...m } = step
    // the same move offered by two PRs (both say "fix the failing checks on #10") runs once, where it was first offered
    const same = m.act !== 'agent' && JSON.stringify(m)
    if (same && seen.has(same)) return []
    if (same) seen.add(same)
    return [{ pr: mem.id, m: m as Move }]
  })
}

/**
 * A plan against the PRs' offers as they are now: a step that stands for a PR step no PR offers any more is outdated
 * (listed with why, never runnable), what waited on it no longer does, and a direction left with nothing is dropped.
 */
export function outdated(members: Member[], dirs: Offered[]): { dirs: Offered[]; gone: Gone[] } {
  const has = (f: From) =>
    !!members.find((m) => m.pr === f.pr)?.directions.some((d) => d.steps.some((s) => s.text === f.text))
  const gone: Gone[] = [],
    out: Offered[] = []
  for (const d of dirs) {
    const all = d.steps as StackStep[],
      keep = all.map((s) => !s.from?.length || s.from.every(has))
    all.forEach((s, i) => {
      if (!keep[i]) {
        const f = s.from!.find((x) => !has(x))!
        gone.push({
          dir: d.title,
          act: s.act,
          text: s.text,
          why: members.some((m) => m.pr === f.pr)
            ? `outdated: ${f.pr ? `#${f.pr}` : "the stack's agent"} no longer offers "${f.text.slice(0, 80)}"`
            : `outdated: #${f.pr} is no longer an open PR of this stack`,
        })
      }
    })
    if (keep.every(Boolean)) {
      out.push(d)
      continue
    }
    const at = new Map(
      all
        .map((_, i) => i)
        .filter((i) => keep[i])
        .map((i, n) => [i, n]),
    )
    const steps = all
      .filter((_, i) => keep[i])
      .map((s, n): StackStep => {
        const waits = (s.waits ?? []).map((j) => at.get(j)).filter((j): j is number => j !== undefined)
        const { waits: _w, after: _a, ...rest } = s
        return { ...rest, id: `stack:${n}`, ...(waits.length && { waits }) }
      })
    const order = orderOf(steps)
    steps.forEach((s, n) => {
      s.order = order[n]
      if (s.waits?.length) s.after = s.waits.map((j) => steps[j].text).join('; ')
    })
    if (steps.length) out.push({ ...d, steps })
  }
  return { dirs: out, gone }
}

/**
 * What starts now: held steps whose waits are all done, never two on the same PR at once (a go on a PR takes the place
 * of the one before it there), and none on a PR a running step is on. A step waiting on a failed one fails with it.
 */
export function startable(g: StackGo): { start: number[]; fail: number[] } {
  const busy = new Set(g.steps.filter((s) => s.state === 'running').flatMap((s) => (s.moves ?? []).map((x) => x.pr)))
  const ownBusy = g.steps.some((s) => s.state === 'running' && s.own)
  const start: number[] = [],
    fail: number[] = []
  let own = ownBusy
  g.steps.forEach((s, n) => {
    if (s.state !== 'held') return
    const on = (s.waits ?? []).map((j) => g.steps[j]).filter(Boolean)
    if (on.some((x) => x.state === 'failed' || x.state === 'cancelled')) return void fail.push(n)
    if (on.some((x) => x.state !== 'done')) return
    const prs = (s.moves ?? []).map((x) => x.pr)
    if (s.own ? own : prs.some((p) => busy.has(p))) return
    if (s.own) own = true
    prs.forEach((p) => busy.add(p))
    start.push(n)
  })
  return { start, fail }
}
