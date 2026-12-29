// What a notice says when machines keep work waiting: each thing once, and what to do.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { otherLoginsSay, placementSays } from './fleetWords.ts'

test('repositories held by the same thing are said together, the reason once', () => {
  const off = (repo: string) => ({ repo, why: `${repo} is only allowed on mac and win, which aren't online` })
  assert.deepEqual(placementSays(['acme/api', 'acme/web', 'acme/docs'].map(off)), {
    title: 'No machine can work on 3 repositories',
    text: "Only allowed on mac and win, which aren't online: api, web and docs. Their work waits.",
  })
  const one = { repo: 'acme/lab', why: "acme/lab isn't allowed on any machine (Settings → Workspaces)" }
  assert.equal(placementSays([one])!.title, 'No machine can work on lab')
  assert.match(
    placementSays([off('acme/api'), one])!.text,
    /^Only allowed .*: api\. Not allowed on any machine .*: lab\./,
  )
  assert.equal(placementSays([]), undefined)
})

test('a machine whose sign-in ended is signed out, not signed in as someone else', () => {
  const login = 'login:me@acme.com|Acme'
  assert.deepEqual(otherLoginsSay([{ label: 'Work', login, on: [['mac', 'token:ab'], ['win', 'token:ab']] }]), {
    title: 'Work is signed out on mac and win',
    text: 'Sign in there again as me@acme.com (Acme). None of its work runs there until then.',
  }) // prettier-ignore
  assert.equal(
    otherLoginsSay([{ label: 'Work', login, on: [['mac', 'login:you@acme.com|Acme']] }]),
    'mac has Work signed in as you@acme.com (Acme), not me@acme.com (Acme). Until then none of its work runs there.',
  )
  assert.equal(otherLoginsSay([]), undefined)
})
