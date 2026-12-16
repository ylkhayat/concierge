// Basic, with settings made in Advanced: they still apply, so they are said, once at the top of Settings. One line
// that opens in place (each setting, its value, back to automatic, or open it in Advanced), not a page of its own.
import { ChevronDown, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'
import { useAct } from '../act.ts'
import { Button, Why } from '../design/Button.tsx'
import { api } from '../lib.ts'
import type { Custom } from '../level.ts'
import { refresh, remember, useApi } from '../query.ts'
import { SETTINGS } from '../copy.ts'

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
        <ul className="border-t border-line px-3.5 py-1.5">
          {cs.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-1.5">
              <div className="min-w-0 flex-1">
                <div className="text-small text-fg-1">{c.label}</div>
                <div className="truncate text-meta text-fg-3">
                  {c.value} · {SETTINGS[c.page as keyof typeof SETTINGS] ?? c.page}
                </div>
              </div>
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
                Open in Advanced
              </Button>
            </li>
          ))}
          <Why>{reset.error}</Why>
        </ul>
      )}
    </section>
  )
}
