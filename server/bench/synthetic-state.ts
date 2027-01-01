// A made-up state with the size and the shape of a real one after some weeks of use, for block-bench.ts. Every record is
// built from a counter, so two runs measure the same thing. Nothing here is read from an install.
import { sigOf } from '../deps.ts'
import type { StateDb } from '../db.ts'
import type { Fix } from '../worktree/fixes.ts'
import { apart } from '../patches.ts'

export const ME = 'dev'
export const APP = 'acme/app' // its PRs name tickets
export const TOOLS = 'acme/tools' // none of its PRs does, so all its open ones are one Work (works.ts ticketless)
export const COUNTS = {
  fixes: 250,
  execs: 1652,
  prs: 892,
  background: 2025,
  sessions: 894,
  judged: 1016,
  workOf: 859,
  turns: 727,
  works: 496,
  replies: 900,
  goes: 300,
  tickets: 375,
}
const OPEN = 100 // of the PRs; the first MINE of them are yours, the first STACKED of those in stacks of STACK
const MINE = 60
const STACKED = 40
const STACK = 4
const APP_MINE = 45 // yours in APP, the rest of yours are in TOOLS
const LOG_ROWS = 20_000 // what db.ts keeps of the change log

const NOW = Date.now()
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString()
const WORDS =
  'the window is read once so the second pause counts in full and a reader that waits on it sees the older value until the next pass'.split(
    ' ',
  )
/** Prose of about `n` characters, different for each `seed`. */
export const prose = (n: number, seed: number) => {
  let out = `${seed}:`
  for (let i = seed; out.length < n; i++) out += ` ${WORDS[(i * 7 + (i >> 3)) % WORDS.length]}`
  return out.slice(0, n).trimEnd()
}
const sha = (seed: number) => (seed * 2654435761).toString(16).padStart(12, '0').repeat(4).slice(0, 40)

/** A patch of about `n` characters. Half of them hold a character outside Latin-1, as code with a dash or an arrow in a
 *  comment does: V8 then keeps the whole text at two bytes a character, and SQLite is given it converted. */
const patch = (n: number, seed: number) => {
  const wide = seed % 2 ? '→' : '-'
  const lines = [`diff --git a/src/part${seed}.ts b/src/part${seed}.ts`, `@@ -1,40 +1,60 @@ ${wide} part ${seed}`]
  let size = 0
  for (let i = 0; size < n; i++) {
    const l = `${'+- '[i % 3]}  const value${i} = read("${prose(40, i % 997)}", ${i}) // ${seed}`
    lines.push(l)
    size += l.length + 3
  }
  return lines.join('\n')
}

export const number = (i: number) => 1000 + i
const repoOf = (i: number) => (i < MINE ? (i < APP_MINE ? APP : TOOLS) : i % 3 ? APP : TOOLS)
export const prId = (i: number) => `${repoOf(i)}#${number(i)}`
export const isMine = (i: number) => i < MINE || (i >= OPEN && i % 2 === 0)
export const openPrs = Array.from({ length: OPEN }, (_, i) => i)
const headOf = (i: number) => (repoOf(i) === APP ? `ab-${100 + (i % 375)}-part-${i}` : `tidy-part-${i}`)
const baseOf = (i: number) => (i < STACKED && i % STACK ? headOf(i - 1) : 'main')
export const stackAt = (i: number) =>
  i < STACKED ? { number: 9000 + Math.floor(i / STACK), position: (i % STACK) + 1, size: STACK } : null

const threadCount = (i: number) => (i < OPEN ? 20 : 5)
const commentId = (i: number, t: number) => `PRRC_${i}_${t}`
const said = (i: number, t: number, turn: number) => prose(600, i * 1000 + t * 10 + turn)
const threads = (i: number) =>
  Array.from({ length: threadCount(i) }, (_, t) => ({
    thread: i * 100 + t,
    url: `https://example.invalid/${prId(i)}/r${t}`,
    path: `src/area${t % 7}/part${t}.ts`,
    line: 10 + t,
    resolved: t % 5 !== 0,
    by: `peer${t % 4}`,
    at: ago(2),
    said: prose(90, t),
    full: said(i, t, 0),
    gist: prose(160, t),
    hunk: prose(200, i + t),
    talk: [0, 1, 2].map((turn) => ({
      by: turn % 2 ? ME : `peer${t % 4}`,
      at: ago(1.5),
      ...(turn % 2 && { mine: true as const }),
      said: said(i, t, turn),
    })),
  }))

