// A command checked before its references were read with it: the next check keeps its version and its pending analysis,
// without the "missing" findings and steps that only came from not reading them.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

process.env.HOME = mkdtempSync(join(tmpdir(), 'rd-reread-home-'))
const { config } = await import('./config.ts')
const { sourceSkills } = await import('./setup.ts')
const { checkAll, skillHashOf } = await import('./skillHealthRun.ts')
const { healthStore } = await import('./skillHealthStore.ts')

test('the same version goes on, its plan without the steps about files that are there', async () => {
  const repo = mkdtempSync(join(tmpdir(), 'rd-reread-'))
  const text = '---\nname: work\ndescription: Works.\n---\nRead `references/mono.md` first.\n'
  mkdirSync(join(repo, 'commands', 'references'), { recursive: true })
  writeFileSync(join(repo, 'commands', 'work.md'), text)
  writeFileSync(join(repo, 'commands', 'references', 'mono.md'), 'the profile\n')
  const git = (...a: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a])
  git('init', '-q')
  git('add', '-A')
  git('commit', '-qm', 'x')
  config.skillSources = [repo]
  healthStore().owned[repo] = { owned: true, at: Date.now() }
  await sourceSkills()
  await checkAll(true)
  const s = healthStore()
  const sk = Object.values(s.skills).find((x) => x.name === 'work')!
  assert.deepEqual(sk.files, ['work.md', 'references/mono.md'])
  assert.ok(!sk.findings.some((f) => f.rule === 'missing-ref'))

  // as a check before this one left it: read alone, a plan waiting with a step about the "missing" file
  const alone = skillHashOf([{ path: 'work.md', text }])
  const v = s.versions[sk.key].at(-1)!
  v.hash = alone
  s.cache = {}
  const step = (id: string, kind: 'edit' | 'finding', title: string, hunks: string[]) => ({
    id,
    kind,
    title,
    hunks,
    confidence: 1,
  })
  s.proposals[sk.key] = {
    key: sk.key,
    name: 'work',
    place: sk.place,
    owned: true,
    base: {},
    hunks: [],
    origin: 'model',
    status: 'pending',
    tokensBefore: 1,
    tokensAfter: 1,
    skillHash: alone,
    at: new Date().toISOString(),
    plan: {
      monthlyUsd: 0,
      weakest: [],
      ownShare: 0,
      steps: [
        step('a', 'edit', 'Shorter', ['h']),
        step('b', 'finding', 'Add references/mono.md to the skill, or drop the reference.', []),
      ],
    },
  }
  await checkAll()
  const now = s.skills[sk.key]
  assert.equal(s.versions[sk.key].length, 1)
  assert.equal(s.versions[sk.key][0].hash, now.hash)
  const p = s.proposals[sk.key]
  assert.equal(p.stale, undefined)
  assert.equal(p.skillHash, now.hash)
  assert.deepEqual(
    p.plan!.steps.map((x) => x.id),
    ['a'],
  )
})
