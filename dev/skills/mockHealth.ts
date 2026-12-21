// The preview's skill health fixture (dev/preview/mock/skillHealth.json), from a real check of this machine's skills,
// with a made-up history on a few of them: several versions, one made by an approved PR, and a stale proposal.
// Nothing is written outside a scratch state folder and the fixture; nothing is approved, committed or pushed.
//
//   node --import ./server/test-env.ts dev/skills/mockHealth.ts
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const real = join(homedir(), '.local/state/concierge')
const scratch = mkdtempSync(join(tmpdir(), 'skill-mock-'))
mkdirSync(join(scratch, 'concierge'))
for (const d of ['skill-sources', 'skill-edits']) symlinkSync(join(real, d), join(scratch, 'concierge', d))
process.env.XDG_STATE_HOME = scratch

const FIXTURE = new URL('../preview/mock/skillHealth.json', import.meta.url)
const old = JSON.parse(readFileSync(FIXTURE, 'utf8')) as { view: { skills: { key: string }[] } }
const keep = new Set(old.view.skills.map((s) => s.key))
const run = await import('../../server/skillHealthRun.ts')
const { healthStore } = await import('../../server/skillHealthStore.ts')
const { checkSkill, hashOf } = await import('../../server/skillHealth.ts')
const { scoreSkill } = await import('../../server/skillScore.ts')
const { noteProposal, recordVersion } = await import('../../server/skillVersions.ts')
type Proposal = import('../../server/skillHealthStore.ts').Proposal
await run.checkAll(true)
const s = healthStore()
// the set each made-up version is checked with: every skill as read now (what is copied across, what is installed)
const allDocs = await Promise.all(
  Object.values(s.skills).map(async (x) => ({
    name: x.name,
    source: x.place,
    files: await run.readSkill(join(s.places.find((p) => p.key === x.place)!.dir, x.rel ?? x.name)),
  })),
)
const day = (n: number) => new Date(Date.UTC(2026, 11, 21 - n, 9, 30)).toISOString()
const texts: Record<string, { path: string; text: string }[]> = {}

/** A made-up past for one skill: older texts (oldest first), each scored as the rules would, then today's. */
function history(
  key: string,
  past: { text: string; at: number; commit: string; edits?: number; proposal?: Partial<Proposal> }[],
  current?: Partial<Proposal>,
) {
  const sk = s.skills[key]
  const all = allDocs.filter((d) => !d.source.startsWith('plugin:') || d.source === sk.place)
  const installed = new Set(Object.values(s.skills).map((x) => x.name))
  let list = undefined as ReturnType<typeof recordVersion>['list'] | undefined
  let prev: Proposal | undefined
  for (const v of past) {
    const rest = allDocs.find((d) => d.source === sk.place && d.name === sk.name)!.files.slice(1)
    const doc = { name: sk.name, source: sk.place, files: [{ path: 'SKILL.md', text: v.text }, ...rest] }
    const hash = run.skillHashOf(doc.files)
    const score = scoreSkill(
      doc,
      checkSkill(doc, { all: all.map((d) => (d.name === sk.name && d.source === sk.place ? doc : d)), installed }),
    )
    list = recordVersion(
      list,
      { hash, commit: v.commit, tokens: Math.round(v.text.length / 4), score, at: day(v.at) },
      prev ? [prev] : [],
    ).list
    texts[hash] = [doc.files[0]]
    if (v.proposal) {
      prev = {
        key,
        name: sk.name,
        place: sk.place,
        owned: true,
        base: {},
        hunks: [],
        origin: 'rules',
        status: 'pending',
        tokensBefore: Math.round(v.text.length / 4),
        tokensAfter: Math.round(v.text.length / 4) - 120,
        at: day(v.at - 0.5),
        skillHash: hash,
        hunks: Array.from({ length: v.edits ?? 3 }, (_, i) => ({
          id: `past:${i}`,
          file: 'SKILL.md',
          start: 10 + i * 10,
          old: ['x'],
          new: [],
          tag: 'cut' as const,
          rule: 'model',
          why: '',
        })),
        ...v.proposal,
      } as Proposal
      list = noteProposal(list, prev)
    }
  }
  const cur = readFileSync(join(s.places.find((p) => p.key === sk.place)!.dir, sk.rel ?? sk.name, 'SKILL.md'), 'utf8')
  list = recordVersion(
    list,
    {
      hash: sk.hash,
      commit: s.places.find((p) => p.key === sk.place)!.commit.slice(0, 7),
      tokens: sk.tokens,
      score: sk.score!,
      at: day(1),
    },
    prev ? [prev] : [],
  ).list
  texts[sk.hash] = [{ path: 'SKILL.md', text: cur }]
  const p = s.proposals[key]
  if (p && current) Object.assign(p, current)
  if (p) list = noteProposal(list, p)
  s.versions[key] = list
}
const textOf = (key: string) => {
  const sk = s.skills[key]
  return readFileSync(join(s.places.find((p) => p.key === sk.place)!.dir, sk.rel ?? sk.name, 'SKILL.md'), 'utf8')
}
const LOUD =
  '\n## Before you start\n\nYou MUST read the whole ticket first. NEVER skip the root cause. IMPORTANT: ALWAYS double-check your work before you answer, no exceptions.\n'

