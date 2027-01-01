// Over You, on the rail and the sidebar: the account your agents run on, how much of its session is used, what today
// cost (accountMeter.ts). Its place is kept before the first numbers are in. Pressed, it lists the session and the week
// with when each restarts, the day, and your other accounts with what is left of them; each opens its page in Settings.
import { CalendarDays, CircleDollarSign, Timer, UserRoundX } from 'lucide-react'
import { PROVIDER } from '../../design/Brand.tsx'
import { Menu } from '../../design/Menu.tsx'
import { Meter } from '../../design/Meter.tsx'
import { TONE } from '../../design/tone.ts'
import { useHealthOf } from '../../live.ts'
import { accountMeter } from './accountMeter.ts'

const LINE = { session: Timer, week: CalendarDays, today: CircleDollarSign, 'stand-in': UserRoundX }

/** None until the server said it (an older server never does). */
export const useAccountMeter = () => useHealthOf((h) => (h.now ? accountMeter(h) : undefined))

export function AccountMeter({ side, open }: { side: boolean; open: (page: 'accounts' | 'spend') => void }) {
  const m = useAccountMeter()
  if (!m) return <div aria-hidden className="account-meter" />
  return (
    <Menu
      variant="ghost"
      label={m.says}
      tip={m.says}
      tipSide={side ? 'top' : 'right'}
      side={side ? 'top' : 'right'}
      align="end"
      items={[
        { heading: `Agents run on ${m.account}` },
        ...m.lines.map((l) => ({
          id: l.id,
          label: l.label,
          hint: l.hint,
          icon: LINE[l.id],
          onSelect: () => open(l.id === 'today' ? 'spend' : 'accounts'),
        })),
        ...(m.others.length ? [{ heading: 'Your other accounts' }] : []),
        ...m.others.map((o) => ({
          ...o,
          id: `account:${o.id}`,
          icon: PROVIDER[o.kind],
          onSelect: () => open('accounts'),
        })),
      ]}
      className="nav-item account-meter"
    >
      <span className="nav-name">{m.account}</span>
      <span data-spent className={m.spentTone === 'accent' ? '' : TONE[m.spentTone].text}>
        {m.spent}
      </span>
      <Meter label="Used" value={m.used ?? 0} max={1} tone={m.tone} size="sm" />
      <span data-share>{m.share}</span>
    </Menu>
  )
}
