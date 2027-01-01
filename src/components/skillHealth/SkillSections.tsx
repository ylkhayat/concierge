// A skill's page in the Skills view, its health half: the radar with the six scores and their reasons; then the change
// Concierge prepared (its actions and the review, edit by edit), what the checks found, and every version with any two
// compared. Each is a section of the page, said once; the usage half is the page's own (SkillsWorkspace.tsx).
//
// The page is three columns where the window has room (views.css .sk-cols): what it is and costs (Health, Usage, where
// the money goes), what to do (the Change, then Compare), and its history (the Versions, the Findings). Two columns
// under 1700px of the stage (the history under what it is), one under 900px, in reading order.
//
// While the skill is read (`data-loading`) each part shows in the shape it will have. A part that stands under one whose
// height only the answer knows (`data-late`: where the money goes, the change) is not drawn until then, so it appears
// in its place and never moves (views.css says which parts that is at each width).
import type { ReactNode } from 'react'
import { RotateCcw } from 'lucide-react'
import { SectionLabel } from '../../next/kit/Row.tsx'
import { Button, Why } from '../../design/Button.tsx'
import { Dot } from '../../design/Dot.tsx'
import { Slot } from '../../design/Slot.tsx'
import { Stack } from '../../design/layout/Stack.tsx'
import { useApi } from '../../query.ts'
import type { HealthDetail } from '../../../server/skillHealthRun.ts'
import { useHealthAct } from './SkillHealth.tsx'
import {
  AnalyseButton,
  Copies,
  copiesShown,
  Findings as FindingRows,
  FindingsRoom,
  Proposal,
  Scores,
  ScoresKey,
  Stale,
} from './SkillPanel.tsx'
import { Plan } from './Plan.tsx'
import { DiffReview } from './DiffReview.tsx'
import { Levers, MoneySection } from './Cost.tsx'
import { CompareSection, Timeline, TimelineRoom, useVersionPick } from './Versions.tsx'

export const useSkillHealth = (key?: string) =>
  useApi<HealthDetail>(key ? `/skills/health/skill?key=${encodeURIComponent(key)}` : undefined)

/** The radar and its six axes, each with its reason and where the pending change takes it. */
export function ScoresSection({ d }: { d?: HealthDetail }) {
  return (
    <section className="card">
      <SectionLabel end={<ScoresKey d={d} />}>Health</SectionLabel>
      <Scores d={d} />
    </section>
  )
}

/**
 * The skill's page body : its sections in three columns (see the file's head). `health`: a check reads
 * this skill (an organization's has no health: its usage and the model's suggestions, `improve`, alone). `yours`: it is
 * judged and changed; someone else's has its usage, its versions and a fork, no score, finding or Analyse.
 */
export function SkillColumns({
  d,
  health,
  yours = true,
  removed,
  usage,
  improve,
  versions = 1,
  findings = 0,
}: {
  d?: HealthDetail
  health: boolean
  yours?: boolean
  /** how many versions the list says it has: their room is kept while the page loads */
  versions?: number
  /** how many findings the list says it has: their room too */
  findings?: number
  removed?: boolean
  usage: ReactNode
  improve?: ReactNode
}) {
  const v = useVersionPick(d)
  return (
    <div className="sk-cols" data-loading={d ? undefined : ''}>
      <div className="sk-col" data-col="info">
        {health && yours && <ScoresSection d={d} />}
        {usage}
        {health && yours && <MoneySection d={d} />}
      </div>
      <div className="sk-col" data-col="main">
        {health && <ChangeSection d={d} yours={yours} removed={removed} />}
        {improve}
        {health && d && <CompareSection d={d} pick={v.pick} />}
      </div>
      {health && (
        <div className="sk-col" data-col="rail">
          <section className="card" data-late="rail">
            <SectionLabel count={d?.versions?.length}>Versions</SectionLabel>
            {/* its room is the timeline's own shape for the versions the list counted: the answer lands on it */}
            <Slot state={d ? 'ready' : 'loading'} loading={<TimelineRoom versions={versions} />}>
              {d && <Timeline d={d} pick={v.pick} onPick={v.on} />}
            </Slot>
          </section>
          {yours && (
            <section className="card" data-late="">
              <SectionLabel count={d?.findings?.length}>Findings</SectionLabel>
              <Slot state={d ? 'ready' : 'loading'} loading={<FindingsRoom n={findings} />}>
                {d && <FindingRows d={d} />}
              </Slot>
            </section>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * What to decide: Analyse in the header (always there, on the skill as it reads now), then the change waiting (its
 * actions, then its plan, its levers or its edits), or why there is none.
 */
function ChangeSection({ d, yours, removed }: { d?: HealthDetail; yours: boolean; removed?: boolean }) {
  const p = d?.proposal
  const reviewable = !!p && p.status === 'pending' && !p.stale && p.hunks.some((h) => h.tag !== 'keep')
  return (
    <Stack as="section" gap={2} className="card" data-late={d ? undefined : 'main'} data-sk-change="">
      <SectionLabel end={yours && <AnalyseButton d={d} />}>Change</SectionLabel>
      {/* (only the state shown takes room: a change may be one line or a whole review, and views.css draws this part
          when it is read wherever something stands under it) */}
      <Slot hold={false} state={d ? 'ready' : 'loading'} rows={3} size="sm">
        {d && (
          <Stack gap={2}>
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
            ) : null}
          </Stack>
        )}
      </Slot>
    </Stack>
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
