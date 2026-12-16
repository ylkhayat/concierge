// The browser's half of the encrypted secrets backup (Settings, Machines, Backup key). Pure: no node imports, so the page
// can use it. The private key is made here, shown once and never leaves this code except to decrypt a file in the browser.
import { Decrypter, generateX25519Identity, identityToRecipient } from 'age-encryption'

/** A new age key pair, made in the browser. `identity` is the private key (AGE-SECRET-KEY-1...): show it once, keep it nowhere. */
export async function newKeyPair(): Promise<{ identity: string; recipient: string }> {
  const identity = await generateX25519Identity()
  return { identity, recipient: await identityToRecipient(identity) }
}

/** The text of the small file offered for download: the key and one line saying what it is. */
export const keyFileText = (identity: string, recipient: string) =>
  `# Concierge backup key. Keep it safe: without it a backup cannot be opened.\n# public key: ${recipient}\n${identity}\n`

/** Decrypt with an identity (`AGE-SECRET-KEY-1...` text, alone or in a file with comments). */
export async function decryptWith(identityText: string, data: Uint8Array): Promise<Uint8Array> {
  const ids = identityText.match(/AGE-SECRET-KEY-1[A-Z0-9]+/g) ?? [] // the key line, wherever it sits in what was pasted
  if (!ids.length) throw new Error('That is not a backup key (it starts with AGE-SECRET-KEY-)')
  const d = new Decrypter()
  for (const i of ids) d.addIdentity(i)
  return d.decrypt(data)
}

/** A backup opened: the keys file as an object, or a sentence saying why not. */
export async function openBackup(identityText: string, data: Uint8Array): Promise<Record<string, unknown>> {
  let plain: Uint8Array
  try {
    plain = await decryptWith(identityText, data)
  } catch (e) {
    const m = (e as Error).message
    throw new Error(m.startsWith('That is not') ? m : 'That key does not open this backup')
  }
  let j: unknown
  try {
    j = JSON.parse(new TextDecoder().decode(plain))
  } catch {
    throw new Error('That file is not a Concierge keys backup')
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('That file is not a Concierge keys backup')
  return j as Record<string, unknown>
}

/** What a backup holds, by name only: each key by its name, never its value. */
export function namesIn(s: Record<string, unknown>): string[] {
  const out: string[] = []
  for (const [k, v] of Object.entries(s)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && ['shared', 'accountTokens', 'bank'].includes(k))
      out.push(...Object.keys(v).map((n) => `${k}.${n}`))
    else out.push(k)
  }
  return out
}
