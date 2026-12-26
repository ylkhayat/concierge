import { Cluster } from '../design/layout/Cluster.tsx'
import { GitPullRequestArrow, Plus, RefreshCw, Sparkles, Wallet, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { SetupView } from '../../server/index.ts'
import { api, type Health } from '../lib.ts'
import { useLive } from '../query.ts'
import { clock, weekday } from '../time.ts'
import { Skeleton } from '../components/Connections.tsx'
import { Group, input, Row } from '../ui/settings.tsx'
import { Button } from '../design/Button.tsx'
import { type BaseInfo, type Save, type SaveConfig } from './shared.ts'
import { AccountUsage } from './Accounts.tsx'
import { Aside } from './Aside.tsx'

const FEW = 12 // the most allowed tools of one kind shown without asking: more are one line, opened by a click
export function Exec({ setup, saveConfig }: { setup?: SetupView; saveConfig: SaveConfig }) {
  const x = setup?.config.exec
  const [rule, setRule] = useState('')
  if (!setup || !x) return <Skeleton rows={4} />
  const save = (patch: Partial<typeof x>, msg: string) => saveConfig({ exec: { ...x, ...patch } }, msg)
  const tools = x.allowedTools ?? [] // a setup from before the list had one
  const addRule = () => {
    const t = rule.trim()
    if (!t || tools.includes(t)) return setRule('')
    save({ allowedTools: [...tools, t] }, `Allowed: ${t}`)
    setRule('')
  }
  return (
    <>
      <Group
        {...{ title: 'Allowed tools' }}
        hint="What a ticket’s run may use without asking. Anything else is refused, and the ticket shows it."
      >
        {(
          [
            ['Built in', (t: string) => !/^Bash\(|^mcp__/.test(t)],
            ['Commands', (t: string) => t.startsWith('Bash(')],
            ['Connectors', (t: string) => t.startsWith('mcp__')],
          ] as const
        ).map(([group, is]) => {
          const list = tools.filter(is)
          if (!list.length) return null
          const short = (t: string) =>
            t.startsWith('Bash(')
              ? t.slice(5, -1).replace(/:\*$/, '')
              : t.startsWith('mcp__')
                ? t
                    .slice(5)
                    .replace(/^(?:plugin_[a-z]+_|claude_ai_)/, '')
                    .replace(/__+/g, ' · ')
                    .replace(/_/g, ' ')
                : t
          return (
            // (a long list is one line until opened: its name and how many, never a wall of chips)
            <details key={group} open={list.length <= FEW} className="px-4 py-2.5">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-small font-medium text-fg-1">
                {group}
                <span className="font-normal tabular-nums text-fg-3">{list.length}</span>
              </summary>
              <Cluster gap={1.5} className="pt-2">
                {list.map((t) => (
                  <span
                    key={t}
                    title={t}
                    className="group/t relative inline-flex h-ctl-sm max-w-full items-center rounded-ctl bg-fill px-2 font-mono text-meta text-fg-2"
                  >
                    <span className="truncate">{short(t)}</span>
                    <Button
                      variant="bare"
                      onClick={() => save({ allowedTools: tools.filter((y) => y !== t) }, `No longer allowed: ${t}`)}
                      aria-label={`Remove ${t}`}
                      className="absolute inset-y-0 right-0 flex items-center rounded-ctl bg-fill-strong px-1 text-fg-3 opacity-0 transition-opacity hover:text-fail-text group-hover/t:opacity-100 focus-visible:opacity-100"
                    >
                      <X className="size-3" />
                    </Button>
                  </span>
                ))}
              </Cluster>
            </details>
          )
        })}
        <div className="flex items-center gap-1.5 px-3.5 py-2.5">
          <span className="w-24 shrink-0 text-small font-medium text-fg-3">Add</span>
          <span className="inline-flex h-ctl-sm items-center gap-1 rounded-ctl border border-line-strong px-2">
            <Plus className="size-3 text-fg-4" />
            <input
              value={rule}
              onChange={(e) => setRule(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') addRule()
              }}
              onBlur={addRule}
              placeholder="Bash(npm:*)"
              aria-label="Allow another tool"
              className="w-28 bg-transparent font-mono text-meta outline-none placeholder:text-fg-4"
            />
          </span>
        </div>
      </Group>
    </>
  )
}

// --- Usage --------------------------------------------------------------------------------------------

/** The daily budget row alone (Basic's Spend page); `alone` puts it in a card of its own. */
export function DailyBudget({ health, save, alone }: { health?: Health; save: Save; alone?: boolean }) {
  const budget = health?.settings?.dailyBudgetUsd ?? null
  const today = health?.spentToday ?? 0
  const [draft, setDraft] = useState(budget?.toString() ?? '')
  useEffect(() => setDraft(budget?.toString() ?? ''), [budget])
  const pct = budget ? Math.min(100, (today / budget) * 100) : 0
  const tone = pct >= 100 ? 'bg-fail' : pct >= 75 ? 'bg-wait' : 'bg-accent'
  const saveBudget = () => {
    const v = draft.trim() === '' ? null : Number(draft)
    if (v === budget || (v !== null && (!Number.isFinite(v) || v < 0))) return
    save('/settings', { dailyBudgetUsd: v }, v === null ? 'Daily budget removed' : `Daily budget set to $${v}`).catch(
      () => {},
    )
  }
  const row = (
    <>
      <Row
        icon={Wallet}
        {...{ title: 'Daily budget' }}
        hint={budget != null ? `$${today.toFixed(2)} spent today` : 'Empty means no cap'}
      >
        <label className={`flex w-28 items-center gap-1 ${input}`}>
          <span className="text-fg-3">$</span>
          <input
            inputMode="decimal"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={saveBudget}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            className="w-full bg-transparent tabular-nums outline-none"
          />
        </label>
      </Row>
      {budget != null && (
        <div className="px-4 pb-3.5">
          <span className="flex h-1.5 overflow-hidden rounded-full bg-fill">
            <span
              className={`h-full rounded-full transition-all duration-700 ${tone}`}
              style={{ width: `${Math.max(2, pct)}%` }}
            />
          </span>
        </div>
      )}
    </>
  )
  return alone ? <div className="divide-y divide-line overflow-hidden card">{row}</div> : row
}

export function Usage({
  part,
  health,
  setup,
  save,
  saveConfig,
}: {
  part: 'numbers' | 'limits'
  health?: Health
  setup?: SetupView
  save: Save
  saveConfig: SaveConfig
}) {
  const budget = health?.settings?.dailyBudgetUsd ?? null
  const today = health?.spentToday ?? 0
  const days = health?.spendDays ?? []
  const [perRun, setPerRun] = useState(String(setup?.config.explainBudgetUsd ?? ''))
  const [bases, setBases] = useState<BaseInfo[]>([])
  useEffect(() => {
    if (setup) setPerRun(String(setup.config.explainBudgetUsd ?? ''))
  }, [setup])
  useEffect(() => {
    api('/base')
      .then(setBases)
      .catch(() => {})
  }, [])
  const peak = useMemo(() => Math.max(...days.map((d) => d.usd), budget ?? 0, 0.01), [days, budget])
  const week = days.reduce((n, d) => n + d.usd, 0)
  const mapped = bases.filter((b) => b.meta)
  const pct = budget ? Math.min(100, (today / budget) * 100) : 0
  const tone = pct >= 100 ? 'bg-fail' : pct >= 75 ? 'bg-wait' : 'bg-accent'
  const stats: [string, number, string][] = [
    ['Today', today, ''],
    ['7 days', week, ''],
    ...(mapped.length
      ? [
          [
            'Codebase maps',
            mapped.reduce((n, b) => n + (b.meta?.costUsd ?? 0), 0),
            `${mapped.length} repo${mapped.length === 1 ? '' : 's'}, paid once`,
          ] as [string, number, string],
        ]
      : []),
  ]

  if (part === 'limits')
    return (
      <>
        <Group
          {...{ title: 'Budgets' }}
          hint="When one is reached, new runs wait. An account can have its own daily budget (Accounts)."
        >
          <DailyBudget health={health} save={save} />
          <Row
            icon={RefreshCw}
            {...{ title: 'Re-planning, per piece of work' }}
            hint="The most a day Concierge spends re-running one piece of work by itself. 0: only when you ask."
            more="When things change under an agent's answer (new comments, a moved branch), Concierge runs it again by itself, up to this much a day for each piece of work."
          >
            <label className={`flex w-28 items-center gap-1 ${input}`}>
              <span className="text-fg-3">$</span>
              <input
                inputMode="decimal"
                key={health?.settings?.replanCapUsd ?? 3}
                defaultValue={String(health?.settings?.replanCapUsd ?? 3)}
                onBlur={(e) => {
                  const v = Number(e.target.value)
                  if (
                    e.target.value.trim() !== '' &&
                    Number.isFinite(v) &&
                    v >= 0 &&
                    v !== (health?.settings?.replanCapUsd ?? 3)
                  )
                    save(
                      '/settings',
                      { replanCapUsd: v },
                      v ? `Re-planning capped at $${v} a day for each piece of work` : 'Re-planning only when you ask',
                    ).catch(() => {})
                }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                className="w-full bg-transparent tabular-nums outline-none"
              />
            </label>
          </Row>
          <Row icon={Sparkles} {...{ title: 'Per explanation' }} hint="The most a single Explain run may spend.">
            <label className={`flex w-28 items-center gap-1 ${input}`}>
              <span className="text-fg-3">$</span>
              <input
                inputMode="decimal"
                value={perRun}
                onChange={(e) => setPerRun(e.target.value)}
                onBlur={() => {
                  const v = Number(perRun)
                  if (setup && Number.isFinite(v) && v !== setup.config.explainBudgetUsd)
                    saveConfig({ explainBudgetUsd: v }, `Explain runs capped at $${v}`)
                }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                className="w-full bg-transparent tabular-nums outline-none"
              />
            </label>
          </Row>
          {health?.github?.remaining != null && (
            <Row
              icon={GitPullRequestArrow}
              {...{ title: 'GitHub API' }}
              hint={
                health.github.remaining < 500
                  ? 'Low: syncing every 5 minutes until it resets. Shared with your own gh.'
                  : 'Shared with your own gh.'
              }
            >
              <span
                className={`text-small tabular-nums ${health.github.remaining < 500 ? 'text-wait-text' : 'text-fg-2'}`}
              >
                {health.github.remaining} of 5000 left
                {health.github.resetAt ? ` · resets ${clock(health.github.resetAt)}` : ''}
              </span>
            </Row>
          )}
        </Group>
      </>
    )
  return (
    <>
      <AccountUsage />
      <Aside>
        <Group {...{ title: 'All accounts' }} hint={budget != null ? `Daily budget $${budget}` : undefined}>
          <div className="grid grid-cols-3 gap-x-4 py-3">
            {stats.map(([label, usd]) => (
              <div key={label} className="min-w-0">
                <div className="truncate text-meta text-fg-3">{label}</div>
                <div className="font-mono text-body font-semibold tabular-nums">${usd.toFixed(2)}</div>
              </div>
            ))}
          </div>
        </Group>
        <Group {...{ title: 'By day' }} hint={budget != null ? 'The dashed line is your daily budget.' : undefined}>
          {days.every((d) => d.usd === 0) ? (
            <p className="py-3 text-small text-fg-3">Nothing spent in the last 7 days</p>
          ) : (
            <div className="pb-3 pt-6">
              <div className="relative flex h-28 items-end gap-2 border-b border-line-strong">
                {budget != null && (
                  <span
                    className="absolute inset-x-0 border-t border-dashed border-fail/70"
                    style={{ bottom: `${(budget / peak) * 100}%` }}
                  />
                )}
                {days.map((d, i) => (
                  <div key={d.day} className="group relative flex h-full flex-1 flex-col justify-end">
                    <span className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 font-mono text-micro text-fg-3 opacity-0 transition-opacity group-hover:opacity-100">
                      ${d.usd.toFixed(2)}
                    </span>
                    <span
                      className={`w-full transition-all duration-500 ${d.usd === 0 ? 'bg-line-strong' : i === days.length - 1 ? `rounded-chip ${tone}` : 'rounded-chip bg-fill-strong'}`}
                      style={{ height: d.usd === 0 ? '1px' : `${Math.max(3, (d.usd / peak) * 100)}%` }}
                    />
                  </div>
                ))}
              </div>
              <div className="mt-2 flex gap-2">
                {days.map((d, i) => (
                  <span key={d.day} className="flex-1 text-center text-micro text-fg-3">
                    {i === days.length - 1 ? 'Today' : weekday(d.day + 'T12:00')}
                  </span>
                ))}
              </div>
            </div>
          )}
        </Group>
      </Aside>

      <Runs />
    </>
  )
}

/** Every run of the last 7 days from the event log: per day how they ended and what they cost, then the latest ones. */
export type RunRow = {
  at: string
  entity: string
  id: string
  kind?: string
  to: string
  cause: string
  costUsd?: number
  refused?: number
  error?: string
  restarts: number
  startedAt?: string
}

export type DayRow = {
  day: string
  runs: number
  done: number
  failed: number
  cancelled: number
  interrupted: number
  refused: number
  costUsd: number
}

export function Runs() {
  const [v, setV] = useState<{ runs: RunRow[]; totals: DayRow[] }>()
  useLive(['/runs'], () => api('/runs?days=7').then(setV, () => {}))
  if (!v || (!v.runs.length && !v.totals.length)) return null
  const tone: Record<string, string> = {
    done: 'text-ok-text',
    failed: 'text-fail-text',
    interrupted: 'text-wait-text',
    cancelled: 'text-fg-3',
    running: 'text-run-text',
    queued: 'text-fg-3',
  }
  const cell = 'px-2 py-1.5 text-right tabular-nums'
  return (
    <Group {...{ title: 'Runs' }} hint="Every run in the last 7 days, and how it ended.">
      <div className="overflow-x-auto px-2 pb-1 pt-1">
        <table className="w-full text-small">
          <thead className="text-meta font-medium text-fg-3">
            <tr>
              <th className="px-2 py-1.5 text-left font-medium">Day</th>
              <th className={cell}>Runs</th>
              <th className={cell}>Done</th>
              <th className={cell}>Failed</th>
              <th className={cell}>Stopped</th>
              <th className={cell}>Refused</th>
              <th className={cell}>Cost</th>
            </tr>
          </thead>
          <tbody>
            {v.totals.map((d) => (
              <tr key={d.day} className="border-t border-line ">
                <td className="px-2 py-1.5">
                  {weekday(d.day + 'T12:00')} <span className="text-fg-3">{d.day.slice(5)}</span>
                </td>
                <td className={cell}>{d.runs}</td>
                <td className={cell}>{d.done}</td>
                <td className={`${cell} ${d.failed ? 'text-fail-text' : ''}`}>{d.failed}</td>
                <td className={cell}>{d.cancelled + d.interrupted}</td>
                <td className={`${cell} ${d.refused ? 'text-wait-text' : ''}`}>{d.refused}</td>
                <td className={cell}>${d.costUsd.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-line border-t border-line text-small ">
        {v.runs.slice(0, 25).map((r) => (
          <li key={`${r.entity}|${r.id}|${r.at}`} className="flex items-center gap-3 px-4 py-2" title={r.error}>
            <span className={`w-20 shrink-0 font-medium ${tone[r.to] ?? ''}`}>{r.to}</span>
            <span className="min-w-0 flex-1 truncate">
              <span className="text-fg-3">{r.kind ?? r.entity}</span> {r.id}
              <span className="text-fg-3">
                {' '}
                · {r.cause}
                {r.restarts ? ` · ${r.restarts} restart${r.restarts > 1 ? 's' : ''}` : ''}
                {r.refused ? ` · ${r.refused} refused` : ''}
              </span>
            </span>
            {r.costUsd != null && (
              <span className="shrink-0 font-mono text-meta text-fg-3">${r.costUsd.toFixed(2)}</span>
            )}
            <span className="w-16 shrink-0 text-right text-meta text-fg-3">{clock(r.at)}</span>
          </li>
        ))}
      </ul>
    </Group>
  )
}

// --- About -----------------------------------------------------------------------------------------
