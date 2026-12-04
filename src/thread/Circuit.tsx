// The stack as a circuit: one line per PR, bottom first as the stack table lists them, wired to the one it is built on.
// Everything here is the server's pipeline (server/pipeline.ts) as it is now: each node's lane, the wire the next land
// runs along (from the base to its tip), fixes waiting on side branches, and where the land stops. Three or more PRs in
// a row with nothing to show fold into one line. Under a PR, its branches: the agent the stack's agent put on it and
// what that agent runs, pulsing while live, dimmed a minute once done, then gone. It redraws on every change the server sends.
import { useEffect, useState } from 'react'
import type { Lane } from '../../server/pipeline.ts'
import type { PrView } from '../lib.ts'
import { plain } from '../components/StackNav.tsx'

const LANE: Record<Lane, { label: string; dot: string; text: string }> = {
  busy: { label: 'working', dot: 'bg-run animate-pulse', text: 'text-run-text' },
  landing: { label: 'landing', dot: 'bg-run animate-pulse ring-2 ring-run/30', text: 'text-run-text' },
  todo: { label: 'next', dot: 'bg-surface-1 ring-2 ring-run', text: 'text-run-text' },
  yours: { label: 'yours', dot: 'bg-wait', text: 'text-wait-text' },
  ready: { label: 'ready', dot: 'bg-accent', text: 'text-accent-text' },
  done: { label: 'done', dot: 'bg-ok', text: 'text-fg-4' },
}
// a land, per PR: where it is in it (actions.ts rebaseChain's phases)
const PHASE: Record<string, { label: string; text: string }> = {
  queued: { label: 'queued', text: 'text-fg-3' }, rebasing: { label: 'rebasing…', text: 'text-run-text' }, resolving: { label: 'resolving conflict…', text: 'text-wait-text' },
  rebased: { label: 'rebased', text: 'text-ok-text' }, unchanged: { label: 'up to date', text: 'text-fg-3' }, pushing: { label: 'pushing…', text: 'text-run-text' }, landed: { label: 'landed', text: 'text-ok-text' },
}
// the stack run's helper on a PR (its parent, the stack's agent, started it): it says what the row is doing over the lane
const HELPER = { working: { label: 'agent working', dot: 'bg-run animate-pulse', text: 'text-run-text' }, waiting: { label: 'agent waits for a slot', dot: 'bg-surface-1 ring-2 ring-fg-4', text: 'text-fg-3' } }
// how long a finished agent stays on the board, dimmed, before its branch is taken off
const FADE_MS = 60_000
const ago = (iso: string, now: number) => { const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000)); return s < 60 ? `${s}s` : `${Math.round(s / 60)}m` }
// a PR's branches: the agent the stack's agent put on it, and under that what the agent itself runs right now. Live ones
// pulse; a finished one dims, then leaves the board
type Node = { state: string; what: string; at: string; endedAt?: string; kids: { state: string; what: string; at: string; endedAt?: string }[] }
function Branches({ h, now }: { h?: Node; now: number }) {
  const gone = (b: { state: string; endedAt?: string }) => b.state === 'done' && (!b.endedAt || now - Date.parse(b.endedAt) > FADE_MS)
  if (!h || gone(h)) return null
  const kids = h.kids.filter((k) => !gone(k)).slice(-4)
  const node = (state: string, what: string, at: string, endedAt: string | undefined, deep: boolean) => {
    const done = state === 'done', tip = `${what}\n${done ? `finished ${ago(endedAt ?? at, now)} ago` : state === 'waiting' ? 'waits for a free slot (Claude runs 20 at once)' : `running for ${ago(at, now)}`}`
    return (
      <li key={`${what}${at}`} title={tip} className={`flex h-4 items-center gap-1.5 transition-opacity duration-1000 ${done ? 'opacity-40' : ''} ${deep ? 'pl-4' : ''}`}>
        <span className={`relative h-px w-3 shrink-0 overflow-hidden ${done ? 'bg-line' : 'bg-run/40'}`}>
          {state === 'working' && <span className="absolute inset-y-0 w-1/2 animate-[shimmer_1.4s_ease-in-out_infinite] bg-run" />}
        </span>
        <span className={`size-1.5 shrink-0 rounded-full ${done ? 'bg-ok' : state === 'waiting' ? 'ring-1 ring-fg-4' : 'bg-run animate-pulse'}`} />
        <span className={`truncate ${deep ? 'text-fg-4' : done ? 'text-fg-3' : 'text-fg-2'}`}>{what}</span>
        <span className="ml-auto shrink-0 pr-1 tabular-nums text-fg-4">{done ? 'done' : state === 'waiting' ? 'waits' : ago(at, now)}</span>
      </li>
    )
  }
  return (
    <ul className="ml-1 border-l border-line/70 pl-1 text-micro">
      {node(h.state, h.what, h.at, h.endedAt, false)}
      {kids.map((k) => node(k.state, k.what, k.at, k.endedAt, true))}
    </ul>
  )
}
const STOP: Partial<Record<Lane, string>> = { busy: 'working', landing: 'landing', todo: 'steps to go', yours: 'waits on you' }

