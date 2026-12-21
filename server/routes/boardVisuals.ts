// The Board's visuals (server/boardVisuals.ts), each a whole HTML document the page shows in a sandboxed iframe. Mounted
// with the plans routes (app/selfCheck.ts); a standby hands the GET to the main machine (app/scopeView.ts FLEET_VIEW).
//   GET /visuals/:ref?theme=light|dark   the visual's document: a placeholder while it is made, the visual, or a failure
// Not Design's /visuals/repos… and /visuals/tokens… (routes/design.ts): a ref is 8 to 40 letters and digits, one segment.
import type { Hono as App } from 'hono'
import { documentOf, entryOf, visualHeaders } from '../boardVisuals.ts'

export const REF = /^[a-z0-9]{8,40}$/

export function boardVisualsRoutes(app: App) {
  app.get('/visuals/:ref', async (c) => {
    const ref = c.req.param('ref'),
      theme = c.req.query('theme') ?? 'dark'
    if (!REF.test(ref) || (theme !== 'light' && theme !== 'dark')) return c.json({ error: 'No such visual' }, 404)
    const e = await entryOf(ref)
    return c.body(documentOf(e, ref, theme), 200, visualHeaders(e?.state ?? 'making'))
  })
}
