// The skill health routes (Settings → Skills): the findings per skill, its pending proposal, and the actions on it.
// Nothing is committed, patched, relinked or told until the page sends the action; the ones that leave this machine or
// touch your files (relink, tidy, tell the author) also need `confirm`.
import type { Hono as App } from 'hono'
import { mustChange } from '../roles.ts'
import { fetchSourcesNow, installSourceSkills, skillSources, sourceSlug } from '../setup.ts'
import {
  analyse,
  approve,
  checkAll,
  checkForUpdates,
  homesFor,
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
  whenHealthChanges,
} from '../skillHealthRun.ts'
import { stale } from '../live.ts'
import { allowHeld, removeOverride, restoreSkill, useDefaultInstead } from '../skillOverride.ts'

type Body = {
  key?: string
  id?: string
  ids?: string[]
  decision?: 'accept' | 'reject'
  how?: 'push' | 'pr' | 'override'
  name?: string
  action?: string
  confirm?: boolean
  force?: boolean
  to?: string
  url?: string
}

export function skillHealthRoutes(app: App) {
  whenHealthChanges(() => stale('/skills/health')) // the page reads it again (live.ts)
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
        mustChange('skillSources')
        return c.json({ ok: true, result: (await f(b)) ?? null, view: healthView() })
      } catch (e) {
        return c.json({ error: (e as Error).message }, 400)
      }
    })
  act('/skills/health/check', (b) => checkAll(!!b.force))
  act('/skills/health/name', (b) => nameSource(String(b.url), String(b.name ?? '')))
  app.get('/skills/health/homes', (c) => c.json(homesFor(String(c.req.query('name')))))
  act('/skills/health/move', (b) => moveInto(String(b.key), String(b.url ?? ''), b.how === 'push' ? 'push' : 'pr'))
  // Check for updates: the sources fetched now and checked (with `key`, that source alone: the chat box's "sync it now" on a
  // source selected); in the background, the page reads `update` as it goes
  act('/skills/health/update', (b) => {
    const only = b.key ? String(b.key) : undefined
    if (only && !skillSources().some((u) => sourceSlug(u) === only)) throw new Error('That source is not in your list')
    void checkForUpdates(() => fetchSourcesNow(only)).catch(() => {})
  })
  act('/skills/health/analyse', (b) => {
    // a minute or two: in the background, the page reads `analysing` and the proposal once it is in
    void analyse(String(b.key)).catch(() => {})
  })
  act('/skills/health/hunk', (b) =>
    decide(
      String(b.key),
      Array.isArray(b.ids) ? b.ids.map(String) : String(b.id),
      b.decision === 'reject' ? 'reject' : 'accept',
    ),
  )
  act('/skills/health/approve', (b) => {
    const how = b.how === 'pr' ? 'pr' : b.how === 'override' ? 'override' : 'push'
    if (how !== 'override' && b.confirm !== true) throw new Error('Confirm first: this pushes a branch to the remote')
    return approve(String(b.key), how)
  })
  act('/skills/health/reject', (b) => reject(String(b.key)))
  act('/skills/health/revert', (b) => revert(String(b.key)))
  act('/skills/health/unpatch', (b) => removeOverride(String(b.name)))
  act('/skills/health/fork', (b) => {
    if (b.confirm !== true) throw new Error('Confirm first: this pushes a branch to a source of yours')
    return fork(String(b.key), b.how === 'push' ? 'push' : 'pr', b.to)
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
    return settleCopies(String(b.name), b.action === 'tidy' ? 'tidy' : 'relink')
  })
}
