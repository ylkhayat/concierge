import { Stack } from '../design/layout/Stack.tsx'
import { Cluster } from '../design/layout/Cluster.tsx'
import {
  ArrowLeft,
  ChevronRight,
  GripVertical,
  ExternalLink,
  Info,
  Plus,
  RotateCcw,
  Gauge,
  PlugZap,
  Trash2,
  X,
  Zap,
  Pencil,
} from 'lucide-react'
import { Tabs } from '../components/Tabs.tsx'
import { Pick } from '../ui/Pick.tsx'
import { useEffect, useState } from 'react'
import { api } from '../lib.ts'
import { useApi, useLive } from '../query.ts'
import { useArm } from '../arm.tsx'
import { ClaudeAccount, Skeleton } from '../components/Connections.tsx'
import { AccountMachinesFor, notReadyOn, useAccountMachines } from '../components/AccountMachines.tsx'
import { AccountSecurity } from '../components/AccountSecurity.tsx'
import { inSettings } from '../copy.ts'
import { useBasic } from '../level.ts'
import { useAct } from '../act.ts'
import { Group, input, More, Row } from '../ui/settings.tsx'
import { ActBtn, Button } from '../design/Button.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { type Toast, when } from './shared.ts'
import { Tip } from '../design/Tip.tsx'
import { Dot } from '../design/Dot.tsx'
import { Select } from '../design/Menu.tsx'
import { SearchField } from '../design/SearchField.tsx'
import { Segmented } from '../design/Segmented.tsx'
import { Grid } from '../design/layout/Grid.tsx'
import { Fragment } from 'react'

export type Kind = 'claude' | 'openai' | 'llama' | 'copilot' | 'gemini' | 'opencode'

export type Spend = { usd: number; input: number; output: number; runs: number }

export type AccountView = {
  id: string
  label: string
  kind: Kind
  host?: string
  builtIn: boolean
  models: { large?: string; small: string }
  // why: the server's own reason when it can't take work
  available: boolean
  why?: string
  limitedUntil?: number
  plan?: { which: string; w: { resetsAt: number } }
  signedIn?: boolean
  // a Claude account: whose plan it spends (its claude.ai login's email, org, tier); samePlanAs: another account signed
  // in as the same login
  who?: {
    email?: string
    org?: string
    tier?: string
    byToken: boolean
    tokenSet?: string
    tokenFrom?: string
    samePlanAs?: string
  }
  openai?: 'chatgpt' | 'api-key' | 'none'
  llama?: { up: boolean; models: string[]; pulling?: string[] }
  today?: Spend
  fallbackToken?: { set?: string; inUse: boolean; everywhere: boolean } // an added Claude account's own setup token (FallbackToken.tsx)
}

export type ProvidersView = {
  use: Partial<Record<string, string>>
  fallback: string[]
  budgets: Record<string, number>
  tiers?: Record<string, string | null>
  stopAt: number // percent of a Claude plan window at which its agents pause
  login: { claude?: { done: boolean; ok: boolean }; openai?: { done: boolean; ok: boolean } }
  routing: {
    work: string
    chosen: string
    using: string
    label: string
    chosenLabel: string
    why?: string
    until?: number
    stuck: boolean
  }[]
  accounts: AccountView[]
}

export const KINDS: [Kind, string][] = [
  ['claude', 'Claude'],
  ['openai', 'OpenAI'],
  ['llama', 'Llama'],
  ['copilot', 'Copilot'],
  ['gemini', 'Gemini'],
  ['opencode', 'opencode'],
]

export const WORKS: [string, string, string][] = [
  ['review', 'Reviews', 'Reviewing PRs you were asked to look at, and explaining them'],
  ['revise', 'Your PRs', 'Working through review feedback on your own PRs'],
  ['exec', 'Tickets', 'Shipping Linear tickets as PRs (Ship)'],
  ['small', 'Quick calls', 'Small structured calls: next steps, turns, plans, the standup'],
]

export const tokens = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n)

const KIND_TONE: Record<Kind, string> = {
  claude: 'bg-wait/10 text-wait-text',
  openai: 'bg-ok/10 text-ok-text',
  llama: 'bg-run/10 text-run-text',
  copilot: 'bg-fg-3/10 text-fg-2',
  gemini: 'bg-accent/10 text-accent-text',
  opencode: 'bg-fg-3/10 text-fg-1',
}

/** Why an account can't take work now, in a few words; nothing when it can. */
export function blocked(a: AccountView): string {
  if (a.kind === 'openai' && a.openai === 'none') return 'not signed in'
  if ((a.kind === 'claude' || a.kind === 'gemini') && a.signedIn === false) return 'not signed in'
  if (a.kind === 'llama' && !a.llama?.up) return 'Ollama is not running'
  if (a.kind === 'llama' && a.llama?.pulling?.length) return `downloading ${a.llama.pulling.join(' and ')}`
  if (a.kind === 'llama' && a.llama && [a.models.large, a.models.small].some((m) => m && !hasModel(a.llama!.models, m)))
    return 'a chosen model is missing from its Ollama'
  if (a.plan) return `plan window spent until ${when(a.plan.w.resetsAt * 1000)}`
  if (a.limitedUntil) return `at its limit until ${when(a.limitedUntil)}`
  return a.available ? '' : (a.why ?? 'unavailable')
}

export const signedOut = (a: AccountView) =>
  ((a.kind === 'claude' || a.kind === 'gemini') && a.signedIn === false) || (a.kind === 'openai' && a.openai === 'none')

/** What a signed-out account would run on, in onboarding's words. */
export const SIGN_IN_HINT: Record<Kind, string> = {
  claude: 'Your claude.ai plan (Pro or Max)',
  openai: 'Your ChatGPT plan',
  llama: 'Local models through Ollama',
  copilot: 'Your GitHub Copilot plan',
  gemini: 'Your Google account (Gemini plan)',
  opencode: 'Any provider’s models, and its own free ones',
}

/** How each kind signs in, in two words: what the catalog says under its name when you add an account. */
export const SIGNS_IN: Record<Kind, string> = {
  claude: 'Browser sign-in or a setup token',
  openai: 'Browser sign-in or an API key',
  llama: 'An Ollama address, no sign-in',
  copilot: 'Its CLI on the machine',
  gemini: 'Google sign-in, per machine',
  opencode: 'API keys only, never a Claude or Google plan',
}
/** Above this many accounts the list is grouped by provider and gets its search and filter. */
const MANY = 6

/** Whose plan a Claude account spends, in one line: the login's email and tier, or what is known of a setup token. */
export function whoText(a: AccountView): string {
  const w = a.who
  if (!w) return a.builtIn ? `Your claude.ai sign-in (${inSettings('connections')})` : 'Signed in'
  const tier = w.tier ? ` · ${w.tier.charAt(0).toUpperCase()}${w.tier.slice(1)}` : ''
  if (a.signedIn === false) return 'Not signed in'
  if (!w.byToken) return w.email ? `${w.email}${tier}` : 'Signed in (no email reported)'
  const setOn = w.tokenSet ? new Date(w.tokenSet) : undefined
  const set =
    setOn && !Number.isNaN(setOn.getTime())
      ? `, set ${setOn.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}${w.tokenFrom && w.tokenFrom !== 'you' ? ` from ${w.tokenFrom}` : ''}`
      : ''
  // Anthropic doesn't name a token's owner: only a match with another account's usage places it (the line below)
  return `Setup token${set} · Anthropic doesn't show whose it is`
}

/** `list` with the item at `from` moved to `to`. */
export const moved = <T,>(list: T[], from: number, to: number) => {
  const next = [...list]
  const [x] = next.splice(from, 1)
  next.splice(to, 0, x)
  return next
}

