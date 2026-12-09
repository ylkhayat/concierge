// The button, with what its click did on it. Four moments, one size: idle; pending (a spinner in the icon's place, or
// over the label, which stays there unseen so the width holds); done (a check, briefly); failed (the reason on one
// line beside it). Given an `act` (src/act.ts) it reads all of that from it and runs it on click. The look is the
// recipes' (btn-primary, btn-quiet, btn-outline, btn-ghost); a press shows by colour and nothing shrinks.
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Check, LoaderCircle, type LucideIcon } from 'lucide-react'
import { ArmBar, armedCls } from '../arm.tsx'
import type { Act } from '../act.ts'

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  act?: Act<any, any>
  busy?: boolean; done?: boolean; error?: string
  variant: 'primary' | 'quiet' | 'outline' | 'ghost'
  size?: 'sm' | 'md' | 'lg'
  icon?: LucideIcon
  /** Armed for a second click (useArm): the wash drains across it. The caller changes the label ("Confirm…"). */
  armed?: boolean
  /** Where the reason shows when it failed: beside the button (default), or nowhere because the caller shows `<Why>` itself. */
  why?: 'beside' | 'none'
  children?: ReactNode
}

/** A failure's reason, on one line, in the fail tone: under or beside the control it belongs to. */
export const Why = ({ children, className = '' }: { children?: string; className?: string }) =>
  children ? <span role="alert" title={children} className={`min-w-0 truncate text-meta text-fail-text ${className}`}>{children}</span> : null

export function Btn({ act, busy, done, error, variant, size = 'md', icon: Icon, armed, why = 'beside', className = '', children, onClick, type = 'button', ...rest }: Props) {
  const b = busy ?? act?.pending ?? false, d = !b && (done ?? act?.done ?? false), err = error ?? act?.error
  const Mark = b ? LoaderCircle : d ? Check : Icon
  const over = (b || d) && !Icon // no icon to swap: the mark goes over the label
  // already placed by its caller (absolute in a corner): left as it is; otherwise it anchors its own overlay
  const placed = /(?:^|\s)(?:absolute|fixed|sticky|relative)(?:\s|$)/.test(className)
  return (
    <>
      <button type={type} {...rest} data-act={b ? 'pending' : d ? 'done' : err ? 'failed' : 'idle'} aria-busy={b || undefined}
        // not `disabled` while pending: that look (40%) reads as "can't", and it would drop the focus a keyboard user has on it
        onClick={(e) => { if (b) { e.preventDefault(); return } if (onClick) onClick(e); else void act?.run() }}
        className={`btn-${variant} ${size === 'md' ? '' : `btn-${size}`} inline-flex items-center justify-center gap-1.5 ${placed ? '' : 'relative'} ${armed ? armedCls : ''} ${b ? 'cursor-default' : ''} ${className}`}>
        {armed && <ArmBar on={variant === 'primary' ? 'color' : 'plain'} />}
        {Mark && !over && <Mark aria-hidden className={`size-3.5 shrink-0 ${b ? 'animate-spin' : d ? 'text-current' : ''}`} />}
        {over ? <><span className="invisible contents">{children}</span><span aria-hidden className="absolute inset-0 grid place-items-center">{b ? <LoaderCircle className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}</span></> : children}
      </button>
      {why === 'beside' && <Why>{err}</Why>}
    </>
  )
}
