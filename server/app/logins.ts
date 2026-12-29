// --- one account, one login, on every machine (several machines) -------------------------------------------------------
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { stale } from '../live.ts'
import { critOfPr, deliberateNote, ownReviewFile, normsOf, refreshCrit, statusOf } from '../crit.ts'
import { addException, exceptionsOf } from '../norms.ts'
import { condition, lasting } from '../conditions.ts'
import { fleet } from '../fleet.ts'
import { machines, matrix, otherLogins } from '../machines.ts'
import { accountToken, accountTokenAt } from '../sharedEnv.ts'
import { collectFixes, tailOf } from '../runner.ts'
import { stopAt, planRunsWith, routing, whyNot, planSpent, loadActivity, bus, note, enqueue, pump } from '../runner.ts'
import { claudeLoginState, onFallbackToken } from '../claudeLogin.ts'
import { accountConnections } from '../connections.ts'
import { fill, saveConfig, userConfig, workspaces } from '../config.ts'
import {
  accountOf,
  accounts,
  available,
  identityOf,
  loginText,
  providerFor,
  envOf as accountEnv,
  limitedUntil,
  llamaPulling,
  modelOf,
  ollamaOf,
  readCodexWindows,
  ollamaState,
  openaiAuth,
  openaiLoginState,
  geminiSignedIn,
} from '../providers.ts'
import { pendingFor } from '../fixes.ts'
import { REPLIES_NOTE, draftsFor } from '../replies.ts'
import { MOVES_REMINDER } from '../moves.ts'
import { slot } from '../roles.ts'
import { missingError, missingFor } from '../setup.ts'
import { config, save, state, type Pr, STATE_DIR, addSpend, today, heldRebase } from '../store.ts'
import { planFor } from '../router.ts'
import { designRoutes } from '../routes/design.ts'
import { every } from '../every.ts'
import { bodyOf } from '../routes/validate.ts'
import { AutoStartBody } from '../../shared/api.ts'
import { appendFile as appendUsage } from 'node:fs'
import { mine as ownFile } from '../perMachine.ts'
import { accountsRoutes } from '../routes/accounts.ts'
import { modelsRoutes } from '../routes/models.ts'
import { assertCommand } from '../publish.ts'
import { once } from './alertsFeed.ts'
import { alignLater } from './align.ts'
import { days, doPoll, healthView, views } from './core.ts'
import { awayHere, pr, scopeOf } from './scopeView.ts'
import { publishStack } from './selfCheck.ts'
import { watchFeed } from './stream.ts'
import { execBoard, twinOf, whoOf } from './ticketBoard.ts'
import { logged } from './webhookIntake.ts'
import { app } from './works.ts'
import { loginNotice } from './ticketBoard.ts'
import { ticketsOf } from './linked.ts'