export function Agents({
  toast,
  onConnections,
  compact,
}: {
  toast: Toast
  onConnections: () => void
  compact?: boolean
}) {
  const basic = useBasic()
  const [drag, setDrag] = useState<{ from: number; over: number }>()
  const { armed, arm } = useArm() // removing an account takes its sign-in with it: a second click
  const [v, setV] = useState<ProvidersView>()
  const [signing, setSigning] = useState<{ id: string; kind: Kind; url: string; code?: string }>()
  const [starting, setStarting] = useState<string>() // the account whose sign-in was just asked for: its button says so
  const [paste, setPaste] = useState('')
  const [notReady, setNotReady] = useState<Record<string, string[]>>({}) // each account's machines it doesn't work on (AccountMachines)
  // one account's own page (Settings → Accounts → an account), and which part of it
  const [open, setOpen] = useState<string>()
  const [sub, setSub] = useState<'overview' | 'models' | 'machines' | 'security'>('overview')
  // adding: first which provider (the catalog), then its name
  const [adding, setAdding] = useState<{ kind?: Kind; label: string; host: string; find: string }>()
  const [find, setFind] = useState('')
  const [show, setShow] = useState<'all' | 'ready' | 'off'>('all')
  // "does it answer?": one tiny question through the path a run takes, and what came back, shown under the account
  const [tested, setTested] = useState<
    Record<string, { busy?: boolean; ok?: boolean; text?: string; error?: string; ms?: number }>
  >({})
  const [failed, setFailed] = useState<Error>()
  const read = () => {
    setFailed(undefined)
    api('/providers').then(setV, setFailed)
  }
  useEffect(read, [])
  // an account's standing that changed on the server (a CLI found, a sign-in finished elsewhere) shows without a reload
  useLive(['/providers'], read)
  // signing in: check until it is done
  useEffect(() => {
    if (!signing) return
    const t = setInterval(
      () =>
        api('/providers').then((r: ProvidersView) => {
          setV(r)
          const l = r.login[signing.kind === 'openai' ? 'openai' : 'claude']
          if (l?.done) {
            setSigning(undefined)
            setPaste('')
            toast(l.ok ? 'Signed in' : 'The sign-in did not finish', l.ok ? 'ok' : 'error')
          }
        }),
      3000,
    )
    return () => clearInterval(t)
  }, [signing])
  if (!v) return <Skeleton rows={4} error={failed} retry={read} />
  const set = (body: object, msg: string) =>
    api('/providers', body).then(
      (r) => {
        setV(r as ProvidersView)
        toast(msg)
      },
      (e: Error) => toast(e.message, 'error'),
    )
  const test = (a: AccountView) => {
    setTested((t) => ({ ...t, [a.id]: { busy: true } }))
    api(`/providers/${encodeURIComponent(a.id)}/test`, {}).then(
      (r) => setTested((t) => ({ ...t, [a.id]: r })),
      (e: Error) => setTested((t) => ({ ...t, [a.id]: { ok: false, error: e.message } })),
    )
  }
  const signIn = (a: AccountView) => {
    // the tab opens now, while the click still counts (a popup opened after the call is blocked), then goes to claude.ai
    const tab = a.kind === 'claude' || a.kind === 'gemini' ? window.open('about:blank', '_blank') : null
    // the sign-in page takes a few seconds to come (the CLI starts, then asks): the new tab says so, never blank
    if (tab) {
      tab.document.title = 'Signing in…'
      tab.document.body.textContent = `Getting the sign-in page for ${a.label}. This takes a few seconds.`
      tab.document.body.style.cssText = 'font: 15px system-ui; margin: 3rem; color: #888; background: #111'
    }
    setStarting(a.id)
    api(`/accounts/${encodeURIComponent(a.id)}/login`, {}).then(
      (r: { url: string; code?: string }) => {
        setStarting(undefined)
        setSigning({ id: a.id, kind: a.kind, ...r })
        if (a.kind === 'claude' || a.kind === 'gemini') {
          if (tab) tab.location.href = r.url
          else window.open(r.url, '_blank')
        }
      },
      (e: Error) => {
        setStarting(undefined)
        tab?.close()
        toast(e.message, 'error')
      },
    )
  }
  const add = () =>
    adding &&
    api('/accounts', { kind: adding.kind, label: adding.label, host: adding.host || undefined }).then((r) => {
      setV(r as ProvidersView)
      setAdding(undefined)
      toast(`${adding.label} added: sign it in below`)
    })
  const remove = (a: AccountView) =>
    fetch(`/api/accounts/${encodeURIComponent(a.id)}`, { method: 'DELETE' })
      .then((r) => r.json())
      .then((r) => {
        if (r.error) throw new Error(r.error)
        setV(r)
        toast(`${a.label} removed`)
      })
  const signingSteps = (a: AccountView) =>
    signing?.id === a.id &&
    (signing.code ? (
      <p className="mt-2 text-small">
        Open{' '}
        <a href={signing.url} target="_blank" rel="noreferrer" className="font-medium text-accent-text hover:underline">
          {signing.url.replace('https://', '')}
        </a>{' '}
        and enter <b className="font-mono">{signing.code}</b>
      </p>
    ) : (
      <Cluster gap={2} className="mt-2 text-small">
        <span className="text-fg-2">
          {signing.kind === 'gemini'
            ? 'Sign in with Google in the tab that opened'
            : 'Approve it in the tab that opened'}{' '}
          (
          <a href={signing.url} target="_blank" rel="noreferrer" className="text-accent-text hover:underline">
            open again
          </a>
          ), then paste the code it shows:
        </span>
        <input
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
          className={`${input} w-56 font-mono`}
          aria-label="Sign-in code"
        />
        <ActBtn
          variant="primary"
          disabled={!paste.trim()}
          run={() =>
            signing.kind === 'gemini'
              ? api(`/accounts/${encodeURIComponent(a.id)}/gemini-code`, { code: paste }).then((r) => {
                  setV(r as ProvidersView)
                  setSigning(undefined)
                  setPaste('')
                  toast('Signed in with Google', 'ok')
                })
              : api('/claude-auth/finish', { input: paste }).then(() => {
                  toast('Code sent')
                })
          }
          className="shrink-0"
        >
          Send
        </ActBtn>
      </Cluster>
    ))
  const byId = new Map(v.accounts.map((a) => [a.id, a]))
  const kindName = (k: Kind) => KINDS.find(([x]) => x === k)![1]
  // the accounts by provider, in the catalog's order: how every picker and a long list show them
  const byKind = KINDS.flatMap(([k]) => v.accounts.filter((a) => a.kind === k))
  const ready = (a: AccountView) => !signedOut(a) && !blocked(a)
  const many = !compact && v.accounts.length > MANY
  const q = find.trim().toLowerCase()
  const listed = !many
    ? v.accounts
    : byKind.filter(
        (a) =>
          (show === 'all' || (show === 'ready') === ready(a)) &&
          (!q || `${a.label} ${kindName(a.kind)} ${accountLine(a)}`.toLowerCase().includes(q)),
      )
  const openA = !compact && open ? byId.get(open) : undefined
  if (openA) {
    const a = openA,
      keyed = !!a.fallbackToken?.everywhere
    const signable = a.kind === 'claude' || a.kind === 'openai'
    // Basic: Overview, plus Machines only while this account still needs signing in (that is where it happens)
    const SUBS = [
      { id: 'overview' as const, label: 'Overview' },
      ...(basic
        ? signable && (signedOut(a) || (notReady[a.id]?.length ?? 0) > 0)
          ? [{ id: 'machines' as const, label: 'Machines' }]
          : []
        : [
            { id: 'models' as const, label: 'Models' },
            ...(signable
              ? [
                  { id: 'machines' as const, label: 'Machines' },
                  { id: 'security' as const, label: 'Sync & security' },
                ]
              : []),
          ]),
    ]
    const at = SUBS.some((x) => x.id === sub) ? sub : 'overview'
    return (
      <div className="space-y-3">
        <Button
          variant="ghost"
          size="sm"
          icon={ArrowLeft}
          onClick={() => setOpen(undefined)}
          className="justify-self-start"
        >
          All accounts
        </Button>
        <header className="card flex items-start gap-3 px-4 py-3.5">
          <span
            className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-ctl text-small font-semibold ${KIND_TONE[a.kind]}`}
            aria-hidden
          >
            {KINDS.find(([k]) => k === a.kind)![1][0]}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <AccountName a={a} onSaved={read} />
              <StatusPill a={a} notReadyOn={notReady[a.id]} />
            </div>
            <p className="truncate text-meta text-fg-3">{accountLine(a)}</p>
            {a.id === 'claude' && (
              <div className="mt-0.5">
                <ClaudeAccount toast={toast} />
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {(signedOut(a) || (notReady[a.id]?.length ?? 0) > 0) &&
              signing?.id !== a.id &&
              (a.kind === 'gemini' ? (
                <Button variant="primary" onClick={() => signIn(a)} busy={starting === a.id} className="shrink-0">
                  Sign in with Google
                </Button>
              ) : (
                (a.kind === 'claude' || a.kind === 'openai') &&
                at !== 'machines' && (
                  <Button variant="primary" onClick={() => setSub('machines')} className="shrink-0">
                    Sign in
                  </Button>
                )
              ))}
            <Button
              variant="outline"
              onClick={() => test(a)}
              disabled={tested[a.id]?.busy}
              className="shrink-0 px-2"
              tip="Test: ask it one tiny question, the way a run would, and show what comes back"
              aria-label={`Test ${a.label}`}
            >
              {tested[a.id]?.busy ? <Spinner size="sm" /> : <Zap className="size-3.5" />}Test
            </Button>
            {!a.builtIn && (
              <ActBtn
                variant="outline"
                icon={Trash2}
                run={() => {
                  setOpen(undefined)
                  return remove(a)
                }}
                confirm={{
                  armed: armed === `rm-${a.id}`,
                  arm: (go) => arm(`rm-${a.id}`, go),
                  label: 'Confirm: remove',
                }}
                className="shrink-0 px-2 hover:text-fail-text"
                tip="Remove this account and its sign-in"
              >
                Remove
              </ActBtn>
            )}
          </div>
        </header>
        {tested[a.id] && !tested[a.id].busy && (
          <p
            className={`rounded-ctl px-2.5 py-1.5 text-meta [overflow-wrap:anywhere] ${tested[a.id].ok ? 'bg-ok/10 text-ok-text' : 'bg-fail/10 text-fail-text'}`}
          >
            {tested[a.id].ok
              ? `It answers (${((tested[a.id].ms ?? 0) / 1000).toFixed(1)}s): “${tested[a.id].text}”`
              : `It doesn't answer: ${tested[a.id].error}`}
          </p>
        )}
        {signing?.id === a.id && <div className="card px-4 pb-3 pt-1">{signingSteps(a)}</div>}
        {SUBS.length > 1 && (
          <Tabs size="sm" label="Account section" value={at} onChange={(x) => setSub(x)} options={SUBS} />
        )}
        {at === 'overview' && (
          <div className="card space-y-2.5 px-4 py-3.5 text-meta text-fg-3">
            {a.who?.samePlanAs && (
              <p className="rounded-ctl bg-wait/7 px-2.5 py-1.5 text-wait-text">
                Same claude.ai login as {a.who.samePlanAs}: runs on either spend one plan.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <AccountConnections a={a} first={byId.get('claude')} onMore={onConnections} />
              <Spent s={a.today} />
              {!basic && (
                <label className="ml-auto flex items-center gap-1.5">
                  Daily budget
                  <span className="flex items-center rounded-chip ring-1 ring-line focus-within:ring-accent/50">
                    <span className="pl-1.5 text-fg-4">$</span>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      defaultValue={v.budgets[a.id] ?? ''}
                      placeholder="none"
                      aria-label={`${a.label} daily budget in dollars`}
                      onBlur={(e) => {
                        const n = e.target.value === '' ? null : Number(e.target.value)
                        if (n !== (v.budgets[a.id] ?? null))
                          void set(
                            { budgets: { [a.id]: n } },
                            n == null ? `${a.label}: no budget` : `${a.label}: $${n} a day`,
                          )
                      }}
                      className="w-14 bg-transparent px-1 py-0.5 text-right tabular-nums text-fg-1 outline-none placeholder:text-fg-4"
                    />
                  </span>
                </label>
              )}
            </div>
          </div>
        )}
        {at === 'models' &&
          (a.kind !== 'llama' ? (
            <Group
              title="Which model does what"
              hint={`Each kind of work runs on its default until you pick one of the models ${a.label} offers.`}
            >
              <AccountModels a={a} set={set} startOpen />
            </Group>
          ) : (
            <div className="card px-4 py-3.5">
              {a.llama?.up ? (
                <LlamaModels a={a} set={set} />
              ) : (
                <p className="text-meta text-fg-3">Its Ollama isn&apos;t running: its models show once it is.</p>
              )}
            </div>
          ))}
        {at === 'machines' && (
          <AccountMachinesFor
            account={a.id}
            label={a.label}
            toast={toast}
            onNotReady={(ms) => setNotReady((x) => ({ ...x, [a.id]: ms }))}
          />
        )}
        {at === 'security' && <AccountSecurity account={a.id} kind={a.kind} keyed={keyed} />}
      </div>
    )
  }
  return (
    <>
      {/* compact (onboarding): the accounts alone, to sign in; the routing and limits wait in Settings */}
      {!compact && (
        <>
          {/* one line for what's off: who can't run, why, and who does the work instead */}
          {(() => {
            const out = [
              ...new Map(v.routing.filter((r) => r.using !== r.chosen || r.stuck).map((r) => [r.chosen, r])).values(),
            ]
            return (
              out.length > 0 && (
                <div className="space-y-1">
                  {out.map((r) => (
                    <div key={r.chosen} className="flex min-h-row-sm items-center gap-2 text-small text-fg-3">
                      <Dot tone="wait" />
                      <span className="min-w-0 truncate">
                        <span className="text-fg-1">{r.chosenLabel}</span> can't run: {blocked(byId.get(r.chosen)!)}.{' '}
                        {r.stuck ? 'Its work waits.' : `Fresh work goes to ${r.label} meanwhile.`}
                      </span>
                      <Tip
                        text={
                          r.stuck
                            ? 'Nothing set to stand in can take its work, so it waits.'
                            : `A run already on ${r.chosenLabel} moves only if it is out for more than half an hour.`
                        }
                      >
                        <Info aria-label="Details" className="size-3.5 shrink-0 text-fg-4" />
                      </Tip>
                    </div>
                  ))}
                </div>
              )
            )
          })()}
          {!basic && (
            <Stack as="section" gap={2}>
              <header>
                <h3 className="text-small font-semibold text-fg-1">Who does what</h3>
                <p className="text-meta text-fg-3">
                  The account each kind of work runs on. A continued session stays where it started.
                </p>
              </header>
              <div className="card divide-y divide-line">
                {WORKS.map(([w, title, hint]) => {
                  const chosen = v.use[w] ?? v.fallback[0] ?? 'claude',
                    r = v.routing.find((x) => x.work === w)
                  return (
                    <div key={w} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
                      <div className="min-w-0 flex-1 basis-64">
                        <div className="text-small font-medium text-fg-1">{title}</div>
                        <div className="text-meta text-fg-3">
                          {r && r.using !== r.chosen ? `Runs on ${r.label} for now` : hint}
                        </div>
                      </div>
                      <Select
                        label={`${title} runs on`}
                        value={chosen}
                        align="end"
                        onChange={(id) =>
                          id !== chosen && void set({ use: { [w]: id } }, `${title}: ${byId.get(id)?.label}`)
                        }
                        options={byKind.map((a) => ({
                          value: a.id,
                          label: a.label,
                          group: kindName(a.kind),
                          aside: signedOut(a) ? 'Signed out' : blocked(a) ? "Can't run now" : undefined,
                          disabled: signedOut(a) && a.id !== chosen,
                        }))}
                      />
                    </div>
                  )
                })}
              </div>
            </Stack>
          )}
        </>
      )}

      <section className="space-y-2">
        {!compact && (
          <header>
            <h3 className="text-small font-semibold text-fg-1">Accounts</h3>
            <p className="text-meta text-fg-3">
              Open one for its models, the machines it works on, and how its sign-in is kept and synced.
            </p>
          </header>
        )}
        {many && (
          <Cluster gap={2}>
            <SearchField value={find} onChange={setFind} label="Find an account" className="min-w-0 flex-1" />
            <Segmented
              size="sm"
              label="Show"
              value={show}
              onChange={setShow}
              options={[
                { id: 'all', label: `All ${v.accounts.length}` },
                { id: 'ready', label: `Ready ${v.accounts.filter(ready).length}`, dot: 'ok' },
                { id: 'off', label: `Can't run ${v.accounts.filter((a) => !ready(a)).length}`, dot: 'warn' },
              ]}
            />
          </Cluster>
        )}
        <div className={`grid ${many ? 'gap-0.5' : 'gap-2'}`}>
          {many && !listed.length && <p className="py-3 text-small text-fg-3">No account matches.</p>}
          {listed.map((a, i) =>
            !compact ? (
              <Fragment key={a.id}>
                {many && listed[i - 1]?.kind !== a.kind && (
                  <p className="label px-2 pt-3 text-fg-4">
                    {kindName(a.kind)}{' '}
                    <span className="tabular-nums">{listed.filter((x) => x.kind === a.kind).length}</span>
                  </p>
                )}
                <AccountRow
                  dense={many}
                  a={a}
                  onOpen={() => {
                    setOpen(a.id)
                    setSub('overview')
                  }}
                  onNotReady={(ms) => setNotReady((x) => ({ ...x, [a.id]: ms }))}
                />
              </Fragment>
            ) : (
              <div key={a.id} className={`card flex flex-col ${compact ? 'px-3.5 py-3' : 'px-4 py-3.5'}`}>
                <div className={`flex gap-3 ${compact ? 'items-center' : 'items-start'}`}>
                  <span
                    className={`${compact ? '' : 'mt-0.5'} flex size-8 shrink-0 items-center justify-center rounded-ctl text-small font-semibold ${KIND_TONE[a.kind]}`}
                    aria-hidden
                  >
                    {KINDS.find(([k]) => k === a.kind)![1][0]}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-body font-semibold text-fg-1">{a.label}</span>
                      {(!compact || !signedOut(a)) && <StatusPill a={a} notReadyOn={notReady[a.id]} />}
                    </div>
                    <div className="truncate text-meta text-fg-3" title={a.kind === 'claude' ? whoText(a) : undefined}>
                      {compact && signedOut(a)
                        ? SIGN_IN_HINT[a.kind]
                        : a.kind === 'claude'
                          ? whoText(a)
                          : a.kind === 'openai'
                            ? a.openai === 'none'
                              ? 'Not signed in'
                              : `${a.openai === 'chatgpt' ? 'ChatGPT plan' : 'API key, billed per token'} · agents ${a.models.large ?? 'its default'}, quick calls ${a.models.small}`
                            : a.kind === 'copilot'
                              ? a.available
                                ? `Your GitHub Copilot plan, through its CLI · model ${a.models.large ?? 'auto'} (auto: Copilot picks)`
                                : `Can't run now: ${a.why ?? 'checking its CLI'}`
                              : a.kind === 'gemini'
                                ? a.signedIn
                                  ? `Your Google account's Gemini plan, through the Gemini CLI · agents ${a.models.large ?? 'its default'}, quick calls ${a.models.small}`
                                  : 'Not signed in with Google'
                                : `${a.host ?? 'This machine'} · ${a.llama?.models.length ?? 0} model${a.llama?.models.length === 1 ? '' : 's'} · agents ${a.models.large ?? 'its default'}, quick calls ${a.models.small}`}
                    </div>
                    {a.id === 'claude' && !compact && (
                      <div className="mt-0.5">
                        <ClaudeAccount toast={toast} />
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {/* onboarding signs the built-in Claude in here too; Settings keeps its claude.ai/token switch (ClaudeAccount) */}
                    {((compact && a.kind === 'claude' && (!a.builtIn || signedOut(a))) ||
                      a.kind === 'openai' ||
                      a.kind === 'gemini') &&
                      signing?.id !== a.id &&
                      (signedOut(a) ? (
                        <Button
                          variant="primary"
                          onClick={() => signIn(a)}
                          busy={starting === a.id}
                          className="shrink-0"
                        >
                          Sign in
                        </Button>
                      ) : (
                        <Button
                          variant="outline"
                          onClick={() => signIn(a)}
                          className="shrink-0 px-2"
                          tip="Sign in again"
                          aria-label={`Sign ${a.label} in again`}
                        >
                          <RotateCcw className="size-3.5" />
                        </Button>
                      ))}
                    {!compact && (
                      <Button
                        variant="outline"
                        onClick={() => test(a)}
                        disabled={tested[a.id]?.busy}
                        className="shrink-0 px-2"
                        tip="Test: ask it one tiny question, the way a run would, and show what comes back"
                        aria-label={`Test ${a.label}`}
                      >
                        {tested[a.id]?.busy ? <Spinner size="sm" /> : <Zap className="size-3.5" />}
                      </Button>
                    )}
                    {!a.builtIn && (
                      <ActBtn
                        variant="outline"
                        icon={Trash2}
                        run={() => remove(a)}
                        confirm={{
                          armed: armed === `rm-${a.id}`,
                          arm: (go) => arm(`rm-${a.id}`, go),
                          label: 'Confirm',
                        }}
                        className="shrink-0 px-2 hover:text-fail-text"
                        aria-label={`Remove ${a.label}`}
                        tip="Remove this account and its sign-in"
                      >
                        {null}
                      </ActBtn>
                    )}
                  </div>
                </div>
                {tested[a.id] && !tested[a.id].busy && (
                  <p
                    className={`mt-2 rounded-ctl px-2.5 py-1.5 text-meta [overflow-wrap:anywhere] ${tested[a.id].ok ? 'bg-ok/10 text-ok-text' : 'bg-fail/10 text-fail-text'}`}
                  >
                    {tested[a.id].ok
                      ? `It answers (${((tested[a.id].ms ?? 0) / 1000).toFixed(1)}s): “${tested[a.id].text}”`
                      : `It doesn't answer: ${tested[a.id].error}`}
                  </p>
                )}
                {a.who?.samePlanAs && (
                  <p className="mt-2 rounded-ctl bg-wait/7 px-2.5 py-1.5 text-meta text-wait-text">
                    Same claude.ai login as {a.who.samePlanAs}: runs on either spend one plan.
                  </p>
                )}
                {signingSteps(a)}
                {/* a quiet footer: what it reaches, what it did today, and its cap; not while setting up */}
                {!compact && (
                  <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line pt-2.5 text-meta text-fg-3 [&:not(:first-child)]:mt-3">
                    <AccountConnections a={a} first={byId.get('claude')} onMore={onConnections} />
                    <Spent s={a.today} />
                    <label className="ml-auto flex items-center gap-1.5">
                      Daily budget
                      <span className="flex items-center rounded-chip ring-1 ring-line focus-within:ring-accent/50">
                        <span className="pl-1.5 text-fg-4">$</span>
                        <input
                          type="number"
                          min={0}
                          step={1}
                          defaultValue={v.budgets[a.id] ?? ''}
                          placeholder="none"
                          aria-label={`${a.label} daily budget in dollars`}
                          onBlur={(e) => {
                            const n = e.target.value === '' ? null : Number(e.target.value)
                            if (n !== (v.budgets[a.id] ?? null))
                              void set(
                                { budgets: { [a.id]: n } },
                                n == null ? `${a.label}: no budget` : `${a.label}: $${n} a day`,
                              )
                          }}
                          className="w-14 bg-transparent px-1 py-0.5 text-right tabular-nums text-fg-1 outline-none placeholder:text-fg-4"
                        />
                      </span>
                    </label>
                  </div>
                )}
                {/* which model each kind of work runs on here: inherited unless picked (Llama's are picked with its speed checks below) */}
                {!compact && a.kind !== 'llama' && <AccountModels a={a} set={set} />}
                {!compact && a.kind === 'llama' && a.llama?.up && (
                  <details className="group/models mt-2">
                    <summary className="flex cursor-pointer list-none items-center gap-1 text-meta font-medium text-fg-3 hover:text-fg-1">
                      <ChevronRight className="size-3.5 transition-transform group-open/models:rotate-90" />
                      Models and speed checks
                    </summary>
                    <div className="mt-2">
                      <LlamaModels a={a} set={set} />
                    </div>
                  </details>
                )}
              </div>
            ),
          )}
          {adding && !adding.kind ? (
            <Stack gap={2} className="card px-3.5 py-3">
              <Cluster gap={2}>
                <p className="min-w-0 flex-1 text-small font-medium text-fg-1">Which provider?</p>
                {KINDS.length > MANY && (
                  <SearchField
                    value={adding.find}
                    onChange={(t) => setAdding({ ...adding, find: t })}
                    label="Find a provider"
                  />
                )}
                <Button variant="ghost" onClick={() => setAdding(undefined)}>
                  Cancel
                </Button>
              </Cluster>
              <Grid gap={2} min="side">
                {KINDS.filter(([, l]) => l.toLowerCase().includes(adding.find.trim().toLowerCase())).map(([k, l]) => (
                  <div key={k} className="flex items-center gap-3 rounded-ctl px-2.5 py-2 ring-1 ring-line">
                    <span
                      className={`flex size-8 shrink-0 items-center justify-center rounded-ctl text-small font-semibold ${KIND_TONE[k]}`}
                      aria-hidden
                    >
                      {l[0]}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-small font-medium text-fg-1">
                        {l}
                        {v.accounts.some((a) => a.kind === k) && (
                          <span className="ml-2 text-meta font-normal text-fg-4">
                            {v.accounts.filter((a) => a.kind === k).length} added
                          </span>
                        )}
                      </span>
                      <span className="block truncate text-meta text-fg-3">{SIGN_IN_HINT[k]}</span>
                      <span className="block truncate text-meta text-fg-4">{SIGNS_IN[k]}</span>
                    </span>
                    <Button
                      variant="outline"
                      icon={Plus}
                      aria-label={`Add a ${l} account`}
                      onClick={() => setAdding({ ...adding, kind: k })}
                      className="shrink-0"
                    >
                      Add
                    </Button>
                  </div>
                ))}
              </Grid>
            </Stack>
          ) : adding ? (
            <Cluster gap={2} className="card col-span-2 px-3.5 py-3">
              <Button
                variant="outline"
                onClick={() => setAdding({ ...adding, kind: undefined })}
                tip="Choose another provider"
              >
                {kindName(adding.kind!)}
              </Button>
              <input
                autoFocus
                value={adding.label}
                onChange={(e) => setAdding({ ...adding, label: e.target.value })}
                placeholder={`${kindName(adding.kind!)} (${adding.kind === 'llama' ? 'on the desktop' : 'work'})`}
                className={`${input} w-52`}
                aria-label="Name"
              />
              {adding.kind === 'llama' && (
                <input
                  value={adding.host}
                  onChange={(e) => setAdding({ ...adding, host: e.target.value })}
                  placeholder="http://desktop:11434"
                  className={`${input} w-48 font-mono`}
                  aria-label="Ollama address"
                />
              )}
              <ActBtn
                variant="primary"
                icon={Plus}
                run={async () => {
                  await add()
                }}
                disabled={!adding.label.trim()}
                className="shrink-0"
              >
                Add
              </ActBtn>
              <Button variant="outline" onClick={() => setAdding(undefined)} className="shrink-0">
                Cancel
              </Button>
            </Cluster>
          ) : compact ? (
            <Button
              variant="ghost"
              icon={Plus}
              onClick={() => setAdding({ label: '', host: '', find: '' })}
              className="justify-self-start"
            >
              Add another account
            </Button>
          ) : (
            <div className="border-t border-line">
              <Button
                variant="ghost"
                icon={Plus}
                onClick={() => setAdding({ label: '', host: '', find: '' })}
                className="mt-2"
              >
                Add an account
              </Button>
            </div>
          )}
        </div>
      </section>

      {!compact && !basic && (
        <>
          <Group
            title="The order"
            hint="Work goes to the first account here that can take it, unless you picked one for that kind of work above; when that one can't run, the next here does. Agents pause when a Claude plan window is this full."
          >
            <Row
              icon={Gauge}
              title="Pause agents at"
              hint="Lower leaves room for your own Claude use. At 100%, a run stops wherever Claude refuses."
            >
              <Tabs
                size="sm"
                label="Pause agents at"
                value={String(v.stopAt)}
                onChange={(n) => void set({ stopAt: Number(n) }, `Agents now pause at ${n}% of a plan window`)}
                options={[...new Set([80, 90, 95, 99, 100, v.stopAt])]
                  .sort((a, b) => a - b)
                  .map((n) => ({
                    id: String(n),
                    label: `${n}%`,
                    title: n === 95 ? 'The default' : n === 100 ? 'Until Claude refuses' : undefined,
                  }))}
              />
            </Row>

            {/* the order, dragged by its grip (or Alt + ↑/↓ on a row): it shows where a row lands while it moves */}
            {(drag ? moved(v.fallback, drag.from, drag.over) : v.fallback).map((id, i) => {
              const a = byId.get(id)
              if (!a) return null
              const at = v.fallback.indexOf(id)
              const to = (n: number) => {
                if (n < 0 || n >= v.fallback.length || n === at) return
                void set({ fallback: moved(v.fallback, at, n) }, `${a.label} is now ${n + 1}. in the fallback order`)
              }
              return (
                <div
                  key={id}
                  draggable
                  tabIndex={0}
                  aria-label={`${i + 1}. ${a.label}: drag, or Alt + arrow keys, to move it`}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move'
                    e.dataTransfer.setData('text/plain', id)
                    setDrag({ from: at, over: at })
                  }}
                  onDragOver={(e) => {
                    e.preventDefault()
                    if (drag && drag.over !== i) setDrag({ ...drag, over: i })
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    if (drag) {
                      const { from, over } = drag
                      setDrag(undefined)
                      if (from !== over)
                        void set(
                          { fallback: moved(v.fallback, from, over) },
                          `${byId.get(v.fallback[from])?.label} is now ${over + 1}. in the fallback order`,
                        )
                    }
                  }}
                  onDragEnd={() => setDrag(undefined)}
                  onKeyDown={(e) => {
                    if (e.altKey && e.key === 'ArrowUp') {
                      e.preventDefault()
                      to(at - 1)
                    }
                    if (e.altKey && e.key === 'ArrowDown') {
                      e.preventDefault()
                      to(at + 1)
                    }
                  }}
                  className={`flex cursor-grab items-center gap-2 px-3.5 py-2 text-small outline-none transition-colors focus-visible:bg-accent/6 active:cursor-grabbing ${drag && v.fallback[drag.from] === id ? 'bg-accent/8 opacity-70' : ''}`}
                >
                  <GripVertical className="size-4 shrink-0 text-fg-4" aria-hidden />
                  <span className="w-5 text-right font-semibold tabular-nums text-fg-3">{i + 1}.</span>
                  <span className={`shrink-0 rounded-chip px-1.5 py-px text-micro font-semibold ${KIND_TONE[a.kind]}`}>
                    {KINDS.find(([k]) => k === a.kind)![1]}
                  </span>
                  <span className="font-medium">{a.label}</span>
                  <Button
                    variant="outline"
                    onClick={() => set({ fallback: v.fallback.filter((x) => x !== id) }, `${a.label} is no fallback`)}
                    aria-label={`Remove ${a.label} from the fallbacks`}
                    className="ml-auto shrink-0"
                  >
                    <X className="size-3.5" />
                  </Button>
                </div>
              )
            })}
            {v.accounts.some((a) => !v.fallback.includes(a.id)) && (
              <Cluster gap={2} className="px-3.5 py-2.5 text-small">
                <span className="text-fg-3">{v.fallback.length ? 'Add another' : 'Add a fallback'}</span>
                <Select
                  label="Add to the order"
                  placeholder="Choose an account"
                  value={undefined}
                  onChange={(id) =>
                    void set(
                      { fallback: [...v.fallback, id] },
                      `${byId.get(id)?.label} stands in when the chosen one can't`,
                    )
                  }
                  options={byKind
                    .filter((a) => !v.fallback.includes(a.id))
                    .map((a) => ({ value: a.id, label: a.label, group: kindName(a.kind) }))}
                />
              </Cluster>
            )}
          </Group>
        </>
      )}
    </>
  )
}

