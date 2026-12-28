// --- scope: this machine or the whole fleet --------------------------------------------------------------------------
import { getMe } from '../github.ts'
import { alertAs, alerts, seeAlerts } from '../alerts.ts'
import { pin, pins, prText, prYours, ticketText, ticketYours, watch, type Seen } from '../pins.ts'
import { infraView } from '../infra.ts'
import { fleet } from '../fleet.ts'
import { fleetMachines } from '../perMachine.ts'
import { token as machineToken, heldWhy } from '../machines.ts'
import { applyShared, local as localKeys, SHARED_KEYS, sharedNow, type SharedKey } from '../sharedEnv.ts'
import { call } from '../worker.ts'
import { bus } from '../runner.ts'
import { saveSecrets } from '../scrub.ts'
import { markLimited } from '../providers.ts'
import { peers as replicaPeers } from '../replica.ts'
import { withRole } from '../roles.ts'
import { notHere } from '../setup.ts'
import { config, patchOf, save, state } from '../store.ts'
import { githubLoginState, startGithubLogin } from '../githubLogin.ts'
import { tsStatus } from '../tailscale.ts'
import { bodyOf } from '../routes/validate.ts'
import { visualHeaders } from '../boardVisuals.ts'
import { PinBody } from '../../shared/api.ts'
import { machinesRoutes } from '../routes/machines.ts'
import { prTarget, ticketTarget } from './alertsFeed.ts'
import { type PrView, sigOfPrKey, views } from './core.ts'
import { inboxRoutes, wake, type Deps as InboxDeps } from '../routes/inbox.ts'
import { fixesOf, repliesOf, type HeldPr } from '../held.ts'
import { pendingFor } from '../fixes.ts'
import { draftsFor } from '../replies.ts'
import { every } from '../every.ts'
import { type TicketView, execBoard, sigOfTicketKey, ticketViews } from './ticketBoard.ts'
import { forgetMachine, sharedChanged } from './webhookSetup.ts'
import { app } from './works.ts'
import { signinHere } from './align.ts'

// Every machine follows the same state, so it is one API; the scope only filters what the lists return. Asked for with
// ?scope=self|fleet or the page's x-concierge-scope header; unsaid, it follows how the page was opened: this machine's
// localhost is that machine (self), the tailnet link is the fleet. One machine: always the fleet (it is this one)
export type ViewScope = 'self' | 'fleet'
export const scopeOf = (c: {
  req: { query: (k: string) => string | undefined; header: (k: string) => string | undefined }
}): ViewScope => {
  const said = c.req.query('scope') ?? c.req.header('x-concierge-scope')
  if (fleetMachines().length < 2) return 'fleet'
  if (said === 'self' || said === 'fleet') return said
  return c.req.header('x-forwarded-for') ? 'fleet' : 'self'
}
/** The repositories this machine doesn't have (not allowed here, or unticked and kept for now): what self leaves out. */
export const awayHere = () => new Set(Object.keys(config.repos).filter(notHere))
export const repoOfPr = (id: string) => state.prs[id]?.repo ?? id.split('#')[0]

// a machine that may not save (another one holds the lease, or this one just woke) does no click itself: a reply or a
// run started here would live only in its memory. It hands the click to the machine that saves, over the machines' own
// link (the machine key), so a page opened on any machine's localhost stays live; the result comes back here within 2s
// (replica.ts). No machine that saves answering: refused, as before
// What acts on this machine itself stays here, on any machine: updating it, its own sign-ins, its clones and worktrees,
// a terminal on it. None of it is the shared state
export const HERE_ONLY =
  /^\/api\/(update$|claude-auth\/|azure\/login$|github\/login$|connections\/login|accounts\/[^/]+\/(login|adopt-login|gemini-code)$|setup\/(clone|validate|skills)$|worktrees\/clean$|debug\/|(prs|exec)\/[^/]+\/resume-terminal$)/
// what only the main server knows whole (every machine, how full each is, the joins, where they differ): a follower
// shows the main server's, so Settings → Machines lists the whole fleet on any machine's localhost
// (an account's machines and its sync check ask every machine, which only the main one knows)
// (a Board visual too: its maker may still be at work on the machine that read the message, and the main one has it first)
// (the front desk too: its routed messages wait in the memory of the machine that took them, the main one)
export const FLEET_VIEW =
  /^\/api\/(hooks|models|frontdesk|conditions|machines|machines\/joins|machines\/[^/]+\/logs|fleet\/alignment|repos\/held|accounts\/[^/]+\/(machines|security)|visuals\/[a-z0-9]{8,40})$/
