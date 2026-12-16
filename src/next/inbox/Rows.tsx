// The list's one row, its heading and its skeleton: the Inbox and Work both draw their lists from these, so the two
// places look like one product. A row is a link: a type icon, the title (one line or two, as it is), then its why in
// words, its id and its age. It is as tall as what it says (the padding is fixed), and its dot is its one colour.
import { Check, ChevronRight, CircleDot, GitPullRequest, Layers } from 'lucide-react'
import { Fragment, type MouseEvent } from 'react'
import { short } from '../../time.ts'
import type { Tone } from './waiting.ts'

/** What a row says: the inbox's items are this, and so are Work's lines. */
export type Line = {
  key: string
  kind: 'pr' | 'ticket'
  id: string
  title: string
  why: string
  tone: Tone
  at: string
  ref: string
  quiet?: boolean // "Up next", or finished: the same row, quieter
  section?: string // Work: the heading it sits under (held with the row)
  stack?: { n: number; of: number } // Work: its place in its stack (rows of one stack follow each other, bottom first)
}
export type Shown = Line & { gone?: boolean }

const DOT: Record<Tone, string> = { wait: 'bg-wait', fail: 'bg-fail', run: 'bg-run', idle: 'bg-fg-4', ok: 'bg-ok' }
export const REAL = 'h-16' // a skeleton row's height: between a one-line title's row (60px) and a two-line one's (80px)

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
  within,
}: {
  item: Shown
  on: boolean
  /** Work: one of the stack whose page is open: shown as part of it */ within?: boolean
  href: string
  now: number
  onOpen: () => void
  pick?: Pick
  left?: string
}) {
  const Kind = item.kind === 'pr' ? GitPullRequest : CircleDot
  // it left this list and there is nothing to open (Work: merged or closed): the row says so and is not a link
  const dead = !!item.gone && !!left
  return (
    <li>
      <a
        href={dead ? undefined : href}
        data-inbox-row={item.id}
        aria-current={on && !pick ? 'true' : undefined}
        onClick={dead ? undefined : plainClick(onOpen)}
        role={pick ? 'checkbox' : undefined}
        aria-checked={pick ? pick.on : undefined}
        aria-disabled={dead || (pick && !pick.ok) ? true : undefined}
        className={`flex items-start gap-3 rounded-ctl px-3 py-2.5 outline-offset-0 ${dead ? 'cursor-default' : on && !pick ? 'sel-row' : pick?.on ? 'bg-accent/10' : within ? 'bg-fill hover:bg-hover' : 'hov'} ${item.gone || (pick && !pick.ok) ? 'opacity-50' : ''}`}
      >
        <span className="flex w-4 shrink-0 flex-col items-center gap-2.5 pt-0.5">
          {/* the type icon, or in select mode the box that replaces it: one 14px place */}
          {pick ? (
            <span
              aria-hidden
              className={`grid size-3.5 place-items-center rounded-chip ring-1 ${pick.on ? 'bg-accent text-on-accent ring-accent' : 'ring-line-strong'}`}
            >
              {pick.on && <Check className="size-2.5" />}
            </span>
          ) : (
            <Kind aria-hidden className={`size-3.5 ${item.kind === 'pr' ? 'text-accent-text' : 'text-fg-3'}`} />
          )}
          {/* one box for the dot and for the check that replaces it: the swap moves nothing */}
          <span aria-hidden className="grid size-3 place-items-center">
            {item.gone ? (
              <Check className="size-3 text-ok-text" />
            ) : (
              <span className={`size-2 rounded-full ${DOT[item.tone]}`} />
            )}
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className={`line-clamp-2 text-body leading-5 ${item.quiet ? 'text-fg-2' : 'font-medium text-fg-1'}`}>
            {item.title}
          </span>
          <span className="flex items-baseline gap-1.5 text-small leading-5 text-fg-3">
            {/* its place first, then its words: when the words change the place stays where it is. A row that stopped waiting keeps its words (dimmed, with a check) */}
            <span className="shrink-0 font-mono text-meta text-fg-4">{item.ref}</span>
            {item.stack && (
              <span
                className="inline-flex shrink-0 items-center gap-1 self-center rounded-chip bg-surface-2 px-1.5 text-meta tabular-nums text-fg-3"
                aria-label={`Part ${item.stack.n} of a stack of ${item.stack.of}`}
              >
                <Layers aria-hidden className="size-3" />
                {item.stack.n}/{item.stack.of}
              </span>
            )}
            <span className="truncate">
              {dead ? left : pick && !pick.ok && pick.why ? pick.why : item.why}
              {item.gone && !dead && <span className="sr-only"> (no longer waits on you)</span>}
            </span>
            <span className="ml-auto shrink-0 pl-2 text-meta tabular-nums text-fg-4">{short(item.at, now)}</span>
          </span>
        </span>
      </a>
    </li>
  )
}

