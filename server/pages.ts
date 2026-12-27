// The built pages (dist), served by the API's own server: the hashed files under /assets, then index.html for any
// address, since the page itself reads where it is.
import { serveStatic } from '@hono/node-server/serve-static'
import type { Hono } from 'hono'

export function servePages(root: Hono, dist: string) {
  // hashed file names: a browser keeps them for good and only index.html is asked for again
  root.use('/assets/*', async (c, next) => {
    await next()
    if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable')
  })
  root.use('/*', serveStatic({ root: dist }))
  // a file of an older build is gone after an update, and a tab still open on that build asks for it: said as missing,
  // never answered with the page (read as a script it fails, and the browser kept it under that name for a year)
  root.all('/assets/*', (c) => c.text('Not in this build', 404, { 'Cache-Control': 'no-store' }))
  root.get('/*', serveStatic({ path: `${dist}/index.html` }))
}
