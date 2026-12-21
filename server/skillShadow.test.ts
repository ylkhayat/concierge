// A patch, hold or removal acts on Concierge's own folder, which loses to yours in ~/.claude: that is a shadow.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'skill-shadow-'))
process.env.HOME = home
process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'skill-shadow-state-'))
process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'skill-shadow-config-'))
const { shadowedBy, skillFile } = await import('./setup.ts')
const { shadowOf } = await import('./skillHealthRun.ts')
const { CONCIERGE_SKILLS } = await import('./agentHome.ts')

test('a same-named skill in ~/.claude/skills is what runs, so a patch on the source copy is shadowed', async () => {
  mkdirSync(join(CONCIERGE_SKILLS, 'x'), { recursive: true })
  writeFileSync(join(CONCIERGE_SKILLS, 'x', 'SKILL.md'), '---\nname: x\n---\npatched\n')
  assert.equal(shadowedBy('x'), undefined)
  assert.equal(await skillFile('x'), join(CONCIERGE_SKILLS, 'x', 'SKILL.md'))
  mkdirSync(join(home, '.claude', 'skills', 'x'), { recursive: true })
  writeFileSync(join(home, '.claude', 'skills', 'x', 'SKILL.md'), '---\nname: x\n---\nyours\n')
  assert.equal(await skillFile('x'), join(home, '.claude', 'skills', 'x', 'SKILL.md'))
  assert.equal(shadowedBy('x'), join(home, '.claude', 'skills', 'x', 'SKILL.md'))
  const place = (kind: 'source' | 'mine' | 'plugin') => ({
    key: 'k',
    kind,
    label: 'k',
    dir: '/',
    commit: '',
    owned: false,
  })
  assert.match(shadowOf('x', place('source'))!, /^~\/\.claude\/skills\/x/)
  assert.equal(shadowOf('x', place('mine')), undefined)
  assert.match(shadowOf('x', place('plugin'))!, /plugin's own copy/)
  assert.equal(shadowOf('other', place('source')), undefined)
})
