// What Analyse found about a skill's money, drawn: where a run's cost goes (one stacked bar of its parts, and what
// stands out in the runs), the changes it proposes ranked by what they save (each opens its edits in place), what a
// landed version did to the cost against the one before, and, on the Overview, the biggest savings across your skills.
import { useState, type ReactNode } from 'react'
import {
  ChevronRight,
  FileText,
  FlaskConical,
  Hourglass,
  PiggyBank,
  Repeat,
  Snowflake,
  Terminal,
  TrendingDown,
  TrendingUp,
  Undo2,
  Users,
  XCircle,
  type LucideIcon,
} from 'lucide-react'
import { ListRow, SectionLabel } from '../../next/kit/Row.tsx'
import { Why } from '../../design/Button.tsx'
import { Confirm } from '../../design/Confirm.tsx'
import { Dot } from '../../design/Dot.tsx'
import { Empty } from '../../design/Empty.tsx'
import { Stack } from '../../design/layout/Stack.tsx'
import { Slot } from '../../design/Slot.tsx'
import { Tip } from '../../design/Tip.tsx'
import type { HealthDetail, HealthView } from '../../../server/skillHealthRun.ts'
import type { CostProfile, Effect } from '../../../server/skillCost.ts'
import type { Lever } from '../../../server/skillAnalyse.ts'
import { useHealthAct } from './SkillHealth.tsx'
import { DiffReview } from './DiffReview.tsx'
import { More } from './Overview.tsx'
import { waits, type HealthRow } from './join.ts'

/** Dollars, as few figures as the size needs: $741, $4.4, $0.12. */
export const usd = (n: number) =>
  `$${n >= 100 ? Math.round(n) : n >= 10 ? n.toFixed(0) : n >= 1 ? n.toFixed(1) : n.toFixed(2)}`
const pct = (x: number) => (x > 0 && x < 0.005 ? '<1%' : `${Math.round(x * 100)}%`)

// a part's short name and fill: the skill's own parts in the accent, Concierge's own in greys
const PART: Record<string, { name: string; fill: string }> = {
  skill: { name: 'Skill text', fill: 'bg-accent' },
  references: { name: 'References', fill: 'bg-accent/70' },
  tools: { name: 'Tools', fill: 'bg-accent/40' },
  writing: { name: 'Writing', fill: 'bg-fg-3' },
  base: { name: 'Start prompt', fill: 'bg-fg-4' },
  side: { name: 'Side checks', fill: 'bg-fg-4/50' },
  messages: { name: 'Messages', fill: 'bg-fill-strong' },
}
const partOf = (id: string) =>
  PART[id] ??
  (id.startsWith('step:') ? { name: `Step ${id.slice(5)}`, fill: 'bg-accent/55' } : { name: id, fill: 'bg-fg-4' })
// what a run pays that the skill's text doesn't decide: Concierge's own prompt, its side checks, your messages
const OWN: Record<string, string> = { base: 'the start prompt', side: 'side checks', messages: 'your messages' }

const SIGNAL: Record<CostProfile['signals'][number]['id'], { name: string; icon: LucideIcon }> = {
  'cold-start': { name: 'Cold start', icon: Snowflake },
  'repeat-read': { name: 'Rereads', icon: Repeat },
  'test-rerun': { name: 'Test reruns', icon: FlaskConical },
  'long-output': { name: 'Long outputs', icon: FileText },
  helpers: { name: 'Helpers', icon: Users },
  'stop-turns': { name: 'Stop checks', icon: Hourglass },
  'same-commands': { name: 'Same commands', icon: Terminal },
  failures: { name: 'Failed runs', icon: XCircle },
}

/** Where a run's money goes: one stacked bar of its parts, then what stands out in the runs, a line each. */
export function MoneySection({ d, loading }: { d?: HealthDetail; loading?: boolean }) {
  const pr = d?.proposal?.profile
  return (
    <Stack as="section" gap={2} className="card">
      <SectionLabel
        end={
          pr && (
            <span className="nums text-small text-fg-2">
              {usd(pr.perRun.usd)} a run · {usd(pr.perMonth.usd)} a month
            </span>
          )
        }
      >
        Where the money goes
      </SectionLabel>
      {/* (only the state shown takes room: views.css draws this part when the skill is read, wherever something stands
          under it, and what a profile has to say only the answer knows) */}
      <Slot
        hold={false}
        state={pr ? 'ready' : loading || !d ? 'loading' : 'empty'}
        rows={2}
        size="sm"
        empty={<p className="text-small text-fg-3">Analyse reads its runs and shows what each run pays for.</p>}
      >
        {pr && <Profile p={pr} />}
      </Slot>
    </Stack>
  )
}

