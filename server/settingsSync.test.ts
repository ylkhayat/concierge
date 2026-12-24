// The settings across machines that are never on together (settingsSync.ts), with a mailbox in memory that keeps the
// rules of the real one: one writer by lease, entries only from it, nobody takes over before having read everything.
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Carry } from './fleet.ts'
import type { Conflict, Settings } from './settingsLog.ts'
import { syncer } from './settingsSync.ts'

class No extends Error {
  status = 409
}
function mailbox() {
  const entries: { seq: number; id: string; machine: string; data: unknown }[] = [],
    asks: { id: string; machine: string; data: unknown }[] = [],
    seen: Record<string, number> = {}
  let lease = { holder: '', term: 0, head: 0 },
    kept = 0 // entries up to here are gone
  const of = (me: string): Carry => {
    seen[me] ??= 0
    const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) // as over a network: nothing shared
    return {
      read: async (after) => ({
        missed: after < kept,
        entries: after < kept ? [] : copy(entries.filter((e) => e.seq > after)),
        lease: { ...lease },
      }),
      async append(term, id, data) {
        if (lease.holder !== me || lease.term !== term) throw new No('not the writer')
        const was = entries.find((e) => e.id === id)
        if (was) return was.seq
        entries.push({ seq: ++lease.head, id, machine: me, data: copy(data) })
        return lease.head
      },
      async seen(seq) {
        seen[me] = Math.max(seen[me], Math.min(seq, lease.head))
      },
      async ask(id, data) {
        if (!asks.some((a) => a.id === id)) asks.push({ id, machine: me, data: copy(data) })
      },
      async asks() {
        if (lease.holder !== me) throw new No('not the writer')
        return copy(asks)
      },
      async done(term, ids) {
        if (lease.holder !== me || lease.term !== term) throw new No('not the writer')
        for (const id of ids)
          asks.splice(
            asks.findIndex((a) => a.id === id),
            1,
          )
      },
      lease: async () => ({ lease: { ...lease }, seen: seen[me] }),
      async take(term) {
        if (seen[me] < lease.head) throw new No('read everything first')
        if (term !== lease.term) throw new No('someone else took it')
        return { ...(lease = { holder: me, term: term + 1, head: lease.head }) }
      },
      async keep(term) {
        if (lease.holder !== me || lease.term !== term) throw new No('not the writer')
        return { ...lease }
      },
    }
  }
  return { of, entries, asks, drop: () => void ((kept = lease.head), (entries.length = 0)), lease: () => lease }
}

const START: Settings = {
  accounts: [{ id: 'gem', label: 'Gemini', kind: 'gemini' }],
  stopAt: 90,
}
/** A machine: its settings, whether it is on (off: the mailbox is out of reach) and whether it runs Concierge. */
function machine(box: ReturnType<typeof mailbox>, me: string, settings: Settings = START) {
  const m = { settings, on: true, writes: false, connected: true }
  const carry = box.of(me),
    off = new Proxy(carry, { get: () => async () => Promise.reject(new Error('the mailbox is out of reach')) })
  const s = syncer({
    carry: () => (m.connected ? (m.on ? carry : off) : undefined),
    me,
    writes: () => m.writes,
    user: () => m.settings,
    replace: (next) => void (m.settings = next),
    file: join(mkdtempSync(join(tmpdir(), 'sync-')), 'settings-sync.json'),
  })
  /** A change made on this machine's page. */
  const set = (next: Settings) => {
    const before = m.settings
    m.settings = next
    s.changed(before, next)
  }
  const account = (patch: object) =>
    set({ ...m.settings, accounts: [{ ...(m.settings.accounts as object[])[0], ...patch }] })
  return Object.assign(m, { s, set, account, label: () => (m.settings.accounts as { label: string }[])[0]?.label })
}
const conflicts = (m: { settings: Settings }) =>
  Object.values((m.settings.syncConflicts ?? {}) as Record<string, Conflict>)

test('one machine renames an account and goes off; the other wakes alone, has the name, and takes over', async () => {
  const box = mailbox(),
    mac = machine(box, 'mac'),
    win = machine(box, 'win')
  win.on = false
  mac.writes = true
  await mac.s.tick()
  mac.account({ label: 'Gemini (work)' })
  await mac.s.tick()
  assert.equal(box.entries.length, 1)
  mac.on = mac.writes = false

  win.on = win.writes = true
  await win.s.tick()
  assert.equal(win.label(), 'Gemini (work)')
  assert.deepEqual([box.lease().holder, box.lease().term], ['win', 2])
  assert.deepEqual([win.s.status().writes, win.s.status().inStep, win.s.status().error], [true, true, undefined])
})

