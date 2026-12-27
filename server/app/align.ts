// --- aligning the machines: one protocol over the tailnet, between machines that are online -----------------------------
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { linearAppRoutes } from '../routes/linearApp.ts'
import { stale } from '../live.ts'
import { storybookFile } from '../visuals.ts'
import { compress } from 'hono/compress'
import { createGzip, constants as zconst } from 'node:zlib'
import { alertAs, condition } from '../alerts.ts'
import { fleet } from '../fleet.ts'
import { behind, overdue, readLatest, type Running } from '../versions.ts'
import { machines, ask, onCameBack, type Stats } from '../machines.ts'
import {
  accountTokenAt,
  applyShared,
  local as localKeys,
  SHARED_KEYS,
  sharedNow,
  type SharedKey,
} from '../sharedEnv.ts'
import { routing, bus, note, pump, runKey, shutdown, drained } from '../runner.ts'
import { onFallbackToken } from '../claudeLogin.ts'
import { finishSignIn, signInState, startSignIn } from '../signin.ts'
import { saveSecrets, SECRETS_FILE } from '../scrub.ts'
import { connections, accountConnections } from '../connections.ts'
import { reloadConfig } from '../config.ts'
import { accountOf, accounts, identityOf, loginText, envOf as accountEnv } from '../providers.ts'
import { askPassword, refuse, whoFrom } from '../access.ts'
import {
  brokenSkillLinks,
  markClones,
  cloneState,
  ensureClones,
  installSourceSkills,
  skillSources,
  skillsNeeded,
} from '../setup.ts'
import { afterMerge, config, saveNow, state } from '../store.ts'
import { setting } from '../paths.ts'
import { hostOk } from '../guard.ts'
import { every } from '../every.ts'
import { agentOf, prTarget, ticketTarget } from './alertsFeed.ts'
import { loginsOf } from './logins.ts'
import { KEY_LABEL } from './scopeView.ts'
import { readyHere, securityHere, signedInHere } from './stream.ts'
import { sharedChanged } from './webhookSetup.ts'
import { app } from './works.ts'
import { rememberSaid } from './works.ts'
import { replyRun } from './stackMoves.ts'
import { runningHere } from '../versions.ts'
import { ticketViews } from './ticketBoard.ts'

