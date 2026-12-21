// Where one skill's run cost goes, read from this machine's run logs:
//
//   CONCIERGE_REAL_STATE=~/.local/state/review-deck node dev/skills/profile.ts <skill> <its SKILL.md> [days] [--analyse]
//
// Prints the cost profile the Analyse pass gives the deep model. --analyse: also the deep model's pass (one paid call,
// its budget capped by CONCIERGE_SKILL_ANALYSE_BUDGET when set), its levers printed ranked; nothing is proposed or
// written. Like dogfood.ts it runs in a scratch state folder: the event logs, run logs and hosts are linked in, so the
// server's databases are never opened.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const [name, file, days] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
if (!name || !file) throw new Error('usage: node dev/skills/profile.ts <skill> <SKILL.md> [days] [--analyse]')
const real = (process.env.CONCIERGE_REAL_STATE ?? join(homedir(), '.local/state/concierge')).replace(/^~/, homedir())
const scratch = mkdtempSync(join(tmpdir(), 'skill-profile-'))
mkdirSync(join(scratch, 'concierge'))
for (const f of readdirSync(real))
  if (/^events.*\.jsonl$/.test(f) || f === 'logs' || f === 'hosts')
    symlinkSync(join(real, f), join(scratch, 'concierge', f))
process.env.XDG_STATE_HOME = scratch

// a fleet's logs and events are one copy per machine: read every copy, as the server does (under a name of its own)
const { fleet } = await import('../../server/fleet.ts')
fleet.machine ??= 'skill-profile'
const A = await import('../../server/skillAnalyse.ts')
const { profileText, budgetFor } = await import('../../server/skillCost.ts')
const files = [{ path: 'SKILL.md', text: readFileSync(file, 'utf8') }]
const p = await A.profileFor(name, files, Number(days) || 30)
if (!p) console.log(`No run used ${name}.`)
else {
  console.log(profileText(p))
  console.log(`\nAnalysis budget: $${budgetFor(p.perMonth.usd)} (deep tier)`)
}

if (process.argv.includes('--analyse')) {
  const { CONTRACTS } = await import('../../server/skillContracts.ts')
  const { guardHunks, loadTokens } = await import('../../server/skillHealth.ts')
  const { haiku } = await import('../../server/ask.ts')
  const contracts = CONTRACTS.map(
    (c) =>
      `- ${c.label}: ${c.format}${c.skillOwned ? ' (the skill must keep it: its own script writes it)' : ` (Concierge states it in ${c.stated}: a copy here may go)`}`,
  ).join('\n')
  const r = await A.analyseSkill(
    { name, label: 'its source', tokens: loadTokens(files) },
    files,
    contracts,
    '',
    (q, sc, sy, b, m) => haiku<A.ModelOut>(q, sc, sy, b, m),
    p,
  )
  const hunks = guardHunks(r.hunks)
  const levers = A.leversOf(r.out, hunks, files, p)
  const a = A.analysisOf(levers, r)
  console.log(`\n${A.summaryOf(r.out, levers, a)}\n`)
  const where = (id: string) => {
    const h = hunks.find((x) => x.id === id)
    return h ? `${h.tag} ${h.file}:${h.start}-${h.start + Math.max(0, h.old.length - 1)}` : `${id} (dropped)`
  }
  for (const l of levers)
    console.log(
      `- ${l.title} [${l.part}] ~$${l.saving.perRunUsd.toFixed(3)} a run, ~$${l.saving.monthlyUsd.toFixed(0)} a month (${l.saving.basis}: ${l.saving.how}); confidence ${l.confidence}\n  risk: ${l.risk}${l.script ? `\n  script: ${l.script}` : ''}\n  ${l.why}\n  edits: ${l.hunks.map(where).join(', ') || 'none'}`,
    )
  console.log(`\nTokens a load: ${loadTokens(files)} -> ${loadTokens(files, hunks)}`)
}
process.exit(0)