test('a change made while the mailbox was out of reach waits on disk and goes when it is back', async () => {
  const box = mailbox(),
    mac = machine(box, 'mac')
  mac.writes = true
  await mac.s.tick()
  mac.on = false
  mac.set({ ...mac.settings, stopAt: 80 })
  await mac.s.tick()
  assert.deepEqual([mac.s.status().waiting, mac.s.status().error], [1, 'the mailbox is out of reach'])
  mac.on = true
  await mac.s.tick()
  assert.deepEqual([mac.s.status().waiting, box.entries.length], [0, 1])
})

test('each changed the same account while the other was off, different fields: both are kept, nobody is asked', async () => {
  const box = mailbox(),
    mac = machine(box, 'mac'),
    win = machine(box, 'win')
  mac.writes = true
  await mac.s.tick()
  await win.s.tick()
  // mac sets a budget and goes off before it could send it
  mac.on = false
  mac.account({ budget: 5 })
  mac.writes = false
  // win runs Concierge meanwhile, and renames it
  win.writes = true
  await win.s.tick()
  win.account({ label: 'Google' })
  await win.s.tick()
  win.writes = false
  // mac wakes, still with what it had not sent
  mac.on = mac.writes = true
  await mac.s.tick()
  assert.deepEqual(mac.settings.accounts, [{ id: 'gem', label: 'Google', kind: 'gemini', budget: 5 }])
  assert.deepEqual(conflicts(mac), [])
  await win.s.tick()
  assert.deepEqual(win.settings.accounts, mac.settings.accounts)
})

test('each gave the same account a different name: the log keeps one, the other is a conflict on both, and a choice ends it', async () => {
  const box = mailbox(),
    mac = machine(box, 'mac'),
    win = machine(box, 'win')
  mac.writes = true
  await mac.s.tick()
  await win.s.tick()
  mac.on = false
  mac.account({ label: 'Mine' })
  mac.writes = false
  win.writes = true
  await win.s.tick()
  win.account({ label: 'Theirs' })
  await win.s.tick()
  win.writes = false

  mac.on = mac.writes = true
  await mac.s.tick()
  assert.equal(mac.label(), 'Theirs', 'what was in the log first stands')
  assert.deepEqual(
    conflicts(mac).map((c) => [c.key, c.ours, c.theirs, c.fields, c.from]),
    [['accounts/gem', { label: 'Theirs' }, { label: 'Mine' }, ['label'], 'mac']],
  )
  await win.s.tick()
  assert.deepEqual(conflicts(win).length, 1, 'the other machine shows it too')

  // chosen on win, which does not write now: it goes to mac as an ask and comes back as entries
  const id = Object.keys(win.settings.syncConflicts as object)[0]
  assert.equal(win.s.choose(id, 'theirs', win.set), true)
  await win.s.tick()
  await mac.s.tick()
  await win.s.tick()
  for (const m of [mac, win]) assert.deepEqual([m.label(), conflicts(m)], ['Mine', []])
})

test('a machine connected later, after the entries are gone, is given a whole copy by the writer', async () => {
  const box = mailbox(),
    mac = machine(box, 'mac')
  mac.writes = true
  await mac.s.tick()
  mac.account({ label: 'Gemini (work)' })
  mac.set({ ...mac.settings, stopAt: 70 })
  await mac.s.tick()
  box.drop() // read by every machine known then

  const late = machine(box, 'late', { stopAt: 10 })
  await late.s.tick()
  assert.equal(late.s.status().inStep, false, 'not until the copy has come')
  await mac.s.tick()
  await late.s.tick()
  assert.deepEqual(late.settings, mac.settings)
  assert.equal(late.s.status().inStep, true)
})

test('with no mailbox connected nothing is kept and nothing is sent', async () => {
  const box = mailbox(),
    mac = machine(box, 'mac')
  mac.connected = false
  mac.writes = true
  mac.set({ ...mac.settings, stopAt: 80 })
  await mac.s.tick()
  assert.deepEqual([mac.s.status().waiting, box.entries.length, mac.s.carries()], [0, 0, false])
})
