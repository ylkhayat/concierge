// Settings → Skills: how healthy each skill is, and the changes Concierge prepared for it. One row a skill (its worst
// finding as a dot, how many, its size, its score with a glyph of its radar, what waits); sorted by name or worst score
// first. A row opens its radar, findings, proposal and versions in place. Nothing is committed, patched or relinked
// until you press it here.
import { useState, type ComponentProps, type ReactNode } from 'react'
import { ArrowDownUp, RefreshCw } from 'lucide-react'
import { ListRow, SectionLabel } from '../../next/kit/Row.tsx'
import { Badge } from '../../design/Badge.tsx'
import { Button, IconButton, Why } from '../../design/Button.tsx'
import { Dot } from '../../design/Dot.tsx'
import { Segmented } from '../../design/Segmented.tsx'
import { Slot, slotState } from '../../design/Slot.tsx'
import { useAct } from '../../act.ts'
import { api } from '../../lib.ts'
import { refresh, useApi } from '../../query.ts'
import type { HealthView } from '../../../server/skillHealthRun.ts'
import { SkillPanel } from './SkillPanel.tsx'
import { MiniRadar } from './Radar.tsx'
import { Tip } from '../../design/Tip.tsx'

export type Row = HealthView['skills'][number]
/** A list row (the kit's), its main words given as `name`. */
const Line = ({ name, ...rest }: Omit<ComponentProps<typeof ListRow>, 'title'> & { name: ReactNode }) => (
  <ListRow {...{ ...rest, title: name }} />
)
type Scope = 'ours' | 'acquired' | 'local'
export const toneOf = (r: Pick<Row, 'counts'>) =>
  r.counts.high
    ? ('fail' as const)
    : r.counts.medium
      ? ('wait' as const)
      : r.counts.low
        ? ('idle' as const)
        : ('ok' as const)
export const kTok = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))
/** An action on skill health, run on its control; the list (and the open skill) read again. */
export function useHealthAct<T = unknown>(path: string, body: object, onDone?: (v: T) => void) {
  return useAct(
    () =>
      api(`/skills/health/${path}`, body).then((r: { error?: string; result?: T }) => {
        if (r?.error) throw new Error(r.error)
        refresh('/skills/health')
        return r?.result as T
      }),
    { onDone },
  )
}

const waiting = (r: Row) => r.proposal?.status === 'pending' && !r.proposal.stale && r.proposal.edits > 0

export function SkillHealth() {
  const q = useApi<HealthView>('/skills/health') // the server says when it changed (live.ts stale)
  const [scope, setScope] = useState<Scope>('ours')
  const [open, setOpen] = useState<string>()
  const [byScore, setByScore] = useState(false)
  const check = useHealthAct('check', { force: true })
  const v = q.data
  const kind = (r: Row) => {
    const p = v?.places.find((x) => x.key === r.place)
    return p?.kind === 'mine' ? 'local' : p?.owned ? 'ours' : 'acquired'
  }
  const rows = (v?.skills ?? [])
    .filter((r) => kind(r) === scope && !r.removed) // a removed skill shows once, under Removed
    .sort((a, b) => (byScore ? (a.score?.overall ?? 101) - (b.score?.overall ?? 101) : 0))
  const pending = (v?.skills ?? []).filter((r) => kind(r) === 'ours' && waiting(r))
  const before = pending.reduce((n, r) => n + (r.proposal?.tokensBefore ?? 0), 0),
    after = pending.reduce((n, r) => n + (r.proposal?.tokensAfter ?? 0), 0)
  const label = (r: Row) => v?.places.find((p) => p.key === r.place)?.label ?? r.place
  return (
    <section className="space-y-2">
      <header className="flex h-ctl-md items-center gap-2 px-0.5">
        <h3 className="text-small font-semibold text-fg-1">Skill health</h3>
        <span className="nums truncate text-meta text-fg-3">
          {v
            ? pending.length
              ? `${pending.length} change${pending.length === 1 ? '' : 's'} wait on you · ${kTok(before)} → ${kTok(after)} tokens`
              : 'Nothing waits on you'
            : ''}
        </span>
        <span className="ml-auto flex items-center gap-2">
          <Segmented<Scope>
            size="sm"
            label="Which skills"
            value={scope}
            onChange={(s) => {
              setScope(s)
              setOpen(undefined)
            }}
            options={[
              { id: 'ours', label: 'Ours' },
              { id: 'acquired', label: 'Acquired' },
              { id: 'local', label: 'Local' },
            ]}
          />
          <IconButton
            size="sm"
            icon={ArrowDownUp}
            label={byScore ? 'Sort by name' : 'Sort by score, worst first'}
            onClick={() => setByScore(!byScore)}
            aria-pressed={byScore}
          />
          <Button
            variant="ghost"
            size="sm"
            icon={RefreshCw}
            label="Check again"
            act={check}
            busy={check.pending || !!v?.busy}
          />
        </span>
      </header>
      {v?.held.length ? (
        <div className="card divide-y divide-line">
          {v.held.map((h) => (
            <Held key={h.name} name={h.name} why={h.why} shadowed={h.shadowed} />
          ))}
        </div>
      ) : null}
      {/* (only the state shown takes room: how many skills a scope has is not known before the answer) */}
      <Slot
        hold={false}
        className="card"
        state={slotState(q, () => !rows.length)}
        rows={6}
        empty={
          <p className="flex h-row-md items-center px-pane-pad text-small text-fg-3">
            {scope === 'ours' ? 'No skill source of yours yet' : 'No skills here'}
          </p>
        }
      >
        <div className="divide-y divide-line">
          {rows.map((r) => (
            <div key={r.key}>
              <Line
                lead={<Dot tone={toneOf(r)} label={`${r.counts.high} high, ${r.counts.medium} medium`} />}
                name={r.name}
                hint={scope === 'ours' ? undefined : <span className="text-fg-4">{label(r)}</span>}
                current={open === r.key}
                onClick={() => setOpen(open === r.key ? undefined : r.key)}
                slots={[
                  { w: 72, node: <Counts r={r} /> },
                  { w: 56, node: <span className="nums text-fg-3">{kTok(r.tokens)}</span> },
                  { w: 64, node: <Score r={r} /> },
                  { w: 120, node: <State r={r} analysing={!!v?.analysing.includes(r.key)} /> },
                ]}
              />
              {open === r.key && <SkillPanel skillKey={r.key} owned={scope === 'ours'} />}
            </div>
          ))}
        </div>
      </Slot>
      <Why>{check.error ?? v?.error}</Why>
      {v && v.removed.length > 0 && <Removed names={v.removed} />}
    </section>
  )
}

