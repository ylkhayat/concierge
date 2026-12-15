import { KeyRound, Monitor, RotateCcw } from 'lucide-react'
import { Group } from '../ui/settings.tsx'
import { useEffect, useState } from 'react'
import { api } from '../lib.ts'
import { SignInSteps, useMachineSignIn } from './MachineSignIn.tsx'
import { Spinner } from '../design/Spinner.tsx'

const btn = 'inline-flex items-center gap-1.5 btn-primary'

type State = 'signed-in' | 'key' | 'signed-out' | 'other-login' | 'no-answer'
export type Machines = {
  machines: { name: string; state: State; who?: string }[]
  login?: string
  key?: { set?: string; everywhere: boolean }
}
const READY: State[] = ['signed-in', 'key']

/** The machines an account isn't ready on, for its badge ("Not ready on macbookpro"). Machines that didn't answer aren't counted. */
export const notReadyOn = (m?: Machines) =>
  m?.machines.filter((x) => x.state === 'signed-out' || x.state === 'other-login').map((x) => x.name) ?? []

/** Where an account works, asked of every machine; again after a fix. */
export function useAccountMachines(account: string) {
  const [m, setM] = useState<Machines>()
  const [n, setN] = useState(0)
  useEffect(() => {
    if (account) api(`/accounts/${encodeURIComponent(account)}/machines`).then(setM, () => {})
  }, [account, n]) // none: an account that runs the same everywhere
  return [m, () => setN((x) => x + 1)] as const
}

const LINE: Record<State, string> = {
  'signed-in': 'Ready: signed in',
  key: 'Ready: shared key',
  'signed-out': 'Not ready: not signed in',
  'other-login': 'Not ready: signed in as another account',
  'no-answer': "Didn't answer (offline or updating)",
}

/**
 * An account, machine by machine: does it work there, and the fix where it doesn't. Two ways to make it work: sign in on
 * each machine (keeps the account's claude.ai connectors), or one key for all of them (an added Claude account: made
 * once, shared over your tailnet, nothing to sign in and nothing that lapses).
 */