// one click sent twice (a double click, a slow network, two tabs): the same words to the same agent within a few seconds
// go once; the second is answered as if sent. On the machine that acts (a follower hands it on above)
export const SENDS =
  /^\/api\/(prs\/[^/]+\/(reply|steer|threads\/send|notes\/send|notes\/answer|notes\/ask)|exec\/[^/]+\/(reply|steer)|exec\/tickets\/[^/]+\/(steer|actions|route)|exec\/action|handover\/new|handoff)$/
export const recentSends = new Map<string, number>()
// an application no machine can work on now (machines.ts heldWhy): its pull requests and tickets are there to read, but
// nothing is started for them (a run, a reply, an explanation, an action, a post), so nothing lands where it can't go.
// What only reads, keeps or tidies stays open: marking read, dismissing, cancelling or stopping what runs, a note held on
// the Board, its domain
export const OPEN_ON_HELD =
  /^(read|dismiss|op\/dismiss|cancel|background\/stop|domain|resume-terminal|threads\/\d+\/turns(\/[^/]+\/drop)?|notes(\/[^/]+\/drop)?)$/
export async function heldTarget(c: { req: { path: string; json: <T>() => Promise<T> } }): Promise<string | undefined> {
  const m = c.req.path.match(
    /^\/api\/(?:prs\/([^/]+)\/(.+)|exec\/tickets\/([^/]+)\/(actions|steer)|exec\/([^/]+)\/(reply|steer)|exec\/(action|plan)|stacks\/(say|drive)|runs\/([^/]+)\/continue)$/,
  )
  if (!m) return undefined
  const body = () =>
    c.req
      .json<{ id?: unknown; ids?: unknown; pr?: unknown }>()
      .catch(() => ({}) as { id?: unknown; ids?: unknown; pr?: unknown })
  const ticketRepo = (id: unknown) =>
    typeof id === 'string' ? ticketViews().find((t) => t.id === id)?.repo : undefined
  const repoOfRun = (id: string) => {
    const r = state.runs?.[id]
    return r?.repo ?? (r?.key && state.prs[r.key]?.repo)
  }
  const repos: (string | undefined)[] = m[1]
    ? OPEN_ON_HELD.test(m[2])
      ? []
      : [repoOfPr(decodeURIComponent(m[1]))]
    : m[9]
      ? [repoOfRun(decodeURIComponent(m[9]))]
      : m[3]
        ? [ticketRepo(decodeURIComponent(m[3]))]
        : m[5]
          ? [state.execs[m[5]]?.repo]
          : m[7] === 'action'
            ? [ticketRepo((await body()).id)]
            : m[7] === 'plan'
              ? [((await body()).ids as unknown[] | undefined) ?? []].flat().map(ticketRepo)
              : m[8] === 'say'
                ? [((await body()).ids as unknown[] | undefined) ?? []]
                    .flat()
                    .map((id) => (typeof id === 'string' ? repoOfPr(id) : undefined))
                : [typeof (await body()).pr === 'string' ? repoOfPr((await body()).pr as string) : undefined]
  for (const r of repos) {
    const why = r && heldWhy(r)
    if (why) return why
  }
  return undefined
}
// each change of a bookmarked item's state is an alert; a merged, closed or done one loses its bookmark
export function watchPins() {
  const keys = Object.keys(pins())
  if (!keys.length) return
  const prs = keys.some((k) => k.startsWith('pr:')) ? new Map(views().map((p) => [p.id, p])) : new Map<string, PrView>()
  const tickets = keys.some((k) => k.startsWith('ticket:'))
    ? new Map(ticketViews().map((t) => [t.id, t]))
    : new Map<string, TicketView>()
  const now: Seen[] = keys.flatMap((key): Seen[] => {
    const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)]
    if (kind === 'pr') {
      const raw = state.prs[id]
      if (raw?.closed) return [{ key, text: 'Closed or merged', you: false, gone: true }]
      const p = prs.get(id)
      return p ? [{ key, text: prText(p), you: prYours(p.status, !!p.mine) }] : []
    }
    const t = tickets.get(id)
    return t ? [{ key, text: ticketText(t.bucket), you: ticketYours(t.bucket), gone: t.bucket === 'closed' }] : []
  })
  for (const ch of watch(now)) {
    const [kind, id] = [ch.key.slice(0, ch.key.indexOf(':')), ch.key.slice(ch.key.indexOf(':') + 1)]
    const target = kind === 'pr' ? state.prs[id] && prTarget(state.prs[id]) : ticketTarget(id)
    if (target)
      alertAs(target, {
        action: ch.gone ? (/merged/i.test(ch.text) ? 'merged' : 'closed') : 'status-changed',
        tone: ch.you ? 'you' : ch.gone ? 'ok' : 'info',
        needs: ch.you,
        pin: true,
        source: { kind: 'concierge', name: 'Bookmark' },
        detail: ch.text,
        text: ch.text,
      })
  }
}
export let pinsSoon: ReturnType<typeof setTimeout> | undefined
export const pinsLater = () => {
  pinsSoon ??= setTimeout(() => {
    pinsSoon = undefined
    watchPins()
  }, 2000)
}
export const pr = (id: string) => state.prs[decodeURIComponent(id)]