/** Each machine's login for `account`: this one's and what every other one says (machines.ts status.who). */
export const loginsOf = (account: string): Record<string, string | undefined> => ({
  [fleet.machine!]: identityOf(account),
  ...Object.fromEntries([...machines.values()].filter((m) => m.status).map((m) => [m.name, m.status!.who?.[account]])),
})
/** Keep (or change) the login an account is: the synced config, so every machine compares itself with the same one. */
export function pinLogin(id: string, login: string) {
  const mine = userConfig().accounts ?? [],
    had = mine.find((a) => a.id === id)
  const a = accountOf(id)
  saveConfig({
    accounts: had
      ? mine.map((x) => (x.id === id ? { ...x, login } : x))
      : [...mine, { id, label: a.label, kind: a.kind, login }],
  })
  alignLater() // which machines now differ from it
}
export let placedAs = ''
export const providersView = async () => ({
  use: config.providers?.use ?? {},
  fallback: config.providers?.fallback ?? [],
  budgets: config.providers?.budgets ?? {},
  stopAt: Math.round(stopAt() * 100),
  login: { claude: claudeLoginState(), openai: openaiLoginState() },
  routing: routing(),
  accounts: await Promise.all(
    accounts().map(async (a) => {
      const who = a.kind === 'claude' ? await whoOf(a) : undefined
      return {
        id: a.id,
        label: a.label,
        kind: a.kind,
        host: a.host,
        builtIn: ['claude', 'openai', 'llama'].includes(a.id),
        models: { large: modelOf(a.id, 'large'), small: modelOf(a.id, 'small') },
        available: available(a.id),
        why: whyNot(a.id)?.why,
        limitedUntil: limitedUntil(a.id),
        plan: a.kind === 'claude' ? planSpent(a.id) : undefined,
        who: who && { ...who, ...(twinOf(a.id) && { samePlanAs: accountOf(twinOf(a.id)!.id).label }) },
        signedIn:
          a.kind === 'claude'
            ? who!.signedIn || (!!a.keyEverywhere && !!accountToken(a.id))
            : a.kind === 'openai'
              ? openaiAuth(a.id) !== 'none'
              : a.kind === 'gemini'
                ? geminiSignedIn(a.id)
                : undefined,
        // an added Claude account's own setup token: since when it is set (never the value), and whether runs here use it now
        fallbackToken:
          a.kind === 'claude' && a.home
            ? { set: accountTokenAt(a.id), inUse: onFallbackToken(a.id), everywhere: !!a.keyEverywhere }
            : undefined,
        openai: a.kind === 'openai' ? openaiAuth(a.id) : undefined,
        llama: a.kind === 'llama' ? { ...(await ollamaState(a.id)), pulling: llamaPulling(a.id) } : undefined,
        today: state.spendBy?.[today()]?.[a.id],
      }
    }),
  ),
})
export const readAccountConnections = async () => {
  for (const a of accounts()) await accountConnections(a.id, a.kind, accountEnv(a.id)).catch(() => {})
}
// a review request Auto-review starts on its own: in the Review workspace, with a checkout, and not started yet
export const autoReviews = (pr: Pr) =>
  !pr.mine &&
  workspaces().includes('review') &&
  !!config.repos[pr.repo] &&
  !pr.closed &&
  statusOf(pr, undefined, true) === 'new'
// everything answered: ask the reviewers to look again (GitHub notifies them)
// a review read in Concierge (no crit): its findings, from the file the agent wrote where crit keeps reviews (crit.ts
// ownReviewFile), and keeping or dropping one. A dropped finding is marked resolved, so posting leaves it out
export type OwnComment = {
  id: string
  start_line?: string
  end_line?: string
  body?: string
  resolved?: boolean
  scope?: string
}
export const ownReview = async (p: Pr) => {
  const key = p.job?.critKey
  if (!key?.startsWith('cc-')) return undefined
  const file = ownReviewFile(key)
  const json = JSON.parse(await readFile(file, 'utf8').catch(() => '{}')) as {
    files?: Record<string, { comments?: OwnComment[] }>
    review_comments?: OwnComment[]
  }
  return { file, json }
}
/** Ask who opened its threads or asked for changes, and hasn't approved (p.reviewers), to review again. */
export function rerequestReviews(p: Pr): Promise<string[]> {
  if (!p.mine || !p.reviewers?.length) return Promise.resolve([])
  if (!once(`rerequest:${p.id}:${p.headSha ?? p.head}`, 3_600_000)) return Promise.resolve([]) // once per head (an hour, when it has no sha): not once per Publish pressed
  const args = [
    'api',
    '-X',
    'POST',
    `repos/${p.repo}/pulls/${p.number}/requested_reviewers`,
    ...p.reviewers.flatMap((r) => ['-f', `reviewers[]=${r}`]),
  ]
  try {
    assertCommand('gh', args, p.repo)
  } catch (e) {
    return Promise.reject(e)
  }
  return new Promise((resolve, reject) =>
    execFile('gh', args, (err) => {
      if (err) return reject(new Error(err.message.split('\n').pop()))
      logged(p.id, `Asked ${p.reviewers!.join(', ')} to review again`)
      resolve(p.reviewers!)
    }),
  )
}

