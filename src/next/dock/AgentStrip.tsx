// The agents strip: who the chat box talks to, in one cell of the shell's grid (the dock row of the list column; the rail's
// foot where the window has no list column). The cell gives the place and the width; everything here reads the cell
// (a container query), never the window, so it is the same strip wherever the shell puts it.
//   in the cell   one line (Cluster), the cell's inset the list rows' own, small controls, on the line of the chat box's bar
//   left          the seats: the front desk first, then an agent each (its cursor in its colour, a short name; the focused
//                 one filled; amber when it waits for you). Past the third, or in a cell too narrow for three, they are
//                 "+N", which opens the panel
//   right         the rate, one quiet button (gauge + tokens a minute): it opens the panel
//   a narrow cell the button alone (gauge + how many agents): the panel has every seat
//   the panel     the kit's menu surface over the strip, as wide as the cell less its insets: the rate, what is held at the
//                 front desk, then a kit Row per agent (arrows walk them, Enter talks to it, Esc closes)
// Every part has its width (tabular figures, reserved): an agent arriving or ending, or a number changing, moves nothing.
// The keys between agents are design/shortcuts.ts (Alt+↓ / ↑, with Shift the ones that wait on you): the seat they go to
// says its name for a moment over the strip, and the seats beside the focused one show their key in their tip.
//   1 agent    ▸ ● #102                              ◔ 3.1k
//   4 agents   ▸ ● #110  ● #102  ● AC-200  +1         ◔ 12k
//   rail       ◔ 4
import { Gauge, Square } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useArm } from '../../arm.tsx'
import { Button } from '../../design/Button.tsx'
import { Dot } from '../../design/Dot.tsx'
import { Kbd } from '../../design/Kbd.tsx'
import { Cluster } from '../../design/layout/Cluster.tsx'
import { move, navKey } from '../../design/listNav.ts'
import { Menu } from '../../design/Menu.tsx'
import { anchorTo, fitInWindow, hide, placeNow, showAt } from '../../design/pop.ts'
import { K } from '../../design/shortcuts.ts'
import { useNow } from '../../lib.ts'
import { short } from '../../time.ts'
import { hueStyle, hueVar } from '../cursor/hue.ts'
import { ListRow } from '../kit/Row.tsx'
import {
  costOf,
  DESK,
  isGuide,
  pageOf,
  rateOf,
  SEATS,
  shortOf,
  wordsOf,
  type Focus,
  type Routed,
  type Seated,
} from './desk.ts'
import { placeItems } from './parts.tsx'
import { useAnnounced, type Desk } from './useDesk.ts'
import { clockOf } from './watch.ts'
import './dock.css'

/** An agent's own cursor, small, in its colour (cursor/hue.ts: the colour its cursor has on the page when it is focused). It
 *  breathes while the agent works, is an outline while it waits for a machine, and carries an amber dot when it waits for you. */
function Cur({ j }: { j: Seated }) {
  return (
    <span
      className="desk-cur"
      data-state={j.state}
      style={isGuide(j) ? hueVar(j.hue) : hueStyle(pageOf(j)?.id ?? j.id)}
      aria-hidden
    >
      <svg viewBox="0 0 20 22">
        <path d={ARROW} />
      </svg>
      {j.state === 'asks' && <Dot tone="wait" />}
    </span>
  )
}

/** The seats a cell of each width has room for (dock.css hides the rest by the same numbers): its "+N" counts them. */
const FITS = [SEATS, 0] as const
const SAY_MS = 1600

