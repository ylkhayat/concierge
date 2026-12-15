// "Check": what to look at first on a pull request you review. The review's findings, the gravest first: one line each
// with its place; a row opens in place to its full words, goes to its file on the Board, and can be left out of what
// you post (Drop) or put back. The first three stand apart as the ones to check before deciding.
import { ChevronRight, LocateFixed } from 'lucide-react'
import { useState } from 'react'
import { useAct } from '../../act.ts'
import { Md } from '../../components/Md.tsx'
import { Btn, Button } from '../../design/Button.tsx'
import { api, enc } from '../../lib.ts'
import { useApi } from '../../query.ts'
import { toCheck, type CheckItem, type Found, type Sev } from './check.ts'

const TONE: Record<Sev, string> = {
  blocker: 'bg-fail/15 text-fail-text',
  high: 'bg-fail/15 text-fail-text',
  medium: 'bg-wait/15 text-wait-text',
  low: 'bg-surface-2 text-fg-3',
  note: 'bg-surface-2 text-fg-3',
}
const WORD: Record<Sev, string> = { blocker: 'Blocker', high: 'High', medium: 'Medium', low: 'Low', note: 'Note' }

export const findingsPath = (id: string) => `/prs/${enc(id)}/findings`
/** The findings of a review read in Concierge, ranked (none while it has none, or when crit holds the review). */
export function useCheck(id?: string): CheckItem[] {
  const q = useApi<{ own: boolean; findings: Found[] }>(id ? findingsPath(id) : undefined)
  return toCheck(q.data?.findings ?? [])
}

function Item({ f, id, onBoard }: { f: CheckItem; id: string; onBoard: (path: string) => void }) {
  const [open, setOpen] = useState(false)
  const q = useApi<{ findings: Found[] }>(findingsPath(id))
  const drop = useAct(() => api(`${findingsPath(id)}/${enc(f.id)}`, { dropped: !f.dropped }).then(() => q.refetch()))
  return (
    <li className={`rounded-ctl ${open ? 'bg-surface-1' : ''}`}>
      <div className="flex h-10 items-center gap-2 px-2">
        <Button
          variant="ghost"
          size="sm"
          icon={ChevronRight}
          label={open ? 'Hide its words' : 'Show its words'}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={open ? '[&_svg]:rotate-90' : ''}
        />
        <span className={`w-16 shrink-0 rounded-chip px-1.5 text-center text-meta font-medium ${TONE[f.sev]}`}>
          {WORD[f.sev]}
        </span>
        <span className={`min-w-0 flex-1 truncate text-body ${f.dropped ? 'text-fg-4 line-through' : 'text-fg-1'}`}>
          {f.title}
        </span>
        <span className="shrink-0 font-mono text-meta text-fg-4">{f.where}</span>
        {f.path && (
          <Button
            variant="ghost"
            size="sm"
            icon={LocateFixed}
            label="Show its file on the Board"
            onClick={() => onBoard(f.path!)}
          />
        )}
        <Btn variant="ghost" size="sm" act={drop} why="above" className="w-14">
          {f.dropped ? 'Keep' : 'Drop'}
        </Btn>
      </div>
      {open && (
        <div className="px-9 pb-3 text-small leading-relaxed text-fg-2">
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
    <div className="work-pane work-pane-pad space-y-4">
      <section>
        <h3 className="label mb-1 px-2 text-fg-4">Check first</h3>
        {first.length ? (
          <ul className="space-y-px">
            {first.map((f) => (
              <Item key={f.id} f={f} id={id} onBoard={onBoard} />
            ))}
          </ul>
        ) : (
          <p className="px-2 text-small text-fg-3">Nothing is left to post.</p>
        )}
      </section>
      {rest.length > 0 && (
        <section>
          <h3 className="label mb-1 px-2 text-fg-4">
            The rest <span className="tabular-nums text-fg-3">{rest.length}</span>
          </h3>
          <ul className="space-y-px">
            {rest.map((f) => (
              <Item key={f.id} f={f} id={id} onBoard={onBoard} />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
