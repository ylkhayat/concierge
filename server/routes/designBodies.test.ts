// What the Design page has always sent still passes the shapes the Design routes check (three machines run mixed versions).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as v from 'valibot'
import { ChatBody, DraftBody, SnapBody, VisualsBody, VisualsRepoBody } from '../../shared/api.ts'

const ok = (s: v.GenericSchema, b: unknown) => assert.ok(v.safeParse(s, b).success, JSON.stringify(b))
const bad = (s: v.GenericSchema, b: unknown) => assert.ok(!v.safeParse(s, b).success, JSON.stringify(b))

test('the visuals body takes every call the page makes', () => {
  for (const b of [
    { capture: true },
    { cancel: true },
    { say: 'also at phone width' },
    { override: null },
    { override: 'on' },
    { override: 'off' },
    {},
  ])
    ok(VisualsBody, b)
  bad(VisualsBody, { override: 'maybe' })
  bad(VisualsBody, { say: 3 })
})
test('the repository, chat and draft bodies take theirs', () => {
  for (const b of [{ setup: true }, { board: true }, { cancel: true }, { say: 'x' }]) ok(VisualsRepoBody, b)
  for (const b of [{ say: 'x' }, { cancel: true }]) ok(ChatBody, b)
  for (const b of [
    { set: { book: 'a', name: '--x', theme: 'default', value: '#fff' } },
    { set: { book: 'a', name: '--x', theme: 'dark', value: '1', was: '2' } },
    { discard: true },
    { confirm: true },
    { say: 'warmer' },
    { drop: { book: 'a', name: '--x' } },
  ])
    ok(DraftBody, b)
  bad(DraftBody, { set: { name: 3 } })
})
test('a snap body is three strings', () => {
  ok(SnapBody, { book: 'b', story: 's', html: '<p>' })
  bad(SnapBody, { html: 4 })
})
