// Settings → Machines: every machine Concierge runs on, as tabs. All: the totals and a line per machine. One machine:
// its CPU, memory and disk (the whole machine, and the share Concierge's agents take), its agents, and what you can do
// from here (work machine, log, restart). Then the keys every machine shares, which fill themselves from the machines'
// own .env files.
import { Stack } from '../design/layout/Stack.tsx'
import { Cluster } from '../design/layout/Cluster.tsx'
import { Swap } from '../design/Swap.tsx'
import { Alignment, NearbyMachines } from './NearbyMachines.tsx'
import { HardDrive, Laptop, Cpu, MemoryStick, Bot, Server, ShieldCheck, Pencil } from 'lucide-react'
import { setMachineNames, useMachineName } from '../machineNames.ts'
import { Select } from '../design/Menu.tsx'
import { Aside, useInAside } from '../settings/Aside.tsx'
import { useEffect, useState, type ReactNode } from 'react'
import { api } from '../lib.ts'
import { useArm } from '../arm.tsx'
import { ago } from '../time.ts'
import { ActBtn, Btn, Button, Why } from '../design/Button.tsx'
import { useAct } from '../act.ts'
import { toast } from '../toast.ts'
import { Meter as Bar } from '../design/Meter.tsx'
import { Tabs } from './Tabs.tsx'

type M = {
  name: string
  role?: string
  control: boolean
  work: boolean
  cores: number
  cpu: number
  agentsCpu: number
  mb: number
  usedMb: number
  agentsMb: number
  diskGb?: number
  diskUsedGb?: number
  running: number
  slots: number
  room: number
  version?: string
  fleet?: string
  behind?: ('app' | 'fleet')[] // what it runs, and what it lacks of the latest
}
type Head = { sha: string; at: string }
type View = { machines: M[]; workSlots: number; several: boolean; latest?: { app?: Head; fleet?: Head } }
/** What a machine runs, and whether that's the latest on GitHub. */
function Version({ m, latest }: { m: M; latest?: View['latest'] }) {
  const lacks = m.behind ?? []
  const build = m.version ? `v${m.version.split('-')[0]}` : 'an older build'
  const runs = `${m.version ?? 'an older build'}${m.fleet ? ` · fleet ${m.fleet}` : ''}`
  if (!lacks.length)
    return (
      <span className="text-meta tabular-nums text-fg-4" title={`${runs}: the latest`}>
        {build}
      </span>
    )
  const want = lacks
    .map(
      (k) =>
        `${k === 'app' ? 'the app' : 'fleet'} at ${latest?.[k]?.sha.slice(0, 7)}${latest?.[k] ? ` (${ago(latest[k]!.at)})` : ''}`,
    )
    .join(' and ')
  return (
    <span title={`Runs ${runs}; the latest is ${want}. Update now (below) brings it there.`}>
      <Badge tone="warn">Update available</Badge>
    </span>
  )
}
type Key = { name: string; label: string; shared?: string; from?: string; here: boolean }

const gb = (mb: number) => `${(mb / 1024).toFixed(mb < 10240 ? 1 : 0)} GB`
const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 0)
const ROLE: Record<string, string> = { primary: 'main', standby: 'standby', worker: 'worker' }

/** A machine's name, and renaming it in place: what you call it shows everywhere; its id stays (empty: back to the id). */
function Name({ id }: { id: string }) {
  const called = useMachineName()
  const [draft, setDraft] = useState<string>()
  const rename = useAct((name: string) => api('/machines', { rename: { machine: id, name } }), {
    onDone: (r: { names?: Record<string, string> }) => setMachineNames(r.names),
  })
  const err = rename.error
  const save = () => {
    if (draft === undefined) return
    const name = draft.trim()
    setDraft(undefined)
    if (name === called(id)) return
    void rename.run(name)
  }
  if (draft !== undefined)
    return (
      <input
        autoFocus
        value={draft}
        maxLength={40}
        placeholder={id}
        aria-label={`Name for ${id}`}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save()
          if (e.key === 'Escape') setDraft(undefined)
        }}
        className="h-7 w-48 rounded-chip bg-fill px-2 text-body font-semibold text-fg-1 outline-none ring-1 ring-accent/40"
      />
    )
  return (
    <Button
      variant="bare"
      type="button"
      onClick={() => setDraft(called(id))}
      tip={called(id) === id ? 'Name this machine' : `${id}, named by you: click to rename`}
      className="group inline-flex items-center gap-1.5 rounded-chip text-body font-semibold text-fg-1 hover:text-accent-text"
    >
      {called(id)}
      <Pencil className="size-3 opacity-0 transition-opacity group-hover:opacity-60 group-focus-visible:opacity-60" />
      {err && <span className="text-meta font-normal text-fail-text">{err}</span>}
    </Button>
  )
}

