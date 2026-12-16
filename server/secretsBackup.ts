// Secrets leave the private config folder only encrypted. Concierge holds a PUBLIC age recipient (config
// secretsRecipient, `age1...`) and encrypts to it; it never holds, asks for or stores the private key. The key is made
// in the browser and a restore is opened there too (shared/ageKeys.ts); the server only locks, lists and merges.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Encrypter } from 'age-encryption'
import { SHARED_KEYS } from './sharedEnv.ts'
import type { Secrets } from './scrub.ts'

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

const text = (v: unknown, max = 20_000): v is string => typeof v === 'string' && v.length <= max
const entry = (v: unknown): v is { value: string; at: string; from?: string } =>
  !!v &&
  typeof v === 'object' &&
  text((v as { value?: unknown }).value) &&
  text((v as { at?: unknown }).at, 100) &&
  ((v as { from?: unknown }).from === undefined || text((v as { from?: unknown }).from, 200))
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k)

/**
 * Merge a restored keys file into the current one: validated by shape, key by key (what the backup holds wins, what it
 * lacks stays). Throws a sentence for a shape that is not a keys file. Returns the new whole and the names it touched.
 */
export function mergeSecrets(current: Secrets, incoming: unknown): { next: Secrets; names: string[] } {
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) throw new Error('That is not a keys file')
  const inc = incoming as Record<string, unknown>
  const next: Secrets = { ...current },
    names: string[] = []
  for (const k of ['sentryToken', 'sentryHost', 'webhookSecret'] as const) {
    if (!own(inc, k)) continue
    if (!text(inc[k])) throw new Error(`${k}: not text`)
    next[k] = inc[k]
    names.push(k)
  }
  const maps = (k: 'shared' | 'accountTokens', ok: (n: string) => boolean) => {
    if (!own(inc, k)) return
    const m = inc[k]
    if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error(`${k}: not a list of keys`)
    const into = { ...(current[k] ?? {}) } as Record<string, unknown>
    for (const [n, v] of Object.entries(m)) {
      if (!ok(n)) continue
      if (!entry(v)) throw new Error(`${k}.${n}: not a key with a value`)
      into[n] = v
      names.push(`${k}.${n}`)
    }
    ;(next as Record<string, unknown>)[k] = into
  }
  maps('shared', (n) => (SHARED_KEYS as readonly string[]).includes(n))
  maps('accountTokens', (n) => /^[\w.-]{1,100}$/.test(n))
  if (own(inc, 'bank')) {
    const m = inc.bank
    if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error('bank: not a list of connections')
    const into = { ...(current.bank ?? {}) } as NonNullable<Secrets['bank']>
    for (const [n, v] of Object.entries(m)) {
      if (!/^[\w.-]{1,100}$/.test(n)) continue
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`bank.${n}: not a connection`)
      const c = v as Record<string, unknown>
      for (const f of ['url', 'key'] as const)
        if (c[f] !== undefined && !text(c[f])) throw new Error(`bank.${n}.${f}: not text`)
      if (c.open !== undefined && typeof c.open !== 'boolean') throw new Error(`bank.${n}.open: not yes or no`)
      if (c.command !== undefined && !(Array.isArray(c.command) && c.command.every((x) => text(x, 5000))))
        throw new Error(`bank.${n}.command: not a command`)
      if (
        c.env !== undefined &&
        !(c.env && typeof c.env === 'object' && Object.values(c.env).every((x) => text(x, 5000)))
      )
        throw new Error(`bank.${n}.env: not text`)
      into[n] = {
        ...(c.url !== undefined && { url: c.url as string }),
        ...(c.key !== undefined && { key: c.key as string }),
        ...(c.open !== undefined && { open: c.open as boolean }),
        ...(c.command !== undefined && { command: c.command as string[] }),
        ...(c.env !== undefined && { env: c.env as Record<string, string> }),
      }
      names.push(`bank.${n}`)
    }
    next.bank = into
  }
  if (own(inc, 'linearApp')) {
    const m = inc.linearApp as Record<string, unknown> | null
    if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error('linearApp: not a list')
    const out: Record<string, string | number> = {}
    for (const f of ['accessToken', 'refreshToken', 'appUserId', 'origin', 'state'])
      if (m[f] !== undefined) {
        if (!text(m[f])) throw new Error(`linearApp.${f}: not text`)
        out[f] = m[f] as string
      }
    if (m.expiresAt !== undefined) {
      if (typeof m.expiresAt !== 'number' || !Number.isFinite(m.expiresAt))
        throw new Error('linearApp.expiresAt: not a time')
      out.expiresAt = m.expiresAt
    }
    next.linearApp = out
    names.push('linearApp')
  }
  if (!names.length) throw new Error('That backup holds no keys')
  return { next, names }
}
