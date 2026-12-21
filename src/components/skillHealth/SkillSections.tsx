// A skill's page in the Skills view, its health half: the radar with the six scores and their reasons; then the change
// Concierge prepared (its actions and the review, edit by edit), what the checks found, and every version with any two
// compared. Each is a section of the page, said once; the usage half is the page's own (SkillsWorkspace.tsx).
import { RotateCcw } from 'lucide-react'
import { SectionLabel } from '../../next/kit/Row.tsx'
import { Button, Why } from '../../design/Button.tsx'
import { Dot } from '../../design/Dot.tsx'
import { SkeletonRows } from '../../design/Skeleton.tsx'
import { useApi } from '../../query.ts'
import type { HealthDetail } from '../../../server/skillHealthRun.ts'
import { useHealthAct } from './SkillHealth.tsx'
import { Copies, Findings, Proposal, Scores, Stale, useAnalysis } from './SkillPanel.tsx'
import { DiffReview } from './DiffReview.tsx'
import { Levers } from './Cost.tsx'
import { Versions } from './Versions.tsx'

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

/** The change, the findings and the versions, in that order: what to decide first, then why, then what was. */
export function HealthSections({ d, removed }: { d?: HealthDetail; removed?: boolean }) {
  if (!d)
    return (
      <section className="card col-span-full">
        <SectionLabel>Change</SectionLabel>
        <SkeletonRows rows={3} size="sm" />
      </section>
    )
  const p = d.proposal
  const reviewable = !!p && p.status === 'pending' && !p.stale && p.hunks.some((h) => h.tag !== 'keep')
  return (
    <>
      <section className="card col-span-full space-y-2">
        <SectionLabel>Change</SectionLabel>
        {removed && <Restore name={d.name} />}
        {d.held && (
          <p className="flex items-center gap-2 text-small text-fg-2">
            <Dot tone="fail" />
            Held: no run uses it until you allow it. {d.held.why.join('; ')}.
          </p>
        )}
        {d.copies && <Copies name={d.name} copies={d.copies} />}
        <Proposal d={d} owned={d.owned} />
        {p?.stale && <Stale d={d} />}
        {reviewable ? (
          p.levers?.length ? (
            <Levers key={d.key} d={d} />
          ) : (
            <DiffReview key={d.key} d={d} />
          )
        ) : (
          <NoChange d={d} none={!p} />
        )}
      </section>
      <section className="card col-span-full">
        <SectionLabel count={d.findings.length}>Findings</SectionLabel>
        <Findings d={d} />
      </section>
      <section className="card col-span-full">
        <SectionLabel count={d.versions.length}>Versions</SectionLabel>
        <Versions d={d} />
      </section>
    </>
  )
}

/** No change to review: while an analysis runs, the room its change will take (still rows), else a word, or nothing. */
function NoChange({ d, none }: { d: HealthDetail; none: boolean }) {
  const run = useAnalysis(d)
  if (run.running) return <SkeletonRows rows={4} size="sm" />
  return none ? <p className="text-small text-fg-3">No change proposed. Analyse asks a model for one.</p> : null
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