export function AccountMachines({
  account,
  label,
  m,
  again,
  toast,
}: {
  account: string
  label: string
  m?: Machines
  again: () => void
  toast: (msg: string, tone?: 'ok' | 'error') => void
}) {
  const signIn = useMachineSignIn(account, again)
  const [pasting, setPasting] = useState<string>()
  if (!m)
    return (
      <p className="mt-3 flex items-center gap-1.5 text-meta text-fg-4">
        <Spinner size="xs" />
        Asking each machine…
      </p>
    )
  const path = `/accounts/${encodeURIComponent(account)}/token`
  const everywhere = !!m.key?.everywhere
  const setKeyEverywhere = (on: boolean) =>
    api(path, { everywhere: on }).then(
      () => {
        again()
        toast(on ? `${label} now uses one key on every machine` : `${label} signs in on each machine again`)
      },
      (e: Error) => toast(e.message, 'error'),
    )
  const paste = (v: string) =>
    api(path, { value: v }).then(
      () => {
        setPasting(undefined)
        void setKeyEverywhere(true)
      },
      (e: Error) => toast(e.message, 'error'),
    )
  const busy = pasting !== undefined || !!signIn.flow
  const notReady = notReadyOn(m)

  const summary = everywhere
    ? 'Every machine uses this account’s one key: nothing to sign in.'
    : notReady.length
      ? `Runs only where it is signed in. Not ready on ${notReady.join(' and ')}: sign in there to use it.`
      : 'Ready on every machine that answered.'
  return (
    <Group title="Machines" hint={summary}>
      {m.machines.map((x) => {
        const ready = READY.includes(x.state),
          silent = x.state === 'no-answer'
        return (
          <div key={x.name} className="px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="relative flex size-7 shrink-0 items-center justify-center rounded-ctl bg-fill text-fg-3">
                <Monitor className="size-3.5" aria-hidden />
                <span
                  className={`absolute -right-0.5 -top-0.5 size-2 rounded-full ring-2 ring-surface-1 ${ready ? 'bg-ok' : silent ? 'bg-fill-strong' : 'bg-wait'}`}
                  aria-hidden
                />
              </span>
              <div className="min-w-0 flex-1 basis-48">
                <p className="text-small font-medium text-fg-1">{x.name}</p>
                <p className={`text-meta ${ready ? 'text-fg-3' : silent ? 'text-fg-4' : 'text-wait-text'}`}>
                  {LINE[x.state]}
                  {x.state === 'signed-in' && x.who
                    ? ` as ${x.who}`
                    : x.state === 'other-login' && x.who
                      ? ` (${x.who}${m.login ? `, not ${m.login}` : ''})`
                      : ''}
                </p>
              </div>
              {!ready && !silent && !busy && (
                <button onClick={() => signIn.start(x.name)} className={btn}>
                  {x.state === 'other-login' ? <RotateCcw className="size-3.5" /> : null}Sign in on {x.name}
                </button>
              )}
            </div>
            {signIn.flow?.machine === x.name && <SignInSteps s={signIn} />}
          </div>
        )
      })}
      {m.key && !busy && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-ctl bg-fill text-fg-3">
            <KeyRound className="size-3.5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1 basis-48">
            <p className="text-small font-medium text-fg-1">
              {everywhere ? 'One key on every machine' : 'Or: one key for every machine'}
            </p>
            <p className="text-meta text-fg-3">
              {everywhere
                ? m.key.set
                  ? `Made ${new Date(m.key.set).toLocaleDateString()}, lasts a year. Runs on it don’t have the account’s claude.ai connectors.`
                  : 'Runs on it don’t have the account’s claude.ai connectors.'
                : 'No sign-in per machine and nothing that lapses, but no claude.ai connectors.'}
            </p>
          </div>
          {everywhere ? (
            <button onClick={() => setKeyEverywhere(false)} className="btn-outline btn-sm">
              Sign in per machine instead
            </button>
          ) : m.key.set ? (
            <button onClick={() => setKeyEverywhere(true)} className="btn-outline btn-sm">
              Use its key everywhere
            </button>
          ) : (
            <button onClick={() => setPasting('')} className="btn-outline btn-sm">
              Set up a key
            </button>
          )}
        </div>
      )}
      {pasting !== undefined && (
        <div className="space-y-2 px-3.5 py-3 text-small">
          <p className="text-fg-2">
            1. In a terminal on any computer with Claude Code, run this and approve in the browser it opens (signed in
            to this account):
          </p>
          <div className="flex items-center gap-2">
            <code className="rounded-chip bg-fill px-2 py-1 font-mono text-meta text-fg-1">claude setup-token</code>
            <button
              onClick={() =>
                void navigator.clipboard?.writeText('claude setup-token').then(
                  () => toast('Copied'),
                  () => {},
                )
              }
              className="text-meta text-fg-4 hover:text-fg-1"
            >
              Copy
            </button>
          </div>
          <p className="text-fg-2">
            2. Paste the key it prints (it starts with <code className="font-mono text-meta">sk-ant-oat</code>):
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <KeyRound className="size-3.5 text-fg-3" />
            <input
              autoFocus
              value={pasting}
              onChange={(e) => setPasting(e.target.value)}
              placeholder="sk-ant-oat…"
              type="password"
              aria-label="Key"
              className="w-72 rounded-chip bg-surface-1 px-2 py-1 font-mono text-meta ring-1 ring-line-strong"
            />
            <button onClick={() => paste(pasting.trim())} disabled={!pasting.trim()} className={btn}>
              Use on all machines
            </button>
            <button onClick={() => setPasting(undefined)} className="text-meta text-fg-4 hover:text-fg-1">
              Cancel
            </button>
          </div>
        </div>
      )}
    </Group>
  )
}

/** An account's Machines section, asking for itself; tells the card which machines it isn't ready on (its badge). */
export function AccountMachinesFor({
  account,
  label,
  toast,
  onNotReady,
}: {
  account: string
  label: string
  toast: (msg: string, tone?: 'ok' | 'error') => void
  onNotReady: (machines: string[]) => void
}) {
  const [m, again] = useAccountMachines(account)
  const key = notReadyOn(m).join(',')
  useEffect(() => {
    if (m) onNotReady(key ? key.split(',') : [])
  }, [key, !!m])
  return <AccountMachines account={account} label={label} m={m} again={again} toast={toast} />
}
