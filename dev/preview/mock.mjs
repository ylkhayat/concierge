import { existsSync, readFileSync } from 'node:fs'
// A made-up API for looking at the UI without a server: node dev/preview/mock.mjs (port 4799). Plans, roles and the few
// reads the app needs to start; anything else answers 404, which the app takes as "not there".
import http from 'node:http'
const day = 864e5,
  now = Date.now()
const t = (id, title, parent, extra = {}) => ({ id, kind: 'ticket', title, parent, by: 'agent', ...extra })
const plan = {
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
    t('t3', 'Admin filters paused members in the team list', 'e1', { priority: 2, estimate: 2 }),
    { id: 'e2', kind: 'epic', title: 'Billing follows the pause', parent: 'g', priority: 1 },
    t('t4', "Paused seat isn't billed from the next cycle", 'e2', { priority: 1, estimate: 5 }),
    t('t5', 'Resuming mid-cycle charges a prorated amount', 'e2', {
      priority: 1,
      estimate: 5,
      refine: 'Proration rule not decided',
    }),
    { id: 'e3', kind: 'epic', title: 'Everyone knows what happened', parent: 'g', priority: 3 },
    t('t6', 'Member is emailed when paused or resumed', 'e3', { priority: 3 }),
    t('t7', 'Pause and resume show in the activity history', 'e3', { priority: 3, estimate: 1 }),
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
const epics = [
  'IT can see and trust that managed settings are applied',
  'IT can deploy, configure and remove Acme with any standard management tool',
  'Defaults vs. Enforced policy model',
  'Customer Success can publish enterprise guidance from our findings',
  'Admins can audit every policy change',
]
const big = {
  id: 'p2',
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
const setupMock = {
  configured: true,
  configFile: '/Users/me/.config/review-deck/config.json',
  reviewIn: 'concierge',
  critInstalled: true,
  skills: [],
  skillSources: [],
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
// --- Design: a baseline with its board (the blueprint), and a PR's capture through its lenses -------------------------
// Each screen is drawn from the same boxes its marks name, so what lights up on the board is what is drawn there.
const SCREENS = [
  [
    'Courses',
    'Course list',
    'No course yet',
    [
      ['AppShell', 0, 0, 100, 100],
      ['NavRail', 0, 0, 14, 100],
      ['EmptyState', 34, 30, 46, 36],
      ['Button', 48, 54, 18, 7],
    ],
  ],
  [
    'Courses',
    'Course list',
    'Your courses',
    [
      ['AppShell', 0, 0, 100, 100],
      ['NavRail', 0, 0, 14, 100],
      ['CourseCard', 18, 16, 24, 32],
      ['CourseCard', 45, 16, 24, 32],
      ['CourseCard', 72, 16, 24, 32],
      ['LevelChip', 20, 40, 7, 4],
      ['LevelChip', 47, 40, 7, 4],
      ['LevelChip', 74, 40, 7, 4],
      ['Button', 82, 5, 14, 6],
    ],
  ],
  [
    'Courses',
    'New course',
    'Creating one',
    [
      ['AppShell', 0, 0, 100, 100],
      ['NavRail', 0, 0, 14, 100],
      ['LanguagePicker', 30, 18, 44, 22],
      ['StudyPurposeField', 30, 44, 44, 16],
      ['LevelChip', 32, 64, 7, 4],
      ['LevelChip', 41, 64, 7, 4],
      ['Button', 58, 74, 16, 7],
    ],
  ],
  [
    'Board',
    'Day',
    'Empty day',
    [
      ['AppShell', 0, 0, 100, 100],
      ['NavRail', 0, 0, 14, 100],
      ['BoardRail', 16, 10, 16, 84],
      ['EmptyState', 44, 32, 40, 32],
    ],
  ],
  [
    'Board',
    'Day',
    'Writing notes',
    [
      ['AppShell', 0, 0, 100, 100],
      ['NavRail', 0, 0, 14, 100],
      ['BoardRail', 16, 10, 16, 84],
      ['DailyNotesPanel', 35, 10, 61, 84],
      ['ItemNotesEditor', 38, 26, 55, 40],
      ['Annotation', 44, 38, 22, 5],
    ],
  ],
  [
    'Board',
    'Correction',
    'A correction shows',
    [
      ['AppShell', 0, 0, 100, 100],
      ['NavRail', 0, 0, 14, 100],
      ['BoardRail', 16, 10, 16, 84],
      ['DailyNotesPanel', 35, 10, 61, 84],
      ['ItemNotesEditor', 38, 26, 55, 40],
      ['Annotation', 44, 38, 22, 5],
      ['Annotation', 50, 48, 28, 5],
      ['RuleCard', 68, 56, 24, 22],
      ['LevelChip', 70, 60, 7, 4],
    ],
  ],
  [
    'Board',
    'Day',
    'Offline',
    [
      ['AppShell', 0, 0, 100, 100],
      ['NavRail', 0, 0, 14, 100],
      ['BoardRail', 16, 10, 16, 84],
      ['DailyNotesPanel', 35, 10, 61, 84],
      ['Banner', 35, 10, 61, 7],
    ],
  ],
  [
    'Settings',
    'Profile',
    'Filled',
    [
      ['AppShell', 0, 0, 100, 100],
      ['NavRail', 0, 0, 14, 100],
      ['LanguagePicker', 22, 18, 40, 20],
      ['StudyPurposeField', 22, 42, 40, 16],
      ['Button', 22, 64, 14, 7],
    ],
  ],
  [
    'Settings',
    'Corrections',
    'Turned off',
    [
      ['AppShell', 0, 0, 100, 100],
      ['NavRail', 0, 0, 14, 100],
      ['Toggle', 22, 22, 10, 5],
      ['Banner', 22, 32, 56, 8],
      ['Button', 22, 64, 14, 7],
    ],
  ],
].map(([domain, screen, variant, boxes], i) => ({ id: `s${i}`, domain, screen, variant, boxes }))
const HUE = {
  AppShell: 0,
  NavRail: 250,
  EmptyState: 200,
  Button: 335,
  CourseCard: 150,
  LevelChip: 40,
  LanguagePicker: 280,
  StudyPurposeField: 180,
  BoardRail: 230,
  DailyNotesPanel: 100,
  ItemNotesEditor: 60,
  Annotation: 20,
  RuleCard: 310,
  Banner: 85,
  Toggle: 160,
}
const draw = (boxes, w = 1280, h = 800) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#fbfbfc"/>${boxes
    .filter(([n]) => n !== 'AppShell')
    .map(
      ([n, x, y, bw, bh]) =>
        `<rect x="${(x * w) / 100}" y="${(y * h) / 100}" width="${(bw * w) / 100}" height="${(bh * h) / 100}" rx="10" fill="hsl(${HUE[n] ?? 0} 60% ${n === 'Button' ? 62 : 94}%)" stroke="hsl(${HUE[n] ?? 0} 35% 78%)"/>` +
        (bw > 12
          ? `<rect x="${(x * w) / 100 + 14}" y="${(y * h) / 100 + 14}" width="${Math.min((bw * w) / 100 - 28, 150)}" height="9" rx="4" fill="hsl(${HUE[n] ?? 0} 25% 55%)" opacity=".7"/><rect x="${(x * w) / 100 + 14}" y="${(y * h) / 100 + 32}" width="${Math.min((bw * w) / 100 - 28, 230)}" height="6" rx="3" fill="hsl(${HUE[n] ?? 0} 15% 70%)" opacity=".6"/>`
          : ''),
    )
    .join('')}</svg>`
const PARTS = Object.keys(HUE).map((name) => ({
  name,
  file: `apps/rumanna/components/${name === 'AppShell' ? 'layout/' : ''}${name}.tsx`,
  kind: name === 'AppShell' ? 'layout' : 'component',
}))
const baseline = {
  head: 'c0ffee1',
  sha: 'c0ffee1',
  at: new Date(now - 3600e3).toISOString(),
  source: 'storybook',
  summary:
    "The design system of rumanna: 15 components in four layers, their states in stories, and the app's three domains as a storyline.",
  impact: { changed: PARTS, affected: [] },
  shots: [
    ...PARTS.filter((x) => x.name !== 'AppShell').map((x) => ({
      name: `${x.name} · Default`,
      lens: 'changed',
      part: x.name,
      viewport: 'laptop',
      width: 1280,
      note: 'As most learners see it',
      after: `part-${x.name}.png`,
    })),
    ...SCREENS.map((sc) => ({
      name: `${sc.domain} · ${sc.screen} · ${sc.variant}`,
      lens: 'affected',
      domain: sc.domain,
      screen: sc.screen,
      variant: sc.variant,
      viewport: 'laptop',
      width: 1280,
      note: 'What a learner does here',
      after: `board-${sc.id}.png`,
      thumb: `board-${sc.id}.png`,
      book: sc.domain === 'Settings' ? 'buffehgi' : 'rumanna',
      story: sc.id,
      height: 800,
      marks: sc.boxes.map(([part, x, y, w, h]) => ({ x, y, w, h, part })),
    })),
  ],
}
const prSet = {
  head: 'abc1234',
  sha: 'abc1234',
  at: new Date(now - 600e3).toISOString(),
  source: 'storybook',
  summary: 'Levels show as chips instead of plain text, on the course card and wherever a rule is explained.',
  impact: {
    changed: [PARTS.find((x) => x.name === 'LevelChip'), PARTS.find((x) => x.name === 'CourseCard')],
    affected: [
      {
        name: 'RuleCard',
        file: 'apps/rumanna/components/RuleCard.tsx',
        kind: 'component',
        via: ['LevelChip'],
        depth: 1,
      },
      {
        name: 'CoursesPage',
        file: 'apps/rumanna/app/(app)/courses/page.tsx',
        kind: 'screen',
        via: ['CourseCard', 'LevelChip'],
        depth: 2,
      },
      {
        name: 'AppShell',
        file: 'apps/rumanna/components/layout/AppShell.tsx',
        kind: 'layout',
        via: ['CourseCard'],
        depth: 3,
      },
    ],
  },
  shots: [
    {
      name: 'LevelChip · B2',
      lens: 'changed',
      part: 'LevelChip',
      viewport: 'laptop',
      width: 1280,
      note: 'A chip, where it was plain text',
      before: 'part-LevelChip.png',
      after: 'part-LevelChip.png',
      marks: [{ x: 20, y: 30, w: 60, h: 40, part: 'LevelChip', label: 'now a chip, tinted by level', side: 'after' }],
    },
    {
      name: 'CourseCard · Default',
      lens: 'changed',
      part: 'CourseCard',
      viewport: 'laptop',
      width: 1280,
      before: 'part-CourseCard.png',
      after: 'part-CourseCard.png',
    },
    {
      name: 'Courses · Your courses',
      lens: 'affected',
      part: 'CoursesPage',
      viewport: 'laptop',
      width: 1280,
      note: 'The chips sit under each title',
      before: 'board-s1.png',
      after: 'board-s1.png',
      marks: SCREENS[1].boxes
        .filter(([n]) => n === 'LevelChip' || n === 'CourseCard')
        .map(([part, x, y, w, h]) => ({
          x,
          y,
          w,
          h,
          part,
          label: part === 'LevelChip' ? 'chip instead of text' : 'room made for the chip',
          side: 'after',
        })),
    },
  ],
}
const vTask = undefined
const prView = {
  id: 'ylkhayat/elbuffeh#21',
  repo: 'ylkhayat/elbuffeh',
  number: 21,
  title: 'feat(rumanna): courses, fast fitted corrections and learner choices',
  url: 'https://github.com/ylkhayat/elbuffeh/pull/21',
  author: 'ylkhayat',
  mine: true,
  draft: false,
  headSha: 'abc1234',
  mode: 'auto',
  ui: {
    is: true,
    why: '14 files people see: CourseCard.tsx, LevelChip.tsx, page.tsx…',
    files: [],
    head: 'abc1234',
    at: new Date().toISOString(),
  },
  wanted: true,
  task: vTask,
  tickets: ['ELBU-3'],
}
// MOCK_LIST=n: a busy day for timing the lists (switching items): n PRs and n tickets over the event stream, each
// with a feed of MOCK_FEED entries (default 300, in runs of MOCK_RUN: 50) that answers after MOCK_FEED_MS (default 60)
// MOCK_ORGS=1: the list's PRs are spread over four repositories of two organizations (the picker's groups)
const repoOf = (i) =>
  process.env.MOCK_ORGS ? ['acme/app', 'acme/api', 'globex/site', 'globex/billing-service'][i % 4] : 'acme/app'
const LIST = Number(process.env.MOCK_LIST) || 0,
  FEED = Number(process.env.MOCK_FEED) || 300,
  RUN = Number(process.env.MOCK_RUN) || 50,
  FEED_MS = Number(process.env.MOCK_FEED_MS ?? 60)
const words =
  'the agent read the diff and checked how billing handles a paused seat before it changes the proration path'.split(
    ' ',
  )
const say = (i, n) => Array.from({ length: n }, (_, j) => words[(i * 7 + j) % words.length]).join(' ')
const feedOf = (seed) =>
  Array.from({ length: FEED }, (_, i) => {
    const at = new Date(now - (FEED - i) * 20e3).toISOString()
    if (i % RUN === 0) return { at, kind: 'section', text: i ? 'Revise' : 'Review' }
    if (i % RUN === RUN - 1)
      return {
        at,
        kind: 'result',
        text: `## Done\n\n- ${say(i, 9)}\n- ${say(i + 1, 11)}\n\n\`\`\`ts\nconst x = ${i}\n\`\`\``,
        costUsd: i / 100,
      }
    if (i % 5 === 0)
      return {
        at,
        kind: 'text',
        text: `**${say(i, 4)}**: ${say(i + 2, 24)}. See \`server/billing.ts\` and [the ticket](https://linear.app/x/issue/AC-${i}).`,
      }
    return {
      at,
      kind: 'tool',
      tool: ['Bash', 'Read', 'Grep', 'Edit'][i % 4],
      text: i % 4 === 0 ? `git log --oneline -n ${i} -- server/billing.ts` : `server/${say(i, 1)}/${say(i + 3, 1)}.ts`,
    }
  })
