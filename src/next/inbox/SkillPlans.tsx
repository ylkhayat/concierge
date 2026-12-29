// The Inbox's line per skill whose plan is ready (server/skillAuto.ts readyPlans): what it saves a month, or the points
// it adds, opening the skill's plan, with Open PR on the line (the same confirm as the skill's page). It goes once the
// PR opens, the plan is skipped or the skill moves on: the server stops listing it. Before them, what happened to your
// skills by itself (server/skillNews.ts): one held until you allow it, one you picked that is gone.
import { ShieldAlert, Sparkles } from 'lucide-react'
import { ActBtn } from '../../design/Btn.tsx'
import { Button } from '../../design/Button.tsx'
import { Confirm } from '../../design/Confirm.tsx'
import { useBasic } from '../../level.ts'
import { api } from '../../lib.ts'
import { refresh, useApi } from '../../query.ts'
import { SectionLabel, WorkRow } from '../kit/Row.tsx'
import { openSkill } from '../../components/skillHealth/openSkill.ts'
import type { ReadyView } from '../../components/skillHealth/AutoBudget.tsx'
import { toLevel } from '../kit/LevelSwitch.tsx'
import { plainClick } from './Rows.tsx'

/** The ready plans and the news; undefined while reading (an error reads as none, so the inbox never waits on it). */
export function useSkillLines(): ReadyView | undefined {
  const q = useApi<ReadyView>('/skills/ready')
  // (a machine that follows one still on the version before gets an answer with no news)
  return q.data ? { ...NONE, ...q.data } : q.error ? NONE : undefined
}
const NONE: ReadyView = { plans: [], news: [], budget: { usd: 0, spentUsd: 0 } }

const usd = (x: number) => (x >= 10 ? `$${Math.round(x)}` : `$${x.toFixed(1).replace(/\.0$/, '')}`)
export const readyWords = (r: Pick<ReadyView['plans'][number], 'name' | 'monthlyUsd' | 'points' | 'edits'>) =>
  `${r.name}: ${r.monthlyUsd >= 0.5 ? `−${usd(r.monthlyUsd)}/month` : r.points > 0 ? `+${r.points} points` : `${r.edits} edit${r.edits === 1 ? '' : 's'}`} ready`

export function SkillPlans({ plans, news }: ReadyView) {
  const basic = useBasic() // the Skills page is Advanced's: in Basic the line only offers its PR
  if (!plans.length && !news.length) return null
  // (the Skills page is Advanced's: from Basic that level first, as Setup does for Machines)
  const see = async (name: string) => {
    if (basic) await toLevel('advanced')
    openSkill.want(name)
  }
  return (
    <section>
      <SectionLabel className="lsection">Skills</SectionLabel>
      <ul>
        {news.map((n) => (
          <li key={n.id}>
            <WorkRow
              lead={
                n.skill ? (
                  <ShieldAlert className="size-3.5 text-wait-text" />
                ) : (
                  <Sparkles className="size-3.5 text-fg-4" />
                )
              }
              name={n.title}
              from={n.text}
              link={{ onClick: n.skill ? plainClick(() => void see(n.skill!)) : undefined }}
              act={
                n.skill ? (
                  <Button variant="ghost" size="sm" onClick={() => void see(n.skill!)}>
                    Look at it
                  </Button>
                ) : (
                  <ActBtn
                    variant="ghost"
                    size="sm"
                    run={() => api('/skills/news/read', { id: n.id }).then(() => refresh('/skills/ready'))}
                  >
                    Got it
                  </ActBtn>
                )
              }
            />
          </li>
        ))}
        {plans.map((r) => (
          <li key={r.key}>
            <WorkRow
              lead={<Sparkles className="size-3.5 text-fg-4" />}
              id="Plan"
              name={readyWords(r)}
              from={`${r.edits} edit${r.edits === 1 ? '' : 's'}`}
              link={{
                href: basic ? undefined : '/skills',
                onClick: basic ? undefined : plainClick(() => openSkill.want(r.name)),
              }}
              act={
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
              }
            />
          </li>
        ))}
      </ul>
    </section>
  )
}
