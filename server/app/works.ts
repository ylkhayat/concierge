// --- Works (work.ts): what is linked shares one memory ------------------------------------------------------
import { Hono } from 'hono'
import { stale } from '../live.ts'
import { brief as workBrief, component, remember as rememberWork, workFor, type WorkStore } from '../work.ts'
import { etag } from 'hono/etag'
import { bodyLimit } from 'hono/body-limit'
import { fleet } from '../fleet.ts'
import { collectFixes, reharvestPending } from '../runner.ts'
import { loadActivity, setLinkNote, ticketActivity, bus } from '../runner.ts'
import { adopt as adoptCards } from '../discussions.ts'
import { decisionsFrom, prdNoteFor, writeHeldDecisions } from '../plans.ts'
import { config, save, state, type Pr } from '../store.ts'
import { originOk } from '../guard.ts'
import { forgetOwed, clickGrants } from '../publish.ts'
import { extraHosts } from './align.ts'
import { doPoll } from './core.ts'
import { perPass } from '../onePass.ts'
import { holdsPicks } from '../ownPick.ts'
import { type Linked, firstLine, linksOfPr, linksOfTicket, ticketsOf } from './linked.ts'
import { execBoard } from './ticketBoard.ts'

// a repo none of whose PRs ever named a ticket works without tickets: its open PRs are one Work, so one memory and one
// chat look after all of it (ponytail: read again at most once a minute; a first PR naming a ticket splits it up)
export let noTickets: { at: number; repos: Set<string> } = { at: 0, repos: new Set() }
export function ticketless(repo: string) {
  if (Date.now() - noTickets.at > 60_000) {
    // from the PRs alone (a ticket id in a title, or a branch that starts with one), never the board: before Linear is read (a restart, a
    // machine without its key) the board is empty, and every repo would look ticketless and fold into one Work
    const named = new Set(
      Object.values(state.prs)
        .filter((p) => /\b[A-Z]{2,5}-\d+\b/.test(p.title) || /^[a-z]{2,5}-\d+(?:[-_/]|$)/i.test(p.head))
        .map((p) => p.repo),
    )
    noTickets = {
      at: Date.now(),
      repos: new Set(
        Object.values(state.prs)
          .map((p) => p.repo)
          .filter((r) => !named.has(r)),
      ),
    }
  }
  return noTickets.repos.has(repo)
}
export const workEdges = (k: string): string[] => perPass('workEdges', k, () => readEdges(k))
/** The open PRs of each ticket (ticketsOf the other way round). */
const prsByTicket = () =>
  perPass('prsByTicket', '', () => {
    const by = new Map<string, string[]>()
    for (const p of Object.values(state.prs))
      if (!p.closed) for (const t of ticketsOf(p)) by.set(t.id, [...(by.get(t.id) ?? []), `pr:${p.id}`])
    return by
  })
/** What you linked to it yourself. */
const linkedByYou = (k: string) =>
  Object.values(state.works ?? {})
    .flatMap((w) => w.links)
    .flatMap(([a, b]) => (a === k ? [b] : b === k ? [a] : []))
