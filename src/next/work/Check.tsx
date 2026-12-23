// "Check": what to look at first on a pull request you review. The review's findings, the gravest first: one line each
// with its place; a finding can go to its file on the Board, and can be left out of what you post (Drop) or put back.
// The first three stand apart as the ones to check before deciding.
//   under 1100px  one column: a row opens in place to its full words
//   from 1100px   the kit's list-detail (Pattern, by the pane's own box): the rows in the list area, the chosen
//                 finding's words in the main area right beside them, on its own measure. On a very wide pane the room
//                 left over is the main area's, past the words: never a gap between the rows and the finding. ↑ ↓ on a
//                 row walk the rows (the detail follows the focus; j / k stay the list's, the next PR), x drops or
//                 keeps the chosen one
import { K } from '../../design/shortcuts.ts'
import { Swap } from '../../design/Swap.tsx'
import { LocateFixed } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent as ReactKey } from 'react'
import { useAct } from '../../act.ts'
import { Md } from '../../components/Md.tsx'
import { atLeast, useBand } from '../../design/bands.ts'
import { Btn, Button, IconButton } from '../../design/Button.tsx'
import { Dot } from '../../design/Dot.tsx'
import { Empty } from '../../design/Empty.tsx'
import { Stack } from '../../design/layout/Stack.tsx'
import { Slot } from '../../design/Slot.tsx'
import type { Tone } from '../../design/tone.ts'
import { api, enc, isTyping } from '../../lib.ts'
import { useApi } from '../../query.ts'
import { Pattern } from '../kit/Pattern.tsx'
import { SectionLabel } from '../kit/Row.tsx'
import { pickFinding, toCheck, type CheckItem, type Found, type Sev } from './check.ts'

// how grave it is: a dot of its tone and a word (colour is never a filled pill)
const TONE: Record<Sev, Tone> = { blocker: 'fail', high: 'fail', medium: 'wait', low: 'idle', note: 'idle' }
const WORD: Record<Sev, string> = { blocker: 'Blocker', high: 'High', medium: 'Medium', low: 'Low', note: 'Note' }

export const findingsPath = (id: string) => `/prs/${enc(id)}/findings`
/** The findings of a review read in Concierge, ranked (none while it has none, or when crit holds the review). */
export function useCheck(id?: string): CheckItem[] {
  const q = useApi<{ own: boolean; findings: Found[] }>(id ? findingsPath(id) : undefined)
  return toCheck(q.data?.findings ?? [])
}

/** Drop or keep one finding (what you post leaves the dropped ones out). */
function useDrop(id: string, f: CheckItem) {
  const q = useApi<{ findings: Found[] }>(findingsPath(id))
  return useAct(() => api(`${findingsPath(id)}/${enc(f.id)}`, { dropped: !f.dropped }).then(() => q.refetch()))
}

const Sevr = ({ f }: { f: CheckItem }) => (
  <span className="work-check-sev">
    <Dot tone={f.dropped ? 'idle' : TONE[f.sev]} />
    {WORD[f.sev]}
  </span>
)

/** One finding: a row of the kit (36px). Its place keeps one width; its controls (its file on the Board, Drop) keep
 *  their room and show when it is pointed at, holds the focus, or is dropped. `split`: pressing it chooses it for the
 *  detail pane; otherwise it opens its words under it. */
