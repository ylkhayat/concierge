// Putting a row of the Inbox away, the parts without a page (away.test.ts): what snooze offers, and the line a row leaves.
import { addDays, format, nextMonday, set } from 'date-fns'

export type Choice = { id: 'change' | 'tomorrow' | 'monday'; label: string; until?: string }
/** What snooze offers: until it changes first, the usual one; then tomorrow and Monday at nine (one line where they
 *  are the same day). */
export function snoozeChoices(now: Date): Choice[] {
  const nine = (d: Date) => set(d, { hours: 9, minutes: 0, seconds: 0, milliseconds: 0 })
  const tomorrow = nine(addDays(now, 1)),
    monday = nine(nextMonday(now))
  return [
    { id: 'change', label: 'Until it changes' },
    { id: 'tomorrow', label: 'Until tomorrow, 9:00', until: tomorrow.toISOString() },
    ...(monday.getTime() === tomorrow.getTime()
      ? []
      : [{ id: 'monday' as const, label: 'Until Monday, 9:00', until: monday.toISOString() }]),
  ]
}
/** Until when, on the line of a snoozed row: "until it changes", "until Mon 9:00". */
export const untilSays = (until?: string) =>
  until ? `until ${format(new Date(until), 'EEE H:mm')}` : 'until it changes'

/** The line a row left: what it says, and when the server had it (none: it is on its way). */
export type Left = { says: string; title: string; ref: string; done?: number }
const GRACE = 3000 // ms the live list may take to say what the answer said already
/** Whether its line stands for a row: from the press until the list itself knows, and after that while it is away. */
export const isLeft = (l: Left | undefined, live: boolean, now: number) =>
  !!l && (!live || !l.done || now - l.done < GRACE)
