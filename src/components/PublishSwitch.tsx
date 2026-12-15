// "The agent may publish" (server/publish.ts), as one control: read-only (off) or publishing on. Off is the default and
// what a missing or unreadable setting means. Turning it on asks on the control itself (the kit's Confirm: a second
// press); turning it off is immediate. Both words are laid in the same place, so the control is as wide in either state
// and nothing beside it moves. Shown only where the server holds runs to it (`publishGate`).
import { Lock, Upload } from 'lucide-react'
import { useAct } from '../act.ts'
import { Button } from '../design/Button.tsx'
import { Confirm } from '../design/Confirm.tsx'
import { api, type Health } from '../lib.ts'
import { LIVE, useHealthOf } from '../live.ts'
import { queryClient } from '../query.ts'
import { KEYS } from '../shortcuts.ts'

export const PUBLISH_KEY = KEYS.publish
export const PUBLISH_ASK = 'The agent will push and post without asking. Turn on?'
export const PUBLISH_TIP = {
  off: 'Read-only: nothing an agent does leaves this machine. Your own Publish still works.',
  on: 'Publishing on: what you start by talking is pushed and posted when its run ends.',
}

/** The switch as the server has it: undefined while unread or where nothing holds runs to it. */
export const usePublish = () => useHealthOf((h) => (h.publishGate ? h.publish === true : undefined))

/** The server answers with the health it now has: the switch shows it at once (the live stream says it too). */
const took = (h: Health) => {
  if (h && typeof h === 'object')
    queryClient.setQueryData(LIVE.health, (prev: Health | undefined) => ({ ...prev, ...h }))
}

/** The two words in one place: the wider decides the width, whichever shows. */
const Words = ({ on }: { on: boolean }) => (
  <span className="grid">
    <span aria-hidden={on || undefined} className={`col-start-1 row-start-1 ${on ? 'invisible' : ''}`}>
      Read-only
    </span>
    <span aria-hidden={!on || undefined} className={`col-start-1 row-start-1 ${on ? '' : 'invisible'}`}>
      Publishing on
    </span>
  </span>
)

export function PublishSwitch({
  size = 'sm',
  variant = 'ghost',
  keys,
  tipSide = 'top',
  className = '',
}: {
  size?: 'sm' | 'md'
  variant?: 'ghost' | 'outline'
  keys?: string
  tipSide?: 'top' | 'bottom' | 'left' | 'right'
  className?: string
}) {
  const on = usePublish()
  const save = useAct((v: boolean) => api('/settings', { publish: v }).then(took))
  if (on === undefined) return null
  const common = {
    variant,
    size,
    keys,
    tipSide,
    why: 'beside' as const,
    'data-publish': on ? 'on' : 'off',
    className: `shrink-0 ${on ? 'text-wait-text' : 'text-fg-3'} ${className}`,
  }
  return on ? (
    <Button
      {...common}
      icon={Upload}
      role="switch"
      aria-checked
      tip={`${PUBLISH_TIP.on} Click to make it read-only.`}
      act={save}
      onClick={() => void save.run(false)}
    >
      <Words on />
    </Button>
  ) : (
    <Confirm
      {...common}
      icon={Lock}
      role="switch"
      aria-checked={false}
      tip={PUBLISH_TIP.off}
      confirm="Turn on?"
      detail="The agent will push and post without asking."
      run={() => save.run(true)}
    >
      <Words on={false} />
    </Confirm>
  )
}
