import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseKeys, parseAlternatives, sayKeys } from './keys.ts'

const labels = (s: string, mac = true) => parseKeys(s, mac).map((c) => c.map((k) => k.label))

test('a sequence is steps, a chord is keys together', () => {
  assert.deepEqual(labels('g 1'), [['G'], ['1']])
  assert.deepEqual(labels('mod+k'), [['⌘', 'K']])
  assert.deepEqual(labels('shift+?'), [['⇧', '?']])
})
test('mod is Command on a Mac and Ctrl elsewhere', () => {
  assert.deepEqual(labels('mod+k', false), [['Ctrl', 'K']])
  assert.deepEqual(labels('shift+k', false), [['Shift', 'K']])
})
test('names become glyphs', () => {
  assert.deepEqual(labels('Enter'), [['↵']])
  assert.deepEqual(labels('Esc'), [['Esc']])
  assert.deepEqual(labels('alt+down'), [['⌥', '↓']])
  assert.deepEqual(labels('Space'), [['Space']])
})
test('a lone bracket, slash or plus is a key', () => {
  assert.deepEqual(labels('['), [['[']])
  assert.deepEqual(labels('/'), [['/']])
  assert.deepEqual(labels('+'), [['+']])
})
test('glyph strings split into their keys', () => {
  assert.deepEqual(labels('⌘K'), [['⌘', 'K']])
  assert.deepEqual(labels('⇧⌘P'), [['⇧', '⌘', 'P']])
})
test('alternatives', () => {
  assert.deepEqual(parseAlternatives('j / k'), ['j', 'k'])
  assert.deepEqual(parseAlternatives('/'), ['/'])
  assert.equal(sayKeys('g 1', true), 'G then 1')
  assert.equal(sayKeys('mod+k', false), 'Control K')
  assert.equal(sayKeys('j / k', true), 'J or K')
})
