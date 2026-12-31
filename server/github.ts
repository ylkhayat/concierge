import { execFile } from 'node:child_process'
import { ciOf, type Check } from './ci.ts'
import { promisify } from 'node:util'
import { config, save, state, type Pr, type StackRef } from './store.ts'
import { membersOf, type StackOf } from './ghstack.ts'
import { judge, settled, verdictOf } from './judge.ts'
import { gistOf, summarise } from './gists.ts'
import { Lru } from './lru.ts'
import { readFileSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { STATE_DIR } from './paths.ts'
import { mine as ownFile } from './perMachine.ts'
import { assertMayPublish, currentGrant } from './publish.ts'

/** The repository a REST path is about (/repos/<owner>/<repo>/…), for a grant kept to one repository. */
const repoIn = (path: string) => /^\/?repos\/([^/]+\/[^/?]+)/.exec(path)?.[1]

let token = process.env.GITHUB_TOKEN ?? ''
/** The shared GitHub token changed (sharedEnv.ts): use it from the next call. */
export const tokenChanged = () => {
  token = process.env.GITHUB_TOKEN ?? ''
  scopes = { known: false }
}
async function getToken() {
  if (!token) token = (await promisify(execFile)('gh', ['auth', 'token'])).stdout.trim()
  return token
}

const etags = new Lru<string, { etag: string; body: unknown }>(3000) // whole answers, by path: one not here is fetched again
// Kept across restarts, in a file of this machine's own (a cache: never sent to another machine). Without it every
// restart (an update, a handover: dozens a day) read every PR again in full; with it GitHub answers "not changed" and
// the answer kept is used, which costs none of the hourly quota.
const ETAG_FILE = ownFile(join(STATE_DIR, 'github-cache.json'))
const KEEP_BYTES = 12 * 1024 * 1024
try {
  for (const [k, v] of JSON.parse(readFileSync(ETAG_FILE, 'utf8')) as [string, { etag: string; body: unknown }][])
    etags.set(k, v)
} catch {
  /* none yet, or unreadable: fetched again */
}
let etagsDirty = false
setInterval(() => {
  if (!etagsDirty) return
  etagsDirty = false
  // the ones used last, up to a size: written beside the state, then moved into place
  const out: [string, unknown][] = []
  let bytes = 0
  for (const e of [...etags].reverse()) {
    const j = JSON.stringify(e)
    if ((bytes += j.length) > KEEP_BYTES) break
    out.unshift(e)
  }
  void writeFile(`${ETAG_FILE}.tmp`, JSON.stringify(out), { mode: 0o600 })
    .then(() => rename(`${ETAG_FILE}.tmp`, ETAG_FILE))
    .catch(() => {})
}, 60_000).unref()

// GitHub's secondary limits punish bursts (many requests at once, or too many a minute), whatever the hourly quota
// says: every call to GitHub goes through one gate, a few at a time, and once GitHub says slow down nothing asks it
// again until the wait it gave (or a growing one: 1, 2, 4… up to 15 minutes) is over, or the limit only gets longer.
const AT_ONCE = 4
let running = 0
const queue: (() => void)[] = []
async function gate<T>(f: () => Promise<T>): Promise<T> {
  if (running >= AT_ONCE) await new Promise<void>((r) => queue.push(r))
  running++
  count()
  try {
    return await f()
  } finally {
    running--
    queue.shift()?.()
  }
}
const cool = { until: 0, strikes: 0 }
export const slowedUntil = () => (Date.now() < cool.until ? cool.until : 0)
// search has a limit of its own (about 30 a minute for the account, your agents' gh searches included): a refused
// search pauses searching only, with its last answer kept, while everything else syncs on
const searchCool = { until: 0, strikes: 0 }
const isSearch = (path: string) => path.startsWith('/search/')
const slowNotice = () =>
  `GitHub asked Concierge to slow down (too many requests at once): it syncs again at ${new Date(cool.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
// what Concierge asked GitHub, minute by minute, and what GitHub refused last: its secondary limit counts every client of
// the account (your agents' gh too), so this says whether Concierge's own share is what tripped it
const asked: number[] = []
let refused: { at: string; what: string; status: number; text: string } | undefined
const prune = () => {
  while (asked.length && Date.now() - asked[0] > 60_000) asked.shift()
}
const count = () => {
  asked.push(Date.now())
  prune()
}
export const githubTraffic = () => (
  prune(),
  { lastMinute: asked.length, refused, slowedUntil: slowedUntil() || undefined }
)
function slowDown(retryAfter: string | null, what = '', status = 0, text = '') {
  refused = { at: new Date().toISOString(), what, status, text: text.slice(0, 200) }
  console.warn(
    `github: refused ${what} (${status}), ${asked.length} requests in the last minute: ${text.slice(0, 160)}`,
  )
  const c = isSearch(what.replace(/^GET /, '')) ? searchCool : cool
  c.strikes = Math.min(c.strikes + 1, 5)
  const wait = Math.max(Number(retryAfter) * 1000 || 0, Math.min(15 * 60_000, 60_000 * 2 ** (c.strikes - 1)))
  c.until = Date.now() + wait
  console.warn(`github: secondary rate limit, waiting ${Math.round(wait / 1000)}s`)
}
const secondary = (status: number, text: string, retryAfter: string | null) =>
  (status === 403 || status === 429) && (/secondary rate limit|abuse/i.test(text) || !!retryAfter)

// REST's own hourly quota (GraphQL keeps ghBudget): read from every response. Spent, calls fail at once until it
// resets instead of asking GitHub again, which would keep it spent.
const rest = { remaining: Infinity, resetAt: 0 }
export const restBudget = () => ({ ...rest })

// What the token may do, as GitHub says on every REST answer (x-oauth-scopes): only a classic token or an OAuth one
// (gh's sign-in) says it. A fine-grained token or an app's says nothing: undefined then, known: false.
let scopes: { list?: string[]; known: boolean } = { known: false }
function noteScopes(h: Headers) {
  const v = h.get('x-oauth-scopes')
  if (v !== null)
    scopes = {
      known: true,
      list: v
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    } // a new token: tokenChanged forgets the old
}
/** The token's scopes as GitHub last reported them, or undefined when it doesn't report any (a fine-grained token). */
export const tokenScopes = (): string[] | undefined => (scopes.known ? scopes.list : undefined)
/** Read the scopes again now (after a new sign-in): /rate_limit costs no quota. */
export async function readScopes(): Promise<string[] | undefined> {
  scopes = { known: false }
  const res = await fetch('https://api.github.com/rate_limit', {
    headers: { Authorization: `Bearer ${await getToken()}`, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined)
  if (res) noteScopes(res.headers)
  return tokenScopes()
}

/** A REST call that keeps GitHub's status (the webhook setup tells "no admin" from "no scope"), through the same gate. */
export async function ghCall<T = unknown>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<{ status: number; json: T & { message?: string } }> {
  if (method !== 'GET') assertMayPublish(`${method} ${path.split('?')[0]}`, currentGrant(), repoIn(path)) // the switch (publish.ts)
  if (slowedUntil()) throw new Error(slowNotice())
  const res = await gate(async () =>
    fetch(`https://api.github.com${path}`, {
      method,
      ...(body !== undefined && { body: JSON.stringify(body) }),
      headers: {
        Authorization: `Bearer ${await getToken()}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      signal: AbortSignal.timeout(20_000),
    }),
  )
  noteScopes(res.headers)
  const text = await res.text()
  if (!res.ok && secondary(res.status, text, res.headers.get('retry-after'))) {
    slowDown(res.headers.get('retry-after'), `${method} ${path}`, res.status, text)
    throw new Error(slowNotice())
  }
  let json = {} as T & { message?: string }
  try {
    if (text) json = JSON.parse(text)
  } catch {
    /* a 204, or not JSON */
  }
  return { status: res.status, json }
}

// GET with ETag caching: a 304 costs no rate limit and returns the cached body.
/**
 * Whether a PR a run's words link to is the run's own: open, and opened since the run began or on a branch named for one
 * of its tickets. A run links to other PRs while it investigates (an old revert, a related fix); those are never its own.
 */
export async function runOwns(
  run: { ids: string[]; startedAt?: string; queuedAt: string },
  p: { repo: string; number: number },
): Promise<boolean> {
  try {
    const r = await gh<{ state: string; created_at: string; head: { ref: string } }>(
      `/repos/${p.repo}/pulls/${p.number}`,
    )
    if (r.state !== 'open') return false
    const ref = r.head.ref.toLowerCase()
    return (
      Date.parse(r.created_at) >= Date.parse(run.startedAt ?? run.queuedAt) - 60_000 ||
      run.ids.some((id) => ref.includes(id.toLowerCase()))
    )
  } catch {
    return false
  } // can't tell: not claimed (a missed link shows up again once the PR is tracked)
}

export async function gh<T>(path: string, accept = 'application/vnd.github+json'): Promise<T> {
  const cached = etags.get(path)
  if (rest.remaining <= 0 && Date.now() < rest.resetAt) {
    if (cached) return cached.body as T // what it said last is better than nothing
    throw new Error(`GitHub REST quota spent: resets at ${new Date(rest.resetAt).toISOString().slice(11, 16)} UTC`)
  }
  if (slowedUntil() || (isSearch(path) && Date.now() < searchCool.until)) {
    if (cached) return cached.body as T
    throw new Error(
      isSearch(path) && !slowedUntil()
        ? `GitHub's search is paused until ${new Date(searchCool.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} (too many searches)`
        : slowNotice(),
    )
  }
  const res = await gate(async () =>
    fetch(`https://api.github.com${path}`, {
      headers: {
        Authorization: `Bearer ${await getToken()}`,
        Accept: accept,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(cached && { 'If-None-Match': cached.etag }),
      },
      signal: AbortSignal.timeout(30_000), // a call GitHub never answers must not hold the gate's place forever
    }),
  )
  noteScopes(res.headers)
  const left = Number(res.headers.get('x-ratelimit-remaining')),
    reset = Number(res.headers.get('x-ratelimit-reset'))
  if (Number.isFinite(left) && Number.isFinite(reset) && reset > 0)
    Object.assign(rest, { remaining: left, resetAt: reset * 1000 })
  if ((res.status === 403 || res.status === 429) && (left === 0 || res.headers.get('retry-after'))) {
    Object.assign(rest, {
      remaining: 0,
      resetAt: reset ? reset * 1000 : Date.now() + Number(res.headers.get('retry-after') ?? 60) * 1000,
    })
  }
  if (res.status === 304 && cached) {
    ;(isSearch(path) ? searchCool : cool).strikes = 0
    return cached.body as T
  }
  if (res.status === 401) token = '' // re-read gh's token next time
  if (!res.ok) {
    const text = await res.text()
    if (secondary(res.status, text, res.headers.get('retry-after'))) {
      slowDown(res.headers.get('retry-after'), `GET ${path}`, res.status, text)
      if (cached) return cached.body as T
      throw new Error(
        isSearch(path)
          ? `GitHub's search is paused until ${new Date(searchCool.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} (too many searches)`
          : slowNotice(),
      )
    }
    throw new Error(`GitHub ${res.status} on ${path}: ${text.slice(0, 200)}`)
  }
  ;(isSearch(path) ? searchCool : cool).strikes = 0
  const body = await res.json()
  const etag = res.headers.get('etag')
  if (etag) {
    etags.set(path, { etag, body })
    etagsDirty = true
  }
  return body as T
}

