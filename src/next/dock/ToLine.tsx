// Who gets your words and what that does (to.ts, dev/overhaul/front-desk.md). Three parts of the one chat box:
//   ToLine       its first line, like the To line of a letter: the recipient (a task and its work, with its state's mark)
//                and the effect. Pressing the recipient lists whom else it can be, each with its own effect
//   Reason       the quiet line under your words: why that recipient. Send's own answer takes its place for a moment
//   WaitingLine  over the box: words held until an agent stops, with "Send now" and the way to take them back
import './to.css'
import {
  Compass,
  CornerDownRight,
  Hourglass,
  MessagesSquare,
  PanelTop,
  Plus,
  Workflow,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Address, Choice, Choices, Effect, Routed } from '../../../shared/frontDesk.ts'
import { stateOfPr, stateOfTicket, type AnyState } from '../../../shared/workState.ts'
import { groupOf } from '../../components/ExecList.tsx'
import { Button } from '../../design/Button.tsx'
import { Select, type SelectOption } from '../../design/Menu.tsx'
import { StateMark } from '../../design/StateMark.tsx'
import { Tip } from '../../design/Tip.tsx'
import { useLists } from '../../live.ts'
import { useApi, useLive } from '../../query.ts'
import { DOES, EFFECT, nameOf, toPath, waitingOf, type AskTo, type Said } from './to.ts'

const TYPING_MS = 250 // the words are read once you pause, not at every key

/** The server's word on who gets these words. The last one stays while the next is asked, so the line never blinks. */
export function useAddress(ask: AskTo | undefined, text: string, pick?: string): Address | undefined {
  const [paused, setPaused] = useState(text)
  useEffect(() => {
    const t = setTimeout(() => setPaused(text), TYPING_MS)
    return () => clearTimeout(t)
  }, [text])
  const q = useApi<Address>(ask && toPath(ask, text.trim() ? paused : '', pick), {
    retry: false,
    staleTime: 0,
    placeholderData: (was: Address | undefined) => was,
  })
  useLive(['/frontdesk', '/running'], () => (ask && !q.error ? q.refetch() : undefined), 10_000)
  return ask ? q.data : undefined
}

/** How a recipient's work stands: its agent's state while one is there, else the state its list gives it. */
function useStates(): (c: Choice) => AnyState | undefined {
  const all = useLists((prs, exec) => ({ prs, tickets: exec?.tickets }))
  return (c) => {
    if (c.kind === 'new') return undefined
    if (c.state === 'asks') return 'asks'
    if (c.state === 'running') return 'working'
    if (c.state === 'queued') return 'queued'
    const pr = c.kind === 'ticket' ? undefined : all.prs?.find((p) => p.id === (c.part ?? c.id))
    if (pr) return stateOfPr(pr).state
    const t = all.tickets?.find((x) => x.id === c.id)
    return t ? stateOfTicket(t, groupOf(t).id).state : 'notstarted'
  }
}
const Mark = ({ state }: { state?: AnyState }) =>
  state ? (
    <StateMark state={state} />
  ) : (
    <span aria-hidden className="to-ico">
      <Plus />
    </span>
  )
const Icon = ({ of: Of }: { of: LucideIcon }) => (
  <span aria-hidden className="to-ico">
    <Of />
  </span>
)
const WHO: Record<Said['who'], LucideIcon> = {
  guide: Compass,
  place: Compass,
  page: PanelTop,
  conductor: Workflow,
  talk: MessagesSquare,
}
const FX: Record<Effect, LucideIcon> = { continues: CornerDownRight, starts: Plus, held: Hourglass }

/** A recipient of the page's own in the list: the guide, a discussion, Conductor. */
export type Other = { id: string; label: string; icon: LucideIcon; does: string; hint?: string }

const optionOf = (c: Choice, group: string, state: AnyState | undefined): SelectOption<string> => ({
  value: c.key,
  label: c.kind === 'new' ? `${c.task} ${c.name}` : nameOf(c),
  hint: c.title,
  lead: <Mark state={state} />,
  does: DOES[c.effect],
  group,
})

