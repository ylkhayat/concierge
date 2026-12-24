// The agents, in the sidebar, at one height for four agents or four hundred: the few that need you (a row each, its task
// over its domain), how many more do, and everyone else as one line of counts that opens the Agents page
// (dev/overhaul/presence.md; the rows and the counts are presence/agentRows.ts). Behind the presence flag (NextApp.tsx), and only
// where the rail is the sidebar: the strip beside the chat box stays where there is no room for names.
// It reads the front desk's ledger the chat box already keeps fresh (dock/useDesk.ts): one read, two readers. A press
// opens the agent's item, which is what focuses it (dock/desk.ts focusOf). An agent that ends leaves the list, and the
// rows under it close up.
import { Dot } from '../../design/Dot.tsx'
import { useApi } from '../../query.ts'
import { focusOf, type FrontDesk, type Journey } from '../dock/desk.ts'
import { ListRow } from '../kit/Row.tsx'
import { restOf, rowsOf, summaryOf } from '../presence/agentRows.ts'
import { LOOK } from '../presence/presence.ts'

const NONE: Journey[] = []

export function AgentList({
  here,
  onOpen,
  onAll,
}: {
  here?: string
  onOpen: (j: Journey) => void
  /** the page that lists every agent (none: this level has no such page, and the counts are only read) */
  onAll?: () => void
}) {
  const q = useApi<FrontDesk>('/frontdesk', { retry: false })
  const ledger = q.data && Array.isArray(q.data.ledger) ? q.data.ledger : NONE
  const rows = rowsOf(ledger)
  if (!rows.length) return null
  const s = summaryOf(rows)
  const rest = restOf(s)
  const focus = focusOf(ledger, here)
  const on = focus.at === 'agent' ? focus.key : undefined
  return (
    <div className="agents" role="group" aria-label="Agents">
      <div className="agents-head">
        <span>{s.needs ? 'Agents need you' : 'Agents'}</span>
        {s.needs > 0 && <span className="nums">{s.needs}</span>}
      </div>
      {s.need.map((r) => (
        // the kit's two-line row: the task, and under it the domain
        <ListRow
          key={r.key}
          size="2"
          data-phase={r.phase}
          current={on === r.key}
          lead={<Dot tone={LOOK[r.phase].tone} />}
          title={r.task}
          sub={r.domain}
          label={`${r.task}, ${r.domain}: ${r.words}`}
          onClick={() => onOpen(r.journey)}
        />
      ))}
      {s.more > 0 && <ListRow size="sm" className="agent-rest" title={`${s.more} more need you`} onClick={onAll} />}
      {rest && (
        <ListRow
          size="sm"
          className="agent-rest"
          lead={<Dot tone="run" live={s.working > 0} />}
          title={rest}
          onClick={onAll}
        />
      )}
    </div>
  )
}