const STATUSES = ['ready', 'in-review', 'new', 'preparing', 'reviewed', 'new', 'no-checkout']
const listPrs = Array.from({ length: LIST }, (_, i) => {
  const mine = i % 4 === 3,
    status = mine ? ['new', 'ci-failed', 'new', 'approved'][(i >> 2) % 4] : STATUSES[i % STATUSES.length]
  return {
    id: `${repoOf(i)}#${100 + i}`,
    repo: repoOf(i),
    number: 100 + i,
    title: `${['feat', 'fix', 'chore'][i % 3]}(billing): ${say(i, 6 + (i % 5))}`,
    url: `https://github.com/acme/app/pull/${100 + i}`,
    author: { login: `dev${i % 6}`, avatar: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' },
    draft: false,
    base: 'main',
    head: `b${i}`,
    headSha: `sha${i}`,
    additions: 10 + i * 3,
    deletions: i,
    changedFiles: 1 + (i % 9),
    createdAt: new Date(now - i * 3600e3).toISOString(),
    updatedAt: new Date(now - i * 600e3).toISOString(),
    firstSeenAt: new Date(now - i * 3600e3).toISOString(),
    ...(i === 1 && { replanning: '2 new comments from the reviewer' }),
    requested: !mine,
    mine,
    ...(mine && {
      unresolved: [3, 0, 2, 0][(i >> 2) % 4],
      awaiting: [2, 0, 2, 0][(i >> 2) % 4],
      verdicts: [[], [], [{ who: 'dev2', state: 'CHANGES_REQUESTED' }], [{ who: 'dev1', state: 'APPROVED' }]][
        (i >> 2) % 4
      ],
    }),
    closed: false,
    dismissed: false,
    hasBody: false,
    background: 0,
    repoPath: '/code/app',
    status,
    missing: [],
    linked: [],
    ...(status === 'ci-failed' && { ci: { sha: `sha${i}`, state: 'failure', failing: ['test (unit)', 'lint'] } }),
    flow: { state: mine ? 'feedback' : 'to-review', step: 0, why: 'Requested from you', next: 'run', also: [] },
  }
})
if (listPrs[2])
  listPrs[2].flow = {
    state: 'asks',
    step: 2,
    why: 'Its review stopped on a decision only you can make.',
    next: 'answer',
    also: ['run'],
  }
// your three PRs #103, #107 and #111 stand on each other as one stack (bottom to top)
// the threads that wait on you, with their place (path, line: newer servers; MOCK_FLAT=1: an older server's, without)
{
  const places = [
    ['server/billing/invoice.ts', 42],
    ['server/billing/invoice.ts', 88],
    ['server/seats.ts', 17],
    ['web/members/MemberRow.tsx', 9],
    [undefined, undefined],
  ]
  for (const p of listPrs)
    if (p.mine) {
      const n = 2 + (p.number % 4)
      p.unresolved = Math.max(p.unresolved ?? 0, n)
      p.awaiting = n
      p.waitingRefs = places.slice(0, n).map(([path, line], i) => ({
        id: `c${p.number}-${i}`,
        db: 9000 + p.number * 10 + i,
        ...(path && { thread: 8000 + p.number * 10 + i }),
        ...(path && !process.env.MOCK_FLAT && { path, line }),
        ...(!process.env.MOCK_FLAT && {
          said: [
            'Why not reuse the proration helper here instead of a new rule?',
            'This rounds twice for a paused seat.',
            'Should the guard also cover meeting_done?',
            'The label reads oddly when the seat is paused.',
            'Can you add a test for the pause date?',
          ][i],
        }),
      }))
    }
}
const mockDomain = {
  headSha: 'sha7',
  at: new Date(now - 3600e3).toISOString(),
  costUsd: 0.03,
  headline: 'An admin can pause a member instead of removing them',
  outcome: "Teams stop losing a member's history to save money; fewer support tickets about lost drafts",
  contexts: [
    { name: 'Seats', meaning: 'Who takes a seat in a team, and its state', touched: true },
    { name: 'Billing', meaning: 'What a team pays each cycle', touched: true },
    { name: 'Members', meaning: 'The people of a team and what they made', touched: true },
    { name: 'Plans', meaning: 'What a team bought', touched: false },
  ],
  entities: [
    { name: 'Seat', context: 'Seats', change: 'changed', meaning: 'A place in the team, now with a paused state' },
    { name: 'Pause', context: 'Seats', change: 'added', meaning: 'When and by whom a seat was paused' },
    { name: 'Invoice', context: 'Billing', change: 'changed', meaning: 'Counts active seats only' },
    { name: 'Proration', context: 'Billing', change: 'changed', meaning: 'Charges the days left when a seat resumes' },
    {
      name: 'Member',
      context: 'Members',
      change: 'changed',
      meaning: 'Signed out while paused, keeps drafts and history',
    },
    { name: 'Session', context: 'Members', change: 'changed', meaning: 'Ended on pause' },
  ],
  rules: [
    { rule: 'A paused seat is not billed from the next cycle', change: 'added' },
    { rule: 'Proration rounds after summing, to the cent', change: 'changed' },
    { rule: 'A paused owner is refused', change: 'added' },
    { rule: 'A member of a paused seat cannot sign in', change: 'added' },
    {
      rule: "A seat's 'can't prepare / nothing to add' answer is accepted, so the admin is not asked twice",
      change: 'added',
    },
    { rule: 'A seat paused twice keeps its first pause date', change: 'changed' },
    { rule: 'Teams on a trial are never charged, paused or not', change: 'same' },
    { rule: 'Every admin action is logged with its time', change: 'added' },
    { rule: 'Refunds are never automatic: an admin decides', change: 'changed' },
    { rule: 'A cycle that ends on a Sunday closes the Monday morning', change: 'same' },
  ],
  journey: [
    { actor: 'Admin', step: 'Opens the members table', change: 'same' },
    { actor: 'Admin', step: 'Pauses a member', change: 'added' },
    { actor: 'Member', step: 'Is signed out', change: 'added' },
    { actor: 'Billing', step: 'Skips the seat next cycle', change: 'added' },
  ],
  events: [
    { name: 'Seat paused', when: 'An admin pauses a member' },
    { name: 'Seat resumed', when: 'An admin resumes them' },
  ],
  screens: [],
  glossary: [],
  questions: [],
}
// #107: its review asked for changes; 12 threads on 4 files in every state (MOCK_FEW=1: one; MOCK_MANY=1: 24)
{
  const p = listPrs.find((x) => x.number === 107)
  if (p) {
    const ago = (m) => new Date(now - m * 60e3).toISOString(),
      me = p.author.login
    const T = (i, path, line, by, said, o = {}) => ({
      thread: 8700 + i,
      url: `https://github.com/acme/app/pull/107#discussion_r${8700 + i}`,
      path,
      line,
      ...(o.start && { start: o.start }),
      resolved: !!o.resolved,
      ...(o.outdated && { outdated: true }),
      ...(o.plus && { plus: o.plus }),
      by,
      at: ago(600 - i * 20),
      said,
      hunk:
        o.hunk ??
        `   const seat = seats.find((s) => s.id === id)\n-  if (seat.paused) return 0\n+  if (seat.paused && !seat.billable) return 0\n+  return prorate(seat, days)`,
      talk: [
        { by, at: ago(600 - i * 20) },
        ...(o.talk ?? []).map(([who, m]) => ({
          by: who === 'me' ? me : who,
          at: ago(m),
          ...(who === 'me' && { mine: true }),
        })),
      ],
    })
    const all = [
      T(
        0,
        'server/billing/invoice.ts',
        48,
        'dev2',
        'MEDIUM Separate from the missing-history bug: asked = left0 once at the top of the loop, so a pause that ends mid-cycle is counted twice. The proration should read the pause window instead.',
        {
          start: 42,
          plus: ['dev1', 'dev3'],
          talk: [
            ['me', 300],
            ['dev2', 90],
          ],
        },
      ),
      T(
        1,
        'server/billing/invoice.ts',
        88,
        'dev2',
        'Round after summing, not per line: cents drift on long invoices.\n```suggestion\nconst total = round(lines.reduce(add, 0))\n```',
        {
          plus: ['dev3'],
          talk: [
            ['me', 300],
            ['dev2', 120],
          ],
        },
      ),
      T(
        2,
        'server/billing/invoice.ts',
        120,
        'dev1',
        'LOW Small follow-on: name this rate, a bare 0.5 says nothing about the half-month rule.',
      ),
      T(3, 'server/seats.ts', 17, 'dev2', 'Paused seats should still count toward the plan minimum.', {
        start: 12,
        plus: ['dev1', 'dev3', 'dev4', 'dev5'],
      }),
      T(4, 'server/seats.ts', 33, 'dev1', 'Why not reuse the proration helper here?', { talk: [['me', 200]] }),
      T(5, 'server/seats.ts', 61, 'dev2', 'This guard is never reached after the early return.', {
        resolved: true,
        talk: [['me', 400]],
      }),
      T(6, 'web/members/MemberRow.tsx', 9, 'dev1', 'The paused badge needs a tooltip saying until when.'),
      T(7, 'web/members/MemberRow.tsx', 40, 'dev2', 'Use the kit Badge, not a span with classes.', { outdated: true }),
      T(8, 'server/billing/invoice.test.ts', 12, 'dev2', 'Add a case for a seat paused mid-cycle.'),
      T(9, 'server/billing/invoice.test.ts', 30, 'dev1', 'This test name says nothing about the paused case.', {
        resolved: true,
      }),
      T(10, 'server/seats.ts', 75, 'dev2', 'Log when a pause ends by itself, support asks about it.'),
      T(11, 'server/billing/invoice.ts', 140, 'dev1', 'nit: typo in the comment, `prorration`.', {
        talk: [['me', 500]],
      }),
    ]
    const many = Array.from({ length: 24 }, (_, i) => ({
      ...all[i % 12],
      thread: 8800 + i,
      url: `https://github.com/acme/app/pull/107#discussion_r${8800 + i}`,
      line: (all[i % 12].line ?? 1) + Math.floor(i / 12) * 3,
    }))
    p.threads = process.env.MOCK_FEW ? all.slice(0, 1) : process.env.MOCK_MANY ? many : all
    p.avatars = Object.fromEntries(
      ['dev1', 'dev2', 'dev3', 'dev4', 'dev5'].map((d) => [d, `https://github.com/identicons/${d}.png`]),
    )
    p.verdicts = [
      { who: 'dev2', state: 'CHANGES_REQUESTED' },
      { who: 'dev1', state: 'COMMENTED' },
    ]
    p.replied = {
      8700: { state: 'draft', at: ago(30), body: 'Kept the skip in `seats.ts` only; `invoice.ts` now asks it.' },
      8703: { state: 'draft', at: ago(28), body: 'Paused seats now count toward the minimum, with a test.' },
      8710: { state: 'posted', at: ago(20), body: 'Logged, with the date it ended.' },
    }
    p.fixWaiting = true
    p.unresolved = p.threads.filter((t) => !t.resolved).length
  }
}
{
  const st = listPrs.filter((p) => p.mine).slice(0, 3)
  const refs = st.map((p, i) => ({
    repo: p.repo,
    number: p.number,
    title: p.title,
    url: p.url,
    head: p.head,
    base: i ? st[i - 1].head : 'main',
    author: 'me',
    draft: false,
  }))
  st.forEach((p, i) => {
    p.stack = refs
    p.base = refs[i].base
  })
}
const listTickets = Array.from({ length: LIST }, (_, i) => ({
  id: `AC-${200 + i}`,
  title: `${say(i + 3, 5 + (i % 6))}`,
  url: `https://linear.app/acme/issue/AC-${200 + i}`,
  description: say(i, 40),
  state: 'Todo',
  stateType: 'unstarted',
  priority: 1 + (i % 4),
  labels: [],
  team: 'AC',
  branch: `ac-${200 + i}`,
  updatedAt: new Date(now - i * 600e3).toISOString(),
  createdAt: new Date(now - i * 3600e3).toISOString(),
  agentWaiting: false,
  prs: [],
  closedPrs: [],
  bucket: ['needs-you', 'tend', 'in-progress', 'todo', 'todo'][i % 5],
  repo: 'acme/app',
  busy: false,
  env: { env: 'unknown', source: 'none', detail: '' },
  linked: [],
  background: 0,
}))
// two explained PRs (#100 and #108) so the phone's Read tab has something in it (MOCK_NOREAD=1: none)
if (!process.env.MOCK_NOREAD)
  for (const p of listPrs)
    if (p.number === 100 || p.number === 108)
      p.explain = { state: 'done', headSha: p.headSha, endedAt: new Date(now - 1800e3).toISOString() }
// MOCK_TEAMS=1: tickets over two teams and two repositories, one with a very long title (the phone's chips)
if (process.env.MOCK_TEAMS)
  listTickets.forEach((t, i) => {
    if (i % 3 === 2) Object.assign(t, { team: 'BIL', repo: 'acme/api' })
    if (i === 4)
      t.title =
        'Make the proration path read the paused seat date before it changes the invoice and the reminder emails sent to every member of every team on a leave'.repeat(
          2,
        )
  })
// two tickets with a run, so the page's other states can be looked at: AC-202 at work, AC-207 failed
const mockRun = (id, more) => ({
  id: `run-${id}`,
  ids: [id],
  repo: 'acme/app',
  sessionId: `mock-${id}`,
  queuedAt: new Date(now - 900e3).toISOString(),
  startedAt: new Date(now - 840e3).toISOString(),
  phases: {},
  outcomes: {},
  ...more,
})
for (const t of listTickets) {
  // the list's words and the page's agree: a ticket that "needs you" was asked on Linear, and one that "needs fixing" has a PR with open threads
  if (t.bucket === 'needs-you')
    Object.assign(t, {
      agentWaiting: true,
      lastComment: {
        at: new Date(now - 1800e3).toISOString(),
        author: 'agent',
        body: 'Should a paused seat keep its add-ons?',
      },
    })
  if (t.bucket === 'tend') {
    const pr = {
      repo: 'acme/app',
      number: 300 + Number(t.id.slice(3)) - 200,
      title: t.title,
      url: `https://github.com/acme/app/pull/${300 + Number(t.id.slice(3)) - 200}`,
      state: 'OPEN',
      merged: false,
      draft: false,
      ci: 'success',
      openThreads: 2,
      actionable: true,
      base: 'main',
      head: t.branch,
    }
    Object.assign(t, { state: 'In Review', stateType: 'started', prs: [pr], pr })
  }
  if (t.id === 'AC-202')
    Object.assign(t, {
      busy: true,
      state: 'In Progress',
      run: mockRun(t.id, { state: 'running', phase: 'implementing' }),
    })
  if (t.id === 'AC-207')
    Object.assign(t, {
      state: 'In Progress',
      run: mockRun(t.id, {
        state: 'failed',
        phase: 'checking',
        endedAt: new Date(now - 300e3).toISOString(),
        error: 'pnpm test failed: 2 tests in server/billing.test.ts',
        outcomes: { [t.id]: { outcome: 'failed', note: 'pnpm test failed: 2 tests in server/billing.test.ts' } },
      }),
    })
}
// MOCK_LIVE: the running PRs' runs. starting: it began a moment ago and has said nothing yet; talking: its newest line
// is something it said, a few seconds ago, and it works on
const LIVE = process.env.MOCK_LIVE
// without MOCK_LIVE: #104 is reviewed with findings (2 blocking), #110 is being reviewed, #106 has a very long title
{
  const r = listPrs.find((x) => x.number === 104),
    b = listPrs.find((x) => x.number === 110),
    l = listPrs.find((x) => x.number === 106)
  if (r) r.flow = { ...r.flow, state: 'to-review', next: 'post', why: 'Reviewed: your call' }
  if (r)
    r.crit = {
      live: true,
      finishes: 1,
      known: true,
      findings: 14,
      open: 14,
      blocking: 2,
      aiComments: 14,
      myComments: 0,
      unresolved: 14,
    }
  if (b && !LIVE)
    b.job = {
      kind: 'review',
      state: 'running',
      headSha: b.headSha,
      sessionId: 'mock-session-1',
      startedAt: new Date(now - 240e3).toISOString(),
    }
  if (l)
    l.title =
      'feat(billing): make the proration path read the paused seat date before it changes the invoice and the reminder emails sent to every member of every team on a leave'
}
if (LIVE)
  for (const p of listPrs)
    if (p.status === 'preparing')
      p.job = {
        kind: 'review',
        state: 'running',
        headSha: p.headSha,
        sessionId: 'mock-session-1',
        startedAt: new Date(LIVE === 'starting' ? Date.now() : now - 600e3).toISOString(),
      }
// your words to an agent, and its canned answer a moment later (naming two paths, so the Board puts it on their area):
// kept per feed, added to what the feed reads, and said to every open page as the server does (an 'activity' line)

// MOCK_LONG=1: #107 has a long history, as a real PR of a few days does (~40 exchanges: runs, your words, its answers,
// pushes, the checks), its /next says the server takes words said on the Board (board: 1), and a message sent from the
// Board is answered with what the agent drew: a focus, a kept box inside a folder, a box for now with a note, a link;
// the next one takes the box for now away (shared/board.ts)
const LONG_PR = 'acme/app#107'
let longGo // #107's Go, once pressed: its steps as they run
const longFeed = () => {
  const out = [],
    start = now - 8 * day
  let m = 0
  const at = () => new Date(start + (m += 37) * 60e3).toISOString()
  const run = (label, result, cost) => {
    out.push({ at: at(), kind: 'section', text: label })
    out.push({ at: at(), kind: 'tool', tool: 'Bash', text: 'git status' })
    out.push({ at: at(), kind: 'result', text: result, costUsd: cost })
  }
  const talk = (you, reply, cost, pin) => {
    out.push({ at: at(), kind: 'section', text: 'Your reply' })
    out.push({ at: at(), kind: 'you', text: you })
    out.push({ at: at(), kind: 'tool', tool: 'Read', text: 'server/billing/invoice.ts' })
    out.push({
      at: at(),
      kind: 'result',
      text: reply,
      costUsd: cost,
      ...(pin && { board: [{ op: 'focus', at: pin }] }),
    })
  }
  const ev = (text) => out.push({ at: at(), kind: 'event', text })
  let c = 0.1
  const k = () => (c = Math.round((c + 0.19) * 100) / 100)
  run(
    'Revise',
    'I read the 18 review threads: 12 ask for changes in `server/billing/invoice.ts`, 6 are questions.',
    k(),
  )
  ev('dev2 left 18 comments on the review')
  talk(
    'Which of them matter most?',
    'The proration ones: `server/billing/invoice.ts` charges a paused seat for the rest of the cycle.',
    k(),
  )
  talk(
    'Fix those first.',
    'The proration rule is fixed in `server/billing/invoice.ts` and tested in `server/billing/invoice.test.ts`.',
    k(),
    'solution/process/1',
  )
  talk('Is the invoice step right?', 'Yes.', k(), 'solution/process/3')
  for (let d = 0; d < 36; d++) talk('Check the invoice step again', 'Same as before.', k(), 'solution/process/3')
  run('Smart publish', 'Smart publish: pushed 5 fixes and posted 5 replies.', k())
  ev('CI failed: 1 test failing (test (unit))')
  talk(
    'Why is CI red?',
    'CI is still red on the current PR head: `test (unit)` expects the old rounding in `server/billing/invoice.test.ts`.',
    k(),
  )
  talk(
    'You chose: Fix the test, publish, then refresh the PR body',
    'The test now expects the new rounding; `test (unit)` passes here.',
    k(),
  )
  run('Smart publish', 'Smart publish: pushed 1 fix.', k())
  ev('CI passed on the head commit')
  for (let d = 0; d < 6; d++)
    talk(d % 2 ? 'Anything new?' : 'Still waiting on dev2?', 'Nothing has changed since my last answer.', k())
  ev('main moved: 4 commits')
  run('Smart rebase', 'Smart rebase: rebased and pushed 6001', k())
  talk('Did the rebase touch seats?', "No: `server/seats.ts` is as it was; only `package.json` took main's bump.", k())
  ev('dev2 left 3 new comments')
  talk(
    'What do the new comments want?',
    'Two want the `meeting_done` guard in `server/seats.ts`; one asks about `web/members/MemberRow.tsx`.',
    k(),
  )
  talk('Add the guard.', 'The meeting_done guard you chose is built, tested and committed.', k())
  talk('How many evals should the suite run?', 'Should the eval suite run 40 or 80 cases?', k())
  talk('40 is enough.', 'The eval is drafted with 40 cases in `server/billing/invoice.test.ts`.', k())
  run('Smart publish', 'Smart publish: pushed 2 fixes and posted 3 replies.', k())
  ev('CI failed: 1 check failing (lint)')
  talk('Lint again?', 'Lint fails on an unused import in `web/members/MemberRow.tsx`.', k())
  talk('Fix it.', 'Fixed and committed; lint passes here.', k())
  for (let d = 0; d < 3; d++) talk('Anything new?', 'Nothing has changed since my last answer.', k())
  talk(
    'Summarise where it stands.',
    'Two threads wait on dev2; CI is red on lint until the fix is pushed. Everything else is answered.',
    k(),
  )
  return out
}
const LONG_ON = !!process.env.MOCK_LONG
// MOCK_LONG: ticket AC-201 talks as a real one does: "Go ahead with:" lists, ids in the words, its PR (#301) named
const LONG_TICKET = 'AC-201'
const ticketLongFeed = () => {
  const out = [],
    start = now - day
  let m = 0
  const at = () => new Date(start + (m += 41) * 60e3).toISOString()
  const talk = (you, reply, cost, pin) => {
    out.push({ at: at(), kind: 'section', text: 'Your reply' })
    out.push({ at: at(), kind: 'you', text: you })
    out.push({ at: at(), kind: 'tool', tool: 'Bash', text: 'gh pr view 301' })
    out.push({ at: at(), kind: 'result', text: reply, costUsd: cost })
  }
  talk(
    "Go ahead with:\n- Post the rewritten ship reply in Martin's SEC-415 thread\n- Mark 301 ready for review so CI runs\n- Leave AC-201 in progress",
    "Posted the reply in Martin's SEC-415 thread and marked #301 ready for review.",
    0.31,
  )
  talk('Is AC-201 still in progress?', 'AC-201 stays In Progress until #301 merges.', 0.08)
  talk(
    'You chose: keep the endpoint change in this PR',
    'Kept: #301 holds only the endpoint changes for server/api/meetings.ts.',
    0.12,
  )
  talk(
    'Go ahead with: - Rebase #301 on main - Rerun the lint job',
    'Rebased #301 on main and the lint job is green again.',
    0.22,
  )
  talk(
    "Why didn't you move it to Done?",
    "I didn't move AC-201: it waits for review on #301, and DA-869 owns the release note.",
    0.05,
  )
  talk(
    "Go ahead with:\n- Post the rewritten ship reply in Martin's SEC-415 thread\n- Mark 301 ready for review so CI runs",
    "Did two of three:\n\n- Posted the rewritten ship reply in Martin's SEC-415 thread, linking the new endpoint and the migration note\n- Marked #301 ready for review; CI started on the head commit (nx run lint, nx run test)\n- Left AC-201 In Progress: it moves when #301 merges\n\nWaiting for nx run test to finish before I answer the two open threads on `server/api/meetings.ts`. The second thread asks whether the old endpoint stays for one release; I would keep it and say so in the reply, then remove it with DA-869.\n\nNothing else is waiting on you.",
    0.1,
  )
  return out
}
let drew = 0
// the owner's answer shape (r28): a lead naming a thread by file and line, three bold-led paragraphs, a lead-in and a list,
// and no drawing: the page derives its tour (src/next/work/tour.ts)
const PLAIN_TOUR =
  "The core problem is that the proration reads `asked = left0` once and reuses it for the whole cycle. It's in the first review thread (`invoice.ts:48`).\n\n**What the PR is for.** Admins can pause a seat instead of removing the member, so the team keeps its data and stops paying for it.\n\n**How it's meant to work.** `server/seats.ts` marks the seat paused; the proration in `server/billing/invoice.ts` then skips it from the next cycle on.\n\n**What's broken.** `asked = left0` is set once at the top of the loop, so a pause that ends mid-cycle is counted twice.\n\nAs a result:\n- the invoice total drifts by a cent on long invoices\n- `test (unit)` in `invoice.test.ts` still expects the old rounding"
// the server's Board version: 2 takes `tour: true` and answers with a tour; MOCK_BOARD=1 plays an older server (the page
// then sends only its keys, and tours the plain answer itself)
const BOARD_V = Number(process.env.MOCK_BOARD ?? 2)
// the agent's own tour (board 2), crossing depth: the whole work, a rule two levels down, a review thread, the outcome
const AGENT_TOUR = (keys) => [
  {
    at: 'work',
    title: 'The whole change',
    look: 'out',
    say: 'Pausing a seat keeps the member and their data, and stops the charge from the next cycle.',
  },
  {
    at: keys.find((k) => /^solution\/process\/\d+$/.test(k)) ?? 'solution',
    title: 'Where it counts twice',
    look: 'in',
    say: 'Here the proration reads `asked = left0` once per loop, so a pause that ends mid-cycle is billed twice.',
  },
  {
    at: keys.find((k) => k.startsWith('thread:')) ?? 'work',
    title: 'The review says so too',
    say: 'The first review thread asks for the same fix: read the seat state per line, not once.',
  },
  {
    at: keys.find((k) => /^outcome$/.test(k)) ?? keys.find((k) => k.startsWith('outcome')) ?? 'work',
    title: 'What it gives',
    look: 'out',
    say: 'Fixed, an admin can pause and resume a seat without a cent of drift.',
  },
]
// a tour that crosses lenses (ask with "lens"): a step in Technical (Process), one in Business (Journey; a rule), then boxes that are
// open already or have nothing to open (the Problem, the Outcome), so the pointer must switch the lens and never click for nothing
const LENS_TOUR = [
  {
    at: 'problem',
    title: 'The problem',
    look: 'out',
    say: 'Admins removed members to stop paying, and the member lost drafts and history.',
  },
  {
    at: 'solution/process/1',
    title: 'How it works',
    look: 'in',
    say: 'Technically, the seat is marked paused with a `pausedAt` time and the member is signed out.',
  },
  {
    at: 'solution/journey',
    title: 'What an admin does',
    look: 'in',
    say: 'In business terms: the admin pauses a member, the member is signed out, billing skips the seat.',
  },
  {
    at: 'outcome',
    title: 'What it gives',
    look: 'out',
    say: 'An admin can pause and resume a seat without losing anything.',
  },
]
const boardReply = (keys, text = '', tour = false) => {
  const has = (k) => keys.includes(k)
  if (tour && /lens/i.test(text))
    return {
      text: 'It reads one way as a design and another as a flow: the pause is a state on the seat, and for the admin it is one click.',
      tour: LENS_TOUR,
    }
  if (tour && /how|why|explain|walk/i.test(text))
    return {
      text: 'Pausing a seat keeps the member and stops the charge; the proration reads `asked = left0` once per loop, so a pause ending mid-cycle is billed twice. The first review thread asks for the same fix.',
      tour: AGENT_TOUR(keys),
    }
  if (/problem|wrong|broken/i.test(text)) return { text: PLAIN_TOUR }
  drew++
  if (drew % 2 === 1)
    return {
      text: 'The paused seat is skipped in `server/billing/invoice.ts`: the proration rule reads the pause date first, and `test (unit)` checks it.',
      board: [
        { op: 'focus', at: has('server/billing/invoice.ts') ? 'server/billing/invoice.ts' : 'change' },
        {
          op: 'box',
          id: 'rule',
          in: has('server/billing') ? 'server/billing' : 'change',
          title: 'Proration rule',
          text: 'Reads the pause date before it charges',
          keep: true,
        },
        {
          op: 'box',
          id: 'why-red',
          in: has('server/billing') ? 'server/billing' : 'change',
          title: 'Why it was red',
          text: 'The test expected the old rounding',
        },
        { op: 'note', at: 'why-red', text: 'Fixed in invoice.test.ts' },
        { op: 'link', from: 'rule', to: 'why-red', label: 'tested by' },
      ],
    }
  return {
    text: 'That settles it: the rule stays as drawn, and the red check is behind us.',
    board: [
      { op: 'remove', id: 'why-red' },
      { op: 'focus', at: 'rule' },
    ],
  }
}
const saidTo = new Map()
const feedKeyOf = (path) => {
  const d = decodeURIComponent(path)
  const t = /^\/exec\/tickets\/([^/]+)\//.exec(d)
  return t ? `ticket:${t[1]}` : (/^\/prs\/(.+)\/[a-z]+$/.exec(d)?.[1] ?? d)
}
const sayTo_ = (key, a) => {
  saidTo.set(key, [...(saidTo.get(key) ?? []), a])
  for (const r of pages) r.write(`event: activity\ndata: ${JSON.stringify({ id: key, a })}\n\n`)
}
const feedJson = (res, seed) =>
  setTimeout(
    () =>
      json(res, [
        ...(LONG_ON && decodeURIComponent(seed).includes(LONG_PR)
          ? longFeed()
          : LONG_ON && decodeURIComponent(seed).includes(`/${LONG_TICKET}/`)
            ? ticketLongFeed()
            : feedOf(seed)),
        ...(saidTo.get(feedKeyOf(seed)) ?? []),
        ...(seed.includes('AC-207')
          ? [
              {
                at: new Date(now - 300e3).toISOString(),
                kind: 'error',
                text: 'pnpm test failed: 2 tests in server/billing.test.ts',
              },
            ]
          : []),
        ...(LIVE === 'talking'
          ? [
              {
                at: new Date(Date.now() - 4000).toISOString(),
                kind: 'text',
                text: 'Reading how the proration path handles a paused seat next.',
              },
            ]
          : []),
      ]),
    FEED_MS,
  )
const explained = new Set()
const explainPosts = [],
  explainAt = new Map() // the starts of Explain (GET /__explain-posts lists them) and when each began
const ago = (m) => new Date(now - m * 60e3).toISOString()
// --- the Intent and Understanding cards, in every state a tile has (by the PR's number, so each can be opened and
// looked at): #100 ready (a quick card, with a question answered) · #101 not written · #102 being written (its first
// words come in over a few seconds) · #103 out of date (a push since) · #104 failed, nothing written · #105 ready, an
// agent's card with the review's findings · #106 being written again (the card it had stays) · #107 failed, the card
// it had stays · #108 ready, with remarks left on its lines and suggestions for the agent · #109 answering a question.
// Writes are kept in memory: Write both / Refresh goes writing → ready in 5s, a remark is saved, a question is answered.
// The answers are what the server gives (discussions.ts viewOf): each brief with its one structured card (server/card.ts).
const { cardOf } = await import('../../server/card.ts')
const agentCards = {
  understanding: {
    status: '3 behaviours change, tests cover 2',
    points: [
      {
        text: 'An admin can pause a member: the seat keeps its data, the member is signed out, and billing skips it from the next cycle.',
        example: 'Mira goes on leave on the 3rd: she is billed this cycle and not the next.',
        file: 'server/seats.ts',
        lines: '17-41',
      },
      {
        text: 'Pausing writes pausedAt on the seat and ends every session of that member.',
        file: 'server/seats.ts',
        lines: '44-60',
      },
      {
        text: 'The invoice counts seats whose pausedAt is empty or after the cycle began.',
        example: 'Paused on day 3 of 30: counted. Paused the cycle before: skipped.',
        file: 'server/billing/invoice.ts',
        lines: '88-104',
      },
      {
        text: 'Resuming clears pausedAt and charges the days left in the cycle, rounded to the cent.',
        file: 'server/billing/prorate.ts',
        lines: '9-27',
      },
    ],
    changed: 'Resume now prorates by days; it charged the whole cycle before.',
    edges: [
      'A team on a trial is not billed, so pausing there changes nothing.',
      'Seats paused before this ships have no pausedAt and stay billed.',
    ],
    flow: {
      actors: ['Admin', 'Seats', 'Billing'],
      now: [
        { from: 0, to: 1, say: 'pauses the seat', mark: 'new', step: 1 },
        { from: 1, to: 1, say: 'ends sessions', mark: 'new', step: 1 },
        { from: 2, to: 1, say: 'reads pausedAt', mark: 'changed', step: 2 },
        { from: 2, to: 2, say: 'skips paused seat', mark: 'new', step: 2 },
        { from: 0, to: 2, say: 'resumes mid-cycle', step: 3 },
        { from: 2, to: 0, say: 'charges days left', mark: 'changed', end: 'prorated to the cent', step: 3 },
      ],
    },
  },
  intent: {
    status: 'Decided; 1 point to watch',
    problem:
      "Admins removed members on leave to stop paying for them, and the member's drafts and history went with the seat (AC-198).",
    chosen: {
      label: 'A paused state on the seat',
      why: 'It keeps everything the member made, and billing only has to skip it.',
    },
    setAside: [
      { label: 'A cheaper read-only seat', why: 'A new price needs finance and a change to the pricing page.' },
      { label: 'Export, then remove', why: 'It loses history and comments, and admins asked for less work.' },
    ],
    watch: ['Whether invoices differ by a cent from the old rounding once resumes are prorated.'],
    sources: ['AC-198', 'the PR description', 'review thread on invoice.ts'],
  },
}
const quick = {
  // a card the quick call wrote: stored as a picture and labelled markdown, read as one card
  understanding: {
    version: 'v1',
    status: 'Pause keeps data, stops billing',
    short:
      "An admin can pause a seat: the member keeps their data, can't sign in, and isn't billed from the next cycle.",
    at: ago(5),
    long: '**Before → after** Removing was the only way to stop paying for a seat; now a seat can be paused.\n**The path** …\n**Check this** Proration when a seat resumes mid-cycle.\n**Edges** A paused owner is refused; trials are left alone.',
    diagram: {
      kind: 'path',
      before: 'Removing a member was the only way to stop paying for their seat',
      after: 'An admin pauses the seat: data kept, no sign-in, not billed from the next cycle',
      steps: [
        {
          label: 'Admin clicks Pause on a member',
          detail: 'The members table gets a Pause action next to Remove.',
          file: 'web/members/MemberRow.tsx',
        },
        {
          label: 'The seat is marked paused',
          detail: 'A pausedAt time on the seat; the member is signed out everywhere.',
          file: 'server/seats.ts',
        },
        {
          label: 'Billing skips paused seats',
          detail: 'The next invoice counts active seats only; resuming prorates the rest of the cycle.',
          file: 'server/billing/invoice.ts',
        },
      ],
    },
  },
  intent: {
    version: 'v1',
    status: 'Decided; 2 questions open',
    short: 'Pause, not a cheaper seat tier.',
    at: ago(5),
    long: '**Problem** …\n**Decision** …\n**Constraints** Billing changes ship behind the seats flag, as agreed in AC-198.',
    diagram: {
      kind: 'fork',
      problem: 'Teams removed members to save money and lost their data and history',
      chosen: {
        label: 'A paused state on the seat',
        why: 'Keeps everything the member made, and billing only has to skip it.',
      },
      setAside: [
        { label: 'A cheaper read-only seat', why: 'A new price needs finance and a pricing page change.' },
        { label: 'Export, then remove', why: 'Loses history and comments; admins asked for less work, not more.' },
      ],
      open: [
        "Does a paused seat count toward the plan's minimum seats?",
        'Should a pause end by itself after 90 days?',
      ],
    },
  },
}
// the picture beside the Board (src/next/work/Pair.tsx) at its extremes: #112 a rich pair (5 ways set aside, 2 questions
// open, 12 steps, 3 edges, a check, limits), #113 a small one (1 way, 2 steps), #114 Intent only, #115 Understanding only
const richCards = {
  intent: {
    status: 'Decided; 2 questions open',
    problem:
      "Admins removed members on leave to stop paying for them, and the member's drafts and history went with the seat (AC-198).",
    chosen: {
      label: 'A paused state on the seat',
      why: 'It keeps everything the member made, and billing only has to skip it.',
    },
    setAside: [
      { label: 'A cheaper read-only seat', why: 'A new price needs finance and a change to the pricing page.' },
      { label: 'Export, then remove', why: 'It loses history and comments, and admins asked for less work.' },
      { label: 'A grace period before removal', why: 'It only delays the loss by 30 days.' },
      { label: 'Archive the whole workspace', why: 'Too coarse: one member on leave freezes the team.' },
      { label: 'Manual refunds by support', why: 'Support cannot keep up, and refunds are slow.' },
    ],
    open: ["Does a paused seat count toward the plan's minimum seats?", 'Should a pause end by itself after 90 days?'],
    within: 'Behind the seats flag, as agreed in AC-198.',
    watch: ['Whether invoices differ by a cent from the old rounding once resumes are prorated.'],
    sources: ['AC-198', 'the PR description', 'review thread on invoice.ts'],
  },
  understanding: {
    status: '12 steps, 2 not covered',
    before: 'The invoice counted every seat, paused or not, so a paused member was still billed.',
    check: 'Proration when a seat resumes mid-cycle, rounded to the cent. invoice.test.ts covers a pause and a resume.',
    changed: 'Resume now prorates by days; it charged the whole cycle before.',
    points: [
      {
        text: 'An admin pauses a seat: data kept, no sign-in, not billed from the next cycle.',
        example: "Mira's next invoice: €0 for her seat",
      },
      {
        label: 'Pause on the member row',
        text: 'The members table gets a Pause action next to Remove.',
        example: 'Mira goes on leave: Pause clicked on her row',
        file: 'web/members/MemberRow.tsx',
        lines: '40-58',
      },
      {
        label: 'Confirm the pause',
        text: 'A dialog says what pausing keeps and when billing stops.',
        file: 'web/members/PauseDialog.tsx',
      },
      {
        label: 'The seat is marked paused',
        text: 'pausedAt is written on the seat.',
        example: "Mira's seat: pausedAt = day 3",
        file: 'server/seats.ts',
        lines: '17-41',
      },
      {
        label: 'Sessions end',
        text: 'Every session of that member is ended, on every device.',
        example: 'Her phone and laptop: signed out',
        file: 'server/auth/sessions.ts',
        lines: '12-30',
      },
      {
        label: 'Sign-in refuses a paused seat',
        text: 'The sign-in check reads pausedAt and says the seat is paused.',
        example: 'Mira signs in: seat is paused',
        file: 'server/auth/signin.ts',
      },
      {
        label: 'Emails skip paused members',
        text: 'notify.ts skips members whose seat is paused, except billing emails.',
        file: 'server/notify.ts',
      },
      {
        label: 'Invoice skips paused seats',
        text: 'The invoice counts seats whose pausedAt is empty or after the cycle began.',
        example: 'Paused on day 3 of 30: counted. Paused the cycle before: skipped.',
        file: 'server/billing/invoice.ts',
        lines: '88-104',
      },
      {
        label: 'Resume clears the pause',
        text: 'Resuming clears pausedAt and lets the member sign in again.',
        file: 'server/seats.ts',
        lines: '62-80',
      },
      {
        label: 'Resume is prorated',
        text: 'Resuming charges the days left in the cycle, rounded to the cent.',
        example: 'Resumed on day 10: charged 20 days',
        file: 'server/billing/prorate.ts',
        lines: '9-27',
      },
      {
        label: 'Audit log entry',
        text: 'Pause and resume are written to the audit log with who did it.',
        file: 'server/audit.ts',
      },
      {
        label: 'Usage counts paused seats apart',
        text: 'The usage page shows paused seats in their own column.',
        file: 'web/billing/Usage.tsx',
      },
      {
        label: 'Tests for pause and resume',
        text: 'invoice.test.ts covers a pause, a resume mid-cycle and a paused owner.',
        file: 'server/billing/invoice.test.ts',
      },
    ],
    edges: [
      'A team on a trial is not billed, so pausing changes nothing.',
      'Seats paused before this ships have no pausedAt and stay billed.',
      'A paused owner is refused, not paused.',
      'Usage.tsx is not covered by a test.',
    ],
    flow: {
      actors: ['Admin', 'Members UI', 'Seats', 'Billing'],
      before: [
        { from: 0, to: 1, say: 'removes member' },
        { from: 1, to: 2, say: 'deletes the seat' },
        { from: 2, to: 3, say: 'still counts seat', mark: 'bad' },
        { from: 3, to: 0, say: 'invoice unchanged' },
        { from: 0, to: 1, say: 'removes member', end: 'paid for nothing, work lost' },
      ],
      now: [
        { from: 0, to: 1, say: 'clicks Pause', step: 1 },
        { from: 1, to: 2, say: 'pauses the seat', mark: 'new', step: 3 },
        { from: 2, to: 2, say: 'ends sessions', mark: 'new', step: 4 },
        { from: 2, to: 3, say: 'tells billing', mark: 'new' },
        { from: 3, to: 3, say: 'skips paused seat', mark: 'changed', step: 7 },
        { from: 0, to: 1, say: 'clicks Resume', mark: 'new', step: 8 },
        { from: 2, to: 3, say: 'sends days left', mark: 'new', step: 9 },
        { from: 3, to: 0, say: 'charges 20 days', mark: 'changed', end: 'data kept, billed by days', step: 9 },
      ],
    },
  },
}
const smallCards = {
  intent: {
    status: 'Decided',
    problem: 'The members list was slow to open on big teams.',
    chosen: { label: 'Cache the member count', why: 'Counting every row on each open took two seconds.' },
    setAside: [],
    watch: [],
    sources: ['AC-204'],
  },
  understanding: {
    status: '2 steps',
    before: 'The list kept counting rows on every open, so 5,000 members meant seconds of waiting.',
    check: 'members.ts has a test that the count follows an add and a remove.',
    points: [
      { text: 'The members list opens at once on a team of 5,000.', example: 'Opening the list: 40 ms' },
      {
        label: 'Count on write',
        text: 'Adding or removing a member updates a stored count.',
        example: 'Adding Mira on a team of 5,000 makes the count 5,001',
        file: 'server/members.ts',
        lines: '20-34',
      },
      {
        label: 'Read the stored count',
        text: 'The list reads the count instead of counting rows.',
        example: '5,000 members open at once',
        file: 'web/members/List.tsx',
      },
    ],
    edges: ['List.tsx is not covered by a test.'],
    flow: {
      actors: ['List', 'Members', 'Count'],
      before: [
        { from: 0, to: 1, say: 'opens the list' },
        { from: 1, to: 1, say: 'counts every row', mark: 'bad' },
        { from: 1, to: 1, say: 'counts every row', end: 'waited seconds' },
      ],
      now: [
        { from: 0, to: 1, say: 'opens the list', step: 2 },
        { from: 1, to: 2, say: 'reads stored count', mark: 'changed', step: 2 },
        { from: 2, to: 0, say: 'answers at once', mark: 'changed', end: 'opens in 40 ms', step: 2 },
      ],
    },
  },
}
// #107 (the card it had stays, an update failed): a case with its before, its examples and a check that names two files
const pauseCards = {
  intent: {
    ...richCards.intent,
    setAside: richCards.intent.setAside.slice(0, 3),
    watch: ['Whether invoices differ by a cent from the old rounding once resumes are prorated.'],
    open: ["Does a paused seat count toward the plan's minimum seats?"],
  },
  understanding: {
    status: '6 steps, tests cover 2',
    before: 'The invoice counted every seat, paused or not, so a paused member was still billed.',
    check: 'seats.ts and invoice.ts have tests for a pause and the next invoice. MemberRow.tsx has none.',
    points: [
      {
        text: 'A paused seat keeps its data and is not billed from the next cycle.',
        example: "Mira's next invoice: €0 for her seat",
      },
      {
        label: 'Pause on the member row',
        text: 'The members table gets a Pause action next to Remove.',
        example: 'Mira goes on leave: Pause clicked',
        file: 'web/members/MemberRow.tsx',
        lines: '40-58',
      },
      {
        label: 'The seat is marked paused',
        text: 'pausedAt is written on the seat.',
        example: "Mira's seat: pausedAt = day 3",
        file: 'server/seats.ts',
        lines: '17-41',
      },
      {
        label: 'Invoice skips paused seats',
        text: 'The invoice counts seats whose pausedAt is empty or after the cycle began.',
        example: "Mira's seat this cycle: counted. Next cycle: skipped.",
        file: 'server/billing/invoice.ts',
        lines: '88-104',
      },
      {
        label: 'Resume brings it back',
        text: 'Resuming clears pausedAt and lets the member sign in again.',
        example: 'Resumed on day 10: charged 20 days',
        file: 'server/seats.ts',
        lines: '62-80',
      },
      {
        label: 'Day prep cannot prepare the next meeting',
        text: 'The prep job reads the meeting list and stops when the seat is paused.',
        file: 'server/day_prep_cannot_prepare_next_meeting.json',
      },
    ],
    edges: ['MemberRow.tsx is not covered by a test.'],
    flow: {
      actors: ['Admin', 'Members UI', 'Seats', 'Billing'],
      before: [
        { from: 0, to: 1, say: 'removes member' },
        { from: 1, to: 2, say: 'deletes the seat' },
        { from: 2, to: 3, say: 'still counts seat', mark: 'bad' },
        { from: 0, to: 1, say: 'removes member', end: 'work lost for good' },
      ],
      now: [
        { from: 0, to: 1, say: 'clicks Pause', step: 1 },
        { from: 1, to: 2, say: 'pauses the seat', mark: 'new', step: 2 },
        { from: 2, to: 2, say: 'writes pausedAt', mark: 'new', step: 2 },
        { from: 2, to: 3, say: 'lists live seats', mark: 'changed', step: 3 },
        { from: 3, to: 0, say: 'next invoice 0', mark: 'changed', end: 'seat kept, not billed', step: 3 },
      ],
    },
  },
}
if (process.env.MOCK_SKETCH) delete pauseCards.understanding.flow // (no diagram written: the page draws its sketch from the steps)
const cardFrom = (target, topic, c) => ({
  ...blankCard(target, topic),
  stage: 'concluded',
  status: c.status,
  summary: '',
  costUsd: 0.03,
  brief: { version: 'v1', status: c.status, short: '', long: '', at: ago(6), by: 'agent', card: c },
})
let updateAsked = false,
  updateNow = false
const TOPICS = ['intent', 'understanding']
const blankCard = (target, topic) => ({
  target,
  topic,
  messages: [],
  stage: 'new',
  status: 'not discussed',
  summary: '',
  costUsd: 0,
})
const readyCard = (target, topic, more = {}) => ({
  ...blankCard(target, topic),
  stage: 'open',
  status: quick[topic].status,
  summary: quick[topic].short,
  costUsd: 0.02,
  brief: structuredClone(quick[topic]),
  ...more,
})
const agentCard = (target, topic) => ({
  ...blankCard(target, topic),
  stage: 'concluded',
  status: agentCards[topic].status,
  summary: '',
  costUsd: 0,
  brief: {
    version: 'v1',
    status: agentCards[topic].status,
    short: '',
    long: '',
    at: ago(12),
    by: 'agent',
    card: agentCards[topic],
  },
})
const DRAFT = {
  intent: ['Decided; 2 questions open', 'Pause, not a cheaper seat tier.\nBilling only has to skip a paused seat.'],
  understanding: [
    'Pause keeps data, stops billing',
    "An admin can pause a seat: the member keeps their data, can't sign in, and isn't billed from the next cycle.",
  ],
}
const cardStore = new Map() // target → { intent, understanding }, each with `writing` (when it began) while it is written
function cardsOf(target) {
  if (cardStore.has(target)) return cardStore.get(target)
  const n = Number(/#(\d+)$/.exec(target)?.[1] ?? 100),
    of = (f) => Object.fromEntries(TOPICS.map((tp) => [tp, f(tp)]))
  const made =
    n === 101
      ? of((tp) => blankCard(target, tp))
      : n === 102
        ? of((tp) => ({ ...blankCard(target, tp), stage: 'open', writing: Date.now(), hold: true }))
        : n === 103
          ? of((tp) => readyCard(target, tp, { stale: true, staleWhy: 'push' }))
          : n === 104
            ? of((tp) => ({
                ...blankCard(target, tp),
                stage: 'open',
                error:
                  "The card couldn't be written: Today's budget is reached: this waits until tomorrow or a higher budget",
              }))
            : n === 105
              ? of((tp) => agentCard(target, tp))
              : n === 106
                ? of((tp) =>
                    readyCard(target, tp, { writing: Date.now(), hold: true, stale: true, staleWhy: 'comments' }),
                  )
                : n === 107
                  ? of((tp) => ({
                      ...cardFrom(target, tp, pauseCards[tp]),
                      stale: true,
                      staleWhy: 'push',
                      error: "The card couldn't be written: it stopped (1)",
                    }))
                  : n === 108
                    ? {
                        intent: readyCard(target, 'intent', {
                          steer: "Refuse a pause that would take the team under its plan's minimum seats.",
                          actions: [
                            {
                              kind: 'ask-author',
                              label: 'Ask whether 90 days was agreed',
                              text: 'Was the 90-day limit on a pause agreed with support?',
                            },
                          ],
                          remarks: {
                            chosen: {
                              text: 'Agreed. Billing said the same in AC-198.',
                              on: 'A paused state on the seat. Keeps everything the member made, and billing only has to skip it.',
                              at: ago(30),
                              sentAt: ago(20),
                            },
                            'open:0': {
                              text: 'It should not count: a paused seat is not a seat we bill.',
                              on: "Does a paused seat count toward the plan's minimum seats?",
                              at: ago(3),
                            },
                            'old:0': {
                              text: 'Is this still true after the rebase?',
                              on: 'Trials are billed from the day they convert.',
                              at: ago(900),
                            },
                          },
                        }),
                        understanding: readyCard(target, 'understanding'),
                      }
                    : n === 112
                      ? of((tp) => cardFrom(target, tp, richCards[tp]))
                      : n === 113
                        ? of((tp) => cardFrom(target, tp, smallCards[tp]))
                        : n === 114
                          ? {
                              intent: cardFrom(target, 'intent', richCards.intent),
                              understanding: blankCard(target, 'understanding'),
                            }
                          : n === 115
                            ? {
                                intent: blankCard(target, 'intent'),
                                understanding: cardFrom(target, 'understanding', richCards.understanding),
                              }
                            : n === 109
                              ? {
                                  intent: readyCard(target, 'intent'),
                                  understanding: readyCard(target, 'understanding', {
                                    busy: true,
                                    phase: 'answering',
                                    messages: [
                                      {
                                        who: 'you',
                                        text: 'Does a paused seat still get product emails?',
                                        at: ago(0.1),
                                      },
                                    ],
                                  }),
                                }
                              : {
                                  intent: readyCard(target, 'intent'),
                                  understanding: readyCard(target, 'understanding', {
                                    messages: [
                                      { who: 'you', text: 'Does a paused seat still get product emails?', at: ago(2) },
                                      {
                                        who: 'agent',
                                        text: 'No: `notify.ts` skips members whose seat is paused, the same check as sign-in.',
                                        at: ago(1),
                                      },
                                    ],
                                  }),
                                }
  cardStore.set(target, made)
  return made
}
/** A target's cards as the server answers: one being written shows its first words as they come, and is ready 5s after it began. */
function cardsView(target) {
  const all = cardsOf(target),
    out = {}
  for (const tp of TOPICS) {
    let d = all[tp]
    if (d.writing) {
      const ms = Date.now() - d.writing
      if (ms > 5000 && !d.hold) {
        d = all[tp] = readyCard(target, tp, { messages: d.messages, remarks: d.remarks })
      } else {
        const { writing, hold, ...rest } = d
        d = {
          ...rest,
          busy: true,
          phase: 'refreshing',
          error: undefined,
          ...(ms > 1200 && {
            draft: {
              status: DRAFT[tp][0],
              ...(ms > 2400 && { short: DRAFT[tp][1].slice(0, Math.round((ms - 2400) / 20)) }),
            },
          }),
        }
      }
    }
    const { writing: _w, hold: _h, ...shown } = d
    out[tp] = { stale: false, ...shown, ...(d.brief && { brief: { ...d.brief, view: cardOf(tp, d.brief) } }) }
  }
  return out
}
const findingsMock = [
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
const overlayMock = {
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
const explainNodes = {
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
const explainSkeleton = {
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
const mkFiles = (dir, names, what, change = 'modified') =>
  names.map((n) => ({
    path: `${dir}/${n}`,
    change: n.endsWith('.test.ts') ? 'added' : change,
    before: 'Before this change it did the older thing.',
    after: `${what[n.length % what.length]}: the new rule is read from the seat.`,
    why: 'The rest of the change reads it.',
  }))
const AI = mkFiles(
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
const API = mkFiles(
  'services/backend/api',
  ['routes/assist.ts', 'schema.ts'],
  ['A new route for the assistant', 'The request shape gains a session'],
)
const LIB = mkFiles('packages/platform', ['events.ts'], ['Shared event names for the assistant'])
const sys3 = [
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
const six = ['web', 'server', 'billing', 'auth', 'mobile', 'docs'].map((d, i) => ({
  d,
  id: d,
  name: ['Web app', 'API', 'Billing', 'Sign-in', 'Mobile app', 'Docs'][i],
  files: [9, 6, 4, 3, 2, 1][i],
}))
const SIX = six.flatMap((x) =>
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
const stepsOf = (titles, paths) =>
  titles.map((title, i) => ({
    title,
    kind: i === 0 ? 'core' : 'supporting',
    what: `${title}: what this step shows, in a sentence.`,
    why: 'It is what the next step builds on.',
    check: ['Empty means active', 'A resume mid-cycle is prorated'],
    paths: paths[i % paths.length],
  }))
const variantOf = (id) => {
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
const standupNotes = {}
let standupWritten
const json = (res, v, code = 200) => {
  res.writeHead(code, { 'content-type': 'application/json' })
  res.end(JSON.stringify(v))
}
// what changed is said to every open page, as the server does (live.ts stale): the pages showing it read it again
const pages = new Set()
let kept
const alertsNow = () => (kept ??= process.env.MOCK_ALERTS ? ALERTS_() : [])
let STATUS = process.env.MOCK_STATUS
const healthOf = () => ({
  spentToday: STATUS === 'degraded' ? 18.4 : 6.1,
  settings: { maxJobs: 4, dailyBudgetUsd: 20 },
  lastPollAt: new Date(Date.now() - 95e3).toISOString(),
  polling: false,
  spendDays: [6, 5, 4, 3, 2, 1, 0].map((n) => ({
    day: new Date(Date.now() - n * 864e5).toLocaleDateString('en-CA'),
    usd: Math.round((((n * 1.3) % 5) + 0.8) * 100) / 100,
  })),
  ...(process.env.MOCK_PUBLISH && { publish: process.env.MOCK_PUBLISH }),
})
const pushAlerts = () => {
  for (const r of pages) r.write(`event: alerts\ndata: ${JSON.stringify(alertsNow())}\n\n`)
}
let publishOn = process.env.MOCK_PUBLISH === 'on'
const PUBLISH = () => ({
  publish: publishOn,
  publishGate: true,
  publishWaiting:
    process.env.MOCK_PUBLISH === 'on' ? [] : [{ what: 'aligning the stack', at: new Date().toISOString() }],
})
const stale = (...paths) => {
  for (const r of pages) r.write(`event: stale\ndata: ${JSON.stringify(paths)}\n\n`)
}
const bodyOf = (req) =>
  new Promise((done) => {
    let b = ''
    req.on('data', (c) => {
      b += c
    })
    req.on('end', () => {
      try {
        done(JSON.parse(b || '{}'))
      } catch {
        done({})
      }
    })
  })
const FOUND = [
  {
    id: 'f1',
    path: 'server/billing/invoice.ts',
    line: 42,
    body: '**LOW — The proration helper rounds twice**\n\nIt rounds per seat and again on the total, so a team of 7 is a cent off.',
    dropped: false,
  },
  {
    id: 'f2',
    path: 'server/seats.ts',
    line: 18,
    end: 30,
    body: '**HIGH — A paused seat is still counted when the plan is downgraded**\n\n`countSeats` reads `seats.length`, not the live ones, so a downgrade is refused for a team that fits.',
    dropped: false,
  },
  {
    id: 'f3',
    body: '**MEDIUM — Nothing tests a seat paused and resumed in one cycle**\n\nThe unit test pauses and never resumes.',
    dropped: false,
  },
  {
    id: 'f4',
    path: 'src/Members.tsx',
    line: 77,
    body: '**MEDIUM — The Pause button has no pending state**\n\nA slow answer lets it be pressed twice.',
    dropped: false,
  },
  { id: 'f5', path: 'server/seats.ts', line: 61, body: 'Rename `p` to `pausedAt` here.', dropped: true },
]
http
  .createServer(async (req, res) => {
    const p = new URL(req.url, 'http://x').pathname.replace(/^\/api/, '')
    // MOCK_UPDATE=behind|building|draining: the update chip with a newer version to take, or an update under way (a click on it then is "now")
    if (process.env.MOCK_UPDATE && p === '/update') {
      if (req.method === 'POST') {
        let b = ''
        for await (const c of req) b += c
        updateNow = /"now":true/.test(b) || updateNow
        updateAsked = true
        return json(res, { ok: true })
      }
      const phase = updateNow
        ? 'restarting'
        : updateAsked && process.env.MOCK_UPDATE === 'behind'
          ? 'building'
          : process.env.MOCK_UPDATE
      return json(res, {
        deployed: 'aaaaaaa',
        latest: { sha: 'bbbbbbbcccc', n: 812 },
        status:
          phase === 'behind'
            ? { phase: 'idle', text: '', busy: false }
            : {
                phase,
                text: phase === 'draining' ? 'Built; waiting for 2 agents to finish' : 'Building v812',
                busy: true,
              },
      })
    }
    // the batch writes of the lists (Work's "Run together"): accepted, nothing runs
    if (req.method === 'POST' && p === '/review/run') return json(res, { ok: true })
    if (req.method === 'POST' && /^\/(prs\/[^/]+\/(reply|steer)|exec\/tickets\/[^/]+\/steer)$/.test(p)) {
      const body = await bodyOf(req),
        key = feedKeyOf(p),
        text = String(body.text ?? '').trim()
      if (text && Array.isArray(body.board?.keys)) {
        // said on the Board: answered as the server serves it, the drawing beside the words (never in them)
        sayTo_(key, { at: new Date().toISOString(), kind: 'you', text })
        const r = boardReply(body.board.keys, text, BOARD_V >= 2 && body.board.tour === true)
        setTimeout(
          () =>
            sayTo_(key, {
              at: new Date().toISOString(),
              kind: 'text',
              text: r.text,
              board: r.board,
              ...(r.tour && { tour: r.tour }),
            }),
          Number(process.env.MOCK_REPLY_MS ?? 2200),
        )
      } else if (text) {
        sayTo_(key, { at: new Date().toISOString(), kind: 'you', text })
        setTimeout(
          () =>
            sayTo_(key, {
              at: new Date().toISOString(),
              kind: 'text',
              text: /\?\s*$/.test(text)
                ? 'The pause lives in `server/seats.ts`: it marks the seat paused and keeps its data. `server/billing/invoice.ts` then skips a paused seat from the next cycle, so nobody pays for it.'
                : 'Done as you said: `server/seats.ts` now checks the plan’s minimum first, and `server/billing/invoice.ts` reads the same rule.',
            }),
          Number(process.env.MOCK_REPLY_MS ?? 2200),
        )
      }
      return json(res, { ok: true })
    }
    // the publishing switch (src/components/PublishSwitch.tsx): MOCK_PUBLISH=on starts it on; a click turns it either way
    if (req.method === 'POST' && p === '/settings') {
      const b = await bodyOf(req)
      if (typeof b.publish === 'boolean') publishOn = b.publish
      for (const r of pages)
        r.write(
          `event: health\ndata: ${JSON.stringify({ ...PUBLISH(), spentToday: 0.8, settings: { dailyBudgetUsd: null } })}\n\n`,
        )
      return json(res, { ...PUBLISH(), spentToday: 0.8, settings: { dailyBudgetUsd: null } })
    }
    if (req.method === 'POST' && p === '/exec/plan') {
      const b = await bodyOf(req)
      return json(res, { stacks: (b.ids ?? []).map((i) => [i]), why: 'Nothing builds on another' })
    }
    if (req.method === 'POST' && p === '/exec') {
      const b = await bodyOf(req)
      return json(res, { stacks: b.stacks ?? (b.ids ?? []).map((i) => [i]) })
    }
    // alerts the page changes or the test pushes: /alerts/seen marks them, /mock/alert?action=&tone=&who=&detail=&pr= adds an update to a PR's alert and tells every open page
    if (p === '/alerts/seen') {
      const b = await bodyOf(req)
      const list = alertsNow()
      for (const a of list) if (!b.keys || b.keys.includes(a.key)) a.seen = new Date().toISOString()
      pushAlerts()
      return json(res, { ok: true })
    }
    if (p.startsWith('/mock/alert')) {
      const q = new URL(req.url, 'http://x').searchParams,
        list = alertsNow(),
        n = q.get('pr') ?? '6100',
        key = `pr:acme/app#${n}`
      const a =
        list.find((x) => x.key === key) ??
        (list.unshift({
          key,
          kind: 'pr',
          target: `acme/app#${n}`,
          label: `#${n}`,
          title: q.get('title') ?? 'A pushed alert',
          updates: [],
          at: '',
        }),
        list[0])
      const at = new Date().toISOString()
      a.updates.push({
        at,
        tone: q.get('tone') ?? 'info',
        action: q.get('action') ?? 'run-finished',
        source: { kind: q.get('kind') ?? 'agent', name: q.get('who') ?? 'Review' },
        detail: q.get('detail') ?? undefined,
        needs: q.get('needs') === '1' || undefined,
        pin: q.get('pin') === '1' || undefined,
        text: `${q.get('who') ?? 'Review'} ${q.get('action')}`,
      })
      a.at = at
      delete a.seen
      pushAlerts()
      return json(res, { ok: true })
    }
    if (p === '/mock/reset-alerts') {
      kept = undefined
      pushAlerts()
      return json(res, { ok: true })
    }
    if (p === '/mock/status') {
      STATUS = new URL(req.url, 'http://x').searchParams.get('state') ?? 'good'
      for (const r of pages) r.write(`event: health\ndata: ${JSON.stringify(healthOf())}\n\n`)
      return json(res, { ok: true })
    }
    if (req.method === 'POST' && p.startsWith('/machines/joins/')) return json(res, { ok: true })
    // MOCK_HELD=1: no machine can work on acme/app now (the work pages are read only)
    if (process.env.MOCK_HELD && p === '/repos/held') return json(res, { 'acme/app': 'the studio is offline' })
    if ((LIST || process.env.MOCK_EMPTY) && p === '/events') {
      // MOCK_EVENTS_MS=n: the lists arrive that late (what a page draws while it waits for them)
      if (process.env.MOCK_EVENTS_MS) await new Promise((r) => setTimeout(r, Number(process.env.MOCK_EVENTS_MS)))
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
      pages.add(res)
      req.on('close', () => pages.delete(res))
      const ev = (name, v) => res.write(`event: ${name}\ndata: ${JSON.stringify(v)}\n\n`)
      ev('prs', listPrs)
      ev('exec', {
        actions: [],
        missing: [],
        tickets: listTickets,
        at: new Date().toISOString(),
        polling: false,
        configured: true,
        hasKey: true,
      })
      ev('alerts', alertsNow())
      if (/^(running|failed|nofail)$/.test(process.env.MOCK_CODEBASE ?? ''))
        ev('health', {
          spentToday: 0,
          settings: { dailyBudgetUsd: 20 },
          base: {
            'acme/app':
              process.env.MOCK_CODEBASE === 'running'
                ? {
                    state: 'running',
                    queuedAt: new Date().toISOString(),
                    startedAt: new Date().toISOString(),
                    step: 'Reading apps/web',
                    done: 41,
                  }
                : {
                    state: 'failed',
                    queuedAt: new Date().toISOString(),
                    endedAt: new Date().toISOString(),
                    error: 'The checkout is missing: clone acme/app first',
                  },
          },
        })
      // the sidebar meter's week: the same dollars the accounts' use panel counts (Claude: (n * 1.3) % 5 a day, Claude (work): 0.8)
      // MOCK_STATUS=good|degraded (/mock/status?state= changes it live): the Status panel's data (a budget near its cap, a machine down); /load below says the machines
      if (STATUS) ev('health', { ...PUBLISH(), ...healthOf() })
      else if (
        !/^(running|failed|nofail)$/.test(process.env.MOCK_CODEBASE ?? '') &&
        process.env.MOCK_SETTINGS !== 'empty'
      )
        ev('health', {
          ...PUBLISH(),
          spentToday: 0.8,
          settings: { dailyBudgetUsd: null },
          spendDays: [6, 5, 4, 3, 2, 1, 0].map((n) => ({
            day: new Date(Date.now() - n * 864e5).toLocaleDateString('en-CA'),
            usd: Math.round((((n * 1.3) % 5) + 0.8) * 100) / 100,
          })),
        })
      // MOCK_PATCH_MS=n: every n ms one PR changes (the second of the list: its size grows), sent as the server sends a
      // change (prs-patch); MOCK_TALK_MS=n: every n ms the first PR's run says a line (activity). For counting what the
      // page draws again for each (dev/overhaul/client-bench.mjs)
      const timers = []
      if (process.env.MOCK_PATCH_MS) {
        let k = 0
        timers.push(
          setInterval(() => {
            const p = listPrs[1]
            if (!p) return
            listPrs[1] = { ...p, additions: p.additions + 1 }
            k++
            ev('prs-patch', { set: [listPrs[1]], del: [], order: listPrs.map((x) => x.id) })
          }, Number(process.env.MOCK_PATCH_MS)),
        )
      }
      // MOCK_INBOX_MS=n: every n ms the fifth PR starts or stops waiting on you and the first ticket's question is answered
      // or asked again: rows that arrive in and leave the new design's inbox while it is read (its "2 new" pill)
      if (process.env.MOCK_INBOX_MS) {
        timers.push(
          setInterval(() => {
            const p = listPrs[4]
            if (!p) return
            listPrs[4] = {
              ...p,
              status: p.status === 'ready' ? 'reviewed' : 'ready',
              updatedAt: new Date().toISOString(),
            }
            ev('prs-patch', { set: [listPrs[4]], del: [], order: listPrs.map((x) => x.id) })
            const t = listTickets[0]
            listTickets[0] = { ...t, bucket: t.bucket === 'needs-you' ? 'in-progress' : 'needs-you' }
            ev('exec-patch', { set: [listTickets[0]], del: [], order: listTickets.map((x) => x.id) })
          }, Number(process.env.MOCK_INBOX_MS)),
        )
      }
      if (process.env.MOCK_TALK_MS) {
        let k = 0
        timers.push(
          setInterval(() => {
            if (listPrs[0])
              ev('activity', {
                id: listPrs[0].id,
                a: { at: new Date().toISOString(), kind: 'tool', tool: 'Read', text: `server/billing/step-${k++}.ts` },
              })
          }, Number(process.env.MOCK_TALK_MS)),
        )
      }
      req.on('close', () => {
        for (const t of timers) clearInterval(t)
      })
      return
    }
    // MOCK_MS: every answer waits that long, as a real server's does: what a page draws before its reads land is seen
    // (and measured: layout shifts only show when the answers are not instant)
    if (process.env.MOCK_MS) await new Promise((r) => setTimeout(r, Number(process.env.MOCK_MS)))
    // the Intent and Understanding cards of every PR (MOCK_CARDS=bare: written, no explanation behind them yet)
    // a review's findings (the Check sheet): #104 has five, the rest none; Keep / Drop flips one
    if (/^\/prs\/[^/]+\/findings$/.test(p))
      return json(
        res,
        decodeURIComponent(p).includes('#104/') ? { own: true, findings: FOUND } : { own: false, findings: [] },
      )
    if (/^\/prs\/[^/]+\/findings\/[^/]+$/.test(p) && req.method === 'POST') {
      const b = await bodyOf(req),
        f = FOUND.find((x) => x.id === p.split('/').pop())
      if (f) f.dropped = !!b.dropped
      return json(res, { ok: true })
    }
    if (LIST && p === '/discussions')
      return json(res, cardsView(new URL(req.url, 'http://x').searchParams.get('target') ?? ''))
    if (LIST && p.startsWith('/discussions/') && req.method === 'POST') {
      const b = await bodyOf(req),
        target = String(b.target ?? ''),
        all = cardsOf(target),
        said = () => stale(`/discussions?target=${encodeURIComponent(target)}`)
      const d = all[b.topic]
      if (p === '/discussions/refresh') {
        // both, written (again): their first words come in, each read again as they do
        for (const tp of TOPICS)
          all[tp] = {
            ...(b.fresh ? { ...blankCard(target, tp), remarks: all[tp].remarks } : all[tp]),
            error: undefined,
            stage: 'open',
            writing: Date.now(),
            hold: false,
          }
        for (const ms of [1300, 2500, 3200, 4000, 5100]) setTimeout(said, ms)
      } else if (!d) return json(res, { error: 'No such card' }, 400)
      else if (p === '/discussions/remark') {
        d.remarks ??= {}
        const text = String(b.text ?? '').trim()
        if (!text) delete d.remarks[b.line]
        else if (d.remarks[b.line]?.text !== text)
          d.remarks[b.line] = { text, on: b.on || d.remarks[b.line]?.on || '', at: new Date().toISOString() }
      } else if (p === '/discussions/remark/say') {
        // your words on a line, answered there a moment later (with a steer when they ask for a change)
        const now = new Date().toISOString(),
          had = (d.remarks ??= {})[b.line]
        const r = (d.remarks[b.line] = {
          ...had,
          text: b.text,
          on: b.on ?? had?.on ?? '',
          at: now,
          sentAt: now,
          busy: true,
          said: [...(had?.said ?? []), { by: 'you', text: b.text, at: now }],
        })
        setTimeout(() => {
          delete r.busy
          r.said.push({
            by: 'agent',
            text: /\?\s*$/.test(b.text)
              ? 'Yes: the pause keeps the data, and billing skips the seat from the next cycle.'
              : 'Right, the card missed that. It should be checked in the invoice filter.',
            at: new Date().toISOString(),
          })
          if (!/\?\s*$/.test(b.text))
            r.steer = {
              text: 'Check that invoice.ts skips a paused seat in the current cycle too',
              at: new Date().toISOString(),
            }
          said()
        }, 1200)
      } else if (p === '/discussions/remarks/sent') {
        for (const r of Object.values(d.remarks ?? {})) r.sentAt ??= new Date().toISOString()
      } else if (p === '/discussions/remarks/take') {
        d.remarks ??= {}
        let n = 0
        for (const [on, text] of Object.entries(b.notes ?? {}))
          if (!Object.values(d.remarks).some((r) => r.on === on))
            d.remarks[`old:${n++}`] = { text, on, at: new Date().toISOString() }
      } else if (p === '/discussions/ask' && b.text) {
        // answered from the card, two seconds later
        d.messages = [...d.messages, { who: 'you', text: b.text, at: new Date().toISOString() }]
        Object.assign(d, { busy: true, phase: 'answering' })
        setTimeout(() => {
          d.messages = [
            ...d.messages,
            {
              who: 'agent',
              text: 'From the card: it is paused, not removed, so nothing of theirs is deleted. `server/seats.ts` writes pausedAt, and `server/billing/invoice.ts` skips the seat from the next cycle.',
              at: new Date().toISOString(),
            },
          ]
          Object.assign(d, { busy: false, phase: undefined })
          said()
        }, 2000)
      } else if (p === '/discussions/sent') d.sentAt = new Date().toISOString()
      return json(res, cardsView(target))
    }
    // MOCK_CARDS=bare: no explanation behind any card yet; an agent's card (#105) has none either, and has findings
    if (LIST && /^\/prs\/.+#105\/findings$/.test(decodeURIComponent(p))) return json(res, { findings: findingsMock })
    // #104: reviewed, with a long list of findings (and one with a very long body)
    if (LIST && /^\/prs\/.+#104\/findings$/.test(decodeURIComponent(p)))
      return json(res, {
        findings: Array.from({ length: 14 }, (_, i) => ({
          ...findingsMock[i % 2],
          id: `m${i}`,
          line: 10 + i * 7,
          body: i === 3 ? findingsMock[0].body.repeat(4) : findingsMock[i % 2].body,
        })),
      })
    // a start of Explain (the button on a PR with none): from then on its answer is the written one, so the Tour can be started
    // the explanation is for the push asked about (the `v` of the read ends in its sha), except #109's: that one is out of date
    const headOf = () => {
      const v = (new URL(req.url, 'http://x').searchParams.get('v') ?? '').split(':').pop()
      return decodeURIComponent(p).includes('#109/') || !v ? overlayMock.headSha : v
    }
    if (LIST && req.method === 'POST' && /^\/prs\/.+\/explain$/.test(decodeURIComponent(p))) {
      explained.add(decodeURIComponent(p))
      explainPosts.push(decodeURIComponent(p))
      explainAt.set(decodeURIComponent(p), Date.now())
      if (process.env.MOCK_EXPLAIN_MS)
        for (const f of [0.22, 0.47, 1.01])
          setTimeout(
            () => stale(`/prs/${encodeURIComponent(/^\/prs\/(.+)\/explain$/.exec(decodeURIComponent(p))[1])}`),
            f * Number(process.env.MOCK_EXPLAIN_MS),
          )
      return json(res, { ok: true })
    }
    // MOCK_EXPLAIN_MS=<ms>: an explanation that is written in stages after its start: nothing, then the business reading, then the files touched, then the tour (a slow run, as the real one is)
    if (
      LIST &&
      process.env.MOCK_EXPLAIN_MS &&
      /^\/prs\/.+\/explain$/.test(decodeURIComponent(p)) &&
      explainAt.has(decodeURIComponent(p))
    ) {
      const f = (Date.now() - explainAt.get(decodeURIComponent(p))) / Number(process.env.MOCK_EXPLAIN_MS)
      if (f < 0.99) {
        const v = variantOf(decodeURIComponent(p))
        return json(
          res,
          f < 0.2
            ? {}
            : {
                overlay: {
                  ...overlayMock,
                  ...v?.overlay,
                  ...(v
                    ? {
                        facts: {
                          ...overlayMock.facts,
                          changes: v.overlay.touched.map((t) => ({ path: t.path, status: t.change })),
                        },
                      }
                    : {}),
                  headSha: headOf(),
                  ...(f < 0.45 ? { touched: [], impact: [], flows: [] } : {}),
                  tour: undefined,
                  iteration: 0,
                },
                nodes: explainNodes,
                skeleton: v?.skeleton ?? explainSkeleton,
                stale: false,
              },
        )
      }
    }
    if (LIST && p === '/__explain-posts') return json(res, explainPosts)
    // MOCK_BUILD=1 (or a PR number, 112 or 113): #112 (that one) has no explanation until the slide starts one (with MOCK_EXPLAIN_MS: written in stages)
    if (
      LIST &&
      process.env.MOCK_BUILD &&
      decodeURIComponent(p).endsWith(`#${process.env.MOCK_BUILD === '1' ? 112 : process.env.MOCK_BUILD}/explain`) &&
      !explained.has(decodeURIComponent(p))
    )
      return json(res, {})
    if (LIST && /^\/prs\/.+\/explain$/.test(decodeURIComponent(p)) && variantOf(decodeURIComponent(p))) {
      const v = variantOf(decodeURIComponent(p))
      return json(res, {
        overlay: {
          ...overlayMock,
          headSha: headOf(),
          ...v.overlay,
          facts: { ...overlayMock.facts, changes: v.overlay.touched.map((t) => ({ path: t.path, status: t.change })) },
        },
        nodes: explainNodes,
        skeleton: v.skeleton,
        stale: false,
      })
    }
    if (LIST && /^\/prs\/.+\/explain$/.test(decodeURIComponent(p)))
      return json(
        res,
        process.env.MOCK_CARDS === 'bare' ||
          (/#10[1-5]\//.test(decodeURIComponent(p)) && !explained.has(decodeURIComponent(p)))
          ? {}
          : {
              overlay: { ...overlayMock, headSha: headOf() },
              nodes: explainNodes,
              skeleton: explainSkeleton,
              stale: false,
            },
      )
    // MOCK_MACHINE=<name>: the page is served by a named machine, read from another device (the Status popover's machine block)
    if (LIST && p === '/me')
      return json(res, {
        login: 'me',
        name: 'Me',
        avatar: '',
        ...(process.env.MOCK_MACHINE
          ? {
              machine: process.env.MOCK_MACHINE,
              viewer: {
                here: false,
                device: 'youssefs-macbook-pro-16-inch-2026-work',
                os: 'macOS',
                ip: '100.101.102.103',
              },
              serving: { role: 'primary', version: 'aaaaaaa', control: true },
            }
          : {}),
      })
    // MOCK_WORKS=1: every other PR, and every other ticket, is part of a Work of three (the strip over the cards)
    if (LIST && process.env.MOCK_WORKS && p === '/works') {
      const m = new URL(req.url, 'http://x').searchParams.get('member') ?? '',
        n = Number(/(\d+)$/.exec(m)?.[1] ?? 0)
      const me = {
        key: m,
        kind: m.startsWith('pr:') ? 'pr' : 'ticket',
        label: m.startsWith('pr:') ? `#${n}` : m.slice(7),
        title: 'this one',
      }
      return json(res, {
        id: `w${n}`,
        target: n % 2 ? `work:w${n}` : m,
        members:
          n % 2
            ? [
                me,
                ...[
                  { key: 'ticket:AC-205', kind: 'ticket', label: 'AC-205', title: 'a ticket' },
                  { key: 'pr:acme/app#101', kind: 'pr', label: '#101', title: 'a PR' },
                ].filter((x) => x.key !== m),
              ]
            : [me],
        links: [],
        said: [],
      })
    }
    if (LIST && /^\/(prs\/[^/]+|exec\/tickets\/[^/]+)\/activity$/.test(p)) return feedJson(res, p)
    // the next design's work page: a PR whose agent asks (#102: two ways, one with a decision), and one whose review is at work (#110)
    // #107: the agent asks, two ways forward (one recommended that publishes and watches, one with a decision); its Go runs
    if (LIST && LONG_ON && decodeURIComponent(p) === `/prs/${LONG_PR}/go` && req.method === 'POST') {
      longGo = {
        id: 'g1',
        dir: 'Fix the threads, then publish',
        at: new Date().toISOString(),
        results: [],
        steps: [
          { i: 0, act: 'agent', text: 'Fix the four open threads', state: 'done' },
          { i: 1, act: 'publish', text: 'Publish the fixes and replies', state: 'running' },
          { i: 2, act: 'watch', text: 'Watch CI until green', state: 'held' },
        ],
      }
      return json(res, { go: longGo })
    }
    if (LIST && LONG_ON && decodeURIComponent(p) === `/prs/${LONG_PR}/next`)
      return json(res, {
        board: BOARD_V,
        turn: 't7',
        now: {
          who: 'you',
          state: 'asks',
          line: 'The agent asks you',
          detail: 'round per line or after summing?',
          tone: 'wait',
        },
        ...(longGo && { go: longGo }),
        steps: {
          source: 'agent',
          directions: [
            {
              title: 'Fix the threads, then publish',
              by: 'agent',
              recommended: true,
              why: 'Four threads ask for small changes; CI is red on the same lines',
              steps: [
                { id: 'a', act: 'agent', text: 'Fix the four open threads', need: 'must' },
                { id: 'b', act: 'publish', text: 'Publish the fixes and replies', need: 'must' },
                { id: 'c', act: 'watch', text: 'Watch CI until green', need: 'should' },
              ],
            },
            {
              title: 'Settle rounding first',
              by: 'concierge',
              steps: [
                {
                  id: 'd',
                  act: 'decide',
                  text: 'Round per line, or after summing?',
                  need: 'must',
                  blocking: true,
                  options: [{ label: 'After summing', recommended: true }, { label: 'Per line' }],
                },
                { id: 'e', act: 'agent', text: 'Apply it in invoice.ts and its test', need: 'must' },
              ],
            },
          ],
        },
      })
    if (LIST && decodeURIComponent(p) === '/prs/acme/app#102/next')
      return json(res, {
        turn: 't1',
        now: { who: 'you', state: 'asks', line: 'The agent asks you', detail: 'keep the seats flag?', tone: 'wait' },
        steps: {
          source: 'agent',
          directions: [
            {
              title: 'Keep the flag',
              by: 'agent',
              recommended: true,
              steps: [
                {
                  id: 'a',
                  act: 'decide',
                  text: process.env.MOCK_LONGASK
                    ? 'Keep the seats flag for one more release, or remove it with this PR? Keeping it means billing still reads the flag on every proration line until the next release, and the paused-seat tests have to cover both paths; removing it ships the new path alone, and a rollback then needs a revert of this whole PR rather than a flag flip. The two reviewers disagree, and the invoice export reads the flag too, so say which you want and why.'
                    : 'Keep the seats flag for one more release, or remove it with this PR?',
                  need: 'must',
                  blocking: true,
                  options: [{ label: 'Keep it one more release', recommended: true }, { label: 'Remove it now' }],
                },
                { id: 'b', act: 'agent', text: 'Update the billing tests for a paused seat', need: 'should' },
              ],
            },
            {
              title: 'Ship without the flag',
              by: 'agent',
              steps: [{ id: 'c', act: 'agent', text: 'Remove the flag and the checks that read it', need: 'must' }],
            },
          ],
        },
      })
    if (LIST && decodeURIComponent(p) === '/prs/acme/app#110/next')
      return json(res, {
        now: {
          who: 'agent',
          state: 'working',
          line: 'The agent is working',
          detail: 'Reading the diff',
          since: new Date(now - 240e3).toISOString(),
          stop: true,
          tone: 'run',
        },
      })
    if (p === '/exec/run-AC-207/next')
      return json(res, {
        now: {
          who: 'nobody',
          state: 'failed',
          line: "The agent's run failed: pnpm test failed: 2 tests in server/billing.test.ts",
          tone: 'fail',
        },
      })
    if (p === '/exec/run-AC-202/next')
      return json(res, {
        now: {
          who: 'agent',
          state: 'working',
          line: 'The agent is working',
          detail: 'Implementing',
          since: new Date(now - 840e3).toISOString(),
          stop: true,
          tone: 'run',
        },
      })
    if (p === '/events') {
      res.writeHead(204)
      return res.end()
    }
    // settings saved: kept in memory (the company profile and the rest of config)
    if (p === '/config' && req.method === 'POST') {
      let b = ''
      req.on('data', (c) => {
        b += c
      })
      req.on('end', () => {
        const v = JSON.parse(b || '{}')
        Object.assign(setupMock.config, v)
        json(res, setupMock)
      })
      return
    }
    // a plan's scenario: kept in memory, so moves can be tried in the preview
    const sc = /^\/plans\/(p\d)\/scenario(\/add)?$/.exec(p)
    if (sc && req.method === 'POST') {
      let b = ''
      req.on('data', (c) => {
        b += c
      })
      req.on('end', () => {
        const pl = sc[1] === 'p1' ? plan : big
        const ops = [...(sc[2] ? (pl.scenario?.ops ?? []) : []), ...(JSON.parse(b || '{}').ops ?? [])]
        pl.scenario = ops.length ? { ops, at: new Date().toISOString() } : undefined
        json(res, pl)
      })
      return
    }
    // the gallery's agent asking (src/dev/Gallery.tsx): one decision with long options, and a step
    if (p === '/gallery/next')
      return json(res, {
        steps: {
          source: 'agent',
          steps: [
            {
              kind: 'decide',
              text: 'What to do with AC-1492 now that the export is confirmed saved',
              blocking: true,
              options: [
                {
                  label:
                    'Keep it open until the reporter has been told where the export is, then cancel it as not a desktop bug',
                  recommended: true,
                },
                { label: 'Cancel now as not a desktop bug' },
                { label: 'Hand it to the backend team as a separate upload bug' },
              ],
            },
            { kind: 'go', text: 'Post the investigation summary on the Linear ticket', checked: true },
          ],
        },
      })
    // MOCK_BG=1: what the gallery's running chat (/?gallery=chat&live) left in the background: a shell with output, a
    // subagent, and a long-named process under the agent
    if (p === '/gallery/run/background' && process.env.MOCK_BG)
      return json(res, {
        tasks: [
          {
            id: 'b1',
            kind: 'shell',
            alive: true,
            outlived: false,
            pids: [101],
            cpu: 88,
            mb: 412,
            at: new Date(now - 38 * 60e3).toISOString(),
            cmd: 'npm run test:exports -- --bucket staging-exports-eu-west-1 --retries 3 --reporter verbose > /tmp/exports-suite-with-a-very-long-name.log 2>&1',
            tail: Array.from(
              { length: 12 },
              (_, i) =>
                `  ✓ export ${i + 1} of 240 (retry ${i % 3}) uploaded to s3://staging-exports-eu-west-1/reporters/long/path/segment-${i}.zip in ${(i * 1.7).toFixed(1)}s`,
            ).join('\n'),
          },
          {
            id: 'b2',
            kind: 'agent',
            alive: true,
            outlived: false,
            pids: [],
            cpu: 0,
            mb: 0,
            at: new Date(now - 37 * 60e3).toISOString(),
            cmd: 'Read the upload service logs for the last 30 days and list every export that was retried until it timed out',
          },
        ],
        procs: [
          {
            pid: 202,
            cmd: 'node /code/app/node_modules/.bin/vitest run --project exports --reporter=verbose --pool=forks --poolOptions.forks.singleFork',
            cpu: 41,
            mb: 230,
          },
        ],
      })
    // MOCK_FIXTURES: a folder of real answers (providers.json, setup.json, plans_teams.json…) to preview a page with them
    if (process.env.MOCK_FIXTURES) {
      const fx = `${process.env.MOCK_FIXTURES}/${p.slice(1).replace(/\//g, '_') || 'index'}.json`
      if (existsSync(fx)) return json(res, JSON.parse(readFileSync(fx, 'utf8')))
    }
    // MOCK_REAL: a real baseline's folder (…/visuals/repo-<owner>-<name>/<sha>): its map, its built Storybooks and kept screens
    if (process.env.MOCK_REAL) {
      const R = process.env.MOCK_REAL,
        sha = R.replace(/\/$/, '').split('/').pop(),
        sb = /^\/visuals\/sb\/[^/]+\/[0-9a-f]+\/(.+)$/.exec(p)
      if (p === '/visuals/repos/ylkhayat/elbuffeh') {
        const m = JSON.parse(readFileSync(`${R}/manifest.json`, 'utf8'))
        return json(res, { repo: 'ylkhayat/elbuffeh', mode: 'auto', sets: [{ ...m, sha }], task: { state: 'done' } })
      }
      // the Tokens draft, in memory: a message "drafts" the first colour, warmer
      if (p === '/visuals/tokens/ylkhayat/elbuffeh/draft') {
        globalThis.draft ??= { changes: [], turns: [] }
        const d = globalThis.draft
        if (req.method !== 'POST') return json(res, d)
        let b = ''
        req.on('data', (c) => {
          b += c
        })
        req.on('end', async () => {
          const j = JSON.parse(b || '{}')
          if (j.set) {
            d.changes = d.changes.filter(
              (x) => !(x.book === j.set.book && x.name === j.set.name && x.theme === j.set.theme),
            )
            if (j.set.value !== j.set.was) d.changes.push(j.set)
          }
          if (j.discard) d.changes = []
          if (j.confirm) {
            d.sent = { at: new Date().toISOString(), changes: d.changes }
            d.changes = []
            d.turns.push({ who: 'agent', text: 'Making the PR with the changes.', at: d.sent.at })
          }
          if (j.say) {
            d.turns.push({ who: 'you', text: j.say, at: new Date().toISOString() })
            const { booksIn } = await import('../../server/tokens.ts'),
              books = await booksIn(`${R}/storybook`)
            const b0 = books[0],
              t =
                b0.tokens.find((x) => x.kind === 'color' && /accent|primary/.test(x.name)) ??
                b0.tokens.find((x) => x.kind === 'color')
            await new Promise((r) => setTimeout(r, 900))
            for (const th of Object.keys(t.values))
              d.changes.push({
                book: b0.book,
                name: t.name,
                theme: th,
                value: t.rgb ? '214 92 48' : '#d65c30',
                was: t.values[th],
              })
            d.turns.push({
              who: 'agent',
              text: `Warmer: ${t.name} is now an orange-red in ${b0.book}.`,
              at: new Date().toISOString(),
            })
          }
          json(res, d)
        })
        return
      }
      if (p === '/visuals/tokens/ylkhayat/elbuffeh') {
        const { booksIn } = await import('../../server/tokens.ts')
        return json(res, { repo: 'ylkhayat/elbuffeh', sha, books: await booksIn(`${R}/storybook`) })
      }
      if (p === '/mockServiceWorker.js') {
        const b = /\/visuals\/sb\/[^/]+\/[0-9a-f]+\/([^/]+)\//.exec(req.headers.referer ?? '')?.[1] ?? 'rumanna'
        res.writeHead(200, { 'content-type': 'text/javascript' })
        return res.end(readFileSync(`${R}/storybook/${b}/mockServiceWorker.js`))
      }
      if (/^\/visuals\/snaps\//.test(p) && req.method === 'POST') {
        let b = ''
        req.on('data', (c) => {
          b += c
        })
        req.on('end', async () => {
          const j = JSON.parse(b),
            fs = await import('node:fs')
          fs.mkdirSync(`${R}/storybook/${j.book}/__snap__`, { recursive: true })
          fs.writeFileSync(
            `${R}/storybook/${j.book}/__snap__/${j.story}.html`,
            j.html.replace(/<script\b[\s\S]*?<\/script\s*>/gi, ''),
          )
          json(res, { ok: true })
        })
        return
      }
      if (/^\/visuals\/snaps\//.test(p)) {
        const fs = await import('node:fs'),
          out = []
        for (const b of fs.readdirSync(`${R}/storybook`))
          for (const f of fs.existsSync(`${R}/storybook/${b}/__snap__`)
            ? fs.readdirSync(`${R}/storybook/${b}/__snap__`)
            : [])
            out.push(`${b}/${f.slice(0, -5)}`)
        return json(res, out)
      }
      if (sb) {
        const f = `${R}/storybook/${decodeURIComponent(sb[1])}`,
          ext = f.split('.').pop(),
          T = {
            html: 'text/html',
            js: 'text/javascript',
            css: 'text/css',
            json: 'application/json',
            svg: 'image/svg+xml',
            woff2: 'font/woff2',
            png: 'image/png',
          }
        if (!existsSync(f)) {
          res.writeHead(404)
          return res.end()
        }
        if (f.includes('/__snap__/')) {
          res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "script-src 'none'" })
          return res.end(readFileSync(f))
        }
        const SW = `(function(){var w=console.warn;console.warn=function(){if(!/Runtime config is deprecated/.test(String(arguments[0])))w.apply(console,arguments)}})();(function(){var c=navigator.serviceWorker;if(!c)return;var r=c.register.bind(c),base=location.pathname.replace(/[^/]*$/,'');c.register=function(u,o){try{if(/mockServiceWorker\\.js$/.test(new URL(u,location.href).pathname))o=Object.assign({},o,{scope:base})}catch(e){}return r(u,o)};var g=c.getRegistrations.bind(c),at=location.origin+base;c.getRegistrations=function(){return g().then(function(l){return l.filter(function(x){return x.scope===at})})}})()`
        res.writeHead(200, { 'content-type': T[ext] ?? 'application/octet-stream' })
        return res.end(
          ext === 'html'
            ? readFileSync(f, 'utf8').replace(/<head[^>]*>/i, (h) => `${h}<script>${SW}</script>`)
            : readFileSync(f),
        )
      }
    }
    // Design: the list, a repository's baseline, a PR's capture, and the made-up screens themselves
    // Standup: three projects, one that skips "blocked" (its line crosses the empty stage), one with something in each
    if (p === '/standup' && process.env.MOCK_STANDUP === 'fail')
      return json(res, { error: 'The server did not answer' }, 500)
    if (p === '/standup' && process.env.MOCK_STANDUP === 'empty')
      return json(res, {
        since:
          new URL(req.url, 'http://x').searchParams.get('since') ?? new Date(Date.now() - 86_400_000).toISOString(),
        text: '',
        notes: {},
        did: [],
        blockers: [],
        next: [],
      })
    // your own lines, kept per day as the server keeps them; a past day (?until) has no blockers or plan, as the server says
    if (req.method === 'POST' && p === '/standup/notes') {
      const b = await bodyOf(req)
      standupNotes[b.day] = { ...standupNotes[b.day], [b.part]: b.lines }
      return json(res, { ok: true, notes: standupNotes[b.day] })
    }
    if (req.method === 'POST' && p === '/standup/write') {
      await new Promise((r) => setTimeout(r, 1500))
      standupWritten = {
        day: 'x',
        teams: [],
        since: '',
        key: '',
        at: new Date().toISOString(),
        costUsd: 0.004,
        tickets: 5,
        text: 'What I did\n- Opened the PR for AC-200 and merged AC-201 on seat pausing.\n- Reviewed AC-310 for the desktop app.\nBlockers\n- AC-205 waits on an answer from product.\nWhat I will do\n- Keep going on AC-206.\n- Pick up AC-311 and review AC-312.',
      }
      return json(res, standupWritten)
    }
    if (p === '/standup')
      return json(res, {
        since:
          new URL(req.url, 'http://x').searchParams.get('since') ?? new Date(Date.now() - 86_400_000).toISOString(),
        text: '',
        notes:
          standupNotes[new URL(req.url, 'http://x').searchParams.get('day') ?? ''] ??
          (process.env.MOCK_STANDUP === 'bare' ? {} : { did: ['Call with billing about proration'] }),
        written: standupWritten && { ...standupWritten, stale: false },
        did: [
          {
            id: 'AC-200',
            title: 'Read the diff and checked how billing handles a paused seat',
            lead: 'Opened the PR for',
            project: 'Seat pausing',
          },
          { id: 'AC-201', title: 'Proration path before it changes', lead: 'Merged', project: 'Seat pausing' },
          {
            id: 'AC-310',
            title: 'Desktop: admin view of members',
            lead: 'Reviewed',
            project: 'Acme for Desktop',
            review: true,
          },
          { id: 'AC-405', title: 'Flaky checkout test', lead: 'Fixed' },
        ],
        blockers: new URL(req.url, 'http://x').searchParams.get('until')
          ? []
          : [
              {
                id: 'AC-205',
                title: 'Paused member still gets product emails?',
                why: 'An answer is owed on Linear',
                kind: 'answer',
                project: 'Seat pausing',
              },
            ],
        next: new URL(req.url, 'http://x').searchParams.get('until')
          ? []
          : [
              { kind: 'continue', id: 'AC-206', title: 'Owner pauses their own seat', project: 'Seat pausing' },
              { kind: 'pickup', id: 'AC-311', title: 'Desktop: invite flow', project: 'Acme for Desktop' },
              { kind: 'review', id: 'AC-312', title: 'Desktop: settings page', project: 'Acme for Desktop' },
            ],
      })
    if (p === '/standup/days') return json(res, { at: [] })
    // the Board's Business lens: #107 has its domain written (MOCK_NODOMAIN=1: none yet); every other PR has none
    if (/^\/prs\/[^/]+\/domain$/.test(p) && req.method === 'GET')
      return json(res, {
        domain: decodeURIComponent(p).includes('#107/') && !process.env.MOCK_NODOMAIN ? mockDomain : null,
        stale: false,
        writing: false,
        explained: true,
      })
    if (/^\/prs\/[^/]+\/domain$/.test(p) && req.method === 'POST') return json(res, { ok: true })
    if (p === '/visuals')
      return json(res, {
        joined: true,
        repos: [
          {
            repo: 'ylkhayat/elbuffeh',
            mode: 'auto',
            baseline:
              process.env.MOCK_MAP === 'none'
                ? undefined
                : {
                    sha: baseline.sha,
                    at: baseline.at,
                    count: PARTS.length,
                    thumb: 'board-s1.png',
                    ...(process.env.MOCK_MAP ? {} : { screens: SCREENS.length, domains: 3 }),
                  },
            fromApp: false,
          },
        ],
        prs: [
          {
            ...prView,
            latest: {
              sha: prSet.sha,
              at: prSet.at,
              summary: prSet.summary,
              count: prSet.shots.length,
              thumb: 'board-s1.png',
            },
          },
        ],
        tickets: [
          {
            id: 'ELBU-3',
            title: 'Learner creates a course with a language and level',
            labels: ['design'],
            url: '#',
            prs: [prView.id],
          },
        ],
      })
    // MOCK_MAP: the blueprint's page before its map: none (nothing set up), stories (its components, no screens), running (the map being made), bare (the answer is only {sets: []})
    if (p === '/visuals/repos/ylkhayat/elbuffeh' && process.env.MOCK_MAP === 'bare') return json(res, { sets: [] }) // an answer with nothing in it but the empty list: the page must still say what is missing
    if (p === '/visuals/repos/ylkhayat/elbuffeh') {
      const m = process.env.MOCK_MAP,
        stories = { ...baseline, shots: baseline.shots.filter((x) => !x.domain) }
      return json(res, {
        repo: 'ylkhayat/elbuffeh',
        mode: 'auto',
        sets: m === 'none' ? [] : m ? [stories] : [baseline],
        task:
          m === 'none'
            ? undefined
            : m === 'running'
              ? {
                  state: 'running',
                  board: true,
                  machine: 'macbookpro',
                  prUrl: 'https://github.com/ylkhayat/elbuffeh/pull/22',
                }
              : { state: 'done', prUrl: 'https://github.com/ylkhayat/elbuffeh/pull/22' },
      })
    }
    if (p === '/visuals/setup/ylkhayat/elbuffeh/activity' && process.env.MOCK_MAP === 'running')
      return json(res, [
        {
          at: new Date().toISOString(),
          kind: 'text',
          text: 'Step 1 is done: the stories are committed and pushed at c6343c9. Now writing the screens as a storyline, domain by domain.',
        },
      ])
    if (decodeURIComponent(p) === `/prs/${prView.id}/visuals`) return json(res, { ...prView, sets: [prSet] })
    if (p.startsWith('/visuals/') && p.endsWith('/activity')) return json(res, [])
    // a baseline's Storybook, made up: each story's page drawn live from the same boxes (a dot blinks: it is a page)
    if (/^\/visuals\/sb\/.+\/iframe\.html$/.test(p)) {
      const sc = SCREENS.find((x) => x.id === new URL(req.url, 'http://x').searchParams.get('id'))
      res.writeHead(sc ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' })
      return res.end(
        sc
          ? `<!doctype html><body style="margin:0;background:#fbfbfc;font:13px system-ui;position:relative;width:1280px;height:800px;overflow:hidden">${sc.boxes
              .filter(([n]) => n !== 'AppShell')
              .map(
                ([n, x, y, w, h]) =>
                  `<div style="position:absolute;left:${x}%;top:${y}%;width:${w}%;height:${h}%;box-sizing:border-box;border-radius:10px;border:1px solid hsl(${HUE[n] ?? 0} 35% 78%);background:hsl(${HUE[n] ?? 0} 60% ${n === 'Button' ? 62 : 94}%);padding:10px;color:hsl(${HUE[n] ?? 0} 30% 35%);overflow:hidden">${w > 12 ? n : ''}</div>`,
              )
              .join(
                '',
              )}<b style="position:absolute;left:16%;bottom:14px;font:600 26px system-ui;color:#e0338a">LIVE PAGE · ${sc.domain} · ${sc.variant}</b><p style="position:absolute;left:33%;top:46%;margin:0;font:12px system-ui;color:#555">Small print, to see how sharp it stays when enlarged.</p><style>@keyframes b{to{opacity:.2}}</style></body>`
          : '',
      )
    }
    if (p === '/visuals/image') {
      const f = new URL(req.url, 'http://x').searchParams.get('f') ?? '',
        sc = SCREENS.find((x) => f === `board-${x.id}.png`),
        part = /^part-(\w+)\.png$/.exec(f)?.[1]
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'max-age=3600' })
      return res.end(sc ? draw(sc.boxes) : draw([[part ?? 'Button', 8, 14, 84, 72]], 640, 360))
    }
    // MOCK_CODEBASE=1|running|failed: the codebase map of acme/app (none: not mapped yet); running/failed also say the task over health
    // the Codebase view's left column: one row per repository of the setup (several with MOCK_ORGS=1), the first one mapped
    if (p === '/base')
      return json(
        res,
        Object.keys(setupMock.config.repos).map((repo, i) => ({
          repo,
          ...(i === 0
            ? {
                meta: {
                  branch: 'main',
                  sha: 'c0ffee1deadbeef',
                  mappedAt: new Date(Date.now() - 36e5).toISOString(),
                  folders: 24,
                },
              }
            : {}),
        })),
      )
    const cb = process.env.MOCK_CODEBASE && process.env.MOCK_CODEBASE !== 'none' // none: the 404 the real server sends before a first map
    if (p === '/base/plan')
      return json(res, {
        folders: 24,
        known: cb ? 24 : 0,
        toMap: cb ? 0 : 24,
        systems: true,
        estimateUsd: 0.8,
        complete: !!cb,
        mapped: !!cb,
      })
    if (p === '/codebase' && process.env.MOCK_CODEBASE === 'none')
      return json(res, { error: 'acme/app is not mapped yet' }, 404)
    if (p === '/codebase' && process.env.MOCK_CODEBASE === 'err') return json(res, { error: 'git failed' }, 500)
    if (p === '/codebase' && cb && process.env.MOCK_CODEBASE !== 'nofail') {
      const f = (files, children = [], summary) => ({ children, files, summary, deeper: 0 })
      return json(res, {
        meta: {
          branch: 'main',
          sha: 'c0ffee1',
          mappedAt: new Date().toISOString(),
          folders: 24,
          costUsd: 0.8,
          complete: process.env.MOCK_CODEBASE === '1',
        },
        skeleton: {
          signature: 'apps/web,apps/api,libs/ui',
          actors: [{ id: 'learner', name: 'Learner', description: 'Takes courses and sees their progress' }],
          systems: [
            {
              id: 'web',
              name: 'Web app',
              kind: 'app',
              paths: ['apps/web'],
              summary: 'The learner-facing site: courses, lessons and progress',
              businessRole: 'Where learners study',
            },
            {
              id: 'api',
              name: 'API',
              kind: 'service',
              paths: ['apps/api'],
              summary: 'Courses, accounts and billing over HTTP',
            },
            { id: 'ui', name: 'UI kit', kind: 'lib', paths: ['libs/ui'], summary: 'Shared components and tokens' },
          ],
          edges: [
            { from: 'web', to: 'api', kind: 'http', label: 'calls' },
            { from: 'web', to: 'ui', kind: 'import', label: 'uses' },
          ],
        },
        folders: {
          '': f(0, ['apps', 'libs', 'docs']),
          apps: f(0, ['apps/web', 'apps/api']),
          'apps/web': f(120, ['apps/web/pages'], 'Pages and routes'),
          'apps/web/pages': f(30, [], 'One file per route'),
          'apps/api': f(80, [], 'Endpoints'),
          libs: f(0, ['libs/ui']),
          'libs/ui': f(40, [], 'Components'),
          docs: f(12, [], undefined),
        },
        edges: {},
        systemEdges: [
          { from: 'apps/web', to: 'apps/api', count: 14 },
          { from: 'apps/web', to: 'libs/ui', count: 33 },
        ],
      })
    }
    // MOCK_TOKENS=1|fail: the tokens page's read (a small book), or a read that fails
    if (process.env.MOCK_TOKENS && p === '/visuals/tokens/ylkhayat/elbuffeh')
      return process.env.MOCK_TOKENS === 'fail'
        ? json(res, { error: 'Could not read the Storybook' }, 500)
        : json(res, {
            repo: 'ylkhayat/elbuffeh',
            sha: 'c0ffee1',
            books: [
              {
                book: 'rumanna',
                themes: ['default', 'dark'],
                tokens: [
                  { name: '--accent', kind: 'color', values: { default: '#d6338a', dark: '#f06ab0' }, uses: 41 },
                  { name: '--surface', kind: 'color', values: { default: '#ffffff', dark: '#1b1b22' }, uses: 80 },
                  { name: '--text', kind: 'color', values: { default: '#1c1c24', dark: '#ececf1' }, uses: 120 },
                  { name: '--radius-card', kind: 'radius', values: { default: '14px' }, uses: 22 },
                  { name: '--space-3', kind: 'spacing', values: { default: '12px' }, uses: 60 },
                  { name: '--font-body', kind: 'font', values: { default: 'Inter, sans-serif' }, uses: 4 },
                ],
              },
            ],
          })
    if (process.env.MOCK_TOKENS && p === '/visuals/tokens/ylkhayat/elbuffeh/draft')
      return json(res, { changes: [], turns: [] })
    if (p === '/setup')
      return json(res, {
        checks: { github: { ok: true, detail: 'Signed in as me' }, crit: { ok: true, detail: '' } },
        ...setupMock,
      })
    // MOCK_PLANS=none: no plans at all; =more: a third one being drafted (nothing on its board yet)
    const drafting = {
      id: 'p3',
      title: 'Referral programme',
      method: 'agile',
      at: new Date().toISOString(),
      costUsd: 0,
      brief: 'Let customers invite friends and both get a month free. Fraud must be handled.',
      links: [],
      nodes: [],
      busy: true,
      live: 'Reading the brief and how invites work in the code...',
      messages: [{ who: 'you', text: 'Break this down.', at: new Date().toISOString() }],
    }
    if (p === '/plans/p3') return json(res, drafting)
    if (p === '/plans' && process.env.MOCK_PLANS === 'none') return json(res, { plans: [] })
    if (p === '/plans')
      return json(res, {
        plans: [plan, big, ...(process.env.MOCK_PLANS === 'more' ? [drafting] : [])].map((x) => ({
          id: x.id,
          title: x.title,
          method: x.method,
          count: x.nodes.length,
          made: x.id === 'p3' ? 0 : 8,
          at: x.at,
          busy: x.busy,
          standing:
            x.id === 'p1'
              ? { total: 8, done: 3, started: 2, state: 'doing', from: 'linear' }
              : x.id === 'p2'
                ? { total: 14, done: 0, started: 0, state: 'todo', from: 'linear' }
                : { total: 0, done: 0, started: 0, state: 'draft' },
          now: x.id === 'p1' ? 'waiting' : x.id === 'p2' ? 'waiting' : 'draft',
          waits: x.id === 'p1' ? ['Identity and sign-in'] : x.id === 'p2' ? [plan.title] : [],
          ties:
            x.id === 'p1'
              ? [
                  { to: 'p2', kind: 'feeds' },
                  { to: 'p3', kind: 'needs' },
                ]
              : x.id === 'p3'
                ? [{ to: 'p2', kind: 'parallel' }]
                : undefined,
        })),
      })
    if (/^\/plans\/p\d\/tracker$/.test(p)) return json(res, { ...plan })
    if (/^\/plans\/p\d\/ask$/.test(p)) {
      const at = new Date().toISOString()
      return json(res, {
        ...plan,
        messages: [
          ...plan.messages,
          { who: 'you', text: (await bodyOf(req))?.text ?? 'What does it deliver?', at, quick: true },
          {
            who: 'agent',
            text: 'It delivers pause and resume for a member seat. Order: pause first, then resume, then the filter. Still open: what a paused member sees when they try to sign in.',
            at,
            quick: true,
          },
        ],
      })
    }
    if (p === '/plans/p2') return json(res, big)
    if (p === '/plans/p1')
      return json(res, {
        ...plan,
        ties: [{ to: 'p2', kind: 'feeds' }],
        tied: [
          {
            id: 'p2',
            title: 'Acme for Desktop: Administration',
            says: 'feeds into',
            kind: 'feeds',
            mine: true,
            standing: { total: 14, done: 0, started: 0, state: 'todo', from: 'linear' },
          },
          {
            id: 'p3',
            title: 'Identity and sign-in',
            says: 'depends on',
            kind: 'needs',
            mine: true,
            own: false,
            from: 'linear',
            why: 'ID-12 blocks WA-431',
            standing: { total: 6, done: 4, started: 1, state: 'doing', from: 'linear' },
          },
        ],
        flow: {
          standing: { total: 8, done: 3, started: 2, state: 'doing', from: 'linear' },
          waits: [
            {
              id: 'p3',
              title: 'Identity and sign-in',
              standing: { total: 6, done: 4, started: 1, state: 'doing', from: 'linear' },
            },
          ],
          opens: [],
          step: 1,
          now: 'waiting',
        },
      })
    if (p === '/plans/projects')
      return json(res, {
        projects: [
          { id: 'a', name: 'Desktop: Administration', mine: true, targetDate: '2026-12-20' },
          { id: 'b', name: 'A good MCP', lead: 'Jonas', mine: false },
        ],
      })
    if (p === '/plans/teams') return json(res, { teams: [{ id: 't1', key: 'WA', name: 'Web App' }] })
    if (/^\/plans\/p\d\/checks$/.test(p)) return json(res, { org: 'acme', tracker: 'linear', profile: { off: true } })
    if (p === '/plan-rules') return json(res, { status: 'auto', priorities: [2, 3, 4], titleMax: 70, estimates: true })
    if (p === '/roles')
      return json(res, {
        joined: ['developer', 'product', 'design'],
        setups: {},
        base: { review: '/concierge-review {number}', revise: '', exec: '', plan: 'concierge-plan' },
        owners: {},
      })
    if (p === '/skills')
      return json(res, [
        { name: 'concierge-plan', invoke: '/concierge-plan', source: 'yours', command: '/concierge-plan' },
      ])
    // Running and Skills fixtures (MOCK_RUNNING=none: nothing running; MOCK_RUNNING=many, or a page opened with ?mock=many: ~25 runs on
    // ~20 worktrees, for the Agents graph's density; MOCK_SKILLS=fail: the read fails)
    if (req.method === 'POST' && /^\/(prs|exec)\/.+\/(background\/stop|cancel|dismiss|resume-terminal)$/.test(p)) {
      const what = p.split('/').pop()
      return json(
        res,
        what === 'stop'
          ? { stopped: 1 }
          : what === 'resume-terminal'
            ? { ok: true, opened: true, command: 'claude --resume mock-session-1' }
            : { ok: true },
      )
    }
    if (p === '/running') {
      const ago = (m) => new Date(Date.now() - m * 60_000).toISOString(),
        none = process.env.MOCK_RUNNING === 'none'
      const many = process.env.MOCK_RUNNING === 'many' || /[?&]mock=many\b/.test(req.headers.referer ?? '')
      const LONG = 'studio-with-a-very-long-machine-name-that-keeps-going.tailnet-example.ts.net'
      const slot = (machine, repo, n, o = {}) => ({
        machine,
        repo,
        slot: n,
        path: `/wt/${machine}/${repo.split('/').pop()}/pool-${n}`,
        busy: false,
        since: ago(40 * n),
        ...o,
      })
      // every state of the Agents view: the keys are the server's (a PR run is its id; a ticket run is exec:<run id>). The run that asked a
      // question (a PR of the list: its flow says "asks") and the failed ticket (AC-207) are the Inbox's own items; `parent` is a side quest
      const asks = listPrs[2]?.id ?? 'acme/app#102'
      const run = (key, kind, id, label, state, since, o = {}) => ({
        key,
        kind,
        id,
        label,
        state,
        since: ago(since),
        tasks: 0,
        ended: 0,
        ...o,
      })
      // what a run started: helpers (agents) with a task id, and what a helper ran itself (parent: that task id)
      const kid = (id, kind, cmd, at, o = {}) => ({ id, kind, cmd, at: ago(at), ...o })
      const jobs = {
        on: 'macbookpro',
        hosts: [
          { name: 'macbookpro', up: true, here: true },
          { name: 'studio', up: true, here: false },
          { name: LONG, up: false, here: false },
        ],
      }
      if (none)
        return json(res, {
          runs: [],
          slots: [slot('macbookpro', 'acme/web', 1), slot('macbookpro', 'acme/web', 2), slot('studio', 'acme/web', 1)],
          jobs,
        })
      if (many) {
        const titles = [
          'Pause a seat',
          'Invite flow',
          'Seat export',
          'Proration column',
          'Billing eval',
          'Flaky checkout',
          'Email digest',
          'Audit log',
          'Policy sync',
          'Usage meter',
          'Refund path',
          'Team roles',
        ]
        const states = ['running', 'running', 'running', 'done', 'queued', 'running', 'done', 'running', 'done', 'done']
        const machinesM = ['macbookpro', 'studio', LONG]
        const runs = [],
          slots = []
        for (let i = 0; i < 26; i++) {
          const n = 7000 + i,
            key = `acme/web#${n}`,
            st = states[i % states.length],
            m = machinesM[i % 3]
          const o = {
            machine: m,
            doing: st === 'running' ? ['Reviewing', 'Implementing', 'Revising'][i % 3] : undefined,
            costUsd: st === 'running' ? 0.2 + i / 10 : undefined,
          }
          if (st === 'running' && i % 4 === 0)
            o.kids = [
              kid(`h${i}a`, 'agent', 'Check the proration edge cases', 20, { task: `t${i}a` }),
              kid(`c${i}a`, 'shell', 'pnpm vitest run billing', 12),
              kid(`c${i}b`, 'shell', 'pnpm typecheck', 5, { parent: `t${i}a` }),
            ]
          if (st === 'done' && i % 3 === 0)
            o.watches = [{ id: `w${i}`, check: `CI on #${n}`, then: 'revise', until: ago(-40), at: ago(5) }]
          runs.push(run(key, 'pr', key, `#${n} ${titles[i % titles.length]}`, st, 5 + i * 7, o))
          if (st === 'running')
            slots.push(
              slot(m, 'acme/web', slots.filter((x) => x.machine === m).length + 1, {
                busy: true,
                run: key,
                pr: key,
                ref: `origin/b-${n}`,
                since: ago(5 + i * 7),
              }),
            )
        }
        for (const m of machinesM) for (let k = 0; k < 3; k++) slots.push(slot(m, 'acme/api', k + 1))
        return json(res, { jobs, runs, slots })
      }
      return json(res, {
        jobs,
        runs: [
          run(
            'acme/web#6001',
            'pr',
            'acme/web#6001',
            '#6001 Pause a seat without losing the proration history across a very long title that keeps going',
            'running',
            74,
            {
              machine: 'macbookpro',
              tasks: 4,
              ended: 1,
              helpers: 3,
              doing: 'Reviewing',
              costUsd: 1.24,
              session: 'mock-session-1',
              kids: [
                kid(
                  'b1',
                  'detached',
                  'nohup pnpm vitest run --project billing --reporter verbose > /tmp/billing.log 2>&1 &',
                  38,
                ),
                kid('h1', 'agent', 'Read the billing logs for the last 30 days', 37, { task: 'task-h1' }),
                kid('h2', 'agent', 'Check the proration edge cases', 30, { task: 'task-h2' }),
                kid('h2c1', 'shell', 'pnpm vitest run server/billing/prorate.test.ts', 22, { parent: 'task-h2' }),
                kid('h2c2', 'shell', 'pnpm typecheck', 21, { parent: 'task-h2' }),
                kid('h3', 'agent', 'Draft the reply to the reviewer', 12, { task: 'task-h3' }),
                kid('b3', 'shell', 'pnpm typecheck', 90, { endedAt: new Date(Date.now() - 30e3).toISOString() }),
              ],
            },
          ),
          run('acme/web#6002', 'pr', 'acme/web#6002', '#6002 Desktop: invite flow', 'queued', 3),
          run(
            'exec:run-AI-1114',
            'exec',
            'AI-1114',
            'AI-1114: Paused member still gets product emails',
            'running',
            30,
            {
              machine: 'studio',
              doing: 'Implementing',
              costUsd: 0.62,
              session: 'mock-session-2',
              tasks: 1,
              kids: [kid('d1', 'detached', 'nohup pnpm dev --port 4400 > /tmp/dev.log &', 25)],
            },
          ),
          run('exec:run-side-1', 'exec', 'run-side-1', 'Stack pass: Check the flaky checkout test', 'running', 9, {
            machine: LONG,
            role: 'side',
            parent: 'acme/web#6001',
            doing: 'Looking into a flaky test',
            tasks: 1,
            kids: [kid('s1', 'shell', 'pnpm playwright test checkout --repeat-each 20', 6)],
          }),
          run(asks, 'pr', asks, `#${asks.split('#')[1]} Pause a seat: the agent asked about the flag`, 'done', 55, {
            tasks: 1,
            machine: 'studio',
            kids: [kid('a1', 'shell', 'pnpm storybook --ci', 50)],
          }),
          run('exec:run-AC-207', 'exec', 'AC-207', 'AC-207: Export the invoices as CSV', 'done', 200, { ended: 1 }),
          run('acme/web#5980', 'pr', 'acme/web#5980', '#5980 Billing eval suite', 'done', 45, {
            machine: 'macbookpro',
            watches: [
              {
                id: 'w2',
                check: 'the eval on #5980',
                then: 'revise',
                until: ago(-30),
                at: ago(40),
                run: 'pnpm eval --suite billing',
                log: '/tmp/eval-billing.log',
                on: 'studio',
                error: 'studio refused it: no space left on the disk',
              },
            ],
          }),
          run('acme/web#5970', 'pr', 'acme/web#5970', '#5970 Seat export, end to end', 'done', 25, {
            machine: 'macbookpro',
            watches: [
              {
                id: 'w3',
                check: 'the e2e run',
                then: 'revise',
                until: ago(-90),
                at: ago(8),
                run: 'pnpm test:e2e --project seats',
                log: '/tmp/e2e-seats.log',
                on: 'macbookpro',
              },
            ],
          }),
          run('acme/web#5960', 'pr', 'acme/web#5960', '#5960 Rename the proration column', 'done', 15, {
            watches: [{ id: 'w1', check: 'CI on #5960', then: 'revise', until: ago(-60), at: ago(5) }],
          }),
          run('acme/web#5990', 'pr', 'acme/web#5990', '#5990 Flaky checkout test', 'done', 180, { ended: 1 }),
        ],
        slots: [
          slot('macbookpro', 'acme/web', 1, {
            busy: true,
            run: 'acme/web#6001',
            pr: 'acme/web#6001',
            label: '#6001 Pause a seat',
            ref: 'origin/pause-seat',
          }),
          slot('macbookpro', 'acme/web', 2, {
            busy: true,
            run: 'acme/web#5970',
            pr: 'acme/web#5970',
            ref: 'origin/seat-export',
          }),
          slot('macbookpro', 'acme/web', 3),
          slot('macbookpro', 'acme/web', 0, { adhoc: true, path: '/wt/macbookpro/review-pr-5960', since: ago(300) }),
          slot('studio', 'acme/web', 1, { busy: true, run: 'exec:run-AI-1114', ref: 'origin/AI-1114-emails' }),
          slot('studio', 'acme/api', 1),
          slot('studio', 'acme/web', 2, { busy: true, run: 'acme/web#5980', pr: 'acme/web#5980' }),
          slot(LONG, 'acme/web', 1, { busy: true, run: 'exec:run-side-1', since: ago(9) }),
          slot(LONG, 'acme/web', 2, { since: ago(600) }),
          ...Array.from({ length: Number(process.env.MOCK_SLOTS ?? 0) }, (_, i) => slot('studio', 'acme/web', i + 3)),
        ],
      })
    }
    // what a run left running (its background commands), and a job's output, for the Agents view's terminals
    if (/^\/(prs|exec)\/.+\/background$/.test(p))
      return json(res, {
        procs: [],
        tasks: [
          {
            id: 'b1',
            kind: 'detached',
            alive: true,
            outlived: false,
            pids: [101],
            cpu: 14,
            mb: 230,
            at: new Date(now - 38 * 60e3).toISOString(),
            cmd: 'nohup pnpm vitest run --project billing --reporter verbose > /tmp/billing.log 2>&1 &',
            output: '/tmp/billing.log',
            tail: Array.from(
              { length: 14 },
              (_, i) => `  ✓ billing/proration step ${i + 1} of 40 (${(i * 0.7).toFixed(1)}s)`,
            ).join('\n'),
          },
          {
            id: 'h1',
            kind: 'agent',
            alive: true,
            outlived: false,
            pids: [],
            cpu: 0,
            mb: 0,
            at: new Date(now - 37 * 60e3).toISOString(),
            cmd: 'Read the billing logs for the last 30 days',
            task: 'task-h1',
          },
          {
            id: 'h2',
            kind: 'agent',
            alive: true,
            outlived: false,
            pids: [],
            cpu: 0,
            mb: 0,
            at: new Date(now - 30 * 60e3).toISOString(),
            cmd: 'Check the proration edge cases',
            task: 'task-h2',
          },
          {
            id: 'h2c1',
            kind: 'shell',
            alive: true,
            outlived: false,
            pids: [202],
            cpu: 63,
            mb: 410,
            parent: 'task-h2',
            at: new Date(now - 22 * 60e3).toISOString(),
            cmd: 'pnpm vitest run server/billing/prorate.test.ts',
            tail: Array.from({ length: 9 }, (_, i) => ` ✓ prorate › case ${i + 1}`).join('\n'),
          },
          {
            id: 'h2c2',
            kind: 'shell',
            alive: true,
            outlived: false,
            pids: [203],
            cpu: 88,
            mb: 620,
            parent: 'task-h2',
            at: new Date(now - 21 * 60e3).toISOString(),
            cmd: 'pnpm typecheck',
            tail: 'tsc --noEmit -p .',
          },
          {
            id: 'd1',
            kind: 'detached',
            alive: true,
            outlived: false,
            pids: [301],
            cpu: 3,
            mb: 180,
            at: new Date(now - 25 * 60e3).toISOString(),
            cmd: 'nohup pnpm dev --port 4400 > /tmp/dev.log &',
            tail: 'VITE ready in 812 ms\n  ➜  Local: http://localhost:4400/',
          },
          {
            id: 's1',
            kind: 'shell',
            alive: true,
            outlived: false,
            pids: [401],
            cpu: 41,
            mb: 520,
            at: new Date(now - 6 * 60e3).toISOString(),
            cmd: 'pnpm playwright test checkout --repeat-each 20',
            tail: Array.from({ length: 8 }, (_, i) => `  ✓ checkout.spec.ts:12 › pays (run ${i + 1})`).join('\n'),
          },
          {
            id: 'a1',
            kind: 'shell',
            alive: true,
            outlived: false,
            pids: [501],
            cpu: 2,
            mb: 140,
            at: new Date(now - 50 * 60e3).toISOString(),
            cmd: 'pnpm storybook --ci',
            tail: 'Storybook 8 started on :6006',
          },
          {
            id: 'b3',
            kind: 'shell',
            alive: false,
            outlived: false,
            pids: [],
            cpu: 0,
            mb: 0,
            at: new Date(now - 90 * 60e3).toISOString(),
            endedAt: new Date(now - 60 * 60e3).toISOString(),
            cmd: 'pnpm typecheck',
            tail: 'tsc --noEmit\nFound 0 errors.',
          },
        ],
      })
    if (p === '/jobs/tail')
      return json(res, { tail: Array.from({ length: 12 }, (_, i) => `running case ${i + 1} of 60 … ok`).join('\n') })
    if (/^\/exec\/run-[^/]+\/activity$/.test(p)) return feedJson(res, p)
    if (p === '/method' && process.env.MOCK_SETTINGS === 'empty')
      return json(res, { features: [{ label: 'Plans', skill: 'concierge-plan' }] })
    if (p === '/skills/advice') return json(res, { busy: false })
    if (p === '/skills/view' && process.env.MOCK_SKILLS !== 'fail') {
      const day = (i) => new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10),
        per = (k) =>
          Object.fromEntries(
            Array.from({ length: 30 }, (_, i) => [
              day(i),
              Math.max(0, Math.round(k * (1 + Math.sin(i * 1.3)) * (i < 15 ? 1.4 : 0.7))),
            ]).filter(([, n]) => n),
          )
      const row = (name, runs, score, verdict, k, extra = {}) => ({
        name,
        runs,
        done: Math.round(runs * 0.9),
        failed: 1,
        cancelled: 0,
        costUsd: runs * 0.31,
        turns: 14,
        steers: runs,
        refusedRuns: 1,
        followed: 2,
        lastAt: new Date().toISOString(),
        kinds: {},
        score,
        verdict,
        reasons: verdict === 'fix' ? ['Often run again', 'Tools refused'] : [],
        recent: [],
        perDay: per(k),
        before: 0,
        source: 'mine',
        tokens: 1800 + runs * 20,
        ...extra,
      })
      const skills = [
        row('concierge-review', 64, 91, 'good', 2),
        row('concierge-revise', 41, 78, 'watch', 1.4),
        row('concierge-plan', 22, 62, 'fix', 0.8),
        row('concierge-exec-with-a-very-long-skill-name', 9, 88, 'good', 0.3, { source: 'company' }),
        row('commit', 2, 70, 'few', 0.1),
      ]
      return json(res, {
        days: 30,
        runs: 160,
        withSkill: 138,
        skills,
        installed: [
          ...skills.map((s) => ({ name: s.name, source: s.source, tokens: s.tokens })),
          { name: 'old-helper', source: 'mine', tokens: 900 },
        ],
        perDay: per(5),
        advice: [
          {
            kind: 'modify',
            skill: 'concierge-plan',
            title: 'Tighten concierge-plan',
            why: 'Runs are redone within two hours more than most; its steps ask for the same thing twice.',
          },
        ],
      })
    }
    // Settings pages with real content: accounts, machines, skills, connections (MOCK_SETTINGS=empty leaves them failing as before)
    if (process.env.MOCK_SETTINGS !== 'empty' && req.method === 'GET') {
      const now = Math.floor(Date.now() / 1000),
        day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10)
      const accounts = [
        {
          id: 'claude',
          label: 'Claude',
          kind: 'claude',
          builtIn: true,
          models: { large: 'Opus', small: 'Haiku' },
          available: true,
          signedIn: true,
          plan: { which: 'five', w: { resetsAt: now + 7200 } },
          who: { email: 'me@acme.com', org: 'Acme', tier: 'Max', byToken: false },
          today: { usd: 4.2, input: 820000, output: 96000, runs: 7 },
        },
        {
          id: 'claude-2',
          label: 'Claude (work)',
          kind: 'claude',
          builtIn: false,
          models: { large: 'Opus', small: 'Haiku' },
          available: false,
          why: 'At its limit until 18:40',
          limitedUntil: now + 3600,
          signedIn: true,
          who: {
            email: 'me@work.io',
            tier: 'Pro',
            byToken: true,
            tokenSet: new Date(Date.now() - 9 * 864e5).toISOString(),
          },
          fallbackToken: { set: 'sk-ant-…x9', inUse: false, everywhere: true },
          today: { usd: 1.1, input: 200000, output: 30000, runs: 3 },
        },
        {
          id: 'openai',
          label: 'OpenAI',
          kind: 'openai',
          builtIn: true,
          models: { large: 'gpt-5', small: 'gpt-5-mini' },
          available: true,
          openai: 'chatgpt',
          signedIn: true,
          today: { usd: 0, input: 0, output: 0, runs: 0 },
        },
        {
          id: 'llama',
          label: 'Llama',
          kind: 'llama',
          builtIn: true,
          models: { small: 'llama3.1' },
          available: true,
          llama: { up: false, models: [] },
          signedIn: true,
          today: { usd: 0, input: 0, output: 0, runs: 0 },
        },
      ]
      if (p === '/providers')
        return json(res, {
          use: { review: 'claude', revise: 'claude', exec: 'claude-2', small: 'claude' },
          fallback: ['claude', 'claude-2', 'openai'],
          budgets: { 'claude-2': 5 },
          stopAt: 90,
          login: { claude: { done: true, ok: true } },
          routing: [
            ['review', 'Claude'],
            ['revise', 'Claude'],
            ['exec', 'Claude (work)'],
            ['small', 'Claude'],
          ].map(([work, label]) => ({
            work,
            chosen: work === 'exec' ? 'claude-2' : 'claude',
            using: work === 'exec' ? 'claude' : 'claude',
            label: work === 'exec' ? 'Claude' : label,
            chosenLabel: label,
            stuck: false,
            ...(work === 'exec' ? { why: 'At its limit until 18:40', until: now + 3600 } : {}),
          })),
          accounts,
        })
      if (p === '/usage/accounts')
        return json(
          res,
          accounts.map((a, i) => ({
            id: a.id,
            label: a.label,
            kind: a.kind,
            using: i === 0,
            windows:
              a.kind === 'claude'
                ? {
                    five: { used: i ? 0.96 : 0.41, resetsAt: now + 7200 },
                    seven: { used: i ? 0.62 : 0.33, resetsAt: now + 4 * 86400 },
                  }
                : undefined,
            days: [6, 5, 4, 3, 2, 1, 0].map((n) => ({
              day: day(n),
              usd: i === 0 ? (n * 1.3) % 5 : i === 1 ? 0.8 : 0,
              input: 1e5,
              output: 2e4,
              runs: i < 2 ? 3 : 0,
            })),
          })),
        )
      if (p === '/load' && STATUS) {
        const bad = STATUS === 'degraded'
        return json(res, {
          tools: 0,
          runs: [
            { key: 'a', label: 'Review #102', machine: 'studio' },
            { key: 'b', label: 'Ship AC-200', machine: 'studio' },
            { key: 'c', label: 'Revise #103', machine: 'macbook-air' },
          ],
          strays: 0,
          queued: bad ? 3 : 0,
          crit: [],
          machine: { cores: 12, freeMb: bad ? 900 : 9000, diskFreeGb: 380, diskGb: 994 },
          total: { cpu: bad ? 1000 : 310, usedMb: 19000, cores: 12, mb: 32768, freeMb: 9000 },
          machines: [
            { name: 'studio', up: true, slots: 3, running: 2, freeMb: 9000 },
            { name: 'macbook-air', up: true, slots: 2, running: 1, freeMb: 4000 },
            { name: 'mini-server', up: !bad, slots: 2, running: 0, freeMb: 2000 },
            ...(process.env.MOCK_MACHINES
              ? ['ci-1', 'ci-2', 'ci-3', 'gpu-box', 'old-imac'].map((name) => ({
                  name,
                  up: true,
                  slots: 2,
                  running: 1,
                  freeMb: 3000,
                }))
              : []),
          ],
        })
      }
      if (p === '/claude-auth')
        return json(res, { loggedIn: true, method: 'claude.ai', email: 'me@acme.com', usingLogin: true })
      if (p === '/machines/stats')
        return json(res, {
          workSlots: 2,
          several: true,
          latest: { app: { sha: 'bbbbbbb1111', at: new Date(Date.now() - 36e5).toISOString() } },
          machines: [
            {
              name: 'studio',
              role: 'primary',
              control: true,
              work: true,
              cores: 12,
              cpu: 31,
              agentsCpu: 18,
              mb: 32768,
              usedMb: 19000,
              agentsMb: 6000,
              diskGb: 994,
              diskUsedGb: 610,
              running: 2,
              slots: 3,
              room: 1,
              version: '811-aaaaaaa',
              behind: ['app'],
            },
            {
              name: 'macbook-air',
              role: 'standby',
              control: false,
              work: false,
              cores: 8,
              cpu: 12,
              agentsCpu: 0,
              mb: 16384,
              usedMb: 9000,
              agentsMb: 0,
              diskGb: 494,
              diskUsedGb: 300,
              running: 0,
              slots: 2,
              room: 2,
              version: '812-bbbbbbb',
            },
            {
              name: 'mini-server',
              role: 'standby',
              control: false,
              work: false,
              cores: 4,
              cpu: 0,
              agentsCpu: 0,
              mb: 8192,
              usedMb: 0,
              agentsMb: 0,
              running: 0,
              slots: 0,
              room: 0,
            },
          ],
        })
      if (p === '/infra')
        return json(res, {
          version: 'aaaaaaa',
          startedAt: new Date(Date.now() - 5 * 36e5).toISOString(),
          machine: 'studio',
          role: 'primary',
          peer: 'macbook-air',
          conflicts: [],
          beats: [
            { name: 'studio', role: 'primary', active: true, agoS: 4, seq: 100 },
            { name: 'macbook-air', role: 'standby', agoS: 12, seq: 99 },
            { name: 'mini-server', role: 'standby', agoS: 7200 },
          ],
          replica: undefined,
        })
      if (p === '/update')
        return json(res, {
          deployed: 'aaaaaaa',
          version: 'preview', // the preview's own build (vite.config.mjs), current: MOCK_UPDATE shows an update
          asked: false,
          log: [],
          latest: { sha: 'preview', at: new Date(Date.now() - 36e5).toISOString(), n: 812 },
          status: { phase: 'building', text: 'Building v812', busy: true },
        })
      if (p === '/access')
        return json(res, { logins: ['me@acme.com', 'sam@acme.com'], you: 'me@acme.com', proxied: true, fromEnv: [] })
      if (p === '/machines/joins') return json(res, { joins: [] })
      if (p === '/tailnet')
        return json(res, {
          available: true,
          tailnet: 'acme.ts.net',
          devices: [
            { name: 'studio', online: true, tagged: false, self: true, os: 'macOS', ip: '100.64.0.1' },
            { name: 'macbook-air', online: true, tagged: false, self: false, os: 'macOS', ip: '100.64.0.2' },
            {
              name: 'mini-server',
              online: false,
              tagged: true,
              self: false,
              os: 'linux',
              ip: '100.64.0.3',
              lastSeen: new Date(Date.now() - 2 * 864e5).toISOString(),
            },
          ],
        })
      if (p === '/linear/app')
        return json(res, {
          keys: false,
          installed: false,
          callback: 'https://concierge.example.ts.net/api/linear/app/callback',
          webhook: 'https://concierge.example.ts.net:8443/hooks/github',
          door: true,
        })
      if (p === '/shared-keys')
        return json(res, [
          {
            name: 'GITHUB_TOKEN',
            label: 'GitHub',
            shared: new Date(Date.now() - 2 * 864e5).toISOString(),
            from: 'you',
            here: true,
          },
          { name: 'LINEAR_API_KEY', label: 'Linear', here: false },
          { name: 'LINEAR_APP_CLIENT_ID', label: 'Linear app: client id', here: false },
          { name: 'LINEAR_APP_CLIENT_SECRET', label: 'Linear app: client secret', here: false },
          { name: 'LINEAR_APP_WEBHOOK_SECRET', label: 'Linear app: webhook secret', here: false },
        ])
      if (p === '/method')
        return json(res, {
          features: [
            {
              key: 'explain',
              label: 'Explain',
              hint: 'Walks a PR through, section by section',
              default: 'concierge-explain',
              skill: 'concierge-explain',
              found: true,
            },
            {
              key: 'brief',
              label: 'Brief',
              hint: 'Turns a ticket into a plan of work',
              default: 'concierge-brief',
              skill: 'my-brief',
              found: true,
            },
            {
              key: 'plan',
              label: 'Plan',
              hint: 'Breaks a brief down in Plans',
              default: 'concierge-plan',
              skill: 'concierge-plan',
              found: false,
            },
          ],
        })
      if (p === '/org-skills')
        return json(res, [
          {
            name: 'acme-style',
            description:
              'How Acme writes code: naming, error handling, tests. Used when reviewing or revising any Acme repository.',
            company: true,
            mode: 'on',
            updatedAt: new Date(Date.now() - 3 * 864e5).toISOString(),
            machines: { studio: 'current', 'macbook-air': 'mirror' },
            used: { count: 12, lastFor: 'PR #110', lastAt: new Date(Date.now() - 36e5).toISOString() },
          },
          {
            name: 'release-notes',
            description: 'Drafts release notes from merged PRs.',
            company: true,
            mode: 'off',
            updatedAt: new Date(Date.now() - 20 * 864e5).toISOString(),
            machines: { studio: 'current' },
          },
          {
            name: 'pdf',
            description: 'Read and make PDFs.',
            company: false,
            mode: 'on',
            updatedAt: new Date(Date.now() - 40 * 864e5).toISOString(),
            machines: { studio: 'current' },
          },
        ])
      if (p === '/hooks')
        return json(res, {
          control: true,
          machine: 'studio',
          listening: true,
          port: 4747,
          funnelPort: 8443,
          funnel: { on: true, url: 'https://studio.acme.ts.net/hook', fleet: true },
          token: { source: 'shared', scopes: ['repo', 'admin:repo_hook'], canHook: true },
          repos: [
            { repo: 'acme/app', watched: true, id: 1, live: true, lastAt: Date.now() - 6e4 },
            { repo: 'acme/web', watched: true },
          ],
          lastAt: Date.now() - 6e4,
          today: 14,
          bad: 0,
        })
      if (p === '/skills')
        return json(
          res,
          ['concierge-explain', 'concierge-brief', 'my-brief', 'concierge-plan', 'commit'].map((name) => ({
            name,
            invoke: name,
            description: `What ${name} does, in a line`,
            source: name.startsWith('concierge') ? 'concierge' : 'yours',
            kind: 'skill',
            command: `/${name}`,
            args: [],
          })),
        )
      if (p === '/connections')
        return json(res, [
          { name: 'claude.ai Linear', status: 'connected' },
          { name: 'claude.ai Notion', status: 'needs-auth' },
          { name: 'sentry', status: 'connected' },
          { name: 'postgres-staging', status: 'failed' },
        ])
      if (p === '/connections/custom') return json(res, ['postgres-staging'])
      if (p === '/connections/where')
        return json(res, {
          machines: ['studio', 'macbook-air'],
          signedIn: { studio: true, 'macbook-air': true },
          has: { 'claude.ai Linear': { studio: 'connected', 'macbook-air': 'connected' } },
        })
      if (p === '/bank')
        return json(res, {
          only: false,
          servers: [
            { name: 'linear-key', service: 'Linear', how: 'key', mine: true, target: 'https://mcp.linear.app/mcp' },
            { name: 'sentry', service: 'Sentry', how: 'login', mine: true, target: 'https://mcp.sentry.dev/mcp' },
            {
              name: 'internal-db',
              service: 'Postgres',
              how: 'key',
              mine: true,
              target: 'npx pg-mcp',
              missing: ['DATABASE_URL'],
            },
          ],
        })
      if (p === '/azure') return json(res, { signedIn: false })
      if (p === '/context')
        return json(res, { agent: { typical: 42000, launches: 30 }, explain: { typical: 18000, launches: 12 } })
      if (p === '/accounts/claude/connections')
        return json(res, [
          { name: 'claude.ai Linear', status: 'connected' },
          { name: 'sentry', status: 'connected' },
        ])
    }
    json(res, { error: 'mock' }, 404)
  })
  .listen(+(process.env.MOCK_PORT ?? 4799), () => console.log(`mock API on ${process.env.MOCK_PORT ?? 4799}`))
// MOCK_ALERTS=1: what happened, for the alerts panel: every action and every kind of source, some grouped, some seen,
// system ones with their actions (MOCK_ALERTS=empty: none). /mock/alert?action=ci-red pushes one more, live, to every open page.
function ALERTS_() {
  if (process.env.MOCK_ALERTS === 'empty') return []
  const at = (m) => new Date(Date.now() - m * 60_000).toISOString()
  const U = (m, action, tone, source, detail, extra = {}) => ({
    at: at(m),
    tone,
    action,
    source,
    detail,
    text: `${source?.name ?? ''} ${action}${detail ? `: ${detail}` : ''}`,
    ...extra,
  })
  const pr = (n, title, updates, seen) => ({
    key: `pr:acme/app#${n}`,
    kind: 'pr',
    target: `acme/app#${n}`,
    label: `#${n}`,
    title,
    updates,
    at: updates.at(-1).at,
    ...(seen && { seen: at(seen) }),
  })
  const tk = (id, title, updates, seen) => ({
    key: `ticket:${id}`,
    kind: 'ticket',
    target: id,
    label: id,
    title,
    updates,
    at: updates.at(-1).at,
    ...(seen && { seen: at(seen) }),
  })
  const sys = (id, label, updates) => ({
    key: `system:${id}`,
    kind: 'system',
    target: id,
    label,
    title: label,
    updates,
    at: updates.at(-1).at,
  })
  const agent = (name) => ({ kind: 'agent', name }),
    person = (name) => ({ kind: 'person', name, avatar: `https://i.pravatar.cc/32?u=${name}` })
  return [
    // one item with several fresh updates: a group
    pr(6001, 'fix(billing): how billing handles a paused seat before it changes the proration path', [
      U(70, 'run-started', 'info', agent('Revise')),
      U(64, 'run-finished', 'ok', agent('Revise')),
      U(40, 'ci-red', 'warn', { kind: 'ci' }, 'unit, e2e', { needs: true }),
      U(22, 'review-posted', 'info', person('martin'), 'asked for changes'),
      U(9, 'comment', 'you', person('lee'), '2 new comments', { needs: true }),
      U(4, 'asks-you', 'you', agent('Revise'), 'keep the paused seat free?', { needs: true }),
    ]),
    tk('WA-1524', 'Paused member still gets product emails?', [
      U(11, 'asks-you', 'you', agent('Ship'), 'only billing emails, or all?', { needs: true }),
    ]),
    pr(6002, 'chore(ui): tidy the seat table', [
      U(15, 'review-requested', 'you', person('nadia'), undefined, { needs: true }),
    ]),
    pr(6003, 'feat(export): stream large exports', [
      U(18, 'run-failed', 'warn', agent('Review'), 'a tool was refused twice', { needs: true }),
    ]),
    pr(6004, 'fix(auth): refresh the token earlier', [
      U(26, 'ci-green', 'ok', { kind: 'ci' }),
      U(19, 'published', 'ok', { kind: 'concierge', name: 'Publish' }, '3 PRs'),
    ]),
    pr(6005, 'refactor(db): split the pool', [
      U(31, 'job-finished', 'ok', { kind: 'job', name: 'pnpm test:e2e' }, 'rerun the failed jobs'),
      U(30, 'watch-fired', 'ok', { kind: 'concierge', name: 'Watch' }, 'merge it'),
    ]),
    pr(6006, 'fix(api): retry on 502', [
      U(33, 'job-failed', 'warn', { kind: 'job', name: 'pnpm eval' }, 'exit code 1', { needs: true }),
    ]),
    pr(6007, 'chore(deps): bump', [
      U(36, 'merged', 'ok', { kind: 'github', name: 'martin' }),
      U(45, 'pushed', 'info', person('lee'), 'a1b2c3d'),
    ]),
    pr(6008, 'docs: runbook', [
      U(41, 'closed', 'info', person('nadia')),
      U(48, 'run-stuck', 'warn', agent('Review'), 'no output for 15 minutes'),
    ]),
    pr(6009, 'feat(ui): bookmarks', [
      U(50, 'status-changed', 'info', { kind: 'concierge', name: 'Bookmark' }, 'Ready to merge', { pin: true }),
      U(55, 'handed-over', 'info', agent('Ship'), 'to AC-210'),
    ]),
    tk('AC-210', 'Handover target', [
      U(58, 'publish-failed', 'warn', { kind: 'concierge', name: 'Publish' }, 'the push was rejected', { needs: true }),
      U(61, 'refused', 'warn', agent('Ship'), 'a tool was refused'),
    ]),
    pr(6010, 'old: already seen', [U(300, 'run-finished', 'ok', agent('Review'))], 280),
    pr(6011, 'old: seen too', [U(500, 'review-posted', 'info', person('martin'), 'approved')], 480),
    pr(101, 'An older alert with only its text', [
      { at: at(75), tone: 'warn', text: 'Its run failed: a tool was refused twice.' },
    ]),
    sys('join-x1', 'A machine asks to join', [
      U(6, 'machine-asks', 'warn', { kind: 'machine', name: 'mini-server' }, undefined, { needs: true }),
    ]),
    sys('claude-login', 'Claude sign-in', [
      U(8, 'signin-broken', 'warn', { kind: 'concierge', name: 'Claude' }, 'agents use the token instead', {
        needs: true,
      }),
    ]),
    sys('upstream', 'Concierge updates', [U(80, 'update-available', 'info', { kind: 'concierge' }, '12 new commits')]),
    sys('machine:studio', 'Machines', [U(90, 'machine-online', 'info', { kind: 'machine', name: 'studio' })]),
    sys('accounts', 'Accounts', [
      U(95, 'degraded', 'warn', { kind: 'concierge', name: 'Accounts' }, 'Claude (work) is at its limit'),
    ]),
  ].sort((x, y) => y.at.localeCompare(x.at))
}
