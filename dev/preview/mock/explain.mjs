// Explain: findings, the overlay, the map and its variants. (dev/preview/mock.mjs serves them.)
import { now } from './base.mjs'

export const findingsMock = [
  {
    id: 'f1',
    path: 'server/billing/prorate.ts',
    line: 21,
    end: 24,
    body: 'The days left are counted from **today**, not from the time of the resume: a resume at 23:50 UTC charges one day less in Sydney than in Lisbon.',
  },
  {
    id: 'f2',
    path: 'server/seats.ts',
    line: 52,
    body: 'Sessions are ended after `pausedAt` is written. If ending them throws, the seat is paused and the member is still signed in.',
  },
]
export const overlayMock = {
  headSha: 'abc1234',
  iteration: 1,
  baseSha: 'base123',
  createdAt: new Date(now - 600e3).toISOString(),
  costUsd: 0.18,
  reused: 0,
  asked: 3,
  nodesAsked: 0,
  flows: [],
  touched: [
    {
      path: 'server/seats.ts',
      change: 'modified',
      before: 'A seat was active or removed.',
      after: 'A seat can be paused: pausedAt is written and the member is signed out everywhere.',
      why: 'Everything else reads pausedAt to know a seat is paused.',
    },
    {
      path: 'server/billing/invoice.ts',
      change: 'modified',
      before: 'The invoice counted every seat.',
      after: 'The invoice counts seats whose pausedAt is empty or after the cycle began.',
      why: 'Not billing a paused seat is the point for the customer.',
    },
    {
      path: 'server/billing/invoice.test.ts',
      change: 'added',
      after: 'Tests a pause, a resume mid-cycle and a paused owner.',
      why: 'Billing changes need their cases pinned.',
    },
    {
      path: 'web/members/MemberRow.tsx',
      change: 'modified',
      before: 'Only Remove.',
      after: 'A Pause action beside Remove, and Resume on a paused member.',
      why: 'Admins pause from the members table.',
    },
  ],
  impact: [
    { path: 'server/auth', reason: 'Refuses a paused seat at sign-in.' },
    { path: 'server/billing/prorate.ts', reason: 'Prorates the days left when a seat resumes.' },
  ],
  tour: {
    story: {
      push: 'Admins could only remove a member to stop paying for them, and lost their work.',
      dimension: 'business',
      solution: 'A paused seat keeps its data and is skipped by billing from the next cycle.',
      before: { shapes: [{ label: 'Remove', tone: 'bad' }], caption: 'Remove, data gone' },
      after: {
        shapes: [
          { label: 'Pause', tone: 'ok' },
          { label: 'Resume', tone: 'ok' },
        ],
        caption: 'Pause and Resume',
      },
      questions: [{ q: 'Does a paused member still get emails?', a: 'Only billing emails.' }],
    },
    overview: { what: 'Pausing a seat', why: 'Leave should not cost data', who: 'Team admins' },
    focus: 'The proration on resume.',
    steps: [
      {
        title: 'The seat remembers when it paused',
        kind: 'core',
        what: 'pausedAt on the seat.',
        why: 'Everything else reads it.',
        check: ['Empty means active'],
        paths: ['server/seats.ts'],
      },
      {
        title: 'Billing skips paused seats',
        kind: 'core',
        what: 'The invoice filters on pausedAt.',
        why: 'The point for the customer.',
        check: ['A resume mid-cycle is prorated'],
        paths: ['server/billing/invoice.ts'],
      },
      { title: 'Tests', kind: 'tests', what: 'Cover pause, resume, owner.', paths: ['server/billing/invoice.test.ts'] },
    ],
    outOfScope: [{ path: 'package.json', reason: 'A lockfile bump' }],
  },
  facts: {
    changes: [
      { path: 'server/seats.ts', status: 'modified' },
      { path: 'server/billing/invoice.ts', status: 'modified' },
      { path: 'server/billing/invoice.test.ts', status: 'added' },
      { path: 'web/members/MemberRow.tsx', status: 'modified' },
      { path: 'package.json', status: 'modified' },
    ],
    roots: ['server', 'web'],
    views: {
      server: {
        more: 4,
        children: [
          { path: 'server/billing', name: 'billing', type: 'dir', touched: 'contains' },
          { path: 'server/seats.ts', name: 'seats.ts', type: 'file', touched: 'modified' },
          { path: 'server/auth', name: 'auth', type: 'dir', impacted: true },
          { path: 'server/notify.ts', name: 'notify.ts', type: 'file' },
        ],
      },
      'server/billing': {
        more: 2,
        children: [
          { path: 'server/billing/invoice.ts', name: 'invoice.ts', type: 'file', touched: 'modified' },
          { path: 'server/billing/invoice.test.ts', name: 'invoice.test.ts', type: 'file', touched: 'added' },
          { path: 'server/billing/prorate.ts', name: 'prorate.ts', type: 'file', impacted: true },
        ],
      },
      web: { more: 6, children: [{ path: 'web/members', name: 'members', type: 'dir', touched: 'contains' }] },
    },
    edges: {
      server: [
        { from: 'server/billing', to: 'server/seats.ts', count: 3 },
        { from: 'server/auth', to: 'server/seats.ts', count: 2 },
        { from: 'server/notify.ts', to: 'server/seats.ts', count: 1 },
      ],
      'server/billing': [
        { from: 'server/billing/invoice.ts', to: 'server/billing/prorate.ts', count: 2 },
        { from: 'server/billing/invoice.test.ts', to: 'server/billing/invoice.ts', count: 1 },
      ],
    },
    systemEdges: [{ from: 'web/members/MemberRow.tsx', to: 'server/seats.ts', count: 2 }],
    dependents: [{ path: 'server/auth/session.ts', imports: 'server/seats.ts' }],
  },
  business: {
    headline: 'Admins can pause a seat instead of removing the member',
    risk: 'medium',
    riskWhy: 'Touches invoices.',
    what: 'A paused seat keeps the member’s data and is not billed from the next cycle.',
    why: 'Leave should not cost a team its data.',
    who: 'Team admins, and billing',
  },
  levels: {
    v: 3,
    links: [],
    glossary: [
      { term: 'seat', means: "One paid place for a member on a team's plan." },
      { term: 'proration', means: 'Charging only for the part of the cycle a seat was active.' },
    ],
    nodes: [
      {
        id: 'c1',
        level: 1,
        dim: 'behaviour',
        title: 'Teams pay per seat',
        after: "A team's plan is billed for each member's seat, every cycle.",
        story: 'Acme has 12 seats: the invoice counts 12 each month.',
      },
      {
        id: 'p1',
        level: 2,
        dim: 'behaviour',
        title: 'Saving money meant losing data',
        before: 'To stop paying for someone on leave, an admin removed them, and their work went with them.',
        after: 'Their seat pauses instead, and comes back as it was.',
        why: 'Three customers asked for it this quarter.',
        story: 'Mira goes on parental leave; her admin removes her and her drafts are gone.',
      },
      {
        id: 'b1',
        parent: 'p1',
        level: 3,
        dim: 'behaviour',
        title: 'Admins can pause a member',
        before: 'Only Remove.',
        after: 'A Pause action next to Remove; Resume brings them back.',
        why: 'Leave and sabbaticals no longer cost data.',
        story: 'The admin pauses Mira; four months later Resume, and her drafts are there.',
        who: 'Team admins',
        when: 'Someone goes on leave',
      },
      {
        id: 'd1',
        parent: 'p1',
        level: 3,
        dim: 'data',
        title: 'A seat remembers when it was paused',
        after: 'pausedAt on the seat; empty means active.',
        story: "Mira's seat: pausedAt 3 March.",
      },
      {
        id: 'l1',
        parent: 'p1',
        level: 3,
        dim: 'logic',
        title: 'Invoices count active seats only',
        before: 'Every seat was billed.',
        after: 'Paused seats are skipped from the next cycle; a resume mid-cycle is prorated.',
        why: 'The whole point for the customer.',
        story: 'Paused on the 3rd: still billed this cycle, not the next.',
      },
      {
        id: 'l1a',
        parent: 'l1',
        level: 4,
        dim: 'logic',
        title: 'Proration by days',
        after: 'Days left in the cycle over days in it, rounded to the cent.',
      },
      {
        id: 'l1f',
        parent: 'l1a',
        level: 5,
        dim: 'logic',
        title: 'invoice.ts',
        path: 'server/billing/invoice.ts',
        after: 'Builds the next invoice from active seats.',
      },
      {
        id: 's1',
        parent: 'p1',
        level: 3,
        dim: 'safety',
        title: 'Tests for pause and resume',
        after: 'Billing tests for a pause, a resume mid-cycle and a paused owner.',
      },
    ],
    review: {
      claim: 'Admins can pause a seat',
      approach: 'pausedAt on the seat',
      why: '',
      alternatives: [],
      assumptions: [
        {
          id: 'a1',
          text: 'A paused member cannot sign in',
          look: 'The session check refuses a paused seat',
          path: 'server/auth/session.ts',
          lines: '40-52',
        },
        {
          id: 'a2',
          text: 'Invoices skip paused seats from the next cycle, not this one',
          look: 'The cycle boundary in the seat filter',
          path: 'server/billing/invoice.ts',
          lines: '88-104',
        },
        {
          id: 'a3',
          text: 'An owner cannot pause themselves',
          look: 'The guard before pausing',
          path: 'server/seats.ts',
          lines: '17-21',
        },
      ],
      risks: [
        { text: 'Proration rounding could differ by a cent from the old invoices.', level: 'medium' },
        { text: 'Emails to paused members are skipped by the same check as sign-in.', level: 'low' },
      ],
    },
  },
}
// the codebase map behind an explanation: what each folder is, and the systems and who uses them
export const explainNodes = {
  server: {
    summary: 'The API: seats, billing, sign-in and notifications.',
    responsibilities: ['Serves the web app', 'Owns seats and invoices'],
  },
  'server/billing': {
    summary: 'Invoices, proration and payment retries.',
    responsibilities: ['Builds each cycle’s invoice', 'Prorates a seat that resumes mid-cycle'],
  },
  'server/seats.ts': {
    summary: 'A team’s seats: add, remove, and now pause.',
    responsibilities: ['Writes pausedAt', 'Ends a paused member’s sessions'],
  },
  'server/auth': { summary: 'Sign-in and sessions.', responsibilities: ['Checks a seat on every sign-in'] },
  'server/notify.ts': { summary: 'Sends product and billing emails.', responsibilities: [] },
  web: { summary: 'The web app teams use.', responsibilities: ['The members table', 'Billing settings'] },
  'web/members': { summary: 'The members table and its actions.', responsibilities: [] },
}
export const explainSkeleton = {
  signature: 'server,web',
  actors: [{ id: 'admin', name: 'Team admin', description: 'Manages members and billing' }],
  systems: [
    {
      id: 'web',
      name: 'Web app',
      kind: 'app',
      paths: ['web'],
      summary: 'The web app teams use.',
      businessRole: 'Where admins manage members',
    },
    {
      id: 'server',
      name: 'API',
      kind: 'service',
      paths: ['server'],
      summary: 'Seats, billing and sign-in.',
      businessRole: 'Bills teams for their seats',
    },
  ],
  edges: [
    { from: 'admin', to: 'web', kind: 'uses', label: 'manages members' },
    { from: 'web', to: 'server', kind: 'calls', label: 'pause, resume' },
  ],
}
// r36: explanations of other shapes for the Explain map: #112 three parts of 29 / 2 / 1 files and five steps, #113 six parts, nine steps and
// three versions, #114 two parts with a left-out list. (Every other PR keeps overlayMock above.)
export const mkFiles = (dir, names, what, change = 'modified') =>
  names.map((n) => ({
    path: `${dir}/${n}`,
    change: n.endsWith('.test.ts') ? 'added' : change,
    before: 'Before this change it did the older thing.',
    after: `${what[n.length % what.length]}: the new rule is read from the seat.`,
    why: 'The rest of the change reads it.',
  }))
