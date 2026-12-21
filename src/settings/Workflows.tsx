import {
  Check,
  ChevronRight,
  Eye,
  Search,
  Workflow,
  GitPullRequestArrow,
  Layers,
  Minus,
  Plus,
  Rocket,
  Upload,
  Wand,
  type LucideIcon,
} from 'lucide-react'
import { PublishSwitch } from '../components/PublishSwitch.tsx'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { SetupView } from '../../server/index.ts'
import { api, designNow, type Health } from '../lib.ts'
import { refresh, remember, useApi } from '../query.ts'
import { ROLES, setRole, useRole, type Role, type RolesView } from '../role.ts'
import { Skeleton } from '../components/Connections.tsx'
import { Group, input, Row, Toggle } from '../ui/settings.tsx'
import { useAct } from '../act.ts'
import { ActBtn, Button, Why } from '../design/Button.tsx'
import { Dot } from '../design/Dot.tsx'
import { Segmented as Seg } from '../design/Segmented.tsx'
import { type SettingsTab, type Save, type SaveConfig } from './shared.ts'
import { type ProvidersView } from './Accounts.tsx'
import { type FoundSkill, skillsFor } from './Skills.tsx'

export function Workflows({
  part,
  health,
  setup,
  save,
  saveConfig,
}: {
  part: 'views' | 'runs'
  health?: Health
  setup?: SetupView
  save: Save
  saveConfig: SaveConfig
}) {
  const maxJobs = health?.settings?.maxJobs ?? 2
  const step =
    'flex size-6 items-center justify-center rounded-ctl text-fg-3 transition-all hover:bg-surface-1 hover:text-fg-1 hover:shadow-sm disabled:pointer-events-none disabled:opacity-30'
  return (
    <>
      {/* the publishing switch, beside the workflows it governs (the same control as beside Send on the new design) */}
      {part === 'views' && health?.publishGate && (
        <Group {...{ title: 'Publishing' }} hint="Whether an agent's work leaves this machine without your click.">
          <Row
            icon={Upload}
            {...{ title: 'The agent may publish' }}
            hint={
              health.publish
                ? 'On: what you start by talking is pushed and posted when its run ends.'
                : 'Off: nothing an agent does leaves this machine. Your own Publish still works.'
            }
            more="Off, agents and automations commit and draft locally only: no push, no GitHub or Linear write. On, a run you started by talking publishes its fixes and replies when it ends; runs that start by themselves still wait for you."
          >
            <PublishSwitch variant="outline" />
          </Row>
        </Group>
      )}
      {part === 'views' && setup && (
        <Group
          {...{ title: 'Views' }}
          hint={
            designNow() === 'next'
              ? 'Which halves of Concierge you use: pull requests, tickets, or both. Work lists the ones you keep on.'
              : 'Which halves of Concierge you use. Each has its own place in the rail and its own setup.'
          }
        >
          {(['review', 'exec'] as const).map((w) => {
            const on = setup.config.workspaces.includes(w)
            return (
              <Row
                key={w}
                icon={w === 'review' ? GitPullRequestArrow : Rocket}
                {...{
                  title:
                    designNow() === 'next'
                      ? w === 'review'
                        ? 'Pull requests'
                        : 'Tickets'
                      : w === 'review'
                        ? 'Review'
                        : 'Ship',
                }}
                hint={
                  w === 'review'
                    ? 'Review PRs you are asked to, and revise your own from their threads.'
                    : 'Ship your Linear tickets: an agent works each one and opens its PR.'
                }
              >
                <Toggle
                  label={w}
                  on={on}
                  onChange={(v) => {
                    const next = v ? [...setup.config.workspaces, w] : setup.config.workspaces.filter((x) => x !== w)
                    if (next.length)
                      return saveConfig(
                        { workspaces: next },
                        `${designNow() === 'next' ? (w === 'review' ? 'Pull requests' : 'Tickets') : w === 'review' ? 'Review' : 'Ship'} ${v ? 'on' : 'off'}`,
                      )
                  }}
                />
              </Row>
            )
          })}
        </Group>
      )}
      {part === 'runs' && (
        <Group {...{ title: 'Runs' }} hint="When to pause them at a share of a plan's limit is under Accounts.">
          <Row
            icon={Layers}
            {...{ title: 'Parallel runs' }}
            hint="Agent runs at once; the rest wait in a queue."
            more="Counts every agent run: reviews, your PRs, tickets and explanations. A run past the limit waits its turn; a stack runs bottom first."
          >
            <div className="inline-flex h-ctl-md items-center gap-1 rounded-ctl bg-fill p-0.5">
              <ActBtn
                variant="bare"
                className={step}
                disabled={maxJobs <= 1}
                run={() => save('/settings', { maxJobs: maxJobs - 1 }, `Up to ${maxJobs - 1} at once`)}
                icon={Minus}
                label="Fewer"
                why="none"
              />
              <span className="w-7 text-center text-reading font-semibold tabular-nums">{maxJobs}</span>
              <ActBtn
                variant="bare"
                className={step}
                disabled={maxJobs >= 8}
                run={() => save('/settings', { maxJobs: maxJobs + 1 }, `Up to ${maxJobs + 1} at once`)}
                icon={Plus}
                label="More"
                why="none"
              />
            </div>
          </Row>
        </Group>
      )}
    </>
  )
}

