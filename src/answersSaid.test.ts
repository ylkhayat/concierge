import assert from 'node:assert/strict'
import test from 'node:test'
import { answersSaid, answersText } from './answersSaid.ts'

test('answers and notes, written and read back', () => {
  const t = answersText(
    [
      { q: 'What appetite should the first release fit?', a: '6 weeks' },
      { q: 'Who leads it?', a: 'Product' },
    ],
    'Keep it minimal for now.\n\nSupport extendability.',
  )
  assert.deepEqual(answersSaid(t), {
    pairs: [
      { q: 'What appetite should the first release fit?', a: '6 weeks' },
      { q: 'Who leads it?', a: 'Product' },
    ],
    notes: 'Keep it minimal for now.\n\nSupport extendability.',
  })
})

test('answers without notes; anything else is not answers', () => {
  assert.deepEqual(answersSaid(answersText([{ q: 'Q one?', a: 'yes' }])), { pairs: [{ q: 'Q one?', a: 'yes' }] })
  assert.equal(answersSaid('What appetite should the first release fit? 6 weeks'), undefined)
  assert.equal(answersSaid('Q: x\nA: y\n\nsomething else'), undefined)
})