export type Conn = {
  name: string
  status: 'connected' | 'needs-auth' | 'failed'
  via: 'claude.ai' | 'claude code' | 'codex'
}

export const connCache = new Map<string, Conn[]>() // across tab switches: reading them starts every connector, which takes a while

/**
 * The connectors an account's runs can use, by where they come from, and (for any but the first account) the ones the
 * first has that this one lacks: what a run on it will have to do without.
 */
export function AccountConnections({ a, first, onMore }: { a: AccountView; first?: AccountView; onMore: () => void }) {
  const [list, setList] = useState<Conn[] | undefined>(connCache.get(a.id))
  const [busy, setBusy] = useState(false)
  const [firstList, setFirstList] = useState<Conn[] | undefined>(connCache.get('claude'))
  const read = (fresh = false) => {
    setBusy(true)
    return api(`/accounts/${encodeURIComponent(a.id)}/connections${fresh ? '?fresh=1' : ''}`)
      .then(
        (r: Conn[]) => {
          connCache.set(a.id, r)
          setList(r)
          if (a.id === 'claude') setFirstList(r)
        },
        () => {},
      )
      .finally(() => setBusy(false))
  }
  useEffect(() => {
    if (!list) void read()
    if (a.id !== 'claude' && !firstList && first)
      api('/accounts/claude/connections').then(
        (r: Conn[]) => {
          connCache.set('claude', r)
          setFirstList(r)
        },
        () => {},
      )
  }, [a.id])
  const bare = (n: string) => n.replace(/^claude\.ai /, '')
  const ok = new Set((list ?? []).filter((c) => c.status === 'connected').map((c) => bare(c.name)))
  const missing =
    a.id === 'claude' || !firstList || !list
      ? []
      : firstList.filter((c) => c.status === 'connected' && !ok.has(bare(c.name))).map((c) => bare(c.name))
  return (
    <Cluster gap={1.5} className="min-w-0">
      <PlugZap className="size-3.5 text-fg-4" />
      {list ? (
        <Button
          variant="bare"
          onClick={onMore}
          tip="See them in Connections"
          className="hover:text-fg-1 hover:underline"
        >
          {ok.size} of {list.length} connectors work
        </Button>
      ) : (
        <span className="text-fg-4">checking connectors…</span>
      )}
      {missing.length > 0 && (
        <span className="inline-flex items-center gap-1 text-wait-text">
          · {missing.length} missing
          <More>
            <p className="mb-1.5 font-medium text-fg-1">What Claude has and this one doesn’t</p>
            <p>{missing.join(', ')}</p>
            <p className="mt-1.5 text-fg-3">A run here works without them, and says so.</p>
          </More>
        </span>
      )}
      <Button
        variant="ghost"
        size="sm"
        icon={RotateCcw}
        label="Check the connectors again"
        busy={busy}
        onClick={() => void read(true)}
      />
    </Cluster>
  )
}

