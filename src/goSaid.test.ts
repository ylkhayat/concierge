import { test } from 'node:test'
import assert from 'node:assert/strict'
import { goSaid } from './goSaid.ts'

test('a go is read back into its parts, whichever way its later steps were written', () => {
  const old =
    'I chose: Finish the fix.\n\nGo ahead with:\n- Implement it\n- Update the body\n\nMy decisions:\n- Keep the flag?: Yes: keep it\n\nNot now (don\'t do these):\n- Rewrite the docs\n\nThese come after your work and are Concierge\'s to run, never yours: once your part is done, offer them again in your next moves, recommended: {"act":"publish","need":"should","text":"Push the fix","after":"Implement it","id":"51a9"}\n\nAnd be quick.'
  const g = goSaid(old)!
  assert.equal(g.title, 'Finish the fix')
  assert.deepEqual(g.does, ['Implement it', 'Update the body'])
  assert.deepEqual(g.decided, [{ q: 'Keep the flag?: Yes', a: 'keep it' }])
  assert.deepEqual(g.not, ['Rewrite the docs'])
  assert.deepEqual(g.later, [{ kind: 'publish', text: 'Push the fix' }])
  assert.deepEqual(g.words, ['And be quick.'])
  const now = goSaid(
    "I chose: Finish the fix.\n\nThese come after your work and are Concierge's to run, never yours: once your part is done, offer them again in your next moves, recommended:\n- publish: Push the fix\n- action: Mark it ready",
  )!
  assert.deepEqual(now.later, [
    { kind: 'publish', text: 'Push the fix' },
    { kind: 'action', text: 'Mark it ready' },
  ])
  assert.equal(goSaid('Please fix the tests'), undefined)
})
