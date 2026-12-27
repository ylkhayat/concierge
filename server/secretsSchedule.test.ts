import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Hono } from 'hono'
import { generateX25519Identity, identityToRecipient } from 'age-encryption'
import { keyFileText, namesIn, newKeyPair, openBackup } from '../shared/ageKeys.ts'
import { encryptFor, mergeSecrets } from './secretsBackup.ts'
import { backupPath, backupProblem, KEEP, makeBackups, secretsBackupRoutes } from './secretsSchedule.ts'
import { state } from './store.ts'

const CANARY = 'canary-sk-9876543210-DO-NOT-LEAK'
const setup = async (withKey = true) => {
  const root = mkdtempSync(join(tmpdir(), 'sched-')),
    file = join(root, 'secrets.json'),
    dir = join(root, 'backups')
  const identity = await generateX25519Identity() // throwaway
  let recipient: string | undefined = withKey ? await identityToRecipient(identity) : undefined
  writeFileSync(file, JSON.stringify({ shared: { GITHUB_TOKEN: { value: CANARY, at: 'x' } } }))
  const b = makeBackups({ file: () => file, dir: () => dir, recipient: () => recipient })
  return { root, file, dir, identity, b, setRecipient: async () => (recipient = await identityToRecipient(identity)) }
}

test('the scheduler writes encrypted files, never plain, and keeps the newest 20', async () => {
  const { dir, b, identity } = await setup()
  for (let i = 0; i < KEEP + 5; i++) await b.run(new Date(Date.UTC(2026, 0, 1, 0, 0, i)))
  const names = readdirSync(dir).sort()
  assert.equal(names.length, KEEP)
  assert.ok(names.every((n) => /^secrets-\d{8}-\d{6}\.json\.age$/.test(n)))
  assert.equal(names[0], 'secrets-20260101-000005.json.age') // the oldest five went
  for (const n of names) assert.equal(readFileSync(join(dir, n)).includes(CANARY), false)
  const opened = await openBackup(identity, readFileSync(join(dir, names[0])))
  assert.deepEqual(namesIn(opened), ['shared.GITHUB_TOKEN'])
})

test('no recipient, no write; saving a recipient makes the first backup at once', async () => {
  const { dir, b, setRecipient, file } = await setup(false)
  assert.equal(await b.run(), undefined)
  await b.tick()
  await b.tick()
  assert.deepEqual(b.list(), [])
  assert.throws(() => readdirSync(dir)) // not even the folder
  await setRecipient() // what the config route does, then runs one
  assert.ok(await b.run())
  assert.equal(b.list().length, 1)
  assert.ok(file)
})

test('a change to the keys file is backed up once it has been still for a turn', async () => {
  const { dir, b, file } = await setup()
  await b.tick() // first sight
  await b.tick() // unchanged: backed up
  assert.equal(readdirSync(dir).length, 1)
  await b.tick()
  assert.equal(readdirSync(dir).length, 1) // nothing new, nothing written
  writeFileSync(file, JSON.stringify({ sentryToken: 'x' }))
  utimesSync(file, new Date(), new Date(Date.now() + 5000))
  await b.tick() // just changed: wait a turn (debounce)
  assert.equal(b.list().length, 1)
  await new Promise((r) => setTimeout(r, 1100)) // the next backup gets its own second in its name
  await b.tick()
  assert.equal(b.list().length, 2)
})

test('a backup that can’t be written is one alert, whatever its tries, and clears once one is written', async () => {
  const { root, file, identity } = await setup()
  const recipient = await identityToRecipient(identity)
  const dir = join(root, 'closed', 'backups')
  writeFileSync(join(root, 'closed'), '') // a file where the folder should be: nothing can be made in it
  let key: string | undefined = recipient
  const b = makeBackups({ file: () => file, dir: () => dir, recipient: () => key, told: backupProblem })
  const updates = () => state.alerts?.['system:secrets-backup']?.updates ?? []
  await b.tick()
  for (let i = 0; i < 3; i++) await assert.rejects(b.tick())
  await assert.rejects(b.run(new Date('2026-01-01T00:00:00Z'))) // another name, the same problem
  assert.deepEqual(
    updates().map((u) => u.tone),
    ['warn'],
  )
  assert.match(updates()[0].text, /keys.*backups.*ENOTDIR/)
  rmSync(join(root, 'closed'))
  await b.tick()
  assert.deepEqual(
    updates().map((u) => u.tone),
    ['warn', 'ok'],
  )
  // and the same when there is no backup to make any more
  rmSync(join(root, 'closed'), { recursive: true })
  writeFileSync(join(root, 'closed'), '')
  await assert.rejects(b.run())
  assert.equal(updates().at(-1)?.tone, 'warn')
  key = undefined
  await b.tick()
  assert.equal(updates().at(-1)?.tone, 'ok')
})

