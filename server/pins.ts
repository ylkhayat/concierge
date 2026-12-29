// Bookmarks: PRs and tickets you want to keep an eye on. They lead their list while they're still open. By key:
// "pr:<id>", "ticket:<id>".
import { save, state } from './store.ts'

export const pins = (): Record<string, string> => (state.pinned ??= {})
export const isPinned = (key: string) => key in pins()

export function pin(key: string, on: boolean) {
  if (on) pins()[key] ??= ''
  else delete pins()[key]
  save('pinned')
}
/** The ones that are over lose their bookmark. One nothing is known of keeps it: a list that failed to load must not
 *  end every bookmark. */
export function endPins(over: (key: string) => boolean) {
  const gone = Object.keys(pins()).filter(over)
  for (const key of gone) delete pins()[key]
  if (gone.length) save('pinned')
}
