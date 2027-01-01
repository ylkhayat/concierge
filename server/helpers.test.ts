// A stack's agent gives its PRs to helpers on any machine: what it lists, and that its pass goes on rather than ending.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { helpersIn } from './exec.ts'
import { stackEndedEarly } from './side.ts'
import { stackContract } from './stackSkill.ts'

const said = (fields: object) => `I split it.\n\n\`\`\`deck-next\n${JSON.stringify(fields)}\n\`\`\``

test('helpers are read from the closing block: one a PR, its briefs together, what is not one left out', () => {
  const helpers = [
    { pr: 12, brief: 'fix the two comments' },
    { pr: 14, brief: 'rename it' },
    { pr: 12, brief: 'and the test' },
    { pr: 'x', brief: 'no' },
    { pr: 15 },
  ]
  assert.deepEqual(helpersIn(said({ helpers })), [
    { pr: 12, brief: 'fix the two comments\nand the test' },
    { pr: 14, brief: 'rename it' },
  ])
  assert.deepEqual(helpersIn('no block, helpers: #12'), [])
  assert.match(stackContract(), /"helpers": \[\{"pr":/)
})

test('a pass that ended with helpers at work is not one that ended early', () => {
  const run = { role: 'stack', state: 'done', summary: 'I split it.' }
  assert.equal(stackEndedEarly(run), true)
  assert.equal(stackEndedEarly({ ...run, helpers: [{ pr: 12, brief: 'x' }] }), false)
})
