// Ideas: a thought kept in Concierge before it is a project. An idea is a plan in its first stage (Plan.idea): it has a
// context (the workspace it is for, Plan.org), a conversation with the agent that shapes it, and a short brief the agent
// keeps rewriting as it learns more. It stays local: nothing reaches Linear or GitHub. When it is ready, "Make it a
// project" or "Make it an initiative" ends the stage, the planner breaks it down like any plan, and "Put in Linear"
// is the same as for every plan. The agent also says how big it looks (a project ships in 2 to 4 weeks; more is an
// initiative of projects, initiative.ts) and which initiative it would sit in. Pure: no state of its own (ideas.test.ts).
import type { Plan } from './planOps.ts'

export type Size = 'project' | 'initiative'
// about: an existing project (plan) the idea is for, and effect: what it does to it (adds to it, reshapes it, or stands apart).
// dropped: set aside, out of the list; into: the project it was folded into (the idea ends there)
export type Effect = 'supplement' | 'reshape' | 'separate'
export type Idea = {
  size?: Size
  why?: string
  within?: string
  about?: string
  effect?: Effect
  dropped?: true
  into?: string
}
export type IdeaOp = {
  op: 'idea'
  title?: string
  brief?: string
  size?: Size
  why?: string
  within?: string
  about?: string | null
  effect?: Effect
}

/** Is this plan still an idea? */
export const isIdea = (p: Pick<Plan, 'idea'>) => !!p.idea

const short = (s: unknown, n: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, n) : undefined)

/** What the agent says about the idea, kept: a better name, the brief rewritten, the size it looks, why, and the initiative
 *  it would sit in (only one that exists and is an initiative). Anything it leaves out stays as it was. */
export function applyIdea(p: Plan, o: IdeaOp, all: Pick<Plan, 'id' | 'kind' | 'idea'>[]): boolean {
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
  if (o.about !== undefined) {
    const of = o.about ? all.find((x) => x.id === o.about && !x.idea && x.id !== p.id) : undefined
    next.about = of?.id
    if (!of) next.effect = undefined
  }
  if (o.effect === 'supplement' || o.effect === 'reshape' || o.effect === 'separate') {
    if (next.about || o.effect === 'separate') next.effect = o.effect
  }
  p.idea = next
  return true
}

type Known = Pick<
  Plan,
  'id' | 'title' | 'kind' | 'org' | 'idea' | 'nodes' | 'project' | 'linearProject' | 'ghProject' | 'within'
>

/** Where a project stands, said for the agent: still a draft (nothing in a tracker: free to change), or published (its tickets
 *  exist there, some done or started: changing them means writing to the tracker and may touch work in flight). */
export function standingWord(x: Pick<Plan, 'nodes' | 'project' | 'linearProject' | 'ghProject'>): string {
  const tickets = x.nodes.filter((n) => n.kind === 'ticket')
  const made = x.nodes.filter((n) => n.created).length
  if (!made && !x.project && !x.linearProject && !x.ghProject)
    return `still a draft (${tickets.length} ticket${tickets.length === 1 ? '' : 's'}, nothing in a tracker yet: free to change)`
  const done = tickets.filter((n) => n.state?.type === 'completed').length
  const started = tickets.filter((n) => n.state?.type === 'started').length
  return `published (${made} item${made === 1 ? '' : 's'} in its tracker${tickets.length ? `, ${done} of ${tickets.length} tickets done, ${started} in progress` : ''}: changing what is there writes to the tracker and may touch work in flight)`
}