export type Me = {
  login: string
  name: string | null
  avatar: string
  machine?: string
  reach?: { from: string; to: string }
  // who opens the page and from where: this machine itself, or a device on your tailnet through the link (as Tailscale names it)
  viewer?: { here: boolean; device?: string; os?: string; ip?: string; login?: string }
  // the machine answering: its role in the fleet, the build it runs, and whether it holds the lease (saves, runs agents)
  serving?: { role?: string; version?: string; control: boolean }
}
let me: Me | undefined
// who you are, kept: a restart while GitHub refuses (its quota spent, offline) still knows you
export async function getMe(): Promise<Me> {
  if (!me) {
    try {
      const u = await gh<{ login: string; name: string | null; avatar_url: string }>('/user')
      me = { login: u.login, name: u.name, avatar: u.avatar_url }
      if (state.me?.login !== me.login || state.me.avatar !== me.avatar || state.me.name !== me.name) {
        state.me = me
        save()
      }
    } catch (e) {
      if (!state.me) throw e
      return state.me
    }
  }
  return me
}

type SearchItem = { number: number; repository_url: string }
type PullJson = {
  number: number
  title: string
  body: string | null
  body_html?: string
  html_url: string
  draft: boolean
  state: string
  merged_at: string | null
  closed_at?: string | null
  created_at: string
  updated_at: string
  mergeable?: boolean | null // null while GitHub works it out
  user: { login: string; avatar_url: string }
  base: { ref: string }
  head: { ref: string; sha: string }
  additions: number
  deletions: number
  changed_files: number
}
type ReviewJson = { id: number; user: { login: string } | null; state: string; commit_id: string; submitted_at: string }

/**
 * A PR's fresh fields from GitHub, written onto the PR object already in state, never a new one: a request handler
 * that holds a PR across an await (reading its body, then setting its job) would otherwise write to an orphan.
 */
function upsertPr(id: string, fields: Partial<Pr> & Pick<Pr, 'id' | 'repo' | 'number'>) {
  return state.prs[id] ? Object.assign(state.prs[id], fields) : (state.prs[id] = fields as Pr)
}

/**
 * Whether a PR is closed, whether it was merged, and when: GitHub's own word and GitHub's own times, never "now". A
 * PR of yours that left the open search used to be stamped closed at the moment Concierge noticed, with no merged
 * flag: a merged PR read as "closed without being merged", and its date was the restart that noticed it.
 * `g` undefined: GitHub can't show it (deleted, out of reach). `watched` false: its repository left the watch list.
 * Both are closed here as of GitHub's last change to it. Open on GitHub, watched and not shown closed: it stays open
 * (the search lagged), and is asked again at the next sync.
 */
export function closedFrom(
  g: { state: string; mergedAt?: string | null; closedAt?: string | null } | undefined,
  p: { updatedAt?: string; closedAt?: string; closed?: boolean },
  watched = true,
): Pick<Pr, 'closed' | 'merged' | 'closedAt'> {
  if (g?.state === 'OPEN' && watched && !p.closed) return { closed: false, merged: undefined, closedAt: undefined }
  if (!g || g.state === 'OPEN') return { closed: true, merged: false, closedAt: p.closedAt ?? p.updatedAt }
  return { closed: true, merged: g.state === 'MERGED', closedAt: g.mergedAt ?? g.closedAt ?? p.closedAt ?? p.updatedAt }
}

/** Your PRs that left the open search (and the ones closed before merged was recorded): what GitHub says became of each,
 *  50 a query. A read GitHub refuses changes nothing: they are asked again at the next sync. */
async function settleGone(gone: Pr[]) {
  for (let k = 0; k < gone.length; k += 50) {
    const part = gone.slice(k, k + 50)
    const q = part
      .map((p, i) => {
        const [owner, name] = p.repo.split('/')
        return `p${i}: repository(owner:${JSON.stringify(owner)},name:${JSON.stringify(name)}){pullRequest(number:${Number(p.number)}){state mergedAt closedAt}}`
      })
      .join(' ')
    const d = await graphql<
      Record<
        string,
        { pullRequest?: { state: string; mergedAt: string | null; closedAt: string | null } | null } | null
      >
    >(`query{ rateLimit{remaining resetAt} ${q} }`, {}).catch((e) => {
      console.warn('sync: closed PRs not read:', (e as Error).message)
      return undefined
    })
    if (!d) return
    part.forEach((p, i) =>
      Object.assign(p, closedFrom(d[`p${i}`]?.pullRequest ?? undefined, p, p.repo in config.repos)),
    )
  }
}

async function refreshPr(repo: string, number: number, requested: boolean, login: string) {
  const id = `${repo}#${number}`
  const [p, reviews] = await Promise.all([
    // full+json adds body_html: GitHub-rendered, GitHub-sanitized markdown
    gh<PullJson>(`/repos/${repo}/pulls/${number}`, 'application/vnd.github.full+json'),
    gh<ReviewJson[]>(`/repos/${repo}/pulls/${number}/reviews?per_page=100`),
  ])
  const mine = reviews.filter((r) => r.user?.login === login && r.state !== 'PENDING').at(-1)
  const prev = state.prs[id] && { ...state.prs[id] }
  upsertPr(id, {
    id,
    repo,
    number,
    title: p.title,
    body: p.body ?? '',
    bodyHtml: p.body_html ?? '',
    url: p.html_url,
    author: { login: p.user.login, avatar: p.user.avatar_url },
    draft: p.draft,
    base: p.base.ref,
    head: p.head.ref,
    headSha: p.head.sha,
    mergeable: p.mergeable == null ? 'UNKNOWN' : p.mergeable ? 'MERGEABLE' : 'CONFLICTING', // a PR to review conflicts too (facts.ts); its CI isn't in this read
    additions: p.additions,
    deletions: p.deletions,
    changedFiles: p.changed_files,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
    firstSeenAt: prev?.firstSeenAt ?? new Date().toISOString(),
    requested,
    ...closedFrom(
      {
        state: p.state === 'open' ? 'OPEN' : p.merged_at ? 'MERGED' : 'CLOSED',
        mergedAt: p.merged_at,
        closedAt: p.closed_at,
      },
      { updatedAt: p.updated_at, closedAt: prev?.closedAt },
    ),
    // a fresh request on a dismissed PR brings it back
    dismissed: (prev?.dismissed ?? false) && !(requested && !prev?.requested),
    myReview: mine && { state: mine.state, commitId: mine.commit_id, submittedAt: mine.submitted_at },
  })
  const next = state.prs[id]
  if (prev && prev.headSha !== next.headSha) dropStaleNext(next)
  const pusher = prev && prev.headSha !== next.headSha ? await pusherOf(repo, next.headSha) : undefined
  const seen = reviews
    .filter((r) => r.state !== 'PENDING')
    .map((r) => ({ id: String(r.id), who: r.user?.login, state: r.state, at: r.submitted_at }))
  for (const e of changesOf(prev, next, login, { pusher, reviews: seen })) outside.push({ id, ...e })
  next.seenReviews = seen.map((r) => r.id)
}

