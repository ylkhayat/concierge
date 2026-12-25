// The assistant's route (assistant.ts): a question in, a short answer and at most three checked intents out.
//   POST /assistant/ask { text, page: { view, target?, mode? }, model?, history? }
//     200 { ok: true, answer, intents, cost: { usd, provider, model?, tokens?: { input, output }, cached?, local? }, go?, goWhy?, looked?, capped?, dropped, truncated }
//     200 { ok: false, unavailable: true, why, message }   no account, a budget or cap spent, a model that can't be used: words, not an error
//     400 { error, code: 'invalid' }                       a body that isn't the shape
//   With ?stream=1 the answer comes as lines of JSON (application/x-ndjson): { partial } with the answer so far, as it is
//   written, then one last line { done: <the 200 body above> }.
// Read-only by construction: no tools for the model, no write route, no run started from here.
import type { Hono as App } from 'hono'
import { stream } from 'hono/streaming'
import { AssistantAsk } from '../../shared/api.ts'
import { config, userConfig } from '../config.ts'
import { codebase } from '../explain.ts'
import { graphNotes, quickAnswer } from '../codeGraph.ts'
import { ask } from '../ask.ts'
import { answer, DAY_CAP_USD, keptFor, say, type Deps, type Why } from '../assistant.ts'
import { liveSource } from '../assistantSnapshot.ts'
import { levelOf } from '../level.ts'
import { resolve } from '../modelChoice.ts'
import { available, providerFor } from '../providers.ts'
import { addSpend, overBudget, save, state } from '../store.ts'
import { realDeps as models } from './models.ts'
import { bodyOf } from './validate.ts'
import { whyNot } from '../run/orchestrator.ts'

export const realDeps: Deps = {
  advanced: () => levelOf() === 'advanced',
  route: async (pick) => {
    const auto = models.auto('small')
    // nothing signed in for the small work: said plainly, before anything is asked
    if (!pick && !available(auto.account))
      return {
        ok: false,
        why: 'signin' as Why,
        message: `${say('signin')} (${whyNot(auto.account)?.why ?? 'unavailable'})`,
      }
    // the model is left to the gateway's own default for small work unless one is picked
    if (!pick) return { ok: true, provider: providerFor('small'), auto: true }
    const r = resolve(auto, pick, await models.accounts())
    if (!r.ok) return { ok: false, why: 'model' as Why, message: r.error }
    return { ok: true, provider: r.account, ...(r.model && { model: r.model }), auto: r.auto }
  },
  source: liveSource,
  codebase: async (repo) => {
    const path = config.repos[repo]
    const data = path ? await codebase(repo, path).catch(() => undefined) : undefined
    if (!data) return undefined
    // (the shallow folders first: they are the map's boxes; 160 places at most, each with a short line of what it does)
    const places = Object.entries(data.folders)
      .filter(([p]) => p)
      .sort((a, b) => a[0].split('/').length - b[0].split('/').length || b[1].files - a[1].files)
      .slice(0, 160)
      .map(([at, f]) => ({ at, ...(f.summary && { what: f.summary.replace(/\s+/g, ' ').slice(0, 100) }) }))
    return { path, places }
  },
  graph: graphNotes,
  quick: quickAnswer,
  overBudget,
  use: () => (state.assistant ??= { usd: {}, asks: [] }),
  saved: () => save('assistant'),
  addSpend: (usd, provider, tokens) => addSpend(usd, provider as never, tokens),
  capUsd: () => {
    const c = userConfig().assistantCapUsd
    return typeof c === 'number' && c >= 0 ? c : DAY_CAP_USD
  },
  now: Date.now,
  ask,
}

export function assistantRoutes(app: App, deps: Deps = realDeps) {
  // the answers given on a repository's Codebase map, the newest first: read and walked again from the page, no model
  app.get('/assistant/kept', (c) => c.json(keptFor(deps.use(), c.req.query('repo') ?? '', deps.now())))
  app.post('/assistant/ask', async (c) => {
    const b = await bodyOf(c, AssistantAsk)
    if (!b.ok) return b.res
    const req = {
      text: b.body.text,
      page: b.body.page && {
        view: b.body.page.view ?? 'inbox',
        target: b.body.page.target,
        mode: b.body.page.mode,
        start: b.body.page.start,
        startWhy: b.body.page.startWhy,
        places: b.body.page.places,
        kept: b.body.page.kept,
      },
      model: b.body.model,
      history: b.body.history,
    }
    if (c.req.query('stream') == null) return c.json(await answer(req, deps))
    c.header('Content-Type', 'application/x-ndjson')
    return stream(c, async (s) => {
      let last = ''
      const out = await answer(req, deps, (so) => {
        if (so && so !== last) {
          last = so
          void s.write(JSON.stringify({ partial: so }) + '\n')
        }
      })
      await s.write(JSON.stringify({ done: out }) + '\n')
    })
  })
}
