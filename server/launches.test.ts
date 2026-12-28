import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EventEmitter } from 'node:events'
import { isTimeout } from './errors.ts'
import { PassThrough } from 'node:stream'
import { addSecret } from './scrub.ts'
import {
  endLate,
  forWork,
  launched,
  launchesNow,
  launchOf,
  LIMIT_MS,
  listed,
  QUIET_MS,
  quietOf,
  watchers,
  type Line,
} from './launches.ts'

test('a run is in the register from its start to its end, once', () => {
  const before = launchesNow().length
  const end = launched({ purpose: 'explain', provider: 'claude' })
  assert.equal(launchesNow().length, before + 1)
  end()
  end() // (close after error: ending twice is ending once)
  assert.equal(launchesNow().length, before)
})

test('what a run works for is said where the work starts, and holds across an await', async () => {
  let end = () => {}
  await forWork({ label: 'Mapping apps/web' }, async () => {
    await new Promise((r) => setTimeout(r, 1))
    end = launched({ purpose: 'small', provider: 'claude' })
  })
  const l = launchesNow().at(-1)!
  assert.equal(l.work?.label, 'Mapping apps/web')
  assert.equal(listed(l), true) // (a quick call somebody named is work to show)
  end()
})

test('a quick call nobody named is counted, never listed; a run that names its target is found by it', () => {
  const quick = launched({ purpose: 'small', provider: 'claude' })
  assert.equal(listed(launchesNow().at(-1)!), false)
  quick()
  const probe = launched({ provider: 'claude' }) // (no purpose said: a probe)
  assert.equal(listed(launchesNow().at(-1)!), false)
  probe()
  const plan = launched({ purpose: 'planner', provider: 'claude', key: 'plan:p1' })
  const l = launchesNow().at(-1)!
  assert.equal(l.work?.key, 'plan:p1')
  assert.equal(listed(l), true)
  plan()
  // (said where the work starts and by the caller: the key is the caller's, the words are the work's)
  const both = forWork({ label: 'Planning' }, () =>
    launched({ purpose: 'planner', provider: 'claude', key: 'plan:p2' }),
  )
  assert.deepEqual(launchesNow().at(-1)!.work, { key: 'plan:p2', label: 'Planning' })
  both()
  // (a worker's run for no named run: nothing said, so nothing is claimed)
  const bare = forWork({ key: undefined }, () => launched({ purpose: 'agent', provider: 'claude' }))
  assert.deepEqual(launchesNow().at(-1)!.work, {})
  bare()
})

test('a run that passes the limit of its purpose is ended, and whoever waits gets a timeout; one with no limit is left alone', async () => {
  const run = () => {
    const child = Object.assign(new EventEmitter(), { killed: 0, kill: () => (child.killed++, true) })
    const said: unknown[] = []
    child.on('error', (e) => said.push(e))
    return { child, said }
  }
  const late = run(),
    ended = run(),
    agent = run(),
    unsaid = run()
  endLate(late.child, 'small', 20)
  endLate(ended.child, 'small', 20)
  ended.child.emit('close')
  endLate(agent.child, 'agent')
  endLate(unsaid.child, undefined, 20)
  await new Promise((r) => setTimeout(r, 60))
  assert.equal(late.child.killed, 1)
  assert.ok(isTimeout(late.said[0]))
  for (const r of [ended, agent, unsaid]) assert.deepEqual([r.child.killed, r.said], [0, []])
  assert.equal(LIMIT_MS.agent, undefined) // a pull request's or a ticket's run keeps the limits of its own watch
})

