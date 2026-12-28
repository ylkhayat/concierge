// The panes of a page, as words on its bar: the chosen one in ink with a 2px underline, the rest quiet. Not a
// segmented switch (Segmented.tsx: two or three values in a track): tabs sit on the page's own bar (`.bar`, 40px),
// share its hairline and never have a box of their own. A count is a small badge after the word; a state is a dot on
// the tab's icon (so a tab with a state keeps its width). One stop for the keyboard: the arrows move the choice.
// (its recipe is in design/frame.css).
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useSignal } from '../signals.ts'
import { Button } from './Button.tsx'
import { Count, type SignalAt } from './Count.tsx'
import { move, navKey } from './listNav.ts'
import { TONE, type Tone } from './tone.ts'

export type TabItem<T extends string> = {
  id: T
  label: ReactNode
  icon?: LucideIcon
  /** how many it holds: a badge after the word; 0 and undefined show none (the place is not kept: give 0 a meaning elsewhere) */
  count?: number
  /** the same number when it is a signal of the server's: its room is always kept */
  signal?: SignalAt
  /** keep the count's room while it is empty, so a count arriving late moves no tab */
  reserve?: boolean
  /** a state, as a dot on the icon: something in it waits, runs or failed */
  tone?: Exclude<Tone, 'idle' | 'accent'>
  /** a line about the tab on hover and focus, and its shortcut */
  tip?: string
  keys?: string
}

const SignalCount = ({ of }: { of: SignalAt }) => (
  <span className="tab-count" data-reserved="" data-empty={useSignal(of.name, of.scope) ? undefined : ''}>
    <Count {...of} />
  </span>
)

export function TabBar<T extends string>({
  value,
  tabs,
  onChange,
  label,
  className = '',
}: {
  value: T
  tabs: TabItem<T>[]
  onChange: (v: T) => void
  /** what the tabs switch, for a screen reader: "Panes of this pull request" */
  label: string
  className?: string
}) {
  const at = tabs.findIndex((t) => t.id === value)
  return (
    <div
      role="tablist"
      aria-label={label}
      className={`tabs overflow-x-auto ${className}`}
      onKeyDown={(e) => {
        const nav = navKey(e.key, 'row')
        if (!nav) return
        e.preventDefault()
        const to = tabs[move(nav, at, tabs.length)]
        if (!to) return
        onChange(to.id)
        ;(e.currentTarget.querySelectorAll('[role="tab"]')[tabs.indexOf(to)] as HTMLElement | undefined)?.focus()
      }}
    >
      {tabs.map((t) => {
        const on = t.id === value
        return (
          <Button
            key={t.id}
            variant="tab"
            role="tab"
            aria-selected={on}
            tabIndex={on || at < 0 ? 0 : -1}
            tip={t.tip}
            keys={t.keys}
            tipSide="bottom"
            onClick={() => onChange(t.id)}
          >
            {t.icon && (
              <span className="tab-icon">
                <t.icon aria-hidden className="size-3.5" />
                {t.tone && <span aria-hidden className={`dot ${TONE[t.tone].dot}`} />}
              </span>
            )}
            {t.label}
            {t.signal ? (
              <SignalCount of={t.signal} />
            ) : (
              (!!t.count || t.reserve) && (
                <span
                  className="tab-count"
                  data-reserved={t.reserve ? '' : undefined}
                  data-empty={t.count ? undefined : ''}
                >
                  {t.count || ''}
                </span>
              )
            )}
          </Button>
        )
      })}
    </div>
  )
}
