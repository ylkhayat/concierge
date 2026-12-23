// The home pane: what stands beside the list when nothing is open (wide windows). One centred block, no card: "start
// here" is the first row of the list that is ON SCREEN (the held list, so the pane and the list never disagree while
// the "2 new" pill waits), why it waits and the one button; under a hairline, the next three as one-line rows. Every
// part has its height whatever it holds (a two-line title's room, three rows' room), so the block never grows, shrinks
// or moves as the list is read. The Inbox and Work both draw theirs from `HomePane`.
import { K } from '../../design/shortcuts.ts'
import type { LucideIcon } from 'lucide-react'
import { Button } from '../../design/Button.tsx'
import { Kbd } from '../../design/Kbd.tsx'
import { short } from '../../time.ts'
import { useNow } from '../../lib.ts'
import { ListRow, SectionLabel } from '../kit/Row.tsx'
import { useHeldRows } from './heldStore.ts'
import { Calm } from './Inbox.tsx'
import { plainClick, type Shown } from './Rows.tsx'
import { useCounts } from './useInbox.ts'
import type { Item } from './waiting.ts'

const DOT = { wait: 'bg-wait', fail: 'bg-fail', run: 'bg-run', idle: 'bg-fg-4', ok: 'bg-ok' } as const

export function HomePane<T extends Shown>({
  rows,
  hrefOf,
  onOpen,
  next = 'Up next',
  note,
  keys,
  empty,
}: {
  /** the rows the list beside draws; undefined while it reads */
  rows: readonly T[] | undefined
  hrefOf: (id: string) => string
  onOpen: (item: T) => void
  /** the name over the next three */
  next?: string
  /** a quiet fact at the right of that name ("3 shipped today") */
  note?: string
  /** the keys that walk the list, under the block */
  keys?: boolean
  /** what the pane says when the list is empty; nothing when the list says it itself */
  empty?: { icon?: LucideIcon; heading: string; line?: string; action?: string; onAction?: () => void }
}) {
  const now = useNow()
  const waiting = rows?.filter((r) => !r.gone),
    top = waiting?.[0],
    rest = waiting?.slice(1, 4) ?? []
  if (rows && !top)
    return empty ? (
      <div className="home">
        <Calm {...empty} />
      </div>
    ) : null
  return (
    <div className="home">
      <section aria-label="What to do first" aria-busy={!rows} className="home-block">
        <div className="home-start">
          <p className="type-small flex h-row-sm items-center font-medium text-fg-2">Start here</p>
          {/* one height whatever it says: a two-line title's room, its meta line and the button */}
          <div className="h-30">
            {top ? (
              <>
                <p className="type-title line-clamp-2">{top.title}</p>
                <p className="type-small mt-1 flex h-5 items-center gap-2 text-fg-3">
                  <span className="shrink-0 font-mono text-meta">{top.ref}</span>
                  <span className="min-w-0 truncate text-fg-2">{top.why}</span>
                </p>
                <div className="mt-4">
                  <Button variant="primary" size="lg" keys={K.listOpen} onClick={() => onOpen(top)}>
                    Open
                  </Button>
                </div>
              </>
            ) : (
              <>
                <span aria-hidden className="skel-bar mt-2 block w-3/5" />
                <span aria-hidden className="skel-bar mt-4 block w-2/5" />
              </>
            )}
          </div>
        </div>
        <div className="home-next">
          <hr className="mt-4 border-line" />
          <SectionLabel className="mt-2 px-0" end={note && <span className="nums font-normal text-fg-4">{note}</span>}>
            {next}
          </SectionLabel>
          {/* three rows' room: the next three, or fewer */}
          <div className="home-rows">
            {rest.map((r) => (
              <ListRow
                key={r.key}
                href={hrefOf(r.id)}
                onClick={plainClick(() => onOpen(r)) as unknown as () => void}
                lead={<span aria-hidden className={`size-2 rounded-full ${DOT[r.tone]}`} />}
                {...{ title: <span className="font-normal text-fg-2">{r.title}</span> }}
                label={r.title}
                slots={[
                  { w: 72, node: <span className="font-mono text-micro">{r.ref}</span>, align: 'start' },
                  { w: 32, node: short(r.at, now) },
                ]}
              />
            ))}
            {!rows &&
              [0, 1, 2].map((i) => (
                <div key={i} className="skel-row">
                  <span className="skel-bar size-2 shrink-0 rounded-full" />
                  <span className="skel-bar w-1/2" />
                </div>
              ))}
          </div>
        </div>
        <p className="home-keys mt-2" aria-hidden={!keys}>
          {keys && (
            <>
              <span>
                <Kbd keys="j" />
                <Kbd keys="k" />
                Move
              </span>
              <span>
                <Kbd keys={K.listOpen} />
                Open
              </span>
              <span>
                <Kbd keys={K.listFilter} />
                Filter
              </span>
            </>
          )}
        </p>
      </section>
    </div>
  )
}

type Held = Item & { gone?: boolean }

/** The Inbox's: the first thing that waits on you, then the next three; when nothing waits, the page's one message. */
export function Home({
  focus,
  hrefOf,
  onOpen,
  onWork,
}: {
  focus?: string
  hrefOf: (id: string) => string
  onOpen: (item: Item) => void
  onWork: () => void
}) {
  const rows = useHeldRows<Held>('inbox'),
    counts = useCounts(focus)
  return (
    <HomePane
      rows={rows}
      hrefOf={hrefOf}
      onOpen={onOpen}
      next="Up next"
      keys
      note={counts.known && counts.shipped > 0 ? `${counts.shipped} shipped today` : undefined}
      empty={{
        heading: 'You are caught up',
        line: counts.known && counts.shipped > 0 ? `${counts.shipped} shipped today` : 'Nothing is waiting on you', // always a line: the block's shape is the same as Work's
        action: 'See all work',
        onAction: onWork,
      }}
    />
  )
}
