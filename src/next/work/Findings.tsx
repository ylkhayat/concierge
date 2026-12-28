// The findings of a review, under the Board's map: the gravest first, one line each with its place, and the chosen one's
// words beside them. Each is a card on the map too, at the box it is about (mindmap.ts): choosing one here lights its card
// and a click on its card chooses it here. A finding can be left out of what you post (Drop) or put back.
//   a board as wide as the mid band   the rows beside the chosen finding, each scrolling in itself; the map gives the
//                                     list its height (check.ts listRoom)
//   narrower                          the list has the map's place, the chosen one open under its row
// ↑ ↓ on a row walk the rows, x drops or keeps the chosen one, Enter opens its file.
import { CircleAlert, CircleMinus, Info, ListOrdered, SquareArrowOutUpRight, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useRef, type KeyboardEvent as ReactKey } from 'react'
import { isBlocking, type Sev } from '../../../shared/findings.ts'
import { useAct } from '../../act.ts'
import { Md } from '../../components/Md.tsx'
import { Badge } from '../../design/Badge.tsx'
import { Btn, Button } from '../../design/Button.tsx'
import { Count } from '../../design/Count.tsx'
import { Kbd } from '../../design/Kbd.tsx'
import { K } from '../../design/shortcuts.ts'
import { Skeleton } from '../../design/Skeleton.tsx'
import { Swap } from '../../design/Swap.tsx'
import type { Tone } from '../../design/tone.ts'
import { api, enc } from '../../lib.ts'
import { useApi } from '../../query.ts'
import { useSignal } from '../../signals.ts'
import { toCheck, WORD, type CheckItem, type Found } from './check.ts'
import './findings.css'

const MARK = (sev: Sev): { tone: Tone; icon: typeof Info } =>
  isBlocking(sev)
    ? { tone: 'fail', icon: CircleAlert }
    : sev === 'medium'
      ? { tone: 'wait', icon: TriangleAlert }
      : { tone: 'idle', icon: Info }

const findingsPath = (id: string) => `/prs/${enc(id)}/findings`
/** The findings of a review read in Concierge, ranked (none while it has none, or when crit holds the review). */
export function useCheck(id?: string): CheckItem[] {
  const q = useApi<{ own: boolean; findings: Found[] }>(id ? findingsPath(id) : undefined)
  return useMemo(() => toCheck(q.data?.findings ?? []), [q.data])
}

/** Drop or keep one finding (what you post leaves the dropped ones out). */
function useDrop(id: string, f: CheckItem, onChoose: (id: string) => void) {
  const q = useApi<{ findings: Found[] }>(findingsPath(id))
  return useAct(() => {
    onChoose(f.id) // (shown first without being chosen, it stays the one shown now that it is dropped)
    return api(`${findingsPath(id)}/${enc(f.id)}`, { dropped: !f.dropped }).then(() => q.refetch())
  })
}

/** How a finding stands: its mark and its word. A dropped one says that first, whatever its grade. */
export const FindingMark = ({ sev, dropped }: { sev: Sev; dropped: boolean }) => {
  const m = dropped ? { tone: 'idle' as const, icon: CircleMinus } : MARK(sev)
  return (
    <Badge tone={m.tone} icon={m.icon}>
      {dropped ? 'Dropped' : WORD[sev]}
    </Badge>
  )
}

/** The state line of a review to post: "3 findings to post · 1 blocking · 1 dropped", as the server counts them. */
export function FindingsLine({ pr }: { pr: string }) {
  const scope = { pr },
    blocking = useSignal('findings-blocking', scope),
    dropped = useSignal('findings-dropped', scope)
  return (
    <>
      <Count name="findings-to-post" scope={scope} words />
      {!!blocking && ' · '}
      <Count name="findings-blocking" scope={scope} words className="text-fail-text" />
      {!!dropped && ' · '}
      <Count name="findings-dropped" scope={scope} words className="fd-quiet" />
    </>
  )
}

/** The list while its rows are read: as high as it will be (the pull request says how many there are). */
export const FindingsWait = ({ rows }: { rows: number }) => (
  <section className="fd" aria-label="The findings of the review">
    <header className="fd-head">
      <ListOrdered aria-hidden className="size-3.5 shrink-0" />
      <h2>Findings</h2>
    </header>
    <div className="fd-list">
      <Skeleton lines={rows} />
    </div>
  </section>
)

