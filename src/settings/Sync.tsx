// Settings → Machines → Sync: the settings across machines that are never on together. Only a fleet with a mailbox
// shows any of this (the tab itself is hidden otherwise). The mailbox holds each change, sealed, until every machine
// has read it; two values for one setting, from machines that had not seen each other's change, are chosen here.
import { GitCompareArrows, Inbox, KeyRound, MailPlus, RefreshCw, Unplug } from 'lucide-react'
import { useState } from 'react'
import { useAct } from '../act.ts'
import { useArm } from '../arm.tsx'
import { ActBtn, Button } from '../design/Button.tsx'
import { api } from '../lib.ts'
import { refresh, useApi } from '../query.ts'
import { ago } from '../time.ts'
import { Group, input, Row } from '../ui/settings.tsx'

type Json = null | boolean | number | string | Json[] | { [k: string]: Json }
export type SyncView = {
  available: boolean
  connected: boolean
  url?: string
  canInvite: boolean
  machine?: string
  inStep: boolean
  writes: boolean
  entry: number
  waiting: number
  at?: number
  error?: string
  conflicts: { id: string; key: string; ours: Json; theirs: Json; fields?: string[]; from: string; at: number }[]
}
const PATH = '/fleet/sync'
/** Whether this Concierge has a fleet with a mailbox at all: the tab shows only then. */
export const useSync = () => useApi<SyncView>(PATH).data

/** A value as a person reads it: a name when it has one, else the value itself, cut. */
const said = (v: Json): string => {
  if (v === null) return 'removed'
  if (typeof v === 'object' && !Array.isArray(v)) {
    const k = Object.keys(v)
    if (k.length === 1) return said(v[k[0]])
    if (typeof v.label === 'string') return v.label
  }
  const s = typeof v === 'string' ? v : JSON.stringify(v)
  return s.length > 48 ? `${s.slice(0, 47)}…` : s
}
/** What a conflict is about: "accounts/gem" with field label → "Account gem: label". */
const about = (c: SyncView['conflicts'][number]) => {
  const [top, ...rest] = c.key.split('/')
  const thing = `${top.replace(/s$/, '').replace(/^./, (x) => x.toUpperCase())}${rest.length ? ` ${rest.join('/')}` : ''}`
  return c.fields?.length ? `${thing}: ${c.fields.join(', ')}` : thing
}
/** After a write: its refusal as an error on the control, else the page read again. */
const landed = <T extends { error?: string }>(r: T) => {
  if (r?.error) throw new Error(r.error)
  refresh(PATH)
  return r
}

export function Sync() {
  const v = useSync()
  if (!v?.available) return null
  return v.connected ? (
    <>
      <Conflicts v={v} />
      <Status v={v} />
      {v.canInvite && <Invite />}
    </>
  ) : (
    <Connect />
  )
}

function Connect() {
  const [url, setUrl] = useState(''),
    [code, setCode] = useState('')
  const secret = code.includes('.') ? { code: code.trim() } : { fleetKey: code.trim() }
  const go = useAct(() => api(`${PATH}/connect`, { url: url.trim(), ...secret }).then(landed))
  return (
    <Group
      fleet
      title="Mailbox"
      hint="Keeps each change to your settings, sealed, until every machine has read it, so machines that are never on together stay the same. It cannot read them."
    >
      <Row
        icon={Inbox}
        title="Not connected"
        hint="The mailbox's address, and the code another machine made here (or the fleet key, on the first machine)."
      >
        <span className="flex basis-full flex-wrap items-center gap-2">
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://name.workers.dev"
            aria-label="Mailbox address"
            className={`${input} min-w-0 flex-1 basis-56`}
          />
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Code or fleet key"
            aria-label="Code or fleet key"
            type="password"
            autoComplete="off"
            className={`${input} min-w-0 flex-1 basis-56`}
          />
          <Button variant="primary" act={go} disabled={!url.trim() || !code.trim()}>
            Connect
          </Button>
        </span>
      </Row>
    </Group>
  )
}

