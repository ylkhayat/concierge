import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// its own state folder: what the store opens and writes must never reach the real one
process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'rd-machines-'))
const { machines, place, markFull, lookAt, onRoom } = await import('./machines.ts')
const { state } = await import('./store.ts')

test('a run goes back to its machine if it has room, else to the one with the most room; a busy work laptop gets little', () => {
  delete state.settings.workMachine
  const add = (name: string, slots: number, running: number, freeMb = 8000) =>
    machines.set(name, { name, base: `http://${name}:4748`, seen: 0, status: { name, slots, running, freeMb } })
  add('windows', 6, 2)
  add('mac', 1, 0)
  add('old', 4, 4)
  const here = { running: 1, slots: 2, freeMb: 9000 } // this machine (the control plane): 1 of 2
  assert.equal(place(undefined, here, new Map()), 'windows') // 4 free beats 1
  assert.equal(place('mac', here, new Map()), 'mac') // its worktree and session are there
  assert.equal(place('old', here, new Map()), 'windows') // full: elsewhere
  assert.equal(place(undefined, here, new Map([['windows', 6]])), '') // what we already sent counts; then here ('' = this machine)
  assert.equal(place(undefined, { running: 2, slots: 2, freeMb: 9000 }, new Map([['windows', 6]])), 'mac')
  add('windows', 6, 0, 500) // low on memory: skipped
  assert.equal(place(undefined, { running: 2, slots: 2, freeMb: 9000 }, new Map()), 'mac')
  machines.clear()
  assert.equal(place(undefined, { running: 3, slots: 3, freeMb: 9000 }, new Map()), undefined) // nowhere has room
})

test('the work machine takes at most its few agents, none at 0', () => {
  machines.set('mac', {
    name: 'mac',
    base: 'http://mac:4748',
    seen: 0,
    status: { name: 'mac', slots: 4, running: 0, freeMb: 8000 },
  })
  const full = { running: 2, slots: 2, freeMb: 9000 }
  state.settings.workMachine = 'mac'
  state.settings.workSlots = 1
  assert.equal(place(undefined, full, new Map()), 'mac')
  assert.equal(place(undefined, full, new Map([['mac', 1]])), undefined) // its one is taken
  state.settings.workSlots = 0
  assert.equal(place('mac', full, new Map()), undefined) // takes none, even for a run that was there before
  delete state.settings.workMachine
  delete state.settings.workSlots
  machines.clear()
})

test('a run only goes where its account works: the Mac without Ollama gets no Llama run', () => {
  machines.set('mac', {
    name: 'mac',
    base: 'http://mac:4748',
    seen: 0,
    status: { name: 'mac', slots: 4, running: 0, freeMb: 8000, can: ['claude'] },
  })
  const full = { running: 2, slots: 2, freeMb: 9000 }
  assert.equal(place(undefined, full, new Map(), 'claude'), 'mac')
  assert.equal(place(undefined, full, new Map(), 'llama'), undefined)
  assert.equal(place('mac', full, new Map(), 'llama'), undefined) // not even back where it ran before
  machines.clear()
})

test('a run goes only where its repository is checked out', () => {
  const here = { running: 0, slots: 2, freeMb: 9000 }
  machines.set('windows', {
    name: 'windows',
    base: '',
    seen: Date.now(),
    status: { name: 'windows', slots: 4, running: 0, freeMb: 9000, repos: ['a/one'] },
  })
  assert.equal(place(undefined, here, new Map(), undefined, 'a/one'), 'windows')
  assert.equal(place(undefined, here, new Map(), undefined, 'a/two'), '') // not on windows: here
  assert.equal(place(undefined, { ...here, lacks: true }, new Map(), undefined, 'a/two'), undefined) // on neither: nowhere
  machines.delete('windows')
})

test('DECK_SLOTS=0 means no agents here (a hosted server); unset or junk means the cap', async () => {
  const { slotsHere } = await import('./machines.ts')
  const was = process.env.DECK_SLOTS
  try {
    process.env.DECK_SLOTS = '0'
    assert.equal(slotsHere(4), 0)
    process.env.DECK_SLOTS = '2'
    assert.equal(slotsHere(4), 2)
    process.env.DECK_SLOTS = ''
    assert.equal(slotsHere(4), 4)
    process.env.DECK_SLOTS = 'x'
    assert.equal(slotsHere(4), 4)
  } finally {
    if (was === undefined) delete process.env.DECK_SLOTS
    else process.env.DECK_SLOTS = was
  }
})