// The main server asks each machine to align when it comes online, and again when something every machine must agree on
// changes (which machines may have a repository, the skill sources, the accounts, an account's login). Each machine
// fixes what it can by itself: clones the repositories allowed on it (and takes off the ones no longer allowed, once
// nothing would be lost), fetches the skill sources. Then it says what still differs; what only you can do (a sign-in,
// a clone that failed) shows in Settings → Machines and as one notice. Nothing is polled and nothing times out: an
// offline machine is aligned when it is back.
export type AlignReport = {
  version?: string
  repos: Record<string, string>
  checkedOut: string[]
  missingSkills: string[]
  brokenLinks: string[]
  accounts: { id: string; signedIn: boolean; who?: string; fallback?: boolean }[] // fallback: not signed in, its runs on its fallback token
}
export async function alignHere(): Promise<AlignReport> {
  await ensureClones().catch((e: Error) => console.warn('align: clones:', e.message))
  if (skillSources().length) await installSourceSkills().catch((e: Error) => console.warn('align: skills:', e.message))
  const needed = await skillsNeeded([
    config.agent.review.command,
    config.agent.revise.command,
    config.agent.stack ?? '',
    config.exec.command,
    ...config.exec.actions.map((x) => x.prompt),
  ])
  const clones = cloneState()
  return {
    version: process.env.DECK_VERSION,
    repos: clones,
    checkedOut: Object.keys(config.repos).filter((r) => !(r in clones)),
    missingSkills: needed.filter((x) => !x.found).map((x) => x.name),
    brokenLinks: (await brokenSkillLinks()).map((l) => l.name),
    accounts: await Promise.all(
      accounts().map(async (a) => ({
        id: a.id,
        signedIn: await signedInHere(a.id).catch(() => false),
        who: identityOf(a.id),
        fallback: onFallbackToken(a.id),
      })),
    ),
  }
}
export type AlignItem = { machine: string; what: string; state: 'fixing' | 'needs-you'; fix?: string }
export let alignment: { at?: string; items: AlignItem[]; asked: string[] } = { items: [], asked: [] }
/** Ask every online machine (or one) to align, and gather what still differs. */
export async function alignAll(only?: string) {
  if (!fleet.machine || fleet.elsewhere()) return
  const here = only && only !== fleet.machine ? undefined : await alignHere().catch(() => undefined)
  const there = await ask<AlignReport>('align', {}, only && only !== fleet.machine ? only : undefined)
  const reports = new Map<string, AlignReport | undefined>([
    ...(here ? [[fleet.machine, here] as const] : []),
    ...there,
  ])
  // what each account must be (one account, one login) and which ones the work uses
  const used = new Set(
    [...Object.values(config.providers?.use ?? {}), ...(config.providers?.fallback ?? []), 'claude'].filter(
      Boolean,
    ) as string[],
  )
  const items: AlignItem[] = []
  for (const [m, r] of reports) {
    if (!r) {
      items.push({
        machine: m,
        what: "didn't answer the alignment (an older version: it updates itself)",
        state: 'fixing',
      })
      continue
    }
    if (r.version && process.env.DECK_VERSION && r.version !== process.env.DECK_VERSION)
      items.push({
        machine: m,
        what: `runs build ${r.version}, this one ${process.env.DECK_VERSION}: it updates itself when idle`,
        state: 'fixing',
      })
    for (const [repo, st] of Object.entries(r.repos)) {
      if (st === 'not-here') continue // not allowed there: as it should be
      items.push(
        st === 'cloning'
          ? { machine: m, what: `cloning ${repo}`, state: 'fixing' }
          : {
              machine: m,
              what: `couldn't clone ${repo}: ${st}`,
              state: 'needs-you',
              fix: 'Check the repository and its access from that machine (Settings → Repositories)',
            },
      )
    }
    if (r.missingSkills.length)
      items.push({
        machine: m,
        what: `lacks ${r.missingSkills.map((x) => `/${x}`).join(', ')}, which your settings run`,
        state: 'needs-you',
        fix: 'Add a skill source that has them (Settings → Skills), or the skills on that machine',
      })
    if (r.brokenLinks.length)
      items.push({
        machine: m,
        what: `can't follow its skill links ${r.brokenLinks.join(', ')}`,
        state: 'needs-you',
        fix: 'The updater mounts the folder they point into at its next update; Update now does it at once',
      })
    for (const a of r.accounts) {
      if (!used.has(a.id)) continue
      const acc = accountOf(a.id)
      if (!a.signedIn)
        items.push({
          machine: m,
          what: a.fallback
            ? `${acc.label} isn't signed in: its runs there use its fallback token, without its claude.ai connectors`
            : `${acc.label} isn't signed in`,
          state: 'needs-you',
          fix: `Settings → Accounts → ${acc.label} → Sign in on ${m}`,
        })
      else if (acc.login && a.who && a.who !== acc.login)
        items.push({
          machine: m,
          what: `${acc.label} is signed in as ${loginText(a.who)}, not ${loginText(acc.login)}`,
          state: 'needs-you',
          fix: `Sign it in again there, or make that login the account's (Settings → Accounts)`,
        })
    }
  }
  // what a machine that answered no longer has: gone from the list; one that didn't answer this time keeps its items
  const answered = new Set(reports.keys())
  alignment = {
    at: new Date().toISOString(),
    asked: [...answered],
    items: [...(only ? alignment.items.filter((x) => !answered.has(x.machine)) : []), ...items],
  }
  const mine = alignment.items.filter((x) => x.state === 'needs-you')
  condition(
    'alignment',
    'Machines',
    mine.length
      ? `${mine.length} thing${mine.length === 1 ? '' : 's'} only you can do to align your machines: ${mine
          .slice(0, 3)
          .map((x) => `${x.machine}: ${x.what}`)
          .join('; ')}${mine.length > 3 ? '…' : ''} (Settings → Machines)`
      : undefined,
  )
  stale('/fleet/alignment')
  if (items.length) console.log(`align: ${items.map((x) => `${x.machine}: ${x.what}`).join('; ')}`)
}
// asked a moment after a change, once for a burst of them
export let alignSoon: NodeJS.Timeout | undefined
export const alignLater = (only?: string) => {
  clearTimeout(alignSoon)
  alignSoon = setTimeout(() => void alignAll(only), 3_000)
}
/** Sign an account in on this machine: start (an address to approve), finish (the code it showed), state. */
export async function signinHere(b: { account?: string; step?: string; input?: string }) {
  const a = accounts().find((x) => x.id === (b.account ?? 'claude'))
  if (!a) throw new Error('Nothing to sign in to')
  if (b.step === 'start') return startSignIn(a)
  if (b.step === 'finish') {
    await finishSignIn(a, String(b.input ?? ''))
    return { ok: true }
  }
  return {
    state: signInState(a),
    signedIn: await signedInHere(a.id),
  }
}
/**
 * The shared keys fill themselves: one not shared yet is taken from this machine's .env, else from another machine's
 * (asked over the worker channel), and kept for all. Only the control plane does this; a key you replace stays yours.
 */
