// Small word helpers for reading what a person typed, shared by the server's front desk (server/frontDesk.ts) and free
// for the page to use (the dock's router has its own copies in src/next/dock/route.ts, written first).

/** Damerau-Levenshtein distance up to 1 (an insert, a delete, a swap or a replaced letter). */
export function near(a: string, b: string): boolean {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  const x = a.slice(i),
    y = b.slice(i)
  if (a.length === b.length)
    return x.slice(1) === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2))
  return a.length > b.length ? x.slice(1) === y : x === y.slice(1)
}

/** Lower case, one space, no polite padding, no trailing punctuation. */
export function normalise(raw: string): string {
  return raw
    .normalize('NFC')
    .toLowerCase()
    .replace(/\b(?:please|pls|plz|bitte|kindly)\b/g, ' ')
    .replace(/^\s*(?:could|can|would) you\s+/, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s.!?…,;:]+$/, '')
    .trim()
}
