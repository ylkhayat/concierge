import assert from 'node:assert/strict'
import { test } from 'node:test'
import { partOf } from './usage.ts'

test('a click is named by the nearest part of the page it landed in', () => {
  const el = (classes: string[], parent?: unknown) => ({ classList: classes, parentElement: parent ?? null })
  const board = el(['xb-stage', 'flex'])
  assert.equal(partOf(el(['truncate'], el(['xb-node'], board)) as never), 'xb-node')
  assert.equal(partOf(el(['truncate'], el(['flex'])) as never), undefined)
})
