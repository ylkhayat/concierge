// The links Concierge writes in your ~/.claude hold wherever the home is: a container shares that folder under a home of
// another path, and a link with the container's own path led nowhere on the machine itself. A link it can't see the end
// of is left alone. The home here is moved to another path to stand for the other side.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readlinkSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'skill-links-'))
const home = join(root, 'home')
mkdirSync(home)
process.env.HOME = home
process.env.XDG_STATE_HOME = join(home, '.local', 'state')
const { saveConfig } = await import('./config.ts')
const { fetchSourcesNow, sourceSlug } = await import('./setup.ts')
const { healthStore } = await import('./skillHealthStore.ts')
const { linkText } = await import('./skillCopies.ts')
const { STATE_DIR } = await import('./paths.ts')

const skill = (n: string) => `---\nname: ${n}\ndescription: Does ${n}.\n---\nDo ${n}.\n`
const put = (dir: string, n: string) => {
  mkdirSync(join(dir, n), { recursive: true })
  writeFileSync(join(dir, n, 'SKILL.md'), skill(n))
}

test('a link is relative inside the home, and as it is outside it', () => {
  assert.equal(linkText('/h/a/state/x', '/h/a/.claude/skills/x', '/h/a'), '../../state/x')
  assert.equal(linkText('/srv/x', '/h/a/.claude/skills/x', '/h/a'), '/srv/x')
  assert.equal(linkText('/h/ab/x', '/h/a/.claude/skills/x', '/h/a'), '/h/ab/x')
})

test('written and old links open on both sides of a shared home; one that can’t be seen from here stays', async () => {
  const repo = join(root, 'source')
  for (const n of ['copy', 'old', 'away', 'gone']) put(join(repo, 'skills'), n)
  const git = (...a: string[]) =>
    execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' })
  git('init', '-q')
  git('add', '-A')
  git('commit', '-qm', 'x')
  saveConfig({ skillSources: [repo] })
  healthStore().owned[repo] = { owned: true, at: Date.now() }
  const S = join(home, '.claude', 'skills')
  const clone = join(STATE_DIR, 'skill-sources', sourceSlug(repo), 'skills')
  put(S, 'copy') // a folder with nothing new
  symlinkSync(join(clone, 'old'), join(S, 'old')) // as an earlier version wrote it: this home's own path
  const seenThere = join(root, 'other-machine', 'away')
  symlinkSync(seenThere, join(S, 'away')) // leads outside the home, to what only the other side has
  symlinkSync(join(home, 'deleted'), join(S, 'gone')) // leads to nothing in the home
  await fetchSourcesNow()
  assert.equal(readlinkSync(join(S, 'away')), seenThere)
  const moved = join(root, 'home-elsewhere')
  renameSync(home, moved)
  try {
    for (const n of ['copy', 'old', 'gone']) assert.ok(existsSync(join(moved, '.claude', 'skills', n, 'SKILL.md')), n)
  } finally {
    renameSync(moved, home)
  }
})
