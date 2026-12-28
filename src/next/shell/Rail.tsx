// The shell's places, drawn three ways from ONE list (shell.css: .rail, .nav-item):
//   Rail (mid, wide)   a 56px strip of icons, 36px targets; a tip names each place and its keys
//   Sidebar (ultra)    the same places with their names, 232px, 28px rows: counts at the right, the keys on hover,
//                      Work's two lists as rows under it, and everything "More" would hold listed in place
//   BottomBar (narrow) four along the bottom, each with its name
// A place is a link (it has an address; a modified click opens it in a new tab). "More" is the kit's Menu, and exists
// only from three items up: one or two are places on the rail themselves.
import { Ellipsis, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, type ReactNode, type Ref } from 'react'
import { addLegend } from '../../design/hints.ts'
import { Kbd } from '../../design/Kbd.tsx'
import { Menu, type MenuItem } from '../../design/Menu.tsx'
import { Tip } from '../../design/Tip.tsx'
import { Count, type SignalAt } from '../../design/Count.tsx'
import { useSignal } from '../../signals.ts'
import { saySignal } from '../../../shared/signals.ts'
import { plainClick } from '../inbox/Rows.tsx'

export type Place = {
  key: string
  label: string
  icon: LucideIcon
  href: string
  on: boolean
  go: () => void
  keys?: string
  /** the signal it wears (shared/signals.ts) */
  signal?: SignalAt
  /** the sidebar's rows under it (Work: pull requests, tickets) */
  sub?: Place[]
}

/** What a nav item holds, in every form: the icon (with its count on it), the name, the count, the keys. The form
 *  (strip, sidebar, bar) is CSS's: it shows the parts that form has. */
export function NavParts({
  icon: Icon,
  label,
  signal,
  badge,
  dot,
  keys,
  children,
}: {
  icon?: LucideIcon
  label: string
  signal?: SignalAt
  /** a number that is no signal (the alerts' own) */
  badge?: number
  /** a quiet mark on the icon (something unseen) */
  dot?: boolean
  keys?: string
  /** in the icon's place (an avatar, a repository's tile) */
  children?: ReactNode
}) {
  const n = badge ? (badge > 99 ? '99+' : badge) : undefined
  return (
    <>
      <span className="nav-icon">
        {children ?? (Icon && <Icon aria-hidden />)}
        {signal && <Count {...signal} aria-hidden className="nav-badge" />}
        {n !== undefined ? (
          <span aria-hidden className="nav-badge">
            {n}
          </span>
        ) : (
          dot && <span aria-hidden className="nav-dot" />
        )}
      </span>
      <span className="nav-name">{label}</span>
      {keys && (
        <span aria-hidden className="nav-keys">
          <Kbd keys={keys} />
        </span>
      )}
      {signal && <Count {...signal} aria-hidden data-yields={keys ? '' : undefined} className="nav-count" />}
      {n !== undefined && (
        <span aria-hidden data-yields={keys ? '' : undefined} className="nav-count">
          {n}
        </span>
      )}
    </>
  )
}

function PlaceLink({ p, form, sub }: { p: Place; form: 'rail' | 'side' | 'bar'; sub?: boolean }) {
  const n = useSignal(p.signal?.name ?? 'needs-you', p.signal?.scope)
  const link = (
    <a
      href={p.href}
      aria-current={p.on ? 'page' : undefined}
      aria-label={p.signal && n ? `${p.label}, ${saySignal(p.signal.name, n)}` : p.label}
      data-sub={sub ? '' : undefined}
      onClick={plainClick(p.go)}
      className="nav-item"
    >
      {sub ? (
        <>
          <span className="nav-name">{p.label}</span>
          {p.keys && (
            <span aria-hidden className="nav-keys">
              <Kbd keys={p.keys} />
            </span>
          )}
        </>
      ) : (
        <NavParts icon={p.icon} label={p.label} signal={p.signal} keys={p.keys} />
      )}
    </a>
  )
  // the strip has no names: the tip says the place and its keys. Where the name is drawn, nothing is said twice
  return form === 'rail' ? (
    <Tip text={p.label} keys={p.keys} side="right" labels>
      {link}
    </Tip>
  ) : (
    link
  )
}

