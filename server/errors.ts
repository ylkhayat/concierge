// What went wrong, read once. git, gh and the agents' tools say it in words; those words are read here into one kind,
// and everything that decides what happens next (go again, stop, offer a way past it) goes by the kind. The rule it
// serves: an error is never retried as another kind. A Smart rebase that hit "insufficient permission for adding an
// object to repository database .git/objects" was handed to the conflict agent five times ("could not resolve the
// conflicts in 5 goes"), and the same permission problem failed two more operations before anyone looked at it.
// Pure: no imports, no state. A new wording is added in this one place.

export type Kind =
  'conflict' | 'permission' | 'hook' | 'refused' | 'no-session' | 'quota' | 'network' | 'timeout' | 'unread' | 'unknown'
/** The way past it, as a step of the fixed set (moves.ts): a side quest, a registry action, agent work, or your call. */
export type Remedy = { act: 'side' | 'action' | 'agent' | 'decide'; text: string; brief?: string; action?: string }
export type Classified = { kind: Kind; why: string; remedy?: Remedy }

/** An agent's answer whose closing block couldn't be read, asked for again or not (next.ts faultsOf says why). */
export const unreadAnswer = (why: string) =>
  `The agent's closing block could not be read: ${why}. It was asked for it again, once. What it wrote is kept; nothing it reports in that block (states, replies, next moves) was taken.`
const UNREAD = /^The agent's closing block could not be read: (.*?)\. It was asked/s

// the order matters: the first that matches wins. Permission leads, because git prints "could not apply <sha>" after
// the write it could not make, and that line alone reads as a conflict
const PERMISSION =
  /insufficient permission|\bEACCES\b|unable to create file|unable to unlink[^\n]*permission denied|unable to (?:create|write|append to) '?[^\n]*\.git\b[^\n]*permission denied/i
const DENIED = /permission denied/i,
  GIT_DIR = /\.git(?:\/|\b)/,
  SSH = /publickey|password|authentication/i
const NO_SESSION = /no agent session any ?more|conversation is gone|error_during_execution|No conversation found/i
const QUOTA = /5-hour (?:window|limit)|usage limit|rate limit/i
const NETWORK = /\bETIMEDOUT\b|Could not resolve host|\bECONNRESET\b|\bECONNREFUSED\b|\bEAI_AGAIN\b|\bENOTFOUND\b/i
const TIMEOUT = /\bgave no answer within \d+ min, so the call was ended\b/ // Concierge's own words (timedOut, below)
const HOOK = /\b(pre-push|pre-commit|commit-msg|pre-receive|pre-rebase) hook\b|\bhusky\b|hook declined/i
const PROTECTED = /protected branch|\bGH006\b/i
const STALE = /non-fast-forward|stale info|fetch first|\[rejected\]|\[remote rejected\]/i
const CONFLICT =
  /\bCONFLICT\b|could not apply [0-9a-f]{4,}|merge conflict|unmerged (?:files|paths)|fix conflicts and then/i

const lines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
/** The line that says it, cut to a sentence's length. */
const lineOf = (text: string, re: RegExp) =>
  (lines(text).find((l) => re.test(l)) ?? lines(text).at(-1) ?? '').slice(0, 240)
