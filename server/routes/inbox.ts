// The Inbox's own routes.
//   GET  /prs/:id/held   what Publish will send from it: the fixes and the replies, of its whole stack when it is in one
//   POST /snooze         out of the Inbox until it changes, or until a time (snooze.ts); on: false brings it back
// Nothing here leaves the machine: a snooze is a record of the state.
import type { Hono as App } from 'hono'
import { SnoozeBody } from '../../shared/api.ts'
import type { HeldPr } from '../held.ts'
import { isKey, snoozeOf, stillAway, type Snooze } from '../snooze.ts'
import { bodyOf } from './validate.ts'

export type Deps = {
  /** What is held for it, bottom of the stack first; undefined: no such pull request. */
  held: (id: string) => HeldPr[] | undefined
  /** The fingerprint of its facts now; undefined: not read yet, or gone. */
  sigOf: (key: string) => string | undefined
  all: () => Record<string, Snooze>
  /** Kept, and the lists told. */
  keep: (all: Record<string, Snooze>) => void
  now?: () => number
}

export function inboxRoutes(app: App, d: Deps) {
  const now = d.now ?? Date.now
  app.get('/prs/:id/held', (c) => {
    const prs = d.held(c.req.param('id'))
    return prs ? c.json({ prs }) : c.json({ error: 'unknown PR' }, 404)
  })
  app.post('/snooze', async (c) => {
    const b = await bodyOf(c, SnoozeBody)
    if (!b.ok) return b.res
    const { key, on, until } = b.body
    if (!isKey(key)) return c.json({ error: 'key must be pr:<id>, stack:<repo>#<n> or ticket:<id>' }, 400)
    const { [key]: _was, ...rest } = d.all()
    if (!on) {
      d.keep(rest)
      return c.json({ ok: true })
    }
    const s = snoozeOf(until, d.sigOf(key), now())
    if ('error' in s) return c.json(s, 400)
    d.keep({ ...rest, [key]: s })
    return c.json({ ok: true, ...(s.until && { until: s.until }) })
  })
}

/** What is back (its time came, its facts changed) leaves the record, and the lists are told. True when any did. */
export function wake(d: Deps): boolean {
  const all = d.all(),
    left = stillAway(all, d.sigOf, (d.now ?? Date.now)())
  if (left === all) return false
  d.keep(left)
  return true
}
