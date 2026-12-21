// A skill's page in the Skills view, its health half: the radar with the six scores and their reasons; then the change
// Concierge prepared (its actions and the review, edit by edit), what the checks found, and every version with any two
// compared. Each is a section of the page, said once; the usage half is the page's own (SkillsWorkspace.tsx).
//
// The page is three columns where the window has room (views.css .sk-cols): what it is and costs (Health, Usage, where
// the money goes), what to do (the Change, then Compare), and its history (the Versions, the Findings). Two columns
// under 1700px of the stage (the history under what it is), one under 900px, in reading order.
import type { ReactNode } from 'react'
import { RotateCcw } from 'lucide-react'
import { SectionLabel } from '../../next/kit/Row.tsx'
import { Button, Why } from '../../design/Button.tsx'
import { Dot } from '../../design/Dot.tsx'
import { SkeletonRows } from '../../design/Skeleton.tsx'
import { useApi } from '../../query.ts'
import type { HealthDetail } from '../../../server/skillHealthRun.ts'
import { useHealthAct } from './SkillHealth.tsx'
import {
  AnalyseButton,
  Copies,
  copiesShown,
  Findings as FindingRows,
  Proposal,
  Scores,
  Stale,
  useAnalysis,
} from './SkillPanel.tsx'
import { Plan } from './Plan.tsx'
import { DiffReview } from './DiffReview.tsx'
import { Levers, MoneySection } from './Cost.tsx'
import { CompareSection, Timeline, useVersionPick } from './Versions.tsx'

export const useSkillHealth = (key?: string) =>
  useApi<HealthDetail>(key ? `/skills/health/skill?key=${encodeURIComponent(key)}` : undefined)

/** The radar and its six axes, each with its reason and where the pending change takes it. */
export function ScoresSection({ d }: { d?: HealthDetail }) {
  return (
    <section className="card">
      <SectionLabel>Health</SectionLabel>
      <Scores d={d} />
    </section>
  )
}

/**
 * The skill's page body (the new design): its sections in three columns (see the file's head). `health`: a check reads
 * this skill (an organization's has no health: its usage and the model's suggestions, `improve`, alone).
 */
export function SkillColumns({
  d,
  health,
  removed,
  usage,
  improve,
  versions = 1,
}: {
  d?: HealthDetail
  health: boolean
  /** how many versions the list says it has: their room is kept while the page loads */
  versions?: number
  removed?: boolean
  usage: ReactNode
  improve?: ReactNode
}) {
  const v = useVersionPick(d)
  return (
    <div className="sk-cols col-span-full">
      <div className="sk-col" data-col="info">
        {health && <ScoresSection d={d} />}
        {usage}
        {health && <MoneySection d={d} />}
      </div>
      <div className="sk-col" data-col="main">
        {health && <ChangeSection d={d} removed={removed} />}
        {improve}
        {health && d && <CompareSection d={d} pick={v.pick} />}
      </div>
      {health && (
        <div className="sk-col" data-col="rail">
          <section className="card">
            <SectionLabel count={d?.versions?.length}>Versions</SectionLabel>
            {d ? (
              <Timeline d={d} pick={v.pick} onPick={v.on} />
            ) : (
              // the sparkline (68px with its legend) and a 52px node a version
              <div aria-busy style={{ height: (versions > 1 ? 68 : 0) + Math.max(1, versions) * 52 }} />
            )}
          </section>
          <section className="card">
            <SectionLabel count={d?.findings?.length}>Findings</SectionLabel>
            {d ? <FindingRows d={d} /> : <SkeletonRows rows={3} size="sm" />}
          </section>
        </div>
      )}
    </div>
  )
}

/**
 * What to decide: Analyse in the header (always there, on the skill as it reads now), then the change waiting (its
 * actions, then its plan, its levers or its edits), or why there is none.
 */
function ChangeSection({ d, removed }: { d?: HealthDetail; removed?: boolean }) {
  if (!d)
    return (
      <section className="card">
        <SectionLabel end={<AnalyseButton />}>Change</SectionLabel>
        <SkeletonRows rows={3} size="sm" />
      </section>
    )
  const p = d.proposal
  const reviewable = !!p && p.status === 'pending' && !p.stale && p.hunks.some((h) => h.tag !== 'keep')
  return (
    <section className="card space-y-2">
      <SectionLabel end={<AnalyseButton d={d} />}>Change</SectionLabel>
      {removed && <Restore name={d.name} />}
      {d.held && (
        <p className="flex items-center gap-2 text-small text-fg-2">
          <Dot tone="fail" />
          Held: no run uses it until you allow it. {d.held.why.join('; ')}.
        </p>
      )}
      {copiesShown(d) && <Copies name={d.name} copies={d.copies} settle={d.settle} />}
      <Proposal d={d} owned={d.owned} head />
      {p?.stale && <Stale d={d} />}
      {reviewable ? (
        p.plan ? (
          <Plan key={d.key} d={d} />
        ) : p.levers?.length ? (
          <Levers key={d.key} d={d} />
        ) : (
          <DiffReview key={d.key} d={d} />
        )
      ) : (
        <NoChange d={d} none={!p} />
      )}
    </section>
  )
}

/** No change at all: one line, the same line while an analysis runs (so pressing Analyse moves nothing), or nothing. A
 *  change already there stays as it is while it runs (the Analysing line takes its summary's place). */
function NoChange({ d, none }: { d: HealthDetail; none: boolean }) {
  const run = useAnalysis(d)
  if (!none) return null
  return (
    <p className="text-small text-fg-3">
      {run.running
        ? 'Its change shows here when the analysis is done.'
        : 'No change proposed. Analyse asks a model for one.'}
    </p>
  )
}

function Restore({ name }: { name: string }) {
  const back = useHealthAct('restore', { name })
  return (
    <p className="flex items-center gap-2 text-small text-fg-2">
      <Dot tone="idle" />
      Removed: no run loads it.
      <Button variant="ghost" size="sm" icon={RotateCcw} act={back}>
        Restore
      </Button>
      <Why>{back.error}</Why>
    </p>
  )
}