// A closed PR names its ticket and its stack, and they no longer name it (an open Work isn't made of every PR it ever
// had). So it forms no Work with them: read from its side they were one, from theirs two, and each reading merged or
// split them again, with a new id every time. It is a guest of the first it names, and keeps to that one's Work.
const closedPr = (k: string) => k.startsWith('pr:') && !!state.prs[k.slice(3)]?.closed
const group = (k: string) => component(k, (x) => (closedPr(x) ? linkedByYou(x) : workEdges(x)))
const hostOf = (k: string): string | undefined => (closedPr(k) && !linkedByYou(k).length ? workEdges(k)[0] : undefined)
function memoryOf(key: string) {
  const store = state as unknown as WorkStore & typeof state
  const host = hostOf(key),
    mine = store.workOf[key]
  const members = group(host ?? key)
  // (one alone in a Work brings what was said on it; one still in another's leaves that as it is)
  if (host && !Object.entries(store.workOf).some(([k, id]) => k !== key && mine && id === mine)) members.push(key)
  return workFor(store, members, undefined, (k) => {
    const h = hostOf(k)
    return !!h && members.includes(h)
  })
}
function readEdges(k: string): string[] {
  const manual = linkedByYou(k)
  const open = (id: string) => !!state.prs[id] && !state.prs[id].closed
  if (k.startsWith('pr:')) {
    const p = state.prs[k.slice(3)]
    if (!p) return manual
    const repoMates =
      !p.closed && ticketless(p.repo)
        ? Object.values(state.prs)
            .filter((x) => x.repo === p.repo && x.id !== p.id && !x.closed)
            .map((x) => `pr:${x.id}`)
        : []
    return [
      ...ticketsOf(p).map((t) => `ticket:${t.id}`),
      ...(p.stack ?? [])
        .map((x) => `${x.repo}#${x.number}`)
        .filter((id) => id !== p.id && open(id))
        .map((id) => `pr:${id}`),
      ...repoMates,
      ...manual,
    ]
  }
  return [...(prsByTicket().get(k.slice(7)) ?? []), ...manual]
}
/** A member's Work (merged with any other it is now linked to) and its members, labelled. */
export const workOfMember = (key: string) => ({ w: memoryOf(key), members: membersOf(key) })
/** Everything in a member's Work, labelled: read from the links alone, nothing is kept. */
function membersOf(key: string) {
  return component(key, workEdges)
    .map((k) => {
      if (k.startsWith('pr:')) {
        const p = state.prs[k.slice(3)]
        return { key: k, kind: 'pr' as const, label: `#${p?.number ?? k.split('#')[1]}`, title: p?.title ?? '' }
      }
      const t = execBoard.tickets.find((x) => x.id === k.slice(7))
      return { key: k, kind: 'ticket' as const, label: k.slice(7), title: t?.title ?? '' }
    })
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label, undefined, { numeric: true }))
}
// the account picked for a Work (ownPick.ts): read from what its members' memories hold, which are one only once written
holdsPicks({
  read: (key) =>
    group(key)
      .map((k) => state.works?.[state.workOf?.[k] ?? ''])
      .filter((w) => !!w?.account)
      .sort((a, b) => a!.at.localeCompare(b!.at))[0]?.account,
  hold: (key) => (key.startsWith('pr:') && !state.prs[key.slice(3)] ? undefined : memoryOf(key)),
  members: membersOf,
})
/** Your words on a member: kept in its Work's memory, so every run on any part of it follows them. */
export function rememberSaid(key: string, text: string) {
  const { w } = workOfMember(key)
  rememberWork(w, key, text)
  save()
}
// a part's work moved on: pages showing the shared chat of a Work it is in read the others again (at most every 3s)
export let feedSoon: ReturnType<typeof setTimeout> | undefined
/**
 * Once: every Work filled from what its parts held before Works existed. What you said on each part (your words in
 * its history), the stack's direction, and each part's Intent and Understanding cards, all into the Work's.
 */
export async function seedWorks() {
  if (state.worksSeeded || !fleet.mayWrite()) return
  if (!execBoard.tickets.length) {
    setTimeout(() => void seedWorks(), 60_000).unref()
    return
  } // the board isn't read yet
  const done = new Set<string>()
  const keys = [
    ...Object.values(state.prs)
      .filter((p) => !p.closed)
      .map((p) => `pr:${p.id}`),
    ...execBoard.tickets.map((t) => `ticket:${t.id}`),
  ]
  let n = 0
  for (const k of keys) {
    if (done.has(k)) continue
    const { w, members } = workOfMember(k)
    for (const m of members) done.add(m.key)
    if (members.length < 2) continue
    for (const m of members) {
      const feed = m.kind === 'pr' ? await loadActivity(m.key.slice(3)) : await ticketActivity(m.key.slice(7))
      for (const a of feed.filter((x) => x.kind === 'you' && !x.lane).slice(-30))
        w.said.push({ text: a.text.slice(0, 2000), at: a.at, on: m.key })
    }
    for (const d of Object.values(state.stackDirections ?? {})) {
      const on = d.numbers.map((x) => `pr:${d.repo}#${x}`).find((x) => members.some((m) => m.key === x))
      if (on) w.said.push({ text: `The direction the stack follows: ${d.text}`, at: d.at, on })
    }
    const seen = new Set<string>()
    w.said = w.said
      .sort((a, b) => a.at.localeCompare(b.at))
      .filter((x) => {
        const id = `${x.on}|${x.text}`
        return !seen.has(id) && !!seen.add(id)
      })
      .slice(-200)
    // the cards: each part's own, and its stack's, into the Work's
    const stacks = members.flatMap((m) => {
      const p = m.kind === 'pr' ? state.prs[m.key.slice(3)] : undefined
      return p?.stack && p.stack.length > 1 ? [`stack:${p.stack[0].repo}#${p.stack[0].number}`] : []
    })
    adoptCards(`work:${w.id}`, [...new Set([...members.map((m) => m.key), ...stacks])])
    n++
  }
  state.worksSeeded = true
  save()
  console.log(`works: filled ${n} from what their parts held`)
}
/** The parts your words name with @ (a ticket @AI-1500, a PR @#5201 of this repository or @owner/repo#12): linked into
 *  `here`'s Work. Returns what the agent should be told about the ones that are new to it. */
