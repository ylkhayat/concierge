// Which Work a closed PR is in (app/works.ts): the same one, with the same id, from whichever side it is read.
import './test-port.ts'
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { Pr } from './store.ts'

const { server } = await import('./app/align.ts')
const { config, state } = await import('./store.ts')
const { rememberSaid, workOfMember } = await import('./app/works.ts')
const { ownPick, pickedFor, setOwnPick } = await import('./ownPick.ts')
const { execBoard } = await import('./app/ticketBoard.ts')
server.close()

const pr = (number: number, o: Partial<Pr> = {}) =>
  (state.prs[`o/r#${number}`] = {
    id: `o/r#${number}`,
    repo: 'o/r',
    number,
    title: `pr ${number}`,
    head: `b${number}`,
    base: 'main',
    closed: false,
    ...o,
  } as Pr)
const id = (n: number) => workOfMember(`pr:o/r#${n}`).w.id
beforeEach(() => {
  state.prs = {}
  state.works = {}
  state.workOf = {}
  execBoard.tickets = [{ id: 'AB-1' }, { id: 'AB-2' }] as typeof execBoard.tickets
  pr(99, { title: 'AB-77 so that the repository has tickets' })
})

test('a closed PR and its open sibling, read in turn: one Work, whose id stays and whose memory is whole', () => {
  const stack = [1, 2].map((number) => ({ repo: 'o/r', number })) as Pr['stack']
  pr(1, { stack })
  pr(2, { stack })
  const was = id(1)
  rememberSaid('pr:o/r#1', 'said while it was open')
  state.prs['o/r#1'].closed = true
  for (let i = 0; i < 4; i++) {
    assert.equal(id(2), was)
    assert.equal(id(1), was)
  }
  assert.deepEqual(Object.keys(state.works!), [was])
  assert.deepEqual(
    workOfMember('pr:o/r#1').w.said.map((s) => s.text),
    ['said while it was open'],
  )
  assert.deepEqual(
    workOfMember('pr:o/r#2').members.map((m) => m.label),
    ['#2'],
  )
})

test('a closed PR that names two tickets does not make them one, nor does one linked by hand', () => {
  pr(1, { title: 'AB-1 AB-2 both', closed: true })
  const ids = () => ['ticket:AB-1', 'ticket:AB-2', 'pr:o/r#1', 'pr:o/r#3'].map((k) => workOfMember(k).w.id)
  pr(3)
  ids()
  const was = ids()
  assert.notEqual(was[0], was[1])
  assert.equal(was[2], was[0])
  assert.deepEqual(ids(), was)
  // you link it to another PR: it is in that one's Work, and still in one
  state.works![was[3]].links.push(['pr:o/r#1', 'pr:o/r#3'])
  ids()
  const now = ids()
  assert.equal(now[2], now[3])
  assert.notEqual(now[0], now[1])
  assert.deepEqual(ids(), now)
  assert.equal(Object.keys(state.works!).length, 3)
})

test('an account picked on a ticket is its pull requests’ too, and no other work’s; reading it writes nothing', () => {
  config.level = 'advanced'
  pr(1, { title: 'AB-1 first half' })
  pr(2, { title: 'AB-1 second half' })
  pr(3)
  assert.equal(ownPick('pr:o/r#1'), undefined)
  assert.deepEqual([state.works, state.workOf], [{}, {}])
  const pick = { account: 'claude', model: 'opus' }
  setOwnPick('ticket:AB-1', pick)
  assert.deepEqual(['pr:o/r#1', 'pr:o/r#2', 'ticket:AB-1', 'pr:o/r#3'].map(ownPick), [pick, pick, pick, undefined])
  assert.deepEqual(
    pickedFor('pr:o/r#2').map((m) => m.label),
    ['#1', '#2', 'AB-1'],
  )
  setOwnPick('pr:o/r#2', undefined)
  assert.equal(ownPick('ticket:AB-1'), undefined)
  assert.throws(() => setOwnPick('pr:o/r#404', pick), /no such work/)
  config.level = 'basic'
})
