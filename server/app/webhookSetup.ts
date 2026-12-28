// --- GitHub webhooks, set up from Settings → Machines (hooks.ts, hookSetup.ts) -----------------------------------------
import { initSandbox } from '../sandbox.ts'
import { linkStoreTypes, writeGate } from '../gate.ts'
import { readFile, rm, stat, writeFile } from 'node:fs/promises'
import { watch as fsWatch } from 'node:fs'
import { join } from 'node:path'
import { stale } from '../live.ts'
import { tokenChanged } from '../github.ts'
import { alertAs } from '../alerts.ts'
import { condition } from '../conditions.ts'
import { runs, totals } from '../lifecycle.ts'
import { fleet } from '../fleet.ts'
import { latestHeads, readLatest } from '../versions.ts'
import { machines, ask, askPeers } from '../machines.ts'
import { updateStatus } from '../updateStatus.ts'
import { applyShared, type SharedKey } from '../sharedEnv.ts'
import { children } from '../runner.ts'
import { rereadSecrets } from '../scrub.ts'
import { WORK_DIR, makeClones, CLONES } from '../config.ts'
import { replicaStatus } from '../replica.ts'
import { laneByModel } from '../laneModel.ts'
import { checks } from '../setup.ts'
import { config, state, STATE_DIR, addSpend, save } from '../store.ts'
import { watchTailnet } from '../tailscale.ts'
import { gitIdentity } from '../gitIdentity.ts'
import { skillsAdviceRoutes } from '../routes/skillsAdvice.ts'
import { skillHealthRoutes } from '../routes/skillHealth.ts'
import { skillChangeRoutes } from '../routes/skillChange.ts'
import { standupRoutes } from '../routes/standup.ts'
import { discussionsRoutes } from '../routes/discussions.ts'
import { every } from '../every.ts'
import { hooksRoutes } from '../routes/hooks.ts'
import { bodyOf } from '../routes/validate.ts'
import { LaneBody, Usage } from '../../shared/api.ts'
import { appendFile as appendUsage } from 'node:fs'
import { mine as ownFile } from '../perMachine.ts'
import { debugRoutes } from '../routes/debug.ts'
import { uiFaultsRoutes } from '../routes/uiFaults.ts'
import { ownReview } from './logins.ts'
import { awayHere, repoOfPr, scopeOf } from './scopeView.ts'
import { execBoard, pollTickets } from './ticketBoard.ts'
import { app } from './works.ts'
import { hookPort } from './webhookIntake.ts'
import { startTelemetry } from '../telemetry.ts'
import { hooked } from './core.ts'
import { keepKey } from './scopeView.ts'
import { startHooks } from './webhookIntake.ts'
import { ticketViews } from './ticketBoard.ts'
import { ticketsOf } from './linked.ts'
import { whoseKey } from './scopeView.ts'
import { workEdges } from './works.ts'
import { workOfMember } from './works.ts'

