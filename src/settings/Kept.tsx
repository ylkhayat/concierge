// Basic, with settings made in Advanced: they still apply, so they are said, once at the top of Settings. One line
// that opens in place (each setting, its value, back to automatic, or open it in Advanced), not a page of its own.
import { RotateCcw, SlidersHorizontal } from 'lucide-react'
import type { ReactNode } from 'react'
import { useAct } from '../act.ts'
import { Menu } from '../design/Menu.tsx'
import { api } from '../lib.ts'
import type { Custom } from '../level.ts'
import { refresh, remember, useApi } from '../query.ts'
import { SETTINGS } from '../copy.ts'

const pageOf = (c: Custom) => SETTINGS[c.page as keyof typeof SETTINGS] ?? c.page

/** The kept settings, grouped by the page that holds them: a quiet label per page, then its rows on one soft panel,
 *  each its name at the left and its value at the right (Kept's card and the switch's dialog say them the same way). */
export function KeptList({ customs, row }: { customs: Custom[]; row?: (c: Custom) => ReactNode }) {
  const pages = [...new Set(customs.map(pageOf))]
  return (
    <div className="space-y-2.5">
      {pages.map((pg) => (
        <section key={pg} aria-label={pg}>
          <h3 className="label px-1 pb-1 text-fg-4">{pg}</h3>
          <ul className="px-1 py-1">
            {customs
              .filter((c) => pageOf(c) === pg)
              .map((c) => (
                <li key={c.id} className="flex min-h-8 items-center gap-3 text-small">
                  <span className="shrink-0 text-fg-1">{c.label}</span>
                  <span className="min-w-0 flex-1 truncate text-right font-mono text-meta text-fg-3">{c.value}</span>
                  {row?.(c)}
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export function Kept({ onOpen }: { onOpen: (c: Custom) => void }) {
  const q = useApi<{ customs: Custom[] }>('/level')
  const reset = useAct((id: string) => api('/level/reset', { id }) as Promise<{ customs: Custom[] }>, {
    onDone: (r) => {
      remember('/level', r)
      refresh('/setup')
    },
  })
  const cs = q.data?.customs ?? []
  if (!cs.length) return null
  const resettable = cs.filter((c) => c.resettable)
  return (
    <Menu
      children={`${cs.length} custom settings`}
      variant="ghost"
      size="md"
      icon={SlidersHorizontal}
      className="w-full !justify-start !gap-2 !px-2 text-fg-3"
      items={[
        { heading: 'Open the setting' },
        ...cs.map((c) => ({ id: c.id, label: c.label, hint: c.value, onSelect: () => onOpen(c) })),
        ...(resettable.length
          ? [
              { separator: true as const },
              { heading: 'Back to automatic' },
              ...resettable.map((c) => ({
                id: `reset-${c.id}`,
                label: c.label,
                icon: RotateCcw,
                onSelect: () => void reset.run(c.id),
              })),
            ]
          : []),
      ]}
    />
  )
}
