// A page opened with ?mock=empty: a workspace with nothing in it at all, so what each place says when it is empty is
// seen (and asserted on: screens.mjs). A page opened with ?mock=quiet: work goes on, and nothing of it needs you.
import { entriesOf, isYours, ticketGroupOf } from '../../../shared/inbox.ts'
import { listPrs, listTickets } from './lists.mjs'
import { statePrs, stateTickets } from './states.mjs'

/** What the page that asks was opened with: 'empty', 'quiet', 'states' or nothing. */
export const mockOf = (req) => /[?&]mock=(empty|quiet|states)\b/.exec(req.headers.referer ?? '')?.[1]

const asks = (prs, tickets) => entriesOf(prs, tickets).some(isYours)
const quietPrs = [...listPrs, ...statePrs].filter((p) => !asks([p], []))
// (and none that is yours to start: Work would offer it)
const quietTickets = [...listTickets, ...stateTickets].filter((t) => !asks([], [t]) && ticketGroupOf(t) !== 'todo')
if (asks(quietPrs, quietTickets)) throw new Error('?mock=quiet holds work that needs you')

/** The pull requests and the tickets of a page opened so; undefined: the preview's own. */
export const listsOf = (mode) =>
  mode === 'empty'
    ? { prs: [], tickets: [] }
    : mode === 'quiet'
      ? { prs: quietPrs, tickets: quietTickets }
      : mode === 'states'
        ? { prs: statePrs, tickets: stateTickets }
        : { prs: listPrs, tickets: listTickets }

const HERE = { on: 'macbookpro', hosts: [{ name: 'macbookpro', up: true, here: true }] }
/** The runs of a ledger, as GET /running lists them. */
export const runningOf = (ledger) => ({
  runs: ledger
    .filter((j) => j.run)
    .map((j) => ({
      key: j.run,
      kind: j.kind === 'ticket' ? 'exec' : j.kind,
      id: j.kind === 'ticket' ? j.run.slice(5) : j.id,
      label: j.title,
      state: j.state,
      since: j.since,
      tasks: 0,
      watches: [],
      machine: j.machine,
    })),
  slots: [],
  jobs: HERE,
})

/** What a read answers when there is nothing; undefined: the preview's own answer. */
export const nothing = (p, healthView) =>
  ({
    '/running': { runs: [], slots: [], jobs: HERE },
    '/agents/history': [],
    '/standup': {
      since: new Date(Date.now() - 86_400_000).toISOString(),
      text: '',
      notes: {},
      did: [],
      blockers: [],
      next: [],
    },
    '/skills': [],
    '/skills/health': { ...healthView, places: [], skills: [], copies: [] },
    '/skills/sets': { sets: [] },
    '/skills/changes': { changes: [] },
    '/skills/ready': { plans: [], budget: { usd: 10, spentUsd: 0 } },
    '/plans': { plans: [] },
    '/visuals': { joined: true, repos: [], prs: [], tickets: [] },
    '/codegraph': [],
    '/base': [],
    '/discussions': [],
  })[p]
