// Plans: two plans (a small one and a big one) and the setup answers. (dev/preview/mock.mjs serves them.)
import { day, now, t } from './base.mjs'

export const plan = {
  id: 'p1',
  title: 'Seat pausing',
  method: 'agile',
  at: new Date().toISOString(),
  costUsd: 0.04,
  links: [
    { from: 't1', to: 't2' },
    { from: 't4', to: 't5' },
  ],
  brief:
    'Let team admins pause a member seat instead of removing it: data kept, no sign-in, not billed from the next cycle, resume anytime with prorated billing. Ship in 6 weeks.',
  appetite: { weeks: 3, from: new Date(now - 7 * day).toISOString() },
  gaps: [
    {
      id: 'gap0',
      area: 'compliance',
      title: "GDPR: what a paused member's data may still be used for",
      why: 'A paused seat keeps personal data without an active contract; retention and deletion requests need a rule',
      under: 'e1',
    },
    {
      id: 'gap1',
      area: 'clients',
      title: 'Desktop and mobile apps when a seat is paused mid-session',
      why: 'Signed-in clients keep a token; they need to learn the seat is paused',
      under: 'e1',
    },
    {
      id: 'gap2',
      area: 'research',
      title: 'How the billing provider handles a zero-seat cycle',
      why: 'Unknown: needs a spike before the billing tickets can be trusted',
      under: 'e2',
    },
    { id: 'gap3', area: 'data', title: 'How we know pausing reduced churn', why: 'No success measure yet' },
  ],
  asks: [
    {
      q: 'Should a paused member still get product emails?',
      options: ['Yes, all of them', 'Only billing emails', 'None'],
      pick: 1,
    },
    { q: 'Can the owner pause their own seat?', options: ['Yes', 'No'], pick: 1 },
  ],
  // the decisions still open (server/planOps.ts tbd)
  tbd: [
    { what: 'Who builds it', under: 'g' },
    { what: 'Who owns the GDPR review', under: 'e3' },
  ],
  suggest: [
    'Fit it to the 3-week appetite',
    'Add acceptance criteria to the billing tickets',
    'Find the riskiest assumption',
  ],
  nodes: [
    { id: 'g', kind: 'goal', title: 'Team admins can pause and resume member seats', priority: 1 },
    { id: 'e1', kind: 'epic', title: 'Admins can pause and resume a seat', parent: 'g', priority: 1 },
    t('t1', 'Admin pauses a member from the team page', 'e1', {
      priority: 1,
      estimate: 3,
      state: { name: 'Done', type: 'completed' },
      assignee: 'Jonas Weber',
    }),
    t('t2', 'Admin resumes a paused member', 'e1', {
      priority: 1,
      estimate: 2,
      state: { name: 'In Progress', type: 'started' },
      assignee: 'Mira Okafor',
    }),
    t('t3', 'Admin filters paused members in the team list', 'e1', { priority: 2, estimate: 2, moscow: 'could' }),
    { id: 'e2', kind: 'epic', title: 'Billing follows the pause', parent: 'g', priority: 1 },
    t('t4', "Paused seat isn't billed from the next cycle", 'e2', { priority: 1, estimate: 5 }),
    t('t5', 'Resuming mid-cycle charges a prorated amount', 'e2', {
      priority: 1,
      estimate: 5,
      refine: 'Proration rule not decided',
    }),
    { id: 'e3', kind: 'epic', title: 'Everyone knows what happened', parent: 'g', priority: 3 },
    t('t6', 'Member is emailed when paused or resumed', 'e3', { priority: 3, moscow: 'should', assignee: 'TBD' }),
    t('t7', 'Pause and resume show in the activity history', 'e3', { priority: 3, estimate: 1, moscow: 'could' }),
  ],
  messages: [
    { who: 'you', text: 'Break this down.', at: new Date(now - 60e3).toISOString() },
    {
      who: 'agent',
      text: "One goal, three epics: the action itself, billing, and keeping people informed. Billing carries the risk: proration on resume is where I'd look first.\n\nAssumed: a pause has no time limit.",
      at: new Date(now - 30e3).toISOString(),
    },
    { who: 'you', text: 'Where does it hurt most? Check the data.', at: new Date(now - 20e3).toISOString() },
    {
      who: 'agent',
      text: 'Resume is where people stall: I moved proration first and added a spike.',
      at: new Date(now - 10e3).toISOString(),
      turn: 'tA',
    },
    // your answers to its questions, and what you added (src/answersSaid.ts): the bubble shows them as a list
    {
      who: 'you',
      text: 'Q: What appetite should the first release fit?\nA: 6 weeks\n\nQ: Should a paused seat count toward the plan limit?\nA: No, it frees the seat\n\nNotes: Keep it minimal for now; deliver it quick and precise, and keep it open to extend.',
      at: new Date(now - 5e3).toISOString(),
    },
  ],
  // a drafted turn: changes the planner made, with what they rest on (MOCK_NODRAFT=1 for none)
  ...(!process.env.MOCK_NODRAFT && {
    scenario: {
      at: new Date().toISOString(),
      ops: [
        {
          op: 'move',
          id: 't5',
          rank: -1,
          turn: 'tA',
          because: [{ source: 'amplitude', text: 'Resume clicks drop 38% after the proration screen' }],
        },
        {
          op: 'add',
          id: 't8',
          kind: 'ticket',
          title: 'Spike: provider zero-seat cycle',
          parent: 'e2',
          estimate: 2,
          turn: 'tA',
          because: [{ source: 'linear:BIL-212', text: 'Open question on zero-seat invoices' }],
        },
        { op: 'move', id: 't6', cut: true, turn: 'tA' },
      ],
    },
  }),
}
// a project the size of a real one: five epics with long titles, about 30 tickets, some done, one going on
export const epics = [
  'IT can see and trust that managed settings are applied',
  'IT can deploy, configure and remove Acme with any standard management tool',
  'Defaults vs. Enforced policy model',
  'Customer Success can publish enterprise guidance from our findings',
  'Admins can audit every policy change',
]
export const big = {
  id: 'p2',
  // planned here since it was last written: what Linear does not have yet (server/planSync.ts)
  pending: [
    { kind: 'update', id: 'AC-1400', title: 'Edited here', what: ['title', 'estimate 2 → 5'], patch: {} },
    { kind: 'link', id: 'a>b', title: 'One before the other', what: ['dependency'], from: 'a', to: 'b' },
  ],
  title: 'Acme for Desktop: Administration',
  method: 'agile',
  members: [
    { id: 'u1', name: 'Mira Okafor' },
    { id: 'u2', name: 'Jonas Weber' },
  ],
  people: 2,
  at: new Date().toISOString(),
  costUsd: 0.2,
  brief: '',
  messages: plan.messages,
  asks: [],
  suggest: ['Estimate every ticket in points', 'Find the riskiest assumption'],
  links: [
    { from: 'b1-0', to: 'b1-2' },
    { from: 'b0-1', to: 'b3-0' },
  ],
  nodes: [
    { id: 'g', kind: 'goal', title: 'Acme for Desktop: Administration' },
    ...epics.flatMap((e, i) => [
      { id: `e${i}`, kind: 'epic', title: e, parent: 'g', priority: (i % 3) + 1 },
      ...Array.from({ length: 4 + (i % 3) * 2 }, (_, j) =>
        t(
          `b${i}-${j}`,
          `IT ${['sees', 'pushes', 'checks', 'verifies', 'rolls out', 'removes', 'audits', 'documents'][j % 8]} ${['the managed settings on each machine', 'the policy profile through Intune and Kandji', 'the registry key schema on Windows', 'a fixed download URL for the newest MSI', 'the precedence of policies on both platforms', 'the update channel from a deep link'][j % 6]}`,
          `e${i}`,
          {
            priority: ((i + j) % 4) + 1,
            estimate: [3, 5, 2, 8, undefined, 3][j % 6],
            ...(i === 0 && j < 2
              ? {
                  state: { name: 'Done', type: 'completed' },
                  created: { id: 'x', identifier: `AC-14${i}${j}`, url: '#' },
                }
              : {}),
            ...(i === 1 && j === 0
              ? {
                  state: { name: 'In Progress', type: 'started' },
                  created: { id: 'y', identifier: 'AC-1473', url: '#' },
                }
              : {}),
          },
        ),
      ),
    ]),
  ],
}
// the setup as the server gives it, enough of it for every page of Settings to draw
export const setupMock = {
  configured: true,
  configFile: '/Users/me/.config/review-deck/config.json',
  reviewIn: 'concierge',
  playbook: '',
  critInstalled: true,
  skills: [],
  skillSources: [],
  skillsFetched: {},
  features: [],
  needed: [],
  commands: { review: '/review-pr {number}', revise: '/revise {number}' },
  config: {
    repos: process.env.MOCK_ORGS
      ? {
          'acme/app': '/code/app',
          'acme/api': '/code/api',
          'globex/site': '/code/site',
          'globex/billing-service': '/code/billing',
        }
      : { 'acme/app': '/code/app' },
    workspaces: ['review', 'exec'],
    linearDesktop: false,
    // Basic or Advanced (server/level.ts): MOCK_LEVEL=advanced, else Basic; three settings kept from Advanced
    level: process.env.MOCK_LEVEL === 'advanced' ? 'advanced' : 'basic',
    customs: [
      {
        id: 'skills',
        label: 'Features on a skill you picked',
        page: 'skills',
        sub: 'features',
        value: 'brief: my-brief',
        resettable: true,
      },
      { id: 'routing', label: 'Who does what', page: 'accounts', value: 'review on openai', resettable: true },
      { id: 'replan', label: 'Re-planning, per piece of work', page: 'limits', value: '$10', resettable: true },
      { id: 'stack', label: 'Stack command', page: 'workflows', value: '/review-stack {stack}', resettable: true },
      { id: 'pause', label: 'Pause agents at', page: 'accounts', value: '99%', resettable: true },
      { id: 'parallel', label: 'Parallel runs', page: 'limits', value: '8 at once', resettable: true },
      { id: 'mergeOnGreen', label: 'Merge on green', page: 'repos', value: 'acme/app', resettable: true },
      { id: 'visuals', label: 'Screens captured for PRs', page: 'repos', value: 'acme: auto', resettable: true },
    ],
    terminal: 'Terminal',
    review: '/review-pr {number}',
    revise: '/revise {number}',
    stack: '',
    explainBudgetUsd: 1,
    mergeOnGreen: [],
    skillSources: [],
    exec: {
      command: '/ship-tickets {id}',
      actions: [],
      allowedTools: ['Read', 'Edit', 'Bash(npm:*)', 'mcp__linear-key'],
    },
  },
}
setupMock.config.company = {
  regions: ['eu'],
  certifications: ['soc2'],
  data: ['personal', 'recordings'],
  reviews: ['security'],
  team: [
    { name: 'Mira Okafor', role: 'engineer', pace: 6 },
    { name: 'Jonas Weber', role: 'engineer' },
  ],
}
// Settings → Skills with sources (?mock=sources): one fetched, one being fetched, one that can't be, one with nothing
const given = (source, names) => names.map((name) => ({ name, source, yours: false, installed: true }))
export const skillSourcesMock = {
  playbook: 'acme/playbook',
  skillSources: ['skills', 'more-skills', 'gone', 'empty'].map((n) => `https://github.com/acme/${n}`),
  skillsFetched: {
    'https://github.com/acme/skills': '',
    'https://github.com/acme/gone': 'fatal: repository not found',
    'https://github.com/acme/empty': '',
  },
  skills: given('acme-skills', [
    'review-pr',
    'revise',
    'ship-tickets',
    'api-and-interface-design',
    'deprecation-and-migration',
    'observability-and-instrumentation',
    'performance-optimization',
    'security-and-hardening',
    'test-driven-development',
  ]),
}
