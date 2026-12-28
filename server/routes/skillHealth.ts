// The skill health routes (Settings → Skills): the findings per skill, its pending proposal, and the actions on it.
// Nothing is committed, patched, relinked or told until the page sends the action; the ones that leave this machine or
// touch your files (relink, tidy, tell the author) also need `confirm`.
import type { Hono as App } from 'hono'
import { fetchSourcesNow, installSourceSkills, skillSources, sourceSlug } from '../setup.ts'
import {
  analyse,
  approve,
  checkAll,
  checkForUpdates,
  homesFor,
  mayWish,
  moveInto,
  nameSource,
  decide,
  fork,
  healthDetail,
  healthView,
  reject,
  revert,
  versionOf,
  settleCopies,
  tellAuthor,
  undoStep,
  whenChecked,
  whenHealthChanges,
} from '../skillHealthRun.ts'
import { autoAnalyse, autoBudget, autoState, readyPlans } from '../skillAuto.ts'
import { stale } from '../live.ts'
import { readSkillNote, skillNews } from '../skillNews.ts'
import { evaluate, whenEvalsChange } from '../skillEvalRun.ts'
import { healthStore } from '../skillHealthStore.ts'
import { draftAll, draftProposal, reviewSet, setsView, whenSetsChange } from '../skillSetRun.ts'
import { allowHeld, removeOverride, restoreSkill, useDefaultInstead } from '../skillOverride.ts'

/** Try a pending change on the skill's past runs, when it has an edit to try. */
const testChange = async (key: string) => {
  const p = healthStore().proposals[key]
  if (!p || p.status !== 'pending' || !p.hunks.some((h) => h.tag !== 'keep' && h.decision !== 'reject')) return
  await evaluate(key)
}

type Body = {
  key?: string
  id?: string
  ids?: string[]
  decision?: 'accept' | 'reject'
  how?: 'pr' | 'override' // (a write to a skill repository is a pull request: anything else is read as one)
  name?: string
  action?: string
  confirm?: boolean
  force?: boolean
  to?: string
  url?: string
  wish?: string
}

