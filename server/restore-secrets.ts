// Restore keys from an encrypted backup:  node server/restore-secrets.ts <file.age> <identity-file> [out-file]
// The identity file is yours (made with age-keygen, kept off synced folders). It is read here and never stored; the
// plain keys go to out-file (default: the backup's name plus .restored) with mode 0600, never to stdout.
import { chmodSync, readFileSync, writeFileSync } from 'node:fs'
import { decryptWith } from './secretsBackup.ts'

const [file, identity, out] = process.argv.slice(2)
if (!file || !identity) {
  console.error('usage: node server/restore-secrets.ts <file.age> <identity-file> [out-file]')
  process.exit(2)
}
try {
  const plain = await decryptWith(readFileSync(identity, 'utf8'), readFileSync(file))
  JSON.parse(Buffer.from(plain).toString('utf8')) // a keys file or nothing
  const to = out ?? file.replace(/\.age$/, '') + '.restored'
  writeFileSync(to, plain, { mode: 0o600 })
  chmodSync(to, 0o600)
  console.log(`restored to ${to}`)
} catch (e) {
  console.error(`could not restore: ${(e as Error).message}`)
  process.exit(1)
}
