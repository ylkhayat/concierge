// What the cursor may point at, chosen from what a page shows. Pure (cursor.test.ts): places.ts reads the DOM into `Seen`.
/** One thing on screen. `rank` 0: said by the page itself (data-place); 1: in the open page; 2: in a list beside it; 3: the menu. */
export type Seen = { id?: string; kind: string; text: string; rank: number; opens?: boolean }
export type Sent = { at: string; what: string; open?: true }

export const MAX = 100
const CHARS = 11_000
const ID = /^[\w:.-]{1,60}$/
export const squeeze = (s: string, max = 220) => s.replace(/\s+/g, ' ').trim().slice(0, max)

/** The list sent with a question: the page's own first when there is no room for all, but told in the page's order. The same words
 *  twice (a row and its own cell) are said once, unless the page named them. `at` is the page's id, else p<index>. */
export function pick(seen: Seen[]): { sent: Sent[]; index: number[] } {
  const said = new Set<string>()
  const all = seen.flatMap((s, i) => {
    const text = squeeze(s.text)
    if (!text) return []
    const key = `${s.kind}|${text}`
    if (!s.id && said.has(key)) return []
    said.add(key)
    return [{ i, s, text }]
  })
  const kept: typeof all = []
  let chars = 0
  for (const x of [...all].sort((a, b) => a.s.rank - b.s.rank || a.i - b.i)) {
    if (kept.length >= MAX || chars + x.text.length > CHARS) break
    chars += x.text.length + 12
    kept.push(x)
  }
  kept.sort((a, b) => a.i - b.i)
  const ids = new Set<string>()
  return {
    index: kept.map((x) => x.i),
    sent: kept.map(({ i, s, text }) => {
      const own = s.id && ID.test(s.id) && !ids.has(s.id) ? s.id : `p${i}`
      ids.add(own)
      return { at: own, what: `${s.kind}: ${text}`, ...(s.opens && { open: true as const }) }
    }),
  }
}

// ── question or instruction ──────────────────────────────────────────────────────────────────────────────────────────
const POLITE =
  /^(?:(?:hey|hi|ok|okay|so|and|then|now|please|pls|just|concierge|bitte)[\s,]+|(?:can|could|would|will) (?:you|we|u)\s+(?:please\s+)?|(?:i|we)(?:'d| would)? (?:want|like|need|love)(?: (?:you|u|it|this|that))? to\s+|let'?s\s+|go ahead and\s+|du sollst\s+|kannst du\s+)+/i
const DO =
  /^(?:move|split|extract|remove|delete|drop|cut|trim|shorten|shrink|slim|tighten|reduce|simplify|merge|combine|join|rename|add|insert|put|replace|swap|rewrite|reword|rephrase|write|make|turn|convert|change|update|edit|fix|correct|clean|keep|leave|restore|undo|revert|pull|take|create|build|apply|use|stop|disable|enable|separate|break|bring|copy|sync|port|align|verschieb\w*|entfern\w*|kürz\w*|teil\w*|füg\w*|lösch\w*|änder\w*)\b/i
/** Words that tell Concierge to change something ("can you shorten it?" too), by rule: never a model on Enter. */
export const instructs = (text: string) => DO.test(text.trim().replace(POLITE, ''))
/** Words that ask: not an instruction, and shaped as a question. */
export const asks = (text: string) =>
  !instructs(text) &&
  (/\?\s*$/.test(text) ||
    /^(?:what|why|how|where|when|which|who|whose|is|are|was|were|do|does|did|can|could|should|would|will|has|have|am|explain|describe|tell|show|walk|guide|help|compare|summari[sz]e|was|warum|wie|wo|wann|wer|welche\w*|ist|sind|erklär\w*|zeig\w*|ley|leh|eh)\b/i.test(
      text.trim().replace(POLITE, ''),
    ))