test('a run’s stream is read beside its caller: no line is lost to the caller, and its last step and answer are known', async () => {
  const seen: string[] = [],
    heard: Line[] = [],
    w = {
      started: () => void seen.push('started'),
      said: (_: unknown, m: Line) => void heard.push(m),
      ended: (_: unknown, e?: Error) => void seen.push(`ended ${e?.message ?? 'well'}`),
    }
  watchers.push(w)
  const out = new PassThrough(),
    line = (m: object) => out.write(`${JSON.stringify(m)}\n`)
  const end = launched({ purpose: 'agent', provider: 'claude', key: 'acme/app#7', out })
  line({ type: 'system', subtype: 'init' })
  await new Promise((r) => setTimeout(r, 5))
  assert.equal(heard.length, 0) // (nobody reads it yet: it waits in the pipe)
  let got = ''
  out.on('data', (c) => (got += c))
  line({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'pnpm test' } }] },
  })
  line({
    type: 'assistant',
    parent_tool_use_id: 'x',
    message: { content: [{ type: 'tool_use', name: 'Read', input: {} }] },
  })
  await new Promise((r) => setTimeout(r, 5))
  const l = launchOf('acme/app#7')!
  assert.equal(got.split('\n').length - 1, 3)
  assert.equal(heard.length, 3)
  assert.equal(l.did, 'pnpm test') // (its own step, not its helper's)
  l.asked = { at: new Date().toISOString() }
  line({ type: 'assistant', message: { content: [{ type: 'text', text: 'The suite is slow.' }] } })
  await new Promise((r) => setTimeout(r, 5))
  assert.equal(l.asked.answer, 'The suite is slow.')
  // (no secret reaches a page: neither whole nor cut in two by the length kept)
  addSecret('sk-live-0123456789abcdef')
  l.asked = { at: new Date().toISOString() }
  const cmd = `${'x'.repeat(150)} sk-live-0123456789abcdef`
  line({
    type: 'assistant',
    message: {
      content: [
        { type: 'text', text: `I am calling it with ${'y'.repeat(570)} sk-live-0123456789abcdef` },
        { type: 'tool_use', name: 'Bash', input: { command: cmd } },
      ],
    },
  })
  await new Promise((r) => setTimeout(r, 5))
  assert.equal(`${l.did} ${l.asked.answer}`.includes('sk-'), false)
  end(new Error('it broke'))
  assert.deepEqual(seen, ['started', 'ended it broke'])
  watchers.splice(watchers.indexOf(w), 1)
})

test('a run silent in the middle of its turn is not responding; one whose turn is over only waits', async () => {
  const end = launched({ purpose: 'agent', provider: 'claude', key: 'acme/app#8', busy: async () => false })
  const l = launchOf('acme/app#8')!,
    from = Date.parse(l.heardAt)
  l.did = 'pnpm test'
  assert.deepEqual(await quietOf(l, from + QUIET_MS - 1), {})
  assert.deepEqual(await quietOf(l, from + QUIET_MS), { quiet: { since: l.heardAt, did: 'pnpm test' } })
  l.resting = true
  assert.deepEqual(await quietOf(l, from + QUIET_MS), {})
  end()
  assert.equal(launchOf('acme/app#8'), undefined)
})

test('a run busy in one long command is at work, however long it says nothing: which command, and since when', async () => {
  let busy: boolean | Promise<boolean> = true
  const out = new PassThrough(),
    line = async (m: object) => {
      out.write(`${JSON.stringify(m)}\n`)
      await new Promise((r) => setTimeout(r, 5))
    }
  const end = launched({ purpose: 'agent', provider: 'claude', key: 'acme/app#9', out, busy: async () => busy })
  out.on('data', () => {})
  const l = launchOf('acme/app#9')!
  const use = { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'pnpm test --run' } }
  await line({ type: 'assistant', message: { content: [use] } })
  const at = l.heardAt,
    late = Date.parse(at) + QUIET_MS
  assert.deepEqual(await quietOf(l, late), { runs: { since: at, cmd: 'pnpm test --run' } })
  // nothing runs under it any more, though its command never came back: that is not responding
  busy = false
  assert.deepEqual(await quietOf(l, late), { quiet: { since: at, did: 'pnpm test --run' } })
  // its command ended: what runs under it now is not that one, so none is named
  busy = true
  await line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1' }] } })
  assert.deepEqual(await quietOf(l, Date.parse(l.heardAt) + QUIET_MS), { runs: { since: l.heardAt } })
  // a check that never answers is no reason to say it hangs, nor to keep the page waiting
  busy = new Promise(() => {})
  assert.deepEqual(await quietOf(l, Date.parse(l.heardAt) + QUIET_MS, 10), { runs: { since: l.heardAt } })
  end()
})