export function linkMentions(here: string, text: string, repo?: string): string {
  const named = [
    ...[...text.matchAll(/@([A-Z]{2,5}-\d{1,6})\b/g)].map((m) => `ticket:${m[1]}`),
    ...[...text.matchAll(/@(?:([\w.-]+\/[\w.-]+))?#(\d+)\b/g)]
      .map((m) => `pr:${m[1] ?? repo}#${m[2]}`)
      .filter((k) => !!state.prs[k.slice(3)]),
  ]
  const before = new Set(workOfMember(here).members.map((m) => m.key))
  const fresh = [...new Set(named)].filter((k) => k !== here && !before.has(k))
  if (!fresh.length) return ''
  const { w } = workOfMember(here)
  for (const k of fresh) w.links.push([here, k])
  workOfMember(here) // merges their Works into this one
  save()
  stale('/works')
  const about = fresh.map((k) => {
    if (k.startsWith('pr:')) {
      const x = state.prs[k.slice(3)]!
      return `- PR #${x.number} "${x.title}" (${x.head} into ${x.base})${x.job?.summary ? `; its agent last said: ${firstLine(x.job.summary)}` : ''}`
    }
    const t = execBoard.tickets.find((x) => x.id === k.slice(7))
    return `- Linear ticket ${k.slice(7)}${t ? ` "${t.title}"\n${t.description.slice(0, 2500)}` : ' (not on your board: read it in Linear)'}`
  })
  return `\n\n(Linked to this work just now, as the developer asked with @: it shares this work's memory from here on.\n${about.join('\n')}\nIf the message asks to bring one of them into this work (integrate a ticket into the stack, take over a PR), plan where it fits and do it as part of this work.)`
}

/** Where each other part of the Work stands now: a PR's branch and review, a ticket's run, branch and PRs. So an agent
 *  whose build needs a sibling's knows it is being made (and where) instead of failing for it. */
export function workNow(members: { key: string; label: string }[], here: string): string {
  const lines = members
    .filter((m) => m.key !== here)
    .map((m) => {
      if (m.key.startsWith('pr:')) {
        const x = state.prs[m.key.slice(3)]
        return (
          x &&
          `- PR #${x.number}: branch ${x.head} into ${x.base}, ${x.closed ? 'closed' : x.reviewDecision === 'APPROVED' ? 'APPROVED' : 'in review'}${x.job?.state === 'running' ? ', its agent working now' : ''}`
        )
      }
      const id = m.key.slice(7),
        r = Object.values(state.execs)
          .filter((x) => x.ids.includes(id))
          .sort((a, b) => b.queuedAt.localeCompare(a.queuedAt))[0]
      const o = r?.outcomes[id]
      return `- ${id}: ${!r ? 'no run yet' : r.state === 'running' || r.state === 'queued' ? `its agent is ${r.state === 'running' ? 'WORKING now' : 'queued'}${r.label ? ` (${r.label})` : ''}` : `its last run ${r.state}`}${o?.branch ? `, building on branch ${o.branch}${o.sha ? ` at ${o.sha.slice(0, 9)}` : ''}` : ''}${r?.prs.length ? `, PRs ${r.prs.map((p) => `#${p.number}`).join(', ')}` : ''}`
    })
    .filter(Boolean)
  if (!lines.length) return ''
  // (an agent at work on another part: said outright, so the two know they work together: work.ts teamNote tells the other)
  const together = lines.some((l) => /working now|WORKING now/.test(l))
    ? "\nWhere an agent is working now, you work together with it: each keeps to its own part and branch, never pushes to the other's branch or replies on its threads, and says in its closing block what it leaves for the other."
    : ''
  return `\n\nWhere the other parts stand now (Concierge, live):\n${lines.join('\n')}${together}`
}

export const app = new Hono().basePath('/api')
// a Board visual's document (routes/boardVisuals.ts)
const VISUAL = /^\/api\/visuals\/[a-z0-9]{8,40}$/
// every refusal carries a code beside its sentence, so a page (or a script) decides on the code and shows the sentence:
// the route's own when it gave one (elsewhere, held, busy, handed_over), else the kind its status means
export const CODE: Record<number, string> = {
  400: 'invalid',
  401: 'signed_out',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  413: 'too_large',
  429: 'limited',
  502: 'unreachable',
  503: 'unavailable',
}
// an answer that hasn't changed goes back as an empty 304 (the page's browser keeps the last one and asks with its
// ETag): the big reads (an explanation, a feed, the setup) aren't sent and parsed again. Never the live stream or a profile
export const tagged = etag({ weak: true })

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startWorks() {
  ;(state as { works?: unknown }).works ??= {}
  ;(state as { workOf?: unknown }).workOf ??= {}

  bus.on('activity', (id: string) => {
    const key = id.startsWith('exec:')
      ? state.execs[id.slice(5)]?.ids.map((t) => `ticket:${t}`).find((k) => state.workOf?.[k])
      : `pr:${id}`
    const w = key && state.workOf?.[key]
    if (!w || Object.values(state.workOf ?? {}).filter((x) => x === w).length < 2) return
    feedSoon ??= setTimeout(() => {
      feedSoon = undefined
      stale('/works/feed')
    }, 3000)
  })

  setTimeout(() => void seedWorks(), 30_000).unref()
  // the fix marks left in this clone (from before the ledger, or a run that ended while this was down): into the ledger once
  setTimeout(() => {
    if (fleet.mayWrite())
      void Promise.all(Object.keys(config.repos).map((repo) => collectFixes(repo, '', 'boot'))).then(() =>
        reharvestPending(),
      )
  }, 20_000).unref()

  setLinkNote(({ pr: p, ticketIds }) => {
    const here = p
      ? `pr:${p.id}`
      : ticketIds?.[0] && execBoard.tickets.some((t) => t.id === ticketIds[0])
        ? `ticket:${ticketIds[0]}`
        : undefined
    const shared = here
      ? (() => {
          const { w, members } = workOfMember(here)
          return workBrief(w, members, here) + workNow(members, here)
        })()
      : ''
    const others = p
      ? linksOfPr(p)
      : (ticketIds ?? []).flatMap((id) => {
          const t = execBoard.tickets.find((x) => x.id === id)
          return t ? linksOfTicket(t) : []
        })
    // the PRD of the plan its tickets belong to (prd.ts): Product's part wins, and its decisions come back as DECISION lines
    const agreed = prdNoteFor(p ? others.filter((l) => l.kind === 'ticket').map((l) => l.id) : (ticketIds ?? []))
    if (!others.length) return shared + agreed
    const line = (l: Linked) =>
      `- ${l.kind === 'ticket' ? `Linear ticket ${l.id}` : `PR ${l.label}`} "${l.title}": its agent is ${l.agent === 'working' ? 'WORKING on it right now' : l.agent === 'asks' ? 'waiting on the owner' : l.agent === 'idle' ? 'idle' : 'not started'}${l.said ? `; its last word: "${l.said}"` : ''}`
    return (
      shared +
      '\n\nLinked work, handled by another agent of Concierge (the owner can hand the work between you):\n' +
      others.map(line).join('\n') +
      '\nIf it is working right now, do not push to the same branch or post on the same threads; say in your final message what you left for it.' +
      agreed
    )
  })
  bus.on('decisions', (ids: string[], text: string, from: string) => decisionsFrom(ids, text, from))
  // publishing turned on (publish.ts): what an automatic path held for it goes now; the align and the stack links follow on
  // the next sync by themselves
  bus.on('publish-on', () => {
    forgetOwed()
    writeHeldDecisions()
    void doPoll().catch(() => {})
  })
  bus.on('pr-decisions', (p: Pr, text: string) =>
    decisionsFrom(
      linksOfPr(p)
        .filter((l) => l.kind === 'ticket')
        .map((l) => l.id),
      text,
      `PR #${p.number}`,
    ),
  )

  // another website can't make Concierge act: a page you visit could otherwise POST to 127.0.0.1 and start a run, post
  // a review or write to Linear (it can't read the answer, but the action would happen). Browsers say where a request
  // comes from (Sec-Fetch-Site); anything changing state from another site is refused. This page's own calls are
  // same-origin, and scripts and the other machines send no such header.
  app.use('*', async (c, next) => {
    const m = c.req.method,
      site = c.req.header('sec-fetch-site')
    if (
      m !== 'GET' &&
      m !== 'HEAD' &&
      m !== 'OPTIONS' &&
      (site === 'cross-site' || site === 'same-site' || !originOk(c.req.header('origin'), extraHosts()))
    ) {
      return c.json({ error: 'Refused: this request came from another website' }, 403)
    }
    // a read from another site's page is refused too (an <img> or a link there pointing here): it couldn't see the
    // answer, but some reads start work that is paid for (a ticket's environment, an agent's next steps)
    if (site === 'cross-site') return c.json({ error: 'Refused: this request came from another website' }, 403)
    await next()
  })
  // your own publishing clicks: each such route's operation goes out under its grant (publish.ts clickGrants)
  clickGrants(app)
  app.use('*', async (c, next) => {
    await next()
    if (c.res.status < 400 || !c.res.headers.get('content-type')?.includes('json')) return
    const body = (await c.res
      .clone()
      .json()
      .catch(() => undefined)) as { error?: unknown; code?: unknown } | undefined
    if (!body || typeof body !== 'object' || body.error === undefined || body.code !== undefined) return
    const res = c.res
    c.res = undefined
    c.res = new Response(
      JSON.stringify({
        ...body,
        code: /^Publishing is off:/.test(String(body.error))
          ? 'publish-off'
          : (CODE[res.status] ?? (res.status >= 500 ? 'failed' : 'refused')),
      }),
      { status: res.status, headers: res.headers },
    )
  })
  // what is sent is bounded (a snapshot of a page is the largest thing a page sends: a few megabytes), so one request
  // can't make the server hold whatever it is given
  app.use(
    '*',
    bodyLimit({
      maxSize: 32 * 1024 * 1024,
      onError: (c) => c.json({ error: 'That is too large to send (32 MB at most)' }, 413),
    }),
  )
  // a route that throws answers with what went wrong, as JSON like every other answer (not the framework's bare
  // "Internal Server Error", which the page can't read), and says so in the log with the route
  app.onError((e, c) => {
    // what was sent couldn't be read as JSON: the sender's mistake (400), not a fault here
    if (e instanceof SyntaxError && /JSON/i.test(e.message))
      return c.json({ error: 'That request wasn’t valid JSON' }, 400)
    console.error(`[api] ${c.req.method} ${c.req.path}:`, e)
    return c.json({ error: e instanceof Error ? e.message : String(e) }, 500)
  })
  app.use('*', async (c, next) => {
    // (a Board visual says itself how long it keeps: routes/boardVisuals.ts)
    if (
      c.req.method !== 'GET' ||
      c.req.path.endsWith('/events') ||
      c.req.path.includes('/debug/') ||
      VISUAL.test(c.req.path)
    )
      return next()
    await tagged(c, next)
    if (c.res.status === 200 || c.res.status === 304) c.header('Cache-Control', 'no-cache') // kept, but asked again every time
  })
}
