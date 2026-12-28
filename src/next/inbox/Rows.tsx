// Work's list: its rows (the kit's WorkRow, as the Inbox's are, laid by the list's own width) with what only Work has,
// a box to tick in select mode and the rows of a stack under one line that opens it; its headings; and the still rows
// both lists show while they are read.
import type { CountOf } from '../../design/Count.tsx'
import { Check, ChevronRight, Layers } from 'lucide-react'
import type { MouseEvent, ReactNode } from 'react'
import { SectionLabel, WorkRow } from '../kit/Row.tsx'
import { short } from '../../time.ts'
import { StateMark, stateText } from '../../design/StateMark.tsx'
import { wordOf, type Standing } from '../../../shared/workState.ts'

/** What a row says. */
export type Line = {
  key: string
  kind: 'pr' | 'ticket'
  id: string
  title: string
  state: Standing
  why: string // the state in words, with what belongs beside it
  at: string
  ref: string
  quiet?: boolean // finished: the same row, quieter
  section?: string // Work: the heading it sits under (held with the row)
  stack?: { n: number; of: number } // Work: its place in its stack (rows of one stack follow each other, bottom first)
}
export type Shown = Line & { gone?: boolean }

/** A plain left click goes through `go`; a modified one (new tab, new window) is the browser's. */
export const plainClick = (go: () => void) => (e: MouseEvent) => {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  e.preventDefault()
  go()
}

/** Select mode (Work): the row is a box to tick. `ok`: it can be run now (not one an agent already has). */
export type Pick = { on: boolean; ok: boolean; why?: string } // why: what keeps it from running, said in the row

export function Row({
  item,
  on,
  href,
  now,
  onOpen,
  pick,
  left,
  act,
}: {
  item: Shown
  on: boolean
  href: string
  now: number
  onOpen: () => void
  pick?: Pick
  left?: string
  /** the row's one step, as a button (work/RowAct.tsx). Not in select mode, not on a row that left the list */
  act?: ReactNode
}) {
  // it left this list and there is nothing to open (Work: merged or closed): the row says so and is not a link
  const dead = !!item.gone && !!left
  const place = item.stack && `${item.stack.n} of ${item.stack.of}`
  return (
    <li>
      <WorkRow
        lead={
          pick ? (
            <span
              className={`grid size-3.5 place-items-center rounded-chip ${pick.on ? 'bg-accent text-on-accent' : 'bg-fill-strong'}`}
            >
              {pick.on && <Check className="size-2.5" />}
            </span>
          ) : item.gone ? (
            <Check className="size-3 text-ok-text" />
          ) : (
            <StateMark state={item.state.state} />
          )
        }
        id={item.ref}
        name={item.title}
        from={[place, item.state.note].filter(Boolean).join(' · ')}
        word={
          dead ? (
            left
          ) : pick && !pick.ok && pick.why ? (
            pick.why
          ) : (
            <span className={stateText(item.state.state)}>{wordOf(item.state)}</span>
          )
        }
        age={short(item.at, now)}
        act={pick || item.gone ? undefined : act}
        open={on && !pick}
        quiet={item.quiet}
        dim={!!item.gone || (!!pick && !pick.ok)}
        picked={pick?.on}
        link={{
          href: dead ? undefined : href,
          'data-inbox-row': item.id,
          onClick: dead ? undefined : plainClick(onOpen),
          role: pick ? 'checkbox' : undefined,
          'aria-checked': pick ? pick.on : undefined,
          'aria-disabled': dead || (pick && !pick.ok) ? true : undefined,
        }}
      />
    </li>
  )
}

/** One section of a list: its heading (with its count), which stays at the top of the list while its rows pass under
 *  it, and its rows. */
export function Section({
  heading,
  count,
  rows,
  selected,
  hrefOf,
  now,
  onOpen,
  pickOf,
  left,
  actOf,
  stackAct,
}: {
  heading: string
  count?: CountOf
  rows: Shown[]
  selected?: string
  hrefOf: (id: string) => string
  now: number
  onOpen: (item: Shown) => void
  pickOf?: (item: Shown) => Pick
  actOf?: (item: Shown) => ReactNode // the row's one step, as a button (nothing: the step is on its page)
  /** a stack's own step (its Publish), on the line over its rows; on its row where it stands alone under a heading */
  stackAct?: (rows: Shown[]) => ReactNode
  left?: string // Work: what a row that left the list says in place of its words (it can't be opened any more)
}) {
  // Work: a stack of two or more is one group: a line that opens the whole stack's page, then its pull requests under
  // a hairline rail. With its page open the line is the selection; a PR of it opened is its own row
  const out: ReactNode[] = []
  for (let at = 0; at < rows.length; at++) {
    const i = rows[at]
    const row = (x: Shown, alone?: boolean) => (
      <Row
        key={x.key}
        item={x}
        on={x.id === selected}
        href={hrefOf(x.id)}
        now={now}
        onOpen={() => onOpen(x)}
        pick={pickOf?.(x)}
        left={left}
        act={actOf?.(x) ?? (alone && x.stack ? stackAct?.([x]) : undefined)}
      />
    )
    // (one of its rows may stand under another heading: the group is the rows that follow on, not the next `of`)
    let end = at + 1
    while (i.stack && rows[end]?.stack?.of === i.stack.of && rows[end].stack!.n > rows[end - 1].stack!.n) end++
    const group = end - at > 1 && !pickOf ? rows.slice(at, end) : undefined
    if (!group) {
      out.push(row(i, true))
      continue
    }
    at += group.length - 1
    const stackId = i.kind === 'pr' ? `stack:${i.id}` : `stack:ticket:${i.id}`
    const open = group.some((x) => selected === `stack:${x.id}` || selected === `stack:ticket:${x.id}`)
    out.push(
      <li key={`stack:${i.key}`}>
        <div className="lstack-line">
          <a
            href={hrefOf(stackId)}
            aria-current={open ? 'true' : undefined}
            aria-label={`Stack of ${i.stack!.of}: open the whole stack`}
            onClick={plainClick(() => onOpen({ ...i, id: stackId }))}
            className={`lstack-head ${open ? 'sel-row' : ''}`}
          >
            <Layers aria-hidden />
            <span className="min-w-0 flex-1 truncate">Stack of {i.stack!.of}</span>
            <ChevronRight aria-hidden className="lstack-go text-fg-4" />
          </a>
          {stackAct?.(group)}
        </div>
        <ul className="lstack-rows">{group.map((x) => row(x))}</ul>
      </li>,
    )
  }
  return (
    <section>
      <SectionLabel count={count} className="lsection">
        {heading}
      </SectionLabel>
      <ul>{out}</ul>
    </section>
  )
}

const BAR = ['w-3/5', 'w-2/5', 'w-1/2', 'w-2/3', 'w-1/3', 'w-3/5', 'w-1/2', 'w-2/5']
/** The list being read: a heading's bar and rows where the rows will be, at the rows' own height, and still. */
export const Reading = ({ label = 'Reading the list', rows = 8 }: { label?: string; rows?: number }) => (
  <div aria-busy="true" aria-label={label}>
    <div className="section-label">
      <span className="skel-bar w-20" />
    </div>
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="lskel">
        <span className="skel-bar" />
        <span className={`skel-bar ${BAR[i % BAR.length]}`} />
        <span className="skel-bar w-1/4" />
      </div>
    ))}
  </div>
)