function Item({
  f,
  id,
  onBoard,
  split,
  chosen,
  onChoose,
}: {
  f: CheckItem
  id: string
  onBoard: (path: string) => void
  split: boolean
  chosen: boolean
  onChoose: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const drop = useDrop(id, f)
  const on = split ? chosen : open
  return (
    <li className="work-check" data-dropped={f.dropped ? '' : undefined}>
      <div className="row reveal-host" data-hit data-on={on ? '' : undefined}>
        <Button
          variant="hit"
          data-nav
          data-finding={f.id}
          aria-expanded={split ? undefined : open}
          aria-current={split && chosen ? 'true' : undefined}
          onClick={() => (split ? onChoose(f.id) : setOpen(!open))}
          onFocus={() => split && onChoose(f.id)}
        >
          <Sevr f={f} />
          <span className="row-title">{f.title}</span>
          <span className="row-slot w-40 font-mono" data-align="end">
            {f.where}
          </span>
        </Button>
        {/* (every row the same: its control shows when it is pointed at or holds the focus, and only then, so one row
            answers the mouse; a dropped row says it is left out by its dimmed words, and "Keep" is there when you reach
            for it. Beside the chosen finding's own pane the row keeps Drop alone: "Show on the Board" is said there, in
            words, once) */}
        <span className="reveal flex shrink-0 items-center gap-0.5">
          {!split && (
            <span className="grid size-6 place-items-center">
              {f.path && (
                <IconButton
                  size="sm"
                  icon={LocateFixed}
                  label="Show its file on the Board"
                  onClick={() => onBoard(f.path!)}
                />
              )}
            </span>
          )}
          <Btn
            variant="ghost"
            size="sm"
            act={drop}
            why="above"
            className="w-14"
            keys={split && chosen ? K.checkDrop : undefined}
          >
            <Swap on={f.dropped} alt="Keep">
              Drop
            </Swap>
          </Btn>
        </span>
      </div>
      {!split && open && (
        <div className="work-check-words">
          <Md text={f.rest || f.body} />
        </div>
      )}
    </li>
  )
}

/** The chosen finding, whole: its grade, its headline, its place, and its words. */
function Detail({ f, id, onBoard }: { f: CheckItem; id: string; onBoard: (path: string) => void }) {
  const drop = useDrop(id, f)
  // x on a row of the list drops or keeps the chosen finding (not while typing, under a dialog or a menu)
  const latest = useRef(drop)
  latest.current = drop
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== 'x' || e.metaKey || e.ctrlKey || e.altKey || e.repeat || isTyping(e)) return
      if (!(e.target as HTMLElement | null)?.closest?.('.work-check-split')) return
      if (document.querySelector('dialog[open], :popover-open:not([popover=manual])')) return
      e.preventDefault()
      latest.current.run()
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])
  return (
    <article className="work-check-detail" aria-label="The chosen finding" data-dropped={f.dropped ? '' : undefined}>
      <div className="work-check-detail-head">
        <Sevr f={f} />
        <span className="work-check-where">{f.path ? `${f.path}${f.line ? `:${f.line}` : ''}` : f.where}</span>
      </div>
      <h2 className="work-check-title">{f.title}</h2>
      <div className="work-check-acts">
        {f.path && (
          <Button variant="ghost" size="sm" icon={LocateFixed} onClick={() => onBoard(f.path!)}>
            Show on the Board
          </Button>
        )}
        <Btn variant="ghost" size="sm" act={drop} why="beside" keys={K.checkDrop}>
          <Swap on={f.dropped} alt="Keep it">
            Drop it
          </Swap>
        </Btn>
      </div>
      {(f.rest || f.body) && (
        <div className="work-check-body">
          <Md text={f.rest || f.body} />
        </div>
      )}
    </article>
  )
}

export function Check({ id, list, onBoard }: { id: string; list: CheckItem[]; onBoard: (path: string) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const band = useBand(box)
  const split = !!band && atLeast(band, 'wide')
  const [chosen, setChosen] = useState<string>()
  // ↑ ↓ on a row: the one beside it (held here: the shell walks its list with the same keys everywhere else)
  const walk = (e: ReactKey) => {
    if (!split || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.metaKey || e.ctrlKey || e.altKey) return
    const rows = [...(box.current?.querySelectorAll<HTMLElement>('[data-nav]') ?? [])]
    const at = rows.findIndex((r) => r === document.activeElement)
    if (at < 0) return
    e.preventDefault()
    e.stopPropagation()
    const to = rows[Math.min(Math.max(at + (e.key === 'ArrowDown' ? 1 : -1), 0), rows.length - 1)]
    to.focus()
    to.scrollIntoView({ block: 'nearest' })
  }
  const first = list.filter((f) => !f.dropped).slice(0, 3),
    rest = list.filter((f) => !first.includes(f))
  const pick = pickFinding(list, chosen)
  const rows = (items: CheckItem[]) => (
    <ul>
      {items.map((f) => (
        <Item
          key={f.id}
          f={f}
          id={id}
          onBoard={onBoard}
          split={split}
          chosen={pick?.id === f.id}
          onChoose={setChosen}
        />
      ))}
    </ul>
  )
  return (
    // (data-board-keys: a key pressed on its rows is the list's, not a letter for the chat box)
    <div
      ref={box}
      className="work-check-split"
      data-split={split ? '' : undefined}
      data-board-keys={split ? '' : undefined}
      onKeyDown={walk}
    >
      <Pattern
        is="list-detail"
        list={
          <div className="work-check-list">
            <Stack gap={4} className="work-pane work-pane-pad">
              <section>
                <SectionLabel>Check first</SectionLabel>
                <Slot
                  hold={false}
                  state={first.length ? 'ready' : 'empty'}
                  empty={<Empty quiet {...{ title: 'Nothing is left to post' }} />}
                >
                  {rows(first)}
                </Slot>
              </section>
              {rest.length > 0 && (
                <section>
                  <SectionLabel count={rest.length}>The rest</SectionLabel>
                  {rows(rest)}
                </section>
              )}
            </Stack>
          </div>
        }
      >
        {/* (under 1100px the pattern shows its list alone: the rows open in place) */}
        {split && (
          <div className="work-check-side">
            {pick ? <Detail key={pick.id} f={pick} id={id} onBoard={onBoard} /> : null}
          </div>
        )}
      </Pattern>
    </div>
  )
}