/** Start a PR's own work, as POST /prs/:id/run does (the front desk starts one through here too, app/frontDesk.ts): a review of someone's, a revision of yours. */
export function runPr(p: Pr): { ok: true } | { error: string } {
  if (!config.repos[p.repo]) return { error: `no local checkout for ${p.repo} in config.json` }
  const lacks = missingFor(slot(p.mine ? 'revise' : 'review'))
  if (lacks.length) return { error: missingError(lacks) }
  enqueue(p, p.mine ? 'revise' : 'review')
  return { ok: true }
}

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startLogins() {
  // every 30s on the main server: an account without a login yet takes the first one seen (here first); a machine signed in
  // as someone else under its name takes none of its work (machines.ts loginOk), and the page says where and who
  every(
    'logins per machine',
    () => {
      if (!fleet.machine || fleet.elsewhere() || !machines.size) return
      const off: string[] = []
      for (const a of accounts()) {
        const by = loginsOf(a.id)
        if (!a.login) {
          const first = by[fleet.machine] ?? Object.values(by).find(Boolean)
          if (first) pinLogin(a.id, first)
          continue
        }
        const here = by[fleet.machine]
        const other = [
          ...(here && here !== a.login ? [[fleet.machine, here] as const] : []),
          ...otherLogins(a.id, a.login), // (one that sleeps still counts, as it last said: these words stay as they are)
        ]
        if (other.length)
          off.push(
            `${a.label} is ${loginText(a.login)}, but ${other.map(([m, w]) => `${m} has it signed in as ${loginText(w)}`).join(', ')}`,
          )
      }
      condition(
        'logins',
        off.length
          ? `${off.join('; ')}. That machine takes none of the account's work until it signs in again as its login, or you make its login the account's.`
          : undefined,
      )
    },
    30_000,
  )
  // the accounts routes: server/routes/accounts.ts
  accountsRoutes(app, {
    pinLogin,
    loginsOf: (...a: Parameters<typeof loginsOf>) => loginsOf(...a),
    providersView: (...a: Parameters<typeof providersView>) => providersView(...a),
    loginNotice,
    alignLater: (...a: Parameters<typeof alignLater>) => alignLater(...a),
    days: (...a: Parameters<typeof days>) => days(...a),
  })
  // the model picker's options and what Auto picks now: server/routes/models.ts
  modelsRoutes(app)
  // says so wherever they show (their pull requests and tickets stay to read; their runs wait). Several machines only
  app.get('/repos/held', (c) =>
    c.json(
      fleet.machine
        ? Object.fromEntries(
            matrix()
              .filter((r) => !r.order.length && r.why)
              .map((r) => [r.repo, r.why]),
          )
        : {},
    ),
  )
  every(
    'placement',
    () => {
      if (!fleet.machine || fleet.elsewhere()) return
      const m = matrix(),
        none = m.filter((r) => !r.order.length && r.why)
      condition(
        'placement',
        lasting(
          'placement',
          none.length
            ? {
                title: `No machine can work on ${none.map((r) => r.repo.split('/')[1] ?? r.repo).join(', ')}`,
                text: `${none.map((r) => `${r.repo}: ${r.why}`).join('; ')}. Its reviews and runs wait until one can.`,
              }
            : undefined,
          2 * 60_000,
        ),
      )
      const now = JSON.stringify(m.map((r) => [r.repo, r.order]))
      if (now === placedAs) return
      if (placedAs)
        console.log(
          `placement: ${m.map((r) => `${r.repo} → ${r.order.join(', ') || `nowhere (${r.why})`}`).join('; ')}`,
        )
      placedAs = now
      bus.emit('change')
      pump()
      stale('/repos/held')
    },
    15_000,
  )
  void readCodexWindows()
  every('codex windows', () => readCodexWindows(), 2 * 60_000)
  // is a Llama account's Ollama on the GPU, and how fast: what it has loaded (and how much of it in GPU memory), and a short
  // timed answer from its small model (or its large one, or any model it could use: ?model=, tried before it is chosen; an
  // Ollama Cloud one is fetched first, which only registers it)
  app.get('/ollama/check', async (c) => {
    const id = c.req.query('account') ?? 'llama',
      host = ollamaOf(id),
      asked = c.req.query('model')
    if (asked && !/^[\w.\/-]+(:[\w.-]+)?$/.test(asked))
      return c.json({ error: 'A model name looks like gemma4:31b-cloud' }, 400)
    const model = asked || modelOf(id, c.req.query('size') === 'large' ? 'large' : 'small'),
      t0 = Date.now()
    let fresh = false // fetched for this try: dropped again when it can't answer, so the list keeps only usable ones
    try {
      if (asked && /cloud$/.test(asked) && !(await ollamaState(id)).models.includes(asked)) {
        const p = await fetch(`${host}/api/pull`, {
          method: 'POST',
          signal: AbortSignal.timeout(30_000),
          body: JSON.stringify({ model, stream: false }),
        })
        const pe = ((await p.json()) as { error?: string }).error
        if (pe)
          return c.json({
            model,
            error: /file does not exist/.test(pe) ? 'Ollama Cloud has no model by that name' : pe,
          })
        fresh = true
      }
      const r = await fetch(`${host}/api/generate`, {
        method: 'POST',
        signal: AbortSignal.timeout(180_000),
        body: JSON.stringify({
          model,
          prompt: `Summarise in one line: ${'the quick brown fox jumps over the lazy dog. '.repeat(60)}`,
          stream: false,
          options: { num_predict: 48 },
        }),
      })
      const g = (await r.json()) as {
        prompt_eval_count?: number
        prompt_eval_duration?: number
        eval_count?: number
        eval_duration?: number
        error?: string
      }
      if (g.error && fresh)
        await fetch(`${host}/api/delete`, { method: 'DELETE', body: JSON.stringify({ model }) }).catch(() => {})
      const ps = await fetch(`${host}/api/ps`).then(
        (x) => x.json() as Promise<{ models?: { name: string; size: number; size_vram: number }[] }>,
      )
      return c.json({
        model,
        error: g.error,
        seconds: Math.round((Date.now() - t0) / 100) / 10,
        readingPerSecond:
          g.prompt_eval_count && g.prompt_eval_duration
            ? Math.round(g.prompt_eval_count / (g.prompt_eval_duration / 1e9))
            : undefined,
        writingPerSecond:
          g.eval_count && g.eval_duration ? Math.round((g.eval_count / (g.eval_duration / 1e9)) * 10) / 10 : undefined,
        loaded: (ps.models ?? []).map((m) => ({
          name: m.name,
          gb: Math.round(m.size / 1e8) / 10,
          onGpu: m.size ? Math.round((m.size_vram / m.size) * 100) : 0,
        })),
      })
    } catch (e) {
      return c.json({ model, error: (e as Error).message }, 502)
    }
  })
  // a fresh ticket run is planned before it starts: the skills that fit it and the environment it reads (router.ts)
  planRunsWith(async (run) => {
    const t = execBoard.tickets.find((x) => x.id === run.ids[0])
    if (!t) return
    const plan = await planFor({
      id: t.id,
      title: t.title,
      description: run.said ? `${t.description}\n\nThe person's direction: ${run.said}` : t.description,
      labels: t.labels,
      env: ((e) => (e === 'prod' || e === 'dev' ? e : undefined))(state.envs[t.id]?.env),
    })
    if (!plan) return
    run.plan = plan
    if (plan.costUsd) addSpend(plan.costUsd, providerFor('small'))
    note(`exec:${run.id}`, {
      at: new Date().toISOString(),
      kind: 'event',
      text: `Plan (${plan.by === 'rules' ? 'by rule' : 'picked by a small model'}): ${plan.skills.length ? `use ${plan.skills.map((s) => s.name).join(', ')}` : 'no skill fits especially'}${plan.env ? `; ${plan.env === 'prod' ? 'production' : 'development'} data` : ''}.`,
      plan: { skills: plan.skills, steps: plan.steps, env: plan.env, by: plan.by },
    })
  })
  setTimeout(() => void readAccountConnections(), 30_000).unref()
  every('account connections', () => readAccountConnections(), 10 * 60_000)

  // the design routes: server/routes/design.ts
  designRoutes(app, { execBoard, ticketsOf })
  app.get('/prs', (c) => {
    const away = scopeOf(c) === 'self' ? awayHere() : undefined
    return c.json(away ? views().filter((p) => !away.has(p.repo)) : views())
  })
  app.get('/prs/:id/activity', async (c) => {
    watchFeed(c)
    return c.json(tailOf(await loadActivity(decodeURIComponent(c.req.param('id'))), Number(c.req.query('tail'))))
  })
  app.post('/poll', async (c) => {
    await doPoll(true)
    return c.json(healthView())
  })
  app.post('/auto-start', async (c) => {
    const was = state.autoStart
    const b = await bodyOf(c, AutoStartBody)
    if (!b.ok) return b.res
    state.autoStart = !!b.body.on
    // switched on: what already waits goes too, not only what is requested from now on; a stack bottom first, each
    // review after the one below it
    if (state.autoStart && !was) {
      for (const p of Object.values(state.prs).filter(autoReviews)) enqueue(p, 'review') // side by side, like a stack you start
    }
    save()
    bus.emit('health')
    return c.json(healthView())
  })

  // Post or approve: resume the review's own session and hand it your answers (note, GIF),
  // so the skill submits exactly as it would if you typed the request in the terminal.
  app.post('/prs/:id/submit', async (c) => {
    const p = pr(c.req.param('id'))
    if (p?.mine) return c.json({ error: 'you cannot review your own PR' }, 400)
    if (!p?.job?.reviewDone) return c.json({ error: 'run the review before posting it' }, 400)
    if (p.job.state === 'running' || p.job.state === 'queued')
      return c.json({ error: 'an agent run is already in progress', code: 'busy' }, 409)
    const b = (await c.req.json()) as { event?: string; note?: string; gif?: string; findings?: 'post' | 'drop' }
    if (b.event !== 'APPROVE' && b.event !== 'COMMENT')
      return c.json({ error: 'event must be APPROVE or COMMENT' }, 400)
    const note = (b.note ?? '').trim().slice(0, 4000)
    const gif = (b.gif ?? '').trim()
    if (gif && !/^https:\/\/\S+$/.test(gif)) return c.json({ error: 'GIF must be an https:// URL' }, 400)
    if (b.event === 'COMMENT' && b.findings === 'drop' && !note)
      return c.json({ error: 'nothing to post: no findings and no note' }, 400)
    const prompt =
      fill(config.agent.post, {
        event: b.event,
        note: note ? JSON.stringify(note) : '(none, leave the note out)',
        gif: b.event === 'APPROVE' ? gif || '(none, skip the GIF)' : '(not an approval, no GIF)',
      }) +
      (b.findings === 'drop'
        ? '\nThe reviewer chose to leave the crit findings out: do not post them, not even summarised. Submit only the note (and the GIF, if any); with no note, an approval goes with an empty body.'
        : '')
    const what =
      b.event === 'APPROVE' ? (b.findings === 'drop' ? 'Approve without the findings' : 'Approve') : 'Post the review'
    // which of the review's findings you kept and which you left out, when you post: how good the review was, by your
    // own hand (review-kept.jsonl in the state folder; each line a finding's first line, never its whole text)
    void ownReview(p)
      .then((r) => {
        if (!r) return
        const all = [
          ...(r.json.review_comments ?? []),
          ...Object.values(r.json.files ?? {}).flatMap((f) => f.comments ?? []),
        ]
        const head = (x: OwnComment) => (x.body ?? '').trim().split('\n')[0].slice(0, 160)
        const out = b.findings === 'drop'
        appendUsage(
          ownFile(join(STATE_DIR, 'review-kept.jsonl')),
          JSON.stringify({
            at: new Date().toISOString(),
            pr: p.id,
            event: b.event,
            kept: out ? [] : all.filter((x) => !x.resolved).map(head),
            dropped: all.filter((x) => out || x.resolved).map(head),
          }) + '\n',
          () => {},
        )
      })
      .catch(() => {})
    enqueue(p, b.event === 'APPROVE' ? 'approve' : 'post', prompt, `${what}${note ? `: ${note}` : ''}`)
    return c.json({ ok: true })
  })

  app.get('/prs/:id/findings', async (c) => {
    const p = pr(c.req.param('id'))
    const r = p && (await ownReview(p))
    if (!r) return c.json({ own: false, findings: [] })
    const one = (x: OwnComment, path?: string) => ({
      id: x.id,
      path,
      line: x.start_line ? Number(x.start_line) : undefined,
      end: x.end_line ? Number(x.end_line) : undefined,
      body: x.body ?? '',
      dropped: !!x.resolved,
    })
    return c.json({
      own: true,
      findings: [
        ...(r.json.review_comments ?? []).map((x) => one(x)),
        ...Object.entries(r.json.files ?? {}).flatMap(([path, f]) => (f.comments ?? []).map((x) => one(x, path))),
      ],
    })
  })
  app.post('/prs/:id/findings/:cid', async (c) => {
    const p = pr(c.req.param('id')),
      cid = c.req.param('cid')
    const { dropped } = await c.req.json<{ dropped?: boolean }>().catch(() => ({ dropped: undefined }))
    const r = p && (await ownReview(p))
    if (!r || typeof dropped !== 'boolean') return c.json({ error: 'no such finding' }, 404)
    const all = [
      ...(r.json.review_comments ?? []),
      ...Object.values(r.json.files ?? {}).flatMap((f) => f.comments ?? []),
    ]
    const x = all.find((y) => y.id === cid)
    if (!x) return c.json({ error: 'no such finding' }, 404)
    x.resolved = dropped
    await writeFile(r.file + '.tmp', JSON.stringify(r.json, null, 2))
    await rename(r.file + '.tmp', r.file)
    await refreshCrit()
    bus.emit('change')
    return c.json({ ok: true })
  })

  // the review's NORM findings (code that differs from a written convention) and the repo's deliberate exceptions
  app.get('/prs/:id/norms', (c) => {
    const p = pr(c.req.param('id'))
    if (!p) return c.json({ error: 'unknown PR' }, 404)
    const crit = critOfPr(p)
    return c.json({ norms: normsOf(crit?.sessionKey), exceptions: exceptionsOf(p.repo), live: !!crit?.live })
  })
  // "This is deliberate": you chose it, so the finding is answered and resolved in crit (it won't be posted), and the
  // repo remembers the exception so later reviews don't file it again
  app.post('/prs/:id/norms/:cid/deliberate', async (c) => {
    const p = pr(c.req.param('id')),
      cid = c.req.param('cid')
    const { why = '' } = await c.req.json<{ why?: string }>().catch(() => ({ why: '' }))
    const crit = p && critOfPr(p)
    const n = normsOf(crit?.sessionKey).find((x) => x.id === cid)
    if (!p || !crit?.sessionKey || !n) return c.json({ error: 'no such norm finding' }, 404)
    if (!/^c_[\w-]+$/.test(cid) || why.length > 500) return c.json({ error: 'bad request' }, 400)
    const args = [
      'comment',
      '--session',
      crit.sessionKey,
      '--reply-to',
      cid,
      ...(n.path ? ['--path', n.path] : []),
      '--resolve',
      '--author',
      'Concierge',
      deliberateNote(why),
    ]
    const err = await new Promise<Error | null>((resolve) =>
      execFile('crit', args, { cwd: crit.cwd, timeout: 15_000 }, (e) => resolve(e)),
    )
    if (err) return c.json({ error: `crit: ${err.message.split('\n').pop()}` }, 502)
    await addException(p.repo, {
      norm: n.norm,
      source: n.source,
      why: why.trim(),
      pr: p.number,
      at: new Date().toISOString(),
    })
    await refreshCrit()
    logged(p.id, `Kept on purpose: ${n.norm}`)
    return c.json({ ok: true })
  })
  app.post('/prs/:id/rerequest', async (c) => {
    const p = pr(c.req.param('id'))
    if (!p?.mine || !p.reviewers?.length) return c.json({ error: 'no reviewers to ask' }, 400)
    return rerequestReviews(p).then(
      (reviewers) => c.json({ ok: true, reviewers }),
      (e: Error) => c.json({ error: e.message }, 502),
    )
  })
  app.post('/prs/:id/run', (c) => {
    const p = pr(c.req.param('id'))
    if (!p) return c.json({ error: 'unknown PR' }, 404)
    const r = runPr(p)
    return 'error' in r ? c.json(r, 400) : c.json(r)
  })

  // several reviews as planned (the list's picks): each stack's in order, each waiting for the one below; the stacks side by side
  app.post('/review/run', async (c) => {
    const { stacks } = (await c.req.json()) as { stacks?: unknown }
    if (
      !Array.isArray(stacks) ||
      !stacks.length ||
      !stacks.every((s) => Array.isArray(s) && s.length && s.every((x) => typeof x === 'string'))
    )
      return c.json({ error: 'stacks: lists of PR ids' }, 400)
    const ps = (stacks as string[][]).map((s) => s.map((id) => pr(id)))
    const bad = (stacks as string[][]).flat().find((id) => {
      const p = pr(id)
      return !p || !config.repos[p.repo] || p.closed
    })
    if (bad) return c.json({ error: `${bad} can't be reviewed here (unknown, closed, or no local checkout)` }, 400)
    const lacks = [...new Set(ps.flat().map((p) => (p!.mine ? ('revise' as const) : ('review' as const))))].flatMap(
      (k) => missingFor(slot(k)),
    )
    if (lacks.length) return c.json({ error: missingError(lacks) }, 400)
    for (const s of ps) {
      // every PR of a stack at once: a review reads its own PR's diff, and your revises commit to side branches that Land
      // puts on in order, so none waits for the one below
      for (const p of s) enqueue(p!, p!.mine ? 'revise' : 'review')
    }
    return c.json({ ok: true })
  })

  // Your PR: resume the revise session with the explicit go-ahead to publish.
  app.post('/prs/:id/publish', async (c) => {
    const p = pr(c.req.param('id'))
    if (!p?.mine) return c.json({ error: 'publish is for your own PRs' }, 400)
    // fixes in the ledger: Concierge lands them (the stack's Publish, one push) and then has the replies posted. An agent
    // run here can't push (the gate refuses it), found the fixes not landed and asked again: Publish looped
    // and every PR of a stack: it's pushed together, by Publish, never by an agent run on one PR
    // a mark not collected yet (its run's collect missed it, or ran on a machine that was away): taken now, where it ran
    if (!pendingFor(state.fixes, p.id).length && p.job?.endedAt) {
      const m = p.job.machine && p.job.machine !== fleet.machine ? machines.get(p.job.machine) : undefined
      await collectFixes(p.repo, '', 'publish', m && { name: m.name, base: m.base }, p.mine ? [p.head] : [])
    }
    // a stack with nothing of Concierge's to land or post (no fix waits, no reply drafted, none behind): what is left is in
    // the agent's own message (replies it wrote out), so its run posts them: the stack's Publish would say "nothing to land"
    // for ever, and Publish, Go and Go again all did that same nothing
    const chainIds = (p.stack ?? []).map((x) => `${x.repo}#${x.number}`)
    const nothing =
      p.stack &&
      p.stack.length > 1 &&
      !chainIds.some(
        (id) =>
          pendingFor(state.fixes, id).length ||
          draftsFor(state.replies, id).length ||
          state.prs[id]?.behindBase ||
          (state.prs[id] && heldRebase(state.prs[id])),
      )
    if (
      !nothing &&
      ((p.stack && p.stack.length > 1) || pendingFor(state.fixes, p.id).length || draftsFor(state.replies, p.id).length)
    ) {
      const r = await publishStack(p)
      return 'error' in r ? c.json(r, 409) : c.json({ ok: true, ...r })
    }
    // any finished run of yours may be published: a follow-up (a Fix CI, a reply) that committed never sets reviewDone
    if (!p.job?.reviewDone && p.job?.state !== 'done') return c.json({ error: 'run revise before publishing' }, 400)
    if (p.job.state === 'running' || p.job.state === 'queued')
      return c.json({ error: 'an agent run is already in progress', code: 'busy' }, 409)
    // stacked on a PR that moved: you may ask for this branch to be rebased onto it first (the one rewrite you approve here)
    const { rebaseFirst } = await c.req.json<{ rebaseFirst?: boolean }>().catch(() => ({ rebaseFirst: false }))
    const first =
      rebaseFirst && p.behindBase
        ? `\n\nBefore pushing: this PR is stacked on \`${p.base}\`, which moved past this branch (the PR below was pushed or rebased). The author chose to rebase first. ` +
          `Fetch, then rebase only this PR's own commits (the ones that are not in the PR below) onto origin/${p.base}, resolve any conflict keeping the intent of both sides, ` +
          'push with --force-with-lease (CI runs the checks on the push: no typecheck, lint or test suites here). That one rewrite of this branch is approved for this push; nothing else may be rewritten. ' +
          'Do not touch the PRs above: they will show as outdated and get their own smart rebase.'
        : ''
    // the replies are Concierge's to post (once, from the ledger): the run pushes and lists them, whatever its saved prompt says
    enqueue(
      p,
      'publish',
      config.agent.publish +
        first +
        ' Never post a reply or comment yourself, whatever is said above (gh refuses it): ' +
        REPLIES_NOTE +
        MOVES_REMINDER,
      first
        ? 'Rebase onto the PR below, push the fixes and post the drafted replies'
        : 'Push the fixes and post the drafted replies',
    )
    return c.json({ ok: true })
  })
}
