import assert from 'node:assert/strict'
import test from 'node:test'
import { behindText } from './conflictText.ts'

test('behind alone, or with the first file a merge would conflict in and how many more', () => {
  assert.equal(behindText(), 'Behind the PR below')
  assert.equal(behindText([]), 'Behind the PR below')
  assert.equal(behindText(['server/a.ts']), 'Conflicts in a.ts')
  assert.equal(behindText(['server/a.ts', 'src/b.tsx']), 'Conflicts in a.ts +1')
  assert.equal(behindText(['a.ts', 'b.ts', 'c.ts', 'd.ts']), 'Conflicts in a.ts +3')
})
