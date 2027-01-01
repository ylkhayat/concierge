import { Bot, FolderGit2, Gauge, MessagesSquare, Power, RotateCcw } from 'lucide-react'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import type { Load as LoadT, Target } from '../../server/load.ts'
import type { Worktree } from '../../server/worktree/cleanup.ts'
import { ago, api } from '../lib.ts'
import { ArmLabel, useArm } from '../arm.tsx'
import { useAct } from '../act.ts'
import { ActBtn, Btn, Button } from '../design/Button.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { Meter as Bar } from '../design/Meter.tsx'

const fmt = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`)

/**
 * Always in the rail: how many agents and crit servers are running and what they cost the machine.
 * Opens a list with one button per kind to stop it, and one to stop everything.
 */
// one poll for everything that shows the load (the rail's gauge, the ribbon): every 5s while the page is visible
let last: LoadT | undefined
const subs = new Set<(l: LoadT) => void>()
let timer: ReturnType<typeof setInterval> | undefined
const read = () =>
  api('/load').then(
    (l: LoadT) => {
      last = l
      subs.forEach((f) => f(l))
    },
    () => {},
  )
let soon: ReturnType<typeof setTimeout> | undefined
const onStale = (e: Event) => {
  if ((e as CustomEvent<string[]>).detail.includes('/load'))
    soon ??= setTimeout(() => {
      soon = undefined
      void read()
    }, 150)
}
export function useLoad() {
  const [load, setLoad] = useState(last)
  useEffect(() => {
    subs.add(setLoad)
    // read when the server says the load moved (a run started or ended: query.ts staleNow), and once a minute besides
    if (subs.size === 1) {
      void read()
      timer = setInterval(() => document.visibilityState === 'visible' && read(), 60_000)
      addEventListener('deck-stale', onStale)
    }
    return () => {
      subs.delete(setLoad)
      if (!subs.size) {
        clearInterval(timer)
        removeEventListener('deck-stale', onStale)
      }
    }
  }, [])
  return load
}

export function Load({
  toast,
  onOpen,
}: {
  toast: (m: string, tone?: 'ok' | 'error') => void
  onOpen: (t: Target) => void
}) {
  const load = useLoad()
  const { armed, arm } = useArm()
  // worktrees: read when the popover opens (it walks every repo), cleaned on a second click
  const [wts, setWts] = useState<Worktree[]>()
  useEffect(() => {
    if (!wts?.some((w) => w.mb == null)) return
    const t = setTimeout(() => readWts(), 4000)
    return () => clearTimeout(t)
  }, [wts])
  const readWts = (fresh = false) => {
    api('/worktrees/auto').then(setAuto, () => {})
    return api(`/worktrees${fresh ? '?fresh=1' : ''}`).then(setWts, () => setWts([]))
  }
  const [auto, setAuto] = useState<{ on: boolean; last?: { at: string; removed: number; mb: number; why: string } }>()
  // the switch flips at once; if the write fails it goes back and says why
  const toggleAuto = useAct(
    async () => {
      const was = auto,
        on = !auto?.on
      setAuto((a) => a && { ...a, on })
      try {
        return await api('/worktrees/auto', { on })
      } catch (e) {
        setAuto(was)
        throw e
      }
    },
    { onDone: setAuto, onError: (e) => toast(e.message, 'error') },
  )
  const cleanAct = useAct(
    (force: boolean) =>
      api('/worktrees/clean', force ? { force: true } : {}).then(
        (r: { removed: number; mb: number; failed: string[] }) => {
          toast(
            r.removed
              ? `Removed ${r.removed} worktree${r.removed === 1 ? '' : 's'} · ${gb(r.mb)} freed${r.failed.length ? ` · ${r.failed.length} could not go` : ''}`
              : 'Nothing to remove',
            r.failed.length && !r.removed ? 'error' : 'ok',
          )
          return readWts(true)
        },
      ),
    { onError: (e) => toast(e.message, 'error') },
  )
  const cleaning = cleanAct.pending
  const clean = (force = false) => arm(force ? 'worktrees-force' : 'worktrees', () => void cleanAct.run(force))
  const [stopping, setStopping] = useState<string>()
  const stopAct = useAct(
    (what: 'crit' | 'runs' | 'all') =>
      api('/load/stop', { what }).then((r: { stopped: number }) => {
        toast(r.stopped ? `Stopped ${r.stopped}` : 'Nothing was running')
        setTimeout(read, 1500)
      }),
    { onError: (e) => toast(e.message, 'error') },
  )
  const stop = (what: 'crit' | 'runs' | 'all') =>
    arm(what, () => {
      setStopping(what)
      void stopAct.run(what)
    })

  // stopped runs (failed, killed by restarts, cancelled) go again: one, or all of them
  const again = (key?: string) =>
    api('/load/again', key ? { key } : {}).then((r: { started: number; failed: string[] }) => {
      toast(`${r.started} back in the queue${r.failed.length ? ` · ${r.failed[0]}` : ''}`)
      void read()
    })
  const stopped = load?.stopped ?? []
  const go = (t: Target) => {
    document.getElementById('load')?.hidePopover()
    onOpen(t)
  }
  const agents = (load?.runs.length ?? 0) + (load?.strays ?? 0)
  const count = agents + (load?.crit.length ?? 0)
  const hot = (load?.total.cpu ?? 0) >= 150
  const btn = (what: 'crit' | 'runs' | 'all', label: string, n: number, danger = false) => (
    <Btn
      variant="bare"
      onClick={() => stop(what)}
      disabled={!n}
      busy={stopAct.pending && stopping === what}
      armed={armed === what}
      why="none"
      className={`inline-flex items-center justify-center gap-1.5 rounded-ctl text-meta font-medium transition-all disabled:pointer-events-none disabled:opacity-35 ${armed === what ? 'font-semibold' : ''} ${danger ? (n ? 'w-full bg-fail py-2 text-white shadow-sm hover:bg-rose-700' : 'w-full py-2 text-fg-3 ring-1 ring-line ') : 'px-2 py-0.5 text-fg-3 ring-1 ring-line-strong hover:text-fail-text hover:ring-fail/30'}`}
    >
      {danger && <Power className="size-3.5" />}
      {armed === what ? <ArmLabel>{`Confirm ${label.toLowerCase()}`}</ArmLabel> : label}
    </Btn>
  )

  return (
    <>
      <Button
        variant="bare"
        popoverTarget="load"
        style={{ anchorName: '--load' } as CSSProperties}
        onClick={read}
        tip={
          load
            ? `${agents} agent${agents === 1 ? '' : 's'} · ${load.critOff && !load.crit.length ? '' : `${load.crit.length} crit · `}${load.total.cpu}% CPU · ${fmt(load.total.mb)}`
            : 'What is running'
        }
        aria-label="What is running"
        className={`group relative rounded-ctl p-2 transition-all hover:bg-hover ${hot ? 'text-fail-text' : count ? 'text-fg-2 ' : 'text-fg-3'}`}
      >
        <Gauge className="size-4" />
        {!count && stopped.length > 0 && (
          <span
            title={`${stopped.length} stopped`}
            className="absolute -right-0.5 -top-0.5 rounded-full bg-wait px-1 text-micro font-semibold tabular-nums leading-[14px] text-white"
          >
            {stopped.length}
          </span>
        )}
        {count > 0 && (
          <span
            className={`absolute -right-0.5 -top-0.5 rounded-full px-1 text-micro font-semibold tabular-nums leading-[14px] text-white ${hot ? 'bg-fail' : 'bg-fg-3'}`}
          >
            {count}
          </span>
        )}
      </Button>
      <div
        id="load"
        popover="auto"
        onToggle={(e) => (e as unknown as ToggleEvent).newState === 'open' && readWts()}
        style={{ positionAnchor: '--load', positionArea: 'right span-top', inset: 'auto' } as CSSProperties}
        className="m-0 ml-2 max-h-[calc(100vh/var(--z)-24px)] w-[min(340px,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain rounded-card border-0 bg-fill/60 p-0 text-fg-2 shadow-2xl ring-1 ring-line "
      >
        {!load ? (
          <p className="p-4 text-small text-fg-3">Reading…</p>
        ) : (
          <div className="space-y-2.5 p-3 text-small">
            <header className="px-1">
              <h3 className="text-reading font-semibold tracking-tight">Running</h3>
              {/* what runs, against what this machine has (in Docker or WSL: what its VM gets) */}
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                <Meter
                  label="CPU"
                  value={`${load.total.cpu}%`}
                  of={`of ${load.machine.cores} cores${(load.machine.count ?? 1) > 1 ? ` on ${load.machine.count} machines` : ''}`}
                  fill={Math.min(1, load.total.cpu / (load.machine.cores * 100))}
                  hot={hot}
                />
                <Meter
                  label="Memory"
                  value={fmt(load.total.mb)}
                  of={`${fmt(load.machine.freeMb)} free`}
                  fill={Math.min(1, load.total.mb / load.machine.mb)}
                  hot={load.machine.freeMb < 1024}
                />
                {load.machine.diskGb != null && load.machine.diskFreeGb != null ? (
                  <Meter
                    label={(load.machine.count ?? 1) > 1 ? 'Disk here' : 'Disk'}
                    value={`${load.machine.diskFreeGb} GB free`}
                    of={`of ${load.machine.diskGb} GB`}
                    fill={1 - load.machine.diskFreeGb / load.machine.diskGb}
                    hot={load.machine.diskFreeGb < 10}
                  />
                ) : (
                  <span />
                )}
              </div>
            </header>
            <Card
              icon={Bot}
              title="Agents"
              meta={`${agents} of ${load.machine.slots}${load.queued ? ` · ${load.queued} queued` : ''}`}
              action={btn('runs', 'Stop', agents + load.queued)}
            >
              {load.runs.length || load.strays || load.queued ? (
                <ul className="space-y-1">
                  {load.runs.slice(0, 3).map((r) => (
                    <li key={r.key}>
                      <Item target={r.target} go={go} dot="animate-pulse bg-run">
                        {r.label}
                      </Item>
                    </li>
                  ))}
                  {load.runs.length > 3 && <li className="pl-3.5 text-fg-3">+{load.runs.length - 3} more</li>}
                  {load.strays > 0 && (
                    <li className="flex items-center gap-2 text-wait-text">
                      <span className="size-1.5 shrink-0 rounded-full bg-wait" />
                      {load.strays} left over from a restart
                    </li>
                  )}
                  {load.waiting && (
                    <li className="flex items-center gap-2 text-wait-text">
                      <span className="size-1.5 shrink-0 rounded-full bg-wait" />
                      Waiting: {load.waiting}
                    </li>
                  )}
                </ul>
              ) : (
                <p className="text-fg-3">Idle.</p>
              )}
              {/* the other machines that take runs (several machines: server/machines.ts), and how full each is */}
              {!!load.machines?.length && (
                <p className="mt-2 border-t border-line pt-2 text-meta text-fg-3">
                  {load.machines.map((m) => (
                    <span
                      key={m.name}
                      className="mr-3 inline-flex items-center gap-1.5"
                      title={m.up ? `${m.name}: ${m.running} of ${m.slots} running` : `${m.name} doesn't answer`}
                    >
                      <span className={`size-1.5 rounded-full ${m.up ? 'bg-ok' : 'bg-fg-4'}`} />
                      {m.name} {m.up ? `${m.running}/${m.slots}` : 'off'}
                    </span>
                  ))}
                </p>
              )}
            </Card>
            {stopped.length > 0 && (
              <Card
                icon={RotateCcw}
                title="Stopped"
                meta={String(stopped.length)}
                action={
                  stopped.length > 1 && (
                    <ActBtn variant="outline" size="sm" run={() => again()}>
                      Run all again
                    </ActBtn>
                  )
                }
              >
                <ul className="space-y-1.5">
                  {stopped.map((r) => (
                    <li key={r.key} className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <Item target={r.target} go={go} dot={r.state === 'cancelled' ? 'bg-fg-4' : 'bg-fail'}>
                          {r.label}
                        </Item>
                        <p className="truncate pl-3.5 text-meta text-fg-3" title={r.why}>
                          {r.state === 'cancelled' ? 'Cancelled' : r.state === 'interrupted' ? 'Killed' : 'Failed'}{' '}
                          {ago(r.at)}
                          {r.why ? ` · ${r.why}` : ''}
                        </p>
                      </div>
                      <ActBtn variant="ghost" size="sm" run={() => again(r.key)} className="shrink-0">
                        Run again
                      </ActBtn>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {(!load.critOff || load.crit.length > 0) && (
              <Card
                icon={MessagesSquare}
                title="crit servers"
                meta={String(load.crit.length)}
                action={btn('crit', 'Stop', load.crit.length)}
              >
                {load.crit.length ? (
                  <ul className="space-y-1">
                    {load.crit.slice(0, 3).map((c) => (
                      <li key={c.pid}>
                        <Item target={c.target} go={go} dot="bg-ok" aside={`:${c.port}`}>
                          {c.name}
                        </Item>
                      </li>
                    ))}
                    {load.crit.length > 3 && <li className="pl-3.5 text-fg-3">+{load.crit.length - 3} more</li>}
                  </ul>
                ) : (
                  <p className="text-fg-3">None. Comments are kept; Restart crit brings a review back.</p>
                )}
              </Card>
            )}
            <WorktreesSection
              wts={wts}
              cleaning={cleaning}
              armed={armed === 'worktrees'}
              armedForce={armed === 'worktrees-force'}
              onClean={() => clean()}
              onForce={() => clean(true)}
              auto={auto}
              onAuto={() => void toggleAuto.run()}
            />
            {btn('all', 'Stop everything', count + load.queued, true)}
          </div>
        )}
      </div>
    </>
  )
}

const gb = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`)
const short = (p: string) =>
  p
    .replace(/^\/Users\/[^/]+/, '~')
    .split('/')
    .slice(-2)
    .join('/')

/** One running thing: a link to what it works on (its PR, ticket or codebase map), or plain text when it has none. */
function Item({
  target,
  go,
  dot,
  aside,
  children,
}: {
  target?: Target
  go: (t: Target) => void
  dot: string
  aside?: string
  children: ReactNode
}) {
  const body = (
    <>
      <span className={`size-1.5 shrink-0 rounded-full ${dot}`} />
      <span className="min-w-0 flex-1 truncate text-left">{children}</span>
      {aside && <span className="font-mono text-meta text-fg-3">{aside}</span>}
    </>
  )
  return target ? (
    <Button
      variant="bare"
      onClick={() => go(target)}
      className="-mx-1.5 flex w-[calc(100%+12px)] items-center gap-2 rounded-chip px-1.5 py-0.5 transition-colors hov hover:text-accent-text focus-visible:bg-fill"
    >
      {body}
    </Button>
  ) : (
    <span className="flex items-center gap-2 py-0.5">{body}</span>
  )
}

/** Worktrees: how much space, what can go, and what stays (with why); one button removes what can go. */
function WorktreesSection({
  wts,
  cleaning,
  armed,
  armedForce,
  onClean,
  onForce,
  auto,
  onAuto,
}: {
  wts?: Worktree[]
  cleaning: boolean
  armed: boolean
  armedForce: boolean
  onClean: () => void
  onForce: () => void
  auto?: { on: boolean; last?: { at: string; removed: number; mb: number; why: string } }
  onAuto: () => void
}) {
  const go = wts?.filter((w) => w.remove) ?? [],
    stay = wts?.filter((w) => !w.remove) ?? [],
    forced = stay.filter((w) => w.forceable)
  const sum = (l: Worktree[]) => l.reduce((n, w) => n + (w.mb ?? 0), 0)
  const sizing = !!wts?.some((w) => w.mb == null)
  return (
    <section className="card p-3 ">
      <div className="flex items-center gap-2">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-ctl bg-fill text-fg-3">
          <FolderGit2 className="size-3.5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-small font-semibold">
            Worktrees{' '}
            {wts && (
              <span className="font-normal tabular-nums text-fg-3">
                {wts.length} · {sizing ? 'sizing…' : gb(sum(wts))}
              </span>
            )}
          </span>
          <span className="block truncate text-meta text-fg-3">
            {!wts
              ? 'Reading the repos…'
              : `${go.length ? `${go.length} can go` : 'Nothing to clean up'}${stay.length ? ` · ${stay.length} stay` : ''}${auto?.on ? ' · auto' : ''}`}
          </span>
        </span>
        {!wts ? (
          <Spinner size="sm" className="text-fg-3" />
        ) : (
          <Btn
            variant="bare"
            onClick={onClean}
            disabled={!go.length}
            busy={cleaning}
            armed={armed}
            why="none"
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-ctl px-2 py-0.5 text-meta font-medium text-fg-2 ring-1 ring-line-strong transition-all hover:text-fail-text hover:ring-fail/30 disabled:pointer-events-none disabled:opacity-35 ${armed ? 'font-semibold' : ''}`}
          >
            {armed ? (
              <ArmLabel>{`Confirm: remove ${go.length}`}</ArmLabel>
            ) : (
              `Clean up${go.length && !go.some((w) => w.mb == null) ? ` · ${gb(sum(go))}` : ''}`
            )}
          </Btn>
        )}
        {/* by force: the ones that stay only for the work left in them (kept under refs/concierge/kept/ first) */}
        {wts && forced.length > 0 && (
          <Btn
            variant="bare"
            onClick={onForce}
            busy={cleaning}
            armed={armedForce}
            why="none"
            tip="Also the worktrees with work left in them (kept under refs/concierge/kept/ first), and the pool past its 5. Never one in use."
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-ctl px-2 py-0.5 text-meta font-medium text-fail-text ring-1 ring-fail/30 transition-all hover:bg-fail/10 disabled:pointer-events-none disabled:opacity-35 ${armedForce ? 'font-semibold' : ''}`}
          >
            {armedForce ? <ArmLabel>{`Confirm: force ${forced.length}`}</ArmLabel> : `Force · ${forced.length}`}
          </Btn>
        )}
      </div>
      {wts && (
        <details className="group mt-1.5 pl-8 text-meta text-fg-3">
          <summary className="cursor-pointer list-none hover:text-fg-1">
            <span className="group-open:hidden">Details</span>
            <span className="hidden group-open:inline">Hide details</span>
          </summary>
          <div className="mt-1.5 space-y-2">
            {stay.length > 0 && (
              <ul className="space-y-0.5">
                {stay.slice(0, 3).map((w) => (
                  <li key={w.path} className="flex gap-2" title={w.path}>
                    <span className="min-w-0 flex-1 truncate font-mono text-micro">{short(w.path)}</span>
                    <span className="shrink-0">{w.why}</span>
                  </li>
                ))}
                {stay.length > 3 && <li className="text-fg-3">+{stay.length - 3} more stay</li>}
              </ul>
            )}
            <p className="text-meta text-fg-3">
              Never removes unpushed work, an open review, or anything used in the last 15 minutes.
            </p>
            <p className="text-meta text-fg-3">
              Force: also the ones with work left in them (kept under refs/concierge/kept/ first), and the pool past its
              5. Never one in use.
            </p>
            {auto && (
              <div className="flex items-start gap-2">
                <Btn
                  variant="bare"
                  role="switch"
                  aria-checked={auto.on}
                  onClick={onAuto}
                  aria-label="Clean up automatically"
                  why="none"
                  className={`relative mt-0.5 h-4 w-7 shrink-0 rounded-full transition-colors ${auto.on ? 'bg-ok' : 'bg-fill-strong'}`}
                >
                  <span
                    className={`absolute top-0.5 size-3 rounded-full bg-white shadow transition-all ${auto.on ? 'left-3.5' : 'left-0.5'}`}
                  />
                </Btn>
                <span className="leading-snug text-fg-2 ">
                  Clean up automatically: when a PR closes, and every hour.
                  {auto.last && (
                    <span className="block text-fg-3">
                      Last:{' '}
                      {auto.last.removed ? `removed ${auto.last.removed} (${gb(auto.last.mb)})` : 'nothing to remove'} ·{' '}
                      {ago(auto.last.at)}
                    </span>
                  )}
                </span>
              </div>
            )}
          </div>
        </details>
      )}
    </section>
  )
}

/** A small gauge: label, value, what it is out of, and a thin bar (rose when it runs hot). */
function Meter({
  label,
  value,
  of,
  fill,
  hot,
}: {
  label: string
  value: string
  of: string
  fill: number
  hot?: boolean
}) {
  return (
    <span className="min-w-0 rounded-ctl bg-surface-1 px-2 py-1.5 ring-1 ring-line " title={`${value} ${of}`}>
      <span className="block text-micro uppercase tracking-label text-fg-3">{label}</span>
      <span
        className={`block truncate text-small font-semibold tabular-nums leading-tight ${hot ? 'text-fail-text' : 'text-fg-1 '}`}
      >
        {value}
      </span>
      <span className="block truncate text-micro tabular-nums text-fg-3">{of}</span>
      <Bar
        label={label}
        value={Math.max(4, fill * 100)}
        valueText={`${value} ${of}`}
        tone={hot ? 'fail' : 'accent'}
        size="sm"
        className="mt-1"
      />
    </span>
  )
}

/** One kind of thing running: a soft card with its count and its stop, then the items. */
function Card({
  icon: Icon,
  title,
  meta,
  action,
  children,
}: {
  icon: typeof Bot
  title: string
  meta: string
  action: ReactNode
  children: ReactNode
}) {
  return (
    <section className="space-y-2 card p-3 ">
      <h4 className="flex items-center gap-2 text-small font-semibold">
        <span className="flex size-6 items-center justify-center rounded-ctl bg-fill text-fg-3">
          <Icon className="size-3.5" />
        </span>
        {title}
        <span className="font-normal tabular-nums text-fg-3">{meta}</span>
        <span className="ml-auto">{action}</span>
      </h4>
      {children}
    </section>
  )
}
