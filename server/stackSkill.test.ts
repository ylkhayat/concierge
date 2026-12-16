// How a stack is worked is a skill's (Settings → Skills: Stack run); Concierge keeps only the rules it reads the run by.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { config } from './config.ts'
import { FEATURES } from './method.ts'
import { stackContract, stackSkillLine } from './stackSkill.ts'

test('the stack run is a feature of Settings → Skills, drive-stack by default', () => {
  assert.equal(FEATURES.driveStack.skill, 'drive-stack')
})

test("the picked skill's own instructions go in the prompt", async () => {
  const was = config.skills
  config.skills = { ...was, driveStack: 'our-stacks' }
  try {
    const line = await stackSkillLine(async (n) => (n === 'our-stacks' ? 'Read the PRs first.' : ''))
    assert.equal(line, 'How to work this stack (the our-stacks skill):\n\nRead the PRs first.')
  } finally {
    config.skills = was
  }
})

test('without the skill on this machine, the run still goes, told the gist and that the skill is missing', async () => {
  const line = await stackSkillLine(async () => {
    throw new Error('missing')
  })
  assert.match(line, /drive-stack skill isn't installed here/)
})

test("the contract keeps what Concierge reads, and none of the skill's way of working", () => {
  const c = stackContract()
  for (const must of [
    'refs/concierge/fix/',
    'concierge-wt',
    'deck-replies',
    'PR #<n>: marked <sha>',
    'STACK done',
    'STACK needs you:',
    'HANDOVER <TICKET-ID>',
  ])
    assert.ok(c.includes(must), must)
  for (const not of ['Fan out', 'checker', 'nx affected', 'lowest PR']) assert.ok(!c.includes(not), not)
})