/**
 * One card per workflow: what starts it, the skill it runs (picked from every skill on this setup, or typed), the inputs
 * that skill takes (from its argument-hint) and what fills them, the exact command it will run, and on which account.
 */
export function WorkflowCards({
  setup,
  health,
  save,
  saveConfig,
  go,
}: {
  setup?: SetupView
  health?: Health
  save: Save
  saveConfig: SaveConfig
  go: (t: SettingsTab) => void
}) {
  const [routing, setRouting] = useState<ProvidersView['routing']>([])
  useEffect(() => {
    api('/providers').then(
      (v: ProvidersView) => setRouting(v.routing),
      () => {},
    )
  }, [])
  const [found, setFound] = useState<Record<string, boolean | undefined>>({})
  const seen = useCallback(
    (w: string, f: boolean | undefined) => setFound((x) => (x[w] === f ? x : { ...x, [w]: f })),
    [],
  )
  const missing = Object.values(found).filter((f) => f === false).length
  if (!setup) return <Skeleton rows={4} />
  const who = (w: string) => routing.find((r) => r.work === w)?.label
  const uses = (w: 'review' | 'exec') => setup.config.workspaces.includes(w)
  const cards: {
    work: string
    title: string
    icon: LucideIcon
    value: string
    trigger: ReactNode
    end?: ReactNode
    account?: string
    onSave: (v: string) => void
    optional?: boolean
  }[] = [
    ...(uses('review')
      ? [
          {
            work: 'review',
            title: 'Review someone’s PR',
            icon: GitPullRequestArrow,
            value: setup.config.review,
            account: who('review'),
            trigger: health?.autoStart
              ? 'As soon as your review is requested'
              : designNow() === 'next'
                ? 'When you start it on the pull request'
                : 'When you press Run review',
            end: (
              <Toggle
                label="Auto-review"
                on={!!health?.autoStart}
                onChange={(on) =>
                  save('/auto-start', { on }, on ? 'Auto-review on' : 'Auto-review off').catch(() => {})
                }
              />
            ),
            onSave: (v: string) => saveConfig({ review: v }, 'Review command saved'),
          },
          {
            work: 'revise',
            title: 'Revise your PR',
            icon: Wand,
            value: setup.config.revise,
            account: who('revise'),
            trigger: 'When you press Revise on your PR, after new feedback',
            onSave: (v: string) => saveConfig({ revise: v }, 'Revise command saved'),
          },
          {
            work: 'stack',
            title: 'Work a whole stack',
            icon: Layers,
            value: setup.config.stack,
            optional: true,
            trigger: 'From Tools on a stack; opens in your terminal',
            onSave: (v: string) => saveConfig({ stack: v }, 'Stack command saved'),
          },
        ]
      : []),
    ...(uses('exec') && setup.config.exec
      ? [
          {
            work: 'exec',
            title: 'Ship a ticket',
            icon: Rocket,
            value: setup.config.exec.command,
            account: who('exec'),
            trigger: 'When you press Run on tickets; several are stacked in the order picked',
            onSave: (v: string) => saveConfig({ exec: { ...setup.config.exec, command: v } }, 'Ship command saved'),
          },
        ]
      : []),
  ]
  return (
    <div className="space-y-3">
      {notFound(missing)}
      {cards.map((c) => (
        <WorkflowCard key={c.work} {...c} go={go} onFound={seen} />
      ))}
    </div>
  )
}