/**
 * The PR moved on (a rebase, a push by you or another agent) after its last run ended: that run's suggested next steps
 * were for the code it left, so they go. Kept under the same message hash, so they aren't read again from it.
 * ponytail: a head seen within 2 minutes of the end is taken as the run's own push (the poll is a minute); a rebase
 * that quick keeps the old steps. Record the head at the run's end if that matters.
 */
export function dropStaleNext(p: Pr, now = Date.now()) {
  const j = p.job
  if (!j?.next || j.state !== 'done' || !j.endedAt || now - Date.parse(j.endedAt) < 120_000) return
  j.next = { ...j.next, steps: [], decisions: [], actions: [], directions: [] }
}

type MineNode = {
  number: number
  title: string
  body: string
  bodyHTML: string
  url: string
  isDraft: boolean
  createdAt: string
  updatedAt: string
  baseRefName: string
  headRefName: string
  headRefOid: string
  mergeable?: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN'
  additions: number
  deletions: number
  changedFiles: number
  reviewDecision: string | null
  author: { login: string; avatarUrl: string }
  repository: { nameWithOwner: string }
  reviewThreads: {
    nodes: {
      isResolved: boolean
      isOutdated?: boolean
      path?: string | null
      line?: number | null
      startLine?: number | null
      first: {
        nodes: {
          databaseId?: number
          author: { login: string; avatarUrl?: string } | null
          body?: string
          createdAt?: string
          url?: string
          diffHunk?: string
          reactionGroups?: { content: string; reactors?: { nodes: { login?: string; avatarUrl?: string }[] } }[]
        }[]
      }
      talk?: { nodes: { author: { login: string } | null; body?: string | null; createdAt?: string }[] }
      comments: {
        nodes: {
          id?: string
          databaseId?: number
          author: { login: string } | null
          body: string
          createdAt?: string
        }[]
      }
    }[]
  }
  commits?: { nodes: { commit: { oid: string; statusCheckRollup: { contexts: { nodes: Check[] } } | null } }[] }
  latestOpinionatedReviews?: { nodes: { state: string; author: { login: string; avatarUrl?: string } | null }[] }
  reviews: {
    nodes: {
      databaseId: number
      state: string
      submittedAt?: string
      body?: string
      author: { __typename?: string; login: string } | null
    }[]
  }
  comments: {
    nodes: {
      id?: string
      databaseId?: number
      author: { __typename: string; login: string } | null
      body: string
      createdAt?: string
    }[]
  }
  reviewRequests: { nodes: { requestedReviewer: { login?: string } | null }[] }
}

/** Every review thread of a PR, resolved ones too, as the board's feedback shows them (store.ts Pr.threads): where it
 *  is, who asked, its first words and the lines it is about (the end of its diff hunk), and who spoke when since. */
export function threadsOf(
  nodes: MineNode['reviewThreads']['nodes'],
  author: string,
): NonNullable<import('./store.ts').Pr['threads']> {
  return nodes.slice(0, 60).map((t) => {
    const f = t.first.nodes[0],
      plus = (f?.reactionGroups ?? [])
        .filter((g) => g.content === 'THUMBS_UP' || g.content === 'HEART')
        .flatMap((g) => g.reactors?.nodes ?? [])
        .map((u) => u.login)
        .filter((l): l is string => !!l && l !== author),
      hunk = f?.diffHunk
        ?.split('\n')
        .filter((l) => !l.startsWith('@@'))
        .slice(-4)
        .join('\n')
    return {
      ...(f?.databaseId && { thread: f.databaseId }),
      ...(f?.url && { url: f.url }),
      ...(t.path && { path: t.path }),
      ...(t.line && { line: t.line }),
      ...(t.startLine && t.line && t.startLine < t.line && { start: t.startLine }),
      resolved: t.isResolved,
      ...(t.isOutdated && { outdated: true }),
      ...(f?.author && { by: f.author.login }),
      ...(f?.createdAt && { at: f.createdAt }),
      ...firstWords(f?.body),
      ...(wholeWords(f?.body) && { full: wholeWords(f?.body) }),
      ...(hunk && { hunk }),
      ...(plus.length && { plus }),
      talk: (t.talk?.nodes ?? []).map((c) => ({
        by: c.author?.login ?? '',
        at: c.createdAt ?? '',
        ...(c.author?.login === author && { mine: true }),
        ...(wholeWords(c.body) && { said: wholeWords(c.body) }),
      })),
    }
  })
}

/** A write to GitHub's REST API (create an issue, a milestone, a sub-issue link): its answer, or what GitHub said. */
/** A comment as it was written, for the thread read whole (the Board's thread pane): its lines kept, no quote of the
 *  line answered, up to 2000 characters (an agent's answer can be pages long; its page on GitHub has the rest). */