export const AI = mkFiles(
  'src/assistant',
  [
    'planner.ts',
    'router.ts',
    'memory.ts',
    'tools/search.ts',
    'tools/calendar.ts',
    'tools/mail.ts',
    'tools/notes.ts',
    'prompts/system.ts',
    'prompts/tools.ts',
    'prompts/safety.ts',
    'stream.ts',
    'session.ts',
    'context.ts',
    'ranking.ts',
    'citations.ts',
    'limits.ts',
    'retry.ts',
    'cache.ts',
    'events.ts',
    'format.ts',
    'planner.test.ts',
    'router.test.ts',
    'memory.test.ts',
    'stream.test.ts',
    'session.test.ts',
    'cache.test.ts',
    'retry.test.ts',
    'limits.test.ts',
    'format.test.ts',
  ],
  [
    'The assistant plans in steps',
    'Routes a request to the right tool',
    'Remembers the last three turns',
    'Streams the answer as it is written',
  ],
)
export const API = mkFiles(
  'services/backend/api',
  ['routes/assist.ts', 'schema.ts'],
  ['A new route for the assistant', 'The request shape gains a session'],
)
export const LIB = mkFiles('packages/platform', ['events.ts'], ['Shared event names for the assistant'])
export const sys3 = [
  {
    id: 'ai',
    name: 'AI Assistant',
    kind: 'service',
    paths: ['src/assistant'],
    summary: 'Plans and answers what a member asks.',
    businessRole: 'The assistant members talk to',
  },
  {
    id: 'api',
    name: 'Bliro Backend API',
    kind: 'service',
    paths: ['services/backend'],
    summary: 'The API the apps call.',
    businessRole: 'Where requests land',
  },
  {
    id: 'lib',
    name: 'Platform Libraries',
    kind: 'library',
    paths: ['packages/platform'],
    summary: 'Code the services share.',
    businessRole: 'Shared building blocks',
  },
]
export const six = ['web', 'server', 'billing', 'auth', 'mobile', 'docs'].map((d, i) => ({
  d,
  id: d,
  name: ['Web app', 'API', 'Billing', 'Sign-in', 'Mobile app', 'Docs'][i],
  files: [9, 6, 4, 3, 2, 1][i],
}))
export const SIX = six.flatMap((x) =>
  mkFiles(
    x.d,
    Array.from(
      { length: x.files },
      (_, k) =>
        `${['index', 'seats', 'invoice', 'session', 'screen', 'guide', 'rules', 'hooks', 'view'][k % 9]}${k > 8 ? k : ''}.ts`,
    ),
    ['Pauses a seat', 'Skips a paused member', 'Prorates the days left', 'Refuses a paused sign-in'],
  ),
)
export const stepsOf = (titles, paths) =>
  titles.map((title, i) => ({
    title,
    kind: i === 0 ? 'core' : 'supporting',
    what: `${title}: what this step shows, in a sentence.`,
    why: 'It is what the next step builds on.',
    check: ['Empty means active', 'A resume mid-cycle is prorated'],
    paths: paths[i % paths.length],
  }))