export function Circuit({ members, base, onSelect }: { members: PrView[]; base: string; onSelect: (id: string) => void }) {
  const [open, setOpen] = useState<string[]>([])
  // a clock for the board: ages tick and finished agents dim, then leave, without waiting for the server to send more
  const [now, setNow] = useState(Date.now())
  const root = members.find((p) => p.stackRoot)?.stackRoot
  const live = !!root || members.some((p) => p.stackHelper)
  useEffect(() => { if (!live) return; const t = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(t) }, [live])
  const plan = members.find((p) => p.plan)?.plan
  if (!plan) return <p className="p-3 text-meta text-fg-3">The pipeline reads this stack on the next sync.</p>
  const land = new Set(plan.land?.ids ?? []), tip = plan.land?.ids.at(-1), sides = new Set(plan.sides)
  // a land's latest step, so a long one shows it moves (actions.ts track: op.last)
  const lastStep = members.find((p) => p.lane === 'landing' && p.op?.last)?.op?.last
  const num = (id?: string) => members.find((p) => p.id === id)?.number
  // a PR you opened a fold over stays out of folds: one click opens the whole run, not one row of it
  const quiet = (p: PrView) => !p.stackHelper && !open.includes(p.id) && (p.lane ?? 'done') === 'done' && !sides.has(p.id) && p.id !== tip && p.id !== plan.stop?.id
  // rows: a PR, or a fold of 3+ quiet ones in a row (same wire state on both ends, so the fold keeps the circuit honest)
  type Row = { p: PrView; i: number } | { fold: PrView[]; i: number }
  const rows: Row[] = []
  for (let i = 0; i < members.length;) {
    let j = i
    while (j < members.length && quiet(members[j]) && land.has(members[j].id) === land.has(members[i].id)) j++
    if (j - i >= 3) { rows.push({ fold: members.slice(i, j), i }); i = j }
    else { rows.push({ p: members[i], i }); i++ }
  }
  const wire = (on: boolean) => `w-0.5 flex-1 ${on ? 'bg-accent' : 'bg-line'}`
  return (
    <div className="px-3 py-2.5">
      <p className="text-meta text-fg-2">
        {plan.landing.length ? <>Landing <b className="font-medium text-run-text">{plan.landing.length}</b>{lastStep && <span className="text-fg-3"> · {lastStep}</span>}</>
          : plan.land ? <>Land <b className="font-medium text-accent-text">#{num(plan.land.ids[0])}–#{num(tip)}</b> · {plan.land.fixes} carry</>
          : 'Nothing can land yet'}
        {plan.stop && STOP[plan.stop.lane] && !plan.landing.length && <span className="text-fg-3"> · stops at #{num(plan.stop.id)} ({STOP[plan.stop.lane]})</span>}
      </p>
      {/* the stack's agent itself: the root every PR's agent branches from, with what it runs right now */}
      {root && <div className="mt-1.5 text-meta"><Branches h={{ state: 'working', what: `Stack agent · ${members.filter((p) => p.stackHelper?.state === 'working').length} helpers out`, at: root.since, kids: root.branches }} now={now} /></div>}
      <ol className="mt-1.5 text-meta">
        <li className="flex h-5 items-center gap-2">
          <span className="flex w-3 justify-center"><span className={`size-1.5 rounded-chip ${plan.land ? 'bg-accent' : 'bg-fg-4'}`} /></span>
          <span className="font-mono text-fg-4">{base}</span>
        </li>
        {rows.map((r) => {
          const lit = land.has(members[r.i].id), last = 'fold' in r ? r.i + r.fold.length >= members.length : r.i + 1 >= members.length
          const next = 'fold' in r ? members[r.i + r.fold.length] : members[r.i + 1]
          const rail = (node: React.ReactNode) => (
            <span className="flex w-3 shrink-0 flex-col items-center">
              <span className={wire(lit)} />{node}<span className={last ? 'flex-1' : wire(!!next && land.has(next.id))} />
            </span>
          )
          if ('fold' in r) return (
            <li key={`f${r.i}`}>
              <button onClick={() => setOpen((o) => [...o, ...r.fold.map((p) => p.id)])} title={r.fold.map((p) => `#${p.number} ${p.title}`).join('\n')} className="flex h-5 w-full items-stretch gap-2 rounded-ctl text-left hover:bg-hover">
                {rail(<span className="my-0.5 h-2 w-1.5 shrink-0 rounded-chip bg-ok/60" />)}
                <span className="flex min-w-0 flex-1 items-center text-fg-4">#{r.fold[0].number}–#{r.fold.at(-1)!.number} · {r.fold.length} done</span>
              </button>
            </li>
          )
          const p = r.p, h = p.stackHelper, l = (h && h.state !== 'done' && p.lane !== 'landing' && HELPER[h.state]) || LANE[p.lane ?? 'done']
          return (
            <li key={p.id}>
              <button onClick={() => onSelect(p.id)} title={`${p.title}\n${p.flow.why}${h ? `\nThe stack's agent: ${h.what} (${h.state})` : ''}`} className="flex h-5 w-full items-stretch gap-2 rounded-ctl text-left hover:bg-hover">
                {rail(<span className={`my-0.5 size-2 shrink-0 rounded-full ${l.dot}`} />)}
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  <span className="font-mono text-fg-3">#{p.number}</span>
                  <span className="truncate text-fg-2">{plain(p.title)}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5 pr-1">
                  {sides.has(p.id) && <span className="size-1.5 rounded-full bg-accent/70" title="Fix commits wait on its side branch: the land puts them on the PR" />}
                  {p.id === tip && !plan.landing.length && <span className="font-medium text-accent-text">tip</span>}
                  <span className={p.lane === 'landing' && PHASE[p.op?.phase ?? ''] ? PHASE[p.op!.phase!].text : l.text}>{p.lane === 'landing' ? PHASE[p.op?.phase ?? '']?.label ?? 'queued' : l.label}{h?.state === 'done' && p.lane !== 'landing' ? ' · checked' : ''}</span>
                </span>
              </button>
              {/* the stack's wire runs on past the branches to the next PR */}
              <div className="flex gap-2"><span className="flex w-3 shrink-0 justify-center"><span className={last ? '' : wire(!!next && land.has(next.id))} /></span><div className="min-w-0 flex-1"><Branches h={p.stackHelper} now={now} /></div></div>
            </li>
          )
        })}
      </ol>
      <p className="mt-1.5 flex flex-wrap gap-x-2.5 text-micro text-fg-4">
        {(['busy', 'todo', 'yours', 'ready', 'done'] as const).filter((k) => plan.counts[k]).map((k) => <span key={k} className="inline-flex items-center gap-1"><span className={`size-1.5 rounded-full ${LANE[k].dot.replace(' animate-pulse', '')}`} />{plan.counts[k]} {LANE[k].label}</span>)}
        {plan.sides.length > 0 && <span className="inline-flex items-center gap-1"><span className="size-1.5 rounded-full bg-accent/70" />{plan.sides.length} to land</span>}
      </p>
    </div>
  )
}