function Profile({ p }: { p: CostProfile }) {
  const all = p.parts.reduce((t, x) => t + x.share, 0) || 1
  const own = p.parts.filter((x) => OWN[x.id])
  const ownShare = own.reduce((t, x) => t + x.share, 0) / all
  return (
    <Stack gap={2}>
      <span className="flex h-2 overflow-hidden rounded-full bg-fill" aria-hidden>
        {p.parts.map((x) => (
          <span
            key={x.id}
            className={`${partOf(x.id).fill} border-r-2 border-surface-1 last:border-r-0`}
            style={{ width: `${(x.share / all) * 100}%` }}
          />
        ))}
      </span>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-small">
        {p.parts.map((x) => (
          <li key={x.id}>
            <Tip
              focusable
              text={`${x.label}. ${usd(x.usd)} a run${x.tokens ? `, ${Math.round(x.tokens)} tokens` : ''}`}
            >
              <span className="inline-flex items-center gap-1.5">
                <span className={`size-2 rounded-chip ${partOf(x.id).fill}`} />
                <span className="text-fg-2">{partOf(x.id).name}</span>
                <span className="nums text-fg-1">{pct(x.share / all)}</span>
                <span className="nums text-fg-3">{usd(x.usd)}</span>
              </span>
            </Tip>
          </li>
        ))}
      </ul>
      {ownShare >= 0.5 && (
        <p className="text-small text-fg-2">
          <span className="nums font-medium text-fg-1">{pct(ownShare)}</span> of this skill's cost is Concierge's own:{' '}
          {own.map((x) => OWN[x.id]).join(' and ')}.
        </p>
      )}
      {p.signals.length > 0 && (
        <div>
          {p.signals.map((s) => {
            const S = SIGNAL[s.id] ?? { name: s.id, icon: FileText }
            return (
              <ListRow
                key={s.id}
                size="sm"
                lead={<S.icon className="size-3.5 text-fg-3" aria-hidden />}
                {...{
                  title: (
                    <Tip focusable text={`${s.label}${s.examples.length ? `. ${s.examples.join(', ')}` : ''}`}>
                      <span className="text-fg-2">{S.name}</span>
                    </Tip>
                  ),
                }}
                slots={[
                  { w: 72, node: <span className="nums text-fg-1">{usd(s.usd)}</span> },
                  { w: 96, node: <span className="nums text-fg-3">{pct(s.runs)} of runs</span> },
                ]}
              />
            )
          })}
        </div>
      )}
    </Stack>
  )
}

/**
 * The change as levers, best first: each a line with what it saves a month (measured or estimated, the sum in its
 * tip), how sure and what could suffer. A lever opens its edits in place, in the review; edits no lever names come last.
 */
export function Levers({ d }: { d: HealthDetail }) {
  const p = d.proposal!
  const levers = p.levers ?? []
  const [open, setOpen] = useState<string>()
  const named = new Set(levers.flatMap((l) => l.hunks))
  const rest = p.hunks.filter((h) => h.tag !== 'keep' && !named.has(h.id)).map((h) => h.id)
  const row = (
    id: string,
    hunks: string[],
    body: Omit<Parameters<typeof ListRow>[0], 'title'> & { name: ReactNode },
  ) => (
    <div key={id}>
      <ListRow
        {...body}
        {...{ title: body.name }}
        current={open === id}
        lead={
          <ChevronRight
            className={`size-3.5 text-fg-3 transition-transform ${open === id ? 'rotate-90' : ''}`}
            aria-hidden
          />
        }
        onClick={() => setOpen(open === id ? undefined : id)}
      />
      {open === id && (
        <div className="pt-1 pb-2">
          <DiffReview d={d} only={hunks} />
        </div>
      )}
    </div>
  )
  return (
    <div>
      {p.analysis &&
        (() => {
          const head = (
            <span className="nums">
              <span className="font-medium text-fg-1">~{usd(p.analysis.savingMonthlyUsd)}/month</span> expected for{' '}
              {usd(p.analysis.costUsd)} of analysis
            </span>
          )
          return p.summary ? (
            <Summary text={p.summary} lead={head} />
          ) : (
            <p className="flex h-ctl-sm items-center text-small">{head}</p>
          )
        })()}
      {!p.analysis && p.summary && <Summary text={p.summary} />}
      {levers.map((l) =>
        row(l.id, l.hunks, {
          name: (
            <Tip focusable text={`${l.why}${l.script ? ` A script: ${l.script}` : ''}`}>
              <span className="text-fg-1">{l.title}</span>
            </Tip>
          ),
          hint: <span className="truncate text-fg-3">{l.risk}</span>,
          slots: [
            {
              w: 48,
              node: (
                <Tip focusable text="How sure the analysis is">
                  <span className="nums text-fg-3">{pct(l.confidence)}</span>
                </Tip>
              ),
            },
            { w: 96, node: <Saving l={l} /> },
          ],
        }),
      )}
      {rest.length > 0 &&
        row('rest', rest, {
          name: <span className="text-fg-2">Other edits</span>,
          slots: [{ w: 48 }, { w: 96, node: <span className="nums text-fg-3">{rest.length}</span> }],
        })}
    </div>
  )
}