/** Today's use of an account: its runs, and dollars where known. */
export const Spent = ({ s }: { s?: Spend }) =>
  !s?.runs ? (
    <span className="text-fg-4">No runs today</span>
  ) : (
    <Tip text={`${tokens(s.input)} in · ${tokens(s.output)} out`}>
      <span className="tabular-nums">
        {s.runs} run{s.runs === 1 ? '' : 's'} today{s.usd ? ` · $${s.usd.toFixed(2)}` : ''}
      </span>
    </Tip>
  )

/** Whether an account takes work now, in one or two words; the full reason on hover. */
/** Who an account is, in one line: its login and plan, or how it runs. */
export function accountLine(a: AccountView): string {
  return a.kind === 'claude'
    ? whoText(a)
    : a.kind === 'openai'
      ? a.openai === 'none'
        ? 'Not signed in'
        : `${a.openai === 'chatgpt' ? 'ChatGPT plan' : 'API key, billed per token'} · agents ${a.models.large ?? 'its default'}, quick calls ${a.models.small}`
      : a.kind === 'copilot'
        ? a.available
          ? `Your GitHub Copilot plan, through its CLI · model ${a.models.large ?? 'auto'} (auto: Copilot picks)`
          : `Can't run now: ${a.why ?? 'checking its CLI'}`
        : a.kind === 'gemini'
          ? a.signedIn
            ? `Your Google account's Gemini plan, through the Gemini CLI · agents ${a.models.large ?? 'its default'}, quick calls ${a.models.small}`
            : 'Not signed in with Google'
          : a.kind === 'opencode'
            ? a.available
              ? `Through the opencode CLI, on API keys · agents ${a.models.large ?? 'its default'}, quick calls ${a.models.small}`
              : `Can't run now: ${a.why ?? 'checking its CLI'}`
            : `${a.host ?? 'This machine'} · ${a.llama?.models.length ?? 0} model${a.llama?.models.length === 1 ? '' : 's'} · agents ${a.models.large ?? 'its default'}, quick calls ${a.models.small}`
}

