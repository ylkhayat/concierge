// A source's set review, run (skillSet.ts holds its rules): every skill of the source read together with what its runs
// loaded and cost, the facts found by rule, then one pass of the deep model for the structure. Kept per source for the
// state of its skills it was read at. A proposal is started as a change across skills (skillChange.ts), which drafts
// it, checks it and lands it: nothing here writes to a skill.
import { hashOf, type SkillDoc } from './skillHealth.ts'
import { healthStore, NOT_YOURS, saveHealth, yours, type Store } from './skillHealthStore.ts'
import * as S from './skillSet.ts'

export type SetAsk = (prompt: string) => Promise<{ out: S.SetOut; costUsd: number }>
const realAsk: SetAsk = async (prompt) => {
  const { haiku } = await import('./ask.ts')
  const r = await haiku<S.SetOut>(prompt, S.SET_SCHEMA, S.SET_SYSTEM, 1.5, 'planner')
  return { out: r.out, costUsd: r.costUsd }
}
let ask: SetAsk = realAsk
/** Review with a stand-in model (tests); none: the real one again. */
export const useSetAsk = (a?: SetAsk) => {
  ask = a ?? realAsk
}
let onChange: () => void = () => {}
export const whenSetsChange = (f: () => void) => {
  onChange = f
}

/** What the runs of the last 30 days loaded: each run's skills, and each skill's runs and cost a month. */
export type Loads = { loads: string[][]; runs: Map<string, number>; usd: Map<string, number> }
const realLoads = async (): Promise<Loads> => {
  const [{ runs }, { withSkills }] = await Promise.all([import('./lifecycle.ts'), import('./skills.ts')])
  const list = await withSkills((await runs(30)).filter((r) => r.entity === 'job' || r.entity === 'exec'))
  const n = new Map<string, number>(),
    usd = new Map<string, number>()
  for (const r of list)
    for (const k of new Set(r.skills ?? [])) {
      n.set(k, (n.get(k) ?? 0) + 1)
      usd.set(k, (usd.get(k) ?? 0) + (r.costUsd ?? 0))
    }
  return { loads: list.map((r) => r.skills ?? []).filter((l) => l.length), runs: n, usd }
}

const hashNow = (place: string, s: Store) =>
  hashOf(
    Object.values(s.skills)
      .filter((k) => k.place === place)
      .map((k) => `${k.name}@${k.hash}`)
      .sort()
      .join('\n'),
  )
// the model's proposals, then a move by rule for every fact they left alone
const withRules = (ps: S.SetProposal[], f: S.Facts) => [...ps, ...S.ruleMoves(f, ps)]
const running = new Map<string, string | undefined>() // place → its error once failed

/**
 * Review a source's skills as a set. `docs` and `loads` stand in for the source's files and the runs (tests).
 */
export async function reviewSet(
  place: string,
  s: Store = healthStore(),
  docs?: SkillDoc[],
  loads?: Loads,
): Promise<S.SetReview> {
  const p = s.places.find((x) => x.key === place && x.kind === 'source')
  if (!p) throw new Error('That is not a skill source')
  if (!yours(p)) throw new Error(NOT_YOURS)
  if (running.has(place) && running.get(place) === undefined) throw new Error('This source is being reviewed already')
  running.set(place, undefined)
  onChange()
  try {
    const all = docs ?? (await (await import('./skillHealthRun.ts')).setDocs(place, s))
    if (all.length < 2) throw new Error('A set needs at least two skills')
    const l = loads ?? (await realLoads())
    const names = all.map((d) => d.name)
    const skills = all.map((d) =>
      S.setSkill(d, names, {
        runs: l.runs.get(d.name),
        monthlyUsd: l.usd.get(d.name),
        score: s.skills[`${place}/${d.name}`]?.score?.overall,
      }),
    )
    const facts = S.factsOf(all, skills, l.loads)
    const r = await ask(S.setPrompt(p.label, skills, facts))
    const was = s.sets?.[place]
    const review: S.SetReview = {
      place,
      at: new Date().toISOString(),
      hash: hashNow(place, s),
      skills: skills.length,
      facts: S.factLines(facts),
      found: facts,
      verdict: S.verdictOf(r.out.verdict),
      // a proposal already started as a change keeps its change
      proposals: withRules(S.proposalsOf(r.out, skills), facts).map((x) => {
        const change = was?.proposals.find((y) => y.id === x.id)?.change
        return change && s.changes[change] ? { ...x, change } : x
      }),
      costUsd: Math.round(r.costUsd * 100) / 100,
    }
    s.sets = { ...s.sets, [place]: review }
    saveHealth()
    running.delete(place)
    return review
  } catch (e) {
    running.set(place, (e as Error).message)
    throw e
  } finally {
    onChange()
  }
}

/** Start a proposal as a change across skills: drafted in the background, opened on its own page. */
export async function draftProposal(place: string, id: string, s: Store = healthStore()) {
  const x = s.sets?.[place]?.proposals.find((q) => q.id === id)
  if (!x) throw new Error('No such proposal: review the set again')
  if (x.change && s.changes[x.change]) return { id: x.change }
  const { startChange } = await import('./skillChange.ts')
  const c = startChange({ instruction: x.instruction, sources: [place] }, s)
  c.title = x.title.slice(0, 60)
  x.change = c.id
  saveHealth()
  onChange()
  return { id: c.id }
}

/** Start every proposal of a source that has no change yet; says how many it started. */
export async function draftAll(place: string, s: Store = healthStore()) {
  const todo = (s.sets?.[place]?.proposals ?? []).filter((x) => !(x.change && s.changes[x.change]))
  for (const x of todo) await draftProposal(place, x.id, s)
  return { started: todo.length }
}

/** Every source with its set review: one under way, the last one's error, and whether it is for the skills as they are. */
export function setsView(s: Store = healthStore()) {
  return s.places
    .filter((p) => p.kind === 'source')
    .map((p) => {
      const r = s.sets?.[p.key]
      return {
        place: p.key,
        label: p.label,
        owned: p.owned,
        skills: Object.values(s.skills).filter((k) => k.place === p.key).length,
        reviewing: running.has(p.key) && running.get(p.key) === undefined,
        error: running.get(p.key),
        ...(r && {
          review: {
            ...r,
            stale: r.hash !== hashNow(p.key, s),
            proposals: r.proposals.map((x) => ({
              ...x,
              ...(x.change && s.changes[x.change]
                ? { changeStatus: s.changes[x.change].status }
                : { change: undefined }),
            })),
          },
        }),
      }
    })
}
export type SetsView = ReturnType<typeof setsView>
