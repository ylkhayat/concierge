import assert from 'node:assert/strict'
import { test } from 'node:test'
import { detailLines } from './detail.ts'

test('git saying the same thing about two files reads as one line with both files', () => {
  assert.deepEqual(
    detailLines(
      "error: unable to unlink old 'apps/web/a.ts': Permission denied error: unable to unlink old 'apps/web/b.test.tsx': Permission denied",
    ),
    [{ say: 'Unable to unlink old: Permission denied', files: ['apps/web/a.ts', 'apps/web/b.test.tsx'] }],
  )
  assert.deepEqual(
    detailLines('landed the fixes of #6064; #6064 pushed').map((x) => x.say),
    ['Landed the fixes of #6064', '#6064 pushed'],
  )
})
