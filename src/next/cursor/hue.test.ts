import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HUES, hueOf, hueStyle } from './hue.ts'

test("an agent's cursor keeps its colour: the same item, the same hue, one of the theme's", () => {
  assert.equal(hueOf('acme/app#104'), hueOf('acme/app#104'))
  for (const k of ['acme/app#104', 'AC-200', 'stack:acme/app#103', '']) assert.ok(HUES.includes(hueOf(k) as never))
  // (items next to each other do not all land on one colour)
  assert.ok(new Set(Array.from({ length: 12 }, (_, i) => hueOf(`acme/app#${100 + i}`))).size >= 4)
  assert.deepEqual(hueStyle(undefined), {})
  assert.deepEqual(hueStyle('AC-200'), { '--cur-h': String(hueOf('AC-200')) })
})