test('a machine that answered "full" has no room as of now, and one whose run ended is asked at once: what waits is placed on change', async () => {
  const { createServer } = await import('node:http')
  let running = 2
  const win = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ name: 'windows', slots: 2, running, freeMb: 8000 }))
  })
  await new Promise<void>((ok) => win.listen(0, '127.0.0.1', ok))
  const base = `http://127.0.0.1:${(win.address() as import('node:net').AddressInfo).port}`
  machines.set('windows', {
    name: 'windows',
    base,
    seen: 0,
    status: { name: 'windows', slots: 2, running: 0, freeMb: 8000 },
  }) // as last heard: empty
  machines.set('mac', {
    name: 'mac',
    base: 'http://mac:4748',
    seen: 0,
    status: { name: 'mac', slots: 1, running: 0, freeMb: 8000 },
  })
  const full = { running: 2, slots: 2, freeMb: 9000 }
  assert.equal(place(undefined, full, new Map()), 'windows')
  // it answered the run with "full", and said how it stands: the next placing goes elsewhere, no minute waited
  markFull('windows', { name: 'windows', slots: 2, running: 2, freeMb: 8000 })
  assert.equal(place(undefined, full, new Map()), 'mac')
  // an older worker says only that it is full: taken as no room until it is asked again
  machines.set('old', {
    name: 'old',
    base: 'http://old:4748',
    seen: 0,
    status: { name: 'old', slots: 4, running: 1, freeMb: 8000 },
  })
  markFull('old')
  markFull('mac')
  assert.equal(place(undefined, full, new Map()), undefined)
  // one of its runs ended: asked now, and the queue is told the moment it has more room than it had
  let told = 0
  onRoom(() => {
    told++
  })
  await lookAt('windows')
  assert.equal(told, 0) // still full
  running = 1
  await lookAt('windows')
  assert.equal(told, 1)
  assert.equal(place(undefined, full, new Map()), 'windows')
  await lookAt('windows')
  assert.equal(told, 1) // no more room than before: nothing to place again
  onRoom(() => {})
  machines.clear()
  win.close()
})

test('a machine that goes to sleep is signed in as it last said: a notice about it is not written anew', async () => {
  const { createServer } = await import('node:http')
  const { mkdirSync, writeFileSync } = await import('node:fs')
  const { fleet } = await import('./fleet.ts')
  const { STATE_DIR } = await import('./paths.ts')
  const { otherLogins, refresh, signInsThere } = await import('./machines.ts')
  const me = fleet.machine
  fleet.machine = 'here'
  machines.clear()
  const who = { claude: 'token:abc' }
  const mac = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json', connection: 'close' })
    res.end(JSON.stringify({ name: 'mac', slots: 2, running: 0, freeMb: 8000, who, lapsed: ['person'] }))
  })
  await new Promise<void>((ok) => mac.listen(0, '127.0.0.1', ok))
  try {
    const { port } = mac.address() as { port: number }
    mkdirSync(join(STATE_DIR, 'hosts'), { recursive: true })
    writeFileSync(join(STATE_DIR, 'hosts', 'mac.json'), JSON.stringify({ worker: `http://127.0.0.1:${port}` }))
    await refresh()
    assert.ok(machines.get('mac')?.status)
    const awake = [otherLogins('claude', 'login:me@acme.com|Acme'), signInsThere()]
    assert.deepEqual(awake[0], [['mac', 'token:abc']])
    await new Promise((ok) => mac.close(ok))
    await refresh()
    assert.equal(machines.get('mac')?.status, undefined) // asleep: it takes no work
    assert.deepEqual([otherLogins('claude', 'login:me@acme.com|Acme'), signInsThere()], awake)
    assert.deepEqual(otherLogins('claude', 'token:abc'), []) // signed in as the account's own login: no notice
  } finally {
    mac.close()
    machines.clear()
    fleet.machine = me
  }
})
