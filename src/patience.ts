// How long the page waits for the server's answer. A request nobody answers (a laptop that slept, a proxy that lost
// it) kept its button spinning for good; past its limit it fails with a sentence, as any other failure.
//
// Long work does not hold its request: a run, a land, a review are started, and the page hears of them over the live
// stream. What does hold it, and for how long at most (the server's own limits):
//   a clone (15 min), a skill change sent out as pull requests (a clone, a push and a request to GitHub, per source),
//   the skill sources fetched one after another (2 min each), worktrees cleaned one by one (a minute of git each), a
//   plan's tickets made one by one (30 s each): LONG
//   a small model asked while you wait (the day's standup, tickets put in stacks, a question on a plan, a message
//   routed): a write's own limit is enough
//   a local model tried (3.5 min, most of it loading), the organization's skills fetched, the codebase scanned: reads, as
//   long as a write
const MIN = 60_000
export const READ_MS = MIN,
  WRITE_MS = 5 * MIN,
  LONG_MS = 20 * MIN

const LONG = [
  /^\/setup\/(clone|skills)$/,
  /^\/worktrees\/clean$/,
  /^\/plans\/[^/]+\/create$/,
  /^\/skills\/(change\/land|health\/approve)$/,
]
const SLOW_READS = [/^\/ollama\/check$/, /^\/org-skills$/, /^\/compliance\/suggest$/, /^\/connections\/sets$/]

/** The most the page waits for an answer from `path`, in ms. Pure. */
export function patience(path: string, write: boolean): number {
  const at = path.split('?')[0]
  if (write) return LONG.some((r) => r.test(at)) ? LONG_MS : WRITE_MS
  return SLOW_READS.some((r) => r.test(at)) ? WRITE_MS : READ_MS
}

/** What is said when nothing came. A write may have gone through all the same: it is never sent again by itself. */
export const tooLate = (ms: number, write: boolean): string => {
  const waited = ms < MIN ? `${Math.round(ms / 1000)} seconds` : ms === MIN ? 'a minute' : `${ms / MIN} minutes`
  return write
    ? `No answer from Concierge after ${waited}. It may have gone through: look before you do it again`
    : `No answer from Concierge after ${waited}`
}

/** Does `ask` with a signal that ends it after `ms`; ended so, it fails with the sentence for it (code `timeout`). */
export async function within<T>(ms: number, write: boolean, ask: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const signal = AbortSignal.timeout(ms)
  try {
    return await ask(signal)
  } catch (e) {
    if (!signal.aborted || (e as Error | undefined)?.name !== 'TimeoutError') throw e
    throw Object.assign(new Error(tooLate(ms, write)), { code: 'timeout' })
  }
}
