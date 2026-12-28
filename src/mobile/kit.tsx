// The phone's parts, drawn as iOS draws them (their look is ios.css): a page with a large title that folds into a glass
// bar, inset grouped lists of rows that swipe left for their actions, skeleton rows the shape of the rows to come, a
// segmented control, a row of chips and the tab bar. Every press is the kit's Button (design/Button.tsx), so a write
// still shows pending, done and its reason on the control it was pressed on.
import { Count, type SignalAt } from '../design/Count.tsx'
import { ChevronDown, ChevronLeft, ChevronRight, LoaderCircle, type LucideIcon } from 'lucide-react'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { wordOf, type Standing } from '../../shared/workState.ts'
import { Btn } from '../design/Btn.tsx'
import { StateMark, stateText } from '../design/StateMark.tsx'
import { direction, rubber } from './gesture.ts'

/** A press with the look of the part it is in (ios.css): the kit's button with no recipe of its own. */
export const Tap = (p: Omit<ComponentProps<typeof Btn>, 'variant'>) => <Btn variant="bare" why="none" {...p} />

/** A phone on its side: little height, so no large title and a slim tab bar. */
const SHORT = '(max-height: 480px)'
export function useShort() {
  const [short, set] = useState(() => matchMedia(SHORT).matches)
  useEffect(() => {
    const m = matchMedia(SHORT)
    const f = () => set(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return short
}

// --- a page: its bar, its large title (or a head of its own), pull to refresh ----------------------------------------

export type BackTo = { label: string; onBack: () => void }

export function Screen({
  name,
  sub,
  head,
  back,
  trailing,
  onRefresh,
  fill,
  below,
  top,
  children,
}: {
  /** the page's name: the large title, and the bar's once it has scrolled under it */
  name: string
  /** one line under the large title */
  sub?: ReactNode
  /** a head of its own in place of the large title (a detail page: its id and its title) */
  head?: ReactNode
  back?: BackTo
  trailing?: ReactNode
  /** pull down at the top to read the list again */
  onRefresh?: () => Promise<unknown>
  /** the content fills the room between the bars and scrolls itself (a reader) */
  fill?: boolean
  /** room at the bottom for the chat bar */
  below?: boolean
  /** a scroll to the top asked for (the tab tapped again): its count */
  top?: number
  children: ReactNode
}) {
  const short = useShort()
  const scroll = useRef<HTMLDivElement>(null),
    headEl = useRef<HTMLDivElement>(null)
  const [solid, setSolid] = useState(!!fill)
  useLayoutEffect(() => {
    const el = scroll.current
    if (!el) return
    const f = () => setSolid(el.scrollTop > Math.max(4, (headEl.current?.offsetHeight ?? 0) - 6))
    f()
    el.addEventListener('scroll', f, { passive: true })
    return () => el.removeEventListener('scroll', f)
  }, [fill])
  useEffect(() => {
    if (top) scroll.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [top])
  const pull = usePull(scroll, onRefresh)
  const style = below ? ({ '--ios-below': '54px' } as CSSProperties) : undefined
  return (
    <div className={short ? 'ios-short' : undefined} style={style}>
      {fill ? (
        <div className="ios-fill">{children}</div>
      ) : (
        <div ref={scroll} className="ios-scroll">
          {onRefresh && (
            <div aria-hidden className="ios-pull" style={{ opacity: pull.busy ? 1 : Math.min(1, pull.y / 64) }}>
              <LoaderCircle
                className={`size-6 ${pull.busy ? 'animate-spin' : ''}`}
                style={pull.busy ? undefined : { rotate: `${pull.y * 4}deg` }}
              />
            </div>
          )}
          <div
            className="ios-pulled"
            data-dragging={pull.dragging ? '' : undefined}
            style={pull.y ? { translate: `0 ${pull.y}px` } : undefined}
          >
            <div ref={headEl}>
              {head ?? (
                <div className="ios-head">
                  <h1 className="ios-large">{name}</h1>
                  {sub !== undefined && <p className="ios-head-sub ios-sub ios-dim ios-one">{sub}</p>}
                </div>
              )}
            </div>
            {children}
          </div>
        </div>
      )}
      <NavBar name={name} back={back} trailing={trailing} solid={solid || short} />
    </div>
  )
}

function NavBar({
  name,
  back,
  trailing,
  solid,
}: {
  name: string
  back?: BackTo
  trailing?: ReactNode
  solid: boolean
}) {
  return (
    <header className="ios-nav" data-solid={solid ? '' : undefined}>
      <div className="ios-nav-row">
        <div className="ios-nav-side">
          {back && (
            <Tap className="ios-navbtn ios-back ios-body" onClick={back.onBack} aria-label={`Back to ${back.label}`}>
              <ChevronLeft aria-hidden />
              <span className="ios-one">{back.label}</span>
            </Tap>
          )}
        </div>
        <h2 className="ios-nav-title ios-headline ios-one" aria-hidden={!solid}>
          {name}
        </h2>
        <div className="ios-nav-side">{trailing}</div>
      </div>
    </header>
  )
}

/** An icon in the bar (a menu, copy): tinted, a thumb wide. */
export const NavIcon = ({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) => (
  <Tap className="ios-navbtn" onClick={onClick} aria-label={label}>
    <Icon aria-hidden />
  </Tap>
)

/** Pull down at the top of a page: the list is read again; the spinner stays until it answers. */
function usePull(scroll: React.RefObject<HTMLDivElement | null>, onRefresh?: () => Promise<unknown>) {
  const [y, setY] = useState(0)
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const run = useRef(onRefresh)
  run.current = onRefresh
  const on = !!onRefresh
  useEffect(() => {
    const el = scroll.current
    if (!el || !on) return
    let y0: number | undefined,
      at = 0,
      held = false
    const start = (e: TouchEvent) => {
      y0 = el.scrollTop <= 0 && !held ? e.touches[0].clientY : undefined
      at = 0
    }
    const move = (e: TouchEvent) => {
      if (y0 === undefined) return
      const dy = e.touches[0].clientY - y0
      if (dy <= 0 || el.scrollTop > 0) {
        if (at) setY((at = 0))
        if (el.scrollTop > 0) y0 = undefined
        return
      }
      e.preventDefault()
      at = Math.min(130, dy * 0.5)
      setDragging(true)
      setY(at)
    }
    const end = () => {
      if (y0 === undefined) return
      y0 = undefined
      setDragging(false)
      if (at < 64 || !run.current) {
        setY((at = 0))
        return
      }
      held = true
      setBusy(true)
      setY(56)
      const t0 = Date.now()
      void run
        .current()
        .catch(() => {})
        .then(() => new Promise((r) => setTimeout(r, Math.max(0, 600 - (Date.now() - t0)))))
        .then(() => {
          held = false
          setBusy(false)
          setY((at = 0))
        })
    }
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('touchend', end)
    el.addEventListener('touchcancel', end)
    return () => {
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', end)
    }
  }, [scroll, on])
  return { y, busy, dragging }
}

// --- inset grouped lists ---------------------------------------------------------------------------------------------

/** A section of a list: its header (and count), its rows in one rounded card, its footer. Folded when it is the
 *  kind you rarely need; a tap on the header opens it. */
export function Group({
  head,
  n,
  folded,
  footer,
  children,
}: {
  head?: ReactNode
  n?: number
  folded?: boolean
  footer?: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useState(!folded)
  if (n === 0) return null
  const foldable = folded !== undefined
  return (
    <section className="ios-group">
      {head !== undefined &&
        (foldable ? (
          <Tap className="ios-group-h ios-foot" aria-expanded={open} onClick={() => setOpen(!open)}>
            <span>{head}</span>
            {n !== undefined && <span className="ios-num">{n}</span>}
            <ChevronDown aria-hidden />
          </Tap>
        ) : (
          <h3 className="ios-group-h ios-foot">
            <span>{head}</span>
            {n !== undefined && <span className="ios-num">{n}</span>}
          </h3>
        ))}
      {open && <ul className="ios-list">{children}</ul>}
      {footer && <p className="ios-group-f ios-foot">{footer}</p>}
    </section>
  )
}

/** What a row does when swiped left: one of the actions the row's item already offers. */
export type RowAct = {
  key: string
  label: string
  icon: LucideIcon
  tone: 'stop' | 'go' | 'ok' | 'plain'
  run?: () => void
  href?: string
}
const ACT_W = 76
// one row open at a time: opening one closes the other
let openRow: (() => void) | undefined

/** A row: its state's mark (or a dot, or an icon), its title, a line under it, a value at the end and a chevron. Swiped left it
 *  shows `acts`; a tap opens it (or closes the actions, when they show). */
export function Cell({
  at,
  dot,
  icon: Icon,
  text,
  sub,
  line,
  trail,
  onClick,
  href,
  acts,
  act,
  chevron = true,
  strong,
  disabled,
}: {
  at?: Standing // a piece of work: its state's mark in front, its word first in the line under it (shared/workState.ts)
  dot?: string
  icon?: LucideIcon
  text: ReactNode
  sub?: ReactNode
  /** the line under it as the list writes it, in place of the state's word and `sub` */
  line?: ReactNode
  trail?: ReactNode
  onClick?: () => void
  href?: string
  acts?: RowAct[]
  /** the row's one step, a button at its end (it moves with the row when that is swiped) */
  act?: ReactNode
  chevron?: boolean
  strong?: boolean
  disabled?: boolean
}) {
  const [x, setX] = useState(0)
  const [drag, setDrag] = useState(false)
  const g = useRef<{ x0: number; y0: number; base: number; dir?: 'x' | 'y' }>(undefined)
  const moved = useRef(false),
    off = useRef(0)
  const max = (acts?.length ?? 0) * ACT_W
  const set = (v: number) => setX((off.current = v))
  const close = () => {
    set(0)
    if (openRow === close) openRow = undefined
  }
  const swipe = max
    ? {
        onPointerDown: (e: React.PointerEvent) => {
          if (e.button !== 0 || e.clientX < 24) return // the left edge is the page's: Back
          g.current = { x0: e.clientX, y0: e.clientY, base: off.current }
        },
        onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
          const s = g.current
          if (!s || s.dir === 'y') return
          const dx = e.clientX - s.x0,
            dy = e.clientY - s.y0
          if (!s.dir) {
            s.dir = direction(dx, dy)
            if (s.dir === 'x') {
              e.currentTarget.setPointerCapture(e.pointerId)
              setDrag(true)
              if (openRow && openRow !== close) openRow()
            }
            return
          }
          set(rubber(s.base + dx, max))
        },
        onPointerUp: () => {
          const s = g.current
          g.current = undefined
          if (s?.dir !== 'x') return
          moved.current = true
          setDrag(false)
          if (off.current < -max / 2) {
            set(-max)
            openRow = close
          } else close()
        },
        onPointerCancel: () => {
          g.current = undefined
          setDrag(false)
          if (off.current > -max) close()
        },
      }
    : {}
  const tap = (e: React.MouseEvent) => {
    if (moved.current) {
      moved.current = false
      e.preventDefault()
      return
    }
    if (off.current) {
      e.preventDefault()
      close()
      return
    }
    onClick?.()
  }
  const face = (
    <>
      <span
        className={at ? 'ios-lead ios-lead-mark' : Icon ? 'ios-lead ios-lead-icon' : dot ? 'ios-lead' : 'ios-lead-none'}
      >
        {at ? (
          <StateMark state={at.state} />
        ) : Icon ? (
          <Icon aria-hidden />
        ) : dot ? (
          <span className={`ios-dot ${dot}`} />
        ) : null}
      </span>
      <span className="ios-main">
        <span className="ios-text">
          <span className={`block ${strong ? 'ios-headline' : 'ios-body'} ${sub || at || line ? 'ios-clamp2' : ''}`}>
            {text}
          </span>
          {line ??
            ((sub || at) && (
              <span className="mt-0.5 block ios-sub ios-dim ios-one">
                {at && <span className={`font-medium ${stateText(at.state)}`}>{wordOf(at)}</span>}
                {at?.note && ` · ${at.note}`}
                {at && sub && ' · '}
                {sub}
              </span>
            ))}
        </span>
        {trail !== undefined && !act && <span className="ios-trail ios-sub">{trail}</span>}
        {chevron && !act && (onClick || href) && <ChevronRight aria-hidden className="ios-chev" />}
      </span>
    </>
  )
  const faceProps = {
    className: 'ios-face',
    'data-dragging': drag ? '' : undefined,
    style: x ? { translate: `${x}px 0` } : undefined,
    ...swipe,
  }
  return (
    <li className="ios-cell" data-act={act ? '' : undefined}>
      {max > 0 && x < 0 && (
        <div className="ios-acts">
          {acts!.map((a) =>
            a.href ? (
              <a
                key={a.key}
                href={a.href}
                target="_blank"
                rel="noreferrer"
                className="ios-act ios-cap"
                data-tone={a.tone}
                onClick={close}
              >
                <a.icon aria-hidden />
                {a.label}
              </a>
            ) : (
              <Tap
                key={a.key}
                className="ios-act ios-cap"
                data-tone={a.tone}
                onClick={() => {
                  close()
                  a.run?.()
                }}
              >
                <a.icon aria-hidden />
                {a.label}
              </Tap>
            ),
          )}
        </div>
      )}
      {href ? (
        <a
          {...faceProps}
          href={href}
          target={/^https?:/.test(href) ? '_blank' : undefined}
          rel="noreferrer"
          onClick={tap}
        >
          {face}
        </a>
      ) : (
        <Tap {...faceProps} onClick={tap} disabled={disabled || (!onClick && !max)}>
          {face}
        </Tap>
      )}
      {act && (
        <span className="ios-cell-act" data-dragging={faceProps['data-dragging']} style={faceProps.style}>
          {act}
        </span>
      )}
    </li>
  )
}

/** The rows to come, before the list is read: the same heights, so nothing moves when they land. */
export function SkeletonGroup({ rows = 4, header = true }: { rows?: number; header?: boolean }) {
  return (
    <section className="ios-group" aria-hidden>
      {header && (
        <div className="ios-group-h">
          <span className="ios-bone h-3 w-24" />
        </div>
      )}
      <ul className="ios-list">
        {Array.from({ length: rows }, (_, i) => (
          <li key={i} className="ios-cell">
            <div className="ios-face">
              <span className="ios-lead">
                <span className="ios-dot bg-fill-strong" />
              </span>
              <span className="ios-main">
                <span className="ios-text">
                  <span className="block ios-body">
                    <span className="ios-bone my-0.5 h-4" style={{ width: `${[78, 64, 86, 70][i % 4]}%` }} />
                  </span>
                  <span className="mt-0.5 block ios-sub">
                    <span className="ios-bone my-0.5 h-3 w-2/5" />
                  </span>
                </span>
                <span className="ios-bone h-3 w-6" />
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** A choice of two or three, the system's way: a thumb slides under the one chosen. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  className = '',
}: {
  value: T
  options: { id: T; label: ReactNode }[]
  onChange: (v: T) => void
  className?: string
}) {
  const i = Math.max(
    0,
    options.findIndex((o) => o.id === value),
  )
  return (
    <div className={`ios-seg ${className}`} role="group">
      <span
        aria-hidden
        className="ios-seg-thumb"
        style={{ width: `calc((100% - 4px) / ${options.length})`, translate: `${i * 100}% 0` }}
      />
      {options.map((o) => (
        <Tap key={o.id} className="ios-seg-opt ios-sub" aria-pressed={o.id === value} onClick={() => onChange(o.id)}>
          {o.label}
        </Tap>
      ))}
    </div>
  )
}

export type ChipGroup = {
  value: string
  options: { id: string; label: string; n?: number }[]
  onChange: (v: string) => void
}
/** Filters in one row that scrolls sideways under the title; a group with no real choice is left out. */
export function Chips({ groups }: { groups: ChipGroup[] }) {
  const shown = groups.filter((g) => g.options.length > 2)
  if (!shown.length) return null
  return (
    <div className="ios-chips">
      {shown.flatMap((g, gi) =>
        g.options.map((o) => (
          <Tap
            key={`${gi}:${o.id}`}
            className="ios-chip ios-sub"
            aria-pressed={g.value === o.id}
            onClick={() => g.onChange(o.id)}
          >
            {o.label}
            {o.n !== undefined && <span className="ios-num opacity-60">{o.n}</span>}
          </Tap>
        )),
      )}
    </div>
  )
}

/** A signal on a tab or a segment: what needs you (amber), what is at work (blue). */
export const Badge = ({ tone = 'wait', ...signal }: SignalAt & { tone?: 'wait' | 'run' }) => (
  <Count {...signal} className={`ios-badge ${tone === 'run' ? 'bg-run' : 'bg-wait'}`} />
)

export type TabDef<T extends string> = {
  id: T
  icon: LucideIcon
  label: string
  signal?: SignalAt
  tone?: 'wait' | 'run'
}
/** The tab bar: icon over its name, a count on it, clear of the home indicator. */
export function TabBar<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: TabDef<T>[]
  value: T
  onChange: (t: T) => void
}) {
  return (
    <nav className="ios-tabbar" aria-label="Tabs">
      <div className="ios-tabs">
        {tabs.map((t) => (
          <Tap
            key={t.id}
            className="ios-tab"
            aria-current={t.id === value ? 'page' : undefined}
            onClick={() => onChange(t.id)}
          >
            <t.icon aria-hidden />
            <span>{t.label}</span>
            {t.signal && <Badge {...t.signal} tone={t.tone} />}
          </Tap>
        ))}
      </div>
    </nav>
  )
}
