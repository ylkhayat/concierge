// The whole-window layer Settings and Onboarding draw on: a modal in the way the kit's Dialog is (the page behind it is
// inert, so the keyboard and a screen reader stay inside; the focus starts on it and goes back to where it was; it says
// aria-modal), but as a window-sized layer, which the kit's Dialog (a card in the middle, 46rem at most) is not. It is
// drawn into <body> so the rest of the app, the <div id="root">, can be made inert without making this inert too.
import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** `label` names it for a screen reader. Whatever else is in <body> is inert while it is up. */
export function Shell({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null
    const me = box.current
    const set = [...document.body.children].filter(
      (e) => e instanceof HTMLElement && !e.contains(me) && !e.inert && e.tagName !== 'SCRIPT',
    ) as HTMLElement[]
    for (const e of set) e.inert = true
    if (!me?.contains(document.activeElement)) me?.focus({ preventScroll: true })
    return () => {
      for (const e of set) e.inert = false
      if (was?.isConnected) was.focus({ preventScroll: true })
    }
  }, [])
  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      tabIndex={-1}
      className={`outline-none ${className ?? ''}`}
    >
      {children}
    </div>,
    document.body,
  )
}
