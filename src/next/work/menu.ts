// The "more" menu's rows, in groups: a line between two groups that both have rows, none at the ends.
import type { MenuItem } from '../../design/Menu.tsx'

export const groups = (...gs: MenuItem[][]): MenuItem[] =>
  gs.filter((g) => g.length).flatMap((g, i) => (i ? [{ separator: true as const }, ...g] : g))
