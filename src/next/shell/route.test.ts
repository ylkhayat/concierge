import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arrangementOf, kindOfId, pathOf, routeOf } from './route.ts'

test("today's addresses open where their content lives in the new shell", () => {
  assert.deepEqual(routeOf('/review', '#acme%2Fapp%2312'), {
    dest: 'work',
    selected: 'acme/app#12',
    kind: 'pr',
    design: 'map',
  })
  assert.deepEqual(routeOf('/ship', '#AC-1'), { dest: 'work', selected: 'AC-1', kind: 'ticket', design: 'map' })
  assert.deepEqual(routeOf('/exec', ''), { dest: 'work', selected: undefined, kind: 'ticket', design: 'map' })
  assert.equal(routeOf('/running', '').dest, 'agents')
  assert.equal(routeOf('/standup', '').dest, 'standup')
  assert.equal(routeOf('/skills', '').dest, 'skills')
  assert.equal(routeOf('/plans', '').dest, 'plans')
  assert.deepEqual(routeOf('/design/tokens', '#repo%3Aacme%2Fapp'), {
    dest: 'design',
    selected: 'repo:acme/app',
    design: 'tokens',
  })
  assert.deepEqual(routeOf('/review', '#codebase%3Aacme%2Fapp'), {
    dest: 'codebase',
    selected: 'acme/app',
    design: 'map',
  })
  assert.equal(routeOf('/read', '#acme%2Fapp%2312').dest, 'work')
})

test('the bare address and /inbox are home, with or without something open', () => {
  assert.deepEqual(routeOf('/', ''), { dest: 'inbox', selected: undefined, design: 'map' })
  assert.deepEqual(routeOf('/inbox', '#AC-7'), { dest: 'inbox', selected: 'AC-7', design: 'map' })
  assert.equal(routeOf('/', '#acme%2Fapp%2312').selected, 'acme/app#12')
  assert.equal(routeOf('/nowhere', '').dest, 'inbox')
})

test('an address is read back as it was written, and a broken hash is no crash', () => {
  for (const [dest, sel] of [
    ['inbox', 'acme/app#12'],
    ['work', 'AC-1'],
    ['work', 'stack:acme/app#3'],
    ['codebase', 'acme/app'],
    ['design', 'repo:acme/app'],
  ] as const) {
    const [path, hash = ''] = pathOf(dest, sel, 'components').split('#')
    const r = routeOf(path, hash && `#${hash}`)
    assert.deepEqual([r.dest, r.selected], [dest, sel])
  }
  assert.equal(pathOf('design', undefined, 'tokens'), '/design/tokens')
  assert.equal(pathOf('agents'), '/running')
  assert.equal(routeOf('/inbox', '#%E0%A4%A').dest, 'inbox')
})

test('an id says whether it is a pull request or a ticket before the lists do', () => {
  assert.deepEqual(['acme/app#12', 'stack:acme/app#3', 'AC-1', 'stack:ticket:AC-1'].map(kindOfId), [
    'pr',
    'pr',
    'ticket',
    'ticket',
  ])
})

test('four arrangements, by the width of the app itself', () => {
  assert.deepEqual([640, 699, 700, 1099, 1100, 1699, 1700, 2560].map(arrangementOf), [
    'narrow',
    'narrow',
    'mid',
    'mid',
    'wide',
    'wide',
    'ultra',
    'ultra',
  ])
})

test('an agent selected on the Agents view is kept in the address', () => {
  assert.equal(routeOf('/running', '#pr%3Aacme%2Fweb%236001').selected, 'pr:acme/web#6001')
  assert.equal(pathOf('agents', 'exec:run-1'), '/running#exec%3Arun-1')
})
