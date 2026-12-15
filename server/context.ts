// How much each purpose carries before its first word (launch.ts): every launch's input tokens per turn, from its
// result, kept as the last few per purpose on this machine. A purpose that suddenly grows (a connector loaded whole,
// a prompt that swallowed a diff) shows in Settings → Connections before it breaks anything.
// ponytail: in memory, this machine's own launches only (a run on another machine is measured there, not here)
export type Measure = { at: string; perTurn: number; turns: number }
const kept = new Map<string, Measure[]>()

/** Read a launch's result line (json or stream-json) and keep what its turns carried. */
export function measure(purpose: string, line: string) {
  if (!line.includes('"type":"result"')) return
  try {
    const r = JSON.parse(line) as { type?: string; num_turns?: number; usage?: Record<string, number> }
    if (r.type !== 'result' || !r.usage) return
    const turns = Math.max(1, r.num_turns ?? 1)
    const input =
      (r.usage.input_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0) + (r.usage.cache_read_input_tokens ?? 0)
    kept.set(
      purpose,
      [...(kept.get(purpose) ?? []), { at: new Date().toISOString(), perTurn: Math.round(input / turns), turns }].slice(
        -20,
      ),
    )
  } catch {
    /* not a whole line: skipped */
  }
}

/** Per purpose: its last launch's context per turn, and the typical one (median of the last few). */
export function contextView(): Record<string, { last: number; typical: number; launches: number; at: string }> {
  return Object.fromEntries(
    [...kept].map(([p, m]) => {
      const s = m.map((x) => x.perTurn).sort((a, b) => a - b)
      return [
        p,
        { last: m.at(-1)!.perTurn, typical: s[Math.floor(s.length / 2)], launches: m.length, at: m.at(-1)!.at },
      ]
    }),
  )
}
