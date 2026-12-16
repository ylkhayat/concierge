// Back up the keys file, encrypted to the public key in Settings:  node server/backup-secrets.ts <folder>
// Point your backup job at this instead of copying secrets.json. It needs no private key, and writes nothing in plain.
import { config } from './config.ts'
import { SECRETS_FILE } from './scrub.ts'
import { backupSecrets, recipientOf } from './secretsBackup.ts'

const dir = process.argv[2]
if (!dir) {
  console.error('usage: node server/backup-secrets.ts <folder>')
  process.exit(2)
}
try {
  console.log(await backupSecrets(SECRETS_FILE, dir, recipientOf(config)))
} catch (e) {
  console.error((e as Error).message)
  process.exit(1)
}
