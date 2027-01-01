// What the meter over You says: the account your agents run on now, how much of its session is used, and what today
// cost; then the other accounts, with what is left of each. The facts are the server's (server/app/core.ts accountNow,
// seats, spentToday); here they become words. Pure.
import type { Health } from '../../../server/app/core.ts'
import type { Kind } from '../work/modelPick.ts'
import { at, live, NEAR, nearest, pct, seatSays, until, type Window } from '../../accountWords.ts'
import type { Tone } from '../../design/tone.ts'

type Facts = Pick<Health, 'now' | 'spentToday'> &
  Partial<Pick<Health, 'accounts'>> & { settings: Pick<Health['settings'], 'dailyBudgetUsd'> }
type Line = { id: 'session' | 'week' | 'today' | 'stand-in'; label: string; hint: string }
export type AccountMeter = {
  account: string
  /** 0 to 1 of the window shown: the session, or the week when that one is nearer its end and nearly used up.
   *  None: the account has no plan window, or nothing has run since it started over */
  used?: number
  /** the number beside the bar: "62%", "wk 91%", "–" */
  share: string
  /** what today cost, without cents from $10 up (the rail is narrow) */
  spent: string
  /** the bar's: how near the window's end is */
  tone: Tone
  /** the dollars': how near the day's budget is */
  spentTone: Tone
  /** all of it in a sentence: the tip, and what a screen reader says */
  says: string
  /** what its menu lists */
  lines: Line[]
  /** your other accounts: how much of each is used, or why it can't work now */
  others: { id: string; label: string; kind: Kind; hint: string }[]
}

const money = (usd: number) => `$${usd.toFixed(2)}`
const toneOf = (share: number): Tone => (share >= 0.95 ? 'fail' : share >= NEAR ? 'wait' : 'accent')

export function accountMeter(h: Facts, now = Date.now()): AccountMeter {
  const { now: a, spentToday, settings } = h
  const near = nearest(a.windows, now),
    shown = near?.w,
    week = near?.week
  const budget = settings.dailyBudgetUsd
  const window = (known?: Window) => {
    const w = live(known, now),
      ms = (w?.resetsAt ?? 0) * 1000
    return w ? `${pct(w.used)} used, restarts ${at(ms, now)} (in ${until(ms, now)})` : 'Restarted, not used since'
  }
  const today = `${money(spentToday)}${budget != null ? ` of ${money(budget)}` : ''}`
  const lines: Line[] = [
    ...(a.standingInFor
      ? [{ id: 'stand-in' as const, label: `In for ${a.standingInFor}`, hint: a.why ?? 'It can’t take work now' }]
      : []),
    ...(a.windows
      ? [
          { id: 'session' as const, label: 'Session', hint: window(a.windows.five) },
          { id: 'week' as const, label: 'Week', hint: window(a.windows.seven) },
        ]
      : []),
    { id: 'today', label: 'Today', hint: `${today}, at API prices` },
  ]
  return {
    account: a.label,
    used: shown?.used,
    share: shown ? `${week ? 'wk ' : ''}${pct(shown.used)}` : '–',
    spent: spentToday >= 10 ? `$${Math.round(spentToday)}` : money(spentToday),
    tone: toneOf(shown?.used ?? 0),
    spentTone: budget ? toneOf(spentToday / budget) : 'accent',
    says: [
      `Agents run on ${a.label}`,
      shown && `${week ? 'week' : 'session'} ${pct(shown.used)} used, restarts ${at(shown.resetsAt * 1000, now)}`,
      `${today} today`,
    ]
      .filter(Boolean)
      .join(' · '),
    lines,
    others: (h.accounts ?? [])
      .filter((x) => x.id !== a.id)
      .map((x) => ({
        id: x.id,
        label: x.label,
        kind: x.kind,
        hint: seatSays(x, now) ?? 'ready, has no session limit',
      })),
  }
}
