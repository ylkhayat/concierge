// Initiatives: a plan that umbrellas projects. Its own map is shaped with the planner like any plan's, each epic (or
// phase) under its goal standing for one project; "Split into projects" makes each of them a plan of its own, inside
// the initiative (Plan.within), carrying its tickets. A project ships in 2 to 4 weeks; the initiative is the longer
// arc. In Linear it is a Linear initiative with its projects linked; on GitHub, one Project board with their issues
// (plans.ts putInitiative). Pure: no state of its own (initiative.test.ts).
import type { Link, Plan, PlanNode } from './planOps.ts'

/** A project's default appetite in weeks: it ships fast. */
export const PROJECT_WEEKS = 3

export type Project = Pick<Plan, 'title' | 'brief' | 'nodes' | 'links'> & { from: string }

/** The projects an initiative's map stands for, not split yet: each epic or phase under its goal, with everything under
 *  it (the epic becomes the project's goal) and the links among them. */
export function projectsOf(i: Pick<Plan, 'nodes' | 'links' | 'split'>): Project[] {
  const goal = i.nodes.find((n) => n.kind === 'goal')
  const tops = i.nodes.filter(
    (n) => (n.kind === 'epic' || n.kind === 'milestone') && n.parent === goal?.id && !i.split?.[n.id],
  )
  return tops.map((top) => {
    const under = (id: string): PlanNode[] => i.nodes.filter((n) => n.parent === id).flatMap((n) => [n, ...under(n.id)])
    const nodes: PlanNode[] = [
      { ...top, kind: 'goal', parent: undefined, created: undefined, synced: undefined },
      ...under(top.id).map((n) => ({ ...n, created: undefined, synced: undefined, state: undefined })),
    ]
    const ids = new Set(nodes.map((n) => n.id))
    const links: Link[] = i.links.filter((l) => ids.has(l.from) && ids.has(l.to))
    const tickets = nodes.filter((n) => n.kind === 'ticket').map((n) => `- ${n.title}`)
    return {
      from: top.id,
      title: top.title,
      brief: [top.description, tickets.length ? `What it holds:\n${tickets.join('\n')}` : '']
        .filter(Boolean)
        .join('\n\n'),
      nodes,
      links,
    }
  })
}

type Brief = Pick<Plan, 'id' | 'title' | 'brief' | 'kind' | 'within' | 'appetite'>

/** What the planner is told about the initiative a plan is, or is part of (empty for a project on its own). */
export function initiativeText(p: Brief, all: Brief[]): string {
  const weeks = (x: Brief) => (x.appetite ? ` (${x.appetite.weeks} weeks)` : '')
  const members = (id: string) => all.filter((x) => x.within === id)
  if (p.kind === 'initiative') {
    const ms = members(p.id)
    return `This plan is an initiative: it umbrellas projects that each ship on their own in 2 to 4 weeks. Each epic (or phase) under its goal stands for one project; the product manager turns them into projects with "Split into projects".${ms.length ? `\nIts projects already: ${ms.map((x) => `"${x.title}"${weeks(x)}`).join(', ')}.` : ''}`
  }
  const i = p.within ? all.find((x) => x.id === p.within) : undefined
  if (!i) return ''
  const others = members(i.id).filter((x) => x.id !== p.id)
  return `This project is one of the initiative "${i.title}"${i.brief ? `, whose brief is:\n${i.brief.slice(0, 1500)}\n` : '. '}${others.length ? `Its other projects: ${others.map((x) => `"${x.title}"${weeks(x)}`).join(', ')}. ` : ''}Plan only this project's part of it.`
}
