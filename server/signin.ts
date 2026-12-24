// Signing an account in, one driver per kind: the page, the other machines and the checks all go through this table,
// never through a test of the account's kind. What each kind keeps on disk and whether it travels is signinRules.ts.
import { claudeAuth, claudeLoginState, finishClaudeLogin, startClaudeLogin } from './claudeLogin.ts'
import {
  copilotReady,
  finishGeminiLogin,
  geminiSignedIn,
  ollamaState,
  openaiAuth,
  openaiLoginState,
  startGeminiLogin,
  startOpenaiLogin,
  type Account,
  type Kind,
} from './providers.ts'
import { accountToken } from './sharedEnv.ts'

export type SignInState = { done: boolean; ok?: boolean } | null
export type Driver = {
  /** Does this account work on this machine now. */
  signedIn: (a: Account) => Promise<boolean> | boolean
  /** Start a sign-in here: the address to approve, and a code to type there when the kind shows one. Absent: this kind
   *  has nothing to sign in from the page. */
  start?: (a: Account) => Promise<{ url: string; code?: string }>
  /** What the sign-in page gave back (a code or an address), when the kind asks for one. */
  finish?: (a: Account, input: string) => Promise<void> | void
  /** The sign-in started here: still waiting, or over and how. */
  state?: (a: Account) => SignInState
}

export const DRIVERS: Record<Kind, Driver> = {
  claude: {
    // its one key, shared with every machine: nothing to sign in here
    signedIn: async (a) => (a.keyEverywhere && accountToken(a.id) ? true : (await claudeAuth(a.home)).loggedIn),
    start: async (a) => ({ url: await startClaudeLogin(a.home) }),
    finish: (_a, input) => finishClaudeLogin(input),
    state: () => claudeLoginState() ?? null,
  },
  openai: {
    signedIn: (a) => openaiAuth(a.id) !== 'none',
    start: (a) => startOpenaiLogin(a.id),
    state: () => openaiLoginState() ?? null,
  },
  gemini: {
    signedIn: (a) => geminiSignedIn(a.id),
    start: (a) => startGeminiLogin(a.id),
    finish: (a, input) => finishGeminiLogin(a.id, input),
  },
  // its CLI runs on the GitHub token every machine has
  copilot: { signedIn: () => copilotReady() },
  llama: { signedIn: async (a) => (await ollamaState(a.id)).up },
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
