import type { Op, Plan } from '../../server/plans.ts'
import type { Move } from '../components/PlanStream.tsx'
import { InspectorPane } from './inspect.tsx'

// --- a box, changed by hand -------------------------------------------------------------------------------------------
/** The inspector: a pane or a sheet (inspect.tsx). */
export function Inspector(props: {
  p: Plan
  id: string
  onOps: (ops: Op[]) => void
  onMove: (m: Move) => void
  onClose: () => void
  /** the pane it stands in, or the sheet over the board */
  placement?: 'pane' | 'sheet'
}) {
  return <InspectorPane {...props} />
}