function Saving({ l }: { l: Lever }) {
  const s = l.saving
  return (
    <Tip focusable text={`${s.basis === 'measured' ? 'Measured' : 'Estimated'}: ${s.how}`}>
      <span className="nums inline-flex items-center gap-1.5 text-fg-1">
        <Dot tone={s.basis === 'measured' ? 'ok' : 'idle'} />
        {s.basis === 'estimated' ? '~' : ''}
        {usd(s.monthlyUsd)}/mo
      </span>
    </Tip>
  )
}

/** What the analysis said, in one line: its first sentence, the whole of it behind Why (opened in place). */
export function Summary({ text, lead }: { text: string; lead?: ReactNode }) {
  const first = /^[^.!?]*[.!?]/.exec(text)?.[0] ?? text
  return (
    <details className="group text-small">
      <summary className="flex h-ctl-sm cursor-default list-none items-center gap-2 text-fg-2">
        <span className="min-w-0 truncate">{lead ?? first}</span>
        <span className="inline-flex shrink-0 items-center gap-0.5 text-fg-3 hover:text-fg-1">
          Why
          <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" aria-hidden />
        </span>
      </summary>
      <p className="max-w-col-w pb-1 text-fg-2">{text}</p>
    </details>
  )
}

/** What a version did to a run's cost against the one before it, on its row; a worse one made here offers the revert. */
export function EffectLine({ e, d }: { e: Effect; d: HealthDetail }) {
  const revert = useHealthAct('revert', { key: d.key })
  // the revert route undoes the committed change (its proposal, or the one a newer Analyse took the place of): offered
  // only while the version it made is the one measured
  const canRevert = !!e.revert && !!d.landed && d.landed.n === e.version
  const Icon = e.costPct < 0 ? TrendingDown : TrendingUp
  const tone = e.verdict === 'better' ? 'text-ok-text' : e.verdict === 'worse' ? 'text-fail-text' : 'text-fg-3'
  const words = e.text.replace(/ since v\d+/, '').replace(/\.$/, '')
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Tip
        focusable
        text={`${usd(e.before.usd)} → ${usd(e.after.usd)} a run · finished ${pct(e.before.finished)} → ${pct(e.after.finished)} · ${e.before.runs} runs before, ${e.after.runs} after`}
      >
        <span className={`flex min-w-0 items-center gap-1 ${tone}`}>
          {e.verdict !== 'early' && <Icon className="size-3.5 shrink-0" aria-hidden />}
          <span className="truncate">{words.charAt(0).toLowerCase() + words.slice(1)}</span>
        </span>
      </Tip>
      {canRevert && (
        <Confirm variant="ghost" size="sm" icon={Undo2} confirm="Revert?" onConfirm={() => void revert.run()}>
          Revert
        </Confirm>
      )}
      <Why>{revert.error}</Why>
    </span>
  )
}

/** The Overview's savings: the changes waiting with a price, biggest a month first; each opens its skill. */
export function BiggestSavings({
  hv,
  health,
  onPick,
}: {
  hv?: HealthView
  health: Map<string, HealthRow>
  onPick: (name: string) => void
}) {
  const rows = [...health]
    .filter(([, h]) => waits(h) && (h.proposal?.saving?.monthlyUsd ?? 0) > 0)
    .sort(([, a], [, b]) => b.proposal!.saving!.monthlyUsd - a.proposal!.saving!.monthlyUsd)
  return (
    <section className="card sk-list">
      <SectionLabel count={hv ? rows.length : undefined}>
        <Tip text="What the changes waiting on you are expected to save a month, as Analyse priced them">
          <span>Biggest savings</span>
        </Tip>
      </SectionLabel>
      <Slot
        fill
        state={!hv ? 'loading' : rows.length ? 'ready' : 'empty'}
        empty={<Empty quiet {...{ title: 'Analyse a skill to price its changes' }} />}
      >
        <More
          rows={rows.map(([name, h]) => {
            const s = h.proposal!.saving!
            return (
              <ListRow
                key={name}
                lead={<PiggyBank className="size-3.5 text-fg-3" aria-hidden />}
                {...{ title: name }}
                hint={s.top && <span className="truncate text-fg-3">{s.top}</span>}
                slots={[{ w: 72, node: <span className="nums text-fg-1">~{usd(s.monthlyUsd)}/mo</span> }]}
                onClick={() => onPick(name)}
              />
            )
          })}
        />
      </Slot>
    </section>
  )
}