const directions = (i: number) => [
  {
    title: prose(50, i),
    why: prose(200, i),
    recommended: true,
    steps: [0, 1, 2].map((k) => ({ act: 'agent', need: 'must', text: prose(120, i + k) })),
  },
]
const next = (i: number) => ({
  steps: [0, 1].map((k) => ({ text: prose(120, i + k), kind: 'do', checked: true })),
  decisions: [],
  actions: [],
  for: sha(i).slice(0, 12),
  costUsd: 0,
  source: 'agent',
  directions: directions(i),
})

function pr(i: number) {
  const open = i < OPEN,
    mine = isMine(i),
    at = open ? ago(0.5) : ago(4 + (i % 50))
  return {
    id: prId(i),
    repo: repoOf(i),
    number: number(i),
    title: repoOf(i) === APP ? `feat(area${i % 9}): AB-${100 + (i % 375)} ${prose(50, i)}` : `Tidy ${prose(50, i)}`,
    body: open ? prose(4000, i) : '',
    bodyHtml: open ? prose(6000, i) : '',
    url: `https://example.invalid/${prId(i)}`,
    author: { login: mine ? ME : 'peer1', avatar: 'https://example.invalid/a.png' },
    draft: false,
    base: baseOf(i),
    head: headOf(i),
    headSha: sha(i),
    additions: 120,
    deletions: 30,
    changedFiles: 9,
    createdAt: ago(60),
    updatedAt: at,
    firstSeenAt: ago(60),
    requested: open && !mine,
    mine,
    closed: !open,
    ...(!open && { merged: true, closedAt: at }),
    dismissed: false,
    unresolved: 4,
    awaiting: 4,
    waitingIds: [0, 5, 10, 15].map((t) => commentId(i, t)),
    seenReviews: [],
    heardAt: ago(1),
    reviewDecision: 'REVIEW_REQUIRED',
    threads: mine ? threads(i) : undefined,
    ci: { sha: sha(i), state: 'success' },
    ...(i < STACKED && {
      stack: Array.from({ length: STACK }, (_, k) => i - (i % STACK) + k).map((k) => ({
        repo: repoOf(k),
        number: number(k),
        title: prose(50, k),
        url: `https://example.invalid/${prId(k)}`,
        head: headOf(k),
        base: baseOf(k),
        author: ME,
        draft: false,
      })),
      ghStack: stackAt(i),
    }),
    job: {
      kind: mine ? 'revise' : 'review',
      state: 'done',
      headSha: sha(i),
      queuedAt: ago(3),
      startedAt: ago(3),
      endedAt: ago(2.9),
      sessionId: sha(i + 1),
      reviewDone: true,
      summary: prose(1200, i),
      prompt: prose(1500, i),
      costUsd: 1.2,
      next: next(i),
    },
  }
}

const exec = (i: number) => ({
  id: `run${i}`,
  ids: [i % 12 ? `AB-${100 + (i % 375)}` : `STACK-app-${number((i % 10) * STACK)}`],
  ...(i % 12 === 0 && { role: 'stack' }),
  repo: APP,
  sessionId: sha(i),
  state: 'done',
  queuedAt: ago(1 + (i % 80)),
  startedAt: ago(1 + (i % 80)),
  endedAt: ago(0.9 + (i % 80)),
  costUsd: 2,
  phases: {},
  outcomes: {},
  prs:
    i % 12 ? [{ repo: APP, number: number(i % OPEN), url: `https://example.invalid/${APP}#${number(i % OPEN)}` }] : [],
  stack: [],
  summary: prose(2500, i),
  prompt: prose(1500, i),
  next: next(i),
})