export async function adoptKeys() {
  if (fleet.elsewhere()) return
  const missing = SHARED_KEYS.filter((k) => !k.startsWith('LINEAR_APP_') && !sharedNow()[k]) // (the Linear app's are typed in once, in Settings: no machine's .env has them)
  if (!missing.length) return
  const theirs = missing.some((k) => !localKeys[k]) ? await ask<Partial<Record<SharedKey, string>>>('keys', {}) : []
  const shared = { ...sharedNow() }
  for (const k of missing) {
    const here = localKeys[k],
      there = theirs.find(([, r]) => r?.[k])
    const value = here ?? there?.[1]?.[k]
    if (value)
      shared[k] = { value, at: new Date().toISOString(), from: here ? (fleet.machine ?? 'this machine') : there![0] }
  }
  if (Object.keys(shared).length === Object.keys(sharedNow()).length) return
  saveSecrets({ shared })
  sharedChanged(applyShared(true))
  console.log(
    `shared keys: took ${missing
      .filter((k) => shared[k])
      .map((k) => `${KEY_LABEL[k]} from ${shared[k]!.from}`)
      .join(', ')}`,
  )
}
// every machine on the latest commit: read from GitHub, and an alert for one that stays behind past an update's time
export async function checkVersions() {
  if (fleet.elsewhere()) return
  await readLatest().catch((e) => console.warn('versions:', (e as Error).message))
  const others = fleet.machine ? await ask<Stats>('stats', {}).catch(() => []) : []
  const all: (Running & { name: string })[] = [
    { name: fleet.machine ?? 'this machine', ...runningHere() },
    ...others.flatMap(([, r]) => (r ? [r] : [])),
  ]
  const late = all.filter((m) => overdue(m))
  condition(
    'versions',
    'Updates',
    late.length
      ? `Not on the latest commit: ${late.map((m) => `${m.name} (runs ${m.version ?? 'an older build'}${behind(m).includes('fleet') ? `, fleet ${m.fleet ?? 'older'}` : ''})`).join(', ')}. Its update log (Settings → Machines) says why.`
      : undefined,
  )
}
/** Every other machine gets the control plane's connectors: after a change here, and when one comes back. */
export const pushConnectors = (only?: string) => {
  if (machines.size)
    void ask('connectors', { custom: state.customConnectors ?? {}, connected: state.connected ?? [] }, only)
}
/** An account's connectors on this machine: name → state. */
export async function connectorsHere(account = 'claude'): Promise<Record<string, string>> {
  const a = accounts().find((x) => x.id === account)
  const list = !a || a.id === 'claude' ? await connections() : await accountConnections(a.id, a.kind, accountEnv(a.id))
  return Object.fromEntries(list.map((x) => [x.name, x.status]))
}
// where each of an account's connectors works: this machine and every other one (Settings → Connections)
/**
 * Where an account works (Settings → Accounts → its Machines): each machine, ready or not and how. ready: signed in
 * there, or on the account's shared key; not: signed out, signed in as another login (it takes none of the work), or
 * no answer (offline, or an older version). With the account's key, if it has one, and whether every machine uses it.
 */
