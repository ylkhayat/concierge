// A source that is not yours is used a week behind (skillWait.ts), by when a version was first seen here and never by the
// date its commit carries; a version its authors took back is never used. Real git, repositories on disk.
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'

process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'rd-wait-'))
process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'rd-wait-config-'))
const { isOutside, settleOutside } = await import('./skillWait.ts')
const DAY = 86400_000
const NOW = Date.now()
const run = (args: string[], timeout: number) => promisify(execFile)('git', args, { timeout })
const sh = (cwd: string, args: string[], env: Record<string, string> = {}) =>
  execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  }).trim()
/** A commit whose skill reads `text`, dated `days` ago. */
const commit = (repo: string, text: string, days: number) => {
  mkdirSync(join(repo, 'skills', 'a'), { recursive: true })
  writeFileSync(join(repo, 'skills', 'a', 'SKILL.md'), text)
  const at = new Date(NOW - days * DAY).toISOString()
  sh(repo, ['add', '-A'])
  sh(repo, ['commit', '-qm', text], { GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at })
  return sh(repo, ['rev-parse', 'HEAD'])
}
const source = () => {
  const repo = mkdtempSync(join(tmpdir(), 'rd-wait-repo-'))
  sh(repo, ['init', '-q'])
  return repo
}
const cloned = (repo: string) => {
  const dir = join(mkdtempSync(join(tmpdir(), 'rd-wait-clone-')), 'c')
  execFileSync('git', ['clone', '-q', repo, dir])
  return { dir, reads: () => readFileSync(join(dir, 'skills', 'a', 'SKILL.md'), 'utf8') }
}

test('added: its version of a week ago; a new one is taken a week after it was seen, whatever date it carries', async () => {
  const repo = source()
  commit(repo, 'old', 30)
  commit(repo, 'recent', 2)
  const c = cloned(repo)
  await settleOutside(c.dir, run, NOW)
  assert.equal(c.reads(), 'old')
  await settleOutside(c.dir, run, NOW + 6 * DAY)
  assert.equal(c.reads(), 'old')
  commit(repo, 'dated last month', 30)
  await settleOutside(c.dir, run, NOW + 7 * DAY)
  assert.equal(c.reads(), 'recent')
  await settleOutside(c.dir, run, NOW + 13 * DAY)
  assert.equal(c.reads(), 'recent')
  await settleOutside(c.dir, run, NOW + 14 * DAY)
  assert.equal(c.reads(), 'dated last month')
})

test('a version its authors took back is never used; the one in its place waits its own week', async () => {
  const repo = source()
  const good = commit(repo, 'good', 30)
  const c = cloned(repo)
  await settleOutside(c.dir, run, NOW)
  commit(repo, 'bad', 0)
  await settleOutside(c.dir, run, NOW + DAY)
  sh(repo, ['reset', '-q', '--hard', good])
  commit(repo, 'fixed', 0)
  await settleOutside(c.dir, run, NOW + 5 * DAY)
  await settleOutside(c.dir, run, NOW + 9 * DAY)
  assert.equal(c.reads(), 'good')
  await settleOutside(c.dir, run, NOW + 12 * DAY)
  assert.equal(c.reads(), 'fixed')
})

test('a source younger than a week is used as you added it, and what comes next waits', async () => {
  const repo = source()
  commit(repo, 'first', 1)
  const c = cloned(repo)
  await settleOutside(c.dir, run, NOW)
  commit(repo, 'second', 0)
  await settleOutside(c.dir, run, NOW + DAY)
  assert.equal(c.reads(), 'first')
})

test('in Concierge: another’s source waits, yours does not; taken off the list, all of its skills are gone', async () => {
  const { config } = await import('./store.ts')
  const { fetchSourcesNow, sourceSlug, useOutside } = await import('./setup.ts')
  const { CONCIERGE_SKILLS } = await import('./agentHome.ts')
  const { alwaysKept, readOwners, skillsOut } = await import('./skillSets.ts')
  const mine = source(),
    theirs = source()
  for (const [repo, name] of [
    [mine, 'm'],
    [theirs, 't'],
  ]) {
    mkdirSync(join(repo, 'skills', name), { recursive: true })
    writeFileSync(join(repo, 'skills', name, 'SKILL.md'), name)
    commit(repo, 'x', 30)
    sh(repo, ['rm', '-rq', 'skills/a'])
    sh(repo, ['commit', '-qm', 'only its own', '--amend', '--date=now'], {
      GIT_COMMITTER_DATE: new Date(NOW - 30 * DAY).toISOString(),
    })
  }
  // over file:// a clone is shallow, as from GitHub
  const url = `file://${theirs}`
  useOutside(async (u) => u === url)
  config.skillSources = [mine, url]
  await fetchSourcesNow()
  assert.deepEqual(readdirSync(CONCIERGE_SKILLS).sort(), ['m', 't'])
  const { STATE_DIR } = await import('./paths.ts')
  const clone = (u: string) => join(STATE_DIR, 'skill-sources', sourceSlug(u))
  assert.deepEqual([await isOutside(clone(mine)), await isOutside(clone(url))], [false, true])
  for (const repo of [mine, theirs]) commit(repo, 'new', 0)
  await fetchSourcesNow()
  await fetchSourcesNow()
  assert.deepEqual(readdirSync(CONCIERGE_SKILLS).sort(), ['a', 'm', 't'])
  assert.match(readFileSync(join(CONCIERGE_SKILLS, 'a', 'SKILL.md'), 'utf8'), /new/)
  assert.throws(() => readFileSync(join(clone(url), 'skills', 'a', 'SKILL.md')))
  // a run that builds nothing is not given another's skills; yours stay everywhere
  await readOwners()
  assert.ok(alwaysKept().has('m') && !alwaysKept().has('t'))
  assert.deepEqual(skillsOut('review'), ['t'])
  assert.equal(skillsOut('exec'), undefined)
  config.skillSources = [mine]
  await fetchSourcesNow()
  assert.deepEqual(readdirSync(CONCIERGE_SKILLS).sort(), ['a', 'm'])
  await readOwners()
  assert.equal(skillsOut('review'), undefined)
})

test('a first clone that can’t be brought to the version to use is not used at all; the next fetch tries again', async () => {
  const { config } = await import('./store.ts')
  const { fetchSourcesNow, sourceSyncs, useOutside } = await import('./setup.ts')
  const { CONCIERGE_SKILLS } = await import('./agentHome.ts')
  const repo = source()
  commit(repo, 'x', 30)
  config.skillSources = [repo]
  useOutside(async () => {
    throw new Error('cut off')
  })
  await fetchSourcesNow()
  assert.deepEqual(readdirSync(CONCIERGE_SKILLS), [])
  assert.match(sourceSyncs()[repo].error ?? '', /cut off/)
  useOutside(async () => true)
  await fetchSourcesNow()
  assert.deepEqual(readdirSync(CONCIERGE_SKILLS), ['a'])
})
