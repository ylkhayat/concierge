// The row of the Inbox you are on, for the parts beside the list: the pane that says what its button will do reads the
// row from here, and the shell hands the page's keys to whoever has the list (keys: true when one was taken).
import { useHeldRows, usePublishHeld } from './heldStore.ts'
import type { Item } from './waiting.ts'

const NAME = 'inbox:row'
/** The row you are on; none when nothing is listed; undefined while the list reads. */
export const useCurrent = (): { item?: Item } | undefined => {
  const rows = useHeldRows<Item>(NAME)
  return rows && { item: rows[0] }
}
export const useSayCurrent = (rows: readonly Item[] | undefined) => usePublishHeld(NAME, rows)

export const keys: { on?: (e: KeyboardEvent) => boolean } = {}
