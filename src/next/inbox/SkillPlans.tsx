// The Inbox's line per skill whose plan is ready (server/skillAuto.ts readyPlans): what it saves a month, or the points
// it adds, opening the skill's plan, with Open PR on the line (the same confirm as the skill's page). It goes once the
// PR opens, the plan is skipped or the skill moves on: the server stops listing it.
import { Sparkles } from 'lucide-react'
import { Confirm } from '../../design/Confirm.tsx'
import { useBasic } from '../../level.ts'
import { api } from '../../lib.ts'
import { refresh, useApi } from '../../query.ts'
import { SectionLabel } from '../kit/Row.tsx'
import { openSkill } from '../../components/skillHealth/openSkill.ts'
import type { ReadyView } from '../../components/skillHealth/AutoBudget.tsx'
import type { Ready } from '../../../server/skillAuto.ts'
import { plainClick } from './Rows.tsx'

/** The ready plans; undefined while reading (an error reads as none, so the inbox never waits on it). */
export function useReadyPlans(): Ready[] | undefined {
  const q = useApi<ReadyView>('/skills/ready')
  return q.data?.plans ?? (q.error ? [] : undefined)
}

const usd = (x: number) => (x >= 10 ? `$${Math.round(x)}` : `$${x.toFixed(1).replace(/\.0$/, '')}`)
export const readyWords = (r: Pick<Ready, 'name' | 'monthlyUsd' | 'points' | 'edits'>) =>
  `${r.name}: ${r.monthlyUsd >= 0.5 ? `−${usd(r.monthlyUsd)}/month` : r.points > 0 ? `+${r.points} points` : `${r.edits} edit${r.edits === 1 ? '' : 's'}`} ready`

export function SkillPlans({ plans }: { plans: Ready[] }) {
  const basic = useBasic() // the Skills page is Advanced's: in Basic the line only offers its PR
  if (!plans.length) return null
  return (
    <section>
      <SectionLabel className="lsection">Skills</SectionLabel>
      <ul>
        {plans.map((r) => (
          <li key={r.key} className="relative">
            <a
              href={basic ? undefined : '/skills'}
              onClick={basic ? undefined : plainClick(() => openSkill.want(r.name))}
              className="lrow"
              style={{ paddingRight: 96 }} // Open PR sits there, over the row's end
            >
              <span aria-hidden className="lrow-lead">
                <span className="lrow-dot bg-fg-4" />
              </span>
              <span className="lrow-title">{readyWords(r)}</span>
              <span className="lrow-meta">
                <Sparkles aria-hidden className="lrow-kind" />
                <span className="lrow-ref">plan</span>
                <span className="lrow-why">
                  {r.edits} edit{r.edits === 1 ? '' : 's'}
                </span>
              </span>
            </a>
            <span className="absolute top-1/2 right-pane-pad -translate-y-1/2">
              <Confirm
                variant="ghost"
                size="sm"
                confirm="Open PR?"
                detail="One commit, opened as a pull request"
                run={() =>
                  api('/skills/health/approve', { key: r.key, how: 'pr', confirm: true }).then(
                    (x: { error?: string }) => {
                      if (x?.error) throw new Error(x.error)
                      refresh('/skills/ready')
                    },
                  )
                }
              >
                Open PR
              </Confirm>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