/** One measure: a bar with the agents' share (accent) inside what the machine uses (muted), and the numbers. */
/** `agents` undefined: nothing of it is the agents' own (disk). Units: one short number, the unit said once on the total. */
function Meter({
  icon: Icon,
  label,
  used,
  agents,
  total,
  unit,
  of,
  count,
}: {
  icon: typeof Cpu
  label: string
  used: number
  agents?: number
  total: number
  unit: (n: number) => string
  of: string
  /** a number of things, not a share of a machine (the agents): the count at the right, not a percent */
  count?: boolean
}) {
  const u = Math.min(100, pct(used, total)),
    a = Math.min(u, pct(agents ?? 0, total))
  return (
    <div className="min-w-0">
      <div className="flex h-5 items-center gap-1.5 text-meta text-fg-3">
        <Icon className="size-3.5" />
        {label}
        <span className={`ml-auto tabular-nums ${u >= 85 ? 'text-fail-text' : 'text-fg-2'}`}>
          {count ? `${used} / ${total}` : `${u}%`}
        </span>
      </div>
      <Bar label={label} value={u} part={a} valueText={`${u}% used, ${a}% by agents`} className="mt-1" />
      {/* two lines on every meter, so the four read on one grid */}
      <div className="mt-1.5 text-micro tabular-nums text-fg-4">
        {agents !== undefined && (
          <>
            <span className="text-accent-text">{unit(agents)} agents</span> ·{' '}
          </>
        )}
        {count ? 'running now' : `${unit(used)} used`}
      </div>
      <div className="text-micro tabular-nums text-fg-4">of {of}</div>
    </div>
  )
}

function Tiles({
  m,
}: {
  m: Pick<
    M,
    'cores' | 'cpu' | 'agentsCpu' | 'mb' | 'usedMb' | 'agentsMb' | 'diskGb' | 'diskUsedGb' | 'running' | 'room'
  >
}) {
  const stack = useInAside()
  return (
    <div
      className={`grid gap-x-4 gap-y-3 border-y border-line py-3 ${stack ? 'grid-cols-1' : 'grid-cols-2 @mid:grid-cols-4'}`}
    >
      <Meter
        icon={Cpu}
        label="CPU"
        used={(m.cpu * m.cores) / 100}
        agents={(m.agentsCpu * m.cores) / 100}
        total={m.cores}
        unit={(n) => n.toFixed(1)}
        of={`${m.cores} cores`}
      />
      <Meter
        icon={MemoryStick}
        label="Memory"
        used={m.usedMb}
        agents={m.agentsMb}
        total={m.mb}
        unit={(n) => (n / 1024).toFixed(1)}
        of={gb(m.mb)}
      />
      {m.diskGb ? (
        <Meter
          icon={HardDrive}
          label="Disk"
          used={m.diskUsedGb ?? 0}
          total={m.diskGb}
          unit={(n) => String(Math.round(n))}
          of={`${m.diskGb} GB`}
        />
      ) : (
        <div />
      )}
      <Meter
        icon={Bot}
        label="Agents"
        used={m.running}
        total={m.room}
        unit={(n) => String(n)}
        of={`${m.room} may run`}
        count
      />
    </div>
  )
}

const BADGE = {
  accent: 'bg-accent-soft text-accent-text',
  muted: 'bg-fill text-fg-3',
  warn: 'bg-wait/10 text-wait-text',
}
const Badge = ({ children, tone = 'muted' }: { children: ReactNode; tone?: keyof typeof BADGE }) => (
  <span className={`rounded-full px-2 py-0.5 text-micro font-semibold ${BADGE[tone]}`}>{children}</span>
)

