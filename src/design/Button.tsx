// The button, with what its click did on it. Four moments, one size: idle; pending (the spinner in the icon's place, or
// over the label, which stays there unseen so the width holds); done (a check, briefly); failed (the reason on one
// line beside it). Given an `act` (src/act.ts) it reads all of that from it and runs it on click.
//
// Which one: `primary` is the one thing to do on a surface (one per view); `quiet` the rest; `outline` a secondary
// action in a row of settings; `ghost` inside dense rows; `bare` has no look at all (a link in a line, a row that
// acts) and keeps the states. `publish` is Publish's alone (PublishButton.tsx). `tone="danger"` for what removes or stops something. Three sizes. With an icon and no
// words it is a square of the same height, and `label` is required: it names the button to a screen reader and shows
// as its tooltip, on hover and on focus. A press shows by colour and nothing shrinks.
//
// Its words stay on one line and the button is never wider than the box it is in: words that do not fit are cut
// with an ellipsis, and the button then says them in full in its tooltip. The icon keeps its size. `wrap` is for the
// rare button that is a block of text and may take more lines (a row that folds a section, a choice with a sentence).
//
// The three sizes are the three control heights (24 / 28 / 32: sm inline and in rows, md in toolbars
// and headers, lg the primary and the chat box). `IconButton` is the icon-only form said shortly. The kit's own parts
// that are buttons (a Chip, a tab, a list row, a segment) wear their recipe through `variant` too (chip, tab, row,
// hit, seg): the look is the recipe's (design/frame.css), the states are this button's.
import { Children, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode, type Ref } from 'react'
import { Check, type LucideIcon } from 'lucide-react'
import { ArmBar, ArmLabel, armedCls } from '../arm.tsx'
import { useAct, type Act } from '../act.ts'
import { GIVES, GIVES_WORDS, isLong, wordsOf } from './layout/give.ts'
import { isHeldEnter } from './confirm.ts'
import { Spinner } from './Spinner.tsx'
import { Swap } from './Swap.tsx'
import { Tip } from './Tip.tsx'
import type { Side } from './pop.ts'

type Common = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  ref?: Ref<HTMLButtonElement>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  act?: Act<any, any>
  busy?: boolean
  done?: boolean
  error?: string
  /** bare: no recipe and no layout, the caller's own (a link in a line of text, a chip that acts, a row of a menu); the states are the same */
  variant: 'primary' | 'quiet' | 'outline' | 'ghost' | 'publish' | 'bare' | Part
  size?: 'sm' | 'md' | 'lg'
  /** danger: it removes or stops something */
  tone?: 'danger'
  iconClass?: string
  /** Armed for a second click (Confirm): the wash drains across it. The caller changes the label. */
  armed?: boolean
  /** Where the reason shows when it failed: beside the button (default), above it (a button at the foot of a card
   *  that grows upward: the button stays under the pointer), or nowhere because the caller shows `<Why>` itself. */
  why?: 'beside' | 'above' | 'none'
  /** which side the label's tooltip opens on (icon-only), or a tooltip's of its own (`tip`) */
  tipSide?: Side
  /** a line about the button, on hover and focus: why it is off, what it will do. Not its name. */
  tip?: ReactNode
  /** the shortcut that presses it, shown in its tooltip */
  keys?: string
  /** its words while it works ("Analysing" for "Analyse"): shown in place, the button as wide as the longer of the two */
  busyText?: ReactNode
  /** its words may take more than one line (the default is one line, cut with an ellipsis) */
  wrap?: boolean
}
/** With words: the words name it. */
type Worded = Common & { children: ReactNode; icon?: LucideIcon; label?: string }
/** An icon alone: `label` names it (aria-label) and is its tooltip. */
type IconOnly = Common & { children?: undefined; icon: LucideIcon; label: string }
export type ButtonProps = Worded | IconOnly
/** What the older `Btn` took: the same, with nothing required of an icon-only one (its callers pass aria-label). */
type Loose = Common & { children?: ReactNode; icon?: LucideIcon; label?: string }

/** A part of the kit that is a button: its whole look is its recipe's (frame.css). Used by the kit's components. */
type Part = 'chip' | 'tab' | 'row' | 'hit' | 'seg'
const PART: Partial<Record<Loose['variant'], string>> = {
  chip: 'chip',
  tab: 'tab',
  row: 'row',
  hit: 'row-hit',
  seg: 'seg-opt',
}
// whole names: Tailwind only ships the classes it can read in the source
const LOOK = {
  primary: 'btn-primary',
  quiet: 'btn-quiet',
  outline: 'btn-outline',
  ghost: 'btn-ghost',
  publish: 'btn-publish',
}
const SIZE = { sm: 'btn-sm', md: '', lg: 'btn-lg' }

