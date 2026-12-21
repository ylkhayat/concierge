// Run skill health on this machine's real skills, outside the server: every place checked, the proposals left
// PENDING (nothing approved, committed, pushed or relinked). With --analyse <name,...|owned>, the model pass too.
//
//   CONCIERGE_REAL_STATE=~/.local/state/concierge node dev/skills/dogfood.ts [--analyse owned] [--write]
//
// It runs in a scratch state folder (the server's state.db is never opened): the skill sources and the writable clones
// are linked in from the real one, and with --write the result (store.json) is copied back into
// <real state>/skill-health, its paths pointed at the real folders, for the page to open with.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync, existsSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const real = (process.env.CONCIERGE_REAL_STATE ?? join(homedir(), '.local/state/concierge')).replace(/^~/, homedir())
const scratch = mkdtempSync(join(tmpdir(), 'skill-dogfood-'))
mkdirSync(join(scratch, 'concierge'))
for (const d of ['skill-sources', 'skill-edits']) symlinkSync(join(real, d), join(scratch, 'concierge', d))
if (existsSync(join(real, 'skill-health', 'store.json'))) {
  mkdirSync(join(scratch, 'concierge', 'skill-health'))
  cpSync(join(real, 'skill-health', 'store.json'), join(scratch, 'concierge', 'skill-health', 'store.json'))
}
process.env.XDG_STATE_HOME = scratch

const args = process.argv.slice(2)
const want = args.includes('--analyse') ? args[args.indexOf('--analyse') + 1] : undefined
const run = await import('../../server/skillHealthRun.ts')
const { healthStore, saveHealth } = await import('../../server/skillHealthStore.ts')
await run.checkAll(true)
const s = healthStore()
if (want) {
  const keys = Object.values(s.skills)
    .filter((k) => {
      const p = s.places.find((x) => x.key === k.place)
      return want === 'owned' ? p?.owned : want.split(',').includes(k.name)
    })
    .filter((k) => k.findings.length)
    .map((k) => k.key)
  // a few at once: each is one Sonnet call
  for (let i = 0; i < keys.length; i += 4)
    await Promise.all(
      keys.slice(i, i + 4).map((k) =>
        run.analyse(k).then(
          () => console.log(`analysed ${k}: $${s.proposals[k]?.costUsd?.toFixed(2)}`),
          (e: Error) => console.log(`analyse ${k} failed: ${e.message}`),
        ),
      ),
    )
  saveHealth()
}

// the report
const v = run.healthView()
const sev = (n: { high: number; medium: number; low: number }) => `${n.high}h ${n.medium}m ${n.low}l`
for (const p of v.places) {
  const rows = v.skills.filter((k) => k.place === p.key)
  const all = rows.reduce(
    (a, k) => ({ high: a.high + k.counts.high, medium: a.medium + k.counts.medium, low: a.low + k.counts.low }),
    { high: 0, medium: 0, low: 0 },
  )
  console.log(`\n## ${p.label} (${p.kind}${p.owned ? ', owned' : ''}, ${p.commit}): ${rows.length} skills, ${sev(all)}`)
  if (p.kind === 'plugin' && !args.includes('--all')) continue
  for (const k of rows)
    console.log(
      `  ${k.name.padEnd(26)} ${sev(k.counts).padEnd(12)} ${String(k.tokens).padStart(6)} tok${k.proposal ? `  proposal ${k.proposal.origin} ${k.proposal.status}: ${k.proposal.edits} edits, ${k.proposal.tokensBefore} -> ${k.proposal.tokensAfter}` : ''}`,
    )
}
const props = Object.values(s.proposals).filter((p) => p.status === 'pending')
const before = props.reduce((n, p) => n + p.tokensBefore, 0),
  after = props.reduce((n, p) => n + p.tokensAfter, 0)
console.log(`\nPending proposals: ${props.length}; tokens ${before} -> ${after} if all were approved`)
const byRule = new Map<string, number>()
for (const k of Object.values(s.skills))
  for (const f of k.findings)
    byRule.set(
      `${s.places.find((p) => p.key === k.place)?.kind}:${f.rule}`,
      (byRule.get(`${s.places.find((p) => p.key === k.place)?.kind}:${f.rule}`) ?? 0) + 1,
    )
console.log('\nFindings by place kind and rule:', Object.fromEntries([...byRule].sort()))
console.log('\nHigh findings:')
for (const k of Object.values(s.skills))
  for (const f of k.findings.filter((x) => x.severity === 'high'))
    console.log(`  ${k.key} ${f.file}:${f.lines.join('-')} ${f.rule}: ${f.why.split('. ')[0]}`)
if (args.includes('--rule'))
  for (const k of Object.values(s.skills))
    for (const f of k.findings.filter((x) => x.rule === args[args.indexOf('--rule') + 1]))
      console.log(`  ${k.key} ${f.file}:${f.lines.join('-')} ${f.why}`)
console.log('\nDiverged copies:')
for (const c of v.copies)
  console.log(`  ${c.name}: newest in ${c.newest.where}; stale: ${c.stale.map((x) => x.where).join(', ')}`)
console.log(`\nHeld: ${v.held.map((h) => h.name).join(', ') || 'none'}`)

if (args.includes('--write')) {
  const text = readFileSync(join(scratch, 'concierge', 'skill-health', 'store.json'), 'utf8').replaceAll(
    join(scratch, 'concierge'),
    real,
  )
  mkdirSync(join(real, 'skill-health'), { recursive: true })
  writeFileSync(join(real, 'skill-health', 'store.json'), text)
  console.log(`\nWritten: ${join(real, 'skill-health', 'store.json')}`)
}
process.exit(0)