/** Where review findings are read and answered: one setting row, the choice right-aligned (Onboarding keeps ReviewIn). */
export function ReviewInRow({ setup, onSaved }: { setup: SetupView; onSaved: (s: SetupView) => void }) {
  const [chosen, setChosen] = useState<'crit' | 'concierge'>()
  const save = useAct((reviewIn: 'crit' | 'concierge') => api('/config', { reviewIn }), {
    onDone: (s) => {
      setChosen(undefined)
      onSaved(s as SetupView)
    },
    onError: () => setChosen(undefined),
  })
  const now = chosen ?? setup.reviewIn
  return (
    <Group {...{ title: 'Reviews' }}>
      <Row
        icon={Eye}
        {...{ title: 'Where you read and answer reviews' }}
        hint={
          now === 'crit'
            ? 'The agent opens its findings in crit; you answer there, then post from here.'
            : 'The agent leaves its findings on the PR page. crit is optional.'
        }
        more={setup.critInstalled ? undefined : 'crit is not installed: brew install crit'}
      >
        <Seg
          size="sm"
          label="Where you read and answer reviews"
          value={now}
          onChange={(v) => {
            if (v === 'crit' && !setup.critInstalled) return // (the tip says to install it first)
            setChosen(v)
            void save.run(v)
          }}
          options={[
            { id: 'concierge', label: 'Concierge' },
            { id: 'crit', label: 'crit' },
          ]}
        />
        <Why>{save.error}</Why>
      </Row>
    </Group>
  )
}

/** Said once above the cards: a command that is no skill on this setup runs as typed (its card keeps the yellow dot). */
export const notFound = (n: number) =>
  n > 0 && (
    <p className="px-0.5 text-meta text-fg-3">
      <Dot tone="wait" className="mr-1.5 inline-block align-middle" />
      {n === 1 ? 'One command is' : `${n} commands are`} not a skill on this setup: {n === 1 ? 'it runs' : 'they run'}{' '}
      as typed.
    </p>
  )

/**
 * One kind of work: when it runs, the skill it runs (its command, found or not on this setup), what that comes to with
 * a real PR, and the account it runs on. Change opens, in place, the skills on this setup to pick from (a click saves)
 * and the command to adjust, with the placeholders it fills in.
 */
