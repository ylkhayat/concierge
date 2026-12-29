// What the assistant is told of the app: a small, scrubbed snapshot of what the pages already poll (the work list,
// what is wrong with Concierge itself, runs, machines, usage, the settings index), scoped to the page on screen and bounded in size. Titles,
// statuses and counts only: never a comment, a description, a diff, a CI log or a turn's text, and never a key (every
// line passes scrub(), and the fields are chosen, not filtered). Also the list of valid destinations: the one set of
// places an answer may send the person to (assistant.ts checks every intent against it).
import { scrub } from './scrub.ts'

/** The places of the shell and what an open item has to open (src/next/shell/route.ts Dest, src/next/work/chatModes.ts ModeId). */
export const VIEWS = ['inbox', 'work', 'agents', 'standup', 'skills', 'plans', 'design', 'codebase'] as const
export const PR_PANES = ['activity', 'board', 'explain', 'check', 'stack', 'domain', 'description', 'ticket', 'turns']
export const TICKET_PANES = ['activity', 'board', 'explain', 'description', 'turns']
/** The Settings pages by id (src/copy.ts SETTINGS). */
export const SETTINGS_PAGES = [
  'overview',
  'roles',
  'workflows',
  'skills',
  'limits',
  'accounts',
  'spend',
  'compliance',
  'repos',
  'connections',
  'machines',
  'appearance',
  'about',
] as const

/** What the page says is on screen. Everything else the model is told comes from the server. */
import { conditionOf } from '../shared/setup.ts'
export type Page = { view: string; target?: string; mode?: string }

export type PrRow = {
  id: string
  title: string
  state: string // open, draft, merged, closed
  ci?: 'green' | 'red' | 'pending'
  failing?: string[] // names of the failing checks
  waiting?: number // comments waiting on you
  mine?: boolean
}
export type TicketRow = { id: string; title: string; state: string; bucket?: string; waiting?: boolean }
export type Source = {
  prs: PrRow[]
  tickets: TicketRow[]
  wrong: { title: string; text: string }[] // with Concierge itself (conditions.ts)
  runs: { id: string; entity: string; provider: string; state: string; costUsd?: number }[]
  machines: { name: string; online: boolean; running?: number; slots?: number }[]
  usage: { todayUsd: number; budgetUsd: number | null; days: { day: string; usd: number }[] }
  settings: { say: string; page: string }[]
}
export const emptySource = (): Source => ({
  prs: [],
  tickets: [],
  wrong: [],
  runs: [],
  machines: [],
  usage: { todayUsd: 0, budgetUsd: null, days: [] },
  settings: [],
})

/** Every place an answer may send the person: nothing else can be named. */
export type Dests = {
  views: string[]
  panes: string[] // the open item's panes, and the views (open-pane names one of them)
  prs: string[]
  tickets: string[]
  settings: string[]
  titles?: Record<string, string> // id -> title, to tell whether an answer names the item
}

/** Characters in the snapshot at most (about 1.5k tokens): the room each section may take is below. */
export const SNAPSHOT_CHARS = 6000
const ROOM = { prs: 1700, tickets: 1400, wrong: 700, runs: 500, machines: 350, usage: 350, settings: 600 }
const TITLE = 80

/** One line of third-party text, made safe to quote as data: one line, clipped, scrubbed, and unable to close its fence. */
export const datum = (s: string | undefined, max = TITLE): string =>
  scrub(String(s ?? ''))
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')
    .replace(/[<>]/g, (c) => (c === '<' ? '‹' : '›'))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)

const fit = (lines: string[], room: number): { text: string; shown: number } => {
  let used = 0,
    shown = 0
  const out: string[] = []
  for (const l of lines) {
    if (used + l.length + 1 > room) break
    out.push(l)
    used += l.length + 1
    shown++
  }
  return { text: out.join('\n'), shown }
}
const section = (name: string, lines: string[], room: number) => {
  if (!lines.length) return ''
  const { text, shown } = fit(lines, room)
  return `${name}${shown < lines.length ? ` (showing ${shown} of ${lines.length})` : ` (${lines.length})`}:\n${text}`
}

/** The pane names an open item has: its own, and the places of the shell. */
export const panesFor = (target?: string): string[] => [
  ...(target?.startsWith('pr:') ? PR_PANES : target?.startsWith('ticket:') ? TICKET_PANES : []),
  ...VIEWS,
]

