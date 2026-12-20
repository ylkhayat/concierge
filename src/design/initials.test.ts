import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initialsOf } from './initials.ts'

test('initials: two words give two letters, one word one, separators count as spaces', () => {
  assert.deepEqual(['Ada Lovelace', 'octocat', 'ada-l', '  Grace  B. Hopper '].map(initialsOf), ['AL', 'O', 'AL', 'GB'])
})
