// The rail: the few places of the new shell, as icons (with their names under them once the app is 1100 wide), then
// "More", and at the foot the Status control and you. Under 700 the same places are a bar of four along the bottom.
// A place is a link (it has an address; a modified click opens it in a new tab); what opens a list is the kit's Menu.
import { Ellipsis, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, type ReactNode, type Ref } from 'react'
import { addLegend } from '../../design/hints.ts'
import { Menu, type MenuItem } from '../../design/Menu.tsx'
import { Tip } from '../../design/Tip.tsx'
import { plainClick } from '../inbox/Inbox.tsx'

export type Place = {
  key: string
  label: string
  icon: LucideIcon
  href: string
  on: boolean
  go: () => void
  keys?: string
  badge?: number
}

/** One shape for everything on the rail, a link or a menu's button: the icon, and its name under it when there is room. */
const item = (labelled: boolean, on?: boolean) =>
  `relative flex w-full flex-col items-center justify-center gap-0.5 rounded-ctl px-0 ${labelled ? 'h-14' : 'h-11'} ${on ? 'sel text-accent-text' : 'text-fg-3 hov hover:text-fg-1'}`
const Name = ({ children }: { children: string }) => (
  <span className="max-w-full truncate px-1 text-micro font-medium">{children}</span>
)

function Badge({ n }: { n?: number }) {
  // the place is kept by position, not by flow: a count arriving moves nothing
  return n ? (
    <span className="absolute left-3.5 -top-1.5 min-w-4 rounded-full bg-accent px-1 text-center text-micro font-semibold tabular-nums leading-4 text-on-accent">
      {n > 99 ? '99+' : n}
    </span>
  ) : null
}

function PlaceLink({ p, labelled, side = 'right' }: { p: Place; labelled: boolean; side?: 'right' | 'top' }) {
  const link = (
    <a
      href={p.href}
      aria-current={p.on ? 'page' : undefined}
      aria-label={p.badge ? `${p.label}, ${p.badge} need you` : p.label}
      onClick={plainClick(p.go)}
      className={item(labelled, p.on)}
    >
      <span className="relative">
        <p.icon aria-hidden className="size-5" />
        <Badge n={p.badge} />
      </span>
      {labelled && <Name>{p.label}</Name>}
    </a>
  )
  // with its name under it, the name is said already: the tip is there for the shortcut (and the badge while ⌘ / Ctrl is held)
  return (
    <Tip text={labelled && !p.keys ? undefined : p.label} keys={p.keys} side={side} labels>
      {link}
    </Tip>
  )
}

/** The rail, from 700 up. `foot`: the Status control and you. */
export function Rail({
  places,
  more,
  moreOn,
  moreName,
  moreIcon: MoreIcon = Ellipsis,
  labelled,
  head,
  foot,
  hidden,
}: {
  places: Place[]
  more: MenuItem[]
  moreOn: boolean
  moreName?: string
  moreIcon?: LucideIcon
  labelled: boolean
  head?: ReactNode
  foot: ReactNode
  /** keys of places that have no control of their own on the rail (Settings): listed with More's */
  hidden?: [string, string][]
}) {
  // what More holds has keys too: while ⌘ / Ctrl is held they are listed beside it (design/KeyHints.tsx), as each
  // place on the rail wears its own
  const moreAt = useRef<HTMLSpanElement>(null)
  const legend = [
    ...more.flatMap((i): [string, string][] => ('id' in i && i.keys ? [[i.keys, i.label]] : [])),
    ...(hidden ?? []),
  ]
  const legendKey = legend.map((r) => r.join(':')).join('|')
  useEffect(() => {
    return moreAt.current && legend.length ? addLegend(moreAt.current, legend) : undefined
  }, [legendKey]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <nav
      aria-label="Places"
      className={`rail flex shrink-0 flex-col gap-1 border-r border-line bg-bg-rail px-2 py-3 ${labelled ? 'w-20' : 'w-16'}`}
    >
      {/* which repository everything below is about: first on the rail, one click from anywhere */}
      {head}
      {places.map((p) => (
        <PlaceLink key={p.key} p={p} labelled={labelled} />
      ))}
      {/* while one of its views is open, it names it (same icon, same width): the rail says where you are */}
      <span ref={moreAt} className="block w-full">
        <Menu
          variant="ghost"
          label={moreName ? `${moreName}, in More` : 'More'}
          tip={labelled ? undefined : (moreName ?? 'More')}
          tipSide="right"
          side="right"
          align="start"
          items={more}
          className={item(labelled, moreOn)}
        >
          <MoreIcon aria-hidden className="size-5" />
          {labelled && <Name>{moreName ?? 'More'}</Name>}
        </Menu>
      </span>
      <span className="flex-1" />
      {foot}
    </nav>
  )
}

/** Under 700: four along the bottom, each a full 56px target. */
export function BottomBar({
  places,
  more,
  moreOn,
  moreName,
  moreIcon: MoreIcon = Ellipsis,
  anchor,
}: {
  places: Place[]
  more: MenuItem[]
  moreOn: boolean
  moreName?: string
  moreIcon?: LucideIcon
  anchor: Ref<HTMLElement>
}) {
  return (
    <nav
      ref={anchor}
      aria-label="Places"
      className="flex shrink-0 gap-1 border-t border-line bg-bg-rail px-2 py-1"
      style={{ paddingBottom: 'max(0.25rem, env(safe-area-inset-bottom))' }}
    >
      {places.map((p) => (
        <span key={p.key} className="min-w-0 flex-1">
          <PlaceLink p={p} labelled side="top" />
        </span>
      ))}
      <span className="min-w-0 flex-1">
        <Menu
          variant="ghost"
          label={moreName ? `${moreName}, in More` : 'More'}
          side="top"
          align="end"
          items={more}
          className={item(true, moreOn)}
        >
          <MoreIcon aria-hidden className="size-5" />
          <Name>{moreName ?? 'More'}</Name>
        </Menu>
      </span>
    </nav>
  )
}
