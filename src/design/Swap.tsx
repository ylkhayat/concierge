// Words that change in place (a button's "Analyse" and "Analysing"): both are laid in the same cell and the one not shown
// stays there unseen, so the place is always as wide as the longer one and nothing beside it moves (recipes.css `swap`).
import type { ReactNode } from 'react'

export function Swap({ on: when, children, alt }: { on: unknown; children: ReactNode; alt: ReactNode }) {
  const on = !!when
  return (
    <span className="swap">
      <span data-off={on ? '' : undefined} aria-hidden={on || undefined}>
        {children}
      </span>
      <span data-off={on ? undefined : ''} aria-hidden={!on || undefined}>
        {alt}
      </span>
    </span>
  )
}
