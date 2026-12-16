import {
  ArrowLeft,
  ChevronRight,
  Check,
  GripVertical,
  ExternalLink,
  Plus,
  RotateCcw,
  Gauge,
  PlugZap,
  Trash2,
  X,
  Zap,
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
import { Group, input, More, Row } from '../ui/settings.tsx'
import { ActBtn, Button } from '../design/Button.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { type Toast, when } from './shared.ts'

export type Kind = 'claude' | 'openai' | 'llama' | 'copilot' | 'gemini'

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
]

export const WORKS: [string, string, string][] = [
  ['review', 'Reviews', 'Reviewing PRs you were asked to look at, and explaining them'],
  ['revise', 'Your PRs', 'Working through review feedback on your own PRs'],
  ['exec', 'Tickets', 'Shipping Linear tickets as PRs (Ship)'],
  ['small', 'Quick calls', 'Small structured calls: next steps, turns, plans, the standup'],
]

export const tokens = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n)

export const KIND_TONE: Record<Kind, string> = {
  claude: 'bg-wait/10 text-wait-text ring-wait/20',
  openai: 'bg-ok/10 text-ok-text ring-ok/20',
  llama: 'bg-run/10 text-run-text ring-run/20',
  copilot: 'bg-fg-3/10 text-fg-2 ring-zinc-500/25',
  gemini: 'bg-accent/10 text-accent-text ring-accent/20',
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
}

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
  const [paste, setPaste] = useState('')
  const [notReady, setNotReady] = useState<Record<string, string[]>>({}) // each account's machines it doesn't work on (AccountMachines)
  // one account's own page (Settings → Accounts → an account), and which part of it
  const [open, setOpen] = useState<string>()
  const [sub, setSub] = useState<'overview' | 'models' | 'machines' | 'security'>('overview')
  const [adding, setAdding] = useState<{ kind: Kind; label: string; host: string }>()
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
    api(`/accounts/${encodeURIComponent(a.id)}/login`, {}).then(
      (r: { url: string; code?: string }) => {
        setSigning({ id: a.id, kind: a.kind, ...r })
        if (a.kind === 'claude' || a.kind === 'gemini') {
          if (tab) tab.location.href = r.url
          else window.open(r.url, '_blank')
        }
      },
      (e: Error) => {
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
      <div className="mt-2 flex flex-wrap items-center gap-2 text-small">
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
      </div>
    ))
  const byId = new Map(v.accounts.map((a) => [a.id, a]))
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
          variant="bare"
          onClick={() => setOpen(undefined)}
          className="inline-flex items-center gap-1 text-meta font-medium text-fg-3 hover:text-fg-1"
        >
          <ArrowLeft className="size-3.5" />
          All accounts
        </Button>
        <header className="card flex items-start gap-3 px-4 py-3.5">
          <span
            className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-ctl text-small font-semibold ring-1 ring-inset ${KIND_TONE[a.kind]}`}
            aria-hidden
          >
            {KINDS.find(([k]) => k === a.kind)![1][0]}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <h3 className="truncate text-body font-semibold text-fg-1">{a.label}</h3>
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
                <Button variant="primary" onClick={() => signIn(a)} className="shrink-0">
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
            className={`rounded-ctl px-2.5 py-1.5 text-meta ring-1 [overflow-wrap:anywhere] ${tested[a.id].ok ? 'bg-ok/10 text-ok-text ring-ok/20' : 'bg-fail/10 text-fail-text ring-fail/20'}`}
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
              <p className="rounded-ctl bg-wait/7 px-2.5 py-1.5 text-wait-text ring-1 ring-wait/20">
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
                <p className="rounded-ctl bg-wait/7 px-3.5 py-2.5 text-small text-wait-text ring-1 ring-wait/20">
                  {out.map((r) => (
                    <span key={r.chosen} className="block">
                      <b>{r.chosenLabel}</b> can't run: {blocked(byId.get(r.chosen)!)}.{' '}
                      {r.stuck ? (
                        'Its work waits: nothing set to stand in can take it.'
                      ) : (
                        <>
                          Fresh work goes to <b>{r.label}</b> meanwhile; a run already on {r.chosenLabel} moves only if
                          it's out for more than half an hour.
                        </>
                      )}
                    </span>
                  ))}
                </p>
              )
            )
          })()}
          {!basic && (
            <section className="space-y-2">
              <header className="px-0.5">
                <h3 className="text-small font-semibold text-fg-1">Who does what</h3>
                <p className="text-meta text-fg-3">
                  The account each kind of work runs on. A continued session stays where it started.
                </p>
              </header>
              <div className="card overflow-x-auto">
                <table className="w-full table-fixed border-collapse text-small">
                  <thead>
                    <tr className="border-b border-line">
                      <th className="w-[34%] px-4 py-2.5 text-left font-normal text-fg-4" />
                      {v.accounts.map((a) => (
                        <th key={a.id} className="min-w-0 px-1 py-2.5 text-center font-medium text-fg-2">
                          <span className="inline-flex max-w-full flex-col items-center gap-1">
                            <span
                              className={`flex size-6 items-center justify-center rounded-chip text-micro font-semibold ring-1 ring-inset ${KIND_TONE[a.kind]}`}
                            >
                              {KINDS.find(([k]) => k === a.kind)![1][0]}
                            </span>
                            <span className="max-w-full truncate text-meta" title={a.label}>
                              {a.label}
                            </span>
                            <span
                              className={`size-1.5 rounded-full ${blocked(a) ? 'bg-wait' : 'bg-ok'}`}
                              title={blocked(a) || 'Can take work'}
                            />
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {WORKS.map(([w, title, hint]) => {
                      const chosen = v.use[w] ?? v.fallback[0] ?? 'claude',
                        r = v.routing.find((x) => x.work === w)
                      return (
                        <tr key={w} className="hover:bg-hover/50">
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-fg-1">{title}</div>
                            <div className="text-meta text-fg-3">
                              {r && r.using !== r.chosen ? (
                                <span className="text-wait-text">Runs on {r.label} for now</span>
                              ) : (
                                hint
                              )}
                            </div>
                          </td>
                          {v.accounts.map((a) => {
                            const on = chosen === a.id,
                              off = a.kind === 'openai' && a.openai === 'none' && !on
                            return (
                              <td key={a.id} className="px-2 py-2.5 text-center">
                                <Button
                                  variant="bare"
                                  role="radio"
                                  aria-checked={on}
                                  disabled={off}
                                  aria-label={`${title} on ${a.label}`}
                                  tip={
                                    off
                                      ? 'Sign it in first'
                                      : on
                                        ? `${title} runs on ${a.label}`
                                        : `Run ${title.toLowerCase()} on ${a.label}`
                                  }
                                  onClick={() => !on && set({ use: { [w]: a.id } }, `${title}: ${a.label}`)}
                                  className={`inline-flex size-5 items-center justify-center rounded-full transition-all disabled:opacity-25 ${on ? 'bg-accent text-on-accent shadow-[0_0_0_4px_var(--accent-soft)]' : 'ring-1 ring-line-strong hover:ring-accent/60'}`}
                                >
                                  {on && <Check className="size-3" />}
                                </Button>
                              </td>
                            )
                          })}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}

      <section className="space-y-2">
        {!compact && (
          <header className="px-0.5">
            <h3 className="text-small font-semibold text-fg-1">Accounts</h3>
            <p className="text-meta text-fg-3">
              Open one for its models, the machines it works on, and how its sign-in is kept and synced.
            </p>
          </header>
        )}
        <div className={`grid ${compact ? 'gap-2' : 'gap-2'}`}>
          {v.accounts.map((a) =>
            !compact ? (
              <AccountRow
                key={a.id}
                a={a}
                onOpen={() => {
                  setOpen(a.id)
                  setSub('overview')
                }}
                onNotReady={(ms) => setNotReady((x) => ({ ...x, [a.id]: ms }))}
              />
            ) : (
              <div key={a.id} className={`card flex flex-col ${compact ? 'px-3.5 py-3' : 'px-4 py-3.5'}`}>
                <div className={`flex gap-3 ${compact ? 'items-center' : 'items-start'}`}>
                  <span
                    className={`${compact ? '' : 'mt-0.5'} flex size-8 shrink-0 items-center justify-center rounded-ctl text-small font-semibold ring-1 ring-inset ${KIND_TONE[a.kind]}`}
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
                        <Button variant="primary" onClick={() => signIn(a)} className="shrink-0">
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
                    className={`mt-2 rounded-ctl px-2.5 py-1.5 text-meta ring-1 [overflow-wrap:anywhere] ${tested[a.id].ok ? 'bg-ok/10 text-ok-text ring-ok/20' : 'bg-fail/10 text-fail-text ring-fail/20'}`}
                  >
                    {tested[a.id].ok
                      ? `It answers (${((tested[a.id].ms ?? 0) / 1000).toFixed(1)}s): “${tested[a.id].text}”`
                      : `It doesn't answer: ${tested[a.id].error}`}
                  </p>
                )}
                {a.who?.samePlanAs && (
                  <p className="mt-2 rounded-ctl bg-wait/7 px-2.5 py-1.5 text-meta text-wait-text ring-1 ring-wait/20">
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
          {adding ? (
            <div className="card flex flex-wrap items-center gap-2 px-3.5 py-3 md:col-span-2">
              <Tabs
                size="sm"
                label="Kind"
                value={adding.kind}
                onChange={(k) => setAdding({ ...adding, kind: k })}
                options={KINDS.map(([k, label]) => ({ id: k, label }))}
              />
              <input
                autoFocus
                value={adding.label}
                onChange={(e) => setAdding({ ...adding, label: e.target.value })}
                placeholder={
                  adding.kind === 'claude'
                    ? 'Claude (personal)'
                    : adding.kind === 'openai'
                      ? 'OpenAI (work)'
                      : adding.kind === 'gemini'
                        ? 'Gemini (Google account)'
                        : 'Llama on the desktop'
                }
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
            </div>
          ) : compact ? (
            <Button
              variant="bare"
              onClick={() => setAdding({ kind: 'claude', label: '', host: '' })}
              className="inline-flex items-center gap-1.5 justify-self-start rounded-chip px-1 py-1 text-small font-medium text-fg-3 transition-colors hover:text-fg-1"
            >
              <Plus className="size-3.5" />
              Add another account
            </Button>
          ) : (
            <Button
              variant="bare"
              onClick={() => setAdding({ kind: 'claude', label: '', host: '' })}
              className="flex min-h-24 w-full items-center justify-center gap-3 rounded-card border border-dashed border-line-strong px-4 py-3 text-small font-medium text-fg-3 transition-colors hover:border-accent/50 hover:bg-hover hover:text-fg-1"
            >
              <span className="flex size-8 items-center justify-center rounded-ctl border border-dashed border-line">
                <Plus className="size-3.5" />
              </span>
              Add an account
            </Button>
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
                  <span
                    className={`shrink-0 rounded-chip px-1.5 py-px text-micro font-semibold ring-1 ring-inset ${KIND_TONE[a.kind]}`}
                  >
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
              <div className="flex flex-wrap items-center gap-2 px-3.5 py-2.5 text-small">
                <span className="text-fg-3">{v.fallback.length ? 'Add another' : 'Add a fallback'}</span>
                {v.accounts
                  .filter((a) => !v.fallback.includes(a.id))
                  .map((a) => (
                    <Button
                      variant="outline"
                      key={a.id}
                      onClick={() =>
                        set({ fallback: [...v.fallback, a.id] }, `${a.label} stands in when the chosen one can't`)
                      }
                      className="shrink-0"
                    >
                      <Plus className="size-3.5" />
                      {a.label}
                    </Button>
                  ))}
              </div>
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
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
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
        variant="bare"
        onClick={() => void read(true)}
        disabled={busy}
        tip="Refresh"
        aria-label="Check the connectors again"
        className="rounded p-0.5 text-fg-4 hover:text-fg-1 disabled:opacity-40"
      >
        <RotateCcw className={`size-3 ${busy ? 'animate-spin' : ''}`} />
      </Button>
    </div>
  )
}

/** Today's use of an account: its runs, and dollars where known. */
export const Spent = ({ s }: { s?: Spend }) =>
  !s?.runs ? (
    <span className="text-fg-4">No runs today</span>
  ) : (
    <span className="tabular-nums" title={`${tokens(s.input)} in · ${tokens(s.output)} out`}>
      {s.runs} run{s.runs === 1 ? '' : 's'} today{s.usd ? ` · $${s.usd.toFixed(2)}` : ''}
    </span>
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
          : `${a.host ?? 'This machine'} · ${a.llama?.models.length ?? 0} model${a.llama?.models.length === 1 ? '' : 's'} · agents ${a.models.large ?? 'its default'}, quick calls ${a.models.small}`
}

/** An account in the list: who it is, and whether it is ready on every machine; opens its page. */
export function AccountRow({
  a,
  onOpen,
  onNotReady,
}: {
  a: AccountView
  onOpen: () => void
  onNotReady: (ms: string[]) => void
}) {
  const perMachine = a.kind === 'claude' || a.kind === 'openai'
  const [m] = useAccountMachines(perMachine ? a.id : '')
  const off = perMachine ? notReadyOn(m) : []
  const key = off.join(',')
  useEffect(() => {
    if (m) onNotReady(off)
  }, [key, !!m])
  return (
    <Button
      variant="bare"
      onClick={onOpen}
      className="card flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-hover"
    >
      <span
        className={`flex size-8 shrink-0 items-center justify-center rounded-ctl text-small font-semibold ring-1 ring-inset ${KIND_TONE[a.kind]}`}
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
    <span
      title={why || 'Can take work'}
      className={`inline-flex items-center gap-1 rounded-full px-2 py-px text-micro font-medium ring-1 ring-inset ${why ? 'bg-wait/10 text-wait-text ring-wait/20' : 'bg-ok/10 text-ok-text ring-ok/20'}`}
    >
      <span className={`size-1.5 rounded-full ${why ? 'bg-wait' : 'bg-ok'}`} />
      {label}
    </span>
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
    <div className="basis-full space-y-1.5 rounded-ctl bg-fill/60 px-3 py-2.5 text-small ring-1 ring-line ">
      {(
        [
          ['large', 'Agents'],
          ['small', 'Quick calls'],
        ] as const
      ).map(([size, title]) => {
        const now = a.models[size] ?? ''
        const opts = (cloud: boolean) => [...new Set([now, ...all].filter((m) => m && isCloud(m) === cloud))]
        return (
          <div key={size} className="flex flex-wrap items-center gap-2">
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
          </div>
        )
      })}
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2 ">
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
      </div>
    </div>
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
  const peak = Math.max(...a.days.map((d) => d.input + d.output), 1)
  const live = (w?: Window) => (w && w.resetsAt * 1000 > Date.now() ? w : undefined)
  const bar = (title: string, w?: Window) => (
    <div className="min-w-0 flex-1 basis-40 rounded-ctl px-3 py-2.5 ring-1 ring-line ">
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
    <Group title="Accounts" hint="Plan windows and the last 7 days of use, per account.">
      <div className="px-3 pt-3">
        <Tabs
          as="tab"
          label="Account"
          value={a.id}
          onChange={setTab}
          options={all.map((x) => ({
            id: x.id,
            label: x.label,
            dot: x.using ? ('ok' as const) : undefined,
            title: x.using ? 'Agents run on it now' : undefined,
          }))}
        />
      </div>
      <div className="space-y-3 px-3.5 py-3">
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
          <div className="flex flex-wrap gap-2">
            {bar(a.kind === 'claude' ? 'Session (5 hours)' : 'Session (5 hours)', a.windows?.five)}
            {bar('Week (7 days)', a.windows?.seven)}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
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
        <div className="flex h-16 items-end gap-1.5" aria-label="Tokens per day, last 7 days">
          {a.days.map((d) => (
            <div
              key={d.day}
              className="flex flex-1 flex-col items-center gap-1"
              title={`${d.day}: ${tokensShort(d.input)} in, ${tokensShort(d.output)} out, ${d.runs} run${d.runs === 1 ? '' : 's'}${d.usd ? `, $${d.usd.toFixed(2)}` : ''}`}
            >
              <div
                className={`w-full ${d.input + d.output === 0 ? 'bg-line-strong' : `rounded-sm ${d.day === today.day ? 'bg-accent' : 'bg-fill-strong'}`}`}
                style={{
                  height: d.input + d.output === 0 ? '1px' : `${Math.max(4, ((d.input + d.output) / peak) * 48)}px`,
                }}
              />
              <span className="text-micro text-fg-3">
                {new Date(d.day + 'T12:00').toLocaleDateString('en-GB', { weekday: 'narrow' })}
              </span>
            </div>
          ))}
        </div>
      </div>
    </Group>
  )
}

export const tokensShort = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n)

// --- the organization's skills --------------------------------------------------------------------

// each kind of work an account can run, what it inherits when nothing is picked, and whether the kind takes it
export const MODEL_KINDS: {
  slot: 'large' | 'planner' | 'reading' | 'small' | 'advisor' | 'subagents'
  label: string
  hint: string
  inherit: string
  claudeOnly?: boolean
  off?: boolean
}[] = [
  {
    slot: 'large',
    label: 'Agents',
    hint: 'Reviews, revisions, Ship runs, explanations: most of the tokens. On Claude, Sonnet unless you pick another',
    inherit: 'Sonnet on Claude, else its default',
  },
  {
    slot: 'advisor',
    label: 'Advisor',
    hint: 'The agents ask it before picking an approach, on a repeated error and before saying done. Used only above the agents’ model: never with Haiku or Opus agents',
    inherit: 'Opus',
    claudeOnly: true,
    off: true,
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
        const offered = k.off ? [...q.data!.models, { id: 'off', label: 'Off' }] : q.data!.models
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
      {open && <div className="mt-2 divide-y divide-line rounded-ctl ring-1 ring-line">{rows}</div>}
    </details>
  )
}
