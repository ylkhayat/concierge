// An entrance plays once per thing, not once per mount: a turn of the chat faded in again every time its list was
// rebuilt (a tab switched, a filter, a live update that remounted it), so the page kept "arriving". The ids seen are
// kept for the life of the page.
import { useRef } from 'react'

const seen = new Set<string>()
/** True on the first render of the first component to show `id`, false ever after (also for a later mount). */
export function useOnce(id: string | undefined): boolean {
  const first = useRef<boolean>(undefined)
  if (first.current === undefined) {
    first.current = !!id && !seen.has(id)
    if (id) seen.add(id)
  }
  return first.current
}