export type { HooksView } from '../routes/hooks.ts'
/** Shared keys changed (here, or on another machine through the sync): the parts that keep their own copy pick them up. */
export function sharedChanged(changed: SharedKey[]) {
  if (!changed.length) return
  rereadSecrets()
  if (changed.includes('GITHUB_TOKEN')) {
    tokenChanged()
    void checks(true)
    void gitIdentity()
  } // a new sign-in: the GitHub check reads it again
  if (changed.includes('LINEAR_API_KEY')) void pollTickets()
}
export const forgetMachine = async (name?: string) => {
  if (typeof name === 'string' && /^[\w.-]{1,64}$/.test(name) && name !== fleet.machine)
    await rm(join(STATE_DIR, 'hosts', `${name}.json`), { force: true })
  return true
}
// the machines out of step for 5 minutes (the one followed doesn't answer, or files can't come over): an alert that
// clears itself once they are back in step
export let outOfStep: number | undefined
// the Intent and Understanding discussions beside a PR or ticket (discussions.ts). target: "pr:<id>" or "ticket:<id>"
// what the Explain view shows of a PR, compact, for the Understanding discussion
export async function explainedOf(id: string, max = 8000) {
  const res = await Promise.resolve(app.request(`/api/prs/${encodeURIComponent(id)}/explain`)).catch(() => undefined)
  const r = res?.ok
    ? ((await res.json().catch(() => undefined)) as { overlay?: unknown; stale?: boolean } | undefined)
    : undefined
  return r?.overlay
    ? `${r.stale ? '(for an older push) ' : ''}${JSON.stringify(r.overlay).slice(0, max)}`
    : '(not explained yet)'
}
/** A fork's distance from the original repo, as bin/update last fetched it ("<count> <at> <url>", then "<sha> <subject>" lines). */
export async function readUpstream() {
  const t = await readFile(join(STATE_DIR, `upstream${fleet.machine ? `.${fleet.machine}` : ''}`), 'utf8').catch(
    () => '',
  )
  const [head, ...lines] = t.trim().split('\n')
  const [n, at, url] = (head ?? '').split(' ')
  if (!url) return undefined
  return {
    behind: Number(n) || 0,
    at,
    url: url.replace(/\.git$/, ''),
    commits: lines
      .filter(Boolean)
      .map((l) => ({ sha: l.slice(0, l.indexOf(' ')), subject: l.slice(l.indexOf(' ') + 1) })),
  }
}
// a fork behind the original repo: said now and then (every 3 days at most, or sooner once it is 10 commits further)
export async function remindUpstream() {
  const up = await readUpstream()
  if (!up?.behind) return
  const last = state.upstreamTold
  if (last && Date.now() - Date.parse(last.at) < 3 * 86400_000 && up.behind < last.behind + 10) return
  state.upstreamTold = { at: new Date().toISOString(), behind: up.behind }
  save('upstreamTold')
  alertAs(
    { kind: 'system', id: 'upstream', label: 'Concierge updates', title: 'Concierge updates' },
    {
      action: 'update-available',
      tone: 'info',
      source: { kind: 'concierge' },
      detail: `${up.behind} new commit${up.behind === 1 ? '' : 's'}`,
      text: `The original Concierge has ${up.behind} new commit${up.behind === 1 ? '' : 's'} your fork lacks: Settings → Machines → Updates merges them`,
    },
  )
}
// "now": restart even with agents working (they continue after, losing what ran in their background)
// this machine's update log (bin/update writes update.<machine>.log), else the shared one of an older install
export const readUpdateLog = () =>
  readFile(join(STATE_DIR, `update${fleet.machine ? `.${fleet.machine}` : ''}.log`), 'utf8').catch(() =>
    readFile(join(STATE_DIR, 'update.log'), 'utf8'),
  )

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startWebhookSetup() {
  // the hooks routes: server/routes/hooks.ts
  hooksRoutes(app, { hookPort, hooked, keepKey, startHooks, whoseKey })
  void startTelemetry().catch(() => {}) // OpenTelemetry from agent runs (telemetry.ts); failing to listen never stops a run
  void initSandbox() // the agent sandbox (sandbox.ts); it failing never stops a run
  every('shared keys', () => sharedChanged(applyShared()), 30_000)
  void writeGate()
    .then(() => linkStoreTypes([WORK_DIR, STATE_DIR, ...(CLONES ? [CLONES] : [])], Object.values(config.repos)))
    .catch((e) => console.warn('push gate:', (e as Error).message)) // every agent's push typechecks first (gate.ts)
  every(
    'store types',
    () => linkStoreTypes([WORK_DIR, STATE_DIR, ...(CLONES ? [CLONES] : [])], Object.values(config.repos)),
    600_000,
  ) // the agents' own typechecks see the @types CI sees (gate.ts)
  void gitIdentity() // a token from an earlier sign-in: commits carry its account from the start
  void makeClones() // Concierge's own clones on the container's disk (DECK_CLONES): repos switch over as each is made
  // the debug routes: server/routes/debug.ts
  debugRoutes(app)
  // the layout faults the page found in itself: server/routes/uiFaults.ts
  uiFaultsRoutes(app)
  if (fleet.machine)
    every(
      'out of step',
      () => {
        const r = replicaStatus()
        const late = r.following && (r.stateError || !r.caughtUp)
        outOfStep = late ? (outOfStep ?? Date.now()) : undefined
        const mins = outOfStep ? Math.round((Date.now() - outOfStep) / 60_000) : 0
        condition(
          'replica',
          mins >= 5
            ? `Not in step with ${r.following} for ${mins} minutes${r.stateError ? ` (${r.stateError})` : ''}: what happens there doesn't reach this machine`
            : undefined,
        )
      },
      60_000,
    )
  // the lane of what you are typing, read by a small model when you pause (laneModel.ts): it confirms or corrects the
  // rules the box applied at once
  app.post('/lane', async (c) => {
    const b = await bodyOf(c, LaneBody)
    if (!b.ok) return b.res
    const { text, asked } = b.body
    if (!text?.trim() || text.length > 4000) return c.json({ error: 'nothing to read' }, 400)
    try {
      const r = await laneByModel(text, asked)
      if (r.costUsd) addSpend(r.costUsd)
      return c.json({ lane: r.lane, sure: r.sure })
    } catch (e) {
      return c.json({ error: (e as Error).message }, 502)
    }
  })
  // Tailscale says when the tailnet changes (pushed, not polled): the page's list of your other machines follows
  watchTailnet((now, before) => {
    stale('/fleet/nearby')
    const came = now.filter((m) => m.online && !before.some((b) => b.name === m.name && b.online))
    if (came.length) console.log(`tailnet: ${came.map((m) => m.name).join(' and ')} came online`)
  })
  // the standby writing join.json: the page hears it then (a file event, not a timer)
  try {
    fsWatch(STATE_DIR, (_e, f) => {
      if (f === 'join.json') stale('/fleet/nearby')
    }).unref()
  } catch {
    /* no events here: it shows on the next tailnet change */
  }
  // the run history, from the event log: the latest runs (each as it ended) and per-day totals (Settings → Usage)
  // the standup routes: server/routes/standup.ts
  standupRoutes(app, { ticketViews })
  // the discussions routes: server/routes/discussions.ts
  // what gets used on a page (src/next/kit/usage.ts): appended to this machine's usage.jsonl, read by hand; it leaves nowhere
  app.post('/usage', async (c) => {
    const b = await bodyOf(c, Usage)
    if (!b.ok) return b.res
    if (b.body.events.length)
      appendUsage(
        ownFile(join(STATE_DIR, 'usage.jsonl')),
        b.body.events.map((e) => JSON.stringify({ at: e.at, what: e.what, id: e.id, s: e.s })).join('\n') + '\n',
        () => {},
      )
    return c.json({ ok: true })
  })
  discussionsRoutes(app, {
    execBoard: {
      get tickets() {
        return execBoard.tickets
      },
    },
    explainedOf,
    ticketViews,
    ticketsOf,
    workEdges,
    workOfMember,
    findingsOf: async (p) => {
      const r = await ownReview(p)
      return r
        ? [...(r.json.review_comments ?? []), ...Object.values(r.json.files ?? {}).flatMap((f) => f.comments ?? [])]
            .filter((x) => !x.resolved && x.body)
            .map((x) => x.body!)
        : []
    },
  })

  // the skillsAdvice routes: server/routes/skillsAdvice.ts
  skillsAdviceRoutes(app)
  skillHealthRoutes(app) // skill health: findings, proposals, approve (server/routes/skillHealth.ts)
  skillChangeRoutes(app) // a change across skills: draft, review, land (server/routes/skillChange.ts)
  app.get('/runs', async (c) => {
    const days = Math.min(90, Number(c.req.query('days')) || 7)
    let list = await runs(days)
    if (scopeOf(c) === 'self') {
      // this machine's runs: where it ran (the run's state says), else its repository is here
      const away = awayHere()
      const where = (r: (typeof list)[number]): { machine?: string; repo?: string } =>
        r.entity === 'exec'
          ? { machine: state.execs[r.run]?.machine, repo: state.execs[r.run]?.repo }
          : r.entity === 'base'
            ? { repo: r.id }
            : { machine: state.prs[r.id]?.job?.machine, repo: repoOfPr(r.id) }
      list = list.filter((r) => {
        const w = where(r)
        return w.machine ? w.machine === fleet.machine : !w.repo || !away.has(w.repo)
      })
    }
    return c.json({ runs: list.slice(0, 200), totals: await totals(days) })
  })
  app.get('/update', async (c) => {
    // ?check: the status bar's Check for updates reads GitHub now instead of waiting up to 5 minutes for checkVersions
    // (any machine: a GET stays on the machine it asks)
    if (c.req.query('check') != null)
      await readLatest(10_000).catch((e) => console.warn('versions:', (e as Error).message))
    // asked and not yet handled by this machine (bin/update notes the ask each machine handled; the folder syncs)
    const read = (f: string) =>
      readFile(join(STATE_DIR, f), 'utf8').then(
        (t) => t.trim(),
        () => '',
      )
    const [asked, deployed, log] = await Promise.all([
      Promise.all([read('update-asked'), read(`update-handled${fleet.machine ? `.${fleet.machine}` : ''}`)]).then(
        ([a, h]) => !!a && a !== h,
      ),
      readFile(join(STATE_DIR, `deployed${fleet.machine ? `.${fleet.machine}` : ''}`), 'utf8').then(
        (t) => t.trim().slice(0, 7),
        () => undefined,
      ),
      readUpdateLog().then(
        (t) => t.trim().split('\n').slice(-3),
        () => [] as string[],
      ),
    ])
    // where the update stands now, from bin/update's own lines and files (updateStatus.ts)
    const me = fleet.machine ? `.${fleet.machine}` : ''
    const [ask, full, lock, drain] = await Promise.all([
      read('update-asked'),
      readUpdateLog().catch(() => ''),
      stat(join(STATE_DIR, 'update.lock.d')).catch(() => undefined),
      read(`draining${me}`),
    ])
    const askedAt = asked
      ? (/^now (\d+)/.exec(ask)
          ? Number(/^now (\d+)/.exec(ask)![1]) * 1000
          : Date.parse(ask.replace(/^upstream /, ''))) || Date.now()
      : undefined
    const status = updateStatus(full.split('\n').slice(-60), {
      askedAt,
      locked: !!lock && Date.now() - lock.mtimeMs < 3 * 3600_000,
      lockedAt: lock?.mtimeMs,
      drainingSince: Number(drain) * 1000 || undefined,
      running: process.env.DECK_VERSION,
      agents: children.size,
    })
    const latest = latestHeads().app
    // a fork: what the original repo has that it lacks, and bin/update's last word on merging it
    const up = await readUpstream()
    const note =
      up &&
      full
        .split('\n')
        .reverse()
        .find((l) => /upstream/.test(l))
    // standby: the fleet's standby does the update on this machine (it may run Docker; the app, which runs agents, may not).
    // Without one, you run bin/update yourself (or a cron line of yours does)
    return c.json({
      asked,
      deployed,
      log,
      version: process.env.DECK_VERSION,
      status,
      standby: !!process.env.DECK_ROLE,
      latest: latest && { sha: latest.sha.slice(0, 7), at: latest.at, n: latest.n },
      upstream: up && { ...up, note: note?.replace(/^.*?\d{4}: /, '') },
    }) // the build this server runs (bin/update)
  })
  setTimeout(() => void remindUpstream(), 60_000).unref()
  every('upstream reminder', () => remindUpstream(), 3600_000)
  app.post('/update', async (c) => {
    const { now, upstream } = await c.req
      .json<{ now?: boolean; upstream?: boolean }>()
      .catch(() => ({ now: false, upstream: false }))
    // one at a time: while one is under way a second ask only restarts it, so it is refused, except "now" (it's a skip)
    const lock = await stat(join(STATE_DIR, 'update.lock.d')).catch(() => undefined)
    if (!now && lock && Date.now() - lock.mtimeMs < 3 * 3600_000)
      return c.json(
        { error: 'An update is already under way: Settings → Machines shows where it stands', code: 'busy' },
        409,
      )
    const text = now
      ? `now ${Math.floor(Date.now() / 1000)}`
      : `${upstream ? 'upstream ' : ''}${new Date().toISOString()}`
    await writeFile(join(STATE_DIR, 'update-asked'), text)
    // the other machines too: each reads its own update-asked (it never travels), so the button reached only the
    // machine it was pressed on. A machine on an older version doesn't know the call and updates on its own schedule
    // (pressed on a machine that does not run Concierge: it keeps no list of the others, so it asks each directly)
    if (!upstream && fleet.machine && fleet.elsewhere()) void askPeers('updateAsked', { text }).catch(() => {})
    else if (!upstream && machines.size) void ask('updateAsked', { text }).catch(() => {})
    return c.json({ ok: true })
  })
}
