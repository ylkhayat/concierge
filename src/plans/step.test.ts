import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changesOut, stepOf } from './step.ts'

const challenge = (o: object = {}) =>
  ({
    state: 'done',
    conclusion: { verdict: 'change', why: '', changes: [{ title: 'a' }, { title: 'b' }], open: [] },
    ...o,
  }) as never
const asks = [{ q: 'Which?', options: ['a', 'b'] }]

test('one step at a time: your answers, the changes of the challenge, then the tracker', () => {
  assert.equal(stepOf({ asks, challenge: challenge() }), 'answer')
  assert.equal(stepOf({ asks: [], challenge: challenge() }), 'findings')
  assert.equal(stepOf({ challenge: challenge({ told: true }) }), 'send')
  assert.equal(stepOf({}), 'send')
})
test('something new takes it back from sending', () => {
  const ready = { challenge: challenge({ told: true }) }
  assert.equal(stepOf(ready), 'send')
  assert.equal(stepOf({ ...ready, asks }), 'answer')
  assert.equal(stepOf({ challenge: challenge() }), 'findings')
})
test('while the planner works nothing else is asked; a "rethink" waits for your way, not for its changes', () => {
  assert.equal(stepOf({ busy: true, asks, challenge: challenge() }), 'send')
  assert.equal(
    changesOut({ challenge: challenge({ conclusion: { verdict: 'rethink', why: '', changes: ['x'], open: [] } }) }),
    0,
  )
})
