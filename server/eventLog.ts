// The live stream's memory: what the stream said (the PR and board patches, and what changed), numbered, so a page that
// comes back after a drop (a laptop that slept, a network blip, a proxy restart) is sent only what it missed instead of
// both whole lists again. An id is `<boot>:<n>`: n counts up for as long as the server runs, `boot` says which run it
// was, so a page holding another run's number is told to start over ('resync') rather than silently getting a gap.
// The log is bounded by count and by age: a page away longer than that also starts over.
export type Said = { n: number; at: number; event: 'prs-patch' | 'exec-patch' | 'stale'; data: string }
/** What to send a page that connects: fresh (never connected), the missed events in order, or start over. */
export type Catchup = { kind: 'fresh' } | { kind: 'replay'; events: Said[] } | { kind: 'resync'; why: string }

export function createLog(o: { max?: number; maxAgeMs?: number; now?: () => number; boot?: string } = {}) {
  const max = o.max ?? 400,
    maxAge = o.maxAgeMs ?? 10 * 60_000,
    now = o.now ?? Date.now,
    boot = o.boot ?? Math.random().toString(36).slice(2, 8)
  const sent: Said[] = []
  let seq = 0
  const idOf = (n: number) => `${boot}:${n}`
  const trim = () => {
    const t = now()
    while (sent.length > max || (sent.length && t - sent[0].at > maxAge)) sent.shift()
  }
  return {
    boot,
    /** The number the last event had (0: none yet). */
    get seq() {
      return seq
    },
    /** The id of the last event: what a page that has seen everything holds. */
    last: () => idOf(seq),
    idOf,
    /** Remember one event; returns its id. */
    record(event: Said['event'], data: string): string {
      sent.push({ n: ++seq, at: now(), event, data })
      trim()
      return idOf(seq)
    },
    /** What a page that last got `lastId` missed. */
    since(lastId: string | undefined | null): Catchup {
      if (!lastId) return { kind: 'fresh' }
      trim()
      const i = lastId.lastIndexOf(':'),
        b = lastId.slice(0, i),
        n = Number(lastId.slice(i + 1))
      if (i < 0 || !Number.isInteger(n) || n < 0) return { kind: 'resync', why: 'unreadable id' }
      if (b !== boot) return { kind: 'resync', why: 'server restarted' }
      if (n > seq) return { kind: 'resync', why: 'id from the future' }
      if (n === seq) return { kind: 'replay', events: [] }
      // the first thing after n must still be kept
      if (!sent.length || sent[0].n > n + 1) return { kind: 'resync', why: 'too old' }
      return { kind: 'replay', events: sent.filter((x) => x.n > n) }
    },
  }
}

/** How often a quiet stream says something, so a proxy (Tailscale serve) doesn't close it as idle, and the page can
 *  tell a stream that is quiet from one that is gone (it reopens after three of these missed: liveCore.ts). */
export const HEARTBEAT_MS = Number(process.env.CONCIERGE_HEARTBEAT_MS) || 20_000 // (the variable is for tests)
/** Call `beat` every `ms`; returns how to stop. A beat that throws (the stream just closed) is ignored. */
export function startBeat(beat: () => unknown, ms = HEARTBEAT_MS): () => void {
  const t = setInterval(() => {
    try {
      void Promise.resolve(beat()).catch(() => {})
    } catch {
      /* closed */
    }
  }, ms)
  t.unref?.()
  return () => clearInterval(t)
}
