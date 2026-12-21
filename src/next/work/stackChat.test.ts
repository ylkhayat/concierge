// A stack opened (a click on "Stack of 3"): the box talks to the stack's agent. Its verbs are keyed to the stack's dock target, so
// they are heard only while the stack has the box, and they leave plain words alone: the stack's box sends them (/stacks/drive).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { askOf } from '../dock/assistant.ts'
import { routeCtxOf, type NavCtx } from '../dock/nav.ts'
import { decide } from '../dock/route.ts'
import { subjectOf } from '../dock/subject.ts'
import { dockVerbs, verbsHere } from '../dock/verbs.ts'
import { stackName, stackVerbs } from './stackChat.ts'

const members = [
  { repo: 'acme/app', number: 103 },
  { repo: 'acme/app', number: 107 },
  { repo: 'acme/app', number: 111 },
]
const key = 'stack:acme/app#103'

test('a stack is named by its ticket, else its bottom PR', () => {
  assert.equal(stackName(members, [{ id: 'ENG-412' }]), 'ENG-412')
  assert.equal(stackName(members, []), 'app#103')
})
test('selecting a stack: the box names it and lists its verbs; its words are left to the stack’s agent', () => {
  const v = stackVerbs(key, members, [{ id: 'ENG-412' }])
  assert.match(v.placeholder!, /^Steer stack ENG-412: /)
  assert.deepEqual(v.subject, { kind: 'stack', id: key, label: 'Stack ENG-412' })
  assert.deepEqual(
    v.suggest!.map((s) => s.label),
    ['Land the stack', 'Rebase it on main', 'Split a PR in two', 'Answer the reviews'],
  )
  assert.equal(v.suggest![2].fill, 'split #111 in two: ')
  // no words of its own: the dock lets them go to the agent (the stack's box: POST /stacks/drive)
  assert.equal(v.words, undefined)
  assert.equal(v.command, undefined)
  assert.equal(subjectOf({ key, verbs: verbsHere(v, { dest: 'work', agent: true, key }) }).label, 'Stack ENG-412')
})
test('the stack’s verbs are heard only while the stack has the box', () => {
  const v = stackVerbs(key, members, [])
  assert.equal(verbsHere(v, { dest: 'work', agent: true, key }), v)
  assert.equal(verbsHere(v, { dest: 'work', agent: true, key: 'acme/app#103' }), undefined) // its bottom PR opened
  assert.equal(verbsHere(v, { dest: 'work', agent: false }), undefined) // closed: the list in general
  dockVerbs.publish(v)
  dockVerbs.release('work')
  assert.equal(dockVerbs.get(), v) // (a place's release is not the stack's)
  dockVerbs.release(key)
  assert.equal(dockVerbs.get(), undefined)
})
test('on a stack, `?` and a navigation still win over the agent', () => {
  const go = () => () => {}
  const nav: NavCtx = {
    shell: {
      dest: 'work',
      prs: [{ id: 'acme/app#104', title: 'Fix the cart' }],
      tickets: [],
      dests: [{ id: 'inbox', label: 'Inbox' }],
      settings: [{ id: 'limits', label: 'Limits' }],
      hasList: true,
      goPr: go(),
      goTicket: go(),
      goDest: go(),
      openSettings: go(),
      toList: go(),
      here: go,
    },
  }
  assert.equal(askOf('? what blocks the stack'), 'what blocks the stack')
  assert.equal(decide('open settings', routeCtxOf(nav, 'pr')).action, 'navigate')
  assert.notEqual(decide('land the stack, bottom first', routeCtxOf(nav, 'pr')).action, 'navigate')
})
