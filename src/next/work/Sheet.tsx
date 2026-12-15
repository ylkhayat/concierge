// A sheet that hangs from the top of the work page (Explain, the stack, the description): it drops over the slides from
// where the row of slides is, as wide as the page, to just above the page's foot, over a dimmed page. While it is up
// everything else is inert (the keyboard and a screen reader stay in it); the focus goes into it and back to the button
// that opened it. It closes on Esc, on its own key again (`e`, `s`), on a click anywhere outside it and on its close
// button. Not the browser's modal <dialog>: the tour inside it keeps its own keys (Tour.tsx leaves every key to an open
// <dialog>), and the sheet covers the page, not the whole window.
import { KEYS } from '../../shortcuts.ts'
import { X, type LucideIcon } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Button } from '../../design/Button.tsx'
import { isTyping } from '../../lib.ts'

const OUT = 180 // ms it stays drawn while it leaves (work.css: .work-sheet's transition)
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export type SheetKey = { key: string; id: string }

/** `open`: the id of the sheet up (its content is `children`), or none. `keys`: each sheet's key, which opens it from
 *  the page (WorkLayout) and here switches to it or, pressed again, closes it. */
export function HangSheet({
  frame,
  open,
  title,
  icon: Icon,
  keys,
  onOpen,
  onClose,
  children,
}: {
  frame: RefObject<HTMLDivElement | null>
  open?: string
  title: string
  icon?: LucideIcon
  keys: SheetKey[]
  onOpen: (id: string) => void
  onClose: () => void
  children: ReactNode
}) {
  const box = useRef<HTMLElement>(null)
  // what it shows, kept while it leaves; and whether it is down (the frame after it is drawn: so it drops)
  const [kept, setKept] = useState<{ id: string; title: string; icon?: LucideIcon; body: ReactNode }>()
  const [down, setDown] = useState(false)
  if (open && (kept?.id !== open || kept.body !== children || kept.title !== title))
    setKept({ id: open, title, icon: Icon, body: children })
  const was = useRef<string | undefined>(undefined) // the sheet that was up (its button gets the focus back)
  useLayoutEffect(() => {
    if (open) {
      const first = !was.current
      was.current = open
      if (first) {
        place()
        if (reduced()) setDown(true)
        else requestAnimationFrame(() => requestAnimationFrame(() => setDown(true)))
      }
      return
    }
    if (!was.current) return
    const id = was.current
    was.current = undefined
    setDown(false)
    // (after the page is no longer inert: the effect below lets go of it after this one)
    requestAnimationFrame(() => {
      if (!was.current)
        frame.current?.querySelector<HTMLElement>(`[data-sheet-button="${id}"]`)?.focus({ preventScroll: true })
    })
    const t = setTimeout(() => setKept(undefined), reduced() ? 0 : OUT)
    return () => clearTimeout(t)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  // where it hangs from: the row of slides (under the header), whatever the header's height at this width
  const place = () => {
    const f = frame.current,
      row = f?.querySelector<HTMLElement>('.work-switch')
    if (f && row) f.style.setProperty('--sheet-top', `${row.offsetTop}px`)
  }
  useEffect(() => {
    const f = frame.current
    if (!open || !f) return
    const o = new ResizeObserver(place)
    o.observe(f)
    return () => o.disconnect()
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  // everything but the sheet is inert while it is up: the page around it, and the app around the page
  useEffect(() => {
    const me = box.current
    if (!open || !me) return
    const set: HTMLElement[] = []
    for (let el: HTMLElement | null = me; el && el !== document.body; el = el.parentElement) {
      for (const s of el.parentElement?.children ?? [])
        if (
          s !== el &&
          s instanceof HTMLElement &&
          !s.inert &&
          s.tagName !== 'SCRIPT' &&
          !s.classList.contains('work-scrim')
        ) {
          s.inert = true
          set.push(s)
        }
    }
    if (!me.contains(document.activeElement))
      (me.querySelector<HTMLElement>('[data-autofocus]') ?? me).focus({ preventScroll: true })
    return () => {
      for (const s of set) s.inert = false
    }
  }, [open])

  // Esc, its key again, a click outside: it closes. Listened on the document, so the app's own keys (on the window: j, k,
  // Esc that closes the page) never act behind it, and Explain's own Esc (on the window, before everything) still comes first
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
        return
      }
      const k = !isTyping(e) && !e.shiftKey && keys.find((x) => x.key === e.key)
      if (k) {
        e.preventDefault()
        e.stopPropagation()
        if (k.id === open) onClose()
        else onOpen(k.id)
        return
      }
      // the tour's ← and → (and the keys of what has the focus in it) are its own; the page's keys wait
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Tab' && e.key !== '?') e.stopPropagation()
    }
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) onClose()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown, true)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown, true)
    }
  }, [open, keys, onClose, onOpen])

  if (!kept) return null
  const K = kept.icon
  return (
    <>
      <div aria-hidden className="work-scrim" data-down={down ? '' : undefined} />
      <section
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={kept.title}
        tabIndex={-1}
        className="work-sheet"
        data-down={down ? '' : undefined}
        data-sheet={kept.id}
      >
        <div className="work-sheet-head">
          {K && <K aria-hidden className="size-4 shrink-0 text-fg-3" />}
          <h2>{kept.title}</h2>
          <Button
            variant="ghost"
            size="sm"
            icon={X}
            label="Close"
            keys={KEYS.close}
            tipSide="bottom"
            className="ml-auto"
            onClick={onClose}
          />
        </div>
        <div className="work-sheet-body">{kept.body}</div>
      </section>
    </>
  )
}
