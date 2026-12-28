// Now: the agents at work, by how they stand (what is stuck first). A row says what the run is for, the work, how it
// stands, for how long, and holds the one thing to do with it; a press on the row opens it beside the list. Where the
// list is narrow the state, the age and the place go on a second line under the work, and the control keeps its place.
import { Square } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { api } from '../../lib.ts'
import { refresh } from '../../query.ts'
import { useAct } from '../../act.ts'
import { useArm } from '../../arm.tsx'
import { baseOf } from '../../components/Running.tsx'
import { Button } from '../../design/Button.tsx'
import { Coded } from '../../design/Coded.tsx'
import { plainWords } from '../../design/codeWords.ts'
import { Empty } from '../../design/Empty.tsx'
import { Swap } from '../../design/Swap.tsx'
import { StateMark, stateText } from '../../design/StateMark.tsx'
import { AGENT_SIGNAL } from '../../../shared/signals.ts'
import { wordOf, type AnyState, type Standing } from '../../../shared/workState.ts'
import { ListRow } from '../kit/Row.tsx'
import { elapsed, noteOf, placeOf, sectionsOf, standingOf, taskOf, type AgentRow, type SectionId } from './agentRows.ts'
import { Part } from './Part.tsx'

export type Toast = (m: string, tone?: 'ok' | 'error') => void

/** A run's name: what it is for, then the work: its reference and its title. */
export const Named = ({ task, refer, title }: { task: string; refer?: string; title: string }) => (
  <>
    <span className="ag-task">{task}</span>
    {refer && <span className="ag-ref">{refer}</span>}
    <span className="ag-title">
      <Coded text={title} />
    </span>
  </>
)
export const StateWord = ({ at }: { at: AnyState | Standing }) => (
  <span className={`font-medium ${stateText(typeof at === 'string' ? at : at.state)}`}>{wordOf(at)}</span>
)
/** The second line of a row in a narrow list: its state, then the rest, quieter. */
export const Under = ({ at, rest }: { at: AnyState | Standing; rest: (string | undefined)[] }) => (
  <>
    <StateWord at={at} />
    {rest.filter(Boolean).map((x, i) => (
      <span key={i}>
        {' · '}
        <Coded text={x!} />
      </span>
    ))}
  </>
)

/** Stop, on the row: a second press within a moment does it. */
export function StopRun({ run, toast }: { run: AgentRow['run']; toast: Toast }) {
  const { armed, arm } = useArm()
  const stop = useAct(() => api(`${baseOf(run)}/cancel`, {}), { onError: (e) => toast(e.message, 'error') })
  return (
    <Button
      variant="quiet"
      size="sm"
      tone={armed ? 'danger' : undefined}
      icon={Square}
      act={stop}
      why="none"
      armed={!!armed}
      onClick={() => arm('stop', () => void stop.run())}
    >
      <Swap on={!!armed} alt="Confirm">
        Stop
      </Swap>
    </Button>
  )
}

/** Ask a run gone silent what it is doing: told to it between its steps, its answer is on its line and in its pane. */
export function AskRun({ run, toast, short }: { run: AgentRow['run']; toast: Toast; short?: boolean }) {
  const ask = useAct(() => api('/running/ask', { key: run.key }), {
    onDone: () => refresh('/running'),
    onError: (e) => toast(e.message, 'error'),
  })
  const words = short ? 'Ask' : 'Ask what it is doing' // (by where it stands: a row has room for one)
  const waits = !!run.asked && !run.asked.answer
  return (
    <Button
      variant="quiet"
      size="sm"
      act={ask}
      why="none"
      busyText="Asking"
      disabled={waits}
      label="Ask what it is doing"
      tip={waits ? 'Asked: it answers between two of its steps' : short ? 'Ask what it is doing' : undefined}
      onClick={() => void ask.run()}
    >
      {words}
    </Button>
  )
}

