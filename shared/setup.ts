// What is not as it should be in Concierge itself (its sign-ins, its machines, its disk), and where each is told. One
// line here for each: `setup` when it stops work or asks you to decide something, and it is then a row at the top of
// the Inbox, counted by the signal `setup`; `machines` when it only is worth knowing, on Settings → Machines. A
// condition that names neither does not compile. Pure (server/conditions.ts keeps which hold now).
import type { Item } from './inbox.ts'
import type { AnyState } from './workState.ts'

/** The Settings page where it is put right. */
type Page = 'connections' | 'accounts' | 'limits' | 'spend' | 'machines' | 'skills'
type Condition = { title: string; page: Page } & (
  { home: 'setup'; state: 'signin' | 'halted' | 'decide'; act: string } | { home: 'machines' }
)
export const CONDITIONS = {
  github: { home: 'setup', state: 'halted', title: 'GitHub does not sync', act: 'Open', page: 'connections' }, // prettier-ignore
  'claude-login': {
    home: 'setup',
    state: 'signin',
    title: 'The claude.ai sign-in stopped working',
    act: 'Sign in',
    page: 'accounts',
  },
  'login-lapsed': {
    home: 'setup',
    state: 'signin',
    title: 'An account is signed out on a machine',
    act: 'Sign in',
    page: 'accounts',
  },
  logins: {
    home: 'setup',
    state: 'signin',
    title: 'A machine is signed in as someone else',
    act: 'Sign in',
    page: 'accounts',
  },
  plan: { home: 'setup', state: 'halted', title: 'The Claude plan is used up', act: 'Open', page: 'accounts' },
  accounts: {
    home: 'setup',
    state: 'halted',
    title: 'An account takes no work now',
    act: 'Open',
    page: 'accounts',
  },
  budget: { home: 'setup', state: 'halted', title: 'Today’s budget is spent', act: 'Open', page: 'limits' },
  storage: {
    home: 'setup',
    state: 'halted',
    title: 'The disk is nearly full, or not written to',
    act: 'Open',
    page: 'machines',
  },
  placement: {
    home: 'setup',
    state: 'halted',
    title: 'No machine can work on a repository',
    act: 'Open',
    page: 'machines',
  },
  alignment: {
    home: 'setup',
    state: 'decide',
    title: 'Your machines differ',
    act: 'Open',
    page: 'machines',
  },
  'state-apart': {
    home: 'setup',
    state: 'decide',
    title: 'Two machines have different work',
    act: 'Open',
    page: 'machines',
  },
  'stand-in': { home: 'machines', title: 'Another account stands in', page: 'accounts' },
  memory: { home: 'machines', title: 'Memory is short', page: 'machines' },
  versions: { home: 'machines', title: 'A machine runs an older version', page: 'machines' },
  replica: { home: 'machines', title: 'A copy is not in step', page: 'machines' },
  'secrets-backup': { home: 'machines', title: 'The keys are not backed up', page: 'machines' },
  playbook: { home: 'machines', title: 'Your corrections can’t reach your playbook', page: 'skills' },
  'same-plan': { home: 'machines', title: 'Two accounts share one plan', page: 'machines' },
  'state-differed': { home: 'machines', title: 'Two machines had different work', page: 'machines' },
  'state-taken-back': { home: 'machines', title: 'A machine started from an older state', page: 'machines' },
  fleet: { home: 'machines', title: 'The machines’ link', page: 'machines' }, // (what an extension says of its own machines: fleet.ts watch)
} as const satisfies Record<string, Condition>
export type ConditionId = keyof typeof CONDITIONS
export const conditionOf = (id: ConditionId): Condition => CONDITIONS[id]

/** One that holds now: since when, in its own words; `title`: more exact than the table's. */
export type Holds = { id: ConditionId; key: string; at: string; text: string; title?: string }

/** A machine that asks to be let in, until you answer or its 30 minutes are over (server/join.ts). */
export type JoinAsk = {
  id: string
  name: string
  ip: string
  login?: string
  code: string
  at: string
  /** it is one of yours already, and asks for the machine key it lost */
  rekey?: boolean
}

/** A row under Setup: what it is, since when, what it says in full, and the one thing to do. */
export type SetupItem = {
  key: string
  at: string
  title: string
  state: AnyState
  text: string
  act: string
  page: Page
  join?: JoinAsk
}
/** How long a machine that asks to join is waited with. */
export const JOIN_MS = 30 * 60_000

/** What Setup lists now: who asks to join first (someone waits at that machine), then the newest. */
export function setupOf(holds: readonly Holds[], joins: readonly JoinAsk[]): SetupItem[] {
  const newest = (a: { at: string }, b: { at: string }) => b.at.localeCompare(a.at)
  return [
    ...joins.toSorted(newest).map((j): SetupItem => ({
      key: `join:${j.id}`,
      at: j.at,
      title: `${j.name} ${j.rekey ? 'asks for the machine key' : 'asks to join'}`,
      state: 'joining',
      text: `Approve only if the screen of ${j.name} shows this code.`,
      act: 'Approve',
      page: 'machines',
      join: j,
    })),
    ...holds.toSorted(newest).flatMap((h): SetupItem[] => {
      const c = conditionOf(h.id)
      return c.home === 'setup'
        ? [{ key: h.key, at: h.at, title: h.title ?? c.title, state: c.state, text: h.text, act: c.act, page: c.page }]
        : []
    }),
  ]
}

/** The heading the rows stand under, before those of the work (workState.ts GROUPS). */
export const SETUP = 'Setup'
/** The same as rows of the Inbox: their own heading, no repository, and never put away. */
export const setupRows = (all: readonly SetupItem[]): Item[] =>
  all.map((s) => ({
    key: `setup:${s.key}`,
    kind: 'setup',
    id: s.key,
    ref: '',
    title: s.title,
    state: { state: s.state },
    why: s.title,
    group: 'Needs you',
    rank: 'other',
    at: s.at,
    detail: s.join ? `code ${s.join.code}` : s.text,
    from: s.join ? `code ${s.join.code}` : s.text,
    open: `setup:${s.key}`,
    lead: { key: `setup:${s.key}`, kind: 'setup', id: s.key },
    members: [`setup:${s.key}`],
    puts: [],
  }))