/** A failure's reason, on one line, in the fail tone: under or beside the control it belongs to. */
export const Why = ({ children, className = '' }: { children?: string; className?: string }) =>
  children ? (
    <span
      role="alert"
      title={children}
      className={`block min-w-0 truncate text-meta font-normal text-fail-text ${className}`}
    >
      {children}
    </span>
  ) : null

const text = (p: unknown): p is string | number => typeof p === 'string' || typeof p === 'number'

/** A run of the button's words: one line, cut with an ellipsis. It tells the button when it is cut. */
function Words({ children, long, onCut }: { children: string; long: boolean; onCut: (cut: boolean) => void }) {
  const el = useRef<HTMLSpanElement>(null)
  const isCut = () => {
    const s = el.current
    if (!s) return false
    // (on a line that does not wrap long words are clamped to one line, so what is cut is under it, not beside it)
    const clamped = long && s.closest('[data-wrap]')
    return clamped ? s.scrollHeight > s.clientHeight * 1.5 : s.scrollWidth > s.clientWidth + 1
  }
  // Each time it is drawn it may only say "cut", never take it back: the tooltip's wrapper around the button can
  // change what a stylesheet gives it (a `> button`, a first child), and a button that is cut without the wrapper and
  // whole with it would be drawn for ever. It is taken back when the button is pointed at, which no drawing causes.
  // (No observer: there are hundreds of buttons.)
  useLayoutEffect(() => {
    if (isCut()) onCut(true)
  })
  return (
    <span
      ref={el}
      data-words=""
      onPointerEnter={() => onCut(isCut())}
      className={`min-w-0 truncate ${long ? GIVES_WORDS : ''}`}
    >
      {children}
    </span>
  )
}

/** The button's children with each run of plain words in a box that cuts it. Elements stay as they are (a node is
 *  its caller's to cut), and so does the order: a run of text was one flex item before and is one now. */
function cutWords(kids: ReactNode, long: boolean, onCut: (cut: boolean) => void): ReactNode {
  const parts = Children.toArray(kids)
  if (!parts.some(text)) return kids
  const out: ReactNode[] = []
  let run = ''
  const flush = () => {
    // (words that are only spaces make no box in a flex row: none is made here either)
    if (run.trim())
      out.push(
        <Words key={`words-${out.length}`} long={long} onCut={onCut}>
          {run}
        </Words>,
      )
    run = ''
  }
  for (const p of parts) {
    if (text(p)) run += p
    else {
      flush()
      out.push(p)
    }
  }
  flush()
  return out
}

