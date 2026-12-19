// Skills you added that can no longer be reached are taken out of the app, and what used them goes back to its defaults:
//  - a skill source (a git repository in Settings → Skills) that is gone: not found, or access refused, on several checks
//    in a row over some time. A network that is down, a timeout or a slow host is never "gone": the clone on disk stays.
//  - a skill you picked for a feature (config.skills) that is not there any more, while every source answers.
// Pure: what counts as gone, and when a doubt becomes certain (skillGuard.test.ts). The doing is in setup.ts and method.ts.

/** Checks in a row that must say gone, and the time they must span: one bad answer (a rename in flight, a hiccup) changes nothing. */
export const MIN_STRIKES = 3
export const MIN_SPAN_MS = 20 * 60_000
/** Sources must have answered this recently for a missing skill to count as missing (a machine that never fetched has none). */
export const FRESH_MS = 30 * 60_000

/** Does git's complaint say the repository is not there for us (deleted, renamed away, private to us now)? A network trouble is not. */
export function definitelyGone(stderr: string): boolean {
  const s = stderr.toLowerCase()
  if (
    /could not resolve host|timed out|timeout|connection (refused|reset)|network is unreachable|temporary failure|ssl|early eof|rpc failed|unable to access .*(connect|resolve)/.test(
      s,
    )
  )
    return false
  return /repository not found|not found|does not exist|authentication failed|could not read username|permission denied|access denied|requested url returned error: (401|403|404)/.test(
    s,
  )
}

export type Strikes = Map<string, { n: number; first: number }>
/** One more check that said gone: true once it has said so MIN_STRIKES times over at least MIN_SPAN_MS. */
export function strike(m: Strikes, key: string, now = Date.now()): boolean {
  const s = m.get(key) ?? { n: 0, first: now }
  s.n++
  m.set(key, s)
  return s.n >= MIN_STRIKES && now - s.first >= MIN_SPAN_MS
}
/** A check that found it: the doubt is over. */
export const clear = (m: Strikes, key: string) => m.delete(key)

/** The features whose picked skill is not the default and could not be found: their picks (and so what goes back to default). */
export function pickedAndGone(
  picks: Record<string, string | undefined> | undefined,
  defaults: Record<string, string>,
  found: (skill: string) => boolean,
): string[] {
  return Object.entries(picks ?? {})
    .filter(([f, s]) => s?.trim() && s.trim() !== defaults[f] && !found(s.trim()))
    .map(([f]) => f)
}
