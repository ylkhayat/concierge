// The chat box on the Skills pages (chat.ts, next/dock/verbs.ts): words draft a change, from the skill open; on a change they are
// the redraft's note; `/change` drafts one anywhere; `?` and a navigation keep their meaning (the dock asks them first).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { askOf } from '../../next/dock/assistant.ts'
import { routeCtxOf, type NavCtx } from '../../next/dock/nav.ts'
import { decide } from '../../next/dock/route.ts'
import { dockVerbs, verbsHere } from '../../next/dock/verbs.ts'
import { commandAsk, opening, placeholderOf, skillsVerbs, submitOf, wordsAsk, type Ask } from './chat.ts'

const go = () => () => {}
const nav: NavCtx = {
  shell: {
    dest: 'skills',
    prs: [{ id: 'acme/web#104', title: 'Fix the cart' }],
    tickets: [{ id: 'AC-200', title: 'Billing' }],
    dests: [
      { id: 'inbox', label: 'Inbox' },
      { id: 'skills', label: 'Skills' },
      { id: 'agents', label: 'Agents' },
    ],
    settings: [{ id: 'limits', label: 'Limits' }],
    hasList: false,
    goPr: go(),
    goTicket: go(),
    goDest: go(),
    openSettings: go(),
    toList: go(),
    here: go,
  },
}

test('on the Overview or a list, words draft a change', () => {
  assert.deepEqual(wordsAsk('move everything about crit into its own skill', {}), {
    kind: 'draft',
    instruction: 'move everything about crit into its own skill',
  })
})
test('on a skill page, the draft starts from that skill', () => {
  assert.deepEqual(wordsAsk('shorten it', { skill: 'review-pr' }), {
    kind: 'draft',
    instruction: 'shorten it',
    focus: 'review-pr',
  })
})
test('on a change, words are the note of its redraft; while drafting, or once landed, not', () => {
  assert.deepEqual(wordsAsk('keep the examples in revise', { change: { id: 'c1', status: 'ready' } }), {
    kind: 'redraft',
    id: 'c1',
    note: 'keep the examples in revise',
  })
  assert.ok('error' in wordsAsk('x', { change: { id: 'c1', status: 'drafting' } })!)
  assert.deepEqual(wordsAsk('split crit', { change: { id: 'c1', status: 'committed' } }), {
    kind: 'draft',
    instruction: 'split crit',
  })
  assert.equal(wordsAsk('/board', {}), undefined)
})
test('`/change <words>` anywhere; bare, it says how', () => {
  assert.deepEqual(commandAsk('/change split crit'), { kind: 'draft', instruction: 'split crit' })
  assert.deepEqual(commandAsk('/Change split crit', { skill: 'revise' }), {
    kind: 'draft',
    instruction: 'split crit',
    focus: 'revise',
  })
  assert.ok('error' in commandAsk('/change')!)
  assert.equal(commandAsk('/changes'), undefined)
  assert.equal(commandAsk('change split crit'), undefined)
})
test('a question with `?` and a navigation keep their meaning on Skills (the dock asks them first)', () => {
  assert.equal(askOf('? what is crit'), 'what is crit')
  assert.equal(askOf('split crit'), undefined)
  assert.equal(decide('open settings', routeCtxOf(nav, 'skills')).action, 'navigate')
  assert.equal(decide('go to settings', routeCtxOf(nav, 'skills')).action, 'navigate')
  assert.notEqual(decide('move everything about crit into its own skill', routeCtxOf(nav, 'skills')).action, 'navigate')
})
test('the verbs are heard only on their place and only while no agent has the box', () => {
  const v = skillsVerbs(
    {},
    () => {},
    async () => ({}),
  )
  assert.equal(verbsHere(v, { dest: 'skills', agent: false }), v)
  assert.equal(verbsHere(v, { dest: 'inbox', agent: false }), undefined)
  assert.equal(verbsHere(v, { dest: 'skills', agent: true }), undefined)
  // the store tells only when what the box shows changes
  let told = 0
  const off = dockVerbs.subscribe(() => told++)
  dockVerbs.publish(v)
  dockVerbs.publish(
    skillsVerbs(
      {},
      () => {},
      async () => ({}),
    ),
  )
  assert.equal(told, 1)
  dockVerbs.publish(
    skillsVerbs(
      { skill: 'revise' },
      () => {},
      async () => ({}),
    ),
  )
  assert.equal(told, 2)
  dockVerbs.release('inbox')
  assert.ok(dockVerbs.get())
  dockVerbs.release('skills')
  assert.equal(dockVerbs.get(), undefined)
  off()
})
test('what the empty box says, per page', () => {
  assert.match(placeholderOf({}), /^Change your skills/)
  assert.match(placeholderOf({ skill: 'revise' }), /^Change revise/)
  assert.match(placeholderOf({ change: { id: 'c1', status: 'ready' } }), /redraft/)
})
test('a draft is said, written, then opened on Skills (after the move, when typed elsewhere); an error is said', async () => {
  const said: string[] = []
  let moved = 0
  const sent: Ask[] = []
  const s = submitOf(
    { kind: 'draft', instruction: 'split crit' },
    {
      say: (m) => said.push(m),
      go: () => moved++,
      send: async (a) => (sent.push(a), { id: 'c9' }),
    },
  )
  assert.equal(s.kind, 'consume')
  if (s.kind === 'consume') {
    assert.equal(s.clear, true)
    s.run()
  }
  await new Promise((r) => setTimeout(r, 0))
  assert.deepEqual(sent, [{ kind: 'draft', instruction: 'split crit' }])
  assert.equal(moved, 1)
  assert.equal(opening.take(), 'c9')
  assert.equal(said[0], 'Drafting the change across skills')
  const bad = submitOf(
    { kind: 'redraft', id: 'c1', note: 'n' },
    { say: (m) => said.push(m), send: async () => Promise.reject(new Error('It is drafting already')) },
  )
  if (bad.kind === 'consume') bad.run()
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(said.at(-1), 'It is drafting already')
  assert.equal(opening.take(), undefined)
  const no = submitOf({ error: 'Say it' }, { say: (m) => said.push(m), send: async () => ({}) })
  assert.equal(no.kind === 'consume' && no.clear, false)
})
