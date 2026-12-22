// Analyse stays offered after a change landed: it reads the skill as it is now, its plan takes the Change's place, and
// the landed change is kept aside (its version, its revert). Only an open pull request holds it. The model is a stand-in.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'skill-again-'))
process.env.HOME = home
const plugin = join(home, 'plugin')
mkdirSync(join(home, '.claude', 'plugins'), { recursive: true })
writeFileSync(
  join(home, '.claude', 'plugins', 'installed_plugins.json'),
  JSON.stringify({ plugins: { 'p@m': [{ installPath: plugin, version: '1.0.0' }] } }),
)
mkdirSync(join(plugin, 'skills', 'x'), { recursive: true })
writeFileSync(
  join(plugin, 'skills', 'x', 'SKILL.md'),
  '---\nname: x\ndescription: Does x.\n---\nDo x.\nRead every file in the repository before you start.\nWrite the summary.\n',
)
const { analyse, canAnalyse, checkAll, healthDetail, useAnalyseAsk } = await import('./skillHealthRun.ts')
const { healthStore } = await import('./skillHealthStore.ts')
const KEY = 'plugin:p@m/x'

test('Analyse is offered after a change landed; its plan takes the Change, the landed change is kept aside', async () => {
  await checkAll(true)
  const s = healthStore()
  const sk = s.skills[KEY]
  assert.ok(sk)
  const commit = { sha: 'abc', branch: 'concierge/skill-x', base: 'main', pr: 'https://github.com/o/r/pull/1' }
  const landed = {
    key: KEY,
    name: 'x',
    place: sk.place,
    owned: false,
    base: {},
    hunks: [],
    origin: 'model' as const,
    status: 'committed' as const,
    tokensBefore: 1,
    tokensAfter: 1,
    at: '',
    commit,
    resultHash: sk.hash,
    landed: new Date().toISOString(),
  }
  s.proposals[KEY] = landed
  assert.deepEqual((await healthDetail(KEY)).analyse, { ok: true })

  // its pull request still open (nothing on main): held, and said why
  s.proposals[KEY] = { ...landed, landed: undefined, resultHash: 'not-yet' }
  assert.equal(canAnalyse(s.proposals[KEY], sk.hash).ok, false)
  await assert.rejects(analyse(KEY), /pull request is still open/)

  s.proposals[KEY] = landed
  useAnalyseAsk(async () => ({
    out: {
      summary: 'Most of it is the reading.',
      proposals: [
        {
          title: 'Read what the change touches',
          part: 'skill',
          share: 0,
          confidence: 0.8,
          why: 'A capable model reads what it needs.',
          risk: 'none',
          edits: [{ file: 'SKILL.md', start: 6, end: 6, tag: 'cut', replacement: '' }],
        },
        {
          title: 'Insist on the summary',
          part: 'skill',
          share: 0,
          confidence: 0.9,
          why: '',
          risk: '',
          edits: [{ file: 'SKILL.md', start: 7, end: 7, tag: 'edit', replacement: 'You MUST write the summary.' }],
        },
      ],
    },
    costUsd: 0.05,
  }))
  try {
    await analyse(KEY)
  } finally {
    useAnalyseAsk()
  }
  const p = s.proposals[KEY]
  assert.equal(p.status, 'pending')
  assert.ok(p.plan, 'a plan')
  assert.ok(p.plan!.steps.some((x) => x.title === 'Read what the change touches' && x.hunks.length === 1))
  // the edit that adds MUST is not offered
  assert.ok(!p.hunks.some((h) => h.new.join('\n').includes('MUST')))
  // the landed change, kept aside: still the version it made
  assert.equal(s.superseded[KEY]?.commit?.sha, 'abc')
  const d = await healthDetail(KEY)
  assert.ok(d.landed, 'still landed')
  assert.deepEqual(d.analyse, { ok: true })
})

test('one thing asked for joins the change waiting: its step first, the other edits kept', async () => {
  const s = healthStore()
  const before = s.proposals[KEY]
  assert.equal(before.status, 'pending')
  const kept = before.hunks.map((h) => h.id)
  let prompt = ''
  useAnalyseAsk(async (q) => {
    prompt = q
    return {
      out: {
        summary: 'Shorter end.',
        proposals: [
          {
            title: 'Shorten',
            part: 'skill',
            share: 0,
            confidence: 1,
            why: '',
            risk: '',
            edits: [{ file: 'SKILL.md', start: 7, end: 7, tag: 'edit', replacement: 'Sum up.' }],
          },
        ],
      },
      costUsd: 0.02,
    }
  })
  try {
    await analyse(KEY, s, 'shorten the last line')
  } finally {
    useAnalyseAsk()
  }
  assert.match(prompt, /asks for one thing[^]*shorten the last line/)
  const p = s.proposals[KEY]
  assert.equal(p.plan!.steps[0].title, 'shorten the last line')
  assert.ok(p.hunks.some((h) => h.new.join() === 'Sum up.'))
  for (const id of kept)
    assert.ok(
      p.hunks.some((h) => h.id === id),
      id,
    )
  assert.ok(p.after)
  // no edit does it: said, and what waits is left as it was
  useAnalyseAsk(async () => ({ out: { summary: 'Nothing to cut.', proposals: [] }, costUsd: 0 }))
  try {
    await assert.rejects(analyse(KEY, s, 'shorten it more'), /No edit does that/)
  } finally {
    useAnalyseAsk()
  }
  assert.equal(s.proposals[KEY].hunks.length, p.hunks.length)
})