/** An account in the list: who it is, and whether it is ready on every machine; opens its page. */
export function AccountRow({
  a,
  onOpen,
  onNotReady,
  dense,
}: {
  a: AccountView
  onOpen: () => void
  onNotReady: (ms: string[]) => void
  /** one line a row, for a long list: the name, how it stands, then its line as far as it fits */
  dense?: boolean
}) {
  const perMachine = a.kind === 'claude' || a.kind === 'openai'
  const [m] = useAccountMachines(perMachine ? a.id : '')
  const off = perMachine ? notReadyOn(m) : []
  const key = off.join(',')
  useEffect(() => {
    if (m) onNotReady(off)
  }, [key, !!m])
  if (dense)
    return (
      <Button variant="row" onClick={onOpen} className="flex w-full items-center gap-2.5 px-2 text-left">
        <span
          className={`flex size-5 shrink-0 items-center justify-center rounded-chip text-micro font-semibold ${KIND_TONE[a.kind]}`}
          aria-hidden
        >
          {KINDS.find(([k]) => k === a.kind)![1][0]}
        </span>
        <span className="shrink-0 truncate text-small font-medium text-fg-1">{a.label}</span>
        <StatusPill a={a} notReadyOn={off} />
        <span className="min-w-0 flex-1 truncate text-right text-meta text-fg-3">{accountLine(a)}</span>
        <ChevronRight className="size-3.5 shrink-0 text-fg-4" />
      </Button>
    )
  return (
    <Button
      variant="bare"
      onClick={onOpen}
      className="card flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-hover"
    >
      <span
        className={`flex size-8 shrink-0 items-center justify-center rounded-ctl text-small font-semibold ${KIND_TONE[a.kind]}`}
        aria-hidden
      >
        {KINDS.find(([k]) => k === a.kind)![1][0]}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-body font-semibold text-fg-1">{a.label}</span>
          <StatusPill a={a} notReadyOn={off} />
        </span>
        <span className="block truncate text-meta text-fg-3">{accountLine(a)}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-fg-4" />
    </Button>
  )
}

