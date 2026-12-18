// Ideas: a thought kept in Concierge before it is a project. An idea is a plan in its first stage (Plan.idea): it has a
// context (the workspace it is for, Plan.org), a conversation with the agent that shapes it, and a short brief the agent
// keeps rewriting as it learns more. It stays local: nothing reaches Linear or GitHub. When it is ready, "Make it a
// project" or "Make it an initiative" ends the stage, the planner breaks it down like any plan, and "Put in Linear"
// is the same as for every plan. The agent also says how big it looks (a project ships in 2 to 4 weeks; more is an
// initiative of projects, initiative.ts) and which initiative it would sit in. Pure: no state of its own (ideas.test.ts).
import type { Plan } from './planOps.ts'

export type Size = 'project' | 'initiative'
export type Idea = { size?: Size; why?: string; within?: string; dropped?: true } // dropped: set aside, out of the list
export type IdeaOp = { op: 'idea'; title?: string; brief?: string; size?: Size; why?: string; within?: string }

/** Is this plan still an idea? */
export const isIdea = (p: Pick<Plan, 'idea'>) => !!p.idea

const short = (s: unknown, n: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, n) : undefined)

/** What the agent says about the idea, kept: a better name, the brief rewritten, the size it looks, why, and the initiative
 *  it would sit in (only one that exists and is an initiative). Anything it leaves out stays as it was. */
export function applyIdea(p: Plan, o: IdeaOp, all: Pick<Plan, 'id' | 'kind'>[]): boolean {
  if (!p.idea) return false
  const title = short(o.title, 90)
  if (title) p.title = title
  if (typeof o.brief === 'string' && o.brief.trim()) p.brief = o.brief.trim().slice(0, 6000)
  const next: Idea = { ...p.idea }
  if (o.size === 'project' || o.size === 'initiative') next.size = o.size
  if (o.why !== undefined) next.why = short(o.why, 240) || undefined
  if (o.within !== undefined) {
    const into = all.find((x) => x.id === o.within && x.kind === 'initiative' && x.id !== p.id)
    next.within = into?.id
  }
  p.idea = next
  return true
}

/** What the agent is told about the ideas and initiatives around this one, so it can say where it fits. */
export function aroundText(p: Pick<Plan, 'id' | 'org'>, all: Pick<Plan, 'id' | 'title' | 'kind' | 'org' | 'idea'>[]) {
  const same = (x: { org?: string }) => (x.org ?? '') === (p.org ?? '')
  const initiatives = all.filter((x) => x.kind === 'initiative' && !x.idea && same(x)).slice(0, 12)
  const ideas = all.filter((x) => x.idea && x.id !== p.id && same(x)).slice(0, 12)
  return [
    initiatives.length
      ? `The initiatives here, which this could be a project of (id: title):\n${initiatives.map((x) => `- ${x.id}: ${x.title}`).join('\n')}`
      : 'There is no initiative here yet.',
    ideas.length ? `Other ideas kept here:\n${ideas.map((x) => `- ${x.title}`).join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** How the agent works on an idea: a thinking partner, not a planner. */
export const IDEA_PROTOCOL = [
  'You help the product manager think an idea through before it is a project. This is a conversation: no map, no tickets, nothing is written to Linear or GitHub.',
  'Your job: find what the idea is for, who has the problem, what the smallest version worth building is, what could kill it, and what is still unknown. Push back kindly; suggest a sharper angle when the idea is vague; say when it overlaps one of the other ideas or initiatives you were given.',
  'Keep the prose short (a few sentences). Each question you need answered is an ask op, never prose.',
  'Keep the idea itself as one op line, alone on its line, exactly: @op {json}',
  '  idea:  {"op":"idea","title":"a name a person would say","brief":"markdown: the problem, who has it, the smallest version, what we do not know yet","size":"project|initiative","why":"one sentence on the size","within":"id of an initiative it would sit in"}',
  '  Send the idea op in every reply that learns something: the whole brief rewritten (keep what was settled, add what is new, under 250 words). "size": a project ships in 2 to 4 weeks; anything that needs several projects, or more than a month of work, is an initiative. "within" only when it clearly belongs to one of the initiatives you were given; leave it out otherwise.',
  '  ask:   {"op":"ask","q":"Who feels this most?","options":["New users","Admins","Both"],"pick":0}  (2 to 4 short options a click can answer, your recommendation as pick; at most 3 per reply)',
  '  next:  {"op":"next","items":["Name the smallest version","Check who else has this problem"]}  (end every reply with 2 to 4 things to do now, short imperative phrases the product manager can click)',
  'When the idea is clear enough to plan, say so and that it is ready to become a project (or an initiative); the product manager does that with a button, you never do.',
].join('\n')

/** The first words of the planner once an idea is made a project or an initiative: the idea's brief is already its brief. */
export const breakDown = (as: Size) =>
  as === 'initiative' ? 'Shape this into projects that each ship on their own in 2 to 4 weeks.' : 'Break this down.'

/** An idea made a plan: the stage ends, and as an initiative it umbrellas projects; as a project it goes into the initiative
 *  it was said to sit in (or the one chosen now). Returns what the caller should tell the planner. */
export function promote(p: Plan, as: Size, all: Pick<Plan, 'id' | 'kind'>[], within?: string): { say: string } {
  if (!p.idea) throw new Error('It is not an idea')
  if (p.busy) throw new Error('It is still working')
  const into = within ?? p.idea.within
  if (as === 'initiative') {
    p.kind = 'initiative'
    p.within = undefined
  } else if (into) {
    if (!all.some((x) => x.id === into && x.kind === 'initiative' && x.id !== p.id))
      throw new Error('Not an initiative')
    p.within = into
  }
  p.idea = undefined
  p.sessionId = undefined // the planner starts fresh, on the brief the idea became
  p.at = new Date().toISOString()
  return { say: breakDown(as) }
}
