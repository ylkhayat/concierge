import assert from 'node:assert/strict'
import { test } from 'node:test'
import { publishOf, sayHeld, sayPrs, type PublishFacts } from './publish.ts'

const pr = (n: number, x: Partial<PublishFacts> = {}): PublishFacts => ({ id: `acme/app#${n}`, number: n, ...x })
const id = (n: number) => `acme/app#${n}`

test('what is held is said short, and a list of pull requests stops at a few', () => {
  assert.equal(sayHeld({ fixes: 2, replies: 3 }), '2 fixes · 3 replies')
  assert.equal(sayHeld({ fixes: 1, replies: 1 }), '1 fix · 1 reply')
  assert.equal(sayHeld({ fixes: 0, replies: 2 }), '2 replies')
  assert.equal(sayHeld(undefined), '')
  assert.equal(sayPrs([107]), '#107')
  assert.equal(sayPrs([107, 108, 111]), '#107, #108 and #111')
  assert.equal(sayPrs([1, 2, 3, 4, 5, 6]), '#1, #2, #3 and 3 more')
})

test('one pull request: the sentence names it and counts what goes', () => {
  const p = pr(107, { held: { fixes: 2, replies: 3 } })
  const v = publishOf(p, [p])!
  assert.equal(v.label, 'Publish')
  assert.equal(v.held, '2 fixes · 3 replies')
  assert.equal(v.does, 'Push 2 fixes and post 3 replies on #107.')
  assert.equal(v.did, '2 fixes pushed · 3 replies posted')
  assert.equal(publishOf(pr(1, { held: { fixes: 1, replies: 0 } }), [])!.does, 'Push 1 fix to #1.')
  assert.equal(publishOf(pr(1, { held: { fixes: 0, replies: 1 } }), [])!.does, 'Post 1 reply on #1.')
})

test('nothing held is no button; held but not counted (an older run) still says what goes', () => {
  assert.equal(publishOf(pr(1), []), undefined)
  assert.equal(publishOf(pr(1), [], true)!.does, 'Push the fixes and post the replies on #1.')
})

const stack = [107, 108, 110, 111].map((number) => ({ number }))
const plan = {
  land: { ids: [107, 108, 110, 111].map(id), post: [107, 108, 111].map(id) },
  landing: [] as string[],
}
const four = (over: Partial<PublishFacts> = {}) => [
  pr(107, { stack, plan, held: { fixes: 2, replies: 3 }, ...over }),
  pr(108, { stack, plan, held: { fixes: 1, replies: 1 }, ...over }),
  pr(110, { stack, plan, ...over }),
  pr(111, { stack, plan, held: { fixes: 2, replies: 3 }, ...over }),
]

test('a stack: one button for what is ready, and the one that asks is said to stay as it is', () => {
  const all = four()
  for (const p of all) {
    const v = publishOf(p, all)!
    assert.equal(v.label, 'Publish 3 PRs')
    assert.equal(v.does, 'Push 5 fixes and post 7 replies on #107, #108 and #111.')
    assert.equal(v.also, '#110 is restacked on top, unchanged.')
  }
})

test("a reply of a pull request that still asks stays held; its fix goes, as the server's plan has it", () => {
  const all = four()
  all[2] = { ...all[2], held: { fixes: 1, replies: 4 } }
  const v = publishOf(all[0], all)!
  assert.equal(v.label, 'Publish 4 PRs')
  assert.equal(v.does, 'Push 6 fixes and post 7 replies on #107, #108, #110 and #111.')
})

test('fixes on one and replies on another: each names its own', () => {
  const two = { land: { ids: [id(1), id(2)], post: [id(1), id(2)] }, landing: [] }
  const st = [{ number: 1 }, { number: 2 }]
  const all = [
    pr(1, { stack: st, plan: two, held: { fixes: 1, replies: 0 } }),
    pr(2, { stack: st, plan: two, held: { fixes: 0, replies: 2 } }),
  ]
  assert.equal(publishOf(all[0], all)!.does, 'Push 1 fix to #1 and post 2 replies on #2.')
})

test('what the land does not reach stays held, and a stack that cannot land says which one it waits for', () => {
  const all = four({
    plan: {
      land: { ids: [id(107), id(108)], post: [id(107), id(108)] },
      landing: [],
      stop: { id: id(110), lane: 'busy' },
    },
  })
  assert.equal(publishOf(all[0], all)!.also, '#111 stays held.')
  const none = four({ plan: { landing: [], stop: { id: id(107), lane: 'busy' } } })
  assert.equal(publishOf(none[1], none)!.off, 'Waits for #107: an agent is working on it')
})

test('a land under way and one that failed, on any of its pull requests', () => {
  const all = four({ plan: { landing: [id(107)] } })
  all[0] = { ...all[0], op: { action: 'publish', state: 'running', last: 'git push' } }
  const on = publishOf(all[3], all)!
  assert.ok(on.running)
  assert.equal(on.step, 'git push')
  const p = pr(1, {
    held: { fixes: 1, replies: 0 },
    op: { action: 'publish', state: 'failed', error: 'the branch moved on GitHub\nmore' },
  })
  assert.equal(publishOf(p, [p])!.failed, 'the branch moved on GitHub')
  // another tool's failure is not Publish's
  assert.equal(publishOf({ ...p, op: { action: 'smart-rebase', state: 'failed' } }, [p])!.failed, undefined)
})

test('a branch only behind the one below it: there is nothing to post, and it says so', () => {
  const st = [{ number: 1 }, { number: 2 }]
  const behind = { land: { ids: [id(1), id(2)], post: [] }, landing: [] }
  const all = [pr(1, { stack: st, plan: behind }), pr(2, { stack: st, plan: behind, behindBase: true })]
  assert.equal(publishOf(all[0], all)!.does, 'Restack #2 on the pull request below it. There is nothing to post.')
})