export function StatusPill({ a, notReadyOn }: { a: AccountView; notReadyOn?: string[] }) {
  // ready means ready on every machine: one that can't run it says so first
  const why = notReadyOn?.length ? `Not signed in on ${notReadyOn.join(' and ')}: its work there waits` : blocked(a)
  const label = notReadyOn?.length
    ? `Not ready on ${notReadyOn.join(', ')}`
    : !why
      ? 'Ready'
      : /not signed in/.test(why)
        ? 'Signed out'
        : /not running/.test(why)
          ? 'Offline'
          : /downloading/.test(why)
            ? 'Downloading'
            : /missing/.test(why)
              ? 'Model missing'
              : /budget/.test(why)
                ? 'Over budget'
                : /CLI/.test(why)
                  ? 'Not ready'
                  : why.replace(/^(plan window spent|at its limit) until /, 'Paused until ')
  return (
    <Tip text={why || 'Can take work'}>
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2 py-px text-micro font-medium ${why ? 'bg-wait/10 text-wait-text' : 'bg-ok/10 text-ok-text'}`}
      >
        <span className={`size-1.5 rounded-full ${why ? 'bg-wait' : 'bg-ok'}`} />
        {label}
      </span>
    </Tip>
  )
}

export type OllamaCheck = {
  model: string
  error?: string
  seconds?: number
  writingPerSecond?: number
  loaded?: { name: string; onGpu: number }[]
}

export const isCloud = (m: string) => /cloud$/.test(m)

export const hasModel = (list: string[], m?: string) => !!m && list.some((x) => x === m || x === `${m}:latest`)

/** What a speed check found, in a few words: how fast, and where it ran (Ollama Cloud, or how much on the GPU). */
export function Checked({ r }: { r?: OllamaCheck | 'checking' }) {
  if (!r) return null
  if (r === 'checking')
    return (
      <span className="inline-flex items-center gap-1 text-fg-3">
        <Spinner size="xs" />
        checking…
      </span>
    )
  if (r.error)
    return (
      <span className="text-wait-text">
        {/not included in your free usage/.test(r.error) ? (
          <>
            Not in your Ollama Cloud plan ·{' '}
            <a href="https://ollama.com/upgrade" target="_blank" rel="noreferrer" className="underline">
              upgrade
            </a>
          </>
        ) : /unauthori[sz]ed|sign ?in/i.test(r.error) ? (
          'Ollama Cloud: not signed in (ollama signin, where Ollama runs)'
        ) : /timeout|aborted/i.test(r.error) ? (
          'no answer in 3 minutes (busy with other work, or too slow here)'
        ) : (
          r.error.slice(0, 140)
        )}
      </span>
    )
  const gpu = r.loaded?.find((m) => m.name === r.model)?.onGpu
  return (
    <span className="tabular-nums text-fg-3">
      answered in {r.seconds}s{r.writingPerSecond ? ` · writes ${r.writingPerSecond}/s` : ''}
      {isCloud(r.model) ? '' : gpu ? ` · ${gpu}% on the GPU` : ' · on the CPU'}
    </span>
  )
}

/** A Llama account's models, from its Ollama: large for agents, small for quick calls, each on this machine or on Ollama
 * Cloud. A speed check for each, and an Ollama Cloud model tried before it is chosen (the free plan takes only a few). */
export function LlamaModels({ a, set }: { a: AccountView; set: (b: object, m: string) => void }) {
  const [checks, setChecks] = useState<Record<string, OllamaCheck | 'checking'>>({})
  const [other, setOther] = useState('')
  const all = a.llama?.models ?? []
  const here = a.host ? 'On its machine' : 'On this machine'
  const check = (model: string, q: string) => {
    setChecks((c) => ({ ...c, [model]: 'checking' }))
    return api(`/ollama/check?account=${encodeURIComponent(a.id)}&${q}`).then(
      (r: OllamaCheck) => setChecks((c) => ({ ...c, [model]: r })),
      (e: Error) => setChecks((c) => ({ ...c, [model]: { model, error: e.message } })),
    )
  }
  const use = (size: 'large' | 'small', m: string) =>
    set({ models: { [a.id]: { [size]: m } } }, `${a.label} ${size === 'large' ? 'agents' : 'quick calls'}: ${m}`)
  const tried = other.trim() ? checks[other.trim()] : undefined
  const triedOk = !!tried && tried !== 'checking' && !tried.error
  return (
    <Stack gap={1.5} className="basis-full rounded-ctl bg-fill/60 px-3 py-2.5 text-small">
      {(
        [
          ['large', 'Agents'],
          ['small', 'Quick calls'],
        ] as const
      ).map(([size, title]) => {
        const now = a.models[size] ?? ''
        const opts = (cloud: boolean) => [...new Set([now, ...all].filter((m) => m && isCloud(m) === cloud))]
        return (
          <Cluster gap={2} key={size}>
            <span className="w-20 shrink-0 font-medium text-fg-2 ">{title}</span>
            <Pick
              className="min-w-0 flex-1"
              label={`${a.label} ${title}: model`}
              value={now}
              onChange={(m) => m !== now && use(size, m)}
              options={[...opts(true), ...opts(false)].map((m) => ({
                value: m,
                mono: true,
                label: `${m}${hasModel(all, m) ? '' : ' (missing)'}`,
                hint: `${isCloud(m) ? 'Ollama Cloud' : here}${hasModel(all, m) ? '' : ' · not pulled yet'}`,
              }))}
            />
            <Button
              variant="outline"
              onClick={() => check(now, `size=${size}`)}
              disabled={checks[now] === 'checking'}
              className="shrink-0"
            >
              <Zap className="size-3.5" />
              Check speed
            </Button>
            <Checked r={checks[now]} />
          </Cluster>
        )
      })}
      <Cluster gap={2} className="border-t border-line pt-2">
        <span className="w-20 shrink-0 font-medium text-fg-2 ">Try a model</span>
        <input
          value={other}
          onChange={(e) => setOther(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && other.trim()) void check(other.trim(), `model=${encodeURIComponent(other.trim())}`)
          }}
          placeholder="gemma4:31b-cloud"
          aria-label="Model to try"
          className={`${input} w-52 font-mono text-small`}
        />
        <Button
          variant="outline"
          disabled={!other.trim() || tried === 'checking'}
          onClick={() => check(other.trim(), `model=${encodeURIComponent(other.trim())}`)}
          className="shrink-0"
        >
          Try
        </Button>
        {triedOk && (
          <>
            <Button variant="primary" onClick={() => use('large', other.trim())} className="shrink-0">
              Use for agents
            </Button>
            <Button variant="outline" onClick={() => use('small', other.trim())} className="shrink-0">
              For quick calls
            </Button>
          </>
        )}
        <Checked r={tried} />
        <a
          href="https://ollama.com/search?c=cloud"
          target="_blank"
          rel="noreferrer"
          className="ml-auto inline-flex items-center gap-1 text-accent-text hover:underline"
        >
          Ollama Cloud models
          <ExternalLink className="size-3" />
        </a>
      </Cluster>
    </Stack>
  )
}

// --- each account's use, a tab each: its plan windows (Claude's and Codex's), and a week of tokens, dollars and runs

export type Window = { used: number; resetsAt: number }

export type AccountUse = {
  id: string
  label: string
  kind: Kind
  using: boolean
  windows?: { five?: Window; seven?: Window; at?: string }
  days: { day: string; usd: number; input: number; output: number; runs: number }[]
  ollama?: { up: boolean; loaded: string[] }
}

export const resetsAt = (sec: number) =>
  new Date(sec * 1000).toLocaleString(
    'en-GB',
    new Date(sec * 1000).toDateString() === new Date().toDateString()
      ? { hour: '2-digit', minute: '2-digit' }
      : { weekday: 'short', hour: '2-digit', minute: '2-digit' },
  )

export function AccountUsage() {
  const [all, setAll] = useState<AccountUse[]>()
  const [tab, setTab] = useState<string>()
  useLive(['/usage/accounts'], () =>
    api('/usage/accounts').then(
      (r: AccountUse[]) => {
        setAll(r)
        setTab((t) => t ?? r.find((a) => a.using)?.id ?? r[0]?.id)
      },
      () => {},
    ),
  )
  if (!all?.length) return null
  const a = all.find((x) => x.id === tab) ?? all[0]
  const sum = (k: 'usd' | 'input' | 'output' | 'runs') => a.days.reduce((n, d) => n + d[k], 0)
  const today = a.days.at(-1)!
  const live = (w?: Window) => (w && w.resetsAt * 1000 > Date.now() ? w : undefined)
  const bar = (title: string, w?: Window) => (
    <div className="min-w-0 flex-1 basis-40 rounded-ctl py-2.5 pr-3">
      <div className="flex items-baseline justify-between text-small">
        <span className="font-medium text-fg-2 ">{title}</span>
        <span className="font-mono font-semibold tabular-nums">{live(w) ? `${Math.round(w!.used * 100)}%` : '–'}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-fill-strong">
        <div
          className={`h-full rounded-full ${(live(w)?.used ?? 0) >= 0.95 ? 'bg-fail' : (live(w)?.used ?? 0) >= 0.8 ? 'bg-wait' : 'bg-accent'}`}
          style={{ width: `${Math.max(2, (live(w)?.used ?? 0) * 100)}%` }}
        />
      </div>
      <div className="mt-1 text-meta text-fg-3">
        {live(w) ? `resets ${resetsAt(w!.resetsAt)}` : 'no report yet: it shows after its next run'}
      </div>
    </div>
  )
  const stat = (label: string, value: string) => (
    <div className="min-w-0">
      <div className="text-meta text-fg-3">{label}</div>
      <div className="font-mono text-body font-semibold tabular-nums">{value}</div>
    </div>
  )
  return (
    <Group
      title="Accounts"
      hint={a.using ? `${a.label}: agents run on it now.` : `${a.label}: agents do not run on it now.`}
    >
      <div className="pt-3">
        <Tabs
          as="tab"
          label="Account"
          value={a.id}
          onChange={setTab}
          options={all.map((x) => ({ id: x.id, label: x.label }))}
        />
      </div>
      <div className="space-y-3 py-3">
        {a.kind === 'llama' ? (
          <p className="text-small text-fg-3">
            {a.ollama?.up
              ? a.ollama.loaded.length
                ? `Running ${a.ollama.loaded.join(', ')}`
                : 'Ollama is up, no model loaded'
              : 'Ollama is not running'}{' '}
            · local models have no plan limits
          </p>
        ) : (
          <Cluster gap={2} align="stretch">
            {bar(a.kind === 'claude' ? 'Session (5 hours)' : 'Session (5 hours)', a.windows?.five)}
            {bar('Week (7 days)', a.windows?.seven)}
          </Cluster>
        )}
        <div className="grid grid-cols-4 gap-x-4">
          {stat('Today', `${tokensShort(today.input + today.output)} tokens`)}
          {stat('Runs today', String(today.runs))}
          {stat('7 days', `${tokensShort(sum('input') + sum('output'))} tokens`)}
          {stat(
            a.kind === 'llama' || (a.kind === 'openai' && !sum('usd')) ? 'Runs, 7 days' : 'Spent, 7 days',
            a.kind === 'llama' || (a.kind === 'openai' && !sum('usd'))
              ? String(sum('runs'))
              : `$${sum('usd').toFixed(2)}`,
          )}
        </div>
      </div>
    </Group>
  )
}

const tokensShort = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n)

// --- the organization's skills --------------------------------------------------------------------

// each kind of work an account can run, what it inherits when nothing is picked, and whether the kind takes it
export const MODEL_KINDS: {
  slot: 'large' | 'planner' | 'reading' | 'small' | 'subagents'
  label: string
  hint: string
  inherit: string
  claudeOnly?: boolean
}[] = [
  {
    slot: 'large',
    label: 'Agents',
    hint: 'Reviews, revisions, Ship runs, explanations: most of the tokens. On Claude, Sonnet unless you pick another',
    inherit: 'Sonnet on Claude, else its default',
  },
  {
    slot: 'subagents',
    label: 'Subagents',
    hint: 'What an agent’s own helpers run on (searches, fan-outs). A skill’s agent that names its model keeps it',
    inherit: 'Haiku',
    claudeOnly: true,
  },
  { slot: 'planner', label: 'Plans', hint: 'Breaking a brief down into a project', inherit: 'Opus', claudeOnly: true },
  {
    slot: 'reading',
    label: 'Deeper reads',
    hint: 'The stack’s check and answer, the business lens, discussions, skill reviews',
    inherit: 'Sonnet',
    claudeOnly: true,
  },
  {
    slot: 'small',
    label: 'Quick calls',
    hint: 'Next steps, turns, briefs, the standup, the stack tour',
    inherit: 'its default',
  },
]

/**
 * An account's Models, folded: each kind of work inherits until you pick one of the models this account offers (read
 * from the tool where it can list them). Nothing is assumed about which tool the account is.
 */
export function AccountModels({
  a,
  set,
  startOpen,
}: {
  a: AccountView
  set: (b: object, m: string) => void
  startOpen?: boolean
}) {
  const [open, setOpen] = useState(!!startOpen)
  const q = useApi<{ models: { id: string; label: string }[]; picked: Record<string, string> }>(
    open ? `/accounts/${encodeURIComponent(a.id)}/models` : undefined,
  )
  const picked = q.data?.picked ?? {}
  const kinds = MODEL_KINDS.filter((k) => !k.claudeOnly || a.kind === 'claude')
  const pick = (slot: string, label: string, m: string, name: string) => {
    set({ models: { [a.id]: { [slot]: m } } }, `${a.label} · ${label}: ${m ? name : 'back to the default'}`)
    void q.refetch()
  }
  const shown = Object.values(picked).filter(Boolean).length
  const rows = !q.data ? (
    <p className="px-3.5 py-3 text-meta text-fg-3">
      {q.isError
        ? 'Couldn’t read the models this account offers: every kind of work uses its default.'
        : 'Reading the models this account offers…'}
    </p>
  ) : (
    <>
      {kinds.map((k) => {
        const cur = picked[k.slot] ?? ''
        const offered = q.data!.models
        const list = offered.some((m) => m.id === cur) || !cur ? offered : [...offered, { id: cur, label: cur }]
        const opts = [{ id: '', label: 'Default' }, ...list]
        return (
          <div key={k.slot} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-3.5 py-3">
            <div className="min-w-0 flex-1 basis-56">
              <p className="text-small font-medium text-fg-1">{k.label}</p>
              <p className="text-meta leading-snug text-fg-3">
                {k.hint}. Default: {k.inherit}.
              </p>
            </div>
            <Pick
              className="justify-end"
              label={`${a.label}: ${k.label}`}
              value={cur}
              options={opts.map((m) => ({ value: m.id, label: m.label, hint: m.id ? undefined : `Uses ${k.inherit}` }))}
              onChange={(id) => {
                const m = opts.find((x) => x.id === id)!
                if (cur !== id) pick(k.slot, k.label, id, m.label)
              }}
            />
          </div>
        )
      })}
      {!q.data.models.length && (
        <p className="px-3.5 py-3 text-meta text-fg-4">
          This account can’t list its models right now: every kind of work uses its default.
        </p>
      )}
    </>
  )
  // its own page: the rows as they are. A card in the list: folded under one line
  if (startOpen) return <div className="divide-y divide-line">{rows}</div>
  return (
    <details className="group/am mt-2" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="flex cursor-pointer list-none items-center gap-1 text-meta font-medium text-fg-3 hover:text-fg-1">
        <ChevronRight className="size-3.5 transition-transform group-open/am:rotate-90" />
        Models<span className="font-normal text-fg-4">{shown ? `· ${shown} picked` : '· all default'}</span>
      </summary>
      {open && <div className="mt-2 divide-y divide-line rounded-ctl ">{rows}</div>}
    </details>
  )
}

/** An account's name, and renaming it in place: the name alone changes, never what the account is or signs in as. */
function AccountName({ a, onSaved }: { a: AccountView; onSaved: () => void }) {
  const [name, setName] = useState<string>()
  const save = useAct((label: string) =>
    api(`/accounts/${encodeURIComponent(a.id)}/label`, { label }).then(() => {
      onSaved()
      setName(undefined)
    }),
  )
  if (name === undefined)
    return (
      <>
        <h3 className="truncate text-body font-semibold text-fg-1">{a.label}</h3>
        <Button variant="ghost" size="sm" icon={Pencil} label="Rename" onClick={() => setName(a.label)} />
      </>
    )
  const next = name.trim(),
    ok = !!next && next !== a.label
  return (
    <>
      <input
        autoFocus
        value={name}
        maxLength={40}
        onChange={(e) => setName(e.target.value)}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && ok) void save.run(next)
          if (e.key === 'Escape') {
            e.stopPropagation()
            save.reset()
            setName(undefined)
          }
        }}
        className={`${input} w-52`}
        aria-label="Account name"
      />
      <Button variant="primary" size="sm" act={save} onClick={() => void save.run(next)} disabled={!ok}>
        Save
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          save.reset()
          setName(undefined)
        }}
      >
        Cancel
      </Button>
    </>
  )
}