/** Who opens the page: no forwarded address is this machine itself (localhost); else the tailnet device that address is. */
export async function viewerOf(fwd?: string, login?: string) {
  const ip = fwd?.split(',')[0]?.trim()
  if (!ip) return { here: true }
  const s = await tsStatus()
  const p = [s?.Self, ...Object.values(s?.Peer ?? {})].find((x) => x?.TailscaleIPs?.includes(ip))
  return { here: false, ip, device: p?.HostName, os: p?.OS, login: login?.trim() || undefined }
}
// the keys every machine uses (sharedEnv.ts): whether each is set and since when, never the value
export const KEY_LABEL: Record<SharedKey, string> = {
  GITHUB_TOKEN: 'GitHub token',
  LINEAR_API_KEY: 'Linear API key',
  CLAUDE_CODE_OAUTH_TOKEN: 'Claude token (claude setup-token)',
  LINEAR_APP_CLIENT_ID: 'Linear app: client id',
  LINEAR_APP_CLIENT_SECRET: 'Linear app: client secret',
  LINEAR_APP_WEBHOOK_SECRET: 'Linear app: webhook signing secret',
}
/** Who a key belongs to, or why it isn't accepted: checked before it is kept, since a wrong key would stop every machine at once. */
export async function whoseKey(k: SharedKey, v: string): Promise<{ who?: string; error?: string }> {
  if (k === 'GITHUB_TOKEN') {
    const r = await fetch('https://api.github.com/user', {
      headers: { authorization: `Bearer ${v}` },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined)
    if (!r?.ok) return { error: "GitHub didn't accept that token" }
    const u = (await r.json().catch(() => ({}))) as { login?: string }
    return { who: u.login }
  }
  if (k === 'LINEAR_API_KEY') {
    const r = await fetch('https://api.linear.app/graphql', {
      method: 'POST',
      headers: { authorization: v, 'content-type': 'application/json' },
      body: JSON.stringify({ query: '{ viewer { name } organization { name } }' }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined)
    if (!r?.ok) return { error: "Linear didn't accept that key" }
    const d = (
      (await r.json().catch(() => ({}))) as { data?: { viewer?: { name?: string }; organization?: { name?: string } } }
    ).data
    return { who: [d?.viewer?.name, d?.organization?.name].filter(Boolean).join(', ') || undefined }
  }
  if (k === 'CLAUDE_CODE_OAUTH_TOKEN' && !/^sk-ant-oat/.test(v))
    return { error: "That isn't a claude setup-token token (it starts with sk-ant-oat)" }
  return {}
}
/** Keep (or, with null, drop) a key every machine uses. */
export function keepKey(k: SharedKey, v: string | null) {
  const shared = { ...sharedNow() }
  if (v) shared[k] = { value: v, at: new Date().toISOString(), from: 'you' }
  else delete shared[k]
  saveSecrets({ shared })
  sharedChanged(applyShared(true))
  if (k === 'CLAUDE_CODE_OAUTH_TOKEN') markLimited('claude', 0) // a limit the old token hit is its plan's, not this one's
  console.log(`shared keys: ${KEY_LABEL[k]} ${v ? 'set' : 'removed'}`)
}

/** What Publish sends with this pull request: its own fixes and replies, or its stack's, one entry for each that has any. */
function heldFor(id: string): HeldPr[] | undefined {
  const p = state.prs[id]
  if (!p) return undefined
  const all = p.stack && p.stack.length > 1 ? p.stack.map((x) => state.prs[`${x.repo}#${x.number}`]) : [p]
  return all
    .filter((x) => !!x)
    .map((x) => ({
      id: x.id,
      number: x.number,
      title: x.title,
      fixes: fixesOf(pendingFor(state.fixes, x.id).map((f) => ({ ...f, patch: patchOf(f) ?? '' }))),
      replies: repliesOf(draftsFor(state.replies, x.id), x.threads),
    }))
    .filter((x) => x.fixes.length || x.replies.length)
}
const inbox: InboxDeps = {
  held: heldFor,
  sigOf: (key) => (/^(stack:)?ticket:/.test(key) ? sigOfTicketKey(key) : sigOfPrKey(key)),
  all: () => state.snoozed ?? {},
  keep: (all) => {
    state.snoozed = all
    save()
    bus.emit('change')
    bus.emit('exec')
  },
}

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startScopeView() {
  // the role the page is in comes with each request: what it starts runs that role's commands (roles.ts)
  app.use('*', (c, next) => withRole(c.req.header('x-concierge-role'), next))
  app.use('*', async (c, next) => {
    if (fleet.mayWrite() || (c.req.method === 'GET' ? !FLEET_VIEW.test(c.req.path) : HERE_ONLY.test(c.req.path)))
      return next()
    const main = (await replicaPeers()).find((p) => p.active)
    if (main)
      try {
        const r = await call<{ status: number; text: string; type?: string }>(
          main.base,
          machineToken(),
          'POST',
          '/x/api',
          {
            method: c.req.method,
            path: c.req.path + new URL(c.req.url).search,
            body: await c.req.text(),
            role: c.req.header('x-concierge-role'),
          },
          120_000,
        )
        // a Board visual keeps its sandbox on the way: the hand-off carries only the body and its type
        return new Response(r.text, {
          status: r.status,
          headers: {
            'content-type': r.type ?? 'application/json',
            ...(c.req.path.startsWith('/api/visuals/') && r.status === 200 && visualHeaders('making')),
          },
        })
      } catch (e) {
        console.warn(`api: couldn't hand ${c.req.method} ${c.req.path} to ${main.name}: ${(e as Error).message}`)
      }
    if (c.req.method === 'GET') return next() // the main server didn't answer: this machine's own view, as before
    return c.json(
      {
        error:
          fleet.whyNot?.() ??
          `${fleet.elsewhere() ?? 'Another machine'} runs Concierge now: nothing done here is kept. Reload in a moment.`,
        code: 'elsewhere',
      },
      409,
    )
  })
  app.use('*', async (c, next) => {
    if (c.req.method !== 'POST' || !SENDS.test(c.req.path)) return next()
    const now = Date.now(),
      key = `${c.req.path}|${await c.req.raw.clone().text()}`
    for (const [k, at] of recentSends) if (now - at > 8000) recentSends.delete(k)
    if (recentSends.has(key)) return c.json({ ok: true, duplicate: true })
    recentSends.set(key, now)
    return next()
  })
  app.use('*', async (c, next) => {
    if (c.req.method !== 'POST' || !fleet.machine) return next()
    const why = await heldTarget(c)
    if (!why) return next()
    return c.json(
      {
        error: `No machine can work on this now: ${why}. It is here to read; actions wait until one of its machines is back.`,
        held: true,
        code: 'held',
      },
      409,
    )
  })
  app.get('/alerts', (c) => c.json(alerts()))
  // dim a ticket for now: it stays listed, faded and last in its group, until its state changes
  app.post('/exec/tickets/:id/dim', async (c) => {
    const { on } = await c.req.json<{ on?: boolean }>()
    const id = c.req.param('id'),
      v = ticketViews().find((t) => t.id === id)
    if (!v) return c.json({ error: 'No such ticket' }, 404)
    const d = { ...state.dimmed }
    for (const k of Object.keys(d)) if (!execBoard.tickets.some((t) => t.id === k)) delete d[k] // gone from your list
    if (on) d[id] = v.bucket
    else delete d[id]
    state.dimmed = d
    save()
    bus.emit('exec')
    return c.json({ ok: true })
  })
  // set aside: a PR, a stack or a ticket you can't move on now, out of your lists' way (one quiet folded section) and out
  // of the counts, until you bring it back; kept across devices
  app.post('/aside', async (c) => {
    const b = await bodyOf(c, PinBody)
    if (!b.ok) return b.res
    const { key, on } = b.body
    if (!key || !/^(pr|stack|ticket):\S+$/.test(key))
      return c.json({ error: 'key must be pr:<id>, stack:<repo>#<n> or ticket:<id>' }, 400)
    state.aside = on ? [...new Set([...(state.aside ?? []), key])] : (state.aside ?? []).filter((k) => k !== key)
    save()
    bus.emit('change')
    bus.emit('exec')
    return c.json({ ok: true })
  })
  // what Publish will send, and snooze: server/routes/inbox.ts. A snooze whose time came is let go within half a minute
  inboxRoutes(app, inbox)
  every('snoozed', () => void (fleet.mayWrite() && wake(inbox)), 30_000)
  // bookmarks: on or off for a PR ("pr:<id>") or a ticket ("ticket:<id>")
  app.post('/pins', async (c) => {
    const b = await bodyOf(c, PinBody)
    if (!b.ok) return b.res
    const { key, on } = b.body
    if (!key || !/^(pr|ticket):\S+$/.test(key)) return c.json({ error: 'key must be pr:<id> or ticket:<id>' }, 400)
    pin(key, !!on)
    watchPins()
    bus.emit('change')
    bus.emit('exec')
    return c.json({ ok: true })
  })
  bus.on('change', pinsLater)
  bus.on('exec', pinsLater)
  app.post('/alerts/seen', async (c) => {
    const { keys } = await c.req.json<{ keys?: string[] }>().catch(() => ({ keys: undefined }))
    seeAlerts(keys)
    return c.json({ ok: true })
  })
  // machine: which of two machines runs it (DECK_NAME), so crit links opened through the shared link reach this one.
  app.get('/me', async (c) =>
    c.json({
      ...(await getMe()),
      machine: fleet.reach ? fleet.machine : undefined,
      reach: fleet.reach,
      viewer: await viewerOf(c.req.header('x-forwarded-for'), c.req.header('tailscale-user-login')),
      serving: { role: process.env.DECK_ROLE, version: process.env.DECK_VERSION, control: fleet.mayWrite() },
    }),
  )
  // updating a Docker install: the container can't rebuild itself, so the button leaves a note that bin/update
  // (run every minute by the updater container, docker-compose.yml) picks up; its log and the commit it deployed come back the same way
  // where it runs: this machine, the other one, their heartbeats and the sync between them (Settings → About)
  app.get('/infra', async (c) => c.json(await infraView()))
  // the machines routes: server/routes/machines.ts
  machinesRoutes(app, { signinHere, forgetMachine: (...a: Parameters<typeof forgetMachine>) => forgetMachine(...a) })
  app.get('/shared-keys', (c) =>
    c.json(
      SHARED_KEYS.map((k) => ({
        name: k,
        label: KEY_LABEL[k],
        shared: sharedNow()[k]?.at,
        from: sharedNow()[k]?.from,
        here: !!localKeys[k],
      })),
    ),
  )
  app.post('/shared-keys', async (c) => {
    const { name, value } = (await c.req.json()) as { name?: string; value?: string | null }
    if (!SHARED_KEYS.includes(name as SharedKey)) return c.json({ error: 'Unknown key' }, 400)
    const k = name as SharedKey
    const v = typeof value === 'string' ? value.trim() : null
    if (v !== null && (v.length < 20 || v.length > 4000 || /\s/.test(v)))
      return c.json({ error: "That doesn't look like a key" }, 400)
    const w = v ? await whoseKey(k, v) : {}
    if (w.error) return c.json({ error: w.error }, 400)
    keepKey(k, v)
    return c.json({ ok: true, who: w.who })
  })
  // GitHub without a token to paste: the GitHub CLI's device sign-in (githubLogin.ts); the token it gets is kept as GITHUB_TOKEN
  app.post('/github/login', async (c) => {
    try {
      return c.json(
        await startGithubLogin(async (token) => {
          const w = await whoseKey('GITHUB_TOKEN', token)
          if (w.error) throw new Error(w.error)
          keepKey('GITHUB_TOKEN', token)
          return w.who
        }),
      )
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400)
    }
  })
  app.get('/github/login', (c) => c.json(githubLoginState() ?? null))
}
