// What a control says about itself when you point at it or reach it with the keyboard: a short line (Tip) or a laid-out
// card (HoverCard). One mechanism for both, and the only one: a popover in the top layer, placed beside its control
// (pop.ts), shown after a short rest of the pointer or at once on keyboard focus, gone on leave, blur, Escape or a
// press. A screen reader hears it as the control's description.
//
// When `title=` is still right: only to say in full a line that is cut short (truncate), in the same words. Anything
// else (what an icon does, why a button is off, a shortcut, a detail) is a Tip: a title never shows on focus or on a
// touch screen, and its delay and look are the browser's.
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Kbd, nextOn } from './Kbd.tsx'
import { addHint } from './hints.ts'
import { hide, showAt, type Place } from './pop.ts'

const REST = 550 // ms the pointer must lie still on the control before it shows (a pointer passing over shows nothing); the keyboard doesn't wait
const LEAVE = 120 // ms to cross from the control onto a card you can point into

const CHAIN = 300 // ms after one tip closes in which the next control's tip shows at once, with no rest and no entrance

let shown: ((fast?: boolean) => void) | undefined // one at a time: opening one closes the other
let lastClosed = 0
// in the new design, moving on from one tip to the next shows the next at once
// (it only spares the entrance now: a tip always waits for the pointer to rest, or a sweep over a toolbar lit every one)
const chaining = () => nextOn() && (!!shown || performance.now() - lastClosed < CHAIN)
// a menu or popover that just closed hands the focus back to its button: that is not a reason to describe the button
let popClosed = 0
if (typeof document !== 'undefined') {
  document.addEventListener(
    'toggle',
    (e) => {
      const t = e.target as HTMLElement
      if (
        (e as ToggleEvent).newState === 'closed' &&
        !t.classList?.contains('tip') &&
        !t.classList?.contains('hover-card')
      )
        popClosed = performance.now()
    },
    true,
  )
  // a tip never rides along with a scroll
  const away = () => shown?.(true)
  addEventListener('wheel', away, { passive: true, capture: true })
  addEventListener('scroll', away, { passive: true, capture: true })
}

type Props = Place & {
  children: ReactNode
  /** a box of its own that takes the keyboard's focus, for what isn't a control (a word, an icon, a badge). Without
   *  it the wrapper has no box at all and the child, a control, is what is pointed at and focused. */
  focusable?: boolean
  className?: string
  /** it names the control (an icon-only button's label) rather than describing it: not read twice */
  labels?: boolean
  off?: boolean
  /** its shortcut (src/shortcuts.ts strings: "g 1", "mod+k", "["): the chips in the tip, and the badge while ⌘ / Ctrl is held */
  keys?: string
}

function Hover({
  children,
  content,
  look,
  role = 'tooltip',
  side = 'top',
  align = 'center',
  focusable,
  className = '',
  labels,
  off,
  into,
  keys,
}: Props & { content: ReactNode; look: string; role?: 'tooltip' | 'note'; into?: boolean }) {
  const id = 'tip' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const wrap = useRef<HTMLSpanElement>(null),
    pop = useRef<HTMLSpanElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const none = content === undefined || content === null || content === '' || content === false
  const anchor = () => (focusable ? wrap.current : (wrap.current?.firstElementChild as HTMLElement | null))
  const close = (fast?: boolean) => {
    clearTimeout(timer.current)
    const p = pop.current
    if (p?.matches(':popover-open')) {
      if (fast === true) p.setAttribute('data-instant', '')
      else p.removeAttribute('data-instant')
      lastClosed = performance.now()
    }
    hide(p)
    if (shown === close) shown = undefined
  }
  const open = () => {
    clearTimeout(timer.current)
    const a = anchor()
    if (!a || !pop.current || off) return
    // inside a menu or a popover the rows speak for themselves: only an icon's name (labels) or its keys still show
    // its own menu or list is open: the list is the answer
    if (a.getAttribute('aria-expanded') === 'true' || a.querySelector('[aria-expanded="true"]')) return
    if (!labels && !keys && a.closest('[popover]:not(.tip):not(.hover-card), dialog')?.matches(':popover-open, [open]'))
      return
    const chained = chaining()
    if (shown && shown !== close) shown(true)
    shown = close
    // passing from one tip to the next: no entrance (it would flash); a first one fades in from its side
    if (chained) pop.current.setAttribute('data-instant', '')
    else pop.current.removeAttribute('data-instant')
    showAt(pop.current, a, { side, align })
  }
  useEffect(() => {
    const a = anchor()
    return keys && a && !off ? addHint(a, keys) : undefined
  }, [keys, off]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const a = anchor()
    if (a && !labels && !off && !none) a.setAttribute('aria-describedby', id)
    return () => {
      a?.removeAttribute('aria-describedby')
      close()
    }
  }, [id, labels, off, none]) // eslint-disable-line react-hooks/exhaustive-deps
  if (none && !keys) return <>{children}</>
  return (
    <span
      ref={wrap}
      tabIndex={focusable ? 0 : undefined}
      className={focusable ? `inline-flex max-w-full min-w-0 cursor-default rounded-chip ${className}` : 'contents'}
      onPointerEnter={(e) => {
        if (e.pointerType !== 'touch') {
          clearTimeout(timer.current)
          timer.current = setTimeout(open, pop.current?.matches(':popover-open') ? 0 : REST)
        }
      }}
      onPointerMove={(e) => {
        // resting, not passing: each move starts the wait again until the tip is up
        if (e.pointerType === 'touch' || pop.current?.matches(':popover-open')) return
        clearTimeout(timer.current)
        timer.current = setTimeout(open, REST)
      }}
      onPointerLeave={() => {
        clearTimeout(timer.current)
        if (into) timer.current = setTimeout(close, LEAVE)
        else close()
      }}
      onPointerDown={(e) => {
        if (!pop.current?.contains(e.target as Node)) close()
      }}
      onFocus={(e) => {
        if ((e.target as HTMLElement).matches(':focus-visible') && performance.now() - popClosed > 400) open()
      }}
      onBlur={() => close()}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && pop.current?.matches(':popover-open')) {
          e.stopPropagation()
          close()
        }
      }}
    >
      {children}
      {!none && (
        <span
          ref={pop}
          id={id}
          popover="manual"
          role={role}
          data-side={side}
          data-noshift
          className={`pop ${look} ${into ? '' : 'pointer-events-none'}`}
        >
          {content}
        </span>
      )}
    </span>
  )
}

/** A short line about a control: what an icon does, why it is off, its shortcut (`keys`). */
export function Tip({ text, keys, ...rest }: Props & { text?: ReactNode }) {
  // the new design: the words at the left, the keys as chips at the right; the old one keeps its inline text
  const content = !text ? undefined : nextOn() ? (
    <span className="tip-row">
      <span className="tip-text">{text}</span>
      {keys && <Kbd keys={keys} />}
    </span>
  ) : (
    <>
      {text}
      {keys && <kbd className="ml-1.5 font-sans opacity-70">{keys}</kbd>}
    </>
  )
  return <Hover {...rest} keys={keys} look="tip" content={content} />
}

/** A card of detail about a thing (what happened to a step, who a person is): laid out by the caller, read without a
 *  click. `into`: the pointer can go into it (to select its text); it holds no controls, which belong in a Menu or a
 *  Dialog where the keyboard can reach them. */
export function HoverCard({
  card,
  into = true,
  side = 'bottom',
  align = 'start',
  ...rest
}: Props & { card?: ReactNode; into?: boolean }) {
  return <Hover {...rest} side={side} align={align} into={into} look="hover-card" content={card} />
}
