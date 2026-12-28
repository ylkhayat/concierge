// The Run records' part of the API, and their upkeep: what the server's end left open is closed as it starts, and what
// the state learns of a run after it ended is put on its record (run/records.ts writes them).
import { every } from '../every.ts'
import { fleet } from '../fleet.ts'
import { endLoose, keepRuns, looseRecords, refreshRuns } from '../run/records.ts'
import { state } from '../store.ts'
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
    return r ? c.json(r) : c.json({ error: 'That run is no longer kept' }, 404)
  })
}