const outline = (x: Pick<Plan, 'nodes'>, full: boolean) => {
  const goal = x.nodes.find((n) => n.kind === 'goal')
  const epics = x.nodes.filter((n) => n.kind === 'epic' || n.kind === 'milestone')
  const line = (e: Plan['nodes'][number]) => {
    const ts = x.nodes.filter((n) => n.parent === e.id && n.kind === 'ticket')
    return `${e.title}${full && ts.length ? ` [${ts.map((t) => t.title).join('; ')}]` : ''}`.slice(0, full ? 600 : 90)
  }
  return [
    goal && `goal: ${goal.title}`,
    epics.length &&
      `epics: ${epics
        .slice(0, full ? 20 : 6)
        .map(line)
        .join(' | ')}`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** What the agent is told about the projects, initiatives and ideas of this workspace, so it can say where the idea fits: each
 *  project with where it stands (draft or published) and its outline, and the one the idea is about in full. */
export function aroundText(p: Pick<Plan, 'id' | 'org'> & { idea?: Idea }, all: Known[]) {
  // a plan made before workspaces had a name belongs to every context: it is offered in each
  const same = (x: { org?: string }) => !x.org || !p.org || x.org === p.org
  const mine = all.filter(same)
  const initiatives = mine.filter((x) => x.kind === 'initiative' && !x.idea).slice(0, 12)
  const projects = mine.filter((x) => x.kind !== 'initiative' && !x.idea).slice(0, 20)
  const ideas = mine.filter((x) => x.idea && !x.idea.dropped && x.id !== p.id).slice(0, 12)
  const about = p.idea?.about ? all.find((x) => x.id === p.idea?.about) : undefined
  return [
    initiatives.length
      ? `The initiatives here, which this could be a project of (id: title):\n${initiatives.map((x) => `- ${x.id}: ${x.title}`).join('\n')}`
      : 'There is no initiative here yet.',
    projects.length
      ? `The projects here (id: title, where it stands, outline). The idea may be about one of them:\n${projects.map((x) => `- ${x.id}: ${x.title}, ${standingWord(x)}${x.within ? ` (in initiative ${x.within})` : ''}. ${outline(x, false)}`).join('\n')}`
      : 'There is no project here yet.',
    about ? `The idea is about "${about.title}", ${standingWord(about)}. Its whole map: ${outline(about, true)}` : '',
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
  '  idea:  {"op":"idea","title":"a name a person would say","brief":"markdown: the problem, who has it, the smallest version, what we do not know yet","size":"project|initiative","why":"one sentence on the size","within":"id of an initiative it would sit in","about":"id of the project it is about","effect":"supplement|reshape|separate"}',
  '  When what you hear may be about one of the projects here, work out which and say it with "about":"<project id>" (null when it stands alone) and "effect": "supplement" (it adds scope the project does not have: new tickets or an epic, nothing existing changes), "reshape" (it changes the goal, what is in scope, or the order of what is there) or "separate" (a different thing, though related). Say in a sentence why, and what it means for where the project stands: a DRAFT is free to change; a PUBLISHED project has tickets in its tracker, so a reshape means rewriting or cancelling tracked tickets, which is costlier and may touch work in flight, while a supplement only adds. Compare against the project\'s real outline and tickets, name the overlaps, and when it is both (part adds, part reshapes) say which part is which. The product manager makes the move with a button; you never do.',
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

/** What the project's planner is told when an idea is folded into it: the brief, what was assessed, and how careful to be given
 *  where the project stands. Pure. */
export function foldText(
  idea: Plan,
  target: Pick<Plan, 'title' | 'nodes' | 'project' | 'linearProject' | 'ghProject'>,
): string {
  const effect = idea.idea?.effect ?? 'supplement'
  const how =
    effect === 'reshape'
      ? 'This reshapes the project. Propose the changes as a draft (the product manager applies it or not): change the goal, scope or order where it needs it, keep what still holds. Say which tickets are replaced, and which of them are already in the tracker, since those need a write there.'
      : 'This supplements the project. Add what is new as epics or tickets in the draft and change nothing that exists; say where each new thing sits.'
  return `New requirements from an idea, "${idea.title}", for this project (${standingWord(target)}). The idea was assessed as: ${effect}${idea.idea?.why ? ` (${idea.idea.why})` : ''}.\n\n${how}\n\nThe idea, as shaped:\n${idea.brief}`
}

/** An idea folded into an existing project: the idea ends there (set aside, with where it went). Returns what its planner is told. */
export function fold(p: Plan, target: Plan | undefined): { say: string } {
  if (!p.idea) throw new Error('It is not an idea')
  if (p.busy) throw new Error('It is still working')
  if (!target || target.idea || target.id === p.id) throw new Error('Not a project')
  if (target.busy || target.creating) throw new Error('That project is busy')
  const say = foldText(p, target)
  p.idea = { ...p.idea, dropped: true, into: target.id }
  p.at = new Date().toISOString()
  return { say }
}