export const variantOf = (id) => {
  const n = /#(\d+)\//.exec(id)?.[1]
  if (n === '112')
    return {
      skeleton: { signature: 'a', actors: [], systems: sys3, edges: [] },
      overlay: {
        touched: [...AI, ...API, ...LIB],
        business: {
          ...overlayMock.business,
          headline: 'Members can ask the assistant to plan their week',
          risk: 'low',
          what: 'The assistant plans a week from calendar and mail, and answers in steps while it writes.',
          why: 'Planning by hand cost members an hour every Monday.',
          who: 'Members of a team on the paid plan',
        },
        tour: {
          ...overlayMock.tour,
          outOfScope: [],
          steps: stepsOf(
            [
              'The assistant plans in steps',
              'A new route carries the request',
              'Events shared by both',
              'Streams the answer',
              'Tests pin the plan',
            ],
            [
              ['src/assistant/planner.ts'],
              ['services/backend/api/routes/assist.ts', 'services/backend/api/schema.ts'],
              ['packages/platform/events.ts', 'src/assistant/events.ts'],
              ['src/assistant/stream.ts'],
              ['src/assistant/planner.test.ts', 'src/assistant/router.test.ts'],
            ],
          ),
        },
        iteration: 1,
        asked: 32,
        reused: 0,
      },
    }
  if (n === '113')
    return {
      skeleton: {
        signature: 'b',
        actors: [],
        systems: six.map((x) => ({
          id: x.id,
          name: x.name,
          kind: 'service',
          paths: [x.d],
          summary: `${x.name} of the product.`,
          businessRole: `Where ${x.name.toLowerCase()} lives`,
        })),
        edges: [],
      },
      overlay: {
        touched: SIX,
        tour: {
          ...overlayMock.tour,
          outOfScope: [],
          steps: stepsOf(
            [
              'The seat remembers when it paused',
              'Billing skips paused seats',
              'Sign-in refuses a paused seat',
              'The members table shows Pause',
              'The phone app shows it too',
              'Prorating on resume',
              'Emails stop for a paused seat',
              'Tests pin the cases',
              'The guide says how',
            ],
            [
              ['web/index.ts'],
              ['server/seats.ts', 'billing/invoice.ts'],
              ['auth/session.ts'],
              ['web/seats.ts'],
              ['mobile/screen.ts'],
              ['billing/hooks.ts', 'billing/rules.ts'],
              ['server/hooks.ts'],
              ['server/invoice.ts', 'billing/session.ts'],
              ['docs/index.ts'],
            ],
          ),
        },
        iteration: 3,
        asked: 41,
        reused: 12,
      },
    }
  if (n === '114')
    return {
      skeleton: { signature: 'c', actors: [], systems: sys3, edges: [] },
      overlay: {
        touched: [...API, ...LIB],
        tour: {
          ...overlayMock.tour,
          outOfScope: [
            { path: 'package.json', reason: 'Version bump from the release script' },
            { path: 'pnpm-lock.yaml', reason: 'Follows the bump' },
            { path: 'docs/changelog.md', reason: 'Written by the release script' },
          ],
          steps: stepsOf(
            ['The route', 'The shared events', 'The schema'],
            [
              ['services/backend/api/routes/assist.ts'],
              ['packages/platform/events.ts'],
              ['services/backend/api/schema.ts'],
            ],
          ),
        },
        iteration: 1,
        asked: 3,
        reused: 0,
      },
    }
}
