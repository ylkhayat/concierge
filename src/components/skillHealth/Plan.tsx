// Analyse's plan, in the Change column: the overall now and with the whole plan (its proof behind Why), what still caps
// it, the moves past that (a split from the runs, Concierge's own cost), then the steps, best first (saving a month × confidence), one line each with its figure and the axis it raises. A step with
// A long plan is grouped by the score each step raises, closed until opened, each with its count, lift and saving. A step with
// edits opens them in place (Take or Skip, the same review); one about Concierge's own cost opens the setting that moves
// it, with what it costs now; the rest open their why in place.
import { useState, type ReactNode } from 'react'
import { ArrowUpRight, Check, ChevronRight, Split } from 'lucide-react'
import { Button } from '../../design/Button.tsx'
import { Stack } from '../../design/layout/Stack.tsx'
import { ListRow } from '../../next/kit/Row.tsx'
import { Dot } from '../../design/Dot.tsx'
import { Tip } from '../../design/Tip.tsx'
import type { HealthDetail } from '../../../server/skillHealthRun.ts'
import type { Move, Plan as PlanT, PlanStep } from '../../../server/skillPlan.ts'
import { AXES, type AxisId } from '../../../server/skillScore.ts'
import { useAct } from '../../act.ts'
import { api } from '../../lib.ts'
import { refresh } from '../../query.ts'
import { opening } from './chat.ts'
import { groupSteps, type StepGroup } from './planGroups.ts'
import { DiffReview } from './DiffReview.tsx'
import { Summary, usd } from './Cost.tsx'
import { useHealthAct } from './SkillHealth.tsx'

const pct = (x: number) => `${Math.round(x * 100)}%`
// what the steps of a group do, in a few words
const AIM: Record<AxisId, string> = {
  lean: 'Say it in fewer words',
  room: 'Leave the how to the model',
  calm: 'State rules plainly',
  focus: 'Keep to one job',
  sound: 'Fix what is missing or broken',
  fit: 'Leave to Concierge what it does',
}
const axisName = (id?: string) => AXES.find((a) => a.id === id)?.label ?? ''
const openSetting = (page: string) => dispatchEvent(new CustomEvent('concierge:settings', { detail: page }))

export function Plan({ d }: { d: HealthDetail }) {
  const p = d.proposal!
  const plan = p.plan as PlanT
  const [open, setOpen] = useState<string>()
  const named = new Set(plan.steps.flatMap((s) => s.hunks))
  const rest = p.hunks.filter((h) => h.tag !== 'keep' && !named.has(h.id)).map((h) => h.id)
  const pr = plan.projection
  // with the owner's Take and Skip: the edits taken, re-scored (the server's p.after); every step: the plan's own figure
  const edits = p.after?.overall ?? pr?.edits
  const head = (
    <span className="nums">
      {pr ? (
        <span className="font-medium text-fg-1">
          Overall {pr.now} → {pr.all} with this plan
        </span>
      ) : (
        plan.weakest.length > 0 && `weakest: ${plan.weakest.map(axisName).join(', ')}`
      )}
      {pr && edits !== undefined && edits !== pr.all && ` · ${edits} from its edits`}
      {plan.monthlyUsd > 0 && ` · ~${usd(plan.monthlyUsd)}/month`}
    </span>
  )
  // the proof behind it: tokens a load before and after, the findings it clears, the weak axes it lifts
  const lifts = (d.score?.axes ?? [])
    .filter((a) => plan.weakest.includes(a.id))
    .map((a) => {
      const to = p.after?.axes.find((x) => x.id === a.id)?.score
      return to !== undefined && to !== a.score ? `${a.label} ${a.score} → ${to}` : ''
    })
    .filter(Boolean)
  const proof = pr
    ? [
        `${pr.tokens[0].toLocaleString()} → ${pr.tokens[1].toLocaleString()} tokens a load`,
        pr.clears > 0 && `clears ${pr.clears} finding${pr.clears > 1 ? 's' : ''}`,
        lifts.length > 0 && `lifts ${lifts.join(', ')}`,
      ]
        .filter(Boolean)
        .join(' · ')
    : ''
  const why = [p.summary, proof && `${proof}.`].filter(Boolean).join('\n\n')
  const cap = plan.plateau
  // (a step a move stands for, Concierge's start prompt, shows once: as the move)
  const steps: PlanStep[] = [
    ...plan.steps.filter((s) => !plan.moves?.some((m) => m.step === s.id)),
    ...(rest.length ? [{ id: 'rest', kind: 'edit' as const, title: 'Other edits', confidence: 0, hunks: rest }] : []),
  ]
  const toggle = (id: string) => setOpen(open === id ? undefined : id)
  const row = (s: PlanStep) => <Step key={s.id} d={d} s={s} open={open === s.id} onOpen={() => toggle(s.id)} />
  return (
    <div>
      {why ? <Summary text={why} lead={head} /> : <p className="flex h-ctl-sm items-center text-small">{head}</p>}
      {cap && (
        <Tip focusable className="min-w-0" text={cap.limit ?? cap.why}>
          <p className="nums flex h-ctl-sm min-w-0 items-center text-small text-fg-2">
            <span className="min-w-0 truncate">
              Caps at ~{cap.overall}: {axisName(cap.axis)} {cap.score} — {cap.why}
              {cap.split &&
                ` · the split reaches ~${cap.split.overall} (estimate${cap.split.runs ? `, from ${cap.split.runs} runs` : ''})`}
            </span>
          </p>
        </Tip>
      )}
      {(plan.moves ?? []).map((m) => (
        <MoveRow
          key={m.id}
          d={d}
          m={m}
          open={open === `move:${m.id}`}
          onOpen={() => setOpen(open === `move:${m.id}` ? undefined : `move:${m.id}`)}
        />
      ))}
      {groupSteps(steps).map((g) => (g.alone ? row(g.steps[0]) : <Group key={g.id} d={d} g={g} row={row} />))}
    </div>
  )
}

