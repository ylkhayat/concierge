import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { generateX25519Identity, identityToRecipient } from 'age-encryption'
import {
  backupSecrets,
  decryptWith,
  encryptFor,
  NOT_ENCRYPTED,
  recipientOf,
  secretsNote,
  validRecipient,
} from './secretsBackup.ts'

const CANARY = 'canary-sk-1234567890-DO-NOT-LEAK'
// throwaway keys, made here and thrown away: never a real one
const keys = async () => {
  const identity = await generateX25519Identity()
  return { identity, recipient: await identityToRecipient(identity) }
}
const tmp = () => mkdtempSync(join(tmpdir(), 'age-test-'))

test('round trip: encrypted to the public key, opened with the identity', async () => {
  const { identity, recipient } = await keys()
  const sealed = await encryptFor(recipient, JSON.stringify({ sentryToken: CANARY }))
  assert.equal(Buffer.from(sealed).includes(CANARY), false)
  const plain = Buffer.from(await decryptWith(`# made by a test\n${identity}\n`, sealed)).toString()
  assert.equal(JSON.parse(plain).sentryToken, CANARY)
})

test('a wrong identity fails, and so does a file with none', async () => {
  const a = await keys(),
    b = await keys()
  const sealed = await encryptFor(a.recipient, 'x')
  await assert.rejects(decryptWith(b.identity, sealed))
  await assert.rejects(decryptWith('# nothing here', sealed), /no age identity/)
})

test('recipient validation decodes the key and never takes a private one', async () => {
  const { identity, recipient } = await keys()
  assert.equal(validRecipient(recipient), true)
  assert.equal(validRecipient(identity), false)
  assert.equal(validRecipient(recipient.slice(0, -3) + 'qqq'), false) // bad checksum
  assert.equal(validRecipient('age1notakey'), false)
  assert.equal(validRecipient(''), false)
  assert.equal(validRecipient(undefined), false)
  await assert.rejects(encryptFor('age1notakey', 'x'))
})

test('unset recipient: no encrypted backup, plain is never written, and the setup note is raised', async () => {
  assert.equal(secretsNote({}), NOT_ENCRYPTED)
  assert.equal(secretsNote({ secretsRecipient: 'age1garbage' }), NOT_ENCRYPTED)
  const dir = tmp(),
    file = join(dir, 'secrets.json')
  writeFileSync(file, JSON.stringify({ sentryToken: CANARY }))
  const out = join(dir, 'out')
  await assert.rejects(backupSecrets(file, out, undefined), /not encrypted/)
  assert.deepEqual(readdirSync(dir).sort(), ['secrets.json'])
  const { recipient } = await keys()
  assert.equal(secretsNote({ secretsRecipient: recipient }), undefined)
  assert.equal(recipientOf({ secretsRecipient: recipient }), recipient)
})

test('a backup holds no plaintext, is private, and restores through the CLI', async () => {
  const { identity, recipient } = await keys()
  const dir = tmp(),
    file = join(dir, 'secrets.json')
  writeFileSync(file, JSON.stringify({ shared: { GITHUB_TOKEN: { value: CANARY } } }))
  const out = await backupSecrets(file, join(dir, 'bk'), recipient, new Date('2026-01-02T03:04:05Z'))
  assert.match(out, /secrets-20260102-030405\.json\.age$/)
  assert.equal(statSync(out).mode & 0o777, 0o600)
  assert.equal(readFileSync(out).includes(CANARY), false)
  assert.equal(readdirSync(join(dir, 'bk')).length, 1) // no temp file left
  const idFile = join(dir, 'id.txt'),
    back = join(dir, 'back.json')
  mkdirSync(dir, { recursive: true })
  writeFileSync(idFile, `# created: test\n# public key: ${recipient}\n${identity}\n`)
  execFileSync('node', [join(import.meta.dirname, 'restore-secrets.ts'), out, idFile, back], { stdio: 'pipe' })
  assert.equal(JSON.parse(readFileSync(back, 'utf8')).shared.GITHUB_TOKEN.value, CANARY)
  assert.equal(statSync(back).mode & 0o777, 0o600)
  // the wrong identity restores nothing
  const other = await keys()
  writeFileSync(idFile, other.identity)
  assert.throws(() =>
    execFileSync('node', [join(import.meta.dirname, 'restore-secrets.ts'), out, idFile, join(dir, 'no.json')], {
      stdio: 'pipe',
    }),
  )
  assert.equal(readdirSync(dir).includes('no.json'), false)
})
