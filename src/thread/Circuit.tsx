// The stack as a circuit: one node per PR, bottom first as the stack table lists them, wired to the one it is built on.
// Everything here is the server's pipeline (server/pipeline.ts) as it is now: each node's lane, the wire the next land
// runs along (from the bottom to its tip), the fixes waiting on side branches, and where the land stops and why. It
// redraws on every change the server sends, so what it shows is what the pipeline will do next.
import type { Lane } from '../../server/pipeline.ts'
import type { PrView } from '../lib.ts'
import { plain } from '../components/StackNav.tsx'

const LANE: Record<Lane, { label: string; dot: string; text: string }> = {
  busy: { label: 'working', dot: 'bg-run animate-pulse', text: 'text-run-text' },
  landing: { label: 'landing', dot: 'bg-run animate-pulse ring-4 ring-run/25', text: 'text-run-text' },
  todo: { label: 'up next', dot: 'bg-surface-1 ring-2 ring-run', text: 'text-run-text' },
  yours: { label: 'waits on you', dot: 'bg-wait', text: 'text-wait-text' },
  ready: { label: 'ready to publish', dot: 'bg-accent', text: 'text-accent-text' },
  done: { label: 'finished', dot: 'bg-ok', text: 'text-ok-text' },
}
const STOP: Partial<Record<Lane, string>> = { busy: 'is working', landing: 'is landing', todo: 'has steps to go', yours: 'waits on you' }

export function Circuit({ members, base, onSelect }: { members: PrView[]; base: string; onSelect: (id: string) => void }) {
  const plan = members.find((p) => p.plan)?.plan
  if (!plan) return <p className="p-4 text-small text-fg-3">Nothing to wire yet: the pipeline reads this stack on the next sync.</p>
  const land = new Set(plan.land?.ids ?? []), tip = plan.land?.ids.at(-1), sides = new Set(plan.sides), stop = plan.stop && members.find((p) => p.id === plan.stop!.id)
  // the wire into a node is lit when the land runs through it: from the base up to its tip
  const lit = (i: number) => land.has(members[i].id)
  return (
    <div className="p-3.5">
      <p className="text-small text-fg-1">
        {plan.landing.length ? `Landing ${plan.landing.length} PR${plan.landing.length === 1 ? '' : 's'} in one push.`
          : plan.land ? `The next land takes #${members.find((p) => p.id === plan.land!.ids[0])?.number}–#${members.find((p) => p.id === tip)?.number}: ${plan.land.fixes} with fixes or replies.`
          : 'Nothing can land yet.'}
        {stop && STOP[plan.stop!.lane] && <span className="text-fg-3"> It stops at #{stop.number}, which {STOP[plan.stop!.lane]}.</span>}
      </p>
      <ol className="mt-3">
        <li className="flex items-center gap-3 pb-1">
          <span className="flex w-4 justify-center"><span className={`size-2 rounded-chip ${plan.land ? 'bg-accent' : 'bg-fg-4'}`} /></span>
          <span className="font-mono text-meta text-fg-3">{base}</span>
        </li>
        {members.map((p, i) => {
          const lane = p.lane ?? 'done', l = LANE[lane]
          return (
            <li key={p.id}>
              <button onClick={() => onSelect(p.id)} title={`${p.title}\n${p.flow.why}`} className="group flex w-full items-stretch gap-3 rounded-ctl text-left hover:bg-hover">
                {/* the rail: the wire in from below, the node, the wire on up */}
                <span className="relative flex w-4 shrink-0 flex-col items-center">
                  <span className={`w-0.5 flex-1 ${lit(i) ? 'bg-accent' : 'bg-line'}`} />
                  <span className={`my-0.5 size-3 shrink-0 rounded-full ${l.dot}`} />
                  <span className={`w-0.5 flex-1 ${i + 1 < members.length && lit(i + 1) ? 'bg-accent' : i + 1 < members.length ? 'bg-line' : 'bg-transparent'}`} />
                </span>
                <span className="min-w-0 flex-1 py-1">
                  <span className="flex items-center gap-1.5">
                    <span className="font-mono text-meta text-fg-3">#{p.number}</span>
                    <span className="truncate text-small text-fg-1">{plain(p.title)}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-x-2 text-meta">
                    <span className={l.text}>{l.label}</span>
                    {sides.has(p.id) && <span className="text-fg-3" title="Fix commits wait on its side branch: the land puts them on the PR">· fixes waiting</span>}
                    {p.id === tip && !plan.landing.length && <span className="font-medium text-accent-text">· land tip</span>}
                    {p.driven && <span className="text-fg-4">· driven</span>}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-meta text-fg-3">
        {(['busy', 'todo', 'yours', 'ready', 'done'] as const).map((k) => <span key={k} className="inline-flex items-center gap-1.5"><span className={`size-2 rounded-full ${LANE[k].dot.replace(' animate-pulse', '')}`} />{LANE[k].label} {plan.counts[k]}</span>)}
      </p>
    </div>
  )
}
