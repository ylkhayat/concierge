// The Explain slide's map (ExplainSlide.tsx), as pure functions (explainMap.test.ts): when opening the slide starts the
// explanation, which parts of the map the data has so far (they come in place as they arrive), and the parts of the code
// touched, grouped into at most six boxes sized by how much changed in each.
import type { Overlay, Skeleton, Touched } from '../../../server/explain.ts'

/** The start guard. Opening the slide is the request: it starts an explanation when there is none for this head, none is
 *  running, none failed (a failure shows its reason and a Retry; it never loops), none was asked for already (switching away
 *  and back asks nothing again), and the code is on this machine. One that is out of date is shown as it is, with "Update". */
export function shouldStart(s: { active: boolean; loaded: boolean; overlay: boolean; state?: string; repo: boolean; asked: boolean }): boolean {
  return s.active && s.loaded && !s.overlay && !s.asked && s.repo && s.state !== 'running' && s.state !== 'queued' && s.state !== 'failed'
}

/** What the explanation has so far: users (the business reading), code (the files touched), turns (how it was read and how it
 *  turned). Each box of the map is drawn in place when its part is here, a skeleton of the same size until then. */
export type Parts = { users: boolean; code: boolean; turns: boolean }
export function partsOf(o?: Partial<Overlay>): Parts {
  return { users: !!o?.business?.headline, code: !!o?.touched?.length, turns: !!(o?.tour?.steps?.length || (o?.iteration ?? 0) > 0) }
}
/** How many of the three are in: the slide's progress, as dots. */
export const doneOf = (p: Parts) => [p.users, p.code, p.turns].filter(Boolean).length

export type Group = { id: string; name: string; files: Touched[]; weight: number; added: number; modified: number; removed: number }
export const MAX_GROUPS = 6

const under = (p: string, root: string) => p === root || p.startsWith(`${root}/`)
/** The touched files in the systems they belong to (the map's own), else in their top folder; the biggest first, `more` the
 *  files of the groups left out. `weight` is each group's files against the biggest's: its box's size. */
export function groupsOf(touched: Touched[] | undefined, systems: Skeleton['systems'] = []): { groups: Group[]; more: number } {
  const by = new Map<string, Group>()
  for (const t of touched ?? []) {
    const sys = systems.filter((s) => s.paths.some((p) => under(t.path, p))).sort((a, b) => Math.max(...b.paths.map((p) => p.length)) - Math.max(...a.paths.map((p) => p.length)))[0]
    const top = t.path.includes('/') ? t.path.split('/')[0] : '(root)'
    const id = sys?.id ?? top, g = by.get(id) ?? { id, name: sys?.name ?? top, files: [], weight: 1, added: 0, modified: 0, removed: 0 }
    g.files.push(t); g[t.change]++
    by.set(id, g)
  }
  const all = [...by.values()].sort((a, b) => b.files.length - a.files.length || a.name.localeCompare(b.name))
  const groups = all.slice(0, MAX_GROUPS), max = groups[0]?.files.length ?? 1
  for (const g of groups) g.weight = g.files.length / max
  return { groups, more: all.slice(MAX_GROUPS).reduce((n, g) => n + g.files.length, 0) }
}

/** The pushes whose explanation was asked for from the slide (kept for the page's life: coming back asks nothing again). */
const asked = new Set<string>()
export const askedKey = (pr: { id: string; headSha: string }) => `${pr.id}@${pr.headSha}`
export const hasAsked = (pr: { id: string; headSha: string }) => asked.has(askedKey(pr))
export const markAsked = (key: string) => void asked.add(key)
export const clearAsked = (key: string) => void asked.delete(key)
export const wasAsked = (key: string) => asked.has(key)