// ship-tickets: shouty at first, calmed upstream, then a change approved here as a PR, now a new pending one
{
  const key = 'ylkhayat-skills/ship-tickets'
  const cur = textOf(key)
  const para = cur.split('\n\n').find((x) => x.length > 200 && !/^(---|#)/.test(x)) ?? ''
  const v1 = cur.replace(/\n## /, `${LOUD}\n${para}\n\n## `)
  const v2 = cur.replace(/\n## /, `\n${para}\n\n## `)
  history(key, [
    {
      text: v1,
      at: 20,
      commit: 'a41c9e2',
      proposal: { status: 'pending', stale: { at: day(14), was: '' }, origin: 'rules' },
    },
    {
      text: v2,
      at: 14,
      commit: 'c07d1b8',
      proposal: {
        status: 'committed',
        origin: 'model',
        commit: {
          sha: 'e5b2a90c41',
          branch: 'concierge/skill-ship-tickets-202612090930',
          base: 'main',
          pr: 'https://github.com/ylkhayat/skills/pull/41',
          repo: 'ylkhayat/skills',
        },
        resultHash: s.skills[key].hash,
      },
    },
  ])
}
// revise: two upstream versions, its proposal pending on today's
{
  const key = 'ylkhayat-skills/revise'
  history(key, [{ text: textOf(key).replace(/\n## /, `${LOUD}\n## `), at: 9, commit: '9f3e210' }])
}
// explain-change: an Analyse made against last week's text, stale since the skill changed upstream
{
  const key = 'ylkhayat-skills/explain-change'
  const cur = textOf(key)
  const v1 = cur.replace(/\n## /, `${LOUD}\n## `)
  const at = v1.split('\n').indexOf('## Before you start') + 1
  const sk = s.skills[key]
  history(key, [{ text: v1, at: 6, commit: 'b19d4c3' }])
  const was = s.versions[key][0]
  const stale: Proposal = {
    key,
    name: sk.name,
    place: sk.place,
    owned: true,
    base: { 'SKILL.md': hashOf(v1) },
    hunks: [
      {
        id: `model:SKILL.md:${at}`,
        file: 'SKILL.md',
        start: at,
        old: LOUD.split('\n').slice(1, 4),
        new: [],
        tag: 'cut',
        rule: 'model',
        why: 'Shouted rules a model follows anyway',
      },
    ],
    origin: 'model',
    status: 'pending',
    tokensBefore: Math.round(v1.length / 4),
    tokensAfter: Math.round(v1.length / 4) - 40,
    summary: 'Cut the shouted preamble; the rest reads as a guide already.',
    costUsd: 0.21,
    skillHash: was.hash,
    stale: { at: day(1), was: was.hash },
    at: day(5),
  }
  s.proposals[key] = stale
  s.versions[key] = noteProposal(s.versions[key], stale)
}

const view = run.healthView()
view.at = '2026-12-21T10:00:00.000Z'
view.skills = view.skills.filter((k) => keep.has(k.key))
const details: Record<string, unknown> = {}
for (const k of [
  'ylkhayat-skills/ship-tickets',
  'ylkhayat-skills/simplify-stack-steps',
  'ylkhayat-skills/review-pr',
  'ylkhayat-skills/revise',
  'ylkhayat-skills/explain-change',
  'ylkhayat-skills/brief-ticket',
  'ylkhayat-skills/drive-stack',
  'ylkhayat-skills/review-exchange',
  'plugin:supabase@claude-plugins-official/supabase',
]) {
  if (!s.skills[k]) continue
  const d = await run.healthDetail(k)
  for (const v of d.versions) if (!texts[v.hash]) texts[v.hash] = [{ path: 'SKILL.md', text: textOf(k) }]
  details[k] = d
}
writeFileSync(FIXTURE, JSON.stringify({ view, details, versions: texts }) + '\n')
console.log(
  `fixture: ${view.skills.length} skills, ${Object.keys(details).length} details, ${Object.keys(texts).length} version texts`,
)
process.exit(0)
