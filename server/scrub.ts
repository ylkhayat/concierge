// Secrets never leave Concierge through what it stores or shows: every line an agent produces is scrubbed of each
// key and connection string the app knows, before it reaches a log, the Activity feed or a summary.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { CONFIG_FILE } from './config.ts'
import { localEnv } from './localEnv.ts'

// keys you hand over in the app (a Sentry token, MongoDB strings): next to the settings, readable only by you
export const SECRETS_FILE = join(dirname(CONFIG_FILE), 'secrets.json')
export type Secrets = {
  sentryToken?: string
  sentryHost?: string
  bank?: Record<
    string,
    { url?: string; key?: string; open?: boolean; command?: string[]; env?: Record<string, string> }
  > // connections you put in the bank yourself: an address and its key, or a command and its environment, handed to it as it starts (bin/bank-env.mjs) (bank.ts)
  shared?: import('./sharedEnv.ts').Shared // the keys every machine uses (sharedEnv.ts)
  accountTokens?: import('./sharedEnv.ts').AccountTokens // each added Claude account's fallback token (sharedEnv.ts)
  webhookSecret?: string // what GitHub signs each webhook delivery with (hooks.ts): made once, never shown
  linearApp?: import('./linearAgent.ts').AppSecrets // Concierge installed as an agent in Linear: its tokens (linearAgent.ts)
}
/** What the file holds now (none yet: nothing). One that is there and is not a JSON object throws: it was cut, or damaged. */
function fromFile(): Secrets {
  if (!existsSync(SECRETS_FILE)) return {}
  const v: unknown = JSON.parse(readFileSync(SECRETS_FILE, 'utf8'))
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('it does not hold an object')
  return v
}
// read once, then kept in memory: only this app writes the file (saveSecrets), and reading it on every call
// would block the server on the Mac's file sharing
let secrets: Secrets | undefined
export const readSecrets = (): Secrets => {
  if (!secrets) {
    try {
      secrets = fromFile()
    } catch (e) {
      // the server goes on with no keys rather than stop; the file is left for a person (saveSecrets never writes over it)
      console.error(`keys: ${SECRETS_FILE} can't be read (${(e as Error).message}): going on without the keys in it`)
      secrets = {}
    }
  }
  return secrets!
}

/** Read the file again next time: another machine changed it (it syncs). */
export const rereadSecrets = () => {
  secrets = undefined
  forgetSecretCache()
}

/**
 * Save keys: the patch over what the file holds now, not over what was read from it earlier (another machine may have
 * written keys since: the file syncs). The file is replaced whole, through a temporary one, so a crash or a full disk
 * mid-write never leaves it cut. One that is there and can't be read is never written over: this throws, and it stays.
 */
export function saveSecrets(patch: Secrets) {
  let held: Secrets
  try {
    held = fromFile()
  } catch (e) {
    throw new Error(
      `${SECRETS_FILE} can't be read (${(e as Error).message}), so nothing was saved over it: it may still hold your keys. Put it right, or move it away to start with none, then save again.`,
    )
  }
  const next = { ...held, ...patch },
    tmp = `${SECRETS_FILE}.tmp`
  mkdirSync(dirname(SECRETS_FILE), { recursive: true })
  writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600, flush: true })
  chmodSync(tmp, 0o600) // one a crash left behind keeps the mode it had
  renameSync(tmp, SECRETS_FILE)
  secrets = next
  forgetSecretCache()
}
// secrets that live only in memory (temporary passwords, access tokens): scrubbed too
const extra = new Set<string>()
export const addSecret = (v: string) => {
  if (v && v.length >= 8) {
    extra.add(v)
    extra.add(encodeURIComponent(v))
    forgetSecretCache()
  }
}

const ENV_KEYS = [
  'LINEAR_API_KEY',
  'GITHUB_TOKEN',
  'GH_TOKEN',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'ANTHROPIC_API_KEY',
  'CONCIERGE_PASSWORD',
  'REVIEW_DECK_PASSWORD',
]
let values: { at: number; list: string[] } | undefined
/** Every secret value known right now (env keys, stored tokens, connection strings and their passwords); cached a minute. */
function secretValues(): string[] {
  if (values && Date.now() - values.at < 60_000) return values.list
  const s = readSecrets()
  const list = [
    ...ENV_KEYS.map((k) => process.env[k]),
    s.sentryToken,
    s.webhookSecret,
    ...Object.values(s.bank ?? {}).flatMap((x) => [x.key, ...Object.values(x.env ?? {})]),
    ...Object.values(localEnv()),
    ...Object.values(s.shared ?? {}).map((x) => x?.value),
    ...Object.values(s.accountTokens ?? {}).map((x) => x?.value),
    ...extra,
  ]
    .filter((x): x is string => !!x && x.length >= 8)
    .sort((a, b) => b.length - a.length) // longest first: a string before the password inside it
  values = { at: Date.now(), list }
  return list
}
/** After a secret is added or changed, so the next scrub knows it. */
export const forgetSecretCache = () => {
  values = undefined
}

/** `text` with every known secret replaced by ***. */
export function scrub(text: string): string {
  if (!text) return text
  let out = text
  for (const v of secretValues()) if (out.includes(v)) out = out.split(v).join('***')
  return out
}
