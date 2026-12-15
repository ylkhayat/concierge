import { useLayoutEffect, useState } from 'react'
import { arrangementOf, type Arrangement } from './route.ts'

/**
 * Which of the three arrangements fits, from the width of the app's own root (a container's question, not the
 * screen's: the app in a narrow window or a split view arranges itself for the room it has). Read before the first
 * paint and again whenever the root's width changes; a resize is answered in the frame it happens in.
 */
export function useArrangement(root: HTMLElement | null): Arrangement {
  // before the root is there: the window's width in layout pixels (the page may be zoomed, main.tsx)
  const [arr, setArr] = useState<Arrangement>(() =>
    arrangementOf(innerWidth / (Number(document.documentElement.style.zoom) || 1)),
  )
  useLayoutEffect(() => {
    if (!root) return
    const read = () =>
      setArr((was) => {
        const now = arrangementOf(root.clientWidth)
        return now === was ? was : now
      })
    read()
    const o = new ResizeObserver(read)
    o.observe(root)
    return () => o.disconnect()
  }, [root])
  return arr
}

/** Whether a media query holds, kept as it changes. */
export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => matchMedia(query).matches)
  useLayoutEffect(() => {
    const m = matchMedia(query),
      f = () => setOn(m.matches)
    f()
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [query])
  return on
}