/** Six whole patches of 5 to 12 MB, and the rest of 55 MB over the others. Most have landed; the newest large one waits for Publish. */
function fix(i: number): Fix {
  const size = i < 6 ? [12, 9, 7, 6, 5.5, 5][i] * 1e6 : 40_000
  const pending = i === 3 || i % 40 === 9
  return {
    id: `fix${i}`,
    pr: prId(i % OPEN),
    head: headOf(i % OPEN),
    base: sha(i),
    commits: [sha(i)],
    subjects: [prose(60, i)],
    patch: patch(size, i),
    run: `run${i}`,
    at: ago(3),
    state: pending ? 'pending' : 'landed',
    ...(!pending && { landedAs: sha(i + 7), endedAt: ago(2) }),
  }
}
/** A fix as the ledger takes one when a run ends: `mb` of patch, waiting for Publish. */
export const newFix = (id: string, mb: number): Fix => ({ ...fix(9), id, patch: patch(mb * 1e6, 9) })

const listOf = <T>(n: number, f: (i: number) => [string, T]) => Array.from({ length: n }, (_, i) => f(i))

/** Every entry, by its key, as the state holds it. */
export function entries(): Map<string, unknown> {
  const out = new Map<string, unknown>([
    ['seeded', true],
    ['autoStart', false],
    ['autoClean', false],
    ['settings/maxJobs', 4],
    ['settings/dailyBudgetUsd', 0], // reached: nothing here can start a model
    ['me/login', ME],
    ['me/avatar', 'https://example.invalid/a.png'],
  ])
  const add = (kind: string, list: [string, unknown][]) => {
    for (const [id, v] of list) out.set(`${kind}/${id}`, v)
  }
  add(
    'prs',
    listOf(COUNTS.prs, (i) => [prId(i), pr(i)]),
  )
  add(
    'execs',
    listOf(COUNTS.execs, (i) => [`run${i}`, exec(i)]),
  )
  add(
    'fixes',
    listOf(COUNTS.fixes, (i) => [`fix${i}`, fix(i)]),
  )
  add(
    'background',
    listOf(COUNTS.background, (i) => [
      i < COUNTS.prs ? prId(i) : `exec:run${i}`,
      [0, 1].map((k) => ({ id: `t${k}`, kind: 'shell', cmd: prose(200, i + k), at: ago(2), endedAt: ago(1.9) })),
    ]),
  )
  add(
    'sessions',
    listOf(COUNTS.sessions, (i) => [i < COUNTS.prs ? prId(i) : `AB-${i}`, { id: sha(i), total: 3 }]),
  )
  add(
    'judged',
    listOf(COUNTS.judged, (i) => [commentId(Math.floor(i / 4), (i % 4) * 5), i % 8 < 4]),
  )
  add(
    'workOf',
    listOf(COUNTS.workOf, (i) => [i < 484 ? `pr:${prId(i)}` : `ticket:AB-${100 + i - 484}`, `w${i % COUNTS.works}`]),
  )
  add(
    'works',
    listOf(COUNTS.works, (i) => [
      `w${i}`,
      { id: `w${i}`, at: ago(20), said: [{ text: prose(300, i), at: ago(5), on: `pr:${prId(i)}` }], links: [] },
    ]),
  )
  add(
    'turns',
    listOf(COUNTS.turns, (i) => [
      prId(i),
      {
        sha: sha(i),
        at: ago(2),
        seen: [prose(60, i), prose(60, i + 1)],
        list: [
          { at: ago(2), from: sha(i), to: sha(i + 1), lines: [{ kind: 'changed', text: prose(80, i) }], costUsd: 0 },
        ],
      },
    ]),
  )
  add(
    'replies',
    listOf(COUNTS.replies, (i) => [
      `reply${i}`,
      {
        id: `reply${i}`,
        pr: prId(i % COUNTS.prs),
        comment: (i % COUNTS.prs) * 100 + (i % 5),
        body: prose(500, i),
        at: ago(3),
        state: 'posted',
        endedAt: ago(2),
      },
    ]),
  )
  add(
    'goes',
    listOf(COUNTS.goes, (i) => [
      prId(i),
      {
        id: `go${i}`,
        dir: prose(50, i),
        at: ago(3),
        steps: [{ i: 0, act: 'agent', text: prose(120, i), state: 'done' }],
        results: [],
      },
    ]),
  )
  // a long comment's one sentence is kept by the comment's words: none is left to ask a model for
  add(
    'gists',
    openPrs
      .filter(isMine)
      .flatMap((i) =>
        Array.from({ length: threadCount(i) }, (_, t) => t).flatMap((t) =>
          [0, 1, 2].map((turn): [string, string] => [sigOf(said(i, t, turn)), prose(160, t)]),
        ),
      ),
  )
  return out
}

