// The container's name servers, the ones that answer first. With host networking it takes the host's list as it is,
// and on a machine where the first one never answers (Docker on WSL: 10.0.2.4) every lookup waited 5s for it before
// asking the next: every new connection to the model's API, GitHub, Linear, every agent's start. That one was a VPN's
// (DNS_SERVERS), with the VPN down. Each server is asked; those that answer go first (yours ahead, then the fastest);
// the others stay, last. --watch asks again every minute, so a VPN that comes back gets its server back in front.
// Run as root by the entrypoint; it changes only this container's copy of the list (Docker bind-mounts its own).
import { Resolver } from 'node:dns/promises'
import { readFileSync, writeFileSync } from 'node:fs'

// what it found and did, for /api/debug/net (the entrypoint's output isn't in the app's log)
const DRY = process.env.DNS_ORDER_DRY === '1' // only say what it would do (as /api/debug/net runs it)
const said = (line) => {
  console.error(`dns: ${line}`)
  if (DRY) return
  try {
    writeFileSync('/tmp/dns-order.txt', `${new Date().toISOString()} ${line}\n`, { mode: 0o644 })
  } catch {
    /* nowhere to say it */
  }
}
process.on('uncaughtException', (e) => {
  said(`failed: ${e.message}`)
  process.exit(0)
})

const FILE = process.env.RESOLV_FILE ?? '/etc/resolv.conf',
  NAME = 'api.anthropic.com'
// the ones you named (DNS_SERVERS: a VPN's, for names only it knows) stay first while they answer
const PREFERRED = (process.env.DNS_SERVERS ?? '').split(/\s+/).filter(Boolean)
const WATCH = process.argv.includes('--watch') // again every minute: a VPN that comes up gets its server back first

const ask = async (ns) => {
  const r = new Resolver({ timeout: 1500, tries: 1 }),
    t = performance.now()
  try {
    r.setServers([ns])
    await r.resolve4(NAME)
    return { ns, ms: Math.round(performance.now() - t) }
  } catch {
    return { ns, ms: Infinity }
  }
}
async function once() {
  const lines = readFileSync(FILE, 'utf8').split('\n')
  const servers = lines.filter((l) => /^\s*nameserver\s+\S+/.test(l)).map((l) => l.trim().split(/\s+/)[1])
  if (servers.length < 2) return WATCH || said(`one name server (${servers.join() || 'none'}): nothing to order`)
  const timed = await Promise.all(servers.map(ask))
  const found = timed.map((x) => `${x.ns} ${x.ms === Infinity ? 'no answer' : `${x.ms}ms`}`).join(', ')
  if (timed.every((x) => x.ms === Infinity))
    return WATCH || said(`no name server answered for ${NAME}; the list is left as it was (${found})`)
  // answering first: yours ahead, in your order, then the fastest; those that didn't answer last, as they were
  const rank = (x) =>
    x.ms === Infinity ? [2, servers.indexOf(x.ns)] : PREFERRED.includes(x.ns) ? [0, PREFERRED.indexOf(x.ns)] : [1, x.ms]
  const order = [...timed]
    .sort((a, b) => {
      const [p, q] = [rank(a), rank(b)]
      return p[0] - q[0] || p[1] - q[1]
    })
    .map((x) => x.ns)
  if (order.join() === servers.join()) return WATCH || said(`already in order: ${found}`)
  let i = 0
  const out = lines.map((l) => (/^\s*nameserver\s+\S+/.test(l) ? `nameserver ${order[i++]}` : l)).join('\n')
  if (DRY) return said(`would reorder: ${found}`)
  writeFileSync(FILE, out) // in place: the file is a bind mount, it can't be replaced
  said(`reordered, answering first: ${found}; now ${order.join(', ')}`)
}
await once()
if (WATCH) setInterval(() => void once().catch((e) => said(`failed: ${e.message}`)), 60_000)
