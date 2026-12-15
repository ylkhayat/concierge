// A skill kept in a repository (its .claude/skills) is loaded by the runs in that repository: it is not "missing".
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { config } from './config.ts'
import { skillExists, skillsNeeded } from './setup.ts'

test('a skill in a repository counts as there', async () => {
  const repo = mkdtempSync(join(tmpdir(), 'repo-skill-'))
  mkdirSync(join(repo, '.claude', 'skills', 'adr-authoring-test'), { recursive: true })
  writeFileSync(join(repo, '.claude', 'skills', 'adr-authoring-test', 'SKILL.md'), '# ADR authoring')
  const before = config.repos
  config.repos = { 'acme/app': repo }
  try {
    assert.equal(await skillExists('/adr-authoring-test now'), true)
    assert.deepEqual(await skillsNeeded(['Run /adr-authoring-test and /nowhere-to-be-found-skill']), [
      { name: 'adr-authoring-test', found: true, from: 'settings' },
      { name: 'nowhere-to-be-found-skill', found: false, from: 'settings' },
    ])
  } finally {
    config.repos = before
  }
})