export const wholeWords = (body?: string | null): string | undefined => {
  const t = (body ?? '')
    .replace(/^>.*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return t ? (t.length > 2000 ? `${t.slice(0, 2000).replace(/\s+\S*$/, '')}…` : t) : undefined
}
/** A comment's first words, for a reader who sees it in a list (no markup, no quote of the line answered). */
export const firstWords = (body?: string | null): { said?: string } => {
  const t = (body ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^>.*$/gm, ' ')
    .replace(/[*_`#>\[\]]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return t ? { said: t.length > 90 ? `${t.slice(0, 90).replace(/\s+\S*$/, '')}…` : t } : {}
}

export async function ghSend<T>(method: 'POST' | 'PATCH', path: string, body: unknown): Promise<T> {
  assertMayPublish(`${method} ${path.split('?')[0]}`, currentGrant(), repoIn(path)) // the switch (publish.ts)
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    body: JSON.stringify(body),
    headers: {
      Authorization: `Bearer ${await getToken()}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(30_000),
  })
  const json = (await res.json().catch(() => ({}))) as T & { message?: string }
  if (!res.ok) throw new Error(`GitHub: ${json.message ?? res.status}`)
  return json
}

/** GitHub's GraphQL budget as of the last poll (5000 points an hour, shared with your own `gh`). */
export const ghBudget: { remaining?: number; resetAt?: string } = {}
export async function graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  if (/^\s*mutation\b/.test(query)) assertMayPublish(`GitHub ${/\{\s*(\w+)/.exec(query)?.[1] ?? 'mutation'}`) // the switch (publish.ts)
  if (slowedUntil()) throw new Error(slowNotice())
  const res = await gate(async () =>
    fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { Authorization: `Bearer ${await getToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(45_000),
    }),
  )
  const json = (await res.json().catch(() => ({}))) as {
    data?: T & { rateLimit?: { remaining: number; resetAt: string } }
    errors?: { message: string }[]
  }
  if (!json.data) {
    const msg = json.errors?.[0]?.message ?? (json as { message?: string }).message ?? String(res.status)
    if (secondary(res.status, msg, res.headers.get('retry-after')) || /secondary rate limit/i.test(msg)) {
      slowDown(
        res.headers.get('retry-after'),
        `GraphQL ${query.match(/^\s*(?:query|mutation)?\s*(?:\([^)]*\))?\s*\{\s*(?:rateLimit\{[^}]*\}\s*)?(\w+)/)?.[1] ?? 'query'}`,
        res.status,
        msg,
      )
      throw new Error(slowNotice())
    }
    // refused for rate: GitHub's hourly counter can still read high (another limit on the account), so treat it as empty
    if (/rate limit/i.test(msg))
      Object.assign(ghBudget, { remaining: 0, resetAt: new Date(Date.now() + 15 * 60_000).toISOString() })
    throw new Error(`GitHub GraphQL: ${msg}`)
  }
  if (json.data.rateLimit) Object.assign(ghBudget, json.data.rateLimit)
  return json.data
}

const MINE_FIELDS = `number title body bodyHTML url isDraft createdAt updatedAt baseRefName headRefName headRefOid mergeable
  additions deletions changedFiles reviewDecision author{login avatarUrl} repository{nameWithOwner}
  reviewThreads(first:100){nodes{isResolved isOutdated path line startLine first: comments(first:1){nodes{databaseId author{login avatarUrl} body createdAt url diffHunk reactionGroups{content reactors(first:6){nodes{... on User{login avatarUrl}}}}}} talk: comments(last:8){nodes{author{login} body createdAt}} comments(last:1){nodes{id databaseId author{login} body createdAt}}}}
  reviewRequests(first:20){nodes{requestedReviewer{... on User{login}}}}
  reviews(last:30){nodes{databaseId state submittedAt body author{__typename login}}}
  latestOpinionatedReviews(first:20){nodes{state author{login avatarUrl}}}
  commits(last:1){nodes{commit{oid statusCheckRollup{contexts(last:100){nodes{__typename ... on CheckRun{name status conclusion startedAt} ... on StatusContext{context state createdAt}}}}}}}
  comments(last:20){nodes{id databaseId author{__typename login} body createdAt}}`
let mineFullAt = 0
// your PRs to read in full on the next sync whatever their updatedAt: replying in a review thread doesn't move it,
// so after the agent pushes or replies the thread counts would otherwise stay stale until the 10-minute full read
const forceMine = new Set<string>()
const FULL_EVERY = 10 * 60_000 // a resolved thread doesn't move a PR's updatedAt: re-read everything this often
const fullDue = (at: number, now = Date.now()) => now - at > FULL_EVERY - 30_000 // a minute tick a few ms early still counts

/**
 * Your own open PRs on the configured repos, with their unresolved thread counts (the /revise picker's filter).
 * Two steps, to stay light on GitHub's budget: a cheap list (about 1 point) every poll, then the full details
 * (threads, reviews: tens of points) only for PRs that changed since the last poll, and for all of them every 10 minutes.
 */
async function pollMine(skip?: (repo: string) => boolean): Promise<string[]> {
  const repos = Object.keys(config.repos)
    .map((r) => `repo:${r}`)
    .join(' ')
  // every page: a PR past the first page counted as gone, and was shown closed (68 open, 50 read)
  type Hit = { id: string; number: number; updatedAt: string; repository: { nameWithOwner: string } }
  const list = { search: { nodes: [] as Hit[] } }
  for (let after: string | null = null, page = 0; page < 10; page++) {
    // ponytail: 1000 open PRs; past that the rest read as closed
    const r: { search: { nodes: Hit[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } = await graphql(
      `
        query ($q: String!, $after: String) {
          rateLimit {
            remaining
            resetAt
          }
          search(query: $q, type: ISSUE, first: 100, after: $after) {
            pageInfo {
              hasNextPage
              endCursor
            }
            nodes {
              ... on PullRequest {
                id
                number
                updatedAt
                repository {
                  nameWithOwner
                }
              }
            }
          }
        }
      `,
      { q: `is:pr is:open author:@me archived:false ${repos}`, after },
    )
    list.search.nodes.push(...r.search.nodes)
    if (!r.search.pageInfo.hasNextPage) break
    after = r.search.pageInfo.endCursor
  }
  // a light sync (webhooks deliver the hooked repos: poll's comment) reads none of theirs, and none in full
  const full = !skip && fullDue(mineFullAt)
  const stale = list.search.nodes.filter((n) => {
    const id = `${n.repository.nameWithOwner}#${n.number}`
    return (
      forceMine.has(id) ||
      state.prs[id]?.closed ||
      (!skip?.(n.repository.nameWithOwner) && (full || state.prs[id]?.updatedAt !== n.updatedAt))
    )
  }) // one shown closed but still open: read again now
  forceMine.clear() // every one named is in stale, light sync or not
  const nodes: MineNode[] = []
  for (let k = 0; k < stale.length; k += 20) {
    const { nodes: got } = await graphql<{ nodes: MineNode[] }>(
      `query($ids:[ID!]!){ rateLimit{remaining resetAt} nodes(ids:$ids){ ... on PullRequest { ${MINE_FIELDS} } } }`,
      { ids: stale.slice(k, k + 20).map((n) => n.id) },
    )
    nodes.push(...got.filter(Boolean))
  }
  if (full) mineFullAt = Date.now()
  const json = { data: { search: { nodes } } }
  const stillOpen = new Set(list.search.nodes.map((n) => `${n.repository.nameWithOwner}#${n.number}`))

  const moreFeedback: string[] = []
  for (const n of json.data.search.nodes) {
    const repo = n.repository.nameWithOwner
    const id = `${repo}#${n.number}`
    const prev = state.prs[id] && { ...state.prs[id] }
    const open_ = n.reviewThreads.nodes.filter((t) => !t.isResolved)
    const unresolved = open_.length
    // your turn: an open thread whose last word is someone else's and isn't them closing it ("fixed", LGTM);
    // one you answered, or one they signed off on, waits on the reviewer to resolve
    // PR-level comments since your last one count the same way (a question on the PR, not on a line); bots don't
    const talk = n.comments.nodes,
      mineAt = talk.map((c) => c.author?.login).lastIndexOf(n.author.login)
    const human = (c: { author: { login: string; __typename?: string } | null }) =>
      !!c.author && c.author.__typename !== 'Bot' && !/\[bot\]$/i.test(c.author.login)
    // what someone else said last, on each open thread and on the PR since your last word there: judged by meaning,
    // once each (judge.ts), before anything is counted from it
    const lastWords = [...open_.map((t) => t.comments.nodes[0]), ...talk.slice(mineAt + 1)].filter(
      (c) => c && c.id && human(c) && c.author!.login !== n.author.login,
    )
    await judge(lastWords.map((c) => ({ id: c!.id!, body: c!.body ?? '' })))
    const said = talk.slice(mineAt + 1).filter((c) => human(c) && waitsOnYou(c, n.author.login))
    const reviewed = bodyReviews(n.reviews.nodes, mineAt >= 0 ? (talk[mineAt].createdAt ?? '') : '', n.author.login)
    // what the agent already read: a push of yours that started after it and ended with nothing left to do (it found
    // nothing to answer: a status note, "holding approval until…"). Only what came after that waits on you
    const seen = prev?.readAt,
      fresh = (at?: string) => !seen || !at || at > seen // review bodies only: comments go by verdict and id
    // a thread waits on you while its last word is someone else's: an answer would be the last word there, so a run
    // that read past it (and answered other threads) doesn't settle it. Only PR-level comments and review bodies, which
    // have no place to answer in, count as read once a run went past them
    const waitingOn = [...open_.map((t) => t.comments.nodes[0]).filter((c) => waitsOnYou(c, n.author.login)), ...said]
    // the same, with GitHub's numbers an agent names them by (a reply goes to a thread's first comment): replies.ts covered
    const waitingRefs = [
      ...open_
        .filter((t) => waitsOnYou(t.comments.nodes[0], n.author.login))
        .map((t) => ({
          id: t.comments.nodes[0].id!,
          db: t.comments.nodes[0].databaseId,
          thread: t.first.nodes[0]?.databaseId,
          ...(t.path && { path: t.path }),
          ...(t.line && { line: t.line }),
          ...firstWords(t.comments.nodes[0].body),
        })),
      ...said.map((c) => ({ id: c.id!, db: c.databaseId, ...firstWords(c.body) })),
    ].filter((r) => r.id)
    const awaiting = waitingOn.length + reviewed.filter((r) => fresh(r.submittedAt ?? undefined)).length
    const was = prev?.awaiting ?? prev?.unresolved ?? 0
    if (prev && awaiting > was) {
      moreFeedback.push(id)
      dropStaleNext(prev)
    } // its next moves were for before this feedback
    // feedback newer than the last revise round: stamped when threads start (or grow) waiting on you
    const feedbackAt = awaiting > was ? new Date().toISOString() : awaiting ? prev?.feedbackAt : undefined
    const threads = threadsOf(n.reviewThreads.nodes, n.author.login)
    // a peer's long comment on an open thread of your PR, in one sentence (gists.ts): summarised once, kept by its words
    {
      const author = n.author.login // (these are your own pull requests: the author is you)
      const open = threads.filter((t) => !t.resolved)
      await summarise(
        open.flatMap((t) => [
          t.by !== author ? t.full : undefined,
          ...t.talk.map((c) => (c.mine ? undefined : c.said)),
        ]),
      )
      for (const t of open) {
        const g = t.by !== author ? gistOf(t.full) : undefined
        if (g) t.gist = g
        for (const c of t.talk) {
          const cg = c.mine ? undefined : gistOf(c.said)
          if (cg) c.gist = cg
        }
      }
    }
    const avatars = Object.fromEntries(
      [
        ...n.reviewThreads.nodes.map((t) => t.first.nodes[0]?.author),
        ...n.reviewThreads.nodes.flatMap((t) =>
          (t.first.nodes[0]?.reactionGroups ?? []).flatMap((g) =>
            (g.reactors?.nodes ?? []).map((u) => (u.login ? { login: u.login, avatarUrl: u.avatarUrl } : null)),
          ),
        ),
        ...(n.latestOpinionatedReviews?.nodes ?? []).map((r) => r.author),
      ].flatMap((a) => (a?.avatarUrl ? [[a.login, a.avatarUrl]] : [])),
    )
    upsertPr(id, {
      threads,
      avatars,
      id,
      repo,
      number: n.number,
      title: n.title,
      body: n.body,
      bodyHtml: n.bodyHTML,
      url: n.url,
      author: { login: n.author.login, avatar: n.author.avatarUrl },
      draft: n.isDraft,
      base: n.baseRefName,
      head: n.headRefName,
      headSha: n.headRefOid,
      mergeable: n.mergeable,
      additions: n.additions,
      deletions: n.deletions,
      changedFiles: n.changedFiles,
      createdAt: n.createdAt,
      updatedAt: n.updatedAt,
      firstSeenAt: prev?.firstSeenAt ?? new Date().toISOString(),
      requested: false,
      closed: false,
      closedAt: undefined,
      merged: undefined,
      dismissed: prev?.dismissed ?? false, // open again: no closing date left behind
      mine: true,
      unresolved,
      awaiting,
      feedbackAt,
      reviewDecision: n.reviewDecision,
      waitingIds: waitingOn.map((c) => c?.id).filter((x): x is string => !!x),
      waitingRefs,
      ci: n.commits?.nodes[0]
        ? ciOf(
            n.commits.nodes[0].commit.oid,
            n.commits.nodes[0].commit.statusCheckRollup?.contexts.nodes ?? [],
            config.ciGate?.[repo],
          )
        : undefined,
    })
    const commenters = [
      ...new Set(
        [...open_.map((t) => t.comments.nodes[0]?.author?.login), ...said.map((c) => c.author?.login)].filter(
          (l): l is string => !!l && l !== n.author.login,
        ),
      ),
    ]
    if (prev && prev.headSha !== n.headRefOid) dropStaleNext(state.prs[id])
    const pusher = prev && prev.headSha !== n.headRefOid ? await pusherOf(repo, n.headRefOid) : undefined
    // the numeric id, as the REST refresh records it: one name per review, or each path would announce it again
    const reviews = n.reviews.nodes
      .filter((r) => r.state !== 'PENDING')
      .map((r) => ({ id: String(r.databaseId), who: r.author?.login, state: r.state, at: r.submittedAt }))
    for (const e of changesOf(prev, state.prs[id], n.author.login, { pusher, commenters, reviews }))
      outside.push({ id, ...e })
    state.prs[id].seenReviews = reviews.map((r) => r.id)
    // every new comment by someone else, whether or not it waits on you (a thank-you, a note, a question on the PR):
    // who and the start of it, once each. The first sight only notes where things stand
    const heard = [
      ...open_.map((t) => ({ c: t.comments.nodes[0], where: 'replied on a thread' })),
      ...talk.map((c) => ({ c, where: 'commented' })),
    ].filter(
      ({ c }) =>
        c?.createdAt &&
        c.author?.login &&
        c.author.login !== n.author.login &&
        (c.author as { __typename?: string }).__typename !== 'Bot' &&
        !/\[bot\]$/i.test(c.author.login),
    )
    const newest = heard.reduce<string | undefined>(
      (a, { c }) => (!a || c!.createdAt! > a ? c!.createdAt! : a),
      prev?.heardAt,
    )
    if (prev?.heardAt)
      for (const { c, where } of heard
        .filter(({ c }) => c!.createdAt! > prev.heardAt!)
        .sort((a, b) => a.c!.createdAt!.localeCompare(b.c!.createdAt!))) {
        const said = (c!.body ?? '')
          .replace(/\[!\[Generated by[^\]]*\]\([^)]*\)\]\([^)]*\)/gi, '')
          .replace(/\s+/g, ' ')
          .trim()
        outside.push({
          id,
          who: c!.author!.login,
          at: c!.createdAt,
          info: true,
          text: `${where}: “${said.length > 140 ? `${said.slice(0, 137)}…` : said}”`,
        })
      }
    state.prs[id].heardAt = newest
    // whoever started a thread, asked for changes, or wrote a review with comments in its body: once answered, theirs to look again
    const askers = [
      ...open_.map((t) => t.first.nodes[0]?.author?.login),
      ...reviews.filter((r) => r.state === 'CHANGES_REQUESTED').map((r) => r.who),
      ...n.reviews.nodes.filter((r) => r.state === 'COMMENTED' && r.body?.trim()).map((r) => r.author?.login),
    ]
    // already asked again (a review request is pending), or approved since (their latest verdict, comments aside):
    // nothing more to ask of them
    const pending = new Set(n.reviewRequests.nodes.map((r) => r.requestedReviewer?.login).filter(Boolean))
    // each reviewer's verdict as GitHub keeps it, first: the last 30 reviews miss an approval that thread replies (each
    // a COMMENTED review) pushed out; a newer one among them still wins
    const opinions = [
      ...(n.latestOpinionatedReviews?.nodes ?? []).map((r) => ({ who: r.author?.login, state: r.state })),
      ...reviews,
    ]
    const approved = approvedNow(opinions)
    state.prs[id].verdicts = verdictsOf(opinions, pending as Set<string>, n.author.login)
    // someone newly asked for changes, with or without a comment to answer: new feedback (the stack's word before it
    // no longer holds, and a pass works through what they asked)
    const asked = (v?: { who: string; state: string }[]) =>
      new Set((v ?? []).filter((x) => x.state === 'CHANGES_REQUESTED').map((x) => x.who))
    if (prev && newApproval(prev.verdicts, state.prs[id].verdicts)) state.prs[id].approvedAt = new Date().toISOString()
    const before = asked(prev?.verdicts)
    if (prev && [...asked(state.prs[id].verdicts)].some((w) => !before.has(w))) {
      state.prs[id].feedbackAt = new Date().toISOString()
      dropStaleNext(state.prs[id])
      if (!moreFeedback.includes(id)) moreFeedback.push(id)
    }
    state.prs[id].reviewers = [
      ...new Set(
        askers.filter(
          (l): l is string =>
            !!l && l !== n.author.login && !pending.has(l) && !approved.has(l) && !/\[bot\]$|bot$/i.test(l),
        ),
      ),
    ]
  }
  // gone from the open search: merged or closed
  // (and the ones closed before `merged` was recorded: read once, so an old "closed" that was a merge says so)
  await settleGone(
    Object.values(state.prs).filter((p) => p.mine && !stillOpen.has(p.id) && (!p.closed || p.merged === undefined)),
  )
  return moreFeedback
}

