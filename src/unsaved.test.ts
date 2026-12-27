import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loses, moveOn, type Written } from './unsaved.ts'

const field = (value: string, o: Partial<Written> = {}): Written => ({ value, began: '', filter: false, ...o })
const none = new Set<string>()

test('words typed and kept nowhere are lost by a reload', () => {
  assert.equal(loses([field('My turn on this thread')], none), true)
  assert.equal(loses([field('a title, changed', { began: 'a title' })], none), true)
})

test('a kept draft, a filter, an emptied field and what the page itself wrote are not', () => {
  assert.equal(loses([field('half a reply')], new Set(['half a reply'])), false)
  assert.equal(loses([field('half a reply, and more')], new Set(['half a reply'])), true) // the draft is behind
  assert.equal(loses([field('invoices', { filter: true })], none), false)
  assert.equal(loses([field('  ', { began: 'was' })], none), false)
  assert.equal(loses([field('acme', { began: 'acme' }), field('acme', { began: undefined })], none), false)
})

const at = { loaded: '/assets/index-a.js', served: '/assets/index-b.js', may: true, unsaved: false }

test('a newer build is taken by itself only where the tab may reload and nothing would be lost', () => {
  assert.equal(moveOn(at), 'reload')
  assert.equal(moveOn({ ...at, unsaved: true }), 'tell')
  assert.equal(moveOn({ ...at, may: false }), 'tell')
})

test('the same build is never reloaded, whatever failed to load, and a build is left once', () => {
  assert.equal(moveOn({ ...at, served: at.loaded }), 'stay')
  assert.equal(moveOn({ ...at, served: undefined }), 'stay') // no answer, or a proxy's page
  assert.equal(moveOn({ ...at, left: at.loaded }), 'tell') // it was reloaded and is still the old build
  assert.equal(moveOn({ ...at, left: '/assets/index-0.js' }), 'reload') // an earlier update's
})
