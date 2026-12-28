// A list that holds still while you read it. The live list may add rows, drop them or change their order at any
// moment; what is on screen keeps its order until you say so (the pill) or look away for two seconds (hold.ts).
// Shared by the Inbox and Work, so the two lists hold the same way.
import { useEffect, useMemo, useRef, useState } from 'react'
import { hold, pillOf, type Held, type Keyed } from './hold.ts'

const LOOK_AWAY = 2000 // ms the list is left alone before what waited out is let in

/** `wait`: how long it is left alone before what waits out is let in (longer while it says something you can undo). */
export function useHeldList<T extends Keyed & { section?: string }>(
  live: T[] | undefined,
  of: string,
  wait = LOOK_AWAY,
) {
  // what is on screen, in the order it was last let in; the first answer is shown as it comes, and so is another list
  // (a different repository, filter or tab: a different list, not this one changing)
  const [shown, setShown] = useState<{ of: string; rows: T[] }>()
  if (live && (!shown || shown.of !== of)) setShown({ of, rows: live })
  const held = useMemo<Held<T>>(() => {
    const h = hold(shown?.rows ?? [], live ?? [])
    // a row keeps the heading it was shown under until the list is let in: moved headings are a change like any other
    const was = new Map((shown?.rows ?? []).map((r) => [r.key, r.section]))
    let sections = false
    const rows = h.rows.map((r) => {
      const s = was.get(r.key)
      if (s !== r.section && !('gone' in r && r.gone)) {
        sections = true
        return { ...r, section: s }
      }
      return r
    })
    return sections ? { ...h, rows, moved: true, pending: true } : h
  }, [shown, live])
  const latest = useRef(live)
  latest.current = live
  const letIn = () => {
    if (latest.current) setShown({ of, rows: latest.current })
  }
  // reading: the pointer is over the list or the keyboard is in it
  const [over, setOver] = useState(false),
    [within, setWithin] = useState(false)
  const reading = over || within
  useEffect(() => {
    if (!held.pending || reading) return
    const t = setTimeout(letIn, wait)
    return () => clearTimeout(t)
  }, [held.pending, reading, wait]) // eslint-disable-line react-hooks/exhaustive-deps
  return {
    held,
    pill: pillOf(held),
    letIn,
    bind: {
      onPointerEnter: () => setOver(true),
      onPointerLeave: () => setOver(false), // (the keyboard only: a click leaves its focus on the row, and that must not hold the list for good)
      onFocus: (e: React.FocusEvent<HTMLElement>) => {
        if ((e.target as HTMLElement).matches?.(':focus-visible')) setWithin(true)
      },
      onBlur: (e: React.FocusEvent<HTMLElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setWithin(false)
      },
    },
  }
}
