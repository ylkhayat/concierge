// The agents strip: the agent watch of a server that has a front desk (desk.ts), in the same reserved slot and the same quiet
// look. Each agent at work is a seat (a dot and a few characters: "#102", "AC-200"): a press focuses it, which opens its item as
// a line of the watch always did; Tab in the chat box walks them. The focused one is filled; a dot breathes while its agent
// works, and is amber and still when it waits for the person. Seats hold still (desk.ts seat): an agent arriving or ending
// moves no other, and past the third they are a count. After them, the speedometer: tokens a minute over every agent, a
// press away from one line per agent (its own rate in Advanced, its clock, Stop) and the messages held at the front desk.
// Before them the front desk's own seat (its cursor in the accent): filled when no agent has the focus, a press (or Esc) away.
//   1 agent    ● #102                               ◔ 3.1k ⌄
//   4 agents   ● #110  ● #102  ● AC-200  +1          ◔ 12k ⌄
//   12 agents  ● #110  ● #102  ● AC-200  +9          ◔ 31k ⌄
import { Gauge, Square } from 'lucide-react'
import { useArm } from '../../arm.tsx'
import { Button } from '../../design/Button.tsx'
import { Dot } from '../../design/Dot.tsx'
import { Menu } from '../../design/Menu.tsx'
import { useNow } from '../../lib.ts'
import { short } from '../../time.ts'
import { Pop } from '../kit/Pop.tsx'
import { ListRow, SectionLabel } from '../kit/Row.tsx'
import { hueStyle } from '../cursor/hue.ts'
import { costOf, DESK, pageOf, rateOf, SEATS, shortOf, wordsOf, type Focus, type Journey, type Routed } from './desk.ts'
import { placeItems } from './parts.tsx'
import type { Desk } from './useDesk.ts'
import { clockOf } from './watch.ts'

/** An agent's own cursor, small, in its colour (cursor/hue.ts: the colour its cursor has on the page when it is focused). It
 *  breathes while the agent works, is an outline while it waits for a machine, and carries an amber dot when it waits for you. */
function Cur({ j }: { j: Journey }) {
  return (
    <span className="desk-cur" data-state={j.state} style={hueStyle(pageOf(j)?.id ?? j.id)} aria-hidden>
      <svg viewBox="0 0 20 22">
        <path d="M2 1.5 L2 17.5 L6.4 13.6 L9.4 20.2 L12.4 18.9 L9.5 12.4 L15.6 12.2 Z" />
      </svg>
      {j.state === 'asks' && <Dot tone="wait" />}
    </span>
  )
}