type Verdict = NonNullable<import('./store.ts').Pr['verdicts']>[number]
/** Each reviewer's latest word (a verdict outranks a later plain comment), a pending request over an older verdict; no bots. */
export function verdictsOf(
  reviews: { who?: string; state: string }[],
  pending: Set<string>,
  author: string,
): Verdict[] {
  const latest = new Map<string, Verdict['state']>()
  for (const r of reviews) {
    if (!r.who || r.who === author || /\[bot\]$|bot$/i.test(r.who)) continue
    if (r.state === 'APPROVED' || r.state === 'CHANGES_REQUESTED') latest.set(r.who, r.state)
    else if (r.state === 'DISMISSED') latest.delete(r.who)
    else if (r.state === 'COMMENTED' && !latest.has(r.who)) latest.set(r.who, 'COMMENTED')
  }
  for (const who of pending) if (who !== author) latest.set(who, 'REQUESTED')
  const rank = { CHANGES_REQUESTED: 0, REQUESTED: 1, COMMENTED: 2, APPROVED: 3 }
  return [...latest].map(([who, state]) => ({ who, state })).sort((a, b) => rank[a.state] - rank[b.state])
}

/** Whether someone approves now who did not at the last look. */
export const newApproval = (was: Verdict[] = [], is: Verdict[] = []) =>
  is.some((v) => v.state === 'APPROVED' && !was.some((w) => w.who === v.who && w.state === 'APPROVED'))