export function skillHealthRoutes(app: App) {
  whenHealthChanges(() => {
    stale('/skills/health') // the page reads it again (live.ts)
    stale('/skills/ready')
  })
  whenEvalsChange(() => stale('/skills/health')) // a test's progress and its verdict
  // a source's skills read as one set (skillSet.ts): the review runs in the background, a proposal starts as a change
  whenSetsChange(() => stale('/skills/sets'))
  app.get('/skills/sets', (c) => c.json({ sets: setsView() }))
  // after every check: the costliest skills of yours analysed on their own, within the month's budget (skillAuto.ts)
  whenChecked(() => void autoAnalyse().catch((e: Error) => console.warn('skill auto-analyse:', e.message)))
  // the Inbox's line per skill whose plan is ready, and what Analyse spent on its own this month
  app.get('/skills/ready', (c) =>
    c.json({ plans: readyPlans(), news: skillNews(), budget: { usd: autoBudget(), spentUsd: autoState().spentUsd } }),
  )
  app.post('/skills/news/read', async (c) => {
    readSkillNote(String((await c.req.json<{ id?: string }>().catch(() => ({}) as { id?: string })).id))
    return c.json({ ok: true })
  })
  // checked once shortly after the start (then after every fetch, setup.ts), so the page opens with findings
  setTimeout(() => void checkAll(), 30_000).unref()
  app.get('/skills/health', (c) => c.json(healthView()))
  app.get('/skills/health/skill', async (c) => {
    try {
      return c.json(await healthDetail(String(c.req.query('key'))))
    } catch (e) {
      return c.json({ error: (e as Error).message }, 404)
    }
  })
  app.get('/skills/health/version', (c) => {
    try {
      return c.json(versionOf(String(c.req.query('key')), String(c.req.query('hash'))))
    } catch (e) {
      return c.json({ error: (e as Error).message }, 404)
    }
  })
  const act = (path: string, f: (b: Body) => Promise<unknown> | unknown) =>
    app.post(path, async (c) => {
      const b = await c.req.json<Body>().catch(() => ({}) as Body)
      try {
        return c.json({ ok: true, result: (await f(b)) ?? null, view: healthView() })
      } catch (e) {
        return c.json({ error: (e as Error).message }, 400)
      }
    })
  act('/skills/health/check', (b) => checkAll(!!b.force))
  act('/skills/health/name', (b) => nameSource(String(b.url), String(b.name ?? '')))
  app.get('/skills/health/homes', (c) => c.json(homesFor(String(c.req.query('name')))))
  act('/skills/health/move', (b) => moveInto(String(b.key), String(b.url ?? '')))
  // Check for updates: the sources fetched now and checked (with `key`, that source alone: the chat box's "sync it now" on a
  // source selected); in the background, the page reads `update` as it goes
  act('/skills/health/update', (b) => {
    const only = b.key ? String(b.key) : undefined
    if (only && !skillSources().some((u) => sourceSlug(u) === only)) throw new Error('That source is not in your list')
    void checkForUpdates(() => fetchSourcesNow(only)).catch(() => {})
  })
  act('/skills/health/analyse', (b) => {
    // a minute or two: in the background, the page reads `analysing` and the proposal once it is in
    if (b.wish) mayWish(String(b.key))
    // `wish`: the owner's words for this one skill, from the chat box
    // then its change is tried on the skill's own past runs (skillEvalRun.ts), when it has edits and runs to replay.
    // Only an analysis you started is tested by itself: the automatic pass (skillAuto.ts) keeps to its own budget
    void analyse(
      String(b.key),
      undefined,
      String(b.wish ?? '')
        .trim()
        .slice(0, 2000),
    )
      .then(() => testChange(String(b.key)))
      .catch(() => {})
  })
  act('/skills/set/review', (b) => {
    void reviewSet(String(b.key)).catch(() => {})
  })
  act('/skills/set/draft', (b) => draftProposal(String(b.key), String(b.id)))
  act('/skills/set/draft-all', (b) => draftAll(String(b.key)))
  // Test now: the pending change replayed on past runs (after an automatic analysis, or once you took other edits)
  act('/skills/health/test', (b) => {
    void testChange(String(b.key)).catch(() => {})
  })
  act('/skills/health/hunk', (b) =>
    decide(
      String(b.key),
      Array.isArray(b.ids) ? b.ids.map(String) : String(b.id),
      b.decision === 'reject' ? 'reject' : 'accept',
    ),
  )
  act('/skills/health/approve', (b) => {
    const how = b.how === 'override' ? 'override' : 'pr'
    if (how !== 'override' && b.confirm !== true)
      throw new Error('Confirm first: this opens a pull request on the source')
    return approve(String(b.key), how, undefined, b.force === true)
  })
  act('/skills/health/reject', (b) => reject(String(b.key)))
  // a plan's step that applied itself (the start prompt's trim): what it took out goes back
  act('/skills/health/undo', (b) => undoStep(String(b.key), String(b.id)))
  act('/skills/health/revert', (b) => revert(String(b.key)))
  act('/skills/health/unpatch', (b) => removeOverride(String(b.name)))
  act('/skills/health/fork', (b) => {
    if (b.confirm !== true) throw new Error('Confirm first: this opens a pull request on a source of yours')
    return fork(String(b.key), b.to)
  })
  act('/skills/health/tell', (b) => {
    if (b.confirm !== true) throw new Error('Confirm first: this opens an issue on the author’s repository')
    return tellAuthor(String(b.key))
  })
  act('/skills/health/hold', async (b) => {
    if (b.action === 'allow') return allowHeld(String(b.name))
    const h = healthView().held.find((x) => x.name === b.name)
    if (h?.shadowed) throw new Error(`Removing it would change nothing that runs: ${h.shadowed} is read first`)
    return useDefaultInstead(String(b.name))
  })
  act('/skills/health/restore', (b) =>
    restoreSkill(String(b.name), () => installSourceSkills().catch(() => checkAll())),
  )
  act('/skills/health/copies', (b) => {
    if (b.confirm !== true) throw new Error('Confirm first: this changes files outside Concierge')
    return settleCopies(String(b.name), b.action === 'tidy' ? 'tidy' : 'settle')
  })
}
