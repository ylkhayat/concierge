// The machines the agents run on, said quietly in one of two shapes (never both on one screen):
//   MachineStrip   one line over the list: a chip per machine, its dot and how many of its worktrees are in use
//   MachinesPane   a pane (ultra): each machine and, under the ones that answer, its worktrees and who holds them
// A machine that is down is grey, not red: it only needs you when jobs are meant to run on it (machineTone).
import { Briefcase } from 'lucide-react'
import { Chip } from '../../design/Chip.tsx'
import { Dot } from '../../design/Dot.tsx'
import { ListRow, SectionLabel } from '../kit/Row.tsx'
import { PaneHead, PaneScroll } from '../kit/Panes.tsx'
import { hostName, machineTone, type Machine } from './agentRows.ts'

const tipOf = (m: Machine) =>
  `${m.name}: ${m.up ? `${m.inUse} of ${m.total} worktrees in use` : 'does not answer'}${m.jobs ? ' · jobs run here' : ''}`

/** One line: each machine as a chip; a click opens it in the inspector. */
export function MachineStrip({
  machines,
  sel,
  onPick,
}: {
  machines: Machine[] | undefined
  sel?: string
  onPick: (id: string) => void
}) {
  return (
    <div role="group" aria-label="Machines" className="ag-strip">
      {machines?.map((m) => (
        <Chip
          key={m.name}
          size="sm"
          look={sel === `m:${m.name}` ? 'soft' : 'ghost'}
          dot={machineTone(m)}
          tip={tipOf(m)}
          aria-pressed={sel === `m:${m.name}`}
          className={`max-w-56 ${m.up ? '' : 'text-fg-4'}`}
          onClick={() => onPick(`m:${m.name}`)}
        >
          <span className="truncate">{hostName(m.name)}</span>
          <span className="nums ml-1.5 text-fg-4">{m.up ? `${m.inUse}/${m.total}` : 'down'}</span>
        </Chip>
      ))}
    </div>
  )
}

/** The machines as a pane: a row per machine, and under each that answers its worktrees, held or free. */
export function MachinesPane({
  machines,
  sel,
  onPick,
}: {
  machines: Machine[]
  sel?: string
  onPick: (id: string) => void
}) {
  const up = machines.filter((m) => m.up).length
  return (
    <>
      <PaneHead end={<span className="nums text-fg-4">{`${up} of ${machines.length} up`}</span>}>Machines</PaneHead>
      <PaneScroll dock>
        {machines.map((m) => (
          <section key={m.name} aria-label={m.name} className="pb-2">
            <ListRow
              size="sm"
              lead={<Dot tone={machineTone(m)} />}
              {...{ title: <span className={m.up ? '' : 'text-fg-3'}>{hostName(m.name)}</span> }}
              label={m.name}
              hint={m.jobs ? <Briefcase aria-label="Jobs run here" className="size-3.5 text-fg-3" /> : ''}
              slots={[{ w: 56, node: m.up ? `${m.inUse}/${m.total}` : 'down' }]}
              current={sel === `m:${m.name}`}
              onClick={() => onPick(`m:${m.name}`)}
            />
            {m.up &&
              m.slots.map((x) => (
                <ListRow
                  key={x.path}
                  size="sm"
                  className="ag-side"
                  lead={<Dot tone={x.busy ? 'run' : 'idle'} />}
                  {...{ title: <span className="font-normal text-fg-2">{x.name}</span> }}
                  label={x.name}
                  hint=""
                  slots={[{ w: 72, node: x.holder?.ref ?? (x.busy ? 'in use' : 'free') }]}
                  current={sel === `s:${x.path}` || (!!x.holder && sel === `a:${x.holder.key}`)}
                  onClick={() => onPick(x.holder ? `a:${x.holder.key}` : `s:${x.path}`)}
                />
              ))}
          </section>
        ))}
        {!machines.length && <SectionLabel>No machine is known yet</SectionLabel>}
      </PaneScroll>
    </>
  )
}
