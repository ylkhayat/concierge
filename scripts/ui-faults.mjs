// pnpm ui:faults [host] [--json]: the layout faults the app found in itself in the browser it is really used in
// (src/next/audit/live.ts; kept by the server, GET /api/ui/faults). `host`: where a Concierge answers
// (default http://localhost:4747, or CONCIERGE_PORT; a name with no scheme gets http://). One line a fault, the newest first:
//   rule  where the app was  @window zoom  the parts at fault with their boxes (x,y w×h)  how often, when, which build
// Nothing in a line is a word of the page: it is safe to paste anywhere.
const args = process.argv.slice(2)
const json = args.includes('--json')
const named = args.find((a) => !a.startsWith('--')) ?? `http://localhost:${process.env.CONCIERGE_PORT ?? 4747}`
const host = (/^https?:\/\//.test(named) ? named : `http://${named}`).replace(/\/+$/, '')
const r = await fetch(`${host}/api/ui/faults`).catch((e) => e)
if (!(r instanceof Response) || !r.ok) {
  console.error(
    `no faults read from ${host}: ${r instanceof Response ? `it answered ${r.status}` : (r?.cause?.code ?? r?.message)}`,
  )
  process.exit(1)
}
const { faults = [] } = await r.json()
if (json) console.log(JSON.stringify(faults, null, 2))
else if (!faults.length) console.log(`${host}: no layout fault seen`)
else {
  const ago = (iso) => {
    const m = Math.round((Date.now() - Date.parse(iso)) / 60_000)
    return m < 60 ? `${m}m ago` : m < 2880 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`
  }
  for (const f of faults)
    console.log(
      `${f.rule.padEnd(8)} ${f.state}  @${f.win.join('x')} zoom ${f.zoom} dpr ${f.dpr}${f.px === undefined ? '' : `  ${f.px}px`}\n` +
        f.parts.map((p) => `           ${p.sel}  ${p.box[0]},${p.box[1]} ${p.box[2]}×${p.box[3]}`).join('\n') +
        `\n           seen ${f.count}×, last ${ago(f.last)}, build ${f.build || '?'}, the look took ${f.ms}ms`,
    )
  console.log(`${faults.length} fault${faults.length === 1 ? '' : 's'} on ${host}`)
}
