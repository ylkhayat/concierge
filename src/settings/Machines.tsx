import {
  Network,
  CircleAlert,
  Plus,
  Download,
  PlugZap,
  Server,
  ShieldAlert,
  Trash2,
  UsersRound,
  Lock,
} from 'lucide-react'
import { label, sha, VERSION } from '../version.ts'
import { useEffect, useState } from 'react'
import type { InfraView } from '../../server/infra.ts'
import { api } from '../lib.ts'
import { refresh, useApi, useLive } from '../query.ts'
import { useArm } from '../arm.tsx'
import { ago, clock } from '../time.ts'
import { Skeleton } from '../components/Connections.tsx'
import { Group, input, Row } from '../ui/settings.tsx'
import { UPDATE_STEPS as STEPS, type UpdateView } from '../components/StatusChips.tsx'
import { ActBtn, Btn, Button } from '../design/Button.tsx'
import { useAct } from '../act.ts'
import { Spinner } from '../design/Spinner.tsx'
import { type Toast } from './shared.ts'

/**
 * Who may open Concierge through your tailnet link: the people listed (by Tailscale login), added and removed here. On
 * this machine itself it always opens. When the link doesn't say who is calling, only a password protects it.
 */
export function Access({ toast }: { toast: Toast }) {
  const q = useApi<{ logins: string[]; you?: string; proxied?: boolean; fromEnv: string[] }>('/access')
  const [add, setAdd] = useState('')
  const v = q.data
  if (!v) return <Skeleton rows={2} error={q.error} retry={() => void q.refetch()} />
  const save = (logins: string[], msg: string) =>
    api('/access', { logins: logins.filter((l) => !v.fromEnv.includes(l)) }).then(() => {
      void q.refetch()
      toast(msg)
    })
  const go = async () => {
    const l = add.trim()
    if (!l || v.logins.includes(l)) return
    await save([...v.logins, l], `${l} can open it`)
    setAdd('')
  }
  return (
    <Group
      title="Who can open it"
      hint="Through your tailnet link, only these people (as Tailscale knows them). On this machine itself it always opens."
    >
      {/* through the Tailscale link, Tailscale says who is asking: no password. Opened on this machine: always yours.
          Only a request from elsewhere that carries no login (the port exposed some other way) can't be checked */}
      {v.proxied && !v.you && (
        <p className="flex items-start gap-2 bg-wait/6 px-4 py-2.5 text-small text-wait-text">
          <CircleAlert className="mt-px size-3.5 shrink-0" />
          <span>
            This page reached it from another device without Tailscale saying who you are (not through the tailnet
            link), so nobody can be checked this way. Open it through the link, or set{' '}
            <code className="font-mono">CONCIERGE_PASSWORD</code> in .env to ask for a password.
          </span>
        </p>
      )}
      {!v.proxied && (
        <p className="px-4 py-2.5 text-small text-fg-3">
          You opened it on this machine, where it always opens. Through the tailnet link, Tailscale tells Concierge who
          is asking, so only the people below get in: no password needed.
        </p>
      )}
      {v.logins.map((l) => (
        <Row
          key={l}
          icon={UsersRound}
          title={l}
          hint={l === v.you ? 'You' : v.fromEnv.includes(l) ? 'From CONCIERGE_ALLOW in .env' : undefined}
        >
          {l !== v.you && !v.fromEnv.includes(l) && (
            <ActBtn
              variant="bare"
              run={() =>
                save(
                  v.logins.filter((x) => x !== l),
                  `${l} can no longer open it`,
                )
              }
              icon={Trash2}
              label={`Remove ${l}`}
              className="rounded-ctl p-1.5 text-fg-4 transition-colors hover:bg-fail/10 hover:text-fail-text"
            />
          )}
        </Row>
      ))}
      {!v.logins.length && (
        <p className="px-4 py-3 text-small text-fg-3">
          Nobody yet. Once this machine is on your tailnet, the person whose devices are on it is let in by themselves;
          on a tailnet several people share, the first to open it through the link becomes its owner.
        </p>
      )}
      <div className="flex items-center gap-2 px-3.5 py-2.5">
        <input
          value={add}
          onChange={(e) => setAdd(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void go().catch((err: Error) => toast(err.message, 'error'))
          }}
          placeholder="their Tailscale login, e.g. sam@example.com"
          aria-label="Tailscale login"
          className={`${input} min-w-0 flex-1`}
        />
        <ActBtn variant="primary" icon={Plus} run={go} disabled={!add.trim()} className="shrink-0">
          Give access
        </ActBtn>
      </div>
    </Group>
  )
}

