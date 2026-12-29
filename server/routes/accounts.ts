// The accounts routes, out of server/index.ts: mounted on the API there (same paths, same behaviour).
import { reach } from '../launch.ts'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { accountToken, applyShared } from '../sharedEnv.ts'
import { routing, windowsFor, reroute, probePlan } from '../runner.ts'
import { finishSignIn, forgetRemoved, startSignIn } from '../signin.ts'
import { homeRel } from '../signinRules.ts'
import { readSecrets, saveSecrets } from '../scrub.ts'
import { accountConnections } from '../connections.ts'
import { saveConfig, userConfig } from '../config.ts'
import {
  accountOf,
  accounts,
  modelsOf,
  spawnAgent,
  loginText,
  envOf as accountEnv,
  ollamaOf,
  readCodexWindows,
  prepareHome,
  PROVIDERS,
  readOpenaiAuth,
} from '../providers.ts'
import { config, state } from '../store.ts'
import { CONFIG_DIR } from '../paths.ts'
import type { Hono as App } from 'hono'
import { onText } from '../chunks.ts'

// what these routes use that lives in index.ts
type Deps = Pick<
  typeof import('../index.ts'),
  'pinLogin' | 'loginsOf' | 'providersView' | 'loginNotice' | 'alignLater' | 'days'
>

