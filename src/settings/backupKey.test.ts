import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBackupKey, openForRestore } from './backupKey.ts'
import { encryptFor } from '../../server/secretsBackup.ts'

test('creating a key sends only the public half to be saved', async () => {
  const sent: string[] = []
  const k = await createBackupKey(async (r) => void sent.push(r))
  assert.deepEqual(sent, [k.recipient])
  assert.match(k.recipient, /^age1/)
  assert.equal(JSON.stringify(sent).includes('AGE-SECRET-KEY'), false)
  assert.ok(k.file.includes(k.identity) && k.file.includes(k.recipient))
})

test('if saving the public key fails, there is no key to show', async () => {
  await assert.rejects(
    createBackupKey(() => Promise.reject(new Error('no'))),
    /no/,
  )
})

test('opening a backup shows key names, never values', async () => {
  const k = await createBackupKey(async () => {})
  const bytes = await encryptFor(
    k.recipient,
    JSON.stringify({ shared: { GITHUB_TOKEN: { value: 'canary-v', at: 't' } } }),
  )
  const o = await openForRestore(k.identity, bytes)
  assert.deepEqual(o.names, ['shared.GITHUB_TOKEN'])
  assert.equal(JSON.stringify(o.names).includes('canary-v'), false)
})