/** Update now, and where it stands: each step bin/update goes through, what it waits for, and when it is done. */
export function Update() {
  const [u, setU] = useState<UpdateView>()
  const [gone, setGone] = useState(false) // the server didn't answer: restarting, if an update was under way
  const read = () =>
    api('/update').then(
      (r: UpdateView) => {
        setU(r)
        setGone(false)
      },
      () => setGone(true),
    )
  // a click answers at once (Asking…), and a refusal says why instead of doing nothing
  const askAct = useAct((body: object) => api('/update', body).then(read))
  const asking = askAct.pending,
    err = askAct.error
  const ask = (body: object) => void askAct.run(body)
  useEffect(() => {
    void read()
    const t = setInterval(read, 3000)
    return () => clearInterval(t)
  }, [])
  const st = u?.status,
    busy = !!st?.busy || (gone && !!u?.status?.busy)
  const phase = gone && busy ? 'restarting' : st?.phase
  const at = STEPS.findIndex(([k]) => k === phase)
  const runs = u?.version ? sha(u.version) : u?.deployed
  // behind only if the latest is neither what runs nor what bin/update counts as deployed: a commit that changes no
  // server code (bin/ only) is deployed without a rebuild, so the running version stays one behind it
  const same = (a?: string) => !!a && !!u?.latest && (u.latest.sha.startsWith(a) || a.startsWith(u.latest.sha))
  const behind = !!u?.latest && !!runs && !same(runs) && !same(u?.deployed)
  const title = u?.version
    ? `Running ${label(u.version)}${sha(u.version) ? ` (${sha(u.version)})` : ''}`
    : runs
      ? `Running ${runs}`
      : 'Update'
  const hint =
    gone && busy
      ? 'Restarting: this page reconnects by itself in a few seconds.'
      : (st?.text ?? 'Pulls the latest Concierge and restarts it once no agent is working.')
  return (
    <Group
      title="Updates"
      hint="Builds the latest while this version runs, then restarts once agents are idle (30 minutes at most)."
    >
      <Row
        icon={Download}
        title={`${title}${u?.latest ? (behind ? ` · ${u.latest.n ? `v${u.latest.n}` : u.latest.sha} is out` : ' · the latest') : ''}`}
        hint={hint}
      >
        <span className="flex shrink-0 items-center gap-1.5">
          {u?.version && u.version !== VERSION && !busy ? (
            <Button variant="outline" onClick={() => location.reload()} className="shrink-0">
              Reload this tab
            </Button>
          ) : (
            <Button
              variant="outline"
              disabled={!u || busy || asking}
              onClick={() => ask({})}
              className="shrink-0 inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {(busy || asking) && <Spinner size="sm" />}
              {asking ? 'Asking…' : busy ? (STEPS[at]?.[1] ?? 'Updating') + '…' : 'Update now'}
            </Button>
          )}
          {phase === 'draining' && (
            <Btn
              variant="outline"
              onClick={() => ask({ now: true })}
              tip="Agents continue after, in the same conversation, but what they ran in the background is lost"
              why="none"
              className="shrink-0"
            >
              Restart now anyway
            </Btn>
          )}
        </span>
      </Row>
      {err && (
        <p role="alert" className="mx-3.5 mb-3 rounded-ctl bg-fail/10 px-3 py-2 text-small text-fail-text">
          {err}
        </p>
      )}
      {/* one machine: no standby to build it, and the app (which runs agents) may not drive Docker: you run it */}
      {u && !u.standby && (asking || u.asked) && !busy && (
        <p className="mx-3.5 mb-3 rounded-ctl bg-fill px-3 py-2 text-small text-fg-2">
          The updater container picks this up within a minute: it builds the new version and restarts Concierge once no
          agent is working. Nothing happening? Start it with <code className="font-mono">docker compose up -d</code> in
          the checkout.
        </p>
      )}
      {u?.upstream && <Upstream up={u.upstream} busy={busy || asking} onMerge={() => ask({ upstream: true })} />}
      {(busy || phase === 'updated') && at >= 0 && (
        <ol
          className="flex flex-wrap items-center gap-x-1.5 gap-y-1 px-3.5 pb-3 text-meta"
          aria-label="Update progress"
        >
          {STEPS.map(([k, name], i) => (
            <li
              key={k}
              className={`flex items-center gap-1.5 ${i < at ? 'text-fg-3' : i === at ? 'font-semibold text-fg-1' : 'text-fg-4'}`}
              aria-current={i === at ? 'step' : undefined}
            >
              {i > 0 && <span className="text-fg-4">›</span>}
              {i < at || phase === 'updated' ? '✓ ' : ''}
              {name}
            </li>
          ))}
        </ol>
      )}
    </Group>
  )
}

