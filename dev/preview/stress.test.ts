// The awkward content of the kit's stress sections (src/dev/stressContent.ts) keeps its promises: one seed gives one
// content (a failure on the page comes back when it is opened again), and each kind is what its name says.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contentOf, mixesOf, SEED, textsOf } from '../../src/dev/stressContent.ts'

test('a seed gives the same content every time, another seed another', () => {
  assert.deepEqual(contentOf(SEED), contentOf(SEED))
  assert.deepEqual(contentOf(), contentOf(SEED))
  assert.notEqual(contentOf(1).word, contentOf(2).word)
  assert.deepEqual(mixesOf(SEED, 'row', ['title', 'hint']), mixesOf(SEED, 'row', ['title', 'hint']))
  assert.notDeepEqual(mixesOf(SEED, 'row', ['title', 'hint']), mixesOf(SEED, 'pagehead', ['title', 'hint']))
})

test('each kind is what its name says', () => {
  for (const seed of [SEED, 1, 2, 3]) {
    const c = contentOf(seed)
    assert.equal([...c.one].length, 1)
    assert.match(c.word, /^[A-Za-z0-9_]{90,140}$/, 'a long word has nowhere to break')
    assert.ok(c.sentence.split(' ').length >= 24, 'a long sentence is many words')
    assert.match(c.rtl, /[\u0590-\u06ff]/, 'right-to-left words')
    assert.match(c.cjk, /^[\u3040-\u9fff]{30,60}$/, 'CJK text with no space')
    assert.equal(c.names.length, 200)
    assert.deepEqual(
      textsOf(c).map(([name]) => name),
      [
        'empty',
        'one character',
        'long word',
        'long sentence',
        'right-to-left',
        'CJK',
        'digits 9',
        'digits 10',
        'digits 1,000',
      ],
    )
  }
})
