// The debug routes, out of server/index.ts: mounted on the API there (same paths, same behaviour).
import { profile } from '../profile.ts'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { starts } from '../startTimes.ts'
import { askStats } from '../ask.ts'
import { setting } from '../paths.ts'
import { timers } from '../every.ts'
import type { Hono as App } from 'hono'

export function debugRoutes(app: App) {
  // the page's slow moments (src/slowUi.ts) and the parts of it that stopped (src/stopped.ts), into this machine's log, where its logs page shows them
  app.post('/debug/ui', async (c) => {
    const { lines, stopped } = await c.req
      .json<{ lines?: unknown; stopped?: unknown }>()
      .catch(() => ({ lines: [], stopped: false }))
    for (const l of (Array.isArray(lines) ? lines : []).slice(0, 20))
      if (typeof l === 'string') console.warn(`${stopped === true ? 'ui stopped' : 'slow ui'}: ${l.slice(0, 200)}`)
    return c.json({ ok: true })
  })
  // where this server's thread spends its time, for a few seconds (profile.ts): ?seconds=10
  // every repeating job of this server: how often, how long its last run took, how often it failed (every.ts)
  app.get('/debug/timers', (c) => c.json(timers()))
  // the small-model gateway (ask.ts): how many questions were asked, answered from memory, shared, started ahead, and how long they took
  app.get('/debug/ask', (c) => c.json(askStats()))
  // what the front desk decided for the last messages sent to it, and how each ended (app/frontDesk.ts), newest last
  app.get('/debug/desk', async (c) => c.json((await import('../app/frontDesk.ts')).deskLogNow()))
  // how long starts take here: the recent ones, stage by stage, and their medians per kind (startTimes.ts): ?limit=100
  app.get('/debug/starts', (c) => c.json(starts(Math.min(500, Number(c.req.query('limit')) || 100))))
  // how long this machine takes to reach the model's API: a name lookup per address family, then a connection.
  // A quick call took ~6s before its first byte on one machine and ~1.5s on another with the same CLI and prompt
  app.get('/debug/net', async (c) => {
    const { lookup } = await import('node:dns/promises'),
      { connect } = await import('node:tls')
    const host = c.req.query('host') === 'github' ? 'api.github.com' : 'api.anthropic.com'
    const time = async (f: () => Promise<unknown>) => {
      const t = performance.now()
      try {
        const r = await f()
        return { ms: Math.round(performance.now() - t), r }
      } catch (e) {
        return { ms: Math.round(performance.now() - t), error: (e as Error).message }
      }
    }
    const any = await time(() => lookup(host, { all: true })),
      v4 = await time(() => lookup(host, { family: 4 })),
      v6 = await time(() => lookup(host, { family: 6 }))
    const tls = await time(
      () =>
        new Promise((ok, fail) => {
          const s = connect(443, host, { servername: host }, () => {
            ok(s.remoteAddress)
            s.destroy()
          })
          s.on('error', fail)
          s.setTimeout(15_000, () => {
            s.destroy()
            fail(new Error('timed out'))
          })
        }),
    )
    const resolv = await readFile('/etc/resolv.conf', 'utf8').catch(() => '')
    // each name server alone: which answer, and how fast (bin/dns-order.mjs puts those first at the container's start)
    const { Resolver } = await import('node:dns/promises')
    const servers = await Promise.all(
      resolv
        .split('\n')
        .filter((l) => /^nameserver\s/.test(l))
        .map((l) => l.split(/\s+/)[1])
        .map(async (ns) => {
          const r = new Resolver({ timeout: 2000, tries: 1 })
          r.setServers([ns])
          return { ns, ...(await time(() => r.resolve4(host))) }
        }),
    )
    return c.json({
      host,
      lookup: any,
      v4,
      v6,
      tls,
      servers,
      atStart: (await readFile('/tmp/dns-order.txt', 'utf8').catch(() => '(bin/dns-order.mjs left nothing)')).trim(),
      entrypoint: (await readFile('/usr/local/bin/review-deck-entrypoint', 'utf8').catch(() => ''))
        .split('\n')
        .filter((l) => l.includes('dns-order')),
      dry: await new Promise((ok) =>
        execFile(
          process.execPath,
          [join(process.cwd(), 'bin/dns-order.mjs')],
          { env: { ...process.env, DNS_ORDER_DRY: '1' }, timeout: 10_000 },
          (e, _o, err) => ok(`${e ? `exit ${e.code} ` : ''}${err}`.trim()),
        ),
      ),
      resolv: resolv.split('\n').filter((l) => /^(nameserver|options|search)/.test(l)),
    })
  })
  app.get('/debug/profile', async (c) => {
    if (setting('DEBUG') !== '1')
      return c.json({ error: 'Profiling is off: set CONCIERGE_DEBUG=1 on this machine to allow it' }, 403)
    try {
      return c.json(await profile(Number(c.req.query('seconds') ?? 10)))
    } catch (e) {
      return c.json({ error: (e as Error).message }, 409)
    }
  })
}