export function AgentStrip({
  desk,
  advanced,
  open,
  panel,
}: {
  desk: Desk
  advanced: boolean
  /** the kit's gallery: the panel drawn open, in the page (several stand side by side there; a popover is one at a time) */
  panel?: 'shown'
  /** the person focuses an agent (its item opens) or the front desk (the open item closes) */
  open: (j: Seated | Focus) => void
}) {
  const now = useNow(1000)
  const { armed, arm } = useArm()
  const id = 'desk' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const strip = useRef<HTMLDivElement>(null),
    pop = useRef<HTMLDivElement>(null),
    say = useRef<HTMLSpanElement>(null)
  const [shown, setShown] = useState(false)
  const by = new Map<string, Seated>([...desk.ledger, ...(desk.guides ?? [])].map((j) => [j.key, j]))
  const seated = desk.seats.filter((k): k is string => !!k).map((k) => by.get(k)!)
  // the seat that is marked: the guide that has the page, else the agent the box talks to
  const on = desk.guide ?? (desk.focus.at === 'agent' ? desk.focus.key : undefined)
  const home = desk.focus.at === 'desk' && !desk.guide
  const any = seated.length > 0 || desk.held.length > 0

  // the keys of the seats beside the focused one (the ring of desk.ts step: the front desk, then the seats in order)
  const ring = ['desk', ...desk.order]
  const at = on ? ring.indexOf(on) : 0
  const nextKey = ring.length > 1 ? ring[(Math.max(at, 0) + 1) % ring.length] : undefined
  const prevKey = ring.length > 2 ? ring[(Math.max(at, 0) + ring.length - 1) % ring.length] : undefined
  const keyOf = (k: string) => (k === nextKey ? K.agentNext : k === prevKey ? K.agentPrev : undefined)

  // the panel: the kit's menu surface, tied to the strip (as wide as it: dock.css), opened by a press
  useLayoutEffect(() => {
    if (pop.current && strip.current && !panel) anchorTo(pop.current, strip.current, PLACE)
  })
  const rows = () => [...(pop.current?.querySelectorAll<HTMLElement>('.row > [data-nav]') ?? [])]
  const close = () => hide(pop.current)
  const show = () => {
    const p = pop.current,
      a = strip.current
    if (!p || !a) return
    try {
      if (!p.matches(':popover-open')) p.showPopover()
    } catch {
      return
    }
    placeNow(p, a, PLACE)
    fitInWindow(p)
    const all = rows()
    ;(all.find((r) => r.parentElement?.getAttribute('aria-current') === 'true') ?? all[0])?.focus({
      preventScroll: true,
    })
  }
  const toggle = () => (pop.current?.matches(':popover-open') ? close() : show())
  const onKey = (e: KeyboardEvent) => {
    const nav = navKey(e.key)
    if (!nav) return
    const all = rows()
    e.preventDefault()
    all[move(nav, all.indexOf(document.activeElement as HTMLElement), all.length)]?.focus()
  }
  // (the preview's screens open it by the address: ?agents=open)
  const asked = useRef(typeof location !== 'undefined' && new URLSearchParams(location.search).get('agents') === 'open')
  useEffect(() => {
    if (asked.current && any) {
      asked.current = false
      show()
    }
  })

  // a switch made with the keys: the seat's name and what its agent does, over the strip, for a moment
  const told = useAnnounced(SAY_MS)
  const toldJ = told && told !== 'desk' ? by.get(told) : undefined
  useEffect(() => {
    const p = say.current,
      root = strip.current
    if (!p || !root) return
    if (!told) return hide(p)
    const seat = [...root.querySelectorAll<HTMLElement>('[data-seat]')].find(
      (el) => el.dataset.seat === told && el.offsetParent,
    )
    showAt(p, seat ?? root.querySelector<HTMLElement>('[data-desk-meter]') ?? root, PLACE)
  }, [told])

  if (!any) return null
  const cost = costOf(desk.rate?.usdPerHour)
  const talk = (to: Seated | Focus) => {
    close()
    open(to)
  }
  const meterName = `Agents: ${seated.length} at work${desk.held.length ? `, ${desk.held.length} held at the front desk` : ''}`
  return (
    <div className="desk-cell">
      {/* (the cell less its insets: the panel is tied to this box, and is as wide) */}
      <div ref={strip} className="desk-line">
        <Cluster wrap={false} gap={0.5} className="desk-strip" data-desk-strip>
          <div className="desk-seats" role="group" aria-label="Who the chat box talks to">
            {/* the front desk's own seat, always first: where the focus is when no agent has it, and the way back (Esc) */}
            <Button
              variant="ghost"
              size="sm"
              className="desk-seat desk-home"
              data-seat="desk"
              data-on={home ? '' : undefined}
              aria-pressed={home}
              label="Front desk: your words are routed to the right agent"
              tip="Front desk · routes your words"
              keys={home ? undefined : (keyOf('desk') ?? K.chatOut)}
              tipSide="top"
              onClick={() => open(DESK)}
            >
              <span className="desk-cur" aria-hidden>
                <svg viewBox="0 0 20 22">
                  <path d={ARROW} />
                </svg>
              </span>
            </Button>
            {desk.seats.slice(0, SEATS).map((k, i) => {
              const j = k ? by.get(k) : undefined
              // (an agent ended: its seat stays, empty, so no other moves)
              if (!j) return <span key={i} className="desk-seat" data-empty="" data-nth={i + 1} />
              return (
                <Button
                  key={i}
                  variant="ghost"
                  size="sm"
                  className="desk-seat"
                  data-nth={i + 1}
                  data-seat={j.key}
                  data-on={on === j.key ? '' : undefined}
                  data-state={j.state}
                  aria-pressed={on === j.key}
                  label={`${j.label}: ${wordsOf(j)}`}
                  tip={`${j.label} · ${wordsOf(j)}`}
                  keys={on === j.key ? undefined : keyOf(j.key)}
                  tipSide="top"
                  onClick={() => open(j)}
                >
                  <Cur j={j} />
                  <span className="desk-seat-name">{shortOf(j)}</span>
                </Button>
              )
            })}
            {/* the seats this cell has no room for, as a count that opens the panel: one per width, the cell shows its own
              (the focused agent sits past the seats: the count is the filled one) */}
            <span className="desk-more">
              {FITS.map((fit) => {
                const past = desk.seats.slice(fit).filter((k): k is string => !!k)
                return past.length ? (
                  <Button
                    key={fit}
                    variant="ghost"
                    size="sm"
                    className="desk-more-n nums"
                    data-fit={fit}
                    data-on={on && past.includes(on) ? '' : undefined}
                    label={`${past.length} more: every agent`}
                    onClick={toggle}
                  >
                    +{past.length}
                  </Button>
                ) : null
              })}
            </span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="desk-meter"
            data-desk-meter
            data-on={shown ? '' : undefined}
            aria-haspopup="menu"
            aria-expanded={shown}
            aria-controls={id}
            label={meterName}
            tip={shown ? undefined : `${rateOf(desk.rate?.tokensPerMin)} tokens a minute · ${seated.length} agents`}
            tipSide="top"
            onClick={toggle}
          >
            {/* (one 14px place: the gauge, or the amber dot while a message is held at the front desk) */}
            <span className="desk-ico">
              {desk.held.length ? <Dot tone="wait" /> : <Gauge aria-hidden className="size-3.5 text-fg-3" />}
            </span>
            <span className="desk-rate nums">{rateOf(desk.rate?.tokensPerMin)}</span>
            <span className="desk-count nums">{seated.length}</span>
          </Button>
        </Cluster>
      </div>
      <div
        ref={pop}
        id={id}
        popover={panel ? undefined : 'auto'}
        role="menu"
        aria-label="Agents and the front desk"
        data-noshift
        data-shown={panel ? '' : undefined}
        className="pop menu-pop desk-panel"
        onKeyDown={onKey}
        onToggle={(e) => setShown((e.nativeEvent as ToggleEvent).newState === 'open')}
      >
        <p role="presentation" className="label desk-head">
          <span className="min-w-0 truncate">
            <span className="nums text-fg-1">{rateOf(desk.rate?.tokensPerMin)}</span> tokens a minute
            {cost && <span className="nums"> · {cost}</span>}
          </span>
        </p>
        {desk.held.length > 0 && (
          <>
            <Heading n={desk.held.length}>Held at the front desk</Heading>
            {desk.held.map((r) => (
              <HeldRow key={r.id} r={r} desk={desk} />
            ))}
          </>
        )}
        <Heading n={seated.length} keys={ring.length > 1 ? `${K.agentNext} / ${K.agentPrev}` : undefined}>
          Agents
        </Heading>
        <ListRow
          size="sm"
          current={home}
          lead={
            <span className="desk-cur" aria-hidden>
              <svg viewBox="0 0 20 22">
                <path d={ARROW} />
              </svg>
            </span>
          }
          // (the row's name and what it is, on one line)
          {...{ title: 'Front desk', hint: 'routes your words' }}
          onClick={() => talk(DESK)}
        />
        {seated.map((j) => (
          <ListRow
            key={j.key}
            size="sm"
            current={on === j.key}
            lead={<Cur j={j} />}
            // (the row's name and what its agent is doing, on one line; a guide: what was asked)
            {...{ title: j.label, hint: isGuide(j) && j.title ? `${wordsOf(j)} · ${j.title}` : wordsOf(j) }}
            slots={[
              // (an agent's own rate is Advanced; the clock is for both)
              ...(advanced
                ? [
                    {
                      w: 36,
                      node: <span className="nums">{!isGuide(j) && j.tokensPerMin ? rateOf(j.tokensPerMin) : ''}</span>,
                    },
                  ]
                : []),
              {
                w: 52,
                node: (
                  <time className="nums">
                    {!j.since ? '' : j.state === 'asks' ? short(j.since, now) : clockOf(now - Date.parse(j.since))}
                  </time>
                ),
              },
            ]}
            actions={
              // (an icon: the row keeps its words; a second press confirms, as Stop on the Agents page does)
              <Button
                variant="ghost"
                size="sm"
                tone="danger"
                icon={Square}
                label={armed === j.key ? `Press again to stop ${j.label}` : `Stop ${j.label}`}
                tip={armed === j.key ? 'Press again to stop it' : 'Stop'}
                tipSide="top"
                busy={desk.stopping === j.key}
                armed={armed === j.key}
                onClick={() => arm(j.key, () => desk.stop(j))}
              />
            }
            onClick={() => talk(j)}
          />
        ))}
      </div>
      {/* where the keys just went: the tip's own material, over the seat, and gone again. It lies over the page: nothing moves */}
      <span
        ref={say}
        popover="manual"
        role="status"
        data-side="top"
        data-noshift
        className="pop tip pointer-events-none"
      >
        <span className="tip-row">
          <span className="tip-text">
            {told === 'desk' ? 'Front desk' : toldJ ? `${toldJ.label} · ${wordsOf(toldJ)}` : ''}
          </span>
        </span>
      </span>
    </div>
  )
}
const PLACE = { side: 'top', align: 'start' } as const
const ARROW = 'M2 1.5 L2 17.5 L6.4 13.6 L9.4 20.2 L12.4 18.9 L9.5 12.4 L15.6 12.2 Z'

/** A group's name in the panel, as a menu says its groups, with how many it holds. */
function Heading({ n, keys, children }: { n: number; keys?: string; children: string }) {
  return (
    <div role="presentation" className="label">
      <span className="min-w-0 truncate">{children}</span>
      <span className="nums">{n}</span>
      {keys && <Kbd keys={keys} />}
    </div>
  )
}

/** A message held at the front desk, in the panel: its words, and where it could go one menu away. */
function HeldRow({ r, desk }: { r: Routed; desk: Desk }) {
  return (
    <div className="desk-row" data-held="">
      <span className="desk-held">
        <span className="desk-ico">
          <Dot tone="wait" />
        </span>
        <span className="min-w-0 truncate">“{r.text}”</span>
      </span>
      <Menu variant="ghost" size="sm" side="top" align="end" busy={desk.busy} items={placeItems(r, desk)}>
        Send to
      </Menu>
    </div>
  )
}
