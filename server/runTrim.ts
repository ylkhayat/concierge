// Analyse's start-prompt step, applied by itself: for the kind of run a skill's runs are (a ticket's run, a review…),
// the connectors and the skills that kind never used in its measured runs come out of its start prompt. What comes
// out is recorded on the step, exactly, so Undo puts back that and nothing else. The sets do the rest as before
// (connectorSets.ts, skillSets.ts): a connector or skill the kind asks for 3+ times a week comes back by itself, and
// the Connections page still offers one click to add one.
//
// Only what the runs never used: a kind with a set already carries only what it uses, so nothing is left to take out
// and the step stays what it was (its measured cost, the setting that moves it).
import { config, saveConfig, userConfig } from './config.ts'
import { inference, kindOfJob, serviceLabel, serviceOf, setOf, type RunKind } from './connectorSets.ts'
import { alwaysKept, askedOften, isKept, bare, keptFor } from './skillSets.ts'

/** Fewer runs of a kind than this: too little to say what it never uses. */
export const MIN_TRIM_RUNS = 10

export type Trim = { kind: RunKind; servers: string[]; skills: string[] }

/** What would come out of a kind's start prompt now: what it carries and its measured runs never used. */
export function trimOf(kind: RunKind): Trim | undefined {
  const inf = inference(),
    here = inf?.sets[kind]?.['*']
  if (!here || here.runs < MIN_TRIM_RUNS) return undefined
  const done = config.connections?.trims?.[kind]
  const used = new Set([...(here.used ?? []), ...here.servers.map((x) => x.service)])
  const carried = setOf(kind)?.servers ?? here.had ?? []
  const servers = carried.filter((n) => !used.has(serviceOf(n)) && !done?.servers?.includes(n)).sort()
  // skills: a plugin's (plugin:name) go only with their plugin, so they are never counted as taken out here
  const listed = inf?.listedNow ?? inf?.listed ?? []
  const kept = keptFor(kind)
  const keep = new Set([...here.skills, ...alwaysKept(), ...askedOften(kind)])
  const skills = listed
    .filter((n) => !n.includes(':') && (!kept || kept.includes(n)))
    .filter((n) => !isKept(n, new Set([...keep, ...[...keep].map(bare)])) && !done?.skills?.includes(n))
    .sort()
  return { kind, servers, skills }
}

const merge = (a: string[] | undefined, b: string[]) => [...new Set([...(a ?? []), ...b])].sort()
function write(kind: RunKind, next: { servers?: string[]; skills?: string[] }) {
  const c = userConfig().connections ?? {}
  const trims = { ...c.trims }
  if (next.servers?.length || next.skills?.length)
    trims[kind] = {
      ...(next.servers?.length && { servers: next.servers }),
      ...(next.skills?.length && { skills: next.skills }),
    }
  else delete trims[kind]
  saveConfig({ connections: { ...c, trims: Object.keys(trims).length ? trims : undefined } })
}
/** Take a trim out of its kind's runs (config connections.trims): from the next run on. */
export function applyTrim(t: Trim) {
  if (!t.servers.length && !t.skills.length) return
  const was = config.connections?.trims?.[t.kind]
  write(t.kind, { servers: merge(was?.servers, t.servers), skills: merge(was?.skills, t.skills) })
}
/** Undo: what that trim took out goes back, and nothing else. */
export function undoTrim(t: Trim) {
  const was = config.connections?.trims?.[t.kind]
  write(t.kind, {
    servers: (was?.servers ?? []).filter((n) => !t.servers.includes(n)),
    skills: (was?.skills ?? []).filter((n) => !t.skills.includes(n)),
  })
}

/** The step's words: "Notion, Figma tools · 3 skills". */
export function trimWords(t: Pick<Trim, 'servers' | 'skills'>) {
  const svc = [...new Set(t.servers.map((n) => serviceLabel(n)))]
  return [
    svc.length && `${svc.slice(0, 3).join(', ')}${svc.length > 3 ? ` +${svc.length - 3}` : ''} tools`,
    t.skills.length && `${t.skills.length} skill${t.skills.length === 1 ? '' : 's'}`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** A run's kind, from its event: a stack's pass or a ticket's run, a PR job's own kind. */
export const kindOfRun = (r: { entity: string; id: string; kind?: string }): RunKind | undefined =>
  r.entity === 'exec'
    ? r.id.startsWith('STACK-')
      ? 'stack'
      : 'exec'
    : r.entity === 'job'
      ? kindOfJob(r.kind ?? '')
      : undefined

/** The kind most of a skill's runs were, the last 30 days (none ran it: none). */
export async function kindOfSkill(name: string): Promise<RunKind | undefined> {
  const [{ runs }, { withSkills }] = await Promise.all([import('./lifecycle.ts'), import('./skills.ts')])
  const mine = (await withSkills((await runs(30)).filter((r) => r.entity === 'job' || r.entity === 'exec'))).filter(
    (r) => r.skills?.includes(name),
  )
  const c = new Map<RunKind, number>()
  for (const r of mine) {
    const k = kindOfRun(r)
    if (k) c.set(k, (c.get(k) ?? 0) + 1)
  }
  return [...c].sort((a, b) => b[1] - a[1])[0]?.[0]
}
