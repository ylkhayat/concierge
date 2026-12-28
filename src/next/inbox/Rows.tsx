// The list's one row, its heading and its skeleton: the Inbox and Work both draw their lists from these, so the two
// places look like one product. A row is a link of ONE height: beside the open item (or in a narrow window) 52px, the
// title on one line over its meta line (kind, id, why); with the list alone on a wider pane, 36px in columns. Which
// one is the list pane's own container query (shell.css: .lrow), so nothing is measured and nothing is drawn twice.
// The gutter holds one glyph: the mark of its state, the check that replaces it, or the box in select mode. The state's
// word follows in the same colour (shared/workState.ts); no edge of a row ever says a state.
import { Check, ChevronRight, CircleDot, GitPullRequest, Layers } from 'lucide-react'
import type { MouseEvent, ReactNode } from 'react'
import { SectionLabel } from '../kit/Row.tsx'
import { short } from '../../time.ts'
import { StateMark, stateText } from '../../design/StateMark.tsx'
import { wordOf, type Standing } from '../../../shared/workState.ts'

/** What a row says: the inbox's items are this, and so are Work's lines. */
export type Line = {
  key: string
  kind: 'pr' | 'ticket'
  id: string
  title: string
  state: Standing
  why: string // the state in words, with what belongs beside it
  at: string
  ref: string
  quiet?: boolean // "Up next", or finished: the same row, quieter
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
  /** the row's one step, as a button (work/RowAct.tsx): beside the link, never in it; always in sight, at the
   *  row's end, where the age would be. Not in select mode, not on a row that left the list */
  act?: ReactNode
}) {
  const Kind = item.kind === 'pr' ? GitPullRequest : CircleDot
  // it left this list and there is nothing to open (Work: merged or closed): the row says so and is not a link
  const dead = !!item.gone && !!left
  return (
    <li className="lrow-li">
      <a
        href={dead ? undefined : href}
        data-inbox-row={item.id}
        aria-current={on && !pick ? 'true' : undefined}
        onClick={dead ? undefined : plainClick(onOpen)}
        role={pick ? 'checkbox' : undefined}
        aria-checked={pick ? pick.on : undefined}
        aria-disabled={dead || (pick && !pick.ok) ? true : undefined}
        data-quiet={item.quiet ? '' : undefined}
        data-picked={pick?.on ? '' : undefined}
        data-dim={item.gone || (pick && !pick.ok) ? '' : undefined}
        className={`lrow ${on && !pick ? 'sel-row' : ''}`}
      >
        {/* one 18px place: the state's mark, the check that replaces it, or in select mode the box */}
        <span aria-hidden className="lrow-lead">
          {pick ? (
            <span
              className={`grid size-3.5 place-items-center rounded-chip ${pick.on ? 'bg-accent text-on-accent' : 'bg-fill-strong'}`}
            >
              {pick.on && <Check className="size-2.5" />}
            </span>
          ) : item.gone ? (
            <Check className="size-3 text-ok-text" />
          ) : (
            <StateMark state={item.state.state} />
          )}
        </span>
        <span className="lrow-title">{item.title}</span>
        <span className="lrow-age">{short(item.at, now)}</span>
        {/* its kind and its place first, then its words: when the words change the place stays where it is */}
        <span className="lrow-meta">
          <Kind aria-hidden className="lrow-kind" />
          <span className="lrow-ref">{item.ref}</span>
          {item.stack && (
            <span className="lrow-stack" aria-label={`Part ${item.stack.n} of a stack of ${item.stack.of}`}>
              <Layers aria-hidden />
              {item.stack.n}/{item.stack.of}
            </span>
          )}
          <span className="lrow-why">
            {dead ? (
              left
            ) : pick && !pick.ok && pick.why ? (
              pick.why
            ) : (
              <>
                <span className={`lrow-word ${stateText(item.state.state)}`}>{wordOf(item.state)}</span>
                {item.state.note && ` · ${item.state.note}`}
              </>
            )}
            {item.gone && !dead && <span className="sr-only"> (no longer waits on you)</span>}
          </span>
        </span>
      </a>
      {act && !pick && !item.gone && <span className="lrow-act">{act}</span>}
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
}: {
  heading: string
  count?: number
  rows: Shown[]
  selected?: string
  hrefOf: (id: string) => string
  now: number
  onOpen: (item: Shown) => void
  pickOf?: (item: Shown) => Pick
  actOf?: (item: Shown) => ReactNode // the row's one step, as a button (nothing: the step is on its page)
  left?: string // Work: what a row that left the list says in place of its words (it can't be opened any more)
}) {
  // Work: a stack of two or more is one group: a line that opens the whole stack's page, then its pull requests under
  // a hairline rail. With its page open the line is the selection; a PR of it opened is its own row
  const out: ReactNode[] = []
  for (let at = 0; at < rows.length; at++) {
    const i = rows[at]
    const row = (x: Shown) => (
      <Row
        key={x.key}
        item={x}
        on={x.id === selected}
        href={hrefOf(x.id)}
        now={now}
        onOpen={() => onOpen(x)}
        pick={pickOf?.(x)}
        left={left}
        act={actOf?.(x)}
      />
    )
    // (one of its rows may stand under another heading: the group is the rows that follow on, not the next `of`)
    let end = at + 1
    while (i.stack && rows[end]?.stack?.of === i.stack.of && rows[end].stack!.n > rows[end - 1].stack!.n) end++
    const group = end - at > 1 && !pickOf ? rows.slice(at, end) : undefined
    if (!group) {
      out.push(row(i))
      continue
    }
    at += group.length - 1
    const stackId = i.kind === 'pr' ? `stack:${i.id}` : `stack:ticket:${i.id}`
    const open = group.some((x) => selected === `stack:${x.id}` || selected === `stack:ticket:${x.id}`)
    out.push(
      <li key={`stack:${i.key}`}>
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
        <ul className="lstack-rows">{group.map(row)}</ul>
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
        <span className="skel-bar" />
        <span className="skel-bar w-1/4" />
      </div>
    ))}
  </div>
)
