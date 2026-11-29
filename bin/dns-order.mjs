// The container's name servers, the ones that answer first. With host networking it takes the host's list as it is,
// and on a machine where the first one never answers (Docker on WSL: 10.0.2.4) every lookup waited 5s for it before
// asking the next: every new connection to the model's API, GitHub, Linear, every agent's start. Each server is asked
// once; those that answer go first, fastest first; the others stay, last (a network still coming up at boot).
// Run as root by the entrypoint; it changes only this container's copy of the list (Docker bind-mounts its own).
import { Resolver } from 'node:dns/promises'
import { readFileSync, writeFileSync } from 'node:fs'

// what it found and did, for /api/debug/net (the entrypoint's output isn't in the app's log)
const DRY = process.env.DNS_ORDER_DRY === '1' // only say what it would do (as /api/debug/net runs it)
const said = (line) => { console.error(`dns: ${line}`); if (DRY) return; try { writeFileSync('/tmp/dns-order.txt', `${new Date().toISOString()} ${line}\n`, { mode: 0o644 }) } catch { /* nowhere to say it */ } }
process.on('uncaughtException', (e) => { said(`failed: ${e.message}`); process.exit(0) })

const FILE = process.env.RESOLV_FILE ?? '/etc/resolv.conf', NAME = 'api.anthropic.com'
const text = readFileSync(FILE, 'utf8'), lines = text.split('\n')
const servers = lines.filter((l) => /^\s*nameserver\s+\S+/.test(l)).map((l) => l.trim().split(/\s+/)[1])
if (servers.length < 2) { said(`one name server (${servers.join() || 'none'}): nothing to order`); process.exit(0) }

const ask = async (ns) => {
  const r = new Resolver({ timeout: 1500, tries: 1 }), t = performance.now()
  try { r.setServers([ns]); await r.resolve4(NAME); return { ns, ms: Math.round(performance.now() - t) } } catch { return { ns, ms: Infinity } }
}
const timed = await Promise.all(servers.map(ask))
const found = timed.map((x) => `${x.ns} ${x.ms === Infinity ? 'no answer' : `${x.ms}ms`}`).join(', ')
if (timed.every((x) => x.ms === Infinity)) { said(`no name server answered for ${NAME}; the list is left as it was (${found})`); process.exit(0) }
const order = [...timed].sort((a, b) => a.ms - b.ms).map((x) => x.ns)
if (order.join() === servers.join()) { said(`already in order: ${found}`); process.exit(0) }
let i = 0
const out = lines.map((l) => (/^\s*nameserver\s+\S+/.test(l) ? `nameserver ${order[i++]}` : l)).join('\n')
if (DRY) { said(`would reorder: ${found}`); process.exit(0) }
writeFileSync(FILE, out) // in place: the file is a bind mount, it can't be replaced
said(`reordered, answering first: ${found}; now ${readFileSync(FILE, 'utf8').split('\n').filter((l) => l.startsWith('nameserver')).map((l) => l.slice(11)).join(', ')}`)
