// Switching between Basic and Advanced, the same from everywhere it is offered (Settings' head, the You menu, the
// first-visit line). To Advanced: at once, the controls coming in place, a toast with Undo. To Basic with settings made
// in Advanced: a dialog first, saying they stay and keep working, and naming them; then the same fold, and Undo.
import { Sparkles, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../design/Button.tsx'
import { Dialog } from '../../design/Dialog.tsx'
import { api } from '../../lib.ts'
import { setLevel, type Custom, type Level } from '../../level.ts'
import { refresh } from '../../query.ts'
import { toast } from '../../toast.ts'

/** The level's switch: `ask(l)` asks for it (with the dialog when it must), `dialog` is to be rendered once. */
export function useLevelSwitch(onBasic?: () => void) {
  const [kept, setKept] = useState<Custom[]>()
  const to = (l: Level) =>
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
      size="sm"
      title="Switch to Basic"
      description={`Concierge decides the rest. Your ${kept?.length ?? 0} custom setting${kept?.length === 1 ? '' : 's'} from Advanced stay and keep working.`}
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
      <ul className="space-y-1.5">
        {kept?.map((c) => (
          <li key={c.id} className="flex items-baseline gap-3 text-small">
            <span className="shrink-0 text-fg-1">{c.label}</span>
            <span className="min-w-0 flex-1 truncate text-right text-fg-3">{c.value}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex items-center gap-1.5 text-meta text-fg-3">
        <Undo2 aria-hidden className="size-3" />
        Each one can go back to automatic from Settings, under Kept from Advanced.
      </p>
    </Dialog>
  )
  return { ask, dialog }
}
