// The chat box on the Skills pages (chat.ts, next/dock/verbs.ts): words draft a change, from the skill open; on a change they are
// the redraft's note; `/change` drafts one anywhere; `?` and a navigation keep their meaning (the dock asks them first).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { askOf } from '../../next/dock/assistant.ts'
import { routeCtxOf, type NavCtx } from '../../next/dock/nav.ts'
import { decide } from '../../next/dock/route.ts'
import { dockVerbs, verbsHere } from '../../next/dock/verbs.ts'
import { commandAsk, escapeOf, opening, placeholderOf, skillsVerbs, submitOf, wordsAsk, type Ask } from './chat.ts'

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
test('on a skill, an instruction for it edits it in place; one that reaches other skills is a change of its own', () => {
  const here = { skill: 'review-pr' },
    names = ['review-pr', 'revise', 'crit']
  assert.deepEqual(wordsAsk('shorten it', here, names), { kind: 'edit', skill: 'review-pr', wish: 'shorten it' })
  assert.equal(wordsAsk('shorten review-pr', here, names)?.['kind' as never], 'edit')
  for (const t of [
    'move its crit-legacy part into its own skill',
    'move the exchange part to revise',
    'shorten it and all my skills',
    'split it into two skills',
  ])
    assert.deepEqual(wordsAsk(t, here, names), { kind: 'draft', instruction: t, focus: 'review-pr' }, t)
})
test('a question never starts work: it is left to the cursor, on every Skills page', () => {
  for (const here of [
    {},
    { skill: 'globex-exec' },
    { source: { key: 's', name: 'agent-skills' } },
    { change: { id: 'c1', status: 'ready' } },
    { change: { id: 'c1', status: 'drafting' } },
  ])
    for (const q of ['why is lean so low?', 'what changed in v3', 'explain the findings'])
      assert.equal(wordsAsk(q, here), undefined, q)
  assert.equal(wordsAsk('lean is low', { skill: 'globex-exec' }), undefined) // (unclear: answered, not acted on)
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
  assert.match(placeholderOf({}), /^Ask about your skills/)
  assert.match(placeholderOf({ skill: 'revise' }), /^Ask about revise/)
  assert.match(placeholderOf({ change: { id: 'c1', status: 'ready' } }), /redraft/)
})
test('someone else’s skill or source is asked about, never changed; a source still syncs', () => {
  const skill = { skill: 'tdd', others: true },
    source = { source: { key: 'a-b', name: 'a/b' }, others: true }
  assert.equal(placeholderOf(skill), 'Ask about tdd')
  assert.equal(placeholderOf(source), 'Ask about a/b')
  assert.match((wordsAsk('shorten its first steps', skill) as { error: string }).error, /someone else/)
  assert.match((wordsAsk('shorten every skill', source) as { error: string }).error, /someone else/)
  assert.deepEqual(wordsAsk('sync it now', source), { kind: 'sync', source: 'a-b' })
  assert.deepEqual(commandAsk('/change split crit', skill), { kind: 'draft', instruction: 'split crit' })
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

// ── a source selected (its name in the Yours list, clicked): what the box talks to ────────────────────────────────────────
const src = { key: 'src:agent-skills', name: 'ylkhayat/agent-skills' }
test('a source selected: words draft a change in that source only', () => {
  assert.deepEqual(wordsAsk('move crit-review here', { source: src }), {
    kind: 'draft',
    instruction: 'move crit-review here',
    sources: ['src:agent-skills'],
  })
  // “sync it now” is the source's sync, not a change
  for (const t of ['sync it now', 'Sync', 'check for updates', 'sync now.'])
    assert.deepEqual(wordsAsk(t, { source: src }), { kind: 'sync', source: 'src:agent-skills' }, t)
  assert.equal((wordsAsk('sync the skills that mention crit', { source: src }) as Ask).kind, 'draft')
  // without a source, “sync it now” is words like any other (no subject is ever read from words)
  assert.equal((wordsAsk('sync it now', {}) as Ask).kind, 'draft')
})
test('a source selected: the box names it, its suggestions are its own, the chip has it, General clears it', () => {
  let cleared = 0
  const v = skillsVerbs(
    { source: src },
    () => {},
    async () => ({}),
    { clear: () => cleared++ },
  )
  assert.match(v.placeholder!, /^Ask about ylkhayat\/agent-skills, or change it: /)
  assert.deepEqual(
    v.suggest!.map((s) => s.id),
    ['source-sync', 'source-upstream', 'source-move'],
  )
  assert.equal(v.suggest![1].fill.startsWith('?'), true) // what changed upstream: the assistant's
  assert.deepEqual(v.subject, { kind: 'source', id: 'src:agent-skills', label: 'ylkhayat/agent-skills' })
  v.clear!()
  assert.equal(cleared, 1)
  // nothing selected: the page in general, nothing to clear
  const g = skillsVerbs(
    {},
    () => {},
    async () => ({}),
    { clear: () => cleared++ },
  )
  assert.equal(g.subject, undefined)
  assert.equal(g.clear, undefined)
})
test('a source selected: the words go as a draft with that source; sync runs the sync', async () => {
  const sent: unknown[] = []
  let synced = ''
  const v = skillsVerbs(
    { source: src },
    () => {},
    async (a) => (sent.push(a), {}),
    { sync: async (k) => void (synced = k) },
  )
  const s = v.words!('split crit out')
  assert.equal(s?.kind, 'consume')
  if (s?.kind === 'consume') s.run()
  const y = v.words!('sync it now')
  if (y?.kind === 'consume') y.run()
  await new Promise((r) => setTimeout(r, 0))
  assert.deepEqual(sent, [{ kind: 'draft', instruction: 'split crit out', sources: ['src:agent-skills'] }])
  assert.equal(synced, 'src:agent-skills')
})
test('Esc drops a source selected (the box then talks to Skills), or a skill; narrow, it is back to the list', () => {
  assert.equal(escapeOf({ beside: true, pane: 'list', source: src }), 'clear')
  assert.equal(escapeOf({ beside: true, pane: 'detail', skill: 'revise' }), 'clear')
  assert.equal(escapeOf({ beside: true, pane: 'list' }), undefined) // nothing selected: Esc is not the page's
  assert.equal(escapeOf({ beside: false, pane: 'detail', source: src }), 'list')
  assert.equal(escapeOf({ beside: false, pane: 'list', source: src }), undefined)
  // what is left once it is dropped: no subject, so the chip is Skills in general
  assert.equal(
    skillsVerbs(
      {},
      () => {},
      async () => ({}),
    ).subject,
    undefined,
  )
})
test('the existing selections keep their words, and are the subject in their turn: a change, then a skill', () => {
  const both = { skill: 'revise', change: { id: 'c1', status: 'ready', title: 'Split out crit' }, source: src }
  assert.equal(
    skillsVerbs(
      both,
      () => {},
      async () => ({}),
    ).subject?.label,
    'Change: Split out crit',
  )
  assert.equal((wordsAsk('keep it', both) as Ask).kind, 'redraft')
  assert.equal(
    skillsVerbs(
      { skill: 'revise' },
      () => {},
      async () => ({}),
    ).subject?.label,
    'revise',
  )
  assert.deepEqual(wordsAsk('shorten it', { skill: 'revise' }), { kind: 'edit', skill: 'revise', wish: 'shorten it' })
})
