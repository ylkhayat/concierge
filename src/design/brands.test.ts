import assert from 'node:assert/strict'
import { test } from 'node:test'
import { brandSlug, paintOf } from './brands.ts'

test('a connector’s name finds its company, and only a whole name does', () => {
  const slugs = ['linear', 'googledrive', 'notion']
  assert.deepEqual(
    ['Linear', 'linear-server', 'Google Drive', 'google_drive', 'Linearity', 'My notes', ''].map((n) =>
      brandSlug(n, slugs),
    ),
    ['linear', 'linear', 'googledrive', 'googledrive', undefined, undefined, undefined],
  )
})
test('a black mark takes the text colour, so dark mode does not hide it; a coloured one keeps its own', () => {
  assert.deepEqual([paintOf('181717'), paintOf('000000'), paintOf('5E6AD2')], [undefined, undefined, '#5E6AD2'])
})
