// One reading of the state, worked out once: what a pass over every pull request asks for again and again (a PR's
// tickets, its stack) is kept while that pass runs and forgotten as it returns. It holds only for as long as `run` is on
// the thread: nothing else can change the state meanwhile, and what `run` awaits starts afresh. So `run` itself must not
// change what is asked for here (PRs, tickets, runs, links, replies, fixes) and then read it again.
let pass: Map<string, Map<unknown, unknown>> | undefined

/** Do `run` with what `perPass` works out kept until it returns. A pass inside a pass is part of the outer one. */
export function onePass<T>(run: () => T): T {
  if (pass) return run()
  pass = new Map()
  try {
    return run()
  } finally {
    pass = undefined
  }
}
/** `work()` for `of`, once in a pass; outside of one, each time. What it returns is shared: never change it. */
export function perPass<T>(what: string, of: unknown, work: () => T): T {
  if (!pass) return work()
  let kept = pass.get(what) as Map<unknown, T> | undefined
  if (!kept) pass.set(what, (kept = new Map()))
  if (!kept.has(of)) kept.set(of, work())
  return kept.get(of)!
}
/** `list` by each one's `key`, in its order. */
export function groupBy<T, K>(list: Iterable<T>, key: (x: T) => K): Map<K, T[]> {
  const by = new Map<K, T[]>()
  for (const x of list) {
    const group = by.get(key(x))
    if (group) group.push(x)
    else by.set(key(x), [x])
  }
  return by
}
