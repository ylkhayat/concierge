// What a held list shows right now, for the parts beside it that must say the same (the home pane reads the list that is
// on screen, not the live one: while the "2 new" pill waits, the pane and the list never disagree). A list publishes the
// rows it draws; a reader takes them. One value per list name.
import { useEffect, useSyncExternalStore } from 'react'

const rows = new Map<string, readonly unknown[] | undefined>()
const heard = new Set<() => void>()
const hear = (f: () => void) => {
  heard.add(f)
  return () => void heard.delete(f)
}

/** Called by the list with the rows it draws (undefined while it is still reading). Gone when the list is. */
export function usePublishHeld<T>(name: string, held: readonly T[] | undefined) {
  useEffect(() => {
    if (rows.get(name) !== held) {
      rows.set(name, held)
      heard.forEach((f) => f())
    }
  }, [name, held])
  useEffect(
    () => () => {
      rows.delete(name)
      heard.forEach((f) => f())
    },
    [name],
  )
}

/** The rows the list of that name draws now; undefined until it has read, or when it is not on screen. */
export const useHeldRows = <T>(name: string) =>
  useSyncExternalStore(hear, () => rows.get(name)) as readonly T[] | undefined