export function AgentList({
  rows,
  sel,
  now,
  pinned,
  words,
  narrow,
  toast,
  onPick,
  onOpen,
  canOpen,
  onWork,
  onClear,
}: {
  rows: AgentRow[]
  sel?: string
  now: number
  pinned?: SectionId
  words: string
  /** a row takes two lines */
  narrow: boolean
  toast: Toast
  onPick: (id: string) => void
  onOpen: (r: AgentRow) => void
  canOpen: (r: AgentRow) => boolean
  onWork: () => void
  onClear: () => void
}) {
  const [shut, setShut] = useState<ReadonlySet<string>>(() => new Set())
  // (what finished is under Earlier; one that finishes under your eyes keeps its place for a moment, dimmed)
  const here = rows.filter((r) => r.section !== 'finished')
  const hit = (r: AgentRow) =>
    !words ||
    `${taskOf(r)} ${r.ref} ${r.title} ${noteOf(r)} ${placeOf(r)}`.toLowerCase().replace(/#/g, '').includes(words)
  const sections = sectionsOf(here.filter((r) => (!pinned || r.section === pinned) && hit(r)))
  const actionsOf = (r: AgentRow): ReactNode => {
    if (r.vanishedAt) return undefined
    if (r.mark === 'silent')
      return (
        <>
          <AskRun run={r.run} toast={toast} short />
          {r.run.kind !== 'plan' && r.run.kind !== 'other' && <StopRun run={r.run} toast={toast} />}
        </>
      )
    if (r.section === 'stuck' && canOpen(r))
      return (
        <Button variant="quiet" size="sm" onClick={() => onOpen(r)}>
          {r.mark === 'asks' ? 'Answer' : 'Open'}
        </Button>
      )
    return r.run.kind !== 'other' &&
      r.run.kind !== 'plan' &&
      (r.run.state === 'running' || r.run.state === 'queued') ? (
      <StopRun run={r.run} toast={toast} />
    ) : undefined
  }
  return (
    <>
      {!here.some((r) => !r.vanishedAt) && !pinned && !words && (
        <Empty
          align="start"
          {...{ title: 'Nothing is running' }}
          className="ag-empty"
          action={
            <Button variant="outline" size="sm" onClick={onWork}>
              See all work
            </Button>
          }
        />
      )}
      {!sections.length && (pinned || words) && (
        <Empty
          quiet
          {...{ title: 'Nothing at work matches' }}
          action={
            <Button variant="ghost" size="sm" onClick={onClear}>
              Clear the filter
            </Button>
          }
        />
      )}
      {sections.map((s) => (
        <Part
          key={s.id}
          name={s.label}
          count={
            !words && s.id !== 'finished' ? { name: AGENT_SIGNAL[s.id] } : s.rows.filter((r) => !r.vanishedAt).length
          }
          open={!shut.has(s.id)}
          onToggle={() =>
            setShut((was) => {
              const next = new Set(was)
              if (!next.delete(s.id)) next.add(s.id)
              return next
            })
          }
        >
          {s.rows.map((r) => {
            const at = standingOf(r),
              age = elapsed(r.run.since, now),
              note = noteOf(r)
            return (
              <ListRow
                key={r.key}
                data-agent={r.key}
                className={`ag-row ${r.depth ? 'ag-side' : ''} ${r.vanishedAt ? 'g-gone' : ''}`}
                lead={<StateMark state={at.state} />}
                {...{ title: <Named task={taskOf(r)} refer={r.ref} title={r.title} /> }}
                label={plainWords(`${taskOf(r)} ${r.ref} ${r.title}, ${wordOf(at)}`)}
                {...(narrow
                  ? { size: '2' as const, sub: <Under at={at} rest={[r.mark === 'silent' ? undefined : age, note]} /> }
                  : {
                      hint: <Coded text={note} />,
                      slots: [
                        { w: 144, node: <StateWord at={at} />, align: 'start' as const, key: 'state' },
                        // (two controls take the age's place: it says for how long it has been silent instead)
                        ...(r.mark === 'silent' ? [] : [{ w: 64, node: age, key: 'age' }]),
                      ],
                    })}
                current={sel === `a:${r.key}`}
                onClick={() => onPick(`a:${r.key}`)}
                shown
                actions={
                  <span className="ag-acts" data-two={r.mark === 'silent' || undefined}>
                    {actionsOf(r)}
                  </span>
                }
              />
            )
          })}
        </Part>
      ))}
    </>
  )
}
