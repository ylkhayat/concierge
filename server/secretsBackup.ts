// Secrets leave the private config folder only encrypted. Concierge holds a PUBLIC age recipient (config
// secretsRecipient, `age1...`) and encrypts to it; it never holds, asks for or stores the private key. Only a restore
// needs the identity file, which you keep off synced folders (docs: Encrypting your backups, server/restore-secrets.ts).
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Decrypter, Encrypter } from 'age-encryption'

/** The quiet note shown in the setup health while no recipient is set. */
export const NOT_ENCRYPTED = 'Secrets are not encrypted in backups'

/** Whether `s` is a public age recipient: decoded, not just pattern-matched. A private key is never one. */
export function validRecipient(s: unknown): s is string {
  if (typeof s !== 'string' || !/^age1[a-z0-9]+$/.test(s)) return false
  try {
    new Encrypter().addRecipient(s)
    return true
  } catch {
    return false
  }
}

/** The recipient to use now: the configured one when it decodes, else none (a bad value never half-encrypts). */
export const recipientOf = (u: { secretsRecipient?: string }): string | undefined =>
  validRecipient(u.secretsRecipient) ? u.secretsRecipient : undefined

/** The setup note: set while backups of the keys would be plain. */
export const secretsNote = (u: { secretsRecipient?: string }): string | undefined =>
  recipientOf(u) ? undefined : NOT_ENCRYPTED

export async function encryptFor(recipient: string, data: Uint8Array | string): Promise<Uint8Array> {
  if (!validRecipient(recipient)) throw new Error('not an age public key (age1...)')
  const e = new Encrypter()
  e.addRecipient(recipient)
  return e.encrypt(data)
}

/** Decrypt with an identity (`AGE-SECRET-KEY-1...` text: the first such line of an age-keygen file). */
export async function decryptWith(identityText: string, data: Uint8Array): Promise<Uint8Array> {
  const ids = identityText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('AGE-SECRET-KEY-'))
  if (!ids.length) throw new Error('no age identity (AGE-SECRET-KEY-...) in that file')
  const d = new Decrypter()
  for (const i of ids) d.addIdentity(i)
  return d.decrypt(data)
}

const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')

/**
 * Write the keys file, encrypted to `recipient`, into `dir` as secrets-<time>.json.age (readable by you alone).
 * Plain text is never written: no recipient, no file.
 */
export async function backupSecrets(secretsFile: string, dir: string, recipient: string | undefined, now = new Date()) {
  if (!recipient) throw new Error(`${NOT_ENCRYPTED}: set a public key (Settings, Machines, Backup key) first`)
  if (!existsSync(secretsFile)) throw new Error('there is no keys file to back up')
  const sealed = await encryptFor(recipient, readFileSync(secretsFile))
  mkdirSync(dir, { recursive: true })
  const out = join(dir, `secrets-${stamp(now)}.json.age`)
  writeFileSync(out + '.tmp', sealed, { mode: 0o600 })
  renameSync(out + '.tmp', out)
  chmodSync(out, 0o600)
  return out
}