export function WorkflowCard({
  work,
  title,
  icon: Icon,
  value,
  trigger,
  end,
  account,
  onSave,
  optional,
  go,
  inherited,
  suggested,
  onFound,
}: {
  work: string
  title: string
  icon: LucideIcon
  value: string
  trigger: ReactNode
  end?: ReactNode // a control at the right, before Change (the auto switch)
  account?: string
  onSave: (v: string) => void
  optional?: boolean
  go?: (t: SettingsTab) => void
  inherited?: string // what runs when it has none of its own (a role's slot: the developer's)
  suggested?: string // a skill on this machine that looks like the one for this work: offered while it has none
  onFound?: (work: string, found: boolean | undefined) => void // the page says once what is not found; the card only marks its dot
}) {
  const [text, setText] = useState(value ?? '')
  const [all, setAll] = useState<FoundSkill[]>()
  const [editing, setEditing] = useState(false)
  const [q, setQ] = useState('')
  useEffect(() => setText(value), [value])
  useEffect(() => {
    void skillsFor(work).then(setAll)
  }, [work])
  const head = (s: string) => s.trim().split(/\s+/)[0] ?? ''
  const skill = all?.find((x) => x.invoke === head(value))
  useEffect(() => {
    onFound?.(work, !value ? undefined : all ? !!skill : undefined)
  }, [onFound, work, value, all, skill])
  const shown = (all ?? [])
    .filter(
      (x) =>
        !q ||
        x.invoke.toLowerCase().includes(q.toLowerCase()) ||
        x.description?.toLowerCase().includes(q.toLowerCase()),
    )
    .slice(0, 40)
  const preview = (t: string) => Object.entries(SAMPLE).reduce((r, [k, v]) => r.split(k).join(v), t)
  const close = () => {
    setEditing(false)
    setQ('')
    setText(value)
  }
  const pick = (cmd: string) => {
    onSave(cmd)
    setEditing(false)
    setQ('')
  }
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <span
          data-set-tile
          className="flex size-8 shrink-0 items-center justify-center rounded-ctl bg-accent-soft text-accent-text"
        >
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1 basis-56">
          <div className="flex items-center gap-2">
            <h3 data-set-title className="text-body font-semibold text-fg-1">
              {title}
            </h3>
            {optional && <span className="text-meta text-fg-4">optional</span>}
          </div>
          <div className="text-meta text-fg-3">{trigger}</div>
        </div>
        {end}
        {!editing && (
          <Button variant="outline" size="md" onClick={() => setEditing(true)} className="shrink-0">
            Change
          </Button>
        )}
      </div>
      {/* what it runs, in one line, and on which account */}
      {!editing && (
        <div data-set-under className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pb-3 ml-11 text-meta">
          {value ? (
            <>
              <span className="min-w-0 truncate font-mono text-small text-fg-1">{value}</span>
              <span className="min-w-0 flex-1 truncate text-fg-3" title={skill?.description}>
                {skill?.description ?? ''}
              </span>
            </>
          ) : inherited ? (
            <span className="min-w-0 truncate text-fg-3">
              Uses the developer’s: <span className="font-mono text-fg-2">{inherited}</span>
            </span>
          ) : suggested ? (
            <span className="inline-flex min-w-0 items-center gap-2 text-fg-3">
              Not set. Found <span className="truncate font-mono text-fg-1">{suggested}</span> on this machine
              <Button
                variant="bare"
                onClick={() => onSave(suggested)}
                className="shrink-0 rounded-ctl px-1.5 font-medium text-accent-text hover:underline"
              >
                Use it
              </Button>
            </span>
          ) : (
            <span className="text-fg-3">{optional ? 'Not set: the action is hidden' : 'Not set'}</span>
          )}
          {account && go && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => go('accounts')}
              className="shrink-0 !px-1 text-fg-3 hover:text-fg-1"
              tip="Which account runs it: Accounts"
            >
              on {account}
            </Button>
          )}
        </div>
      )}
      {editing && (
        <div className="space-y-3 border-t border-line px-4 py-3.5">
          <div>
            <p className="label mb-1.5 text-fg-4">Command</p>
            <div className="flex items-center gap-2">
              <input
                autoFocus
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && text.trim() !== value) pick(text.trim())
                  if (e.key === 'Escape') {
                    e.stopPropagation()
                    close()
                  }
                }}
                placeholder={optional ? 'none' : '/a-skill {number}'}
                spellCheck={false}
                aria-label={`${title}: command`}
                className={`${input} min-w-0 flex-1 font-mono`}
              />
              <Button
                variant="primary"
                onClick={() => pick(text.trim())}
                disabled={text.trim() === value || (!optional && !text.trim())}
                className="shrink-0"
              >
                <Check className="size-3.5" />
                Save
              </Button>
              {inherited && value && (
                <Button variant="outline" onClick={() => pick('')} className="shrink-0" tip="Use the developer’s again">
                  Reset
                </Button>
              )}
              <Button variant="outline" onClick={close} className="shrink-0">
                Cancel
              </Button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-meta text-fg-3">
              <span>Fills in</span>
              {(TOKENS[work] ?? []).map((t) => (
                <Button
                  variant="bare"
                  key={t}
                  onClick={() => setText((x) => `${x.trimEnd()} ${t}`)}
                  tip={`Add ${t} (e.g. ${SAMPLE[t]})`}
                  className="rounded-chip bg-fill px-1.5 py-0.5 font-mono text-fg-2 hover:bg-fill-strong hover:text-fg-1"
                >
                  {t}
                </Button>
              ))}
              {text.trim() && (
                <span className="ml-auto truncate font-mono text-fg-4" title={preview(text)}>
                  runs {preview(text)}
                </span>
              )}
            </div>
          </div>
          <div>
            <div className="mb-1.5 flex items-center gap-2">
              <p className="label text-fg-4">Or pick a skill on this setup</p>
              <span className="ml-auto inline-flex items-center gap-1.5 rounded-ctl bg-fill px-2 py-1">
                <Search className="size-3.5 text-fg-4" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Filter"
                  aria-label="Filter skills"
                  className="w-32 bg-transparent text-small outline-none placeholder:text-fg-4"
                />
              </span>
            </div>
            <ul className="flush-col -mx-2 max-h-64 space-y-0.5 overflow-y-auto px-2">
              {!all && <li className="py-1.5 text-small text-fg-3">Reading the skills on this setup…</li>}
              {shown.map((x) => (
                <li key={x.invoke}>
                  <Button
                    variant="bare"
                    onClick={() => pick(x.command)}
                    className={`row-inset flex items-start gap-3 py-1.5 text-left transition-colors ${x.invoke === head(value) ? 'sel' : 'hover:bg-hover'}`}
                  >
                    <span className="shrink-0 font-mono text-small text-fg-1">{x.invoke}</span>
                    <span className="min-w-0 flex-1 truncate text-meta text-fg-3">{x.description}</span>
                    <span className="shrink-0 text-micro text-fg-4">{x.source}</span>
                  </Button>
                </li>
              ))}
              {all && !shown.length && <li className="px-2 py-1.5 text-small text-fg-3">No skill matches.</li>}
            </ul>
          </div>
        </div>
      )}
    </section>
  )
}

