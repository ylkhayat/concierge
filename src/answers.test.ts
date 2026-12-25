import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answersOf, type NextView } from './now.ts'

const view = (steps: object[][]): NextView =>
  ({ steps: { directions: steps.map((s, i) => ({ title: `way ${i}`, steps: s })) } }) as unknown as NextView
const decide = (text: string, options: object[]) => ({ id: text, act: 'decide', text, need: 'must', options })

test('one question: the answers the agent listed, its pick marked, each with what is sent', () => {
  const a = answersOf(
    view([
      [
        decide('Keep the flag?', [
          { label: 'Keep it', recommended: true },
          { label: 'Remove it', reply: 'Remove the flag now' },
        ]),
        { id: 'b', act: 'agent', text: 'Update the tests', need: 'should' },
      ],
    ]),
  )
  assert.deepEqual(a, [
    { label: 'Keep it', say: 'Keep it', recommended: true },
    { label: 'Remove it', say: 'Remove the flag now', recommended: false },
  ])
})

test('the same question in two directions is one question; two questions, or none, list nothing', () => {
  const q = decide('Keep the flag?', [{ label: 'Keep it' }, { label: 'Remove it' }])
  assert.equal(answersOf(view([[q], [q]])).length, 2)
  assert.deepEqual(answersOf(view([[q, decide('Which release?', [{ label: 'This' }, { label: 'Next' }])]])), [])
  assert.deepEqual(answersOf(view([[{ id: 'b', act: 'agent', text: 'Go on', need: 'must' }]])), [])
  assert.deepEqual(answersOf(undefined), [])
})
