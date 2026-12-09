// Acts that leave the machine (a run started on a ticket, reviewers asked again, a ticket made), each done once. The
// ledger is state.effects: a key per act and when it was done, written before the act.

/** True the first time `key` is seen within `ms` (and recorded); false while an earlier one still holds. Entries a week old go. */
export function onceIn(ledger: Record<string, string>, key: string, ms = 86_400_000, now = Date.now()): boolean {
  for (const k of Object.keys(ledger)) if (now - Date.parse(ledger[k]) > 7 * 86_400_000) delete ledger[k]
  if (ledger[key] && now - Date.parse(ledger[key]) < ms) return false
  ledger[key] = new Date(now).toISOString()
  return true
}