export function ToLine({
  at,
  said,
  pick,
  onPick,
  others = [],
}: {
  /** the server's answer; none yet: the line keeps its room */
  at?: Address
  /** or who it is that is no agent */
  said?: Said
  pick?: string
  onPick: (id: string) => void
  others?: Other[]
}) {
  const stateOf = useStates()
  // (read when the line is there, so the list opens at once, and again when an agent starts or stops)
  const list = useApi<Choices>('/frontdesk/choices', { retry: false, staleTime: 5000 })
  useLive(['/frontdesk', '/running'], () => (list.error ? undefined : list.refetch()), 30_000)
  const c = said ? undefined : at?.to
  const d = list.data
  const rows = d
    ? [
        ...d.now.map((x) => optionOf(x, 'Now', stateOf(x))),
        ...d.earlier.map((x) => optionOf(x, 'Earlier', stateOf(x))),
        ...d.fresh.map((x) => optionOf(x, 'New', undefined)),
        ...d.more.map((x) => ({ ...optionOf(x, 'Other work', stateOf(x)), found: true })),
      ]
    : []
  // (whoever is on the line is in the list, chosen)
  if (c && !rows.some((r) => r.value === c.key)) rows.unshift(optionOf(c, 'This page', stateOf(c)))
  const options = [
    ...rows,
    ...others.map((o) => ({
      value: o.id,
      label: o.label,
      hint: o.hint,
      lead: <Icon of={o.icon} />,
      does: o.does,
      group: 'Not an agent',
    })),
  ]
  const Fx = c && FX[c.effect]
  return (
    <div className="to-line" data-effect={c?.effect} data-reading={!said && !at ? '' : undefined}>
      <span className="to-word">To</span>
      <Select
        label="Your words go to"
        value={pick ?? c?.key}
        options={options}
        onChange={onPick}
        look="ghost"
        size="sm"
        side="top"
        search
        find="Find a work or an agent"
        className="to-chip"
      >
        {c ? <Mark state={stateOf(c)} /> : <Icon of={said ? WHO[said.who] : Compass} />}
        <b>{c?.task ?? said?.name ?? 'Concierge'}</b>
        {c && <span className="to-name">{c.name}</span>}
        {c?.title && <span className="to-title">{c.title}</span>}
      </Select>
      <span className="to-fx">
        {c ? (
          <>
            {Fx && <Fx aria-hidden />}
            {EFFECT[c.effect]}
          </>
        ) : (
          (said?.does ?? (at ? 'finds who it is for' : ''))
        )}
      </span>
    </div>
  )
}

/** Why it is them. The words are the server's (or to.ts's), whole; what Send answers stands here for a moment instead. */
export const Reason = ({ children }: { children?: string }) => <span className="to-why">{children}</span>

/** Words that wait for a run to stop: one line, the oldest first, the others as a count. */
export function WaitingLine({
  routed,
  here,
  busy,
  onNow,
  onDrop,
}: {
  routed: readonly Routed[]
  here?: string
  busy?: boolean
  onNow: (r: Routed) => void
  onDrop: (r: Routed) => void
}) {
  const all = waitingOf(routed, here)
  const r = all[0]
  if (!r?.target) return null
  const n = /#(\d+)$/.exec(r.target.part ?? '')?.[1]
  return (
    <div className="wait-line" role="status">
      <Hourglass aria-hidden />
      <Tip text={r.text} focusable className="wait-say">
        <span>
          <b>Held for {n ? `#${n}` : r.target.label}:</b> {r.text}
        </span>
      </Tip>
      {all.length > 1 && <span className="wait-more">+{all.length - 1} more</span>}
      <Button
        variant="ghost"
        size="sm"
        busy={busy}
        tip="It reads them in the middle of its run"
        tipSide="top"
        onClick={() => onNow(r)}
      >
        Send now
      </Button>
      <Button variant="ghost" size="sm" icon={X} label="Remove" tipSide="top" onClick={() => onDrop(r)} />
    </div>
  )
}
