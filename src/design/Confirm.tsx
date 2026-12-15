// The one way to ask "are you sure": on the control itself. The first press arms the button: its words change to what
// will happen ("Remove 3 worktrees"), a wash drains across it while it waits, and a second press does it. Leave it,
// press Escape or go elsewhere and it is as it was. No dialog over the page for a yes or a no, no browser confirm box.
// Both labels are laid in the same place, so the button is as wide as the longer and nothing beside it moves.
// `detail`: a consequence that needs a sentence ("Their branches stay on GitHub") shows beside it while it is armed.
// A screen reader is told when it arms. What it does on the second press is the kit's Button all the way: `run` (a
// write, with its pending, tick and reason) or `onConfirm`.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useAct } from '../act.ts'
import { Button, type ButtonProps } from './Button.tsx'
import { armMachine } from './confirm.ts'
import { hide, showAt } from './pop.ts'

type Props<T> = Omit<
  Extract<ButtonProps, { children: ReactNode }>,
  'onClick' | 'act' | 'armed' | 'busy' | 'done' | 'error' | 'children'
> & {
  children: ReactNode
  /** the button's words once armed: what the second press does, in full ("Remove 3 worktrees") */
  confirm: string
  /** a sentence about what it means, shown beside the armed button */
  detail?: ReactNode
  /** the write it does (shown on the button: pending, done, failed) */
  run?: () => Promise<T>
  onDone?: (v: T) => void
  /** or, for what isn't a write, what to do */
  onConfirm?: () => void
}

export function Confirm<T>({ confirm, detail, run, onDone, onConfirm, children, className = '', ...button }: Props<T>) {
  const id = 'cf' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const [armed, setArmed] = useState(false)
  const act = useAct(run ?? (async () => undefined as T), { onDone })
  const machine = useRef<ReturnType<typeof armMachine>>(undefined)
  machine.current ??= armMachine(setArmed)
  const el = useRef<HTMLButtonElement>(null),
    note = useRef<HTMLSpanElement>(null)
  const [held, setHeld] = useState(false) // armed from the keyboard: no timer runs, so the wash stands still
  useEffect(() => () => machine.current?.disarm(), [])
  useEffect(() => {
    if (armed && detail && note.current && el.current)
      showAt(note.current, el.current, { side: 'top', align: 'center' })
    else hide(note.current)
  }, [armed, detail])
  return (
    <>
      <Button
        {...button}
        ref={el}
        act={run ? act : undefined}
        aria-describedby={armed && detail ? id : undefined}
        data-armed={armed || undefined}
        className={`isolate overflow-hidden ${className}`}
        onClick={(e) => {
          const keyboard = e.detail === 0 // a click made by Enter or Space
          setHeld(keyboard)
          if (machine.current!.press(keyboard)) {
            if (run) void act.run()
            else onConfirm?.()
          }
        }}
        onBlur={() => machine.current!.disarm()}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && armed) {
            e.stopPropagation()
            machine.current!.disarm()
          }
        }}
      >
        {armed && <span aria-hidden className={`arm-drain ${held ? 'arm-held' : ''}`} />}
        <span className="grid">
          <span aria-hidden={armed || undefined} className={`col-start-1 row-start-1 ${armed ? 'invisible' : ''}`}>
            {children}
          </span>
          <span aria-hidden={!armed || undefined} className={`col-start-1 row-start-1 ${armed ? '' : 'invisible'}`}>
            {confirm}
          </span>
        </span>
      </Button>
      <span role="status" className="sr-only">
        {armed ? `Press again to confirm: ${confirm}. Escape cancels.` : ''}
      </span>
      {detail && (
        <span ref={note} id={id} popover="manual" role="note" className="pop tip pointer-events-none">
          {detail}
        </span>
      )}
    </>
  )
}
