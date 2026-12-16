// Basic, with settings made in Advanced: they still apply, so they are said, once at the top of Settings. One line
// that opens in place (each setting, its value, back to automatic, or open it in Advanced), not a page of its own.
import { ChevronDown, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useAct } from '../act.ts'
import { Button, Why } from '../design/Button.tsx'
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
          <ul className="rounded-ctl bg-fill/50 px-3 py-1">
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
  const [open, setOpen] = useState(false)
  const [which, setWhich] = useState<string>()
  const reset = useAct(
    (id: string) => {
      setWhich(id)
      return api('/level/reset', { id }) as Promise<{ customs: Custom[] }>
    },
    {
      onDone: (r) => {
        remember('/level', r)
        refresh('/setup')
      },
    },
  )
  const cs = q.data?.customs ?? []
  if (!cs.length) return null
  return (
    <section aria-label="Kept from Advanced" className="rounded-ctl bg-fill/60">
      <Button
        variant="ghost"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="w-full !justify-start gap-2.5 !px-3.5 !py-2.5 text-left"
      >
        <SlidersHorizontal aria-hidden className="size-4 shrink-0 text-accent-text" />
        <span className="font-medium text-fg-1">Kept from Advanced</span>
        <span className="min-w-0 flex-1 truncate text-small font-normal text-fg-3">
          {cs.length} custom setting{cs.length === 1 ? '' : 's'} still apply
        </span>
        <ChevronDown
          aria-hidden
          className={`size-4 shrink-0 text-fg-4 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </Button>
      {open && (
        <div className="px-3.5 pb-3.5 pt-1">
          <KeptList
            customs={cs}
            row={(c) => (
              <span className="flex shrink-0 gap-0.5">
                {c.resettable && (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={RotateCcw}
                    busy={reset.pending && which === c.id}
                    onClick={() => void reset.run(c.id)}
                  >
                    Automatic
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => onOpen(c)}>
                  Open
                </Button>
              </span>
            )}
          />
          <Why>{reset.error}</Why>
        </div>
      )}
    </section>
  )
}