export const asItem = (p: Place): MenuItem => ({
  id: p.key,
  label: p.label,
  icon: p.icon,
  keys: p.keys,
  onSelect: p.go,
})

/** The rail or (with `side`) the sidebar, from 700 up. `head`: the repository switch. `foot`: alerts, the status
 *  slot and you. */
export function Rail({
  side,
  places,
  more,
  moreHead = [],
  head,
  foot,
  hidden,
}: {
  side: boolean
  places: Place[]
  /** the places that are not on the strip: listed in place in the sidebar, behind "More" on the strip (from three) */
  more: Place[]
  /** rows that lead More's menu (Design's views) */
  moreHead?: MenuItem[]
  head?: ReactNode
  foot: ReactNode
  /** keys of places that have no control of their own on the rail (Settings): listed with More's */
  hidden?: [string, string][]
}) {
  const form = side ? 'side' : 'rail'
  const menu = !side && more.length + moreHead.filter((i) => 'id' in i).length >= 3
  const on = more.find((p) => p.on)
  // what More holds has keys too: while ⌘ / Ctrl is held they are listed beside it (design/KeyHints.tsx), as each
  // place on the rail wears its own
  const moreAt = useRef<HTMLSpanElement>(null)
  const legend: [string, string][] = menu
    ? [...more.flatMap((p): [string, string][] => (p.keys ? [[p.keys, p.label]] : [])), ...(hidden ?? [])]
    : []
  const legendKey = legend.map((r) => r.join(':')).join('|')
  useEffect(() => {
    return moreAt.current && legend.length ? addLegend(moreAt.current, legend) : undefined
  }, [legendKey]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <nav aria-label="Places" data-side={side ? '' : undefined} className="rail">
      {/* which repository everything below is about: first, one click from anywhere */}
      {head}
      {places.map((p) => (
        <span key={p.key} className="contents">
          <PlaceLink p={side && p.sub ? { ...p, on: false } : p} form={form} />
          {side && p.sub?.map((s) => <PlaceLink key={s.key} p={s} form={form} sub />)}
        </span>
      ))}
      {menu ? (
        // while one of its views is open, it wears that view's icon and name: the rail says where you are
        <span ref={moreAt} className="contents">
          <Menu
            variant="ghost"
            label={on ? `${on.label}, in More` : 'More'}
            tip={on?.label ?? 'More'}
            tipSide="right"
            side="right"
            align="start"
            items={[...moreHead, ...more.map(asItem)]}
            data-on={on ? '' : undefined}
            className="nav-item"
          >
            <NavParts icon={on?.icon ?? Ellipsis} label={on?.label ?? 'More'} />
          </Menu>
        </span>
      ) : (
        more.map((p) => <PlaceLink key={p.key} p={p} form={form} />)
      )}
      <span className="flex-1" />
      {foot}
    </nav>
  )
}

/** Under 700: the places along the bottom, each a 48px target with its name, and More for the rest. */
export function BottomBar({
  places,
  more,
  on,
  anchor,
}: {
  places: Place[]
  more: MenuItem[]
  /** the place open from More, if one is: More wears its icon and name */
  on?: { label: string; icon?: LucideIcon }
  anchor: Ref<HTMLElement>
}) {
  return (
    <nav ref={anchor} aria-label="Places" className="bottom-bar">
      {places.map((p) => (
        <span key={p.key}>
          <PlaceLink p={p} form="bar" />
        </span>
      ))}
      <span>
        <Menu
          variant="ghost"
          label={on ? `${on.label}, in More` : 'More'}
          side="top"
          align="end"
          items={more}
          data-on={on ? '' : undefined}
          className="nav-item"
        >
          <NavParts icon={on?.icon ?? Ellipsis} label={on?.label ?? 'More'} />
        </Menu>
      </span>
    </nav>
  )
}
