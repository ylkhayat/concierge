// The layer over the agents' skills: a removed skill stays removed, a held one is left out, a patched one is its own folder.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, lstatSync, symlinkSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'skill-override-config-')) // never the real config.json
const { config } = await import('./config.ts')
const { applySkillLayers, allowHeld, removeSourceSkill, restoreSkill } = await import('./skillOverride.ts')
const { resetHealth, healthStore } = await import('./skillHealthStore.ts')
const { hashOf } = await import('./skillHealth.ts')

function folders() {
  const root = mkdtempSync(join(tmpdir(), 'skill-override-'))
  const src = join(root, 'source', 'skills'),
    links = join(root, 'links')
  for (const n of ['x', 'y']) {
    mkdirSync(join(src, n, 'references'), { recursive: true })
    writeFileSync(join(src, n, 'SKILL.md'), `---\nname: ${n}\n---\nTop.\n`)
    writeFileSync(join(src, n, 'references', 'a.md'), 'One.\nMUST do two.\nThree.\n')
  }
  mkdirSync(links)
  const relink = () => {
    for (const n of ['x', 'y']) if (!existsSync(join(links, n))) symlinkSync(join(src, n), join(links, n))
  }
  relink()
  return { src, links, relink }
}

test('a removed source skill stays removed across fetches, and a feature that picked it is back on its default', async () => {
  resetHealth()
  const { links, relink } = folders()
  config.skills = { driveStack: 'x' }
  const said = await removeSourceSkill('x', links)
  assert.match(said, /driveStack is back on the default skill/)
  assert.deepEqual(config.removedSkills, ['x'])
  assert.equal(config.skills?.driveStack, undefined)
  assert.ok(!existsSync(join(links, 'x')))
  relink() // the next fetch links every skill of the source again
  await applySkillLayers(links)
  assert.ok(!existsSync(join(links, 'x')), 'still removed')
  assert.ok(existsSync(join(links, 'y')))
  await restoreSkill('x', async () => relink())
  await applySkillLayers(links)
  assert.ok(existsSync(join(links, 'x')))
})

test('a held skill is left out until allowed; allowed, it is linked again and that version never held again', async () => {
  resetHealth()
  const { links } = folders()
  const s = healthStore()
  s.held.y = { name: 'y', place: 'p', at: '', hash: 'h1', why: ['merges'] }
  await applySkillLayers(links)
  assert.ok(!existsSync(join(links, 'y')))
  await allowHeld('y', links)
  assert.ok(lstatSync(join(links, 'y')).isSymbolicLink())
  assert.ok(s.allowed['y@h1'])
})

test('a local patch: its changed file written out, everything else a link to the original; stale once the original moves', async () => {
  resetHealth()
  const { src, links } = folders()
  const s = healthStore()
  const before = readFileSync(join(src, 'y', 'references', 'a.md'), 'utf8')
  s.overrides.y = {
    name: 'y',
    place: 'p',
    dir: join(src, 'y'),
    hunks: [
      {
        id: 'h',
        file: 'references/a.md',
        start: 2,
        old: ['MUST do two.'],
        new: ['Do two.'],
        tag: 'edit',
        rule: 'emphasis',
        why: '',
      },
    ],
    base: { 'references/a.md': hashOf(before) },
    at: '',
  }
  await applySkillLayers(links)
  assert.ok(lstatSync(join(links, 'y')).isDirectory())
  assert.ok(lstatSync(join(links, 'y', 'SKILL.md')).isSymbolicLink())
  assert.equal(readFileSync(join(links, 'y', 'references', 'a.md'), 'utf8'), 'One.\nDo two.\nThree.\n')
  assert.equal(s.overrides.y.stale, false)
  writeFileSync(join(src, 'y', 'references', 'a.md'), 'Changed upstream.\n')
  await applySkillLayers(links)
  assert.equal(s.overrides.y.stale, true)
})

test('a local patch on a command: its one file, patched, is the SKILL.md of its folder; the other commands untouched', async () => {
  resetHealth()
  const root = mkdtempSync(join(tmpdir(), 'skill-override-cmd-'))
  const cmds = join(root, 'commands'),
    links = join(root, 'links')
  mkdirSync(cmds)
  mkdirSync(links)
  writeFileSync(join(cmds, 'run-it.md'), 'Run.\nALWAYS run it.\nDone.\n')
  writeFileSync(join(cmds, 'other.md'), 'Other.\n')
  const s = healthStore()
  s.overrides['run-it'] = {
    name: 'run-it',
    place: 'p',
    dir: cmds,
    file: 'run-it.md',
    hunks: [
      {
        id: 'h',
        file: 'run-it.md',
        start: 2,
        old: ['ALWAYS run it.'],
        new: ['Run it.'],
        tag: 'edit',
        rule: 'emphasis',
        why: '',
      },
    ],
    base: { 'run-it.md': hashOf(readFileSync(join(cmds, 'run-it.md'), 'utf8')) },
    at: '',
  }
  await applySkillLayers(links)
  assert.equal(readFileSync(join(links, 'run-it', 'SKILL.md'), 'utf8'), 'Run.\nRun it.\nDone.\n')
  assert.ok(!existsSync(join(links, 'run-it', 'other.md')))
  assert.equal(readFileSync(join(cmds, 'run-it.md'), 'utf8'), 'Run.\nALWAYS run it.\nDone.\n') // the source is never written
  assert.equal(s.overrides['run-it'].stale, false)
})
