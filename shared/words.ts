// Small word helpers for reading what a person typed, shared by the server's front desk (server/frontDesk.ts) and free
// for the page to use (the dock's router has its own copy in src/next/dock/route.ts, written first).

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
