// Switching between Basic and Advanced, the same from everywhere it is offered (Settings' head, the You menu, the
// first-visit line). To Advanced: at once, the controls coming in place, a toast with Undo. To Basic with settings made
// in Advanced: a dialog first, saying they stay and keep working, and naming them; then the same fold, and Undo.
import { Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../design/Button.tsx'
import { Dialog } from '../../design/Dialog.tsx'
import { api } from '../../lib.ts'
import { setLevel, type Custom, type Level } from '../../level.ts'
import { refresh } from '../../query.ts'
import { toast } from '../../toast.ts'
import { KeptList } from '../../settings/Kept.tsx'

/** To a level, with what is said once it is there; `kept`: the settings made in Advanced that go on applying. */
export const toLevel = (l: Level, kept?: Custom[], onBasic?: () => void) =>
  setLevel(l).then(
    () => {
      refresh('/level')
      if (l === 'basic') onBasic?.()
      toast(
        l === 'advanced'
          ? 'Advanced: every control is back'
          : kept?.length
            ? `Basic: your ${kept.length} custom setting${kept.length === 1 ? '' : 's'} still apply`
            : 'Basic: Concierge decides the rest',
        'ok',
        { undo: () => void setLevel(l === 'advanced' ? 'basic' : 'advanced') },
      )
    },
    (e: Error) => toast(`Couldn't switch: ${e.message}`, 'error'),
  )
/** The level's switch: `ask(l)` asks for it (with the dialog when it must), `dialog` is to be rendered once. */
export function useLevelSwitch(onBasic?: () => void) {
  const [kept, setKept] = useState<Custom[]>()
  const to = (l: Level) => toLevel(l, kept, onBasic)
  const ask = async (l: Level) => {
    if (l === 'advanced') return void to(l)
    const cs = ((await api('/level').catch(() => undefined)) as { customs?: Custom[] } | undefined)?.customs ?? []
    if (cs.length) setKept(cs)
    else void to(l)
  }
  const dialog = (
    <Dialog
      open={!!kept}
      onClose={() => setKept(undefined)}
      title="Switch to Basic"
      description={`Concierge decides whatever you haven't set. The ${kept?.length ?? 0} setting${kept?.length === 1 ? '' : 's'} you made in Advanced stay and keep working; any of them can go back to automatic later, in Settings.`}
      footer={
        <>
          <Button variant="ghost" onClick={() => setKept(undefined)}>
            Stay in Advanced
          </Button>
          <Button
            variant="primary"
            icon={Sparkles}
            onClick={() => {
              void to('basic')
              setKept(undefined)
            }}
          >
            Switch to Basic
          </Button>
        </>
      }
    >
      {kept && <KeptList customs={kept} />}
    </Dialog>
  )
  return { ask, dialog }
}