export function accountsRoutes(app: App, { pinLogin, loginsOf, providersView, loginNotice, alignLater, days }: Deps) {
  // make `machine`'s login the account's own (it was signed in as another one on purpose): the others then sign in again
  app.post('/accounts/:id/adopt-login', async (c) => {
    const { machine } = await c.req.json<{ machine?: string }>().catch(() => ({ machine: undefined }))
    const id = c.req.param('id'),
      who = machine ? loginsOf(id)[machine] : undefined
    if (!isAccount(id) || !who) return c.json({ error: 'That machine has no login for this account' }, 400)
    pinLogin(id, who)
    return c.json({ ok: true, login: loginText(who) })
  })

  // the repositories no machine can work on now (none it is allowed on is online with its checkout), and why: the page
  const isAccount = (p: unknown): p is string => typeof p === 'string' && PROVIDERS().includes(p)
  // each account's use: its plan windows, and per day for a week its dollars, tokens and runs (Settings → Usage)
  app.get('/usage/accounts', async (c) => {
    await readCodexWindows()
    const using = new Set(routing().map((x) => x.using))
    return c.json(
      await Promise.all(
        accounts().map(async (a) => ({
          id: a.id,
          label: a.label,
          kind: a.kind,
          using: using.has(a.id),
          windows: windowsFor(a.id),
          days: days(7).map((day) => ({
            day,
            ...{ usd: 0, input: 0, output: 0, runs: 0 },
            ...state.spendBy?.[day]?.[a.id],
          })),
          ollama:
            a.kind === 'llama'
              ? await fetch(`${ollamaOf(a.id)}/api/ps`, { signal: AbortSignal.timeout(3000) })
                  .then((r) => r.json() as Promise<{ models?: { name: string; size_vram?: number; size?: number }[] }>)
                  .then(
                    (r) => ({ up: true, loaded: (r.models ?? []).map((m) => m.name) }),
                    () => ({ up: false, loaded: [] as string[] }),
                  )
              : undefined,
        })),
      ),
    )
  })
  // each account's connectors (names and status): its own folder's, read now and then so a stand-in's run knows what it lacks
  app.get('/accounts/:id/connections', async (c) => {
    const a = accounts().find((x) => x.id === c.req.param('id'))
    if (!a) return c.json({ error: 'No such account' }, 404)
    return c.json(await accountConnections(a.id, a.kind, accountEnv(a.id), c.req.query('fresh') === '1'))
  })
  app.get('/providers', async (c) => c.json(await providersView()))
  // "Does this account actually answer?": one tiny question through the same path a run takes, and what came back (its
  // words, or the error, the exit code and what it wrote to stderr), so a silent account says why
  app.post('/providers/:id/test', async (c) => {
    const id = c.req.param('id')
    if (!isAccount(id)) return c.json({ error: 'No such account' }, 404)
    if (accountOf(id).kind === 'claude') void probePlan(id) // and its plan's windows are read again: a limit you lifted shows at once
    const t0 = Date.now(),
      ac = new AbortController(),
      timer = setTimeout(() => ac.abort(), 90_000)
    const r = await new Promise<{ ok: boolean; text?: string; error?: string }>((done) => {
      let out = '',
        err = ''
      try {
        const child = spawnAgent(
          id,
          [
            '-p',
            'Reply with the single word: ok',
            '--output-format',
            'json',
            ...reach({ purpose: 'small', provider: id, tools: [] }),
            '--model',
            'haiku',
            '--max-budget-usd',
            '0.1',
          ],
          { cwd: tmpdir(), signal: ac.signal },
        )
        onText(child.stdout, (d) => {
          out += d
        })
        onText(child.stderr, (d) => {
          err = (err + d).slice(-600)
        })
        child.on('error', (e: Error) =>
          done({
            ok: false,
            error:
              (e as NodeJS.ErrnoException).code === 'ENOENT'
                ? "Its CLI isn't installed in this image: run bin/update --force"
                : ac.signal.aborted
                  ? 'No answer within 90 seconds'
                  : e.message,
          }),
        )
        child.on('close', (code: number | null) => {
          const last = out
            .trim()
            .split('\n')
            .map((l) => {
              try {
                return JSON.parse(l)
              } catch {
                return undefined
              }
            })
            .filter(Boolean)
            .at(-1) as { result?: string; is_error?: boolean } | undefined
          const text = String(last?.result ?? '').trim()
          if (code === 0 && text && !last?.is_error) done({ ok: true, text: text.slice(0, 200) })
          else
            done({
              ok: false,
              error:
                [
                  text && `It said: ${text.slice(0, 300)}`,
                  code ? `exit code ${code}` : '',
                  err.trim() && `stderr: ${err.trim().slice(-400)}`,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'It ended without an answer',
            })
        })
      } catch (e) {
        done({ ok: false, error: e instanceof Error ? e.message : String(e) })
      }
    })
    clearTimeout(timer)
    return c.json({ ...r, ms: Date.now() - t0 })
  })
  // the models an account can be told to use, for its Models picker (providers.ts modelsOf)
  app.get('/accounts/:id/models', async (c) => {
    const id = c.req.param('id')
    if (!isAccount(id)) return c.json({ error: 'No such account' }, 404)
    return c.json({ models: await modelsOf(id).catch(() => []), picked: config.providers?.models?.[id] ?? {} })
  })
  app.post('/providers', async (c) => {
    const b = (await c.req.json()) as {
      use?: Record<string, string>
      fallback?: string[]
      budgets?: Record<string, number | null>
      models?: Record<string, { large?: string; small?: string }>
      stopAt?: number
    }
    if (b.stopAt !== undefined && !(Number.isInteger(b.stopAt) && b.stopAt >= 50 && b.stopAt <= 100))
      return c.json({ error: 'Pause agents at 50% to 100% of a plan window' }, 400)
    const works = ['review', 'revise', 'exec', 'small']
    if (b.use && Object.entries(b.use).some(([w, p]) => !works.includes(w) || !isAccount(p)))
      return c.json({ error: 'Each kind of work takes one of your accounts' }, 400)
    if (b.fallback && (!Array.isArray(b.fallback) || !b.fallback.every(isAccount)))
      return c.json({ error: 'The fallback order lists accounts' }, 400)
    if (
      b.budgets &&
      Object.entries(b.budgets).some(
        ([p, v]) => !isAccount(p) || (v !== null && !(typeof v === 'number' && v >= 0 && v <= 1000)),
      )
    )
      return c.json({ error: 'A budget is $0 to $1000 a day, or none' }, 400)
    if (
      b.models &&
      Object.entries(b.models).some(
        ([p, m]) => !isAccount(p) || Object.values(m).some((v) => typeof v !== 'string' || v.length > 80),
      )
    )
      return c.json({ error: 'Model names are short strings' }, 400)
    const prev = userConfig().providers ?? {}
    const budgets: Record<string, number> = { ...prev.budgets }
    for (const [k, v] of Object.entries(b.budgets ?? {}))
      if (v == null) delete budgets[k]
      else budgets[k] = v
    const models = { ...prev.models }
    // an empty name inherits again: the key goes
    for (const [k, m] of Object.entries(b.models ?? {}))
      models[k] = Object.fromEntries(
        Object.entries({ ...models[k], ...m }).filter(([, v]) => v),
      ) as (typeof models)[string]
    saveConfig({
      providers: {
        ...prev,
        ...(b.use && { use: { ...prev.use, ...b.use } }),
        ...(b.fallback && { fallback: b.fallback }),
        ...(b.budgets && { budgets }),
        ...(b.models && { models }),
        ...(b.stopAt !== undefined && { stopAt: b.stopAt }),
      },
    })
    reroute() // decided again at once: the pause point or the order may have changed who takes what
    return c.json(await providersView())
  })
  // another account: a Claude or OpenAI one gets its own sign-in folder; a Llama one is an Ollama somewhere
  app.post('/accounts', async (c) => {
    const b = (await c.req.json()) as { label?: string; kind?: string; host?: string }
    const label = typeof b.label === 'string' ? b.label.trim().slice(0, 40) : ''
    if (!label) return c.json({ error: 'Give it a name, like Claude (personal)' }, 400)
    if (!['claude', 'openai', 'llama', 'gemini', 'opencode'].includes(b.kind ?? ''))
      return c.json({ error: 'Claude, OpenAI, Llama, Gemini or opencode' }, 400)
    const kind = b.kind as 'claude' | 'openai' | 'llama' | 'gemini' | 'opencode'
    if (kind === 'llama' && b.host && !/^https?:\/\/[\w.-]+(:\d+)?\/?$/.test(b.host))
      return c.json({ error: 'An Ollama address looks like http://host:11434' }, 400)
    const base =
      label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || kind
    let id = base
    for (let n = 2; isAccount(id); n++) id = `${base}-${n}`
    const rel = homeRel(id, kind)
    const home = rel && join(CONFIG_DIR, rel)
    if (home) await prepareHome(home, kind as 'claude' | 'openai' | 'gemini' | 'opencode')
    saveConfig({
      removedAccounts: (userConfig().removedAccounts ?? []).filter((r) => r.id !== id), // an account again
      accounts: [
        ...(userConfig().accounts ?? []),
        { id, label, kind, ...(home && { home }), ...(b.host && { host: b.host.replace(/\/$/, '') }) },
      ],
    })
    void readOpenaiAuth()
    alignLater() // a new account: which machines have it signed in
    return c.json(await providersView())
  })
  // rename an account: its name alone. Its id, its folder, its sign-in and its key stay as they are, so nothing that
  // names it (who does what, the order, a repository's account) changes
  app.post('/accounts/:id/label', async (c) => {
    const id = c.req.param('id')
    if (!isAccount(id)) return c.json({ error: 'No such account' }, 404)
    const b = await c.req.json<{ label?: unknown }>().catch(() => ({ label: undefined }))
    const label = typeof b.label === 'string' ? b.label.trim().slice(0, 40) : ''
    if (!label) return c.json({ error: 'Give it a name, like Claude (personal)' }, 400)
    if (accounts().some((a) => a.id !== id && a.label.toLowerCase() === label.toLowerCase()))
      return c.json({ error: `Another account is already called ${label}` }, 400)
    const mine = userConfig().accounts ?? [],
      a = accountOf(id)
    saveConfig({
      accounts: mine.some((x) => x.id === id)
        ? mine.map((x) => (x.id === id ? { ...x, label } : x))
        : [...mine, { id, label, kind: a.kind }], // one of the first four: only what differs is kept
    })
    return c.json(await providersView())
  })
  app.delete('/accounts/:id', async (c) => {
    const id = c.req.param('id')
    if (['claude', 'openai', 'llama'].includes(id) || !isAccount(id))
      return c.json({ error: 'Only an account you added can go' }, 400)
    const prev = userConfig().providers ?? {}
    // its work goes back to Claude; its folder (sessions, notes) stays on disk, its sign-in does not
    // its sign-in goes on every machine (each reads this from the settings), and its key with it
    const gone = accountOf(id)
    if (readSecrets().accountTokens?.[id]) keepAccountToken(id, null)
    saveConfig({
      removedAccounts: [
        ...(userConfig().removedAccounts ?? []).filter((r) => r.id !== id),
        { id, kind: gone.kind, at: new Date().toISOString() },
      ].slice(-50),
      accounts: (userConfig().accounts ?? []).filter((a) => a.id !== id),
      providers: {
        ...prev,
        use: Object.fromEntries(Object.entries(prev.use ?? {}).filter(([, p]) => p !== id)),
        fallback: (prev.fallback ?? []).filter((p) => p !== id),
      },
    })
    await forgetRemoved(userConfig().removedAccounts, PROVIDERS())
    return c.json(await providersView())
  })
  app.post('/accounts/:id/login', async (c) => {
    const a = accounts().find((x) => x.id === c.req.param('id'))
    if (!a) return c.json({ error: 'Nothing to sign in to' }, 400)
    try {
      return c.json(await startSignIn(a))
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400)
    }
  })
  // a Google account's sign-in, finished with the code Google showed
  app.post('/accounts/:id/gemini-code', async (c) => {
    const a = accounts().find((x) => x.id === c.req.param('id') && x.kind === 'gemini')
    if (!a) return c.json({ error: 'No such Google account' }, 400)
    const { code } = await c.req.json<{ code?: string }>().catch(() => ({}) as { code?: string })
    if (!code?.trim()) return c.json({ error: 'Paste the code Google showed' }, 400)
    try {
      await finishSignIn(a, code)
      return c.json(await providersView())
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400)
    }
  })

  // an added Claude account's key (claude setup-token, run in a terminal and pasted on the page: making it from here, by
  // driving that full-screen CLI, never worked reliably)
  function keepAccountToken(id: string, v: string | null) {
    const all = { ...(readSecrets().accountTokens ?? {}) }
    if (v) all[id] = { value: v, at: new Date().toISOString() }
    else delete all[id]
    // no key left: an account that ran on it everywhere goes back to each machine's own sign-in
    if (!v && accountOf(id).keyEverywhere)
      saveConfig({
        accounts: (userConfig().accounts ?? []).map((a) => (a.id === id ? { ...a, keyEverywhere: undefined } : a)),
      })
    saveSecrets({ accountTokens: all })
    applyShared(true)
    console.log(`accounts: ${accountOf(id).label}'s fallback token ${v ? 'set' : 'removed'}`)
  }
  const addedClaude = (id: string) => accounts().find((a) => a.id === id && a.kind === 'claude' && !!a.home)
  app.post('/accounts/:id/token', async (c) => {
    const id = c.req.param('id')
    if (!addedClaude(id)) return c.json({ error: 'Only a Claude account you added has its own fallback token' }, 400)
    const { value, everywhere } = (await c.req.json()) as { value?: string | null; everywhere?: boolean }
    // the key on every machine (or back to each machine's own sign-in): the account's setting, every machine follows it
    if (typeof everywhere === 'boolean') {
      if (everywhere && !accountToken(id)) return c.json({ error: 'Set its key first' }, 400)
      saveConfig({
        accounts: (userConfig().accounts ?? []).map((a) =>
          a.id === id ? { ...a, keyEverywhere: everywhere || undefined } : a,
        ),
      })
      console.log(
        `accounts: ${accountOf(id).label} ${everywhere ? 'runs on its key on every machine' : 'signs in on each machine again'}`,
      )
      alignLater()
      void loginNotice()
      return c.json(await providersView())
    }
    const v = typeof value === 'string' ? value.trim() : null
    if (v !== null && !/^sk-ant-oat[\w-]{20,}$/.test(v))
      return c.json({ error: "That isn't a claude setup-token token (it starts with sk-ant-oat)" }, 400)
    keepAccountToken(id, v)
    return c.json(await providersView())
  })
}
