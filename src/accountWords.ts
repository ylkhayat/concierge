// How much of an account is used, in words: its session (five hours) and its week, and when each starts over. The meter
// on the rail and the account picker of the chat box both say it with these. Pure (accountWords.test.ts).
export type Window = { used: number; resetsAt: number } // 0 to 1; epoch seconds
export type Windows = { five?: Window; seven?: Window }

export const NEAR = 0.8 // from here a window is said in its warning tone
/** A window that has not started over since it was reported: after that its number says nothing any more. */
export const live = (w: Window | undefined, now: number) => (w && w.resetsAt * 1000 > now ? w : undefined)
export const pct = (used: number) => `${Math.round(used * 100)}%`
/** "14:20", or "Mon 09:00" when that is a day away or more. */
export const at = (ms: number, now: number) =>
  new Date(ms).toLocaleString('en-GB', {
    ...(ms - now >= 86_400_000 && { weekday: 'short' }),
    hour: '2-digit',
    minute: '2-digit',
  })
/** "2 h 10 min", "3 days": how long until then. */
export function until(ms: number, now: number) {
  const min = Math.max(1, Math.round((ms - now) / 60_000)),
    h = Math.floor(min / 60)
  if (h >= 48) return `${Math.round(h / 24)} days`
  return [h && `${h} h`, min % 60 && `${min % 60} min`].filter(Boolean).join(' ')
}
/** The window to say of an account: its session, or its week once that is the one about to stop the work. */
export function nearest(w: Windows | undefined, now: number): { week: boolean; w: Window } | undefined {
  const five = live(w?.five, now),
    seven = live(w?.seven, now)
  if (seven && seven.used >= NEAR && seven.used > (five?.used ?? 0)) return { week: true, w: seven }
  return five && { week: false, w: five }
}

type Seat = { usable: boolean; why?: string; until?: number; windows?: Windows }
/** One account in a few words: why it can't work and until when, else what is used of it. None: nothing is known. */
export function seatSays(a: Seat, now = Date.now()): string | undefined {
  if (!a.usable) return `${a.why ?? 'can’t run now'}${a.until ? `, until ${at(a.until, now)}` : ''}`
  const n = nearest(a.windows, now)
  if (n) return `${n.week ? 'week ' : ''}${pct(n.w.used)} used, restarts ${at(n.w.resetsAt * 1000, now)}`
  return a.windows && 'session restarted, not used since'
}