/** Who approved, by their latest verdict (oldest review first; a comment alone changes nothing). */
export function approvedNow(reviews: { who?: string; state: string }[]): Set<string> {
  const latest = new Map<string, string>()
  for (const r of reviews)
    if (r.who && (r.state === 'APPROVED' || r.state === 'CHANGES_REQUESTED' || r.state === 'DISMISSED'))
      latest.set(r.who, r.state)
  return new Set([...latest].filter(([, st]) => st === 'APPROVED').map(([who]) => who))
}

/** Sync tracked PRs with GitHub. Returns ids that newly entered review-requested, and own PRs with new feedback. */
/**
 * Is an open thread's last comment your turn? Not when it is yours, and not when the reviewer closes it: a verdict
 * badge from the review-exchange vocabulary (fixed, already fixed, won't fix) or a withdrawn point, a plain sign-off (LGTM, looks good), or
 * an acknowledgement ("Confirmed in bb87487: …", "Agreed, that's a fair trade…") that asks nothing: no question mark,
 * no new finding. Closing it is the reviewer's (review-exchange: the reviewer resolves). Anything else is your turn.
 */
/**
 * Reviews whose feedback is only in their own text (no line threads) wait on you too: each reviewer's latest review,
 * if it says something, isn't an approval, and nothing of yours came after it (a PR comment, or a thread reply, which
 * GitHub files as a review of yours). A later review by the same person (an approval) replaces it.
 */
export function bodyReviews(reviews: MineNode['reviews']['nodes'], lastComment: string, me: string) {
  const after = [lastComment, ...reviews.filter((r) => r.author?.login === me).map((r) => r.submittedAt ?? '')].reduce(
    (a, b) => (b > a ? b : a),
    '',
  )
  const latest = new Map<string, MineNode['reviews']['nodes'][number]>()
  for (const r of reviews)
    if (r.author && r.author.login !== me && r.state !== 'PENDING' && r.state !== 'DISMISSED')
      latest.set(r.author.login, r)
  return [...latest.values()].filter(
    (r) =>
      (r.state === 'COMMENTED' || r.state === 'CHANGES_REQUESTED') &&
      (r.submittedAt ?? '') > after &&
      r.author?.__typename !== 'Bot' &&
      !/\[bot\]$/i.test(r.author?.login ?? '') &&
      !!r.body?.trim() &&
      waitsOnYou(r, me),
  )
}

/**
 * Does someone's comment wait on you? Facts, not phrases: yours or nobody's, no; the review skills' own verdict badges
 * (![fixed], ![won't fix]: a fixed protocol), no; marked as needing no answer, no; else its verdict by meaning (judge.ts),
 * and a comment not judged (yet, or the judging failed) waits: nothing is hidden by a guess.
 */