/** One section of a list: its heading (with its count) and its rows. */
export function Section({
  heading,
  count,
  rows,
  first,
  selected,
  hrefOf,
  now,
  onOpen,
  pickOf,
  left,
}: {
  heading: string
  count?: number
  rows: Shown[]
  first?: boolean
  selected?: string
  hrefOf: (id: string) => string
  now: number
  onOpen: (item: Shown) => void
  pickOf?: (item: Shown) => Pick
  left?: string // Work: what a row that left the list says in place of its words (it can't be opened any more)
}) {
  // the open stack's rows: its page is open (stack:<one of its PRs>), so every PR of it reads as part of that selection
  const openStack = new Set<string>()
  if (selected?.startsWith('stack:') && !pickOf)
    rows.forEach((i, at) => {
      if (!(i.stack && i.stack.n === 1 && i.stack.of > 1)) return
      const g = rows.slice(at, at + i.stack.of)
      if (g.some((x) => selected === `stack:${x.id}` || selected === `stack:ticket:${x.id}`))
        for (const x of g) openStack.add(x.key)
    })
  return (
    <>
      <h2 className={`label flex h-8 items-center gap-2 px-5 text-fg-4 ${first ? '' : 'mt-2'}`}>
        {heading}
        {count !== undefined && <span className="tabular-nums text-fg-3">{count}</span>}
      </h2>
      <ul className="space-y-px px-2">
        {/* Work: the stack whose page is open, its pull requests shown with it (each a part of the marked line above them) */}
        {rows.map((i, at) => {
          // Work: a stack of two or more starts with one line that opens the whole stack's page (its pull requests and
          // one message to all of them); it stays marked while that page is open
          const group =
            i.stack && i.stack.n === 1 && i.stack.of > 1 && !pickOf ? rows.slice(at, at + i.stack.of) : undefined
          const stackId = group && (i.kind === 'pr' ? `stack:${i.id}` : `stack:ticket:${i.id}`)
          const open =
            !!group &&
            !!selected?.startsWith('stack:') &&
            group.some((x) => selected === `stack:${x.id}` || selected === `stack:ticket:${x.id}`)
          return (
            <Fragment key={i.key}>
              {group && stackId && (
                <li>
                  <a
                    href={hrefOf(stackId)}
                    aria-current={open ? 'true' : undefined}
                    onClick={plainClick(() => onOpen({ ...i, id: stackId }))}
                    className={`flex h-7 items-center gap-2 rounded-ctl px-3 text-meta ${open ? 'sel-row text-fg-1' : 'text-fg-3 hover:bg-hover hover:text-fg-1'}`}
                  >
                    <Layers aria-hidden className="size-3.5 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">
                      Stack of {i.stack!.of}
                      <span className="text-fg-4"> · the whole stack, one message to all</span>
                    </span>
                    <ChevronRight aria-hidden className="size-3.5 shrink-0 text-fg-4" />
                  </a>
                </li>
              )}
              <Row
                item={i}
                on={i.id === selected}
                href={hrefOf(i.id)}
                now={now}
                onOpen={() => onOpen(i)}
                pick={pickOf?.(i)}
                left={left}
                within={openStack.has(i.key)}
              />
            </Fragment>
          )
        })}
      </ul>
    </>
  )
}

/** The list being read: rows where the rows will be (under the heading's place), and still: no shimmer. */
export const Reading = ({ label = 'Reading the list' }: { label?: string }) => (
  <ul aria-busy="true" aria-label={label} className="px-2 pt-8">
    {[72, 58, 80, 64, 50, 68].map((w, i) => (
      <li key={i} className={`flex ${REAL} items-center gap-3 px-3`}>
        <span className="size-4 shrink-0 rounded-chip bg-fill" />
        <span className="min-w-0 flex-1 space-y-2">
          <span className="block h-3 rounded-chip bg-fill" style={{ width: `${w}%` }} />
          <span className="block h-2.5 rounded-chip bg-fill" style={{ width: `${w - 28}%` }} />
        </span>
      </li>
    ))}
  </ul>
)
