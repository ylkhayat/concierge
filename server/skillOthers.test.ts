// A skill that isn't yours is used as its author has it: never analysed, scored or given a change. What it would break
// here when it comes in is still looked for, and a source of yours keeps its checks.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'rd-others-'))
const TEXT =
  '---\nname: NAME\ndescription: Does it.\n---\nDo it.\n\nRead every file in the repository before you start.\n\nWrite the summary.\n'
const sourceOf = (name: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'rd-others-src-'))
  mkdirSync(join(dir, 'skills', name), { recursive: true })
  writeFileSync(join(dir, 'skills', name, 'SKILL.md'), TEXT.replace('NAME', name))
  const git = (...a: string[]) =>
    execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'pipe' })
  git('init', '-q', '-b', 'main')
  git('add', '-A')
  git('commit', '-qm', 'one')
  return dir
}
const OURS = sourceOf('ours'),
  THEIRS = sourceOf('theirs')

const { config } = await import('./config.ts')
config.skillSources = [OURS, THEIRS]
const { analyse, checkAll, healthDetail, healthView, mayWish, useAnalyseAsk } = await import('./skillHealthRun.ts')
const { healthStore, NOT_YOURS } = await import('./skillHealthStore.ts')
const { reviewSet } = await import('./skillSetRun.ts')
const { improveSkill, isYours } = await import('./skills.ts')
healthStore().owned[OURS] = { owned: true, at: Date.now() }
healthStore().owned[THEIRS] = { owned: false, at: Date.now() }
await (await import('./setup.ts')).fetchSourcesNow()
await checkAll(true)
const keyOf = (name: string) => Object.values(healthStore().skills).find((x) => x.name === name)!.key

test('the check scores yours and proposes for it; someone else’s has no score, no finding, no change', () => {
  const s = healthStore(),
    ours = s.skills[keyOf('ours')],
    theirs = s.skills[keyOf('theirs')]
  assert.ok(ours.score)
  assert.ok(ours.findings.length)
  assert.equal(theirs.score, undefined)
  assert.deepEqual(theirs.findings, [])
  assert.equal(s.proposals[theirs.key], undefined)
  assert.equal(s.versions[theirs.key].length, 1) // its versions are still kept
  assert.equal(s.versions[theirs.key][0].overall, undefined)
  const rows = new Map(healthView().skills.map((r) => [r.name, r.yours]))
  assert.equal(rows.get('ours'), true)
  assert.equal(rows.get('theirs'), false)
})

test('no model reads it, whichever way it is asked', async () => {
  let asked = 0
  useAnalyseAsk(async () => {
    asked++
    throw new Error('asked')
  })
  const key = keyOf('theirs')
  const why = { message: NOT_YOURS }
  await assert.rejects(async () => analyse(key), why)
  assert.throws(() => mayWish(key), why)
  await assert.rejects(reviewSet(healthStore().skills[key].place), why)
  await assert.rejects(improveSkill('theirs', 30), why)
  assert.equal(asked, 0)
  assert.deepEqual((await healthDetail(key)).analyse, { ok: false, why: NOT_YOURS })
  assert.equal((await healthDetail(keyOf('ours'))).analyse.ok, true)
  assert.equal(isYours('theirs'), false)
  assert.equal(isYours('someone:skill'), false)
  useAnalyseAsk()
})

test('a change that waited on it from before goes at the next check; one of yours stays', async () => {
  const s = healthStore(),
    key = keyOf('theirs'),
    mine = s.proposals[keyOf('ours')]
  const was: (typeof s.proposals)[string] = {
    ...structuredClone(mine ?? ({} as never)),
    key,
    name: 'theirs',
    place: s.skills[key].place,
    owned: false,
    base: {},
    hunks: [],
    origin: 'rules',
    status: 'pending',
    tokensBefore: 1,
    tokensAfter: 1,
    at: '',
  }
  s.proposals[key] = was
  await checkAll(true)
  assert.equal(s.proposals[key], undefined)
  assert.equal(!!s.proposals[keyOf('ours')], !!mine)
  // an analysis that was paid for is never thrown away: GitHub may only have said for a while that it isn't yours
  s.proposals[key] = { ...was, origin: 'model' }
  await checkAll(true)
  assert.ok(s.proposals[key])
})
