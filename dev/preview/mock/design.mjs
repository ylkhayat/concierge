// Design: screens, parts, the baseline and a pull request's visuals. (dev/preview/mock.mjs serves them.)
import { now } from './base.mjs'

// --- Design: a baseline with its board (the blueprint), and a PR's capture through its lenses -------------------------
// Each screen is drawn from the same boxes its marks name, so what lights up on the board is what is drawn there.
export const SCREENS = [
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
export const HUE = {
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
export const draw = (boxes, w = 1280, h = 800) =>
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
export const PARTS = Object.keys(HUE).map((name) => ({
  name,
  file: `apps/rumanna/components/${name === 'AppShell' ? 'layout/' : ''}${name}.tsx`,
  kind: name === 'AppShell' ? 'layout' : 'component',
}))
export const baseline = {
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
export const prSet = {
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
export const vTask = undefined
export const prView = {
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
