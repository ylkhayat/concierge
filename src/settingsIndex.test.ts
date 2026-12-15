import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { SETTINGS, type SettingsPage } from './copy.ts'
import { SETTINGS_INDEX } from './settingsIndex.ts'

// the pages: the dialog, the parts that stayed in components/, and one file per page under settings/
const src = [
  ...['Settings', 'Connections', 'MachinesSettings', 'LiveUpdates', 'ReviewIn'].map((f) => `components/${f}.tsx`),
  ...readdirSync(new URL('./settings/', import.meta.url))
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => `settings/${f}`),
]
  .map((f) => readFileSync(new URL(`./${f}`, import.meta.url), 'utf8'))
  .join('\n')

test('every setting the search offers is titled that way on a page of Settings', () => {
  const gone = SETTINGS_INDEX.filter((x) => !src.includes(x.has)).map((x) => `${x.say} → "${x.has}"`)
  assert.deepEqual(gone, [], 'Renamed or removed: fix its entry in src/settingsIndex.ts')
})

test('every result opens a page there is, and every page can be found', () => {
  const pages = Object.keys(SETTINGS) as SettingsPage[]
  assert.deepEqual(
    SETTINGS_INDEX.filter((x) => !pages.includes(x.page)).map((x) => x.say),
    [],
  )
  assert.deepEqual(
    pages.filter((p) => p !== 'overview' && !SETTINGS_INDEX.some((x) => x.page === p)),
    [],
  )
})