/** A fork: what the original Concierge has that it lacks. Merging is yours to ask (your fork has changes of its own). */
export function Upstream({
  up,
  busy,
  onMerge,
}: {
  up: NonNullable<UpdateView['upstream']>
  busy: boolean
  onMerge: () => void
}) {
  const conflict = !!up.note && /conflict/.test(up.note)
  return (
    <div className="mx-3.5 mb-3 rounded-ctl border border-line px-3 py-2.5">
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 text-small text-fg-2">
          {up.behind ? (
            <>
              <span className="font-semibold text-fg-1">
                The original Concierge has {up.behind} new commit{up.behind === 1 ? '' : 's'}
              </span>{' '}
              your fork lacks.
            </>
          ) : (
            'Your fork has everything from the original Concierge.'
          )}
          <span className="text-fg-4">
            {' '}
            Checked {new Date(up.at).toLocaleString()} ·{' '}
            <a href={up.url} target="_blank" rel="noreferrer" className="underline">
              {up.url.replace(/^https?:\/\/(www\.)?github\.com\//, '')}
            </a>
          </span>
        </p>
        {!!up.behind && (
          <Btn
            variant="outline"
            disabled={busy}
            onClick={onMerge}
            tip="Merges them into your fork, pushes it, then updates as usual. A conflict changes nothing."
            why="none"
            className="shrink-0 disabled:opacity-60"
          >
            Merge and update
          </Btn>
        )}
      </div>
      {conflict && (
        <p role="alert" className="mt-2 rounded-chip bg-fail/10 px-2.5 py-1.5 text-meta text-fail-text">
          They conflict with your changes: run <code>git merge upstream/main</code> in the repo and resolve them.
        </p>
      )}
      {!!up.commits.length && (
        <details className="mt-1.5 text-meta">
          <summary className="cursor-pointer text-fg-3">What's new</summary>
          <ul className="mt-1 space-y-0.5">
            {up.commits.map((c) => (
              <li key={c.sha} className="truncate text-fg-2">
                <a href={`${up.url}/commit/${c.sha}`} target="_blank" rel="noreferrer" className="font-mono text-fg-4">
                  {c.sha}
                </a>{' '}
                {c.subject}
              </li>
            ))}
          </ul>
          {up.behind > up.commits.length && <p className="mt-1 text-fg-4">and {up.behind - up.commits.length} more</p>}
        </details>
      )}
    </div>
  )
}

/**
 * Where Concierge runs: this machine and the other one (two machines, README), their heartbeats and how they keep in
 * step (replica.ts), so a hand-over or a machine falling behind shows here instead of only in a log.
 */
/**
 * Machines asking to join from another Tailscale login (bin/join on that machine; your own login joins at once): approve
 * one only if its screen shows the same code. Shown only while one waits.
 */
export function JoinRequests() {
  const q = useApi<{ joins: { id: string; name: string; ip: string; login?: string; code: string; at: string }[] }>(
    '/machines/joins',
    { refetchInterval: 5000 },
  )
  const { armed, arm } = useArm()
  const decide = (id: string, approve: boolean) =>
    api(`/machines/joins/${id}`, { approve }).then(() => refresh('/machines/joins'))
  if (!q.data?.joins.length) return null
  return (
    <Group
      title="Asking to join"
      hint="From another Tailscale login. Approve only if that machine's screen shows the same code: it gets the machine key and your shared keys."
    >
      {q.data.joins.map((j) => (
        <Row
          key={j.id}
          icon={UsersRound}
          title={`${j.name} · ${j.login ?? j.ip}`}
          hint={
            <>
              Its code: <b className="font-mono text-body tracking-[0.2em] text-fg-1">{j.code}</b>
            </>
          }
        >
          <span className="flex items-center gap-1.5">
            <ActBtn variant="outline" run={() => decide(j.id, false)} className="shrink-0">
              Deny
            </ActBtn>
            <ActBtn
              variant="outline"
              run={() => decide(j.id, true)}
              confirm={{
                armed: armed === `join-${j.id}`,
                arm: (go) => arm(`join-${j.id}`, go),
                label: 'Confirm: codes match',
              }}
              className="shrink-0 !text-accent-text"
            >
              Approve
            </ActBtn>
          </span>
        </Row>
      ))}
    </Group>
  )
}

/** The key the machines prove to each other: a new one reaches all within a minute, the old one works 10 more. */
export function MachineKey() {
  const { armed, arm } = useArm()
  const [done, setDone] = useState<string>()
  return (
    <Group
      title="Machine key"
      hint="Shared by the machines to trust each other. A new one reaches all within a minute."
    >
      <Row icon={ShieldAlert} title={done ?? 'Rotate it now and then, or when a machine leaves'}>
        <ActBtn
          variant="outline"
          run={() => api('/machines/rotate-key', {})}
          onDone={() => setDone('New key made: every machine has it within a minute')}
          confirm={{ armed: armed === 'rotate', arm: (go) => arm('rotate', go), label: 'Confirm new key' }}
          className={`shrink-0 ${armed === 'rotate' ? 'text-fail-text' : ''}`}
        >
          New key
        </ActBtn>
      </Row>
    </Group>
  )
}

/**
 * The public key your backups of the keys file are encrypted to (age). Only the public half is kept here: the private
 * one stays with you (docs: Encrypting your backups). Without it the keys file is backed up as it is, and a quiet note says so.
 */
export function BackupKey() {
  const q = useApi<{ config: { secretsRecipient?: string }; secretsNote?: string }>('/setup?light=1')
  const [draft, setDraft] = useState<string>()
  const set = q.data?.config.secretsRecipient ?? ''
  const save = (secretsRecipient: string) =>
    api('/config', { secretsRecipient }).then(() => {
      setDraft(undefined)
      return q.refetch()
    })
  if (!q.data) return null
  return (
    <Group
      title="Backup key"
      hint="A public age key (age1…). Backups of your keys file are encrypted to it; only its private half, which you keep off synced folders, can open them."
    >
      <Row icon={Lock} title={set ? 'Backups of keys are encrypted' : 'Secrets are not encrypted in backups'}>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <input
            value={draft ?? set}
            onChange={(e) => setDraft(e.target.value.trim())}
            placeholder="age1…"
            aria-label="Backup public key"
            spellCheck={false}
            className={`${input} min-w-0 flex-1 font-mono`}
          />
          <ActBtn
            variant="outline"
            run={() => save(draft ?? '')}
            disabled={draft === undefined || draft === set}
            className="shrink-0"
          >
            Save
          </ActBtn>
        </div>
      </Row>
    </Group>
  )
}

export function Machines() {
  const [v, setV] = useState<InfraView>()
  const { armed, arm } = useArm()
  useLive(['/infra'], () => api('/infra').then(setV, () => {}))
  if (!v) return null
  const since = `up since ${clock(v.startedAt)}${v.version ? ` · ${v.version}` : ''}`
  if (!v.role)
    return (
      <Group title="Machine">
        <Row icon={Server} title="This machine runs it" hint={since} />
      </Group>
    )
  // in step: this machine follows the one holding the lease (its state, then its files), or is the one others follow
  const r = v.replica,
    files = r ? Object.entries(r.files) : []
  const filesLate = files.filter(([, f]) => f.pending || f.error)
  return (
    <Group title="Control plane" hint="The primary runs Concierge; the standby takes over while it is offline.">
      {v.beats
        .filter((b) => !b.name.includes('.sync-conflict-'))
        .map((b) => (
          <Row
            key={b.name}
            icon={Server}
            title={`${b.name}${b.name === v.machine ? ' (this one)' : ''} · ${b.role ?? '?'}`}
            hint={`${b.handing ? 'handing over' : b.active ? 'runs Concierge' : 'waiting'} · heartbeat ${b.agoS != null ? `${b.agoS}s ago` : 'never'}${b.name === v.machine ? ` · ${since}` : ''}${v.fleetCode && b.agoS != null && b.agoS < 60 && (b.code ?? '') !== v.fleetCode ? ' · its standby runs an older script: the next update restarts it' : ''}`}
          >
            {/* a machine that is gone (renamed, retired): its heartbeat stays in the list for good unless it is taken out */}
            {b.name !== v.machine && !b.active && (b.agoS == null || b.agoS > 600) && (
              <ActBtn
                variant="outline"
                run={() => api(`/machines/${encodeURIComponent(b.name)}/forget`, {}).then(() => refresh('/infra'))}
                confirm={{
                  armed: armed === `forget:${b.name}`,
                  arm: (go) => arm(`forget:${b.name}`, go),
                  label: 'Confirm: forget it',
                }}
                tip="Take it out of the list on every machine. It comes back by itself if it runs Concierge again"
                className="shrink-0"
              >
                Forget
              </ActBtn>
            )}
          </Row>
        ))}
      {r && (
        <Row
          icon={PlugZap}
          title={
            r.following
              ? r.stateError
                ? `Not following ${r.following}`
                : r.caughtUp
                  ? `In step with ${r.following}`
                  : `Catching up with ${r.following}`
              : 'Others follow this one'
          }
          hint={
            r.following
              ? (r.stateError ??
                `State: change ${r.applied} of ${r.sourceHead}${filesLate.length ? ` · files: ${filesLate.map(([n, f]) => f.error ?? `${f.pending} to bring from ${n}`).join(', ')}` : ' · files up to date'}`)
              : `State at change ${r.head}${files.length ? ` · files from ${files.map(([n, f]) => `${n} ${f.error ? `(${f.error})` : 'up to date'}`).join(', ')}` : ''}`
          }
        />
      )}
      {v.conflicts.length > 0 && (
        <Row
          icon={CircleAlert}
          title={`${v.conflicts.length} conflict cop${v.conflicts.length > 1 ? 'ies' : 'y'}`}
          hint={`Both machines changed: ${v.conflicts.slice(0, 3).join(', ')}`}
        />
      )}
    </Group>
  )
}

/** The tailnet as this machine's Tailscale sees it: each device, online or not, and which ones run Concierge. */
export function Tailnet() {
  type Dev = {
    name: string
    dns?: string
    os?: string
    online: boolean
    tagged: boolean
    ip?: string
    lastSeen?: string
    self: boolean
  }
  const [v, setV] = useState<{ available: boolean; tailnet?: string; devices?: Dev[] }>()
  const [beats, setBeats] = useState<string[]>([])
  useEffect(() => {
    api('/tailnet').then(setV, () => setV({ available: false }))
    api('/infra').then(
      (x: InfraView) => setBeats(x.beats.map((b) => b.name.toLowerCase())),
      () => {},
    )
  }, [])
  if (!v) return null
  if (!v.available)
    return (
      <Group title="Tailnet" hint="Devices on your Tailscale network.">
        <Row
          icon={Network}
          title="Tailscale isn't reachable from here"
          hint="Concierge reads the tailnet with the tailscale command on the machine it runs on. Install Tailscale there to see your devices."
        />
      </Group>
    )
  const runs = (d: Dev) => beats.some((b) => d.name.toLowerCase().includes(b) || b.includes(d.name.toLowerCase()))
  const devices = [...(v.devices ?? [])].sort(
    (a, b) => Number(runs(b)) - Number(runs(a)) || Number(b.online) - Number(a.online),
  )
  return (
    <Group
      title={`Tailnet${v.tailnet ? ` · ${v.tailnet}` : ''}`}
      hint="Devices on your Tailscale network, as this machine sees them. The ones running Concierge come first."
    >
      {devices.map((d) => (
        <Row
          key={d.name + d.ip}
          icon={Server}
          title={`${d.name}${d.self ? ' (this one)' : ''}`}
          hint={[
            d.online
              ? 'online'
              : `offline${d.lastSeen && !d.lastSeen.startsWith('0001') ? `, last seen ${ago(d.lastSeen)}` : ''}`,
            d.os,
            d.ip,
            d.tagged ? 'tagged device' : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        >
          {runs(d) && (
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-micro font-semibold text-accent-text">
              Concierge
            </span>
          )}
          <span
            className={`size-2 rounded-full ${d.online ? 'bg-ok' : 'bg-fg-4'}`}
            aria-label={d.online ? 'online' : 'offline'}
          />
        </Row>
      ))}
    </Group>
  )
}
