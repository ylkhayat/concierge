// What the Backup key group does, apart from how it looks. The private key lives only in what these return to the page
// that asked: it is never sent anywhere, stored, or put in the query cache.
import { keyFileText, newKeyPair, namesIn, openBackup } from '../../shared/ageKeys.ts'

/** Make a key pair here, hand the PUBLIC half to `save` (the server keeps that), return both for the dialog to show once. */
export async function createBackupKey(save: (recipient: string) => Promise<unknown>) {
  const k = await newKeyPair()
  await save(k.recipient)
  return { ...k, file: keyFileText(k.identity, k.recipient) }
}

/** Open a backup with the key, in the page: the keys file, and its key names (never values) to show before anything is written. */
export async function openForRestore(identity: string, bytes: Uint8Array) {
  const secrets = await openBackup(identity, bytes)
  return { secrets, names: namesIn(secrets) }
}