function Status({ v }: { v: SyncView }) {
  const { armed, arm } = useArm()
  const now = useAct(() => api(`${PATH}/now`, {}).then(landed))
  const state = v.error
    ? `Could not reach it: ${v.error}`
    : !v.inStep
      ? 'Catching up: waiting for a whole copy from the machine that runs Concierge'
      : v.waiting
        ? `${v.waiting} change${v.waiting === 1 ? '' : 's'} made here still to send`
        : 'In step'
  return (
    <Group fleet title="Mailbox" hint={v.url}>
      <Row
        icon={Inbox}
        title={state}
        hint={
          <span>
            {v.writes ? 'This machine writes the settings now' : 'Another machine writes the settings now'} · change{' '}
            {v.entry}
            {v.at ? ` · checked ${ago(new Date(v.at).toISOString())}` : ''}
          </span>
        }
      >
        <Button variant="ghost" size="sm" icon={RefreshCw} label="Check now" act={now} />
      </Row>
      <Row
        icon={Unplug}
        title="Disconnect this machine"
        hint="Its settings stay as they are; changes no longer travel."
      >
        <ActBtn
          variant="outline"
          run={() => api(`${PATH}/disconnect`, {}).then(landed)}
          confirm={{ armed: armed === 'sync-off', arm: (go) => arm('sync-off', go), label: 'Confirm: disconnect' }}
          className="shrink-0"
        >
          Disconnect
        </ActBtn>
      </Row>
    </Group>
  )
}

function Invite() {
  const [name, setName] = useState(''),
    [code, setCode] = useState<string>()
  const make = useAct(() =>
    api(`${PATH}/invite`, { name: name.trim() })
      .then(landed)
      .then((r: { code?: string }) => setCode(r.code)),
  )
  return (
    <Group
      fleet
      title="Add a machine"
      hint="Makes a code for that machine, good once, for ten minutes. Paste it on its Sync page."
    >
      <Row icon={MailPlus} title="The machine's name" hint="As in its settings (DECK_NAME), like windows or mac.">
        <span className="flex items-center gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="windows"
            aria-label="Machine name"
            className={`${input} w-40`}
          />
          <Button variant="outline" act={make} disabled={!name.trim()}>
            Make a code
          </Button>
        </span>
      </Row>
      {code && (
        <Row
          icon={KeyRound}
          title="Its code"
          hint="Anyone with it can read your settings until it is used: send it to yourself only."
        >
          <code className="min-w-0 basis-full font-mono text-meta break-all text-fg-2 select-all">{code}</code>
        </Row>
      )}
    </Group>
  )
}

function Conflicts({ v }: { v: SyncView }) {
  if (!v.conflicts.length) return null
  return (
    <Group
      fleet
      title="Two values for one setting"
      hint="Changed on two machines before either saw the other's change. The first is in use; pick which one stays."
    >
      {v.conflicts.map((c) => (
        <Row
          key={c.id}
          icon={GitCompareArrows}
          title={about(c)}
          hint={`In use: ${said(c.ours)} · ${c.from} had: ${said(c.theirs)} · ${ago(new Date(c.at).toISOString())}`}
        >
          <span className="flex items-center gap-1.5">
            <ActBtn
              variant="outline"
              run={() => api(`${PATH}/conflicts/${encodeURIComponent(c.id)}`, { take: 'ours' }).then(landed)}
              className="shrink-0"
            >
              Keep {said(c.ours)}
            </ActBtn>
            <ActBtn
              variant="outline"
              run={() => api(`${PATH}/conflicts/${encodeURIComponent(c.id)}`, { take: 'theirs' }).then(landed)}
              className="shrink-0"
            >
              Use {said(c.theirs)}
            </ActBtn>
          </span>
        </Row>
      ))}
    </Group>
  )
}
