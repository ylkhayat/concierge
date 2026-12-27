import assert from 'node:assert/strict'
import { test } from 'node:test'
import { forWork, launched, launchesNow, listed } from './launches.ts'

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
