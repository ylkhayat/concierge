import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleSlash,
  LoaderCircle,
  type LucideIcon,
} from 'lucide-react'
import type { PrView } from '../lib.ts'
import { Badge } from '../design/Badge.tsx'
import { Tip } from '../design/Tip.tsx'
import { TONE } from '../design/tone.ts'

type Kind = 'wait' | 'run' | 'idle' | 'ok' | 'fail'
type Meta = { label: string; icon: LucideIcon; kind: Kind; tone: string; dot: string; spin?: boolean }

// one status grammar everywhere: five kinds, each one colour (design/tone.ts); only "needs you" and "failed" get a
// background, the rest are words and an icon
const SOFT: Record<Kind, boolean> = { wait: true, fail: true, run: false, ok: false, idle: false }
const KIND = Object.fromEntries(
  (Object.keys(SOFT) as Kind[]).map((k) => [k, { tone: SOFT[k] ? TONE[k].soft : TONE[k].text, dot: TONE[k].dot }]),
) as Record<Kind, { tone: string; dot: string }>
const m = (label: string, icon: LucideIcon, kind: Kind, spin?: boolean): Meta => ({
  label,
  icon,
  kind,
  ...KIND[kind],
  spin,
})

export const STATUS: Record<PrView['status'], Meta> = {
  new: m('New', CircleDashed, 'idle'),
  queued: m('Queued', CircleDashed, 'idle'),
  preparing: m('Preparing', LoaderCircle, 'run', true),
  posting: m('Posting', LoaderCircle, 'run', true),
  ready: m('Ready for you', CircleDot, 'wait'),
  'in-review': m('In review', CircleDot, 'run'),
  reviewed: m('Reviewed', CircleCheck, 'ok'),
  failed: m('Failed', CircleAlert, 'fail'),
  interrupted: m('Interrupted', CircleDot, 'wait'),
  'no-checkout': m('No checkout', CircleSlash, 'idle'),
  clear: m('All clear', CircleCheck, 'ok'),
  approved: m('Approved', CircleCheck, 'ok'),
  'ci-failed': m('CI failing', CircleAlert, 'fail'),
  conflict: m('Needs a rebase', CircleAlert, 'fail'),
  answered: m('Waiting on reviewers', CircleDashed, 'idle'),
  closed: m('Closed', CircleSlash, 'idle'),
}

// on your own PRs a few states read differently
const MINE: Partial<Record<PrView['status'], Meta>> = {
  new: m('Feedback waiting', CircleDot, 'wait'),
  ready: m('Ready for you', CircleDot, 'run'),
  posting: m('Publishing', LoaderCircle, 'run', true),
  // yours, in review: the reviewers' move, nothing for you or an agent. Quiet, not the blue of work going on
  'in-review': m('In review', CircleDashed, 'idle'),
}
export const statusMeta = (status: PrView['status'], mine?: boolean): Meta => (mine && MINE[status]) || STATUS[status]

export function StatusBadge({
  status,
  compact,
  mine,
  extra,
}: {
  status: PrView['status']
  compact?: boolean
  mine?: boolean
  extra?: string
}) {
  const m = statusMeta(status, mine)
  // compact: the icon alone, in a row that already says the rest; its word is its name to a screen reader and shows
  // on hover (not a stop for the keyboard: a list would have one per row)
  const badge = (
    <Badge
      tone={m.kind}
      form={SOFT[m.kind] ? 'soft' : 'plain'}
      icon={m.spin ? undefined : m.icon}
      busy={m.spin}
      className={SOFT[m.kind] ? '' : 'px-1.5'}
      role={compact ? 'img' : undefined}
      aria-label={compact ? m.label : undefined}
    >
      {!compact && m.label}
      {!compact && extra && <span className="font-semibold"> · {extra}</span>}
    </Badge>
  )
  return compact ? (
    <Tip text={m.label} labels>
      {badge}
    </Tip>
  ) : (
    badge
  )
}
