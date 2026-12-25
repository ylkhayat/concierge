// Signing an account in, one driver per kind: the page, the other machines and the checks all go through this table,
// never through a test of the account's kind. What each kind keeps on disk and whether it travels is signinRules.ts.
import { createHash } from 'node:crypto'
import { claudeAuth, claudeLoginState, finishClaudeLogin, startClaudeLogin, type ClaudeAuth } from './claudeLogin.ts'
import {
  accounts,
  codexLogin,
  copilotReady,
  envOf,
  geminiWho,
  setIdentity,
  finishGeminiLogin,
  geminiLoginState,
  geminiSignedIn,
  ollamaState,
  openaiAuth,
  openaiLoginState,
  startGeminiLogin,
  startOpenaiLogin,
  type Account,
  type Kind,
  cliReady,
} from './providers.ts'
import { accountToken } from './sharedEnv.ts'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { CONFIG_DIR } from './paths.ts'
import { toForget, type Removed } from './signinRules.ts'

export type SignInState = { done: boolean; ok?: boolean } | null
export type Driver = {
  /** Does this account work on this machine now. */
  signedIn: (a: Account) => Promise<boolean> | boolean
  /** Who it is signed in as on this machine ("login:<email>|<org>", "token:<hash>", "key:<hash>"); undefined: not
   *  signed in, or a kind with no one to name. An account is one login: the machines are compared by this. */
  who: (a: Account) => Promise<string | undefined> | string | undefined
  /** Start a sign-in here: the address to approve, and a code to type there when the kind shows one. Absent: this kind
   *  has nothing to sign in from the page. */
  start?: (a: Account) => Promise<{ url: string; code?: string }>
  /** What the sign-in page gave back (a code or an address), when the kind asks for one. */
  finish?: (a: Account, input: string) => Promise<void> | void
  /** The sign-in started here: still waiting, or over and how. */
  state?: (a: Account) => SignInState
}

/** A Claude account's identity from what `claude auth status` said: its claude.ai login, or which token (never the token). */
export const claudeWho = (a: Pick<Account, 'home'>, auth: ClaudeAuth): string | undefined =>
  !auth.loggedIn
    ? undefined
    : a.home || auth.usingLogin
      ? `login:${auth.email ?? '?'}|${auth.org ?? '?'}`
      : `token:${createHash('sha256')
          .update(process.env.CLAUDE_CODE_OAUTH_TOKEN ?? '')
          .digest('hex')
          .slice(0, 12)}`

export const DRIVERS: Record<Kind, Driver> = {
  claude: {
    who: async (a) => claudeWho(a, await claudeAuth(a.home)),
    // its one key, shared with every machine: nothing to sign in here
    signedIn: async (a) => (a.keyEverywhere && accountToken(a.id) ? true : (await claudeAuth(a.home)).loggedIn),
    start: async (a) => ({ url: await startClaudeLogin(a.home) }),
    finish: (a, input) => finishClaudeLogin(input, a.home),
    state: (a) => claudeLoginState(a.home ?? '') ?? null,
  },
  openai: {
    signedIn: (a) => openaiAuth(a.id) !== 'none',
    who: (a) => (openaiAuth(a.id) === 'none' ? undefined : codexLogin(envOf(a.id))),
    start: (a) => startOpenaiLogin(a.id),
    state: (a) => openaiLoginState(a.id) ?? null,
  },
  gemini: {
    signedIn: (a) => geminiSignedIn(a.id),
    who: (a) => geminiWho(a.id),
    start: (a) => startGeminiLogin(a.id),
    finish: (a, input) => finishGeminiLogin(a.id, input),
    state: (a) => geminiLoginState(a.id) ?? null,
  },
  // its CLI runs on the GitHub token every machine has
  copilot: { signedIn: () => copilotReady(), who: () => undefined },
  llama: { signedIn: async (a) => (await ollamaState(a.id)).up, who: () => undefined },
  // no sign-in of its own here: its free models need none, the others run on the API keys this machine has
  opencode: { signedIn: () => cliReady('opencode'), who: () => undefined },
}

/** Start `a`'s sign-in on this machine. */
export function startSignIn(a: Account) {
  const d = DRIVERS[a.kind]
  if (!d.start) throw new Error('Nothing to sign in to')
  return d.start(a)
}
/** Give `a`'s sign-in what its page showed. */
export async function finishSignIn(a: Account, input: string) {
  const d = DRIVERS[a.kind]
  if (!d.finish) throw new Error('This sign-in finishes by itself once you approve it')
  await d.finish(a, input)
}
export const signInState = (a: Account): SignInState => DRIVERS[a.kind].state?.(a) ?? null
export const signedIn = (a: Account) => DRIVERS[a.kind].signedIn(a)

// --- every account, on this machine, checked the same way ---------------------------------------------------------------
// Who each is signed in as (so the machines can be compared), and which sign-in stopped working here. A Claude account
// you added has its own check with a fallback token (claudeLogin.ts); every other kind that signs in is checked here:
// one that was signed in and fails two checks in a row is lapsed on this machine, which then says so (machines.ts
// status.lapsed) and takes none of its work until it is signed in again.
const lapsed = new Set<string>(),
  strikes = new Map<string, number>(),
  wasIn = new Set<string>()
/** The accounts (other than Claude's) whose sign-in stopped working on this machine. */
export const lapsedSignIns = () => [...lapsed]
let checking: Promise<void> | undefined
export const checkSignIns = (changed?: (id: string, lapsed: boolean) => void, list: Account[] = accounts()) =>
  (checking ??= (async () => {
    for (const a of list) {
      const d = DRIVERS[a.kind]
      const who = await Promise.resolve()
        .then(() => d.who(a))
        .catch(() => undefined)
      if (who) setIdentity(a.id, who)
      if (a.kind === 'claude' || !d.start) continue
      const ok = await Promise.resolve()
        .then(() => d.signedIn(a))
        .catch(() => false)
      if (ok) {
        wasIn.add(a.id)
        strikes.delete(a.id)
        if (lapsed.delete(a.id)) {
          console.log(`accounts: ${a.label} is signed in here again`)
          changed?.(a.id, false)
        }
        continue
      }
      // never signed in here (a new account, a new machine) is not a lapse: the page already says "not signed in"
      if (!wasIn.has(a.id) && !a.login) continue
      const n = (strikes.get(a.id) ?? 0) + 1
      strikes.set(a.id, n)
      if (n >= 2 && !lapsed.has(a.id)) {
        lapsed.add(a.id)
        console.warn(`accounts: ${a.label}'s sign-in stopped working here; this machine takes none of its work`)
        changed?.(a.id, true)
      }
    }
    for (const id of lapsed) if (!list.some((a) => a.id === id)) lapsed.delete(id) // an account that is gone
  })().finally(() => {
    checking = undefined
  }))
/** For a test: start over. */
export const resetSignInsForTest = () => {
  lapsed.clear()
  strikes.clear()
  wasIn.clear()
}

/**
 * Delete the sign-ins of the accounts that were removed, on this machine. Run by every machine every minute from the
 * settings they share, so a machine that was off when you removed an account forgets it when it is back. Returns the
 * files that were there.
 */
export async function forgetRemoved(removed: Removed[] | undefined, live: string[], configDir = CONFIG_DIR) {
  const gone: string[] = []
  for (const rel of toForget(removed, live)) {
    const ok = await rm(join(configDir, rel)).then(
      () => true,
      () => false, // not there: already forgotten
    )
    if (ok) gone.push(rel)
  }
  if (gone.length) console.log(`accounts: deleted the sign-in of a removed account (${gone.join(', ')})`)
  return gone
}
