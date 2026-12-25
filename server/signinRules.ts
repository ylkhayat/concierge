// How each kind of account's sign-in is kept, in one table. Every part of Concierge that must know (what the machines
// send each other, what a removed account leaves behind, what the page says) reads it here; a new kind has to answer
// every question before it compiles.
//
//   machine   each machine signs in itself, with the tool's own sign-in. Claude's full login: Anthropic's docs say to
//             sign in again on each machine after a copy. Codex: it replaces the sign-in each time it uses it, and
//             OpenAI's docs say never to share auth.json across machines. Google: nothing documents copying it, and
//             its terms for the Gemini CLI allow only the CLI itself to use its sign-in, so each machine's CLI makes
//             its own
//   shared    signed in once, sent to every machine over the machines' own link. No kind is, today
//   none      nothing of its own to sign in: an Ollama address, or a key every machine already has (Copilot runs on the
//             GitHub token, a shared key)
//
// An added Claude account can also run on one setup token for every machine (secrets.json, `keyEverywhere`): that is a
// shared key, not a sign-in file, and is not in this table.
import type { Kind } from './providers.ts'

export type Travels = 'machine' | 'shared' | 'none'
export type SignInRule = {
  travels: Travels
  /** The folder an added account of this kind has under accounts/<id>/. */
  folder?: string
  /** The sign-in's files in that folder. */
  files: string[]
}
export const SIGN_IN: Record<Kind, SignInRule> = {
  claude: { travels: 'machine', folder: 'claude', files: ['.credentials.json'] },
  openai: { travels: 'machine', folder: 'codex', files: ['auth.json'] },
  gemini: { travels: 'machine', folder: 'gemini', files: ['.gemini/oauth_creds.json'] },
  copilot: { travels: 'none', files: [] },
  // its keys stay on the machine they were given on (its own store, in the account's folder)
  opencode: { travels: 'none', folder: 'opencode', files: [] },
  llama: { travels: 'none', files: [] },
}

/** An added account's folder, from the settings folder: `accounts/<id>/<folder>`. The same on every machine. */
export const homeRel = (id: string, kind: Kind): string | undefined => {
  const f = SIGN_IN[kind].folder
  return f ? `accounts/${id}/${f}` : undefined
}

/** How the sign-in file at `rel` (from the settings folder) travels; undefined when `rel` is not a sign-in. */
export function signInFile(rel: string): Travels | undefined {
  const m = /^accounts\/[^/]+\/([^/]+)\/(.+)$/.exec(rel)
  if (!m) return undefined
  for (const r of Object.values(SIGN_IN)) if (r.folder === m[1] && r.files.includes(m[2])) return r.travels
  return undefined
}

/** An account that was removed: kept in the settings so every machine, one that was off included, deletes its sign-in. */
export type Removed = { id: string; kind: Kind; at: string }
/** The sign-in files a removed account leaves in the settings folder (its sessions and notes are not sign-ins: they stay). */
export const signInFilesOf = (id: string, kind: Kind): string[] => {
  const home = homeRel(id, kind)
  return home ? SIGN_IN[kind].files.map((f) => `${home}/${f}`) : []
}
/** What to delete here now: the sign-in files of every removed account that isn't an account again. */
export const toForget = (removed: Removed[] = [], live: string[] = []): string[] =>
  removed.filter((r) => !live.includes(r.id)).flatMap((r) => signInFilesOf(r.id, r.kind))
