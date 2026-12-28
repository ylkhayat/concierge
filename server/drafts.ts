// A task held in Concierge. With publishing off nothing may leave the machine, so new work said in the chat cannot
// become a ticket in Linear or an issue on GitHub. It becomes a draft instead: a record Concierge owns (state.drafts,
// replicated with the rest of the state) that the board lists as a ticket ("DRAFT-3") and an agent works like one.
// Publishing it (your click) makes the real ticket, and everything that named the draft names that ticket from then on.
// This file is the pure part: the record, how it reads as a ticket, what its run is told. The state is app/newTask.ts.
import type { Ticket } from './linear.ts'

export type Draft = {
  id: string // "DRAFT-3"
  repo: string // owner/repo it is worked in
  title: string
  text: string // the person's words
  branch: string // named from the title, so nothing is renamed on GitHub when it is published
  at: string
  ticket?: string // published: the ticket made for it ("AC-412"); the draft is then history
  publishedAt?: string
}

export const DRAFT_KEY = 'DRAFT'
export const isDraft = (id: string) => /^DRAFT-\d+$/.test(id)
/** draft id → owner/repo, for the one place every ticket's repository is asked (exec.ts repoFor). Kept by app/newTask.ts. */
export const draftRepos = new Map<string, string>()

/** The next free id: one past the highest ever given (a published draft keeps its number). */
export const nextId = (ids: string[]) =>
  `${DRAFT_KEY}-${Math.max(0, ...ids.map((i) => Number(/^DRAFT-(\d+)$/.exec(i)?.[1] ?? 0))) + 1}`

export const TITLE_MAX = 80
/** A ticket's title from the words: their first sentence or line, with a capital, cut at a word. */
export function titleOf(text: string): string {
  const first = (text.trim().split(/\n/)[0] ?? '').replace(/\s+/g, ' ').trim()
  const sentence = /^(.{12,}?[.!?])(?:\s|$)/.exec(first)?.[1] ?? first
  const cut =
    sentence.length > TITLE_MAX
      ? `${sentence.slice(0, TITLE_MAX).replace(/\s+\S*$/, '')}…`
      : sentence.replace(/[.!]$/, '')
  return cut.charAt(0).toUpperCase() + cut.slice(1)
}

/** A branch name from a title: its words, lower case, dashes, at most 48 characters, cut at a word. */
export function branchOf(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '') // (an accent is dropped, never a dash in the word's place)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  const cut = slug.length > 48 ? slug.slice(0, 48).replace(/-[^-]*$/, '') : slug
  return cut || 'task'
}

/** The draft as the board lists it: a ticket nobody outside can see, ready to be worked. */
export const asTicket = (d: Draft): Ticket => ({
  id: d.id,
  title: d.title,
  url: '',
  description: d.text,
  state: 'Draft',
  stateType: 'unstarted',
  priority: 0,
  labels: [],
  team: DRAFT_KEY,
  branch: d.branch,
  updatedAt: d.at,
  createdAt: d.at,
  agentWaiting: false,
  prs: [],
  source: 'draft',
})

/** What a run on drafts is asked: the task is given here in full, since there is nowhere else to read it. */
export const shipDraftsPrompt = (ds: Draft[]) =>
  `Ship ${ds.map((d) => d.id).join(', ')}. These tasks are held in Concierge: they are not in Linear or on GitHub, so never look them up or write there.\n\n` +
  ds
    .map(
      (d) =>
        `${d.id}: ${d.title}\nIn ${d.repo}, on a new branch named \`${d.branch}\`.\nThe task, in the person's words:\n${d.text}`,
    )
    .join('\n\n') +
  '\n\nFor each: find the code it touches and make the smallest change that fully solves it, in a new worktree on that branch off the ' +
  "up-to-date default branch. Add or update the tests that cover it, run the repo's checks for what you changed, and commit " +
  '(conventional commit). When something only the person can decide is missing, ask it in your closing block and stop. ' +
  'End with one line per task: `<id> <branch> <sha> shipped`, `<id> refined` (you asked) or `<id> failed: <why>`.'

/** Everything in the state that names a ticket by id, as far as a rename goes (the fields of State it reads). */
export type Named = {
  execs: Record<string, { ids: string[] }>
  handed?: Record<string, unknown>
  workOf?: Record<string, string>
  aside?: string[]
  snoozed?: Record<string, unknown>
  pinned?: Record<string, string>
}
/** A draft was published as `to`: what named it names the ticket. Returns the keys of what changed, for the saver. */
export function rekey(s: Named, from: string, to: string): string[] {
  const changed: string[] = []
  for (const [k, r] of Object.entries(s.execs))
    if (r.ids.includes(from)) {
      r.ids = r.ids.map((i) => (i === from ? to : i))
      changed.push(`execs/${k}`)
    }
  const move = (m: Record<string, unknown> | undefined, a: string, b: string, name: string) => {
    if (!m || !(a in m)) return
    m[b] = m[a]
    delete m[a]
    changed.push(name)
  }
  move(s.handed, from, to, 'handed')
  move(s.workOf, `ticket:${from}`, `ticket:${to}`, 'workOf')
  move(s.pinned, `ticket:${from}`, `ticket:${to}`, 'pinned')
  move(s.snoozed, `ticket:${from}`, `ticket:${to}`, 'snoozed')
  if (s.aside?.includes(`ticket:${from}`)) {
    s.aside = s.aside.map((x) => (x === `ticket:${from}` ? `ticket:${to}` : x))
    changed.push('aside')
  }
  return changed
}
