// Settings → Skills, Advanced: what Analyse may spend a month on its own (server/skillAuto.ts), and what it spent so far.
import { Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useApi } from '../../query.ts'
import { Group, input, Row } from '../../ui/settings.tsx'
import type { Ready } from '../../../server/skillAuto.ts'
import type { SkillNews } from '../../../server/skillNews.ts'

export type ReadyView = { plans: Ready[]; news: SkillNews[]; budget: { usd: number; spentUsd: number } }

export function AutoBudget({ saveConfig }: { saveConfig: (body: object, msg: string) => Promise<void> | void }) {
  const q = useApi<ReadyView>('/skills/ready')
  const b = q.data?.budget
  const [v, setV] = useState('')
  useEffect(() => {
    if (b) setV(String(b.usd))
  }, [b?.usd]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Group
      {...{ title: 'Analyse on its own' }}
      hint="Your costliest skills, analysed once a version. You approve each PR."
    >
      <Row
        icon={Sparkles}
        {...{ title: 'A month' }}
        hint={<span className="nums">{b ? `$${b.spentUsd.toFixed(2)} spent this month` : ' '}</span>}
      >
        <label className={`flex w-28 items-center gap-1 ${input}`}>
          <span className="text-fg-3">$</span>
          <input
            inputMode="decimal"
            aria-label="Analysis budget a month"
            value={v}
            onChange={(e) => setV(e.target.value)}
            onBlur={() => {
              const n = Number(v)
              if (b && v.trim() !== '' && Number.isFinite(n) && n >= 0 && n !== b.usd)
                void Promise.resolve(
                  saveConfig(
                    { skillAutoBudgetUsd: n },
                    n ? `Analyse may spend $${n} a month on its own` : 'Analyse runs only when you press it',
                  ),
                ).then(() => q.refetch())
            }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            className="w-full bg-transparent tabular-nums outline-none"
          />
        </label>
      </Row>
    </Group>
  )
}