export function waitsOnYou(
  last: { id?: string; author: { login: string } | null; body?: string } | undefined,
  me: string,
): boolean {
  if (!last || !last.author || last.author.login === me) return false
  if (/(^|\n)\s*!\[(fixed|already fixed|won't fix|withdrawn)\]/i.test(last.body ?? '')) return false
  if (last.id && settled(last.id)) return false
  return !last.id || verdictOf(last.id) !== false
}

/** What happened to a PR from outside since the last sync: someone else's push, comments waiting on you, a new verdict. */
export function changesOf(
  prev: Pr | undefined,
  next: Pr,
  me: string,
  ctx: {
    pusher?: string
    commenters?: string[]
    reviews?: { id: string; who?: string; state: string; at?: string }[]
  } = {},
): { text: string; who?: string; at?: string }[] {
  if (!prev) return []
  const out: { text: string; who?: string; at?: string }[] = []
  if (prev.headSha && prev.headSha !== next.headSha && ctx.pusher !== me)
    out.push({ who: ctx.pusher, text: `pushed ${next.headSha.slice(0, 7)}` })
  const was = prev.awaiting ?? prev.unresolved ?? 0,
    now = next.awaiting ?? next.unresolved ?? 0
  if (next.mine && now > was)
    out.push({
      who: ctx.commenters?.join(', '),
      text: `left ${now - was} new comment${now - was === 1 ? '' : 's'} waiting on you`,
    })
  // each new review by someone else, with who and what (the first sight only records what is there)
  const VERB: Record<string, string> = {
    APPROVED: 'approved',
    CHANGES_REQUESTED: 'requested changes',
    COMMENTED: 'reviewed with comments',
  }
  // a list in the old GraphQL-id format can't be compared: this round records what is there without announcing it
  if (prev.seenReviews && !prev.seenReviews.some((x) => x.startsWith('PRR_')))
    for (const r of ctx.reviews ?? [])
      if (r.who !== me && VERB[r.state] && !prev.seenReviews.includes(r.id))
        out.push({ who: r.who, text: VERB[r.state], ...(r.at && { at: r.at }) }) // when it was submitted, not when we noticed
  // a PR you already reviewed asks for you again
  if (!next.mine && !prev.requested && next.requested && prev.myReview)
    out.push({ text: 'asked for your review again' })
  return out
}
/** Outside events found by the last sync, for the server to put in each PR's Activity. */
export const outside: { id: string; text: string; who?: string; at?: string; info?: true }[] = [] // info: worth knowing, not waiting on you
const pusherOf = (repo: string, sha: string) =>
  gh<{ author: { login: string } | null }>(`/repos/${repo}/commits/${sha}`).then(
    (c) => c.author?.login,
    () => undefined,
  )

const readAt = new Map<string, number>() // when each review PR was last read in full
/**
 * The tracked PRs worth reading in full this sync: those whose updatedAt moved since the last read (50 a GraphQL
 * query, about a point each), the ones never read, those `also` names, and any not read for FULL_EVERY. If the cheap
 * read fails, all of them (as before), unless GitHub asked to slow down.
 */
async function changedOf(ids: string[], also: (id: string) => boolean): Promise<string[]> {
  const now = Date.now(),
    moved = new Map<string, string>()
  try {
    for (let k = 0; k < ids.length; k += 50) {
      const part = ids.slice(k, k + 50)
      const q = part
        .map((id, i) => {
          const [repo, n] = id.split('#'),
            [owner, name] = repo.split('/')
          return `p${i}: repository(owner:${JSON.stringify(owner)},name:${JSON.stringify(name)}){pullRequest(number:${Number(n)}){updatedAt}}`
        })
        .join(' ')
      const d = await graphql<Record<string, { pullRequest?: { updatedAt: string } } | null>>(
        `query{ rateLimit{remaining resetAt} ${q} }`,
        {},
      )
      part.forEach((id, i) => {
        const u = d[`p${i}`]?.pullRequest?.updatedAt
        if (u) moved.set(id, u)
      })
    }
  } catch (e) {
    if (slowedUntil()) return []
    console.warn('sync: change check failed, reading every PR:', (e as Error).message)
    return ids
  }
  const due = ids.filter((id) => {
    const p = state.prs[id],
      at = readAt.get(id)
    return !p || !at || fullDue(at, now) || also(id) || !moved.has(id) || moved.get(id) !== p.updatedAt
  })
  for (const id of due) readAt.set(id, now)
  return due
}

/**
 * `skip`: a light sync, between full ones, while webhooks deliver (index.ts doPoll). The rule: a repository whose hook
 * delivered lately (hooks.ts hookLive) is left to its webhook; everything else is read as every minute before. So the
 * review-request search still runs (one call: requests on repositories without a hook, and requests to a team), PRs
 * on unhooked repositories still get the cheap change check, and your PRs there still get theirs. A full sync every
 * 10 minutes reads everything, hooked or not: the safety net for a delivery that never came.
 */
export async function poll(
  o: { skip?: (repo: string) => boolean } = {},
): Promise<{ fresh: string[]; feedback: string[] }> {
  const { skip } = o
  const { login } = await getMe()
  const t0 = Date.now(),
    lap: string[] = []
  const mark = (what: string) => lap.push(`${what} ${((Date.now() - t0) / 1000).toFixed(1)}s`)
  const q = encodeURIComponent('is:open is:pr archived:false review-requested:@me')
  // GitHub's search can be paused for the account (its small allowance is shared with your agents' gh): then the PRs
  // already known to wait on your review stand in, and the rest of the sync goes on instead of failing whole
  const items = await gh<{ items: SearchItem[] }>(`/search/issues?q=${q}&per_page=100`).then(
    (r) => r.items,
    (e: Error) => {
      if (!/search is paused/.test(e.message)) throw e
      console.warn(`sync: ${e.message}; using the review requests already known`)
      return undefined
    },
  )
  const requested = new Set(
    items
      ? items.map((i) => `${i.repository_url.split('/repos/')[1]}#${i.number}`)
      : Object.values(state.prs)
          .filter((p) => p.requested && !p.closed)
          .map((p) => p.id),
  )
  const fresh = [...requested].filter((id) => !state.prs[id]?.requested)

  // Requested PRs plus anything still open that we track (GitHub drops the request once you review).
  const ids = new Set([
    ...requested,
    ...Object.values(state.prs)
      .filter((p) => !p.closed && !p.mine)
      .map((p) => p.id),
  ])
  // only what changed is read in full (GitHub's advice: fetch what changed, not everything every minute): one cheap
  // GraphQL read gives every tracked PR's updatedAt, and a PR is read again when that moved, it is new, its request
  // came or went, or it hasn't been read for 10 minutes (a few things don't move updatedAt)
  const flipped = (id: string) => requested.has(id) !== !!state.prs[id]?.requested
  const due = await changedOf(
    [...ids].filter((id) => !skip || flipped(id) || !skip(id.slice(0, id.lastIndexOf('#')))),
    flipped,
  )
  await Promise.all(
    due.map((id) => {
      // gate() keeps it to a few at a time
      const [repo, n] = id.split('#')
      return refreshPr(repo, Number(n), requested.has(id), login).catch((e) => console.error(id, e.message))
    }),
  )
  mark(`to-review (${due.length} of ${ids.size} read)`)
  // every watched repository hooked: nothing of yours to read until the full sync (the webhooks bring it)
  const allHooked = !!skip && Object.keys(config.repos).every(skip)
  const feedback = allHooked
    ? []
    : await pollMine(skip).catch((e) => {
        console.error('my PRs:', e.message)
        return []
      })
  mark('mine')
  kickStacks()
  // a slow sync says where its time went
  if (Date.now() - t0 > 15_000) console.warn(`sync took ${((Date.now() - t0) / 1000).toFixed(0)}s: ${lap.join(', ')}`)
  save()
  return { fresh, feedback }
}

// stacks change rarely and take the longest: they fill in after the sync, which doesn't wait for them
function kickStacks() {
  if (!stacking)
    stacking = refreshStacks()
      .catch((e) => console.error('stacks:', e.message))
      .finally(() => {
        stacking = undefined
        save()
        onStacks()
      })
}

/**
 * Read these PRs now, as a sync would (a webhook said they changed: hooks.ts). `requested`: what the delivery said
 * about a review request for you (true: asked, false: withdrawn); else what is known. A PR not tracked is read only
 * when it asks for you (it joins, as a poll would add it) or is yours on a watched repository (your-PRs read).
 * Returns the ids that newly entered review-requested, like poll().
 */
export async function pollPrs(
  targets: { id: string; requested?: boolean; mine?: boolean }[],
): Promise<{ fresh: string[] }> {
  const { login } = await getMe()
  const fresh: string[] = []
  let mineToo = false
  await Promise.all(
    targets.map(async (t) => {
      const p = state.prs[t.id],
        [repo, n] = [t.id.slice(0, t.id.lastIndexOf('#')), Number(t.id.slice(t.id.lastIndexOf('#') + 1))]
      if (p?.mine || (!p && t.mine && repo in config.repos)) {
        forceMine.add(t.id)
        mineToo = true
        return
      }
      if (!p && t.requested !== true) return
      const requested = t.requested ?? p!.requested
      if (requested && !p?.requested) fresh.push(t.id)
      await refreshPr(repo, n, requested, login).catch((e) => console.error(t.id, e.message))
      readAt.set(t.id, Date.now())
    }),
  )
  if (mineToo) await pollMine(() => true).catch((e) => console.error('my PRs:', e.message)) // only the ones named (forceMine)
  kickStacks()
  save()
  return { fresh }
}

/** Repos you were involved in (author, reviewer, mentioned) on PRs in the last 90 days, with PR counts. */
export async function searchRepos(): Promise<Map<string, number>> {
  const since = new Date(Date.now() - 90 * 86400_000).toISOString().slice(0, 10)
  const q = encodeURIComponent(`is:pr involves:@me updated:>${since}`)
  const { items } = await gh<{ items: SearchItem[] }>(`/search/issues?q=${q}&per_page=100`)
  const counts = new Map<string, number>()
  for (const i of items) {
    const r = i.repository_url.split('/repos/')[1]
    counts.set(r, (counts.get(r) ?? 0) + 1)
  }
  return counts
}

export type RepoHit = { repo: string; private: boolean; description?: string; pushedAt?: string }
type ApiRepo = {
  full_name: string
  private: boolean
  description: string | null
  pushed_at: string | null
  archived?: boolean
}
const hit = (r: ApiRepo): RepoHit => ({
  repo: r.full_name,
  private: r.private,
  description: r.description ?? undefined,
  pushedAt: r.pushed_at ?? undefined,
})
let mine: { at: number; list: Promise<RepoHit[]> } | undefined
/** Every repository your account reaches (yours, as a collaborator, your organisations'), most recently pushed first:
 *  read once and kept 10 minutes, so searching it is instant. Up to 1000. */
export function myRepos(): Promise<RepoHit[]> {
  if (mine && Date.now() - mine.at < 10 * 60_000) return mine.list
  const list = (async () => {
    const out: RepoHit[] = []
    for (let page = 1; page <= 10; page++) {
      const batch = await gh<ApiRepo[]>(
        `/user/repos?per_page=100&page=${page}&sort=pushed&affiliation=owner,collaborator,organization_member`,
      )
      out.push(...batch.filter((r) => !r.archived).map(hit))
      if (batch.length < 100) break
    }
    return out
  })()
  mine = { at: Date.now(), list }
  list.catch(() => {
    mine = undefined
  })
  return list
}
/** One repository by name, any you can read (a public one outside your account too), or undefined. */
export const repoByName = (repo: string): Promise<RepoHit | undefined> =>
  gh<ApiRepo>(`/repos/${repo}`).then(hit, () => undefined)

/** The repo's default branch (develop, main…), the one the codebase map follows. */
// a repo's default branch practically never changes: asked once per repo per run of the server
const trunks = new Map<string, Promise<string>>(),
  trunkNames = new Map<string, string>()
export function defaultBranch(repo: string): Promise<string> {
  if (!trunks.has(repo))
    trunks.set(
      repo,
      gh<{ default_branch: string }>(`/repos/${repo}`)
        .then((r) => (trunkNames.set(repo, r.default_branch), r.default_branch))
        .catch((e) => {
          trunks.delete(repo)
          throw e
        }),
    )
  return trunks.get(repo)!
}
/** The same, for a reader that can't wait (factsNow.ts): the name once known, undefined until then (and it is asked for). */
export const trunkOf = (repo: string): string | undefined =>
  trunkNames.get(repo) ?? (void defaultBranch(repo).catch(() => {}), undefined)

// --- stacked PRs: each PR's base is the head branch of the PR below it ----------------------

type OpenPull = {
  number: number
  title: string
  html_url: string
  draft: boolean
  user: { login: string }
  head: { ref: string; repo?: { full_name?: string } | null }
  base: { ref: string }
}
const ref = (repo: string, p: OpenPull): StackRef => ({
  repo,
  number: p.number,
  title: p.title,
  url: p.html_url,
  head: p.head.ref,
  base: p.base.ref,
  author: p.user.login,
  draft: p.draft,
})
const STACK_EVERY = 10 * 60_000
const MAX_DEPTH = 30 // PRs followed each way; `seen` already stops a circle. 12 cut a 24-PR stack into windows that never grouped

/**
 * The stacks GitHub itself lists, as lines through the open PRs: a PR's own `stack` object says which stack it is in and
 * where (position 1 is the bottom); the stack's members, bottom to top, come from the Stacks API. When that gives no list,
 * the tracked PRs of the stack in the order of their positions. Every PR of one stack gets the same line.
 */
export function linesFrom(
  repo: string,
  pulls: OpenPull[],
  infos: Map<number, StackOf | null>,
  members: Map<number, number[] | undefined>,
) {
  const open = new Map(pulls.map((p) => [p.number, p]))
  const out = new Map<number, { below?: number; line: StackRef[]; gh: StackOf | null }>()
  for (const [number, gh] of infos) {
    if (!gh) {
      out.set(number, { line: [], gh: null })
      continue
    }
    const ordered =
      members.get(gh.number) ??
      [...infos]
        .flatMap(([n, i]) => (i?.number === gh.number ? [{ n, at: i.position }] : []))
        .sort((a, b) => a.at - b.at)
        .map((x) => x.n)
    const line = ordered.flatMap((n) => (open.has(n) ? [ref(repo, open.get(n)!)] : [])) // a merged one has left it
    out.set(number, { below: line[line.findIndex((x) => x.number === number) - 1]?.number, line, gh })
  }
  return out
}

/** The open PRs a PR is built on, bottom first (each one's head is the next one's base), for a chain GitHub doesn't list as a
 *  stack yet: what there is to link. Only branches of this repository count: a fork's branch of the same name is another branch. */
export function builtOn(repo: string, pulls: OpenPull[], number: number, trunk: string): number[] {
  const byHead = new Map(
    pulls.filter((p) => !p.head.repo?.full_name || p.head.repo.full_name === repo).map((p) => [p.head.ref, p]),
  )
  const below: number[] = [],
    seen = new Set([number])
  for (
    let base = pulls.find((p) => p.number === number)?.base.ref, i = 0;
    base && base !== trunk && i < MAX_DEPTH;
    i++
  ) {
    const b = byHead.get(base)
    if (!b || seen.has(b.number)) break
    seen.add(b.number)
    below.unshift(b.number)
    base = b.base.ref
  }
  return below.length ? [...below, number] : []
}

let stacking: Promise<void> | undefined
// when each repository's stacks were last worked out, and from which heads: kept in memory, not in the state, so a
// check that finds nothing new doesn't rewrite (and sync) the state. A restart works them out once.
const stacked = new Map<string, { at: number; sig: string }>()
/** Work this PR's stack out again at the next sync (after something changed how it sits: a rebase, a link). */
export const restack = (id: string) => stacked.delete(id.slice(0, id.lastIndexOf('#')))
let onStacks = () => {}
/** Called when stacks finish refreshing after a sync (the server re-sends the PR list). */
export const setOnStacks = (f: () => void) => {
  onStacks = f
}

async function refreshStacks() {
  const byRepo = new Map<string, Pr[]>()
  for (const pr of Object.values(state.prs)) if (!pr.closed) byRepo.set(pr.repo, [...(byRepo.get(pr.repo) ?? []), pr])
  await Promise.all(
    [...byRepo].map(async ([repo, prs]) => {
      // due: never worked out since the server started, a tracked PR's head or base moved (or one came or went), or older than STACK_EVERY
      const sig = prs
          .map((p) => `${p.number}:${p.headSha}:${p.base}`)
          .sort()
          .join(','),
        was = stacked.get(repo)
      if (was && was.sig === sig && Date.now() - was.at < STACK_EVERY) return
      try {
        const pulls: OpenPull[] = []
        for (let page = 1; page <= 10; page++) {
          // 1000 open PRs: past that the rest count as not stacked
          const got = await gh<OpenPull[]>(`/repos/${repo}/pulls?state=open&per_page=100&page=${page}`)
          pulls.push(...got)
          if (got.length < 100) break
        }
        const trunk = await defaultBranch(repo).catch(() => 'main')
        const infos = new Map<number, StackOf | null>()
        await Promise.all(
          prs.map(async (pr) => {
            const g = (await gh<{ stack?: StackOf }>(`/repos/${repo}/pulls/${pr.number}`)).stack
            infos.set(pr.number, g ? { number: g.number, position: g.position, size: g.size } : null)
          }),
        )
        const members = new Map<number, number[] | undefined>()
        await Promise.all(
          [...new Set([...infos.values()].flatMap((i) => (i ? [i.number] : [])))].map(async (n) =>
            members.set(n, await membersOf(repo, n)),
          ),
        )
        const found = linesFrom(repo, pulls, infos, members)
        for (const pr of prs) {
          const f = found.get(pr.number)
          if (!f) continue
          pr.stack = f.line.length > 1 ? f.line : undefined
          pr.below = f.below
          pr.ghStack = f.gh
          // yours, built on another PR but in no stack on GitHub: what there is to link
          const chain = pr.mine && !f.gh ? builtOn(repo, pulls, pr.number, trunk) : []
          pr.builtOn = chain.length ? chain : undefined
        }
        stacked.set(repo, { at: Date.now(), sig })
      } catch (e) {
        console.error('stacks', repo, (e as Error).message)
      }
    }),
  )
}

/** Refresh one tracked PR right away (after a post or approve, so the new review shows without waiting for a poll). */
export async function refreshOne(id: string) {
  const pr = state.prs[id]
  if (!pr) return
  // your own PR: its threads and reviews come from the your-PRs read, in full
  if (pr.mine) {
    forceMine.add(id)
    await pollMine()
    save()
    return
  }
  const { login } = await getMe()
  await refreshPr(pr.repo, pr.number, pr.requested, login)
  save()
}

export type PrHealth = {
  ci: 'success' | 'failure' | 'pending' | 'none'
  openThreads: number
  actionable: boolean
  state: string
  merged: boolean
  base: string
  head: string
}
const HEALTH_FIELDS = `state merged author{login} baseRefName headRefName
        commits(last:1){nodes{commit{statusCheckRollup{state}}}}
        reviewThreads(first:100){nodes{isResolved comments(last:1){nodes{author{login}}}}}`
function healthOf(pr: any): PrHealth {
  const rollup: string | undefined = pr.commits.nodes[0]?.commit.statusCheckRollup?.state
  const ci = !rollup
    ? 'none'
    : rollup === 'SUCCESS'
      ? 'success'
      : rollup === 'FAILURE' || rollup === 'ERROR'
        ? 'failure'
        : 'pending'
  const openThreads = pr.reviewThreads.nodes.filter(
    (t: any) => !t.isResolved && t.comments.nodes[0]?.author?.login !== pr.author?.login,
  ).length
  return {
    ci,
    openThreads,
    actionable: ci === 'failure' || openThreads > 0,
    state: pr.state,
    merged: pr.merged,
    base: pr.baseRefName,
    head: pr.headRefName,
  }
}
/**
 * Many PRs' health in a few GraphQL reads (20 a query, one after another): a read per PR, all at once, is the burst
 * GitHub's secondary limit punishes. A PR it can't see is left out of the answer.
 */
export async function prHealthMany(prs: { repo: string; number: number }[]): Promise<Map<string, PrHealth>> {
  const out = new Map<string, PrHealth>()
  for (let k = 0; k < prs.length; k += 20) {
    const part = prs.slice(k, k + 20)
    const q = part
      .map((p, i) => {
        const [owner, name] = p.repo.split('/')
        return `p${i}: repository(owner:${JSON.stringify(owner)},name:${JSON.stringify(name)}){pullRequest(number:${Number(p.number)}){ ${HEALTH_FIELDS} }}`
      })
      .join(' ')
    const d = await graphql<Record<string, { pullRequest?: any } | null>>(
      `query{ rateLimit{remaining resetAt} ${q} }`,
      {},
    )
    part.forEach((p, i) => {
      const pr = d[`p${i}`]?.pullRequest
      if (pr) out.set(`${p.repo}#${p.number}`, healthOf(pr))
    })
  }
  return out
}

/** Does this PR need its author? Red CI, or an unresolved thread whose last comment isn't the author's. */
export async function prHealth(
  repo: string,
  number: number,
): Promise<{
  ci: 'success' | 'failure' | 'pending' | 'none'
  openThreads: number
  actionable: boolean
  state: string
  merged: boolean
  base: string
  head: string
}> {
  const [owner, name] = repo.split('/')
  const d = await graphql<{ repository?: { pullRequest?: any } }>(
    `
      query ($owner: String!, $name: String!, $number: Int!) {
        rateLimit {
          remaining
          resetAt
        }
        repository(owner: $owner, name: $name) {
          pullRequest(number: $number) {
            state
            merged
            author {
              login
            }
            baseRefName
            headRefName
            commits(last: 1) {
              nodes {
                commit {
                  statusCheckRollup {
                    state
                  }
                }
              }
            }
            reviewThreads(first: 100) {
              nodes {
                isResolved
                comments(last: 1) {
                  nodes {
                    author {
                      login
                    }
                  }
                }
              }
            }
          }
        }
      }
    `,
    { owner, name, number },
  )
  const pr = d.repository?.pullRequest
  if (!pr) throw new Error(`no PR ${repo}#${number}`)
  const rollup: string | undefined = pr.commits.nodes[0]?.commit.statusCheckRollup?.state
  const ci = !rollup
    ? 'none'
    : rollup === 'SUCCESS'
      ? 'success'
      : rollup === 'FAILURE' || rollup === 'ERROR'
        ? 'failure'
        : 'pending'
  const openThreads = pr.reviewThreads.nodes.filter(
    (t: any) => !t.isResolved && t.comments.nodes[0]?.author?.login !== pr.author.login,
  ).length
  return {
    ci,
    openThreads,
    actionable: ci === 'failure' || openThreads > 0,
    state: pr.state,
    merged: pr.merged,
    base: pr.baseRefName,
    head: pr.headRefName,
  }
}
