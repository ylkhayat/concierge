// A fix's patch text kept apart from the fix (patches.ts): nothing of it is lost on the way, whichever version wrote the
// state or follows this machine, and a fix that only changes state no longer carries it.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { StateDb } from './db.ts'
import type { Fix } from './worktree/fixes.ts'

// what a patch may hold: a last line that is one space, no newline at the end, characters outside Latin-1, line
// separators, half a surrogate pair, and the word the fix's own text is looked for by
const TEXTS: Record<string, string> = {
  f1: 'From a\n@@ -1 +1 @@\n-a\n+b → "patch": 1\n ',
  f2: `\u2028\u2029\u0000 \ud83d é 🙂\\"\n`,
  f3: `${'+ a line — of code\n'.repeat(60_000)}`,
  f4: '',
}
const fix = (id: string, o: Partial<Fix> = {}): Fix => ({
  id,
  pr: 'o/r#1',
  head: 'a',
  base: 'b',
  commits: [`c-${id}`],
  subjects: [`"patch": of ${id}`],
  patch: TEXTS[id],
  run: 'o/r#1',
  at: '2026-01-01T00:00:00Z',
  state: 'pending',
  ...o,
})
const home = mkdtempSync(join(tmpdir(), 'rd-patches-')),
  dir = join(home, 'concierge')
process.env.XDG_STATE_HOME = home
mkdirSync(dir, { recursive: true })
// a state as the version before left it: each fix with its text in it
const before = [
  ...Object.keys(TEXTS).map((id) => ({ key: `fixes/${id}`, value: JSON.stringify(fix(id)) })),
  { key: 'prs/o/r#1', value: JSON.stringify({ id: 'o/r#1', title: 'one', closed: false }) },
]
{
  const old = new StateDb(join(dir, 'state.db'))
  old.write(before)
  old.close()
}
const { applyRemote, db, patchOf, saveFirst, saveNow, SNAPSHOTS, state } = await import('./store.ts')
const { changesSince } = await import('./replica.ts')
const entry = (key: string) => JSON.parse(db.get(key) ?? 'null')
const texts = (ids = Object.keys(TEXTS)) => Object.fromEntries(ids.map((id) => [id, patchOf(state.fixes![id])]))
/** A state as the version before holds it, by key, whatever the order inside an entry. */
const held = (entries: Iterable<[string, string | null]>) =>
  Object.fromEntries([...entries].map(([k, v]) => [k, JSON.parse(v ?? 'null')]))

test("a state from the version before: each fix's text moves to an entry of its own, to the character, and a copy is kept first", () => {
  assert.deepEqual(texts(), TEXTS)
  for (const id of Object.keys(TEXTS)) {
    const { patch: _, ...rest } = fix(id)
    assert.deepEqual(state.fixes![id], rest) // all else it says, as it was
    assert.deepEqual(entry(`fixes/${id}`), rest)
    assert.equal(entry(`patches/${id}`), TEXTS[id])
  }
  assert.equal((state as Record<string, unknown>).patches, undefined) // and not held in memory
  const copies = readdirSync(SNAPSHOTS).filter((f) => f.startsWith('before-patch-move.'))
  assert.equal(copies.length, 1)
  const copy = new StateDb(join(SNAPSHOTS, copies[0]))
  assert.deepEqual(copy.all(), new Map(before.map((e) => [e.key, e.value])))
  copy.close()
})

test('a new fix is written with its text in one save; from then on it changes without it', () => {
  state.fixes!.f5 = fix('f5', { patch: TEXTS.f3 })
  assert.equal(patchOf(state.fixes!.f5), TEXTS.f3)
  let head = db.head()
  saveFirst('fixes/f5')
  assert.deepEqual(
    db.since(head).map((c) => c.key),
    ['patches/f5', 'fixes/f5'], // the text first: whoever takes only a part of this never has a fix without it
  )
  assert.equal('patch' in state.fixes!.f5, false)
  assert.equal(patchOf(state.fixes!.f5), TEXTS.f3)

  head = db.head()
  Object.assign(state.fixes!.f5, { state: 'landed', endedAt: '2026-01-02T00:00:00Z' })
  saveFirst('fixes/f5')
  const said = db.since(head)
  assert.deepEqual(
    said.map((c) => c.key),
    ['fixes/f5'],
  )
  assert.ok(said[0].value!.length < 1000)
  head = db.head()
  saveNow() // everything read: nothing left to write
  assert.equal(db.head(), head)

  // made again from its commits (fixes.ts repair): the new text takes the old one's place
  state.fixes!.f5.patch = 'made again\n'
  saveFirst('fixes/f5')
  assert.equal(patchOf(state.fixes!.f5), 'made again\n')
  // and one that goes takes its text with it
  delete state.fixes!.f5
  saveFirst('fixes/f5')
  assert.equal(db.get('patches/f5'), undefined)
})

