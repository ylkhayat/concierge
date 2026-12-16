// The first time this browser opens the new design in Basic: one line under the Inbox's heading saying Concierge now
// starts condensed, that settings made in Advanced still apply, and the way to Advanced. Gone once answered.
import { Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../design/Button.tsx'
import { useBasic, type Custom } from '../../level.ts'
import { useApi } from '../../query.ts'
import { useLevelSwitch } from './LevelSwitch.tsx'

const SEEN = 'level-intro'
const seen = () => {
  try {
    return !!localStorage.getItem(SEEN)
  } catch {
    return true
  }
}

export function LevelIntro() {
  const basic = useBasic()
  const [gone, setGone] = useState(seen)
  const kept = useApi<{ customs: Custom[] }>('/level', { enabled: basic && !gone }).data?.customs.length ?? 0
  const done = () => {
    try {
      localStorage.setItem(SEEN, '1')
    } catch {}
    setGone(true)
  }
  const sw = useLevelSwitch()
  if (!basic || gone) return null
  return (
    <div className="mx-5 mb-2 shrink-0 rounded-ctl bg-accent-soft/60 px-3.5 py-2.5 text-small">
      <p className="flex gap-2.5 text-fg-1">
        <Sparkles aria-hidden className="mt-0.5 size-4 shrink-0 text-accent-text" />
        <span>
          Concierge starts in Basic now: it decides the rest.
          {kept > 0 && (
            <span className="text-fg-3">
              {' '}
              Your {kept} custom setting{kept === 1 ? '' : 's'} still apply.
            </span>
          )}
        </span>
      </p>
      <div className="mt-1.5 flex justify-end gap-1">
        <Button variant="ghost" size="sm" onClick={done}>
          Got it
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            done()
            void sw.ask('advanced')
          }}
        >
          Switch to Advanced
        </Button>
      </div>
      {sw.dialog}
    </div>
  )
}