export function Findings({
  id,
  list,
  chosen,
  onChoose,
  fileAt,
  wide,
  focusAt,
}: {
  id: string
  list: CheckItem[]
  chosen: CheckItem
  onChoose: (id: string) => void
  /** where a finding's file is read, at its line */
  fileAt: (f: CheckItem) => string | undefined
  /** the rows beside the words; else the chosen one opens under its row */
  wide: boolean
  /** a number that changes when the keys are to go to the list */
  focusAt: number
}) {
  const box = useRef<HTMLDivElement>(null)
  const drop = useDrop(id, chosen, onChoose)
  const file = fileAt(chosen)
  const toPost = useSignal('findings-to-post', { pr: id }),
    dropped = useSignal('findings-dropped', { pr: id })
  const row = (k: string) => box.current?.querySelector<HTMLElement>(`[data-finding="${CSS.escape(k)}"]`)
  // the chosen one is always in sight in the list, chosen here or on the map
  useEffect(() => {
    row(chosen.id)?.scrollIntoView({ block: 'nearest' })
  }, [chosen.id])
  const at = useRef(chosen.id)
  useEffect(() => {
    at.current = chosen.id
  }, [chosen.id])
  useEffect(() => {
    if (!focusAt) return
    // (the Board may be on its way in, hidden or inert, and takes no focus yet: asked again on the next frames)
    let t = 0,
      left = 30
    const ask = () => {
      const to = row(at.current)
      to?.focus({ preventScroll: true })
      if (document.activeElement !== to && left-- > 0) t = requestAnimationFrame(ask)
    }
    t = requestAnimationFrame(ask)
    return () => cancelAnimationFrame(t)
  }, [focusAt])
  // the keys of the list, wherever the focus is in it (a row, or a button of the chosen one)
  const onKey = (e: ReactKey) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const onRow = !!(e.target as HTMLElement).closest('[data-finding]')
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const i = list.findIndex((f) => f.id === chosen.id),
        to = list[Math.min(Math.max(i + (e.key === 'ArrowDown' ? 1 : -1), 0), list.length - 1)]
      onChoose(to.id)
      row(to.id)?.focus({ preventScroll: true })
    } else if (e.key === 'x' && !e.repeat) drop.run()
    else if (e.key === 'Enter' && onRow && file) window.open(file, '_blank', 'noreferrer')
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  const words = (
    <div className="fd-words">
      <div className="fd-text">
        {wide && (
          <>
            <h3 className="fd-title">{chosen.title}</h3>
            <p className="fd-place">
              {chosen.path ? `${chosen.path}${chosen.line ? `:${chosen.line}` : ''}` : chosen.where}
            </p>
          </>
        )}
        <Md text={chosen.rest || chosen.title} />
      </div>
      <div className="fd-acts">
        <Btn variant="quiet" size="sm" act={drop} why="beside" keys={K.checkDrop}>
          <Swap on={chosen.dropped} alt="Keep">
            Drop
          </Swap>
        </Btn>
        {file && (
          <Button
            variant="quiet"
            size="sm"
            icon={SquareArrowOutUpRight}
            keys={K.checkOpen}
            onClick={() => window.open(file, '_blank', 'noreferrer')}
          >
            Open the file
          </Button>
        )}
      </div>
    </div>
  )
  return (
    // (data-board-keys: a key pressed on its rows is the list's, not a letter for the chat box)
    <section
      ref={box}
      className="fd"
      data-wide={wide ? '' : undefined}
      data-board-keys=""
      data-keyed=""
      aria-label="The findings of the review"
      onKeyDown={onKey}
    >
      <header className="fd-head">
        <ListOrdered aria-hidden className="size-3.5 shrink-0" />
        <h2>Findings</h2>
        <span className="fd-said">
          {toPost === 0 ? 'Nothing to post' : <Count name="findings-to-post" scope={{ pr: id }} />}
          {!!toPost && ' to post'}
          {!!dropped && ', '}
          <Count name="findings-dropped" scope={{ pr: id }} words />
        </span>
        <span className="fd-keys" aria-hidden>
          <Kbd keys={K.checkMove} /> go through
          <Kbd keys={K.checkDrop} /> drop or keep
          <Kbd keys={K.checkOpen} /> open the file
        </span>
      </header>
      <ul className="fd-list">
        {list.map((f) => {
          const on = f.id === chosen.id
          return (
            <li key={f.id} data-dropped={f.dropped ? '' : undefined}>
              <div className="row fd-row" data-size="sm" data-hit data-on={on ? '' : undefined}>
                <Button
                  variant="hit"
                  data-finding={f.id}
                  aria-current={on ? 'true' : undefined}
                  aria-expanded={wide ? undefined : on}
                  tabIndex={on ? 0 : -1}
                  onClick={() => onChoose(f.id)}
                  onFocus={() => onChoose(f.id)}
                >
                  <span className="fd-line">
                    <span className="fd-mark">
                      <FindingMark sev={f.sev} dropped={f.dropped} />
                    </span>
                    <span className="fd-name">{f.title}</span>
                    <span className="fd-where">{f.where}</span>
                  </span>
                </Button>
              </div>
              {on && !wide && words}
            </li>
          )
        })}
      </ul>
      {wide && words}
    </section>
  )
}
