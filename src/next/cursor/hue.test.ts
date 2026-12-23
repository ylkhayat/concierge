import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCursor, createStage } from './cursor.ts'
import { freeHue, HUES, hueOf, hueStyle, hueVar } from './hue.ts'

test("an agent's cursor keeps its colour: the same item, the same hue, one of the theme's", () => {
  assert.equal(hueOf('acme/app#104'), hueOf('acme/app#104'))
  for (const k of ['acme/app#104', 'AC-200', 'stack:acme/app#103', '']) assert.ok(HUES.includes(hueOf(k) as never))
  // (items next to each other do not all land on one colour)
  assert.ok(new Set(Array.from({ length: 12 }, (_, i) => hueOf(`acme/app#${100 + i}`))).size >= 4)
  assert.deepEqual(hueStyle(undefined), {})
  assert.deepEqual(hueStyle('AC-200'), { '--cur-h': String(hueOf('AC-200')) })
})

test('a guide takes a colour no cursor beside it has; the stage draws one cursor in its colour', () => {
  assert.equal(freeHue([]), HUES[0])
  assert.equal(freeHue([HUES[0], HUES[2]]), HUES[1])
  assert.equal(freeHue([...HUES], 2), HUES[2]) // (all taken: by its number)
  assert.deepEqual(hueVar(205), { '--cur-h': '205' })
  assert.deepEqual(hueVar(undefined), {})
  const stage = createStage(),
    a = createCursor(),
    b = createCursor()
  let fired = 0
  stage.subscribe(() => fired++)
  a.think({ ask: 'one' })
  b.think({ ask: 'two' })
  assert.deepEqual([stage.get().phase, fired], ['off', 0]) // (what is not on the stage is not drawn, and tells nobody)
  stage.show(a, 205)
  assert.deepEqual([stage.get(), stage.hue()], [a.get(), 205])
  b.play({ steps: [{ at: 'x', say: 'y' }], find: () => undefined })
  assert.equal(stage.get().phase, 'thinking') // the other one's walk moves nothing here
  stage.show(b, 250)
  assert.deepEqual([stage.get().phase, stage.hue()], ['tour', 250])
  assert.equal(stage.close(), true) // Esc: the one shown leaves, the other still waits
  assert.deepEqual([b.get().phase, a.get().phase], ['off', 'thinking'])
  stage.show(undefined)
  assert.deepEqual([stage.get().phase, stage.hue(), stage.close()], ['off', undefined, false])
})