test('the GET route returns only .age bytes and refuses paths', async () => {
  const { dir, b, root } = await setup()
  await b.run(new Date('2026-01-01T00:00:00Z'))
  writeFileSync(join(root, 'secrets.json.age'), 'outside')
  writeFileSync(join(dir, 'notes.txt'), 'x')
  const app = new Hono()
  secretsBackupRoutes(app, b, () => dir)
  const list = (await (await app.request('/secrets/backups')).json()) as { files: { name: string }[] }
  assert.deepEqual(
    list.files.map((f) => f.name),
    ['secrets-20260101-000000.json.age'],
  )
  const ok = await app.request('/secrets/backups/secrets-20260101-000000.json.age')
  assert.equal(ok.status, 200)
  assert.equal(
    Buffer.from(await ok.arrayBuffer())
      .toString()
      .startsWith('age-encryption.org'),
    true,
  )
  for (const bad of [
    'notes.txt',
    '..%2Fsecrets.json.age',
    '..%2F..%2Fetc%2Fpasswd',
    'secrets-20260101-000000.json.age%2F..%2Fx',
  ])
    assert.equal((await app.request(`/secrets/backups/${bad}`)).status, 404, bad)
  assert.equal(backupPath(dir, '../secrets.json.age'), undefined)
  assert.equal(backupPath(dir, 'secrets-20250101-000000.json.age'), undefined) // well named, not there
})

test('restore merges by shape and rejects the rest', () => {
  const cur = { sentryToken: 'old', shared: { LINEAR_API_KEY: { value: 'keep', at: 't' } } }
  const inc = {
    sentryToken: 'new',
    shared: { GITHUB_TOKEN: { value: 'gh', at: 't' }, NOT_A_KEY: { value: 'x', at: 't' } },
    bank: { db: { url: 'u', key: 'k', open: false } },
    surprise: 'ignored',
  }
  const { next, names } = mergeSecrets(cur, inc)
  assert.equal(next.sentryToken, 'new')
  assert.equal(next.shared?.LINEAR_API_KEY?.value, 'keep') // what the backup lacks stays
  assert.equal(next.shared?.GITHUB_TOKEN?.value, 'gh')
  assert.equal('NOT_A_KEY' in (next.shared ?? {}), false)
  assert.equal('surprise' in next, false)
  assert.deepEqual(names, ['sentryToken', 'shared.GITHUB_TOKEN', 'bank.db'])
  for (const bad of [
    null,
    [],
    'x',
    {},
    { sentryToken: 3 },
    { shared: [] },
    { shared: { GITHUB_TOKEN: 'x' } },
    { bank: { a: 1 } },
    { linearApp: null },
  ])
    assert.throws(() => mergeSecrets(cur, bad), Error, JSON.stringify(bad))
})

test('the restore route writes nothing for a bad shape', async () => {
  const app = new Hono()
  secretsBackupRoutes(app)
  const r = await app.request('/secrets/restore', { method: 'POST', body: JSON.stringify({ secrets: { shared: [] } }) })
  assert.equal(r.status, 400)
  assert.equal((await app.request('/secrets/restore', { method: 'POST', body: 'nope' })).status, 400)
})

test('browser round trip: make a key, lock a keys file to its public half, open it with the same code the page uses', async () => {
  const { identity, recipient } = await newKeyPair()
  assert.match(identity, /^AGE-SECRET-KEY-1/)
  assert.match(recipient, /^age1/)
  const sealed = await encryptFor(recipient, JSON.stringify({ sentryToken: CANARY }))
  // the downloaded file, pasted whole or as the bare key line, both open it
  for (const text of [keyFileText(identity, recipient), identity])
    assert.equal((await openBackup(text, sealed)).sentryToken, CANARY)
  await assert.rejects(openBackup((await newKeyPair()).identity, sealed), /does not open/)
  await assert.rejects(openBackup('hello', sealed), /not a backup key/)
  const notKeys = await encryptFor(recipient, 'plain words')
  await assert.rejects(openBackup(identity, notKeys), /not a Concierge keys backup/)
})
