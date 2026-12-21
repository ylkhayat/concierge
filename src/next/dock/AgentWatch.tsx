// The agent watch: the agents at work on what you are NOT looking at, said once. One quiet row at the foot of the list
// pane ("● 3 agents working"; where there is no list, in the free room left of the box, and nowhere when there is no
// room): a press opens the kit's popover with one line per run (what, what it is doing, for how long), and a line
// opens that item. It is placed absolutely in the dock's row and reserved by it: runs arriving or ending move nothing.
import { Dot } from '../../design/Dot.tsx'
import { useNow } from '../../lib.ts'
import { Pop } from '../kit/Pop.tsx'
import { ListRow } from '../kit/Row.tsx'
import { clockOf, type Line } from './watch.ts'

export function AgentWatch({
  lines,
  more,
  advanced,
  open,
}: {
  lines: Line[]
  more: number
  advanced: boolean
  open: (l: Line) => void
}) {
  const now = useNow(1000)
  if (!lines.length) return null
  const n = lines.length + more
  const working = lines.some((l) => !l.queued)
  return (
    <Pop
      name="Agents at work elsewhere"
      place={{ side: 'top', align: 'start' }}
      label={
        <>
          <Dot tone={working ? 'run' : 'idle'} live={working} />
          <span className="nums">
            {n} {n === 1 ? 'agent' : 'agents'} working
          </span>
        </>
      }
    >
      {lines.map((l) => (
        <ListRow
          key={l.key}
          size="sm"
          lead={<Dot tone={l.queued ? 'idle' : 'run'} live={!l.queued} />}
          // (the row's name and what the run is doing, on one line)
          {...{ title: l.label, hint: advanced && l.model ? `${l.words} · ${l.model}` : l.words }}
          slots={[{ w: 56, node: <time className="nums">{l.since ? clockOf(now - Date.parse(l.since)) : ''}</time> }]}
          onClick={() => open(l)}
        />
      ))}
      {more > 0 && <p className="px-pane-pad py-1 text-meta text-fg-3">and {more} more, on the Agents page</p>}
    </Pop>
  )
}
