// The path to done (Next.tsx): a PR's or a ticket's stops, each done, now, blocked or later, read only from what the page
// has. What the data cannot tell is "later", never "done". The first stop not done is where you are: it says the one
// thing to do. Pure and tested (path.test.ts).

export type StopState = 'done' | 'now' | 'blocked' | 'later'
export type StopKey =
  'asked' | 'threads' | 'ci' | 'base' | 'published' | 'approved' | 'merged' | 'started' | 'plan' | 'built' | 'pr'
export type Stop = { key: StopKey; label: string; state: StopState; todo?: string; count?: string }

/** What a PR's page knows (undefined: it does not know). */
export type PrFacts = {
  questions?: number // the agent's questions waiting on you
  threads?: { open: number; total: number } // review threads that still ask for something, of all
  ci?: 'success' | 'failure' | 'pending'
  conflicts?: boolean // GitHub says it conflicts with its base, or its stack's base moved past it
  unpublished?: boolean // fixes or replies made here and not pushed or posted yet
  approved?: boolean // the review decision is APPROVED (false: changes asked or a review is required)
  merged?: boolean
}
/** What a ticket's page knows. */
export type TicketFacts = { started?: boolean; planned?: boolean; built?: boolean; pr?: PrFacts }

type Raw = { key: StopKey; label: string; ok?: boolean; bad?: boolean; todo: string; count?: string; end?: boolean }

function chain(raw: Raw[]): Stop[] {
  let here = false,
    open = false // (a stop before this one is not known to be done)
  return raw.map((r) => {
    if (r.ok === true) return { key: r.key, label: r.label, state: 'done', ...(r.count && { count: r.count }) }
    // (a stop the data cannot tell is later, and it is not where you are: the first known to be not done is. The last
    // stop is the exception: "Merge it" is the thing to do only when every stop before it is known to be done)
    const first = !here && r.ok === false && !(r.end && open)
    open = true
    if (first) here = true
    const state: StopState = r.bad ? 'blocked' : first && r.ok === false ? 'now' : 'later'
    return {
      key: r.key,
      label: r.label,
      state,
      ...(r.count && { count: r.count }),
      ...((first || r.bad) && r.ok === false && { todo: r.todo }),
    }
  })
}

const yes = (b: boolean | undefined) => (b === undefined ? undefined : b)
const prRaw = (f: PrFacts): Raw[] => [
  {
    key: 'asked',
    label: 'Questions answered',
    ok: f.questions === undefined ? undefined : f.questions === 0,
    todo: f.questions === 1 ? 'Answer its question' : `Answer its ${f.questions} questions`,
  },
  {
    key: 'threads',
    label: 'Threads settled',
    ok: f.threads ? f.threads.open === 0 : undefined,
    count: f.threads && `${f.threads.total - f.threads.open} of ${f.threads.total}`,
    todo: `Settle ${f.threads?.open} thread${f.threads?.open === 1 ? '' : 's'}`,
  },
  {
    key: 'ci',
    label: 'CI green',
    ok: f.ci === undefined || f.ci === 'pending' ? (f.ci === 'pending' ? false : undefined) : f.ci === 'success',
    bad: f.ci === 'failure',
    todo: f.ci === 'pending' ? 'Wait for CI' : 'Fix CI',
  },
  {
    key: 'base',
    label: 'Up to date',
    ok: f.conflicts === undefined ? undefined : !f.conflicts,
    bad: f.conflicts === true,
    todo: 'Rebase on its base',
  },
  {
    key: 'published',
    label: 'Fixes published',
    ok: f.unpublished === undefined ? undefined : !f.unpublished,
    todo: 'Publish the fixes',
  },
  { key: 'approved', label: 'Approved', ok: yes(f.approved), todo: 'Ask for a re-review' },
  {
    key: 'merged',
    label: 'Merged',
    ok: f.merged === true ? true : f.merged === false ? false : undefined,
    todo: 'Merge it',
    end: true,
  },
]

/** A PR's stops, or a ticket's (then its PR's, when it has one). */
export function pathOf(x: { pr: PrFacts } | { ticket: TicketFacts }): Stop[] {
  if ('pr' in x) return chain(prRaw(x.pr))
  const t = x.ticket
  const own: Raw[] = [
    { key: 'started', label: 'Started', ok: t.started, todo: 'Start it' },
    { key: 'plan', label: 'Plan agreed', ok: t.planned, todo: 'Agree the plan' },
    { key: 'built', label: 'Built', ok: t.built, todo: 'Build it' },
    { key: 'pr', label: 'PR open', ok: t.pr ? true : t.built === undefined ? undefined : false, todo: 'Open the PR' },
  ]
  return chain(t.pr ? [...own, ...prRaw(t.pr)] : own)
}

/** The stop you are at (the first not done), if any. */
export const nowOf = (stops: Stop[]) => stops.find((s) => s.state === 'now' || s.state === 'blocked')
