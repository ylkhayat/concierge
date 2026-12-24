// The agents, in the sidebar: a row each, its task over its domain and a dot for how it stands, the ones that need you
// first (dev/overhaul/presence.md; the rows are presence/agentRows.ts). Behind the presence flag (NextApp.tsx), and only
// where the rail is the sidebar: the strip beside the chat box stays where there is no room for names.
// It reads the front desk's ledger the chat box already keeps fresh (dock/useDesk.ts): one read, two readers. A press
// opens the agent's item, which is what focuses it (dock/desk.ts focusOf). An agent that ends leaves the list, and the
// rows under it close up.
import { Dot } from '../../design/Dot.tsx'
import { useApi } from '../../query.ts'
import { focusOf, type FrontDesk, type Journey } from '../dock/desk.ts'
import { ListRow } from '../kit/Row.tsx'
import { rowsOf } from '../presence/agentRows.ts'
import { LOOK } from '../presence/presence.ts'

const NONE: Journey[] = []

export function AgentList({ here, onOpen }: { here?: string; onOpen: (j: Journey) => void }) {
  const q = useApi<FrontDesk>('/frontdesk', { retry: false })
  const ledger = q.data && Array.isArray(q.data.ledger) ? q.data.ledger : NONE
  const rows = rowsOf(ledger)
  if (!rows.length) return null
  const focus = focusOf(ledger, here)
  const on = focus.at === 'agent' ? focus.key : undefined
  return (
    <div className="agents" role="group" aria-label="Agents">
      <div className="agents-head">
        <span>Agents</span>
        <span className="nums">{rows.length}</span>
      </div>
      {rows.map((r) => (
        // the kit's two-line row: the task, and under it the domain
        <ListRow
          key={r.key}
          size="2"
          className="agent-row"
          data-phase={r.phase}
          current={on === r.key}
          lead={
            <Dot tone={LOOK[r.phase].tone} live={LOOK[r.phase].motion === 'breathe'} hollow={r.phase === 'queued'} />
          }
          title={r.task}
          sub={r.domain}
          label={`${r.task}, ${r.domain}: ${r.words}`}
          onClick={() => onOpen(r.journey)}
        />
      ))}
    </div>
  )
}
