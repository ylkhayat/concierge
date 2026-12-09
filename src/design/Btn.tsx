// The button, with what its click did on it. Four moments, one size: idle; pending (a spinner in the icon's place, or
// over the label, which stays there unseen so the width holds); done (a check, briefly); failed (the reason on one
// line beside it). Given an `act` (src/act.ts) it reads all of that from it and runs it on click. The look is the
// recipes' (btn-primary, btn-quiet, btn-outline, btn-ghost); a press shows by colour and nothing shrinks.
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Check, LoaderCircle, type LucideIcon } from 'lucide-react'
import { ArmBar, ArmLabel, armedCls } from '../arm.tsx'
import { useAct, type Act } from '../act.ts'

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  act?: Act<any, any>
  busy?: boolean; done?: boolean; error?: string
  /** bare: no recipe and no layout, the caller's own (a link in a line of text, a chip that acts, a row of a menu); the states are the same */
  variant: 'primary' | 'quiet' | 'outline' | 'ghost' | 'bare'
  size?: 'sm' | 'md' | 'lg'
  icon?: LucideIcon; iconClass?: string
  /** Armed for a second click (useArm): the wash drains across it. The caller changes the label ("Confirm…"). */
  armed?: boolean
  /** Where the reason shows when it failed: beside the button (default), or nowhere because the caller shows `<Why>` itself. */
  why?: 'beside' | 'none'
  children?: ReactNode
}

// whole names: Tailwind only ships the classes it can read in the source
const LOOK = { primary: 'btn-primary', quiet: 'btn-quiet', outline: 'btn-outline', ghost: 'btn-ghost', bare: '' }
const SIZE = { sm: 'btn-sm', md: '', lg: 'btn-lg' }

/** A failure's reason, on one line, in the fail tone: under or beside the control it belongs to. */
export const Why = ({ children, className = '' }: { children?: string; className?: string }) =>
  children ? <span role="alert" title={children} className={`block min-w-0 truncate text-meta font-normal text-fail-text ${className}`}>{children}</span> : null

export function Btn({ act, busy, done, error, variant, size = 'md', icon: Icon, iconClass = '', armed, why = 'beside', className = '', children, onClick, type = 'button', ...rest }: Props) {
  const b = busy ?? act?.pending ?? false, d = !b && (done ?? act?.done ?? false), err = error ?? act?.error
  const Mark = b ? LoaderCircle : d ? Check : Icon
  // the icon's size is the spinner's and the check's too: the caller's (a size-* in iconClass) or the button size's own
  const isz = iconClass.match(/(?:^|\s)(size-\S+)/)?.[1] ?? (size === 'lg' ? 'size-4' : 'size-3.5')
  const over = (b || d) && !Icon // no icon to swap: the mark goes over the label
  // already placed by its caller (absolute in a corner): left as it is; otherwise it anchors its own overlay
  const placed = /(?:^|\s)(?:absolute|fixed|sticky|relative)(?:\s|$)/.test(className)
  return (
    <>
      <button type={type} {...rest} data-act={act || busy !== undefined ? (b ? 'pending' : d ? 'done' : err ? 'failed' : 'idle') : undefined} aria-busy={b || undefined}
        // not `disabled` while pending: that look (40%) reads as "can't", and it would drop the focus a keyboard user has on it
        onClick={(e) => { if (b) { e.preventDefault(); return } if (onClick) onClick(e); else void act?.run() }}
        className={`${variant === 'bare' ? '' : `${LOOK[variant]} ${SIZE[size]} inline-flex items-center justify-center gap-1.5`} ${placed ? '' : 'relative'} ${armed ? armedCls : ''} ${b ? 'cursor-default' : ''} ${className}`}>
        {armed && <ArmBar on={variant === 'primary' ? 'color' : 'plain'} />}
        {Mark && !over && <Mark aria-hidden className={`${isz} shrink-0 ${b ? 'animate-spin' : d ? '' : iconClass.replace(isz, '')}`} />}
        {over ? <><span className="invisible contents">{children}</span><span aria-hidden className="absolute inset-0 grid place-items-center">{b ? <LoaderCircle className={`${isz} animate-spin`} /> : <Check className={isz} />}</span></> : children}
      </button>
      {why === 'beside' && <Why>{err}</Why>}
    </>
  )
}

/**
 * A button with a write of its own: a row's action in a list, where each row needs its own pending, tick and reason
 * (a hook can't be called per row; this component is the row's). `confirm` asks twice, the arm pattern (arm.tsx): the
 * first click arms it with `label`, the second runs.
 */
export function ActBtn<T>({ run, onDone, confirm, children, ...rest }: Omit<Props, 'act' | 'armed' | 'onClick' | 'busy' | 'done' | 'error'> & {
  run: () => Promise<T>; onDone?: (v: T) => void
  confirm?: { armed: boolean; arm: (go: () => void) => void; label: string }
}) {
  const act = useAct(run, { onDone })
  return <Btn {...rest} act={act} armed={confirm?.armed} onClick={confirm ? () => confirm.arm(() => void act.run()) : undefined}>{confirm?.armed ? <ArmLabel>{confirm.label}</ArmLabel> : children}</Btn>
}
