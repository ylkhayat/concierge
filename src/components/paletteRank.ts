// What ⌘K lists for what is typed (CommandPalette.tsx), pure and tested in paletteRank.test.ts.
export type PaletteEntry = { key: string; label: string; ref?: string; hint?: string; group: string }

/** How well an entry matches: an id or number typed exactly first, then one that starts with it, a title that does, then anywhere. */
export function score(e: PaletteEntry, words: string[]): number {
  const ref = (e.ref ?? '').toLowerCase().replace('#', ''),
    label = e.label.toLowerCase()
  const s = `${ref} ${label} ${(e.hint ?? '').toLowerCase()}`
  if (!words.every((w) => s.includes(w))) return 0
  const first = (words[0] ?? '').replace('#', '')
  return ref && ref === first ? 4 : ref && ref.startsWith(first) ? 3 : label.startsWith(words[0] ?? '') ? 2 : 1
}

const ORDER = ['Go to', 'Pull requests', 'Tickets', 'Commands']

/**
 * Nothing typed: what you opened last (Recent), then the places (Go to) and the commands. Typed: every word must
 * appear (in any order); the matches stay in their groups (Go to, Pull requests, Tickets, Commands), each group
 * ranked by score, the groups in the order of their best match, so a heading is never repeated.
 */
export function rankEntries<E extends PaletteEntry>(all: E[], q: string, recentKeys: string[], most = 50): E[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) {
    const seen = new Set<string>()
    const rec = recentKeys
      .map((k) => all.find((e) => e.key === k))
      .filter((e): e is E => !!e && !seen.has(e.key) && !!seen.add(e.key))
      .map((e) => ({ ...e, group: 'Recent' }))
    const fixed = all.filter((e) => e.group === 'Go to' || e.group === 'Commands')
    return [...rec, ...ORDER.flatMap((g) => fixed.filter((e) => e.group === g))]
  }
  const scored = all.map((e) => [e, score(e, words)] as const).filter(([, s]) => s > 0)
  const best = new Map<string, number>()
  for (const [e, s] of scored) best.set(e.group, Math.max(best.get(e.group) ?? 0, s))
  const groups = [...best.keys()].sort(
    (a, b) => best.get(b)! - best.get(a)! || ORDER.indexOf(a) - ORDER.indexOf(b),
  )
  return groups
    .flatMap((g) =>
      scored
        .filter(([e]) => e.group === g)
        .sort((a, b) => b[1] - a[1])
        .map(([e]) => e),
    )
    .slice(0, most)
}