export function AgentStrip({
  desk,
  advanced,
  open,
}: {
  desk: Desk
  advanced: boolean
  /** the person focuses an agent (its item opens) or the front desk (the open item closes) */
  open: (j: Journey | Focus) => void
}) {
  const now = useNow(1000)
  const { armed, arm } = useArm()
  const by = new Map(desk.ledger.map((j) => [j.key, j]))
  const seated = desk.seats.filter((k): k is string => !!k).map((k) => by.get(k)!)
  if (!seated.length && !desk.held.length) return null
  const on = desk.focus.at === 'agent' ? desk.focus.key : undefined
  const more = Math.max(0, desk.seats.slice(SEATS).length)
  const cost = costOf(desk.rate?.usdPerHour)
  return (
    <div className="desk-strip" data-desk-strip>
      <div className="desk-seats" role="group" aria-label="Who the chat box talks to">
        {/* the front desk's own seat, always first: where the focus is when no agent has it, and the way back (Esc) */}
        <Button
          variant="ghost"
          size="sm"
          className="desk-seat desk-home"
          data-on={desk.focus.at === 'desk' ? '' : undefined}
          aria-pressed={desk.focus.at === 'desk'}
          label="Front desk: your words are routed to the right agent"
          tip="Front desk · routes your words · Esc"
          tipSide="top"
          onClick={() => open(DESK)}
        >
          <span className="desk-cur" aria-hidden>
            <svg viewBox="0 0 20 22">
              <path d="M2 1.5 L2 17.5 L6.4 13.6 L9.4 20.2 L12.4 18.9 L9.5 12.4 L15.6 12.2 Z" />
            </svg>
          </span>
        </Button>
        {desk.seats.slice(0, SEATS).map((k, i) => {
          const j = k ? by.get(k) : undefined
          // (an agent ended: its seat stays, empty, so no other moves)
          if (!j) return <span key={i} className="desk-seat" data-empty="" />
          return (
            <Button
              key={i}
              variant="ghost"
              size="sm"
              className="desk-seat"
              data-on={on === j.key ? '' : undefined}
              data-state={j.state}
              aria-pressed={on === j.key}
              label={`${j.label}: ${wordsOf(j)}`}
              tip={`${j.label} · ${wordsOf(j)}${on === j.key ? ' · talking to it' : ' · Tab'}`}
              tipSide="top"
              onClick={() => open(j)}
            >
              <Cur j={j} />
              <span className="desk-seat-name">{shortOf(j)}</span>
            </Button>
          )
        })}
        {/* (the focused agent sits past the seats: the count is the filled one) */}
        <span className="desk-more nums" data-on={on && !desk.seats.slice(0, SEATS).includes(on) ? '' : undefined}>
          {more > 0 && `+${more}`}
        </span>
      </div>
      <span className="desk-meter">
        <Pop
          wide
          name="Agents and the front desk"
          place={{ side: 'top', align: 'end' }}
          label={
            <>
              {/* (one 14px place: the gauge, or the amber dot while a message is held at the front desk) */}
              <span className="desk-ico">
                {desk.held.length ? <Dot tone="wait" /> : <Gauge aria-hidden className="size-3.5 text-fg-3" />}
              </span>
              <span className="desk-rate nums">{rateOf(desk.rate?.tokensPerMin)}</span>
            </>
          }
        >
          <p className="desk-head">
            <span className="desk-rate nums text-fg-1">{rateOf(desk.rate?.tokensPerMin)}</span> tokens a minute
            {cost && <span className="nums"> · {cost}</span>}
          </p>
          {desk.held.length > 0 && (
            <>
              <SectionLabel count={desk.held.length} className="px-pane-pad">
                Held at the front desk
              </SectionLabel>
              {desk.held.map((r) => (
                <HeldRow key={r.id} r={r} desk={desk} />
              ))}
            </>
          )}
          {seated.length > 0 && (
            <SectionLabel count={seated.length} className="px-pane-pad">
              Agents
            </SectionLabel>
          )}
          {seated.map((j) => (
            <ListRow
              key={j.key}
              size="sm"
              current={on === j.key}
              lead={<Cur j={j} />}
              // (the row's name and what its agent is doing, on one line)
              {...{ title: j.label, hint: wordsOf(j) }}
              slots={[
                // (an agent's own rate is Advanced; the clock is for both)
                ...(advanced
                  ? [{ w: 40, node: <span className="nums">{j.tokensPerMin ? rateOf(j.tokensPerMin) : ''}</span> }]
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
              onClick={() => open(j)}
            />
          ))}
        </Pop>
      </span>
    </div>
  )
}

/** A message held at the front desk, in the popover: its words, and where it could go one menu away. */
function HeldRow({ r, desk }: { r: Routed; desk: Desk }) {
  return (
    <ListRow
      size="sm"
      lead={<Dot tone="wait" />}
      // (the row's name: its words)
      {...{ title: `“${r.text}”` }}
      slots={[
        {
          w: 84,
          node: (
            <Menu variant="ghost" size="sm" side="top" align="end" busy={desk.busy} items={placeItems(r, desk)}>
              Send to
            </Menu>
          ),
        },
      ]}
    />
  )
}
