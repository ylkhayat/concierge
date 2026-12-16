import {
  ChevronRight,
  GitMerge,
  Images,
  UserRound,
  CircleAlert,
  FolderGit2,
  Map as MapIcon,
  Plus,
  Server,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { useMachineName } from '../machineNames.ts'
import { useBasic } from '../level.ts'
import { Tabs } from '../components/Tabs.tsx'
import { Pick } from '../ui/Pick.tsx'
import { useEffect, useState, type ReactNode } from 'react'
import type { SetupView } from '../../server/index.ts'
import { api, type Health } from '../lib.ts'
import { refresh, useApi } from '../query.ts'
import { useArm } from '../arm.tsx'
import { Skeleton } from '../components/Connections.tsx'
import { Checks, Group, input, Select, Setting, Toggle } from '../ui/settings.tsx'
import { ActBtn, Btn, Button, Why } from '../design/Button.tsx'
import { useAct } from '../act.ts'
import { Spinner } from '../design/Spinner.tsx'
import { type Org, type Toast, type Plan, type BaseInfo, hours, home, type SaveConfig } from './shared.ts'

export type Suggestion = { repo: string; prs: number; paths: string[]; watched: boolean }

export function Repositories({
  setup,
  health,
  toast,
  saveConfig,
  reload,
}: {
  setup?: SetupView
  health?: Health
  toast: Toast
  saveConfig: SaveConfig
  reload: () => Promise<unknown>
}) {
  const called = useMachineName()
  const basic = useBasic()
  // a repository being cloned onto this machine: looked at again until it is there
  const cloning = Object.values(setup?.clones ?? {}).includes('cloning')
  useEffect(() => {
    if (!cloning) return
    const t = setInterval(() => void reload().catch(() => {}), 4000)
    return () => clearInterval(t)
  }, [cloning])
  const repos = setup?.config.repos ?? {}
  // which account each repository is kept to (none: the order in Accounts)
  const pins = setup?.config.repoAccounts ?? {}
  const greens = setup?.config.mergeOnGreen ?? [] // repositories whose Ship as one PR runs merge their PR on green
  // Design's visuals (screens before and after): per workspace, and per repository over it; none set: off
  const vis = setup?.config.visuals ?? {}
  const saveVis = (next: { orgs?: Record<string, string>; repos?: Record<string, string> }, msg: string) =>
    void saveConfig({ visuals: { orgs: { ...vis.orgs, ...next.orgs }, repos: { ...vis.repos, ...next.repos } } }, msg)
  const [accts, setAccts] = useState<{ id: string; label: string }[]>([])
  useEffect(() => {
    api('/usage/accounts')
      .then((a: { id: string; label: string }[]) => setAccts(a.map(({ id, label }) => ({ id, label }))))
      .catch(() => {})
  }, [])
  const [bases, setBases] = useState<BaseInfo[]>([])
  const [suggested, setSuggested] = useState<Suggestion[]>()
  const [add, setAdd] = useState({ repo: '', path: '', status: '' })
  const anyMapping = Object.values(health?.base ?? {}).some((t) => t.state === 'running' || t.state === 'queued')
  useEffect(() => {
    api('/base')
      .then(setBases)
      .catch(() => {})
  }, [anyMapping, Object.keys(repos).length])
  useEffect(() => {
    api('/setup/repos')
      .then(setSuggested)
      .catch(() => setSuggested([]))
  }, [])

  const remove = (repo: string) => {
    const next = { ...repos }
    delete next[repo]
    return saveConfig({ repos: next }, `Stopped watching ${repo}`)
  }
  const addRepo = async (repo: string, path: string) => {
    // its GitHub link as you copied it (https, ssh, or owner/repo): the folder is its name in the working directory
    repo = repo
      .trim()
      .replace(/^(?:https?:\/\/(?:www\.)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)/, '')
      .replace(/(?:\.git)?\/?(?:[?#].*)?$/, '')
      .split('/')
      .slice(0, 2)
      .join('/')
    path = path.trim() || repo.split('/')[1] || ''
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo))
      return setAdd((a) => ({ ...a, status: "Paste the repository's GitHub link, e.g. https://github.com/acme/api" }))
    setAdd((a) => ({ ...a, status: 'checking' }))
    const v = await api('/setup/validate', { repo, path }).catch(() => ({ ok: false, error: 'Could not check' }))
    if (!v.ok) return setAdd((a) => ({ ...a, status: v.error }))
    await saveConfig(
      { repos: { ...repos, [repo]: path } },
      v.clone ? `Watching ${repo}: each machine clones it into its working directory` : `Watching ${repo}`,
    )
    refresh('/orgs')
    refresh('/workspaces/offers') // its organization is a workspace now, if it wasn't
    setAdd({ repo: '', path: '', status: '' })
  }
  const offers = (suggested ?? []).filter(
    (s) => !Object.keys(repos).some((r) => r.toLowerCase() === s.repo.toLowerCase()) && s.paths.length,
  )
  const orgsQ = useApi<Org[]>('/orgs', { staleTime: 60_000 })

  // the workspaces: the organizations Concierge works with, each with the repositories watched in it
  const owners = orgsQ.data?.map((o) => o.owner) ?? [...new Set(Object.keys(repos).map((r) => r.split('/')[0]))]
  const changed = () => {
    refresh('/orgs')
    refresh('/workspaces/offers')
    return reload()
  }
  // one workspace at a time, each a tab (kept per browser): every organization's settings, teams and repositories at
  // once made one long page to scroll through
  const [wsPick, setWsPick] = useState(() => {
    try {
      return localStorage.getItem('settings:workspace') ?? ''
    } catch {
      return ''
    }
  })
  const shown = owners.includes(wsPick) ? wsPick : owners[0]
  const pickWs = (w: string) => {
    setWsPick(w)
    try {
      localStorage.setItem('settings:workspace', w)
    } catch {
      /* private window */
    }
  }
  return (
    <>
      <p className="px-0.5 text-small text-fg-3">
        Reviews, your PRs, plans, compliance and Ship act only on these, not on every organization your GitHub account
        belongs to. Each machine keeps them in {setup?.workDir ? home(setup.workDir) : 'its CODE_DIR'} and clones only
        the ones you allow.
      </p>
      {owners.length > 0 && (
        <div className="overflow-x-auto [scrollbar-width:none]">
          <Tabs
            as="tab"
            label="Workspaces"
            value={shown ?? ''}
            onChange={pickWs}
            options={owners.map((owner) => {
              const n = Object.keys(repos).filter((r) => r.split('/')[0] === owner).length,
                o = orgsQ.data?.find((x) => x.owner === owner)
              return {
                id: owner,
                title: `${owner}: ${n} repositor${n === 1 ? 'y' : 'ies'} watched`,
                label: (
                  <span className="inline-flex items-center gap-1.5 font-mono">
                    {owner}
                    {o?.personal && <span className="font-sans text-micro text-fg-4">you</span>}
                    <span className="font-sans text-micro tabular-nums text-fg-4">{n}</span>
                  </span>
                ),
              }
            })}
          />
        </div>
      )}
      {owners
        .filter((owner) => owner === shown)
        .map((owner) => {
          const o = orgsQ.data?.find((x) => x.owner === owner),
            mine = Object.entries(repos).filter(([r]) => r.split('/')[0] === owner),
            org = setup?.cloneOn?.[`${owner}/*`] ?? [],
            orgVis = (vis.orgs?.[owner] ?? 'off') as VisMode
          return (
            <section key={owner} className="card overflow-hidden">
              <WorkspaceHead
                owner={owner}
                personal={!!o?.personal}
                count={mine.length}
                onRemoved={changed}
                toast={toast}
              />
              {/* what every repository here gets unless it says otherwise */}
              {!basic && (
                <div className="border-b border-line bg-fill/30 px-4 py-1">
                  {(setup?.machines?.length ?? 0) > 1 && (
                    <Setting
                      label="Clone on"
                      hint="Every repository here may be checked out on the machines ticked; a repository can add more of its own"
                    >
                      <Checks
                        label={`Machines that may clone ${owner}'s repositories`}
                        value={org}
                        options={setup!.machines.map((m) => ({
                          value: m,
                          label: called(m),
                          sub: m === setup?.machine ? 'this one' : undefined,
                        }))}
                        onToggle={(m, on) =>
                          api('/repos/clone-on', { repo: `${owner}/*`, machine: m, on }).then(
                            () => {
                              toast(
                                on
                                  ? `${owner}'s repositories may be cloned on ${called(m)}`
                                  : `${owner} is no longer allowed on ${called(m)} as a whole`,
                              )
                              return reload()
                            },
                            (e: Error) => toast(e.message, 'error'),
                          )
                        }
                      />
                    </Setting>
                  )}
                  <Setting
                    label="Visuals"
                    hint="Design: its PRs' screens, before and after. Auto captures the PRs that change what people see"
                  >
                    <Tabs
                      size="sm"
                      label={`Visuals for ${owner}'s repositories`}
                      value={orgVis}
                      options={VIS_TABS}
                      onChange={(m) =>
                        saveVis(
                          { orgs: { [owner]: m } },
                          `${owner}: visuals ${m === 'auto' ? 'for PRs that change what people see' : m}`,
                        )
                      }
                    />
                  </Setting>
                </div>
              )}
              {o?.tracker === 'linear' && setup && (
                <div className="border-b border-line">
                  <p className="px-4 pt-2.5 label text-fg-4">Linear teams</p>
                  <WorkspaceTeams setup={setup} owner={owner} saveConfig={saveConfig} />
                </div>
              )}
              <div className="divide-y divide-line">
                {mine.length === 0 && (
                  <p className="px-4 py-3 text-small text-fg-3">
                    No repositories watched in {owner} yet: add them below.
                  </p>
                )}
                {mine.map(([repo, path]) => (
                  <RepoCard
                    key={repo}
                    startIn={setup?.config.startIn?.[repo]}
                    repo={repo}
                    path={path}
                    meta={bases.find((b) => b.repo === repo)?.meta}
                    task={health?.base?.[repo]}
                    toast={toast}
                    onRemove={() => remove(repo)}
                    clone={setup?.clones?.[repo]}
                    machines={setup?.machines ?? []}
                    machine={setup?.machine}
                    allowed={setup?.cloneOn?.[repo] ?? []}
                    byOrg={org}
                    removed={setup?.removeFrom?.[repo] ?? []}
                    here={Object.entries(setup?.checkedOut ?? {})
                      .filter(([, rs]) => rs.includes(repo))
                      .map(([m]) => m)}
                    route={setup?.placement?.find((r) => r.repo === repo)}
                    onAllow={(m, on) =>
                      api('/repos/clone-on', { repo, machine: m, on }).then(
                        () => {
                          toast(on ? `${repo} may be cloned on ${called(m)}` : `${repo} stays off ${called(m)}`)
                          return reload()
                        },
                        (e: Error) => toast(e.message, 'error'),
                      )
                    }
                    accounts={accts}
                    pin={pins[repo]}
                    onPin={(a) => {
                      const next = { ...pins }
                      if (a) next[repo] = a
                      else delete next[repo]
                      void saveConfig(
                        { repoAccounts: next },
                        a
                          ? `${repo} runs only on ${accts.find((x) => x.id === a)?.label ?? a}`
                          : `${repo} follows the account order`,
                      )
                    }}
                    merge={greens.includes(repo)}
                    onMerge={(on) =>
                      void saveConfig(
                        { mergeOnGreen: on ? [...greens, repo] : greens.filter((r) => r !== repo) },
                        on ? `${repo}: Ship as one PR merges once checks pass` : `${repo}: you merge its PRs yourself`,
                      )
                    }
                    visuals={(vis.repos?.[repo] as VisMode | undefined) ?? 'workspace'}
                    orgVisuals={orgVis}
                    onVisuals={(m) => {
                      const next = { ...vis.repos }
                      if (m === 'workspace') delete next[repo]
                      else next[repo] = m
                      void saveConfig(
                        { visuals: { orgs: vis.orgs ?? {}, repos: next } },
                        m === 'workspace' ? `${repo}: visuals as ${owner}` : `${repo}: visuals ${m}`,
                      )
                    }}
                  />
                ))}
                <OwnerRepos owner={owner} watched={Object.keys(repos)} onAdd={(r) => addRepo(r, '')} />
              </div>
            </section>
          )
        })}

      <Group
        title="Add a workspace"
        hint="An organization Concierge should work with (or you): then pick which of its repositories it watches. Your GitHub account's organizations are offered; any other one by its name."
      >
        <AddWorkspace onAdded={changed} toast={toast} />
        <div className="space-y-2 px-4 py-3.5">
          <p className="text-meta text-fg-3">
            Or a single repository by its GitHub link: its organization becomes a workspace with it.
            {offers.length > 0 && ' From your recent PRs:'}
          </p>
          {offers.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {offers.slice(0, 6).map((s) => (
                <Button
                  variant="bare"
                  key={s.repo}
                  onClick={() => addRepo(s.repo, s.paths[0])}
                  tip={home(s.paths[0])}
                  className="group inline-flex items-center gap-1.5 rounded-full bg-fill/60 px-3 py-1 font-mono text-small ring-1 ring-line transition-all hover:bg-white hover:ring-accent"
                >
                  <Plus className="size-3 text-fg-3 group-hover:text-accent" />
                  {s.repo}
                  {s.prs > 0 && <span className="font-sans text-micro text-fg-3">{s.prs} PRs</span>}
                </Button>
              ))}
            </div>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              value={add.repo}
              onChange={(e) => setAdd({ ...add, repo: e.target.value, status: '' })}
              placeholder="https://github.com/owner/repo"
              className={`${input} flex-1 font-mono`}
              onKeyDown={(e) => e.key === 'Enter' && addRepo(add.repo, '')}
            />
            <Button
              variant="primary"
              onClick={() => addRepo(add.repo, '')}
              disabled={!add.repo || add.status === 'checking'}
              className="shrink-0"
            >
              {add.status === 'checking' ? <Spinner size="sm" /> : <Plus className="size-3.5" />}Add
            </Button>
          </div>
          {add.status && add.status !== 'checking' && (
            <p className="flex items-center gap-1.5 text-small text-fail-text">
              <CircleAlert className="size-3.5" />
              {add.status}
            </p>
          )}
        </div>
      </Group>
    </>
  )
}

/** A workspace's heading: its name, how many repositories it watches, who may clone them, and taking it away. */
export function WorkspaceHead({
  owner,
  personal,
  count,
  onRemoved,
  toast,
}: {
  owner: string
  personal: boolean
  count: number
  onRemoved: () => unknown
  toast: Toast
}) {
  const { armed, arm } = useArm()
  const remove = () =>
    api('/workspaces', { owner, on: false }).then(() => {
      toast(
        count
          ? `${owner} is no longer a workspace: its ${count} repositor${count === 1 ? 'y is' : 'ies are'} no longer watched`
          : `${owner} is no longer a workspace`,
      )
      return onRemoved()
    })
  return (
    <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
      <h3 className="font-mono text-body font-semibold text-fg-1">{owner}</h3>
      {personal && <span className="rounded-chip bg-fill px-1.5 py-px text-micro font-medium text-fg-3">you</span>}
      <span className="text-meta text-fg-3">
        {count} repositor{count === 1 ? 'y' : 'ies'} watched
      </span>
      <span className="ml-auto flex items-center gap-2">
        <ActBtn
          variant="bare"
          run={remove}
          confirm={{
            armed: armed === 'remove',
            arm: (go) => arm('remove', go),
            label: count ? `Confirm: stop watching ${count}` : 'Confirm',
          }}
          className="rounded-ctl px-2 py-1 text-meta font-medium text-fg-3 hover:bg-fail/10 hover:text-fail-text"
        >
          Remove workspace
        </ActBtn>
      </span>
    </header>
  )
}

/** A workspace's repositories on GitHub, to watch with a click: found by name, the most recently pushed first. */
export function OwnerRepos({
  owner,
  watched,
  onAdd,
}: {
  owner: string
  watched: string[]
  onAdd: (repo: string) => Promise<unknown>
}) {
  const [open, setOpen] = useState(false),
    [find, setFind] = useState('')
  const q = useApi<{ repo: string; description?: string; private: boolean }[]>(
    open ? `/workspaces/${encodeURIComponent(owner)}/repos` : undefined,
    { staleTime: 5 * 60_000 },
  )
  const have = new Set(watched.map((r) => r.toLowerCase()))
  const list = (q.data ?? []).filter(
    (r) => !have.has(r.repo.toLowerCase()) && r.repo.toLowerCase().includes(find.trim().toLowerCase()),
  )
  if (!open)
    return (
      <Button
        variant="bare"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-small font-medium text-accent-text hover:bg-hover"
      >
        <Plus className="size-3.5" />
        Add from {owner}&rsquo;s repositories
      </Button>
    )
  return (
    <div className="space-y-2 px-4 py-3">
      <div className="flex items-center gap-2">
        <input
          value={find}
          onChange={(e) => setFind(e.target.value)}
          autoFocus
          placeholder={`Find a repository in ${owner}`}
          className={`${input} flex-1`}
        />
        <Button
          variant="bare"
          onClick={() => setOpen(false)}
          className="rounded-ctl px-2 py-1 text-meta font-medium text-fg-3 hover:bg-hover hover:text-fg-1"
        >
          Done
        </Button>
      </div>
      {q.isLoading ? (
        <Skeleton rows={3} />
      ) : q.error ? (
        <p className="text-small text-fail-text">{(q.error as Error).message}</p>
      ) : !list.length ? (
        <p className="text-small text-fg-3">{find ? 'None matches.' : 'Every repository here is watched.'}</p>
      ) : (
        <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-ctl ring-1 ring-line">
          {list.slice(0, 100).map((r) => (
            <li key={r.repo} className="flex items-center gap-2 px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-small text-fg-1">
                  {r.repo.split('/')[1]}
                  {r.private && <span className="ml-1.5 font-sans text-micro text-fg-4">private</span>}
                </span>
                {r.description && <span className="block truncate text-meta text-fg-3">{r.description}</span>}
              </span>
              <ActBtn
                variant="bare"
                icon={Plus}
                run={async () => {
                  await onAdd(r.repo)
                }}
                className="shrink-0 rounded-ctl px-2 py-1 text-meta font-medium text-accent-text ring-1 ring-accent/30 hover:bg-accent-soft"
              >
                Watch
              </ActBtn>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Adding a workspace: you, or one of your GitHub account's organizations (offered only here), or any other by name. */
export function AddWorkspace({ onAdded, toast }: { onAdded: () => unknown; toast: Toast }) {
  const q = useApi<{ owner: string; personal: boolean }[]>('/workspaces/offers', { staleTime: 10 * 60_000 })
  const [name, setName] = useState('')
  const add = (owner: string) => {
    owner = owner
      .trim()
      .replace(/^https?:\/\/(www\.)?github\.com\//, '')
      .split('/')[0]
    if (!owner) return
    return api('/workspaces', { owner, on: true }).then(() => {
      toast(`${owner} is a workspace: pick its repositories`)
      setName('')
      return onAdded()
    })
  }
  const typed = useAct(async () => {
    await add(name)
  })
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 py-3.5">
      {(q.data ?? []).map((o) => (
        <ActBtn
          variant="bare"
          key={o.owner}
          run={async () => {
            await add(o.owner)
          }}
          className="group inline-flex items-center gap-1.5 rounded-full bg-fill/60 px-3 py-1 font-mono text-small ring-1 ring-line transition-all hover:ring-accent"
        >
          <Plus className="size-3 text-fg-3 group-hover:text-accent" />
          {o.owner}
          {o.personal && <span className="font-sans text-micro text-fg-3">you</span>}
        </ActBtn>
      ))}
      <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-line-strong py-0.5 pl-3 pr-1 focus-within:border-accent/60">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void typed.run()
          }}
          placeholder="another organization"
          aria-label="Add an organization as a workspace"
          className="w-40 bg-transparent font-mono text-small outline-none placeholder:text-fg-4"
        />
        <Btn
          variant="bare"
          act={typed}
          why="none"
          icon={Plus}
          label="Add"
          disabled={!name.trim()}
          className="rounded-full p-1 text-fg-3 hover:text-accent-text disabled:opacity-40"
        />
      </span>
      <Why>{typed.error}</Why>
    </div>
  )
}

export type VisMode = 'off' | 'auto' | 'always'

export const VIS_TABS: { id: VisMode; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'auto', label: 'Auto' },
  { id: 'always', label: 'Always' },
]

/** A fact about a repository on its closed row: read, never clicked. */
export const Fact = ({
  icon: Icon,
  children,
  tone = 'text-fg-3',
  title,
}: {
  icon: LucideIcon
  children: ReactNode
  tone?: string
  title?: string
}) => (
  <span title={title} className={`inline-flex items-center gap-1 text-meta ${tone}`}>
    <Icon className="size-3 shrink-0" />
    {children}
  </span>
)

/**
 * A watched repository: one line closed (its name, where it lives, and the few facts that matter at a glance), its
 * settings when opened, each with the control its kind of choice takes: checkboxes for any of several, a dropdown for
 * one of many, a segmented control for one of a few, a switch for on or off. One that needs you opens by itself.
 */
export function StartIn({ repo, value, toast }: { repo: string; value?: string; toast: Toast }) {
  const [v, setV] = useState(value ?? '')
  const put = useAct(() => api('/repos/start-in', { repo, folder: v }), {
    onDone: () => toast(v.trim() ? `${repo}: runs start in ${v.trim()}` : `${repo}: runs start at its root`),
  })
  const save = () => {
    if (v.trim() === (value ?? '')) return
    void put.run()
  }
  return (
    <>
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        placeholder="the root"
        aria-label={`Folder ${repo}'s runs start in`}
        className="w-48 rounded-ctl bg-fill px-2.5 py-1 font-mono text-small text-fg-1 outline-none focus:ring-1 focus:ring-accent/60"
      />
      <Why>{put.error}</Why>
    </>
  )
}

export function RepoCard({
  startIn,
  repo,
  path,
  meta,
  task,
  toast,
  onRemove,
  accounts,
  pin,
  onPin,
  clone,
  machines = [],
  machine,
  allowed = [],
  byOrg = [],
  removed = [],
  here = [],
  onAllow,
  route,
  merge,
  onMerge,
  visuals,
  orgVisuals,
  onVisuals,
}: {
  startIn?: string // the folder its runs start in
  route?: { order: string[]; why?: string } // where its work runs, best first (the placement matrix: machines.ts route)
  clone?: string // not on this machine yet: 'cloning', 'not-here' (not allowed on it), or why the clone failed
  machines?: string[]
  machine?: string
  allowed?: string[]
  byOrg?: string[]
  removed?: string[]
  here?: string[]
  onAllow?: (machine: string, on: boolean) => void // several machines: where it may be cloned
  repo: string
  path: string
  meta?: BaseInfo['meta']
  task?: NonNullable<Health['base']>[string]
  toast: Toast
  onRemove: () => unknown
  accounts: { id: string; label: string }[]
  pin?: string
  onPin: (account?: string) => void
  merge: boolean
  onMerge: (on: boolean) => void // Ship as one PR merges its PR once green (your own projects)
  visuals: VisMode | 'workspace'
  orgVisuals: VisMode
  onVisuals: (m: VisMode | 'workspace') => void // Design's visuals, over its workspace's
}) {
  const called = useMachineName()
  const basic = useBasic()
  const [plan, setPlan] = useState<Plan | { error: string }>()
  const { armed, arm } = useArm() // stop watching takes a second click
  const busy = task?.state === 'running' || task?.state === 'queued'
  useEffect(() => {
    if (!busy && !clone)
      api(`/base/plan?repo=${encodeURIComponent(repo)}`).then(setPlan, (e: Error) => setPlan({ error: e.message }))
  }, [repo, busy, task?.endedAt, clone])
  const act = (action: 'start' | 'cancel') =>
    api('/base', { repo, action }).then(() =>
      toast(action === 'start' ? `Mapping ${repo}` : 'Mapping stopped; finished folders are kept'),
    )
  const p = plan && !('error' in plan) ? plan : undefined
  const pct = task?.total ? Math.round(((task.done ?? 0) / task.total) * 100) : 0
  const coverage = p ? Math.round((p.known / Math.max(1, p.folders)) * 100) : 0
  // what needs you: a clone that failed, or nowhere its work can run; such a row opens by itself
  const trouble =
    (clone &&
      clone !== 'cloning' &&
      clone !== 'not-here' &&
      !clone.startsWith('kept:') &&
      !clone.startsWith('leaving:')) ||
    (machines.length > 1 && route && !route.order.length)
  const [open, setOpen] = useState(!!trouble)

  const status =
    clone === 'cloning' ? (
      <span className="inline-flex items-center gap-1.5 text-run-text">
        <Spinner size="xs" />
        Cloning onto this machine
      </span>
    ) : clone === 'not-here' ? (
      'Not on this machine'
    ) : clone?.startsWith('kept:') || clone?.startsWith('leaving:') ? (
      <span className="text-wait-text">Unticked here, {clone.replace(/^(kept|leaving): /, '')}</span>
    ) : clone ? (
      <span className="text-fail-text">{clone}</span>
    ) : undefined
  const mapped = clone !== 'not-here' && !clone?.startsWith('kept:') && !clone?.startsWith('leaving:')
  const link = 'shrink-0 text-meta font-medium text-accent-text hover:underline disabled:opacity-40'
  const ticked = machines.filter(
    (m) => !removed.includes(m) && (allowed.includes(m) || byOrg.includes(m) || here.includes(m)),
  )
  const visNow = visuals === 'workspace' ? orgVisuals : visuals
  const acct = pin ? (accounts.find((a) => a.id === pin)?.label ?? pin) : undefined
  const mapText = busy
    ? `Mapping · ${pct}%`
    : p
      ? p.toMap === 0
        ? 'Mapped'
        : p.mapped
          ? `${p.toMap} folders to map`
          : 'Not mapped'
      : undefined
  return (
    <div className={open ? 'bg-fill/20' : ''}>
      <Button
        variant="bare"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-hover"
      >
        <ChevronRight
          className={`size-4 shrink-0 text-fg-4 transition-transform duration-200 ${open ? 'rotate-90' : ''}`}
        />
        <span className="flex size-8 shrink-0 items-center justify-center rounded-ctl bg-fill text-fg-3">
          <FolderGit2 className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-mono text-body font-semibold text-fg-1">{repo.split('/')[1]}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-meta text-fg-3">
            <span className="truncate font-mono" title={path}>
              {home(path)}
            </span>
            {status && (
              <>
                <span className="text-fg-4">·</span>
                <span className="truncate">{status}</span>
              </>
            )}
          </span>
        </span>
        {/* the facts that matter at a glance, quiet: what it runs on, its account, Design, its map */}
        {!basic && (
          <span className="hidden shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-1 md:flex">
            {machines.length > 1 &&
              route &&
              (route.order.length ? (
                <Fact icon={Server} title={`Runs on ${route.order.join(', then ')}`}>
                  {called(route.order[0])}
                </Fact>
              ) : (
                <Fact icon={CircleAlert} tone="text-wait-text">
                  Can't run now
                </Fact>
              ))}
            {acct && (
              <Fact icon={UserRound} title="Kept to this account">
                {acct}
              </Fact>
            )}
            {visNow !== 'off' && (
              <Fact icon={Images} tone="text-accent-text" title="Design's visuals">
                Visuals {visNow}
              </Fact>
            )}
            {merge && (
              <Fact icon={GitMerge} title="Ship as one PR merges once checks pass">
                Merges itself
              </Fact>
            )}
            {mapped && mapText && (
              <Fact icon={MapIcon} tone={busy ? 'text-run-text' : p?.toMap === 0 ? 'text-fg-3' : 'text-wait-text'}>
                {mapText}
              </Fact>
            )}
          </span>
        )}
      </Button>
      {open && (
        <div className="animate-[rise-in_220ms_var(--ease-snappy)_both] border-t border-line px-4 pb-3 pl-[4.25rem] pt-1">
          {!basic && (
            <>
              {machines.length > 1 && onAllow && (
                <Setting
                  label="Machines"
                  hint="Where it may be checked out. A new machine holds none until ticked; unticking takes the checkout off, saving what is only there first"
                >
                  <Checks
                    label={`Machines that may clone ${repo}`}
                    value={ticked}
                    options={machines.map((m) => ({
                      value: m,
                      label: called(m),
                      sub:
                        [
                          m === machine ? 'this one' : '',
                          byOrg.includes(m) && !allowed.includes(m) ? 'from the workspace' : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || undefined,
                    }))}
                    onToggle={(m, on) => onAllow(m, on)}
                  />
                </Setting>
              )}
              {machines.length > 1 && route && (
                <Setting
                  label="Runs on"
                  hint="Its reviews, revisions and tickets: the main server when it may have it, then the machine you work on, then the others"
                >
                  {route.order.length ? (
                    <p className="pt-1 text-small text-fg-1">
                      <b className="font-semibold">{called(route.order[0])}</b>
                      {route.order.length > 1 && (
                        <span className="text-fg-3">
                          , then{' '}
                          {route.order
                            .slice(1)
                            .map((m) => called(m))
                            .join(', ')}{' '}
                          when it's full or offline
                        </span>
                      )}
                    </p>
                  ) : (
                    <p className="pt-1 text-small text-wait-text">Nowhere now: {route.why}</p>
                  )}
                </Setting>
              )}
              {accounts.length > 1 && (
                <Setting
                  label="Account"
                  hint="Kept to one account: every run here uses only it, and waits at its limit instead of moving to another"
                >
                  <Select
                    label={`The account ${repo} runs on`}
                    value={pin ?? ''}
                    onChange={(v) => onPin(v || undefined)}
                    options={[
                      { value: '', label: 'Any: follows the order in Accounts' },
                      ...accounts.map((a) => ({ value: a.id, label: a.label })),
                    ]}
                  />
                </Setting>
              )}
              <Setting
                label="Visuals"
                hint="Design: its PRs' screens, before and after. Auto captures the PRs that change what people see"
              >
                <Tabs
                  size="sm"
                  label={`Visuals for ${repo}`}
                  value={visuals}
                  onChange={onVisuals}
                  options={[{ id: 'workspace' as const, label: `As workspace · ${orgVisuals}` }, ...VIS_TABS]}
                />
              </Setting>
              <Setting
                label="Start in"
                hint="A folder of the repository its runs start in, for a repository that refuses an agent at its root (e.g. fde). Empty: the root"
              >
                <StartIn repo={repo} value={startIn} toast={toast} />
              </Setting>
              <Setting
                label="Ship as one PR"
                hint="For your own projects: it merges its pull request itself once the checks pass. Leave off where others review"
              >
                <span className="flex items-center gap-2.5 pt-0.5">
                  <Toggle on={merge} onChange={onMerge} label={`Let Ship as one PR merge in ${repo}`} />
                  <span className="text-small text-fg-2">{merge ? 'Merges itself when green' : 'You merge'}</span>
                </span>
              </Setting>
              {mapped && (
                <Setting
                  label="Map"
                  hint="Its codebase map, made from this machine's checkout: what Explain and the agents read first"
                >
                  <div className="flex items-center gap-3 pt-1">
                    <span className="flex h-1 w-24 shrink-0 overflow-hidden rounded-full bg-fill-strong">
                      <span
                        className={`h-full rounded-full transition-all duration-700 ease-[var(--ease-snappy)] ${busy ? 'bg-accent' : coverage === 100 ? 'bg-ok' : 'bg-accent/50'}`}
                        style={{ width: `${busy ? Math.max(3, pct) : coverage}%` }}
                      />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-small text-fg-2">
                      {busy ? (
                        `${task?.under ? `Mapping ${task.under}` : 'Mapping'} · ${task?.step ?? 'queued'}`
                      ) : task?.state === 'failed' ? (
                        <span className="text-fail-text">{task.error}</span>
                      ) : p ? (
                        p.toMap === 0 ? (
                          `Up to date · ${p.folders} folders on ${p.branch}${meta ? ` · ${hours(meta.mappedAt)}` : ''}`
                        ) : p.mapped ? (
                          p.complete ? (
                            `${p.toMap} folders changed on ${p.branch}`
                          ) : (
                            `${p.known} of ${p.folders} folders`
                          )
                        ) : (
                          `Not mapped · ${p.folders} folders on ${p.branch}`
                        )
                      ) : plan ? (
                        <span className="text-fail-text">{(plan as { error: string }).error}</span>
                      ) : (
                        <span className="text-fg-3">Checking…</span>
                      )}
                    </span>
                    {busy ? (
                      <ActBtn
                        variant="bare"
                        run={() => act('cancel')}
                        className={`${link} !text-fg-3 hover:!text-fail-text`}
                      >
                        Stop
                      </ActBtn>
                    ) : p && p.toMap > 0 ? (
                      <ActBtn variant="bare" run={() => act('start')} className={link}>
                        {p.mapped ? (p.complete ? 'Update' : 'Finish') : 'Map it'} · ~${p.estimateUsd.toFixed(2)}
                      </ActBtn>
                    ) : null}
                  </div>
                </Setting>
              )}
            </>
          )}
          <div className="flex justify-end pt-1">
            <ActBtn
              variant="bare"
              run={async () => {
                await onRemove()
              }}
              icon={Trash2}
              tip="Its codebase map is kept"
              aria-label={`Stop watching ${repo}`}
              confirm={{ armed: armed === 'remove', arm: (go) => arm('remove', go), label: 'Confirm: stop watching' }}
              className="inline-flex items-center gap-1.5 rounded-ctl px-2 py-1 text-meta font-medium text-fg-3 transition-colors hover:bg-fail/10 hover:text-fail-text"
            >
              Stop watching
            </ActBtn>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Ship's setup, all of it a click: which Linear teams' tickets show (each team from Linear itself), the repository
 * each team's tickets are worked in (one pill per watched repository), and the tools a run may use. Each change is
 * saved as it is made.
 */
/**
 * A workspace's Linear teams: the teams whose tickets are worked in its repositories, and the teams not given a
 * repository yet (each can be given one of this workspace's). Whether Ship shows a team, and where its tickets are
 * worked, set here, where the workspace is.
 */
export function WorkspaceTeams({
  setup,
  owner,
  saveConfig,
}: {
  setup: SetupView
  owner: string
  saveConfig: SaveConfig
}) {
  const basic = useBasic()
  const x = setup.config.exec
  const teamsQ = useApi<{ teams: { id: string; key: string; name: string }[] }>(
    setup.linearKey ? '/plans/teams' : undefined,
    { staleTime: 10 * 60_000 },
  )
  const repos = Object.keys(setup.config.repos).filter((r) => r.split('/')[0] === owner)
  const known = teamsQ.data?.teams ?? []
  const all = !x.teams.length
  const keys = [...new Set([...known.map((t) => t.key), ...x.teams, ...Object.keys(x.repoByPrefix)])].sort()
  // this workspace's: worked in one of its repositories; a team with none yet is offered here too
  const ours = keys.filter((k) => !x.repoByPrefix[k] || repos.includes(x.repoByPrefix[k]))
  const save = (patch: Partial<typeof x>, msg: string) => saveConfig({ exec: { ...x, ...patch } }, msg)
  const showTeam = (k: string) => {
    const on = all || x.teams.includes(k)
    const next = all ? keys.filter((t) => t !== k) : on ? x.teams.filter((t) => t !== k) : [...x.teams, k]
    save({ teams: next.length === keys.length ? [] : next }, `${k}: ${on ? 'hidden from Ship' : 'shown in Ship'}`)
  }
  const setRepo = (k: string, r?: string) => {
    const { [k]: _, ...rest } = x.repoByPrefix
    save(
      { repoByPrefix: r ? { ...rest, [k]: r } : rest },
      r ? `${k} tickets are worked in ${r}` : `${k}: no repository`,
    )
  }
  if (!setup.linearKey)
    return (
      <p className="px-4 py-3 text-small text-fg-3">
        Linear isn't connected: paste a Linear API key under Machines → Shared keys.
      </p>
    )
  if (teamsQ.isLoading)
    return (
      <div className="px-4 py-3">
        <Skeleton rows={2} />
      </div>
    )
  if (!ours.length)
    return (
      <p className="px-4 py-3 text-small text-fg-3">Every Linear team your key sees is worked in another workspace.</p>
    )
  return (
    <div className="divide-y divide-line">
      {ours.map((k) => {
        const on = all || x.teams.includes(k),
          repo = x.repoByPrefix[k]
        return (
          <div
            key={k}
            className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 transition-opacity ${on ? '' : 'opacity-55'}`}
          >
            <span className="flex h-7 min-w-11 shrink-0 items-center justify-center rounded-ctl bg-fill px-1.5 font-mono text-meta font-semibold text-fg-1">
              {k}
            </span>
            <div className="min-w-0 flex-1 basis-32">
              <div className="truncate text-small font-medium text-fg-1">
                {known.find((t) => t.key === k)?.name ?? k}
              </div>
              <div className="text-meta text-fg-3">
                {!on ? (
                  'Hidden from Ship'
                ) : repo ? (
                  <>
                    Worked in <span className="font-mono">{repo}</span>
                  </>
                ) : (
                  <span className="text-wait-text">Pick its repository here, or leave it to another workspace</span>
                )}
              </div>
            </div>
            {on && repos.length > 0 && (
              <Pick
                label={`${k}: repository`}
                value={repo}
                onChange={(r) => setRepo(k, repo === r ? undefined : r)}
                options={repos.map((r) => ({ value: r, mono: true, hint: r, label: r.split('/')[1] ?? r }))}
              />
            )}
            {!basic && <Toggle label={`Show ${k} in Ship`} on={on} onChange={() => showTeam(k)} />}
          </div>
        )
      })}
    </div>
  )
}
