// How a stack is worked is a skill's: Concierge names it when the agents have it, ships its own otherwise, and keeps
// only the rules it reads the run by.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { config } from './config.ts'
import { BUNDLED, bodyOf, stackContract, stackSkillLine } from './stackSkill.ts'

test('a skill the agents have is named, not pasted', async () => {
  assert.equal(await stackSkillLine(async (c) => c === '/drive-stack'), 'Use the drive-stack skill.')
})

test('the skill Settings names is the one used', async () => {
  const was = config.agent.driveStack
  config.agent.driveStack = '/our-stacks'
  try {
    assert.equal(await stackSkillLine(async (c) => c === '/our-stacks'), 'Use the our-stacks skill.')
  } finally {
    config.agent.driveStack = was
  }
})

test("without one, the shipped skill's own text goes in the prompt, front matter left out", async () => {
  const line = await stackSkillLine(async () => false)
  assert.match(line, /^Work the stack this way/)
  assert.match(line, /## 2\. Filter/)
  assert.doesNotMatch(line, /^name: drive-stack/m)
})

test('the shipped skill is a skill: front matter with its name and a description', () => {
  const md = readFileSync(BUNDLED, 'utf8')
  assert.match(md, /^---\nname: drive-stack\ndescription: .+\n---\n/)
  assert.ok(bodyOf(md).startsWith('# Drive a stack'))
})

test("the contract keeps what Concierge reads, and none of the skill's way of working", () => {
  const c = stackContract()
  for (const must of [
    'refs/concierge/fix/',
    'concierge-wt',
    'deck-replies',
    'PR #<n>: marked <sha>',
    'STACK done',
    'HANDOVER <TICKET-ID>',
  ])
    assert.ok(c.includes(must), must)
  for (const not of ['Fan out', 'checker helper', 'nx affected']) assert.ok(!c.includes(not), not)
})