/** Your tickets as the tracker gives them (in memory on the server, never in the state): most of them done. */
export const tickets = () =>
  Array.from({ length: COUNTS.tickets }, (_, i) => ({
    id: `AB-${100 + i}`,
    title: prose(60, i),
    url: `https://example.invalid/AB-${100 + i}`,
    description: prose(2500, i),
    state: i < 75 ? 'In Progress' : 'Done',
    stateType: i < 75 ? 'started' : 'completed',
    priority: 2,
    labels: ['area'],
    team: 'AB',
    branch: `ab-${100 + i}`,
    updatedAt: ago(1),
    createdAt: ago(30),
    agentWaiting: false,
    lastComment: { by: 'peer1', at: ago(1), body: prose(800, i), threadId: `c${i}` },
    prs: [{ repo: APP, number: number(i), url: `https://example.invalid/${APP}#${number(i)}` }],
    ...(i >= 75 && { closed: true, doneAt: ago(5) }),
  }))

/** Fill a new database: the entries, then a change log as long as the one that is kept (a run's and a PR's updates). */
export function fill(db: StateDb): { entries: number; mb: number; fixesMb: number } {
  const all = apart([...entries()].map(([key, v]) => ({ key, value: JSON.stringify(v) }))) as {
    key: string
    value: string
  }[]
  db.write(all)
  const moving = all.filter((e) => e.key.startsWith('execs/') || e.key.startsWith('prs/'))
  for (let n = 0; n < LOG_ROWS; n += moving.length) db.write(moving.slice(0, LOG_ROWS - n))
  db.trim()
  const size = (l: typeof all) => l.reduce((n, e) => n + e.value.length, 0) / 1e6
  return { entries: all.length, mb: size(all), fixesMb: size(all.filter((e) => e.key.startsWith('patches/'))) }
}

// --- what GitHub answers, made from the same PRs ---------------------------------------------------------------------
const checks = Array.from({ length: 40 }, (_, k) => ({
  __typename: 'CheckRun',
  name: `check ${k}`,
  status: 'COMPLETED',
  conclusion: 'SUCCESS',
  startedAt: ago(1),
}))
/** One of your PRs, as the sync's full read of it answers (github.ts MINE_FIELDS). */
const mineNode = (i: number) => {
  const p = pr(i)
  return {
    number: p.number,
    title: p.title,
    body: p.body,
    bodyHTML: p.bodyHtml,
    url: p.url,
    isDraft: false,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    baseRefName: p.base,
    headRefName: p.head,
    headRefOid: p.headSha,
    mergeable: 'MERGEABLE',
    additions: p.additions,
    deletions: p.deletions,
    changedFiles: p.changedFiles,
    reviewDecision: p.reviewDecision,
    author: { login: ME, avatarUrl: p.author.avatar },
    repository: { nameWithOwner: p.repo },
    reviewThreads: {
      nodes: (p.threads ?? []).map((t, k) => ({
        isResolved: t.resolved,
        isOutdated: false,
        path: t.path,
        line: t.line,
        first: {
          nodes: [
            {
              databaseId: t.thread,
              author: { login: t.by },
              body: t.full,
              createdAt: t.at,
              url: t.url,
              diffHunk: t.hunk,
            },
          ],
        },
        talk: { nodes: t.talk.map((c) => ({ author: { login: c.by }, body: c.said, createdAt: c.at })) },
        comments: {
          nodes: [
            {
              id: commentId(i, k),
              databaseId: i * 100 + k,
              author: { login: t.by },
              body: t.talk[2].said,
              createdAt: t.at,
            },
          ],
        },
      })),
    },
    reviewRequests: { nodes: [] },
    reviews: { nodes: [] },
    latestOpinionatedReviews: { nodes: [] },
    commits: { nodes: [{ commit: { oid: p.headSha, statusCheckRollup: { contexts: { nodes: checks } } } }] },
    comments: { nodes: [] },
  }
}
const pull = (i: number) => {
  const p = pr(i)
  return {
    number: p.number,
    title: p.title,
    body: p.body,
    body_html: p.bodyHtml,
    html_url: p.url,
    draft: false,
    state: 'open',
    merged_at: null,
    created_at: p.createdAt,
    updated_at: p.updatedAt,
    mergeable: true,
    user: { login: p.author.login, avatar_url: p.author.avatar },
    base: { ref: p.base },
    head: { ref: p.head, sha: p.headSha, repo: { full_name: p.repo } },
    additions: p.additions,
    deletions: p.deletions,
    changed_files: p.changedFiles,
    ...(stackAt(i) && { stack: stackAt(i) }),
  }
}