/** Steps that raise the same score, behind one line: how many, the score now and with the edits taken, what they save. */
function Group({ d, g, row }: { d: HealthDetail; g: StepGroup; row: (s: PlanStep) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const now = d.score?.axes.find((a) => a.id === g.axis)?.score
  const to = d.proposal?.after?.axes.find((a) => a.id === g.axis)?.score
  const saves = g.steps.reduce((t, s) => t + (s.saving?.monthlyUsd ?? 0), 0)
  const name = g.axis ? axisName(g.axis) : 'Wording'
  return (
    <div>
      <ListRow
        size="sm"
        lead={
          <ChevronRight className={`size-3.5 text-fg-3 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden />
        }
        {...{ title: <span className="font-medium text-fg-1">{name}</span> }}
        hint={<span className="truncate text-fg-3">{g.axis && AIM[g.axis]}</span>}
        slots={[
          {
            w: 88,
            node:
              now !== undefined && to !== undefined && to !== now ? (
                <span className="nums whitespace-nowrap text-fg-1">
                  {now} → {to}
                </span>
              ) : undefined,
          },
          { w: 40, node: <span className="nums text-fg-3">{g.steps.length}</span> },
          {
            w: 88,
            node:
              saves >= 0.5 ? (
                <span className="nums inline-flex items-center gap-1.5 text-fg-1">
                  <Dot tone={g.steps.some((s) => s.saving?.basis === 'estimated') ? 'idle' : 'ok'} />−{usd(saves)}/mo
                </span>
              ) : (
                <span className="nums text-fg-4">–</span>
              ),
          },
        ]}
        onClick={() => setOpen(!open)}
        label={`${name}: ${g.steps.length} step${g.steps.length > 1 ? 's' : ''}`}
      />
      {open && <div className="pl-5">{g.steps.map(row)}</div>}
    </div>
  )
}

function Step({ d, s, open, onOpen }: { d: HealthDetail; s: PlanStep; open: boolean; onOpen: () => void }) {
  const pointer = s.kind === 'pointer' && s.go
  if (s.applied && !s.applied.undone) return <Applied d={d} s={s} />
  return (
    <div>
      <ListRow
        size="sm"
        current={open}
        lead={
          pointer ? (
            <ArrowUpRight className="size-3.5 text-fg-3" aria-hidden />
          ) : (
            <ChevronRight
              className={`size-3.5 text-fg-3 transition-transform ${open ? 'rotate-90' : ''}`}
              aria-hidden
            />
          )
        }
        {...{
          title: (
            <Tip
              focusable
              className="min-w-0"
              text={[s.title, s.wheres?.join(', ') ?? s.where, s.why, s.risk && `Risk: ${s.risk}`]
                .filter(Boolean)
                .join('\n')}
            >
              <span className={`min-w-0 truncate ${s.id === 'rest' ? 'text-fg-2' : 'text-fg-1'}`}>
                {s.title}
                {(s.wheres?.length ?? 0) > 1 && <span className="text-fg-3"> ×{s.wheres!.length}</span>}
              </span>
            </Tip>
          ),
        }}
        // (an empty hint takes the room left, so the axis, the confidence and the figure keep their widths)
        hint={null}
        slots={[
          { w: 88, node: <Aim s={s} /> },
          {
            w: 40,
            node:
              s.kind === 'edit' && s.id !== 'rest' ? (
                <Tip focusable text="How sure the analysis is">
                  <span className="nums text-fg-3">{pct(s.confidence)}</span>
                </Tip>
              ) : undefined,
          },
          { w: 88, node: <Figure s={s} /> },
        ]}
        onClick={pointer ? () => openSetting(pointer.page) : onOpen}
        label={s.title}
      />
      {open && !pointer && (
        <div className="pt-1 pb-2">
          {s.hunks.length ? (
            <DiffReview d={d} only={s.hunks} />
          ) : (
            <p className="max-w-col-w pl-6 text-small text-fg-2">
              {s.why ?? s.title}
              {s.none && <span className="block text-fg-3">No edit: {s.none}</span>}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

/** A step Concierge applied itself (the start prompt's trim): what it took out, and Undo in the axis's place. */
function Applied({ d, s }: { d: HealthDetail; s: PlanStep }) {
  const undo = useHealthAct('undo', { key: d.key, id: s.id })
  const a = s.applied!
  return (
    <ListRow
      size="sm"
      lead={<Check className="size-3.5 text-ok-text" aria-hidden />}
      {...{
        title: (
          <Tip
            focusable
            className="min-w-0"
            text={`Taken out of every ${a.kind} run: never used by them. One they ask for often comes back by itself`}
          >
            <span className="min-w-0 truncate text-fg-1">Removed: {a.words}</span>
          </Tip>
        ),
      }}
      hint={null}
      slots={[
        {
          w: 88,
          node: (
            <Button variant="ghost" size="sm" act={undo} why="none" tip={undo.error ?? 'Put them back'}>
              Undo
            </Button>
          ),
        },
        { w: 40, node: undefined },
        { w: 88, node: <Figure s={s} /> },
      ]}
      label={`Removed: ${a.words}`}
    />
  )
}

/** The axis a step raises and by about how much (a weak one in the brighter tone); a pointer: the setting it opens. */
function Aim({ s }: { s: PlanStep }) {
  if (s.go) return <span className="truncate text-fg-3">{s.go.label}</span>
  if (!s.axis) return null
  return (
    <Tip
      focusable
      text={
        s.gain
          ? `Estimated with the score's own rules: ${(s.raises ?? [{ axis: s.axis, gain: s.gain }]).map((r) => `${axisName(r.axis)} +${r.gain}`).join(', ')}`
          : 'The axis it aims at'
      }
    >
      <span className={`nums whitespace-nowrap ${s.raises?.length || s.kind === 'axis' ? 'text-fg-1' : 'text-fg-3'}`}>
        {axisName(s.axis)}
        {s.gain ? ` +${s.gain}` : ''}
      </span>
    </Tip>
  )
}

/** A step's figure: what it saves a month (measured or estimated), or what Concierge's own part costs now (measured). */
function Figure({ s }: { s: PlanStep }) {
  if (s.id === 'rest') return <span className="nums text-fg-3">{s.hunks.length}</span>
  if (s.spent)
    return (
      <Tip
        focusable
        text={`Measured: ${usd(s.spent.perRunUsd)} a run, ${pct(s.spent.share)} of its cost. Not the skill's text: the setting moves it`}
      >
        <span className="nums inline-flex items-center gap-1.5 text-fg-1">
          <Dot tone="ok" />
          {usd(s.spent.monthlyUsd)}/mo
        </span>
      </Tip>
    )
  const v = s.saving
  if (!v || v.monthlyUsd < 0.5) return <span className="nums text-fg-4">–</span>
  return (
    <Tip focusable text={`${v.basis === 'measured' ? 'Measured' : 'Estimated'}: ${v.how}`}>
      <span className="nums inline-flex items-center gap-1.5 text-fg-1">
        <Dot tone={v.basis === 'measured' ? 'ok' : 'idle'} />−{usd(v.monthlyUsd)}/mo
      </span>
    </Tip>
  )
}

/**
 * A move past what edits reach: a split or the model's (a change across skills, its instruction shown in place and
 * started only by the owner's Start), or Concierge's own start prompt (its setting).
 */
function MoveRow({ d, m, open, onOpen }: { d: HealthDetail; m: Move; open: boolean; onOpen: () => void }) {
  const step = m.step ? (d.proposal?.plan as PlanT | undefined)?.steps.find((s) => s.id === m.step) : undefined
  if (step?.applied && !step.applied.undone) return <Applied d={d} s={step} />
  return <MoveLine d={d} m={m} open={open} onOpen={onOpen} />
}
function MoveLine({ d, m, open, onOpen }: { d: HealthDetail; m: Move; open: boolean; onOpen: () => void }) {
  const start = useAct(() =>
    api('/skills/change/draft', { instruction: m.instruction, focus: d.name }).then(
      (r: { error?: string; result?: { id?: string } }) => {
        if (r?.error) throw new Error(r.error)
        refresh('/skills/changes')
        if (r?.result?.id) opening.want(r.result.id)
        return r?.result
      },
    ),
  )
  const own = m.kind === 'own'
  const est = m.basis === 'measured' ? 'Measured' : 'Estimate'
  const tip = [
    m.title,
    ...(m.parts ?? []).map(
      (x) => `${x.title}: ~${x.tokens} tokens${x.of ? `, used in ${x.used} of ${x.of} runs` : ''}; read ${x.when}`,
    ),
    m.gain ? `${est}: ${axisName(m.axis)} +${m.gain}` : '',
  ]
    .filter(Boolean)
    .join('\n')
  return (
    <div>
      <ListRow
        size="sm"
        current={open}
        lead={
          own ? (
            <ArrowUpRight className="size-3.5 text-fg-3" aria-hidden />
          ) : (
            <Split className="size-3.5 text-fg-3" aria-hidden />
          )
        }
        {...{
          title: (
            <Tip focusable className="min-w-0" text={tip}>
              <span className="min-w-0 truncate text-fg-1">{m.title}</span>
            </Tip>
          ),
        }}
        hint={null}
        slots={[
          {
            w: 88,
            node:
              m.axis && m.gain ? (
                <span className="nums whitespace-nowrap text-fg-1">
                  {axisName(m.axis)} ~+{m.gain}
                </span>
              ) : own ? (
                <span className="truncate text-fg-3">Per kind of run</span>
              ) : undefined,
          },
          { w: 40, node: undefined },
          {
            w: 88,
            node: m.spentMonthlyUsd ? (
              <span className="nums inline-flex items-center gap-1.5 text-fg-1">
                <Dot tone="ok" />
                {usd(m.spentMonthlyUsd)}/mo
              </span>
            ) : m.saving && m.saving.monthlyUsd >= 0.5 ? (
              <Tip focusable text={`Estimate: ~${m.saving.perRunTokens.toLocaleString()} tokens a run fewer`}>
                <span className="nums inline-flex items-center gap-1.5 text-fg-1">
                  <Dot tone="idle" />−{usd(m.saving.monthlyUsd)}/mo
                </span>
              </Tip>
            ) : (
              <span className="nums text-fg-4">–</span>
            ),
          },
        ]}
        onClick={own ? () => openSetting('connections') : onOpen}
        label={m.title}
      />
      {open && !own && m.instruction && (
        <Stack gap={1} align="start" className="max-w-col-w pt-1 pb-2 pl-6">
          <p className="text-small whitespace-pre-wrap text-fg-2">{m.instruction}</p>
          <Button
            variant="ghost"
            size="sm"
            act={start}
            why="none"
            tip={start.error ?? 'Draft it as a change across skills'}
          >
            Start change
          </Button>
        </Stack>
      )}
    </div>
  )
}
