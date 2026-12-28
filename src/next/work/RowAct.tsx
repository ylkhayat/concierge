// A row's one step, as a button on the row (rowAct.ts says which): pressed, it answers on itself (pending, done, or
// failed with the reason) and the row stays where it is. A ticket's start goes through startRun, as its page's does.
import { CircleHelp, Play, RotateCcw, Wand } from 'lucide-react'
import { ActBtn } from '../../design/Button.tsx'
import { PublishButton } from '../../design/PublishButton.tsx'
import { usePublishPr } from '../../publishing.ts'
import { api } from '../../lib.ts'
import { startRun } from '../../planHold.ts'
import { toast } from '../../toast.ts'
import type { RowDo, RowPublish } from './rowAct.ts'

const ICON = { play: Play, wand: Wand, again: RotateCcw, ask: CircleHelp } as const

/** A row's Publish: the page's own button, its sentence over the list while it is armed (a row has no place for it). */
function RowPublishing({ pr }: { pr: RowPublish['pr'] }) {
  return <PublishButton pub={usePublishPr(pr, [pr])} size="sm" words="float" />
}

export function RowAct({ d }: { d: RowDo | RowPublish }) {
  if (d.key === 'publish') return <RowPublishing pr={d.pr} />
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
