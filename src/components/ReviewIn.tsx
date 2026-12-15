// Where review findings are read and answered: crit (line by line, in its own window) or Concierge itself, with nothing
// else to install. Onboarding asks it; Settings → Workflows changes it.
import { useState } from 'react'
import { Pick } from '../ui/Pick.tsx'
import { api } from '../lib.ts'
import { useAct } from '../act.ts'
import { Why } from '../design/Button.tsx'
import type { SetupView } from '../../server/index.ts'

export function ReviewIn({ setup, onSaved }: { setup: SetupView; onSaved: (s: SetupView) => void }) {
  const critInstalled = setup.critInstalled
  const [chosen, setChosen] = useState<'crit' | 'concierge'>() // the pill moves at once; it goes back if the write fails
  const save = useAct((reviewIn: 'crit' | 'concierge') => api('/config', { reviewIn }), {
    onDone: (s) => {
      setChosen(undefined)
      onSaved(s)
    },
    onError: () => setChosen(undefined),
  })
  return (
    <div className="space-y-2 rounded-card px-3.5 py-3 ring-1 ring-line">
      <p className="text-small font-medium text-fg-1">Where you read and answer reviews</p>
      <Pick
        label="Where you read and answer reviews"
        value={chosen ?? setup.reviewIn}
        onChange={(v) => {
          setChosen(v)
          void save.run(v)
        }}
        options={[
          {
            value: 'concierge',
            label: 'In Concierge',
            hint: 'The findings show on the PR page; you keep or drop each, then post. Nothing else to install.',
          },
          {
            value: 'crit',
            label: 'In crit',
            hint: critInstalled
              ? 'Line by line in crit’s own window, round by round with the agent.'
              : 'Line by line in crit’s own window. Install it first: brew install crit',
            disabled: !critInstalled && setup.reviewIn !== 'crit',
          },
        ]}
      />
      <Why>{save.error}</Why>
      <p className="text-meta text-fg-3">
        {(chosen ?? setup.reviewIn) === 'crit'
          ? 'The agent opens its findings in crit; you answer there, then post from here.'
          : 'The agent leaves its findings here, on the PR page. crit is optional.'}
      </p>
    </div>
  )
}