const prLine = (p: PrRow) =>
  `- ${datum(p.id, 60)} | ${datum(p.title)} | ${datum(p.state, 12)}${p.mine ? ' | yours' : ''}${p.ci ? ` | CI ${p.ci}` : ''}${
    p.failing?.length
      ? ` (${p.failing
          .slice(0, 3)
          .map((f) => datum(f, 30))
          .join(', ')})`
      : ''
  }${p.waiting ? ` | ${p.waiting} waiting on you` : ''}`
const ticketLine = (t: TicketRow) =>
  `- ${datum(t.id, 20)} | ${datum(t.title)} | ${datum(t.state, 20)}${t.bucket ? ` | ${datum(t.bucket, 20)}` : ''}${t.waiting ? ' | waiting on you' : ''}`

/** On screen first, then what waits on you, then the rest. */
const ranked = <T extends { id: string }>(rows: T[], target: string | undefined, waits: (r: T) => boolean) => {
  const here = (r: T) => (target && (target === `pr:${r.id}` || target === `ticket:${r.id}`) ? 0 : waits(r) ? 1 : 2)
  return [...rows].sort((a, b) => here(a) - here(b))
}

/**
 * The snapshot for a page: sections scoped to what is on screen (the list pages get the rows, other pages the
 * counts and what concerns them), every line scrubbed and clipped, the whole at most SNAPSHOT_CHARS. `dests` is the
 * list of places an answer may name. Pure: the caller reads the data (liveSource) and passes it in.
 */
export type Topic = 'runs' | 'usage' | 'settings' | 'work' | 'overview' | 'all'
export function buildSnapshot(
  src: Source,
  page: Page,
  topic: Topic = 'all',
): { text: string; dests: Dests; shown: Dests; truncated: boolean } {
  const all = topic === 'all'
  const want = {
    prs: all || topic === 'work' || topic === 'overview',
    tickets: all || topic === 'work' || topic === 'overview',
    wrong: all || topic === 'work',
    runs: all || topic === 'runs',
    machines: all || topic === 'runs',
    usage: all || topic === 'usage',
    settings: all || topic === 'settings',
  }
  const few = topic === 'overview' // a small overview: the few that wait on you
  const lists = all || topic === 'work'
  const prs = ranked(src.prs, page.target, (p) => !!p.waiting || p.ci === 'red'),
    tickets = ranked(src.tickets, page.target, (t) => !!t.waiting)
  const parts = [
    `On screen: ${datum(page.view, 20)}${page.target ? `, ${datum(page.target, 80)}` : ''}${page.mode ? `, pane ${datum(page.mode, 20)}` : ''}`,
    `Counts: ${
      [
        want.prs &&
          `${src.prs.length} pull requests (${src.prs.filter((p) => p.waiting).length} waiting on you, ${src.prs.filter((p) => p.ci === 'red').length} red)`,
        want.tickets && `${src.tickets.length} tickets`,
        want.runs && `${src.runs.filter((r) => r.state === 'running').length} runs going`,
        want.machines && `${src.machines.filter((m) => !m.online).length} machines offline`,
      ]
        .filter(Boolean)
        .join(', ') || 'none for this question'
    }`,
    want.prs && section('Pull requests', lists ? prs.map(prLine) : prs.slice(0, few ? 5 : 8).map(prLine), ROOM.prs),
    want.tickets &&
      section('Tickets', lists ? tickets.map(ticketLine) : tickets.slice(0, few ? 5 : 8).map(ticketLine), ROOM.tickets),
    want.wrong &&
      section(
        'Wrong with Concierge itself',
        src.wrong.slice(0, 15).map((x) => `- ${datum(x.title, 60)} | ${datum(x.text, 200)}`),
        ROOM.wrong,
      ),
    want.runs &&
      section(
        'Runs',
        src.runs
          .slice(0, 15)
          .map(
            (r) =>
              `- ${datum(r.id, 30)} | ${datum(r.entity, 10)} | ${datum(r.provider, 12)} | ${datum(r.state, 12)}${r.costUsd ? ` | $${r.costUsd.toFixed(2)}` : ''}`,
          ),
        ROOM.runs,
      ),
    want.machines &&
      section(
        'Machines',
        src.machines.map(
          (m) =>
            `- ${datum(m.name, 30)} | ${m.online ? 'online' : 'offline'}${m.slots !== undefined ? ` | ${m.running ?? 0}/${m.slots} slots` : ''}`,
        ),
        ROOM.machines,
      ),
    want.usage && src.usage.days.length
      ? fit(
          [
            `Spend today $${src.usage.todayUsd.toFixed(2)}${src.usage.budgetUsd != null ? ` of $${src.usage.budgetUsd}` : ''}; last days: ${src.usage.days.map((d) => `${datum(d.day, 10).slice(5)} $${d.usd.toFixed(2)}`).join(', ')}`,
          ],
          ROOM.usage,
        ).text
      : '',
    want.settings &&
      section(
        'Settings (setting: page)',
        src.settings.map((s) => `- ${datum(s.say, 70)}: ${datum(s.page, 14)}`),
        ROOM.settings,
      ),
  ].filter(Boolean) as string[]
  const dests: Dests = {
    views: [...VIEWS],
    panes: panesFor(page.target),
    prs: src.prs.map((p) => p.id),
    tickets: src.tickets.map((t) => t.id),
    settings: [...SETTINGS_PAGES],
    titles: Object.fromEntries([...src.prs, ...src.tickets].map((x) => [x.id, x.title])),
  }
  let text = parts.join('\n\n')
  const truncated = text.length > SNAPSHOT_CHARS || parts.some((p) => /\(showing \d+ of \d+\)/.test(p))
  if (text.length > SNAPSHOT_CHARS) text = text.slice(0, SNAPSHOT_CHARS - 20) + '\n[cut: too long]'
  return {
    text: scrub(text), // once more over the whole: a secret split by a clip is still a secret
    truncated,
    dests,
    // what the prompt may list: the places of this question only (a question about runs is not shown the pull requests)
    shown: {
      views: dests.views,
      panes: dests.panes,
      prs: want.prs ? (few ? prs.slice(0, 5) : prs).map((p) => p.id) : [],
      tickets: want.tickets ? (few ? tickets.slice(0, 5) : tickets).map((t) => t.id) : [],
      settings: want.settings || all ? dests.settings : [],
    },
  }
}

