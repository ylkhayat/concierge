// The Run records' part of the API, and their upkeep: what the server's end left open is closed as it starts, and what
// the state learns of a run after it ended is put on its record (run/records.ts writes them).
import { every } from '../every.ts'
import { fleet } from '../fleet.ts'
import { endLoose, keepRuns, looseRecords, refreshRuns } from '../run/records.ts'
import { state } from '../store.ts'
import { askNow, goOn, onward } from '../run/onward.ts'
import { bodyOf } from '../routes/validate.ts'
import { AskBody } from '../../shared/api.ts'
import { AFTER_NOTE, REPLY_NOTE } from './answers.ts'
import { driverFor, isLive, liveFor } from './drivers.ts'
import { execBoard } from './ticketBoard.ts'
import { app } from './works.ts'

/** What this part does when the server starts (server/index.ts calls each part's, in order). */
export function startRuns() {
  keepRuns((id) => execBoard.tickets.find((t) => t.id === id)?.title)
  if (fleet.mayWrite()) for (const r of looseRecords()) endLoose(r.id)
  every('run records', refreshRuns, 60_000)
  // one run, whole: what its line on the Agents page opens (app/ticketBoard.ts GET /agents/history lists them)
  app.get('/runs/:id', (c) => {
    const r = state.runs?.[c.req.param('id')]
    if (!r) return c.json({ error: 'That run is no longer kept' }, 404)
    const on = onward(r)
    return c.json({ ...r, ...(on && { on }) })
  })
  // go on with it: in its conversation, or with a new agent told what it left (run/onward.ts)
  app.post('/runs/:id/continue', (c) => {
    const r = state.runs?.[c.req.param('id')]
    if (!r) return c.json({ error: 'That run is no longer kept' }, 404)
    // (one agent per piece of work: its pull request's, or its ticket's, may be the one at work)
    const d = r.key ? (liveFor(r.key) ?? driverFor(r.key)) : undefined
    if (d && isLive(d)) return c.json({ error: 'An agent is at work on this already.' }, 409)
    const went = goOn(r, { pr: REPLY_NOTE, exec: AFTER_NOTE })
    return 'error' in went ? c.json(went, 409) : c.json(went)
  })
  // a run gone silent is asked what it is doing; what it says to that is on its line (GET /running)
  app.post('/running/ask', async (c) => {
    const b = await bodyOf(c, AskBody)
    if (!b.ok) return b.res
    const no = askNow(b.body.key)
    return no ? c.json(no, 409) : c.json({ ok: true })
  })
}
