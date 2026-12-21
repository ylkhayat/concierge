// "Check": what to look at first on a pull request you review. The review's findings, the gravest first: one line each
// with its place; a row opens in place to its full words, goes to its file on the Board, and can be left out of what
// you post (Drop) or put back. The first three stand apart as the ones to check before deciding.
import { LocateFixed } from 'lucide-react'
import { useState } from 'react'
import { useAct } from '../../act.ts'
import { Md } from '../../components/Md.tsx'
import { Btn, Button, IconButton } from '../../design/Button.tsx'
import { Dot } from '../../design/Dot.tsx'
import { Empty } from '../../design/Empty.tsx'
import type { Tone } from '../../design/tone.ts'
import { api, enc } from '../../lib.ts'
import { useApi } from '../../query.ts'
import { SectionLabel } from '../kit/Row.tsx'
import { toCheck, type CheckItem, type Found, type Sev } from './check.ts'

// how grave it is: a dot of its tone and a word (colour is never a filled pill)
const TONE: Record<Sev, Tone> = { blocker: 'fail', high: 'fail', medium: 'wait', low: 'idle', note: 'idle' }
const WORD: Record<Sev, string> = { blocker: 'Blocker', high: 'High', medium: 'Medium', low: 'Low', note: 'Note' }

export const findingsPath = (id: string) => `/prs/${enc(id)}/findings`
/** The findings of a review read in Concierge, ranked (none while it has none, or when crit holds the review). */
export function useCheck(id?: string): CheckItem[] {
  const q = useApi<{ own: boolean; findings: Found[] }>(id ? findingsPath(id) : undefined)
  return toCheck(q.data?.findings ?? [])
}

/** One finding: a row of the kit (36px). The row opens its words under it; its place keeps one width; its controls
 *  (its file on the Board, Drop) keep their room and show when it is pointed at or holds the focus. */
function Item({ f, id, onBoard }: { f: CheckItem; id: string; onBoard: (path: string) => void }) {
  const [open, setOpen] = useState(false)
  const q = useApi<{ findings: Found[] }>(findingsPath(id))
  const drop = useAct(() => api(`${findingsPath(id)}/${enc(f.id)}`, { dropped: !f.dropped }).then(() => q.refetch()))
  return (
    <li className="work-check" data-dropped={f.dropped ? '' : undefined}>
      <div className="row reveal-host" data-hit data-on={open ? '' : undefined}>
        <Button variant="hit" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="work-check-sev">
            <Dot tone={f.dropped ? 'idle' : TONE[f.sev]} />
            {WORD[f.sev]}
          </span>
          <span className="row-title">{f.title}</span>
          <span className="row-slot w-40 font-mono" data-align="end">
            {f.where}
          </span>
        </Button>
        {/* (a dropped one keeps "Keep" in sight: it says the row is left out) */}
        <span className={`flex shrink-0 items-center gap-0.5 ${f.dropped ? '' : 'reveal'}`}>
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
          <Btn variant="ghost" size="sm" act={drop} why="above" className="w-14">
            {f.dropped ? 'Keep' : 'Drop'}
          </Btn>
        </span>
      </div>
      {open && (
        <div className="work-check-words">
          <Md text={f.rest || f.body} />
        </div>
      )}
    </li>
  )
}

export function Check({ id, list, onBoard }: { id: string; list: CheckItem[]; onBoard: (path: string) => void }) {
  const first = list.filter((f) => !f.dropped).slice(0, 3),
    rest = list.filter((f) => !first.includes(f))
  return (
    <div className="work-pane work-pane-pad">
      <section>
        <SectionLabel>Check first</SectionLabel>
        {first.length ? (
          <ul>
            {first.map((f) => (
              <Item key={f.id} f={f} id={id} onBoard={onBoard} />
            ))}
          </ul>
        ) : (
          <Empty quiet title="Nothing is left to post" />
        )}
      </section>
      {rest.length > 0 && (
        <section className="mt-4">
          <SectionLabel count={rest.length}>The rest</SectionLabel>
          <ul>
            {rest.map((f) => (
              <Item key={f.id} f={f} id={id} onBoard={onBoard} />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