test('a machine on the version before that follows this one is sent whole fixes, all at once or change by change', () => {
  const want = held(before.map((e) => [e.key, e.value]))
  const all = changesSince(0)
  assert.deepEqual(held(all.full!.filter(([k]) => /^(fixes|patches|prs)\//.test(k))), want)
  // and it compares what it holds, which are other entries than these: the digest is of those
  const theirs = new StateDb(':memory:')
  const holds = (entries: [string, string][]) => theirs.replace(new Map(entries))
  holds(all.full!)
  assert.equal(all.digest, theirs.digest())
  assert.notEqual(all.digest, db.digest())

  const follower = new StateDb(':memory:')
  follower.replace(new Map(all.full))
  const from = all.head
  state.fixes!.f6 = fix('f6', { patch: TEXTS.f1 })
  saveFirst('fixes/f6')
  state.fixes!.f6.patch = TEXTS.f2 // its text alone
  state.fixes!.f1.state = 'landed' // its state alone
  saveFirst('fixes/f6', 'fixes/f1')
  delete state.fixes!.f2
  saveFirst('fixes/f2')
  const next = changesSince(from, all.epoch)
  follower.write(next.changes!)
  assert.equal(next.digest, follower.digest())
  const now = held([...follower.all()].filter(([k]) => /^(fixes|patches)\//.test(k)))
  assert.deepEqual(now, {
    'fixes/f1': fix('f1', { state: 'landed' }),
    'fixes/f3': fix('f3'),
    'fixes/f4': fix('f4'),
    'fixes/f6': fix('f6', { patch: TEXTS.f2 }),
  })
  follower.close()
  // one on this version takes the entries as they are
  const same = changesSince(0, undefined, 0, 0, undefined, 1)
  assert.deepEqual(new Map(same.full), db.all())
  assert.equal(same.digest, db.digest())
})

test('following a machine on the version before: its whole fixes are taken apart as they come, and nothing is held twice', () => {
  applyRemote([{ key: 'fixes/f7', value: JSON.stringify(fix('f7', { patch: TEXTS.f2 })) }])
  assert.equal(patchOf(state.fixes!.f7), TEXTS.f2)
  assert.equal(entry('fixes/f7').patch, undefined)
  applyRemote([{ key: 'fixes/f7', value: null }])
  assert.equal(db.get('patches/f7'), undefined)

  // its whole state: what it has, no more
  const theirs = before.filter((e) => e.key !== 'fixes/f4')
  applyRemote([], new Map(theirs.map((e) => [e.key, e.value])))
  assert.deepEqual(texts(['f1', 'f2', 'f3']), { f1: TEXTS.f1, f2: TEXTS.f2, f3: TEXTS.f3 })
  assert.deepEqual([...db.all().keys()].filter((k) => k.startsWith('patches/')).sort(), [
    'patches/f1',
    'patches/f2',
    'patches/f3',
  ])
  const again = applyRemote([], new Map(theirs.map((e) => [e.key, e.value])))
  assert.deepEqual(again, []) // the same state again changes nothing
})

test('a fix whose text is gone is left out of a Publish and says so: never landed as nothing', async () => {
  const { landFixes } = await import('./worktree/land.ts')
  const { execFileSync } = await import('node:child_process')
  const root = mkdtempSync(join(tmpdir(), 'rd-patches-git-')),
    git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: root })
  git('init', '-q', '-b', 'a')
  git('commit', '-q', '--allow-empty', '-m', 'one')
  git('remote', 'add', 'origin', root)
  const { patch: _, ...gone } = fix('gone')
  const r = await landFixes(root, [{ number: 1, head: 'a' }], [[gone]], () => {})
  assert.equal(r.outcomes[0].state, 'failed')
  assert.match(r.outcomes[0].why!, /missing/)
})