function Any({
  act,
  busy,
  done,
  error,
  variant,
  size = 'md',
  tone,
  icon: Icon,
  iconClass = '',
  armed,
  why = 'beside',
  label,
  tip,
  tipSide,
  keys,
  busyText,
  wrap,
  className = '',
  children: words,
  onClick,
  onKeyDown,
  type = 'button',
  ...rest
}: Loose) {
  const b = busy ?? act?.pending ?? false
  const [cutOf, setCutOf] = useState<string>() // the words that were found cut: other words start whole
  // a part of the kit and a bare button lay their own words out; so does a button that says `wrap`
  const lines = !wrap && variant in LOOK
  const full = lines && busyText === undefined ? wordsOf(words) : undefined
  const long = isLong(full)
  const cut = full !== undefined && cutOf === full
  const setCut = (now: boolean) => setCutOf((was) => (now ? full : was === full ? undefined : was))
  const children =
    busyText !== undefined && words !== undefined ? (
      <Swap on={b} alt={busyText}>
        {words}
      </Swap>
    ) : lines ? (
      cutWords(words, long, setCut)
    ) : (
      words
    )
  const d = !b && (done ?? act?.done ?? false),
    err = error ?? act?.error
  // the icon's size is the spinner's and the check's too: the caller's (a size-* in iconClass) or the button size's own
  const isz = iconClass.match(/(?:^|\s)(size-\S+)/)?.[1] ?? (size === 'lg' ? 'size-4' : 'size-3.5')
  const swaps = busyText !== undefined && words !== undefined
  const alone = !swaps && !words && !!Icon // an icon and no words: a square
  const over = (b || d) && !Icon // no icon to swap: the mark goes over the label
  // already placed by its caller (absolute in a corner): left as it is; otherwise it anchors its own overlay
  const placed = /(?:^|\s)(?:absolute|fixed|sticky|relative)(?:\s|$)/.test(className)
  const mark = b ? (
    <Spinner className={isz} />
  ) : d ? (
    <Check aria-hidden className={`${isz} shrink-0`} />
  ) : Icon ? (
    <Icon aria-hidden className={`${isz} shrink-0 ${iconClass.replace(isz, '')}`} />
  ) : null
  const button = (
    <button
      type={type}
      aria-label={label}
      {...rest}
      // (else what the caller says of itself stands: PublishButton shows its own way, and is not marked busy over it)
      {...((act || busy !== undefined) && { 'data-act': b ? 'pending' : d ? 'done' : err ? 'failed' : 'idle' })}
      aria-busy={b || undefined}
      // not `disabled` while pending: that look (40%) reads as "can't", and it would drop the focus a keyboard user has on it
      onClick={(e) => {
        if (b) {
          e.preventDefault()
          return
        }
        if (onClick) onClick(e)
        else void act?.run()
      }}
      onKeyDown={(e) => {
        if (isHeldEnter(e)) e.preventDefault()
        onKeyDown?.(e)
      }}
      className={`${variant === 'bare' ? '' : (PART[variant] ?? `${LOOK[variant as keyof typeof LOOK]} ${SIZE[size]} ${alone ? 'btn-icon' : ''} inline-flex max-w-full items-center justify-center gap-1.5 ${long ? GIVES : full !== undefined ? 'in-data-wrap:shrink-0' : ''}`)} ${tone === 'danger' ? 'btn-danger' : ''} ${placed ? '' : 'relative'} ${armed ? armedCls : ''} ${b ? 'cursor-default' : ''} ${className}`}
    >
      {armed && <ArmBar on={variant === 'primary' ? 'color' : 'plain'} />}
      {!over && mark}
      {over ? (
        <>
          <span className="invisible contents">{children}</span>
          <span aria-hidden className="absolute inset-0 grid place-items-center">
            {b ? <Spinner className={isz} /> : <Check className={isz} />}
          </span>
        </>
      ) : (
        children
      )}
    </button>
  )
  const said = tip ?? (alone ? label : undefined)
  // words that are cut are said in full, as an icon's name is: only then, so a button that fits is drawn as it was
  const whole = cut && !said ? full : undefined
  return (
    <>
      {why === 'above' && <Why>{err}</Why>}
      {said || keys || whole ? (
        <Tip
          text={said ?? whole ?? (typeof words === 'string' && !swaps ? undefined : label)}
          keys={keys}
          labels={!tip}
          side={tipSide}
        >
          {button}
        </Tip>
      ) : (
        button
      )}
      {why === 'beside' && <Why>{err}</Why>}
    </>
  )
}

/** The button. An icon-only one must say what it is (`label`). */
export const Button = Any as (p: ButtonProps) => ReactNode
/** An icon alone, the quiet kind by default: a toolbar's, a header's, a row's. `label` is its name and its tooltip. */
export const IconButton = ({
  variant = 'ghost',
  ...rest
}: Omit<IconOnly, 'variant'> & { variant?: IconOnly['variant'] }) => <Any variant={variant} {...rest} />
/** The button under its older name: every `<Btn>` in the app is this one. */
export const Btn = Any

/**
 * A button with a write of its own: a row's action in a list, where each row needs its own pending, tick and reason
 * (a hook can't be called per row; this component is the row's). `confirm` asks twice, the arm pattern (arm.tsx): the
 * first click arms it with `label`, the second runs.
 */
export function ActBtn<T>({
  run,
  onDone,
  confirm,
  children,
  ...rest
}: Omit<Loose, 'act' | 'armed' | 'onClick' | 'busy' | 'done' | 'error'> & {
  run: () => Promise<T>
  onDone?: (v: T) => void
  confirm?: { armed: boolean; arm: (go: () => void) => void; label: string }
}) {
  const act = useAct(run, { onDone })
  return (
    <Btn
      {...rest}
      act={act}
      armed={confirm?.armed}
      onClick={confirm ? () => confirm.arm(() => void act.run()) : undefined}
    >
      {confirm?.armed ? <ArmLabel>{confirm.label}</ArmLabel> : children}
    </Btn>
  )
}