/** Its overall score with a glyph of its radar, and where the pending change takes it. */
function Score({ r }: { r: Row }) {
  if (!r.score) return null
  const to = r.proposal?.status === 'pending' && !r.proposal.stale ? r.proposal.overallAfter : undefined
  return (
    <Tip
      focusable
      text={`Score ${r.score.overall} of 100${to !== undefined && to !== r.score.overall ? `, ${to} with the pending change` : ''}`}
    >
      <span className="flex items-center gap-1.5">
        <MiniRadar scores={r.score.axes} />
        <span className="nums text-fg-1">{r.score.overall}</span>
      </span>
    </Tip>
  )
}

function Counts({ r }: { r: Row }) {
  const n = r.counts.high + r.counts.medium + r.counts.low
  return n ? (
    <span className="nums text-fg-2">
      {n} finding{n === 1 ? '' : 's'}
    </span>
  ) : (
    <span className="text-fg-4">clean</span>
  )
}

export function State({ r, analysing }: { r: Row; analysing: boolean }) {
  if (r.removed) return <Badge form="plain">removed</Badge>
  if (r.held) return <Badge tone="fail">held</Badge>
  if (analysing)
    return (
      <Badge tone="run" busy form="plain">
        analysing
      </Badge>
    )
  if (r.patched)
    return (
      <Badge tone={r.patched.stale ? 'wait' : 'ok'} form="plain">
        patched locally
      </Badge>
    )
  const p = r.proposal
  if (!p) return null
  if (p.status === 'committed')
    return (
      <Badge tone="ok" form="plain">
        committed
      </Badge>
    )
  if (p.status === 'pending' && p.stale)
    return (
      <Badge tone="wait" form="plain">
        stale
      </Badge>
    )
  if (p.status === 'pending' && p.edits)
    return (
      <Badge tone="wait">
        {p.edits - p.rejected} edit{p.edits - p.rejected === 1 ? '' : 's'}
      </Badge>
    )
  return <Badge form="plain">{p.status}</Badge>
}

export function Held({ name, why, shadowed }: { name: string; why: string[]; shadowed?: string }) {
  const allow = useHealthAct('hold', { name, action: 'allow' })
  const back = useHealthAct('hold', { name, action: 'default' })
  return (
    <Line
      lead={<Dot tone="fail" />}
      name={name}
      hint={
        <span className="truncate text-fg-3">
          Held: {why[0]}
          {shadowed ? ` (shadowed: ${shadowed} runs instead)` : ''}
        </span>
      }
      slots={[
        {
          w: 260,
          node: (
            <span className="flex gap-1">
              {!shadowed && (
                <Button variant="outline" size="sm" act={back}>
                  Use default instead
                </Button>
              )}
              <Button variant="ghost" size="sm" act={allow}>
                Allow
              </Button>
            </span>
          ),
        },
      ]}
    />
  )
}

function Removed({ names }: { names: string[] }) {
  return (
    <div className="card divide-y divide-line">
      <SectionLabel count={names.length}>Removed</SectionLabel>
      {names.map((n) => (
        <RemovedRow key={n} name={n} />
      ))}
    </div>
  )
}
export function RemovedRow({ name }: { name: string }) {
  const back = useHealthAct('restore', { name })
  return (
    <Line
      lead={<Dot tone="idle" />}
      name={name}
      slots={[
        {
          w: 96,
          node: (
            <Button variant="ghost" size="sm" act={back}>
              Restore
            </Button>
          ),
        },
      ]}
    />
  )
}