// what each placeholder becomes in the preview
export const SAMPLE: Record<string, string> = {
  '{number}': '4649',
  '{repo}': 'acme/api',
  '{ids}': 'ENG-1435 ENG-1221',
  '{stack}': '12',
}

export const TOKENS: Record<string, string[]> = {
  review: ['{number}', '{repo}'],
  revise: ['{repo}', '{number}'],
  stack: ['{stack}', '{number}'],
  exec: ['{ids}'],
}

/**
 * The roles you work as. Each one is a setup of its own: its workspaces, its skills, and its slots (what it runs to
 * review, revise, execute and plan). A slot left empty runs the developer's (Workflows), so one skill can serve every
 * role while another differs: Execute can be a product skill for Product and yours for Developer.
 */
export const SLOTS = [
  ['review', 'Review', "Reviewing someone else's PR", '{number}'],
  ['revise', 'Revise', 'Working through feedback on yours', '{number}'],
  ['exec', 'Execute', 'Shipping a ticket (must include {ids})', '{ids}'],
  ['plan', 'Plan', "Breaking a brief down in Plans: a skill's name", ''],
] as const

export function RolesSettings() {
  const q = useApi<RolesView>('/roles')
  const v = q.data
  const me = useRole()
  const [err, setErr] = useState<string>()
  const post = (body: object) => {
    setErr(undefined)
    return api('/roles', body).then(
      () => refresh('/roles'),
      (e: Error) => setErr(e.message),
    )
  }
  if (!v) return <Skeleton error={q.error} retry={() => void q.refetch()} />
  return (
    <>
      <Group
        {...{ title: 'Your roles' }}
        hint="Join the roles you work as; the switch at the top of the rail moves between them. Each keeps its own views and skills."
      >
        {(Object.keys(ROLES) as Role[]).map((r) => {
          const x = ROLES[r],
            on = v.joined.includes(r)
          return (
            <Row
              key={r}
              icon={x.icon}
              {...{ title: x.label }}
              hint={
                x.pending
                  ? `${x.hint}. Not available yet.`
                  : `${x.hint}. Views: ${(designNow() === 'next' ? [...new Set(x.rail.map((k) => (({ review: 'inbox', exec: 'work', running: 'agents' }) as Record<string, string>)[k] ?? k)), ...(x.rail.includes('review') ? ['codebase'] : [])] : x.rail).join(', ')}`
              }
            >
              {x.pending ? (
                <span className="rounded-full bg-fill px-2 py-0.5 text-meta font-medium text-fg-3">Coming soon</span>
              ) : on ? (
                <span className="flex items-center gap-1.5">
                  {me === r && <span className="text-meta text-fg-3">you work as this</span>}
                  {v.joined.length > 1 && (
                    <Button
                      variant="outline"
                      onClick={() => post({ joined: v.joined.filter((y) => y !== r) })}
                      className="shrink-0"
                    >
                      Leave
                    </Button>
                  )}
                </span>
              ) : (
                <Button
                  variant="outline"
                  onClick={() => post({ joined: [...v.joined, r] }).then(() => setRole(r))}
                  className="shrink-0 !text-accent-text"
                >
                  Join
                </Button>
              )}
            </Row>
          )
        })}
        {err && (
          <p role="alert" className="mx-3.5 mb-3 rounded-ctl bg-fail/10 px-3 py-2 text-small text-fail-text">
            {err}
          </p>
        )}
      </Group>
      {v.joined
        .filter((r) => r !== 'developer' && !ROLES[r].pending)
        .sort((x, y) => Number(y === me) - Number(x === me))
        .map((r) => (
          <RoleSlots key={r} role={r} v={v} onSaved={(x) => remember('/roles', { ...v, ...x })} />
        ))}
    </>
  )
}