/** A `fetch` that stands for GitHub, and for nothing else: it answers what the sync asks from the made-up PRs, and refuses
 *  every other address. The answers are made once, before anything is timed. */
export function fakeGitHub(): typeof fetch {
  const byNumber = new Map(openPrs.map((i) => [number(i), i]))
  const nodes = new Map(openPrs.filter(isMine).map((i) => [`N${i}`, JSON.stringify(mineNode(i))]))
  const pulls = new Map(openPrs.map((i) => [i, JSON.stringify(pull(i))]))
  const list = JSON.stringify({
    data: {
      search: {
        pageInfo: { hasNextPage: false, endCursor: null },
        nodes: openPrs.filter(isMine).map((i) => ({
          id: `N${i}`,
          number: number(i),
          updatedAt: pr(i).updatedAt,
          repository: { nameWithOwner: repoOf(i) },
        })),
      },
    },
  })
  const asked = JSON.stringify({
    items: openPrs
      .filter((i) => !isMine(i))
      .map((i) => ({ number: number(i), repository_url: `https://api.github.com/repos/${repoOf(i)}` })),
  })
  const graphql = (body: string): string => {
    const { query, variables } = JSON.parse(body) as { query: string; variables: { q?: string; ids?: string[] } }
    if (variables.ids) return `{"data":{"nodes":[${variables.ids.map((id) => nodes.get(id)).join(',')}]}}`
    if (variables.q) return list
    // the cheap look at what moved: p0: repository(…){pullRequest(number:1060){updatedAt}}
    const parts = [...query.matchAll(/(p\d+): repository\(.*?number:(\d+)\)/g)].map(([, name, n]) => {
      const i = byNumber.get(Number(n))
      return `"${name}":{"pullRequest":{"updatedAt":${JSON.stringify(i === undefined ? '' : pr(i).updatedAt)}}}`
    })
    return `{"data":{${parts.join(',')}}}`
  }
  const rest = (path: string): string | undefined => {
    if (path === '/user') return JSON.stringify({ login: ME, name: null, avatar_url: 'https://example.invalid/a.png' })
    if (path.startsWith('/search/issues')) return asked
    const one = /\/pulls\/(\d+)$/.exec(path)
    if (one) return pulls.get(byNumber.get(Number(one[1])) ?? -1)
    if (/\/pulls\/\d+\/reviews/.test(path)) return '[]'
    const open = /^\/repos\/([^/]+\/[^/]+)\/pulls\?/.exec(path)
    if (open)
      return `[${openPrs
        .filter((i) => repoOf(i) === open[1])
        .map((i) => pulls.get(i))
        .join(',')}]`
    if (/^\/repos\/[^/]+\/[^/]+$/.test(path)) return '{"default_branch":"main"}'
    return undefined
  }
  return async (input, init) => {
    const url = new URL(String(input))
    const text =
      url.host !== 'api.github.com'
        ? undefined
        : url.pathname === '/graphql'
          ? graphql(String(init?.body))
          : rest(url.pathname + url.search)
    if (text === undefined) return new Response('{"message":"not in the benchmark"}', { status: 404 })
    if (url.pathname !== '/graphql' && new Headers(init?.headers).get('if-none-match'))
      return new Response(null, { status: 304 })
    return new Response(text, { headers: { etag: '"1"' } })
  }
}