const pathIn = (text: string) =>
  /(?:^|[\s'":(])((?:\/|[\w.~-]+\/)[^\s'":]*\.git(?:\/[^\s'":]*)?|\.git(?:\/[^\s'":]*)?)/m.exec(text)?.[1]

/** What a failed hook printed: its own lines, without git's and the package manager's wrapping. The last few say what it found. */
function hookOutput(text: string): string {
  const noise = /^(?:error: failed to push|To |hint:|remote:\s*$|npm (?:ERR!|error)|\s*at )/i
  return lines(text)
    .filter((l) => !noise.test(l))
    .slice(-6)
    .join('\n')
    .slice(0, 600)
}

/** Read an error's text (a git or gh command's output, a run's error) into its kind, why in plain words, and the way past it. */
export function classify(text: string): Classified {
  const full = String(text ?? '')
  // Concierge's own sentence, whole: the reason in it may quote anything the agent wrote
  const unread = UNREAD.exec(full)
  if (unread)
    return {
      kind: 'unread',
      why: `its closing block could not be read (${unread[1]})`,
      remedy: { act: 'agent', text: 'Run it again: it goes on in the same conversation and closes its answer' },
    }
  // git names the commit and the files it stopped on; a subject or a path is not what went wrong ("could not apply
  // 3f2a9c1... Handle the rate limit" is a conflict, not a quota), so only the conflict is read from those lines
  // (git's progress ends in a carriage return, so "Rebasing (1/1)" and the error after it arrive as one line)
  const t = full
    .replace(/\r/g, '\n')
    .replace(/^(.*could not apply [0-9a-f]{4,})\b.*$/gim, '$1')
    .replace(
      /^(?:hint:\s*)?(?:Applying:|Auto-merging |CONFLICT \([^)]*\)|pick [0-9a-f]{7,}|dropping [0-9a-f]{7,})[^\n]*$/gim,
      (l) => (/^CONFLICT/i.test(l) ? 'CONFLICT' : ''),
    )
  if (PERMISSION.test(t) || (DENIED.test(t) && GIT_DIR.test(t) && !SSH.test(t))) {
    const said = lineOf(t, /insufficient permission|EACCES|unable to create|unable to unlink|permission denied/i),
      where = pathIn(t) ?? "the clone's .git"
    return {
      kind: 'permission',
      why: `git can't write to ${where}: its files aren't writable for Concierge (${said}). Not a conflict: nothing was pushed`,
      remedy: {
        act: 'side',
        text: "Make the repository's .git writable again",
        brief:
          `A git operation of Concierge's failed because it can't write to the repository: \`${said}\`. Where: ${where}. ` +
          'Find what there is owned by another user or not writable (ls -ld on it and its parents, `id` for who you are; files left by a run as root or another account are the usual cause), ' +
          "and make it writable for the user Concierge runs as: the clone's .git (objects, refs, worktrees, its lock files), and any working file git said it couldn't replace or unlink (with its folder). Change ownership or modes only, never a file's content, " +
          'never a branch. Then prove it: `echo probe | git hash-object -w --stdin` in the clone succeeds. End with what was wrong and what you changed.',
      },
    }
  }
  if (TIMEOUT.test(t)) return { kind: 'timeout', why: lineOf(t, TIMEOUT) }
  if (NO_SESSION.test(t))
    return {
      kind: 'no-session',
      why: "the agent's conversation is no longer there, so nothing read this",
      remedy: { act: 'agent', text: 'Run it again in a new session with the result' },
    }
  if (QUOTA.test(t))
    return {
      kind: 'quota',
      why: `the account is at its limit (${lineOf(t, QUOTA)})`,
      remedy: {
        act: 'decide',
        text: 'The account is at its limit: wait for its window to reset, or move the run to another account',
      },
    }
  if (NETWORK.test(t)) return { kind: 'network', why: `the network didn't answer (${lineOf(t, NETWORK)})` }
  // GitHub words a protected branch as a hook too ("protected branch hook declined"): it is a refusal, read first
  if (PROTECTED.test(t))
    return {
      kind: 'refused',
      why: `GitHub refused the push: the branch is protected (${lineOf(t, PROTECTED)})`,
      remedy: {
        act: 'decide',
        text: 'The branch is protected against this push: open a pull request for it, or change its protection',
      },
    }
  if (HOOK.test(t)) {
    const hook = /\b(pre-push|pre-commit|commit-msg|pre-receive|pre-rebase)\b/i.exec(t)?.[1]?.toLowerCase() ?? 'git',
      out = hookOutput(t)
    return {
      kind: 'hook',
      why: `the ${hook} hook stopped it: ${lineOf(out, /error|fail|✖|not ok/i)}`,
      remedy: {
        act: 'agent',
        text: `Fix what the ${hook} hook found, then offer the push again`,
        brief: `The ${hook} hook refused it. What it printed:\n${out}\n\nIf it fails in files this change doesn't touch (it fails on the base too), say so and fix that in a commit of its own, or offer the directions past it. Never bypass the hook yourself.`,
      },
    }
  }
  if (STALE.test(t))
    return {
      kind: 'refused',
      why: `the push was refused: the branch moved on GitHub since it was read (${lineOf(t, STALE)})`,
      remedy: {
        act: 'action',
        action: 'smart-rebase',
        text: 'Smart rebase onto what GitHub has now, then publish again',
      },
    }
  if (CONFLICT.test(t)) return { kind: 'conflict', why: `git stopped on conflicts (${lineOf(t, CONFLICT)})` }
  return { kind: 'unknown', why: lines(t).at(-1)?.slice(0, 240) ?? 'it failed without saying why' }
}

/**
 * A rebase or merge is still open after the conflict agent's go (or git itself just stopped): go again, or stop?
 * Only a conflict is worth another go. `text`: what failed, in the tools' own words (git's error, the agent's failed
 * commands, a write probe). Nothing recognisable in it means only what is known: the rebase is open and nobody said
 * why else, which is what an unresolved conflict looks like (an agent that ends its turn early says nothing): that
 * goes again, as a conflict. Anything else stops at once, with its kind and the way past it.
 */
export function retryOrStop(text: string): Classified & { retry: boolean } {
  const c = classify(text)
  if (c.kind === 'conflict') return { ...c, retry: true }
  if (c.kind === 'unknown') return { kind: 'conflict', why: 'the rebase is still open on conflicts', retry: true }
  return { ...c, retry: false }
}

/** A failure that carries its kind: whoever catches it can offer the remedy instead of the raw words. */
export class Classed extends Error {
  kind: Kind
  remedy?: Remedy
  constructor(c: Classified, said?: string) {
    super(said ?? c.why)
    this.name = 'Classed'
    this.kind = c.kind
    this.remedy = c.remedy
  }
}

/** A model call that passed its limit (launches.ts LIMIT_MS) and was ended. */
export const timedOut = (ms: number) =>
  new Classed({
    kind: 'timeout',
    why: `The model gave no answer within ${Math.ceil(ms / 60_000)} min, so the call was ended`,
  })
export const isTimeout = (e: unknown) => e instanceof Classed && e.kind === 'timeout'