export function RoleSlots({
  role,
  v,
  onSaved,
}: {
  role: Role
  v: RolesView
  onSaved: (x: Partial<RolesView>) => void
}) {
  const own = v.setups[role]?.slots ?? {}
  const [err, setErr] = useState<string>()
  const save = (k: string, cmd: string) => {
    setErr(undefined)
    api('/roles', {
      role,
      setup: { slots: { ...Object.fromEntries(SLOTS.map(([x]) => [x, own[x as keyof typeof own] ?? ''])), [k]: cmd } },
    }).then(
      (x: RolesView) => onSaved(x),
      (e: Error) => setErr(e.message),
    )
  }
  const ICONS: Record<string, LucideIcon> = { review: GitPullRequestArrow, revise: Wand, exec: Rocket, plan: Workflow }
  const [found, setFound] = useState<Record<string, boolean | undefined>>({})
  const seen = useCallback(
    (w: string, f: boolean | undefined) => setFound((x) => (x[w] === f ? x : { ...x, [w]: f })),
    [],
  )
  // a slot with a command (its own, or the developer's) is a card; the ones with neither fold into one quiet line
  const has = (k: string) => !!(own[k as keyof typeof own] || v.base[k as keyof typeof v.base])
  const card = ([k, label, hint]: (typeof SLOTS)[number]) => (
    <WorkflowCard
      key={k}
      work={k}
      {...{ title: label }}
      icon={ICONS[k]}
      trigger={hint}
      value={own[k as keyof typeof own] ?? ''}
      inherited={v.base[k as keyof typeof v.base] || undefined}
      onSave={(cmd) => save(k, cmd)}
      onFound={seen}
    />
  )
  const unset = SLOTS.filter(([k]) => !has(k))
  return (
    <section className="space-y-2">
      <header>
        <h3 className="text-small font-semibold text-fg-1">{ROLES[role].label}: what it runs</h3>
        <p className="text-meta text-fg-3">
          Runs you start while working as this role use these; one left alone uses the developer’s.
        </p>
      </header>
      {err && (
        <p role="alert" className="rounded-ctl bg-fail/10 px-3 py-2 text-small text-fail-text">
          {err}
        </p>
      )}
      <div className="space-y-3">
        {notFound(Object.values(found).filter((f) => f === false).length)}
        {SLOTS.filter(([k]) => has(k)).map(card)}
        {unset.length > 0 && (
          <details className="group/unset">
            <summary className="flex cursor-pointer list-none items-center gap-1 px-0.5 text-meta text-fg-3 hover:text-fg-1">
              <ChevronRight className="size-3.5 transition-transform group-open/unset:rotate-90" />
              Not set: {unset.map(([, label]) => label).join(', ')}
            </summary>
            <div className="mt-2 space-y-3">{unset.map(card)}</div>
          </details>
        )}
      </div>
    </section>
  )
}