export function MachinesSettings() {
  const called = useMachineName()
  const [v, setV] = useState<View>()
  const [tab, setTab] = useState('all')
  const [log, setLog] = useState<{ name: string; lines?: string[]; error?: string }>()
  const { armed, arm } = useArm()
  const [fail, setFail] = useState<string>()
  const read = () =>
    api('/machines/stats')
      .then((r: View) => {
        if (!Array.isArray(r?.machines)) throw new Error('No numbers came back')
        setV(r)
        setFail(undefined)
      })
      .catch((e: Error) => setFail(e.message))
  useEffect(() => {
    void read()
    const t = setInterval(read, 5_000)
    return () => clearInterval(t)
  }, [])
  const slots = useAct((n: number) => api('/machines', { workSlots: n }).then(read))

  if (!v)
    return fail ? (
      <p className="rounded-ctl px-3.5 py-3 text-small text-fail-text ring-1 ring-line">
        Couldn&apos;t read the machines: {fail}
      </p>
    ) : (
      <div className="grid grid-cols-2 gap-2 @mid:grid-cols-4" aria-busy="true" aria-label="Loading">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-[86px] animate-pulse card" style={{ animationDelay: `${i * 90}ms` }} />
        ))}
      </div>
    )
  const ms = v.machines,
    m = ms.find((x) => x.name === tab)
  const sum = (k: keyof M) => ms.reduce((n, x) => n + (Number(x[k]) || 0), 0)
  const all = {
    cores: sum('cores'),
    mb: sum('mb'),
    usedMb: sum('usedMb'),
    agentsMb: sum('agentsMb'),
    diskGb: sum('diskGb'),
    diskUsedGb: sum('diskUsedGb'),
    running: sum('running'),
    room: sum('room'),
    cpu: Math.round(ms.reduce((n, x) => n + x.cpu * x.cores, 0) / Math.max(1, sum('cores'))),
    agentsCpu: Math.round(ms.reduce((n, x) => n + x.agentsCpu * x.cores, 0) / Math.max(1, sum('cores'))),
  }
  const showLog = (name: string) =>
    log?.name === name
      ? setLog(undefined)
      : (setLog({ name }),
        api(`/machines/${encodeURIComponent(name)}/logs`).then(
          (r: { lines: string[] }) => setLog({ name, lines: r.lines }),
          (e: Error) => setLog({ name, error: e.message }),
        ))

  return (
    <section className="space-y-3">
      <NearbyMachines />
      {v.several && <Alignment />}
      {v.several && (
        <Select
          label="Machine"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'all', label: 'All machines' },
            ...ms.map((x) => ({ value: x.name, label: called(x.name) })),
          ]}
        />
      )}

      {!m ? (
        <>
          <Aside>
            <Tiles m={all} />
          </Aside>
          {v.several && (
            <ul className="divide-y divide-line border-y border-line">
              {ms.map((x) => (
                <li key={x.name}>
                  <Button
                    variant="bare"
                    onClick={() => setTab(x.name)}
                    className="row-inset grid h-11 items-center gap-x-3 text-left transition-colors hover:bg-hover"
                    style={{ gridTemplateColumns: 'minmax(0, 1fr) repeat(4, 4.75rem)' }}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {x.work ? (
                        <Laptop className="size-4 shrink-0 text-fg-3" />
                      ) : (
                        <Server className="size-4 shrink-0 text-fg-3" />
                      )}
                      <span className="truncate text-body font-medium text-fg-1">{called(x.name)}</span>
                      {x.control && (
                        <span className="shrink-0 whitespace-nowrap">
                          <Badge tone="accent">control plane</Badge>
                        </span>
                      )}
                      <span className="shrink-0 whitespace-nowrap">
                        <Version m={x} latest={v.latest} />
                      </span>
                    </span>
                    <span className="text-right text-meta tabular-nums text-fg-3">{x.cpu}% cpu</span>
                    <span className="text-right text-meta tabular-nums text-fg-3">{pct(x.usedMb, x.mb)}% mem</span>
                    <span className="text-right text-meta tabular-nums text-fg-3">
                      {x.diskGb ? `${pct(x.diskUsedGb ?? 0, x.diskGb)}% disk` : ''}
                    </span>
                    <span className="text-right text-meta tabular-nums text-fg-3">
                      {x.running}/{x.room} agents
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <>
          <Cluster gap={2}>
            <Name id={m.name} />
            {m.control && <Badge tone="accent">control plane</Badge>}
            {m.role && ROLE[m.role] && <Badge>{ROLE[m.role]}</Badge>}
            <span className="text-meta text-fg-4">
              {m.cores} cores · {gb(m.mb)}
            </span>
            <Version m={m} latest={v.latest} />
            <Cluster as="span" gap={1.5} className="ml-auto">
              <Button variant="outline" size="sm" onClick={() => showLog(m.name)} className="shrink-0">
                {log?.name === m.name ? 'Hide log' : 'Log'}
              </Button>
              <ActBtn
                variant="outline"
                size="sm"
                run={() => api(`/machines/${encodeURIComponent(m.name)}/restart`, {}).then(read)}
                confirm={{
                  armed: armed === `restart:${m.name}`,
                  arm: (go) => arm(`restart:${m.name}`, go),
                  label: 'Confirm restart',
                }}
                tip="Restart Concierge there (within ~10s): its runs continue where they left off"
                className={armed === `restart:${m.name}` ? 'text-fail-text' : ''}
              >
                Restart
              </ActBtn>
            </Cluster>
          </Cluster>
          <Aside>
            <Tiles m={m} />
          </Aside>
          <Cluster gap={3} className="rounded-ctl px-3.5 py-2.5 ring-1 ring-line">
            <Laptop className="size-4 text-fg-3" />
            <div className="min-w-0 flex-1">
              <div className="text-small font-medium text-fg-1">Work machine</div>
              <div className="text-meta text-fg-3">The machine you use. It takes few agents so it stays quick.</div>
            </div>
            {m.work ? (
              <>
                <Tabs
                  size="sm"
                  label="Agents on the work machine at most"
                  value={String(v.workSlots)}
                  onChange={(n) => void slots.run(Number(n))}
                  options={[0, 1, 2, 3, 4].map((n) => ({
                    id: String(n),
                    label: n === 0 ? 'None' : String(n),
                    title: n === 0 ? 'No agents here' : `${n} agent${n > 1 ? 's' : ''} at most`,
                  }))}
                />
                <ActBtn
                  variant="outline"
                  size="sm"
                  run={() => api('/machines', { workMachine: null }).then(read)}
                  className="shrink-0"
                >
                  Not my work machine
                </ActBtn>
              </>
            ) : (
              <ActBtn
                variant="outline"
                size="sm"
                run={() => api('/machines', { workMachine: m.name }).then(read)}
                className="shrink-0"
              >
                Make it my work machine
              </ActBtn>
            )}
          </Cluster>
          {log?.name === m.name && (
            <pre className="max-h-80 overflow-auto rounded-ctl bg-zinc-950 p-3 font-mono text-micro leading-relaxed text-zinc-200">
              {log.error ??
                (log.lines
                  ? log.lines.length
                    ? log.lines.join('\n')
                    : 'Nothing logged since it started.'
                  : 'Loading…')}
            </pre>
          )}
        </>
      )}
      <Why>{slots.error}</Why>
    </section>
  )
}

/**
 * The keys every machine uses (GitHub's, Linear's), shown with the connections they are for: taken by themselves from the machines' own .env files and kept once for all (readable
 * only by you, never shown). Replace is there for rotating one.
 */
export function SharedKeys({
  only,
  heading = 'Keys',
  hint,
}: { only?: (name: string) => boolean; heading?: string; hint?: string } = {}) {
  const [all, setV] = useState<Key[]>()
  const [open, setOpen] = useState<string>()
  const [draft, setDraft] = useState('')
  const [msg, setMsg] = useState<{ name: string; text: string; bad?: boolean }>()
  const read = () => api('/shared-keys').then(setV, () => {})
  const put = useAct(
    (name: string) => api('/shared-keys', { name, value: draft }).then((r: { who?: string }) => ({ name, r })),
    {
      onDone: ({ name, r }) => {
        setOpen(undefined)
        setDraft('')
        setMsg({ name, text: `${r.who ? `Connected as ${r.who}. ` : ''}Every machine uses it within 30 seconds` })
        void read()
      },
      onError: (e) => open && setMsg({ name: open, text: e.message, bad: true }),
    },
  )
  useEffect(() => {
    void read()
  }, [])
  const v = all?.filter((k) => !only || only(k.name))
  if (!v?.length) return null
  return (
    <Stack gap={2} data-set-group>
      <header>
        <h3 className="text-small font-semibold text-fg-1">{heading}</h3>
        <p className="text-meta text-fg-3">
          {hint ??
            (only
              ? 'Kept once for every machine. Never shown, and removed from logs.'
              : 'GitHub’s and Linear’s, kept once for every machine. Never shown, and removed from logs.')}
        </p>
      </header>
      <ul className="divide-y divide-line overflow-hidden rounded-ctl ring-1 ring-line">
        {v.map((k) => (
          <Cluster as="li" gap={3} key={k.name} className="px-3.5 py-2.5">
            <ShieldCheck className={`size-4 ${k.shared ? 'text-ok-text' : 'text-fg-4'}`} />
            <div className="min-w-0 flex-1">
              <div className="text-small font-medium text-fg-1">{k.label}</div>
              <div className={`text-meta ${msg?.name === k.name && msg.bad ? 'text-fail-text' : 'text-fg-3'}`}>
                {msg?.name === k.name
                  ? msg.text
                  : k.shared
                    ? `${k.from === 'you' ? 'Set by you' : `Shared${k.from ? ` from ${k.from}’s .env` : ''}`} · ${ago(k.shared)}`
                    : 'Not on any machine yet: add it to one machine’s .env, or paste it here'}
              </div>
            </div>
            {open === k.name ? (
              <span className="flex items-center gap-1.5">
                <input
                  type="password"
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="New value…"
                  aria-label={`${k.label}: new value`}
                  className="w-56 rounded-ctl bg-surface-1 px-2.5 py-1 font-mono text-small ring-1 ring-line outline-none focus:ring-2 focus:ring-accent/50"
                />
                <Btn
                  variant="outline"
                  size="sm"
                  act={put}
                  why="none"
                  disabled={!draft.trim()}
                  onClick={() => void put.run(k.name)}
                  className="shrink-0"
                >
                  Save
                </Btn>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setOpen(undefined)
                    setDraft('')
                  }}
                  className="shrink-0"
                >
                  Cancel
                </Button>
              </span>
            ) : (
              <span className="flex items-center gap-1.5">
                {k.name === 'GITHUB_TOKEN' && (
                  <GithubSignIn
                    onDone={(text, bad) => {
                      setMsg({ name: k.name, text, bad })
                      void read()
                    }}
                  />
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setOpen(k.name)
                    setDraft('')
                    setMsg(undefined)
                  }}
                  className="shrink-0"
                >
                  <Swap on={k.shared} alt="Replace">
                    Paste
                  </Swap>
                </Button>
              </span>
            )}
          </Cluster>
        ))}
      </ul>
    </Stack>
  )
}

/**
 * Concierge as an agent in Linear (server/linearAgent.ts), set up in three steps: an OAuth application made in Linear
 * with the two addresses below, its three keys pasted (the children: the keys' own rows), then installed from here.
 */
export function LinearAgent({ children }: { children?: ReactNode }) {
  const [v, setV] = useState<{
    keys: boolean
    installed: boolean
    callback: string
    webhook?: string
    door: boolean
    held?: { session: string; ticket: string; type: string; body: string }[]
  }>()
  const read = () => api('/linear/app').then(setV, () => {})
  useEffect(() => {
    void read()
  }, [])
  if (!v) return null
  const copy = (text: string) =>
    void navigator.clipboard.writeText(text).then(
      () => toast('Copied'),
      () => toast('Couldn’t copy it', 'error'),
    )
  const row = (label: string, value: string | undefined, none: string) => (
    <li className="flex items-center gap-3 px-3.5 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="text-small font-medium text-fg-1">{label}</div>
        <div className="truncate font-mono text-meta text-fg-3">{value ?? none}</div>
      </div>
      {value && (
        <Button variant="outline" size="sm" onClick={() => copy(value)} className="shrink-0">
          Copy
        </Button>
      )}
    </li>
  )
  return (
    <div className="space-y-4">
      <header>
        <h3 className="text-small font-semibold text-fg-1">Delegate from Linear</h3>
        <p className="text-meta text-fg-3">
          Assign a ticket to Concierge inside Linear and it runs here. Three steps: 1. in Linear, create an OAuth
          application with these two addresses and “Agent session events” on; 2. paste its three keys; 3. install it.
          The webhook address is the one public door Concierge opens on the control plane. GitHub’s webhooks use it too;
          each delivery is told apart by its signature.
        </p>
      </header>
      <ul className="divide-y divide-line overflow-hidden rounded-ctl ring-1 ring-line">
        {row('Callback address', v.callback, '')}
        {row(
          'Webhook address (the control plane’s public door)',
          v.webhook,
          'Turn on GitHub webhooks first (Machines): Linear’s come through the same door',
        )}
      </ul>
      {children}
      {!!v.held?.length && (
        <div className="space-y-1.5">
          <p className="text-meta text-fg-3">
            Held here, not said in Linear: publishing is off, so nothing is sent until you press Send.
          </p>
          <ul className="divide-y divide-line overflow-hidden rounded-ctl ring-1 ring-line">
            {v.held.map((h) => (
              <li key={h.session} className="flex items-start gap-3 px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-small font-medium text-fg-1">{h.ticket || 'A ticket not on your list'}</div>
                  <div className="line-clamp-3 text-meta whitespace-pre-wrap text-fg-3">{h.body}</div>
                </div>
                <ActBtn
                  variant="ghost"
                  size="sm"
                  run={() => api(`/linear/app/sessions/${encodeURIComponent(h.session)}/drop`, {}).then(read)}
                  className="shrink-0"
                >
                  Discard
                </ActBtn>
                <ActBtn
                  variant="outline"
                  size="sm"
                  run={() => api(`/linear/app/sessions/${encodeURIComponent(h.session)}/send`, {}).then(read)}
                  className="shrink-0"
                >
                  Send to Linear
                </ActBtn>
              </li>
            ))}
          </ul>
        </div>
      )}
      <ul className="divide-y divide-line overflow-hidden rounded-ctl ring-1 ring-line">
        <li className="flex items-center gap-3 px-3.5 py-2.5">
          <ShieldCheck className={`size-4 ${v.installed ? 'text-ok-text' : 'text-fg-4'}`} />
          <div className="min-w-0 flex-1 text-small text-fg-2">
            {v.installed
              ? 'Installed in your Linear workspace'
              : v.keys
                ? 'Keys are set: install it in your workspace (an admin approves it in Linear)'
                : 'Paste the three keys above first'}
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={!v.keys}
            onClick={() => {
              location.href = '/api/linear/app/install'
            }}
            className="shrink-0"
          >
            <Swap on={v.installed} alt="Install again">
              Install in Linear
            </Swap>
          </Button>
        </li>
      </ul>
    </div>
  )
}

/** GitHub's sign-in beside its token: a code to enter on github.com, then the token it gets is kept like a pasted one. */
export function GithubSignIn({ onDone }: { onDone: (text: string, bad?: boolean) => void }) {
  const [code, setCode] = useState<{ code: string; url: string }>()
  const start = useAct(() => api('/github/login', {}), { onDone: setCode, onError: (e) => onDone(e.message, true) })
  useEffect(() => {
    if (!code) return
    const t = setInterval(() => {
      void api('/github/login').then(
        (s: { done: boolean; ok: boolean; error?: string; login?: string } | null) => {
          if (!s?.done) return
          clearInterval(t)
          setCode(undefined)
          onDone(
            s.ok
              ? `Signed in${s.login ? ` as ${s.login}` : ''}. Every machine uses it within 30 seconds`
              : (s.error ?? 'The sign-in didn’t finish'),
            !s.ok,
          )
        },
        () => {},
      )
    }, 2000)
    return () => clearInterval(t)
  }, [code?.code]) // eslint-disable-line react-hooks/exhaustive-deps
  if (code)
    return (
      <a
        href={code.url}
        target="_blank"
        rel="noreferrer"
        title="Open it and enter this code"
        className="rounded-chip bg-fill px-2 py-0.5 font-mono text-small font-semibold tracking-wider text-fg-1 ring-1 ring-line hover:ring-accent/50"
      >
        {code.code}
      </a>
    )
  return (
    <Btn variant="outline" size="sm" act={start} why="none" className="shrink-0">
      Sign in
    </Btn>
  )
}
