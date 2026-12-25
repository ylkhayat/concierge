// A row's one step, as a button on the row (rowAct.ts says which): pressed, it answers on itself (pending, done, or
// failed with the reason) and the row stays where it is. A ticket's start goes through startRun, as its page's does.
import { CircleHelp, Play, RotateCcw, Wand } from 'lucide-react'
import { ActBtn } from '../../design/Button.tsx'
import { api } from '../../lib.ts'
import { startRun } from '../../planHold.ts'
import { toast } from '../../toast.ts'
import type { RowDo } from './rowAct.ts'

const ICON = { play: Play, wand: Wand, again: RotateCcw, ask: CircleHelp } as const

export function RowAct({ d }: { d: RowDo }) {
  return (
    <ActBtn
      variant="outline"
      size="sm"
      icon={ICON[d.icon]}
      disabled={!!d.off}
      label={d.label}
      tip={d.off ?? `${d.label}. ${d.tip}`}
      run={() =>
        (d.key === 'start' ? startRun(d.body as { ids: string[] }) : api(d.path, d.body)).then(() => toast(d.told))
      }
    >
      {d.short}
    </ActBtn>
  )
}
