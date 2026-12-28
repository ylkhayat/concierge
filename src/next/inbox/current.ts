// The row of the Inbox you are on, for the parts beside the list: the pane that says what its button will do reads the
// row from here, and the shell hands the page's keys to whoever has the list (keys: true when one was taken).
import { useHeldRows, usePublishHeld } from './heldStore.ts'
import type { Item } from './waiting.ts'

const NAME = 'inbox:row'
/** What the pane beside the list shows: the row you are on; or, on none, what is likely to need you next (`soon`: why). */
export type Current = Item & { soon?: string }
/** What the pane shows; no item when there is neither; undefined while the list reads. */
export const useCurrent = (): { item?: Current } | undefined => {
  const rows = useHeldRows<Current>(NAME)
  return rows && { item: rows[0] }
}
export const useSayCurrent = (rows: readonly Current[] | undefined) => usePublishHeld(NAME, rows)

export const keys: { on?: (e: KeyboardEvent) => boolean } = {}
