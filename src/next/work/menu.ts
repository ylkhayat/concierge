// The "more" menu's rows, in named groups: a line and the group's name above each group that has rows.
import type { MenuItem } from '../../design/Menu.tsx'

export const groups = (...gs: [string, MenuItem[]][]): MenuItem[] =>
  gs
    .filter(([, g]) => g.length)
    .flatMap(([name, g], i) => [...(i ? [{ separator: true as const }] : []), { heading: name }, ...g])