export type MachineReady = {
  name: string
  state: 'signed-in' | 'key' | 'signed-out' | 'other-login' | 'no-answer'
  who?: string
}
// which account takes the work: when it moves to a fallback (a plan window spent, a limit, a lapsed sign-in), an alert
// says so until it moves back, and the sidebar follows at once
export let routedAs = ''
export let exiting = false
// last: root.route copies the routes app has right now, so every route must be registered above this
// (before the app is mounted below: a route added to it afterwards is never served)
export const { onLinearSession } = linearAppRoutes(app, { rememberSaid, replyRun, ticketViews })

export const root = new Hono()
// through the tailnet link, only the people allowed (access.ts); on this machine itself, as always
// by the name it was asked under (guard.ts): a page elsewhere that points a name of its own at this machine is refused
export const extraHosts = () =>
  (setting('HOSTS') ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
// compressed (the bundle and the PR list shrink ~4x over a tailnet or a phone). The live event stream too, which is
// where the lists come from as a page connects (1-2 MB of JSON as it was sent): gzip that is flushed after every
// event, so nothing is held back (a plain compressor waits for more and the page sees nothing)
export const squeeze = compress()
/** Any built Storybook's MSW worker, the newest baseline's first. */
export async function anyWorker(): Promise<string | undefined> {
  const { readdir } = await import('node:fs/promises')
  const { VISUALS_DIR } = await import('../visuals.ts')
  for (const slug of (await readdir(VISUALS_DIR).catch(() => [] as string[])).filter((x) => x.startsWith('repo-'))) {
    const shas = await Promise.all(
      (await readdir(join(VISUALS_DIR, slug)).catch(() => [] as string[])).map(
        async (x) => [x, (await stat(join(VISUALS_DIR, slug, x)).catch(() => undefined))?.mtimeMs ?? 0] as const,
      ),
    )
    for (const [sha] of shas.sort((x, y) => y[1] - x[1]))
      for (const book of await readdir(join(VISUALS_DIR, slug, sha, 'storybook')).catch(() => [] as string[])) {
        const p = await storybookFile(slug, sha, `${book}/mockServiceWorker.js`)
        if (p) return p
      }
  }
  return undefined
}
export const server = serve(
  { fetch: root.fetch, hostname: setting('HOST') ?? '127.0.0.1', port: config.port },
  ({ port }) => console.log(`Concierge on http://${setting('HOST') ?? '127.0.0.1'}:${port}`),
)

/**
 * An exception ended the server: what was running counts it as a restart (store.ts pickUp), as when it is killed, and
 * says why it stopped. A deploy's stop is not counted; if this one weren't, an exception that comes back at every start
 * would resume the same runs for ever.
 */
function countCrash() {
  const running = [
    ...Object.values(state.prs).map((p) => ({ key: p.id, run: p.job })),
    ...Object.values(state.execs).map((r) => ({ key: runKey(r), run: r })),
  ]
  for (const { key, run } of running) {
    if (run?.state !== 'running') continue
    delete run.deployStop
    note(key, {
      at: new Date().toISOString(),
      kind: 'event',
      text: 'Concierge stopped on an error of its own (not a deploy): this counts as a restart',
    })
  }
}
/**
 * End the server. A deploy never waits for the agents' work: each run is saved as it stands and the next start continues
 * it. It only waits (5s at most) for them to exit and their last log lines to land, which the continued run reads back.
 */
export async function stopServer(why: 'asked' | 'crashed') {
  if (exiting) return
  exiting = true
  let code = why === 'crashed' ? 1 : 0
  try {
    shutdown()
    if (why === 'crashed') countCrash()
    await drained()
    saveNow()
    server.close()
  } catch (e) {
    console.error('stopping: failed on the way', e)
    code = 1
  } finally {
    process.exit(code)
  }
}

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startAlign() {
  app.get('/fleet/alignment', (c) => c.json(alignment))
  app.post('/fleet/align', async (c) => {
    await alignAll()
    return c.json(alignment)
  })

  setTimeout(() => void adoptKeys().catch(() => {}), 60_000).unref()
  every('adopt keys', () => adoptKeys(), 10 * 60_000)
  setTimeout(() => void checkVersions(), 30_000).unref()
  every('versions', () => checkVersions(), 5 * 60_000)
  onCameBack((name, atStart) => {
    pushConnectors(name)
    alignLater(name) // back online, however long it was away: brought in line, and what still differs is said
    // a machine came online: said once, as a notification (pin), unless this one only just started and is seeing it for the first time
    if (!atStart)
      alertAs(
        { kind: 'system', id: `machine:${name}`, label: 'Machines', title: `${name} is online` },
        { action: 'machine-online', tone: 'info', pin: true, source: { kind: 'machine', name } },
      )
  })
  app.get('/accounts/:id/machines', async (c) => {
    const a = accounts().find((x) => x.id === c.req.param('id'))
    if (!a) return c.json({ error: 'No such account' }, 404)
    const [here, there] = await Promise.all([
      readyHere(a.id),
      machines.size
        ? ask<Awaited<ReturnType<typeof readyHere>>>('ready', { account: a.id })
        : Promise.resolve([] as [string, Awaited<ReturnType<typeof readyHere>> | undefined][]),
    ])
    const stateOf = (r?: Awaited<ReturnType<typeof readyHere>>): MachineReady['state'] =>
      !r
        ? 'no-answer'
        : r.key
          ? 'key'
          : !r.login
            ? 'signed-out'
            : a.login && r.who && r.who !== a.login
              ? 'other-login'
              : 'signed-in'
    const list: MachineReady[] = [[fleet.machine ?? 'This machine', here] as const, ...there].map(([name, r]) => ({
      name,
      state: stateOf(r),
      ...(r?.who && { who: loginText(r.who) }),
    }))
    return c.json({
      machines: list,
      login: a.login ? loginText(a.login) : undefined,
      // the shared key: only an added Claude account has one of its own (the first account's is Settings → Machines' Claude token)
      key: a.kind === 'claude' && a.home ? { set: accountTokenAt(a.id), everywhere: !!a.keyEverywhere } : undefined,
    })
  })
  /**
   * Sync & security for an account, every machine asked: does each have the same key as this one (synced), is the key's
   * file and the login file private there, and does each follow the account's one-key setting. ok: nothing to fix.
   */
  app.get('/accounts/:id/security', async (c) => {
    const a = accounts().find((x) => x.id === c.req.param('id'))
    if (!a) return c.json({ error: 'No such account' }, 404)
    type Sec = Awaited<ReturnType<typeof securityHere>>
    const [here, there] = await Promise.all([
      securityHere(a.id),
      machines.size ? ask<Sec>('security', { account: a.id }) : Promise.resolve([] as [string, Sec | undefined][]),
    ])
    const priv = (m?: string) => !m || m === '600' || m === '400' // no file: nothing to keep private
    const rows = ([[fleet.machine ?? 'This machine', here] as const, ...there] as [string, Sec | undefined][]).map(
      ([name, s]) => {
        if (!s) return { name, answered: false, problems: ["didn't answer (offline or updating)"] }
        const problems: string[] = []
        if (here.keyHash && s.keyHash !== here.keyHash)
          problems.push(
            s.keyHash
              ? 'has a different key: its copy of the settings is behind'
              : "doesn't have the key yet: its copy of the settings is behind",
          )
        if (s.keyEverywhere !== here.keyEverywhere)
          problems.push("doesn't follow the one-key setting yet: its copy of the settings is behind")
        if (!priv(s.secretsMode))
          problems.push(`the keys file can be read by others there (permissions ${s.secretsMode})`)
        if (!priv(s.loginMode))
          problems.push(`its sign-in file can be read by others there (permissions ${s.loginMode})`)
        return { name, answered: true, hasKey: !!s.keyHash, problems }
      },
    )
    return c.json({
      checkedAt: new Date().toISOString(),
      hasKey: !!here.keyHash,
      keyEverywhere: here.keyEverywhere,
      machines: rows,
      ok: rows.every((r) => r.answered && !r.problems.length),
    })
  })
  /** Make the keys file private again on this machine and every other (Sync & security's fix). */
  app.post('/accounts/:id/security/fix', async (c) => {
    const fix = async () => {
      const { chmod } = await import('node:fs/promises')
      await chmod(SECRETS_FILE, 0o600).catch(() => {})
    }
    await fix()
    if (machines.size) await ask('fixSecrets', {})
    return c.json({ ok: true })
  })
  app.get('/connections/where', async (c) => {
    const account = c.req.query('account') ?? 'claude'
    if (!machines.size) return c.json({ machines: [] })
    const [here, others, inHere, inThere] = await Promise.all([
      connectorsHere(account),
      ask<Record<string, string>>('has', { account }),
      signedInHere(account),
      ask<boolean>('signedIn', { account }),
    ])
    return c.json({
      machines: [fleet.machine, ...others.map(([n]) => n)],
      has: { [fleet.machine!]: here, ...Object.fromEntries(others.filter(([, r]) => r)) },
      // a machine that didn't answer (offline, or an older version) is said apart: neither signed in nor not
      signedIn: {
        [fleet.machine!]: inHere,
        ...Object.fromEntries(inThere.map(([n, r]) => [n, r === undefined ? null : !!r])),
      },
      // who it is on each machine, and who it should be (one account, one login)
      who: Object.fromEntries(Object.entries(loginsOf(account)).map(([m, w]) => [m, w ? loginText(w) : undefined])),
      login: accountOf(account).login ? loginText(accountOf(account).login) : undefined,
      off: Object.entries(loginsOf(account))
        .filter(([, w]) => w && accountOf(account).login && w !== accountOf(account).login)
        .map(([m]) => m),
      silent: [...others, ...inThere]
        .filter(([, r]) => r === undefined)
        .map(([n]) => n)
        .filter((n, i, a) => a.indexOf(n) === i),
    })
  })
  every(
    'routing',
    () => {
      const r = routing(),
        now = JSON.stringify(r.map((x) => [x.work, x.using, x.stuck]))
      if (now === routedAs) return
      const first = !routedAs
      routedAs = now
      const moved = r.filter((x) => x.using !== x.chosen),
        stuck = r.filter((x) => x.stuck)
      const names = (xs: typeof r) => [...new Set(xs.map((x) => x.chosenLabel))].join(' and ')
      const text = moved.length
        ? `${names(moved)} can't take work now (${moved[0].why ?? 'its limit or budget'}): ${[...new Set(moved.map((x) => x.label))].join(' and ')} stands in` +
          (stuck.length ? `; ${names(stuck)} work waits` : '')
        : stuck.length
          ? `${names(stuck)} can't take work now (${stuck[0].why}) and nothing is set to stand in: its work waits (Settings → Agents)`
          : undefined
      if (!first) console.log(`accounts: ${text ?? 'every kind of work is back on its own account'}`)
      condition('accounts', 'Accounts', text)
      bus.emit('health')
    },
    30_000,
  )
  // a run that has said nothing for a while: you hear about it, once per silence
  bus.on('stalled', (key: string, label: string) => {
    const p = state.prs[key]
    if (p)
      alertAs(prTarget(p), {
        action: 'run-stuck',
        tone: 'warn',
        source: agentOf(label),
        detail: 'no output for 15 minutes',
      })
    else if (key.startsWith('exec:'))
      for (const id of state.execs[key.slice(5)]?.ids ?? [])
        alertAs(ticketTarget(id), {
          action: 'run-stuck',
          tone: 'warn',
          source: agentOf(label),
          detail: 'no output for 15 minutes',
        })
  })

  for (const sig of ['SIGINT', 'SIGTERM'] as const) {
    process.on(sig, () => void stopServer('asked'))
  }

  root.use('/*', async (c, next) => {
    if (hostOk(c.req.header('host'), extraHosts())) return next()
    console.warn(`refused: asked as ${c.req.header('host')} (add it to CONCIERGE_HOSTS if that is a name of yours)`)
    return c.text('Concierge is not served under this name. If it is yours, add it to CONCIERGE_HOSTS.', 403)
  })
  root.use('/*', async (c, next) => {
    const why = refuse(whoFrom((n) => c.req.header(n)))
    if (!why) return next()
    return c.req.path.startsWith('/api/')
      ? c.json({ error: why }, 403)
      : c.html(
          `<!doctype html><meta name="viewport" content="width=device-width"><title>Concierge</title><body style="font:15px system-ui;max-width:32rem;margin:15vh auto;padding:0 1rem;color:#333"><h1 style="font-size:20px">Not for you, yet</h1><p>${why.replace(/[<>&]/g, '')}</p></body>`,
          403,
        )
  })
  askPassword(root)
  root.use('/*', async (c, next) => {
    if (!c.req.path.endsWith('/events')) return squeeze(c, next)
    await next()
    const body = c.res.body
    if (!body || !/\bgzip\b/.test(c.req.header('accept-encoding') ?? '') || c.res.headers.get('content-encoding'))
      return
    const z = createGzip({ flush: zconst.Z_SYNC_FLUSH })
    const out = new ReadableStream<Uint8Array>({
      start(ctrl) {
        z.on('data', (b: Buffer) => {
          try {
            ctrl.enqueue(new Uint8Array(b))
          } catch {
            /* the page went */
          }
        })
        z.on('end', () => {
          try {
            ctrl.close()
          } catch {
            /* closed */
          }
        })
        z.on('error', () => {
          try {
            ctrl.close()
          } catch {
            /* closed */
          }
        })
        void (async () => {
          const r = body.getReader()
          try {
            for (;;) {
              const { done, value } = await r.read()
              if (done) break
              z.write(value)
            }
          } catch {
            /* the page went */
          }
          z.end()
        })()
      },
      cancel() {
        void body.cancel().catch(() => {})
        z.destroy()
      },
    })
    const headers = new Headers(c.res.headers)
    headers.set('content-encoding', 'gzip')
    headers.delete('content-length')
    headers.append('vary', 'accept-encoding')
    c.res = new Response(out, { status: c.res.status, headers })
  })
  root.route('/', app)
  // MSW's worker for a built Storybook that asks for it at the site's root (see /visuals/sb): the one beside the page that
  // asks, found by its address; its scope is that page's folder (the page registers it so), never Concierge's own pages
  root.get('/mockServiceWorker.js', async (c) => {
    // the Storybook that asks, by its address; the browser's own update checks don't say, and get any build's worker
    // (MSW's worker is the same file for a version). No Service-Worker-Allowed: each page registers it for its own folder,
    // under the root this address already allows, and one shared address serves every Storybook's folder
    const from = /\/api\/visuals\/sb\/([^/]+)\/([0-9a-f]{7,40})\/([^/]+)\//.exec(c.req.header('referer') ?? '')
    let path = from ? await storybookFile(from[1], from[2], `${from[3]}/mockServiceWorker.js`) : undefined
    if (!path) path = await anyWorker()
    if (!path) return c.body(null, 404)
    return new Response(await readFile(path), {
      headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' },
    })
  })
  if (process.env.NODE_ENV === 'production') {
    // (this file is in server/app: the built pages are two folders up)
    const dist = new URL('../../dist', import.meta.url).pathname
    // hashed file names: a browser keeps them for good and only index.html is asked for again
    root.use('/assets/*', async (c, next) => {
      await next()
      if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable')
    })
    root.use('/*', serveStatic({ root: dist }))
    root.get('/*', serveStatic({ path: `${dist}/index.html` }))
  }

  bus.setMaxListeners(50)
  // runs and replies another machine made before it stopped, arrived late through the sync: shown, and queued ones start
  afterMerge(() => {
    bus.emit('change')
    bus.emit('exec')
    pump()
  })
  if ((setting('HOST') ?? '127.0.0.1') !== '127.0.0.1' && !setting('PASSWORD'))
    console.warn(
      'Concierge listens beyond this machine with no CONCIERGE_PASSWORD: only do this on a private network such as a tailnet',
    )
  // every machine keeps a checkout of each watched repository: cloned at start, and again when config.json (synced) adds one
  // what is missing here is known from the start (the clones themselves wait 15s): before, a page opened in those
  // seconds took every repository for checked out on this machine
  markClones()
  setTimeout(() => void ensureClones(), 15_000).unref()
  every('config and clones', () => reloadConfig().then(ensureClones), 5 * 60_000)
}
