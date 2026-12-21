import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pickFinding, readFinding, toCheck } from './check.ts'

test('a finding is read as its severity, its headline and the rest', () => {
  const f = readFinding('**MEDIUM — The lists sort on a field with no index**\n\n### 1. System\nmore')
  assert.deepEqual([f.sev, f.title], ['medium', 'The lists sort on a field with no index'])
  assert.match(f.rest, /^### 1\. System/)
  assert.equal(readFinding('Rename this helper').sev, 'note')
  assert.equal(readFinding('Rename this helper').title, 'Rename this helper')
})

test('the gravest comes first, dropped ones last, and the place is the file and line', () => {
  const list = toCheck([
    { id: 'a', body: '**LOW — a**', dropped: false, path: 'server/x.ts', line: 4 },
    { id: 'b', body: '**HIGH — b**', dropped: true },
    { id: 'c', body: '**MEDIUM — c**', dropped: false },
    { id: 'd', body: '**BLOCKER: d**', dropped: false },
  ])
  assert.deepEqual(
    list.map((f) => f.id),
    ['d', 'c', 'a', 'b'],
  )
  assert.equal(list[2].where, 'x.ts:4')
  assert.equal(list[3].where, 'The whole PR')
})

test('the detail shows the chosen finding while it is listed, else the first kept one', () => {
  const list = toCheck([
    { id: 'a', body: '**LOW — a**', dropped: true },
    { id: 'b', body: '**HIGH — b**', dropped: false },
  ])
  assert.equal(pickFinding(list, 'a')?.id, 'a')
  assert.equal(pickFinding(list, 'gone')?.id, 'b')
  assert.equal(pickFinding(list)?.id, 'b')
  assert.equal(pickFinding(toCheck([{ id: 'c', body: 'x', dropped: true }]))?.id, 'c')
  assert.equal(pickFinding([]), undefined)
})