/** The real data, read the way the pages' own routes read it (only fields the snapshot names are kept). */
export async function liveSource(): Promise<Source> {
  const [{ state, spentToday }, { conditions }, { machines }, { SETTINGS_INDEX }, { ticketViews }] = await Promise.all([
    import('./store.ts'),
    import('./conditions.ts'),
    import('./machines.ts'),
    import('../src/settingsIndex.ts'),
    import('./app/ticketBoard.ts'),
  ])
  const prs = Object.values(state.prs)
    .filter((p) => !p.closed)
    .map((p): PrRow => ({
      id: p.id,
      title: p.title,
      state: p.draft ? 'draft' : 'open',
      ...(p.ci && { ci: p.ci.state === 'failure' ? 'red' : p.ci.state === 'success' ? 'green' : 'pending' }),
      ...(p.ci?.failing?.length && { failing: p.ci.failing }),
      ...(p.awaiting && { waiting: p.awaiting }),
      ...(p.mine && { mine: true }),
    }))
  const tickets = ticketViews().map((t): TicketRow => ({
    id: t.id,
    title: t.title,
    state: t.state,
    bucket: String(t.bucket),
    ...(t.agentWaiting && { waiting: true }),
  }))
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = new Date(Date.now() - (6 - i) * 86400_000).toLocaleDateString('en-CA')
    return { day, usd: Math.round((state.spend[day] ?? 0) * 100) / 100 }
  })
  return {
    prs,
    tickets,
    wrong: conditions().map((x) => ({ title: x.title ?? conditionOf(x.id).title, text: x.text })),
    runs: Object.values(state.execs)
      .sort((a, b) => b.queuedAt.localeCompare(a.queuedAt))
      .slice(0, 20)
      .map((r) => ({
        id: r.id,
        entity: 'exec',
        provider: r.provider ?? 'claude',
        state: r.state,
        costUsd: r.costUsd,
      })),
    machines: [...machines.values()].map((m) => ({
      name: m.name,
      online: Date.now() - m.seen < 120_000,
      running: m.status?.running,
      slots: m.status?.slots,
    })),
    usage: { todayUsd: spentToday(), budgetUsd: state.settings.dailyBudgetUsd, days },
    settings: SETTINGS_INDEX.map((s) => ({ say: s.say, page: s.page })),
  }
}
