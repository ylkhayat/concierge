import { K } from '../design/shortcuts.ts'
import { useBasic, type Custom, type Level } from '../level.ts'
import { Swap } from '../design/Swap.tsx'
import { useApi, useStale } from '../query.ts'
import { Tabs } from './Tabs.tsx'
import { useLevelSwitch } from '../next/kit/LevelSwitch.tsx'
import { Kept } from '../settings/Kept.tsx'
import {
  ArrowLeft,
  BookOpen,
  CircleHelp,
  Bot,
  Network,
  Palette,
  Search,
  Workflow,
  Coins,
  FolderGit2,
  ShieldCheck,
  Gauge,
  PlugZap,
  Settings2,
  Sparkles,
  UsersRound,
  Wand,
  type LucideIcon,
} from 'lucide-react'
import { usePhone } from './NextPanel.tsx'
import { useEffect, useRef, useState } from 'react'
import type { SetupView } from '../../server/index.ts'
import { api, type Health, type Theme, smooth } from '../lib.ts'
import { LoadFail } from './Connections.tsx'
import { ROW, RowFail } from '../ui/settings.tsx'
import { MachinesSettings } from './MachinesSettings.tsx'
import { Integrations } from '../settings/Integrations.tsx'
import { LiveUpdates } from './LiveUpdates.tsx'
import { SETTINGS } from '../copy.ts'
import { SETTINGS_INDEX, SETTINGS_SUB, type Found, titled } from '../settingsIndex.ts'
import { Caught } from '../ui/Caught.tsx'
import { Settled } from '../ui/Settled.tsx'
import { Button, IconButton } from '../design/Button.tsx'
import { SearchField } from '../design/SearchField.tsx'
import { Segmented } from '../design/Segmented.tsx'
import { Kbd } from '../design/Kbd.tsx'
import { PaneScroll } from '../next/kit/Panes.tsx'
import { PageHead } from '../next/kit/PageHead.tsx'
import { ListRow, SectionLabel } from '../next/kit/Row.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { Shell } from '../settings/Shell.tsx'
import { AsideNode } from '../settings/Aside.tsx'
import { type SettingsTab, type Toast, type Save, type SaveConfig } from '../settings/shared.ts'
import { Agents } from '../settings/Accounts.tsx'
import { Repositories } from '../settings/Repos.tsx'
import { Skills } from '../settings/Skills.tsx'
import { Workflows, WorkflowCards, ReviewInRow, RolesSettings } from '../settings/Workflows.tsx'
import { ComplianceSettings } from '../settings/Compliance.tsx'
import { DailyBudget, Exec, Usage } from '../settings/Limits.tsx'
import { Access, Update, JoinRequests, MachineKey, BackupKey, Machines, Tailnet } from '../settings/Machines.tsx'
import { Appearance } from '../settings/Appearance.tsx'
import { About, HowItWorks } from '../settings/About.tsx'
import { HowItWorksNext } from '../settings/HowItWorksNext.tsx'
import { meWordOf, useUpdate } from '../next/shell/Status.tsx'
import { MachinesPage } from '../settings/MachinesPage.tsx'
import '../settings/settings.css'

/** On Machines' line: what the dot on you is for. */
function MachinesWord() {
  const up = useUpdate()
  const word = up.down.length ? `${up.down.length} down` : meWordOf(up) // (beside "Machines", in a narrow list)
  return (
    word && (
      <span className="flex items-center gap-1.5 text-meta text-fg-3">
        <span aria-hidden className="size-1.5 rounded-full bg-accent" />
        {word}
      </span>
    )
  )
}
export type { SettingsTab, SaveConfig } from '../settings/shared.ts'
export { Agents, blocked, type AccountView, type ProvidersView } from '../settings/Accounts.tsx'
export { Exec } from '../settings/Limits.tsx'
export { forgetSkills, SkillSources, skillsFor, type FoundSkill } from '../settings/Skills.tsx'
export { WorkflowCard } from '../settings/Workflows.tsx'
export { guessSkill } from '../skillGuess.ts'

const ALIAS: Partial<Record<SettingsTab, SettingsTab>> = {
  general: 'workflows',
  exec: 'workflows',
  agents: 'accounts',
  usage: 'spend',
  company: 'compliance',
}

type Page = { id: SettingsTab; label: string; hint: string; icon: LucideIcon }

const NAV: { group: string; pages: Page[] }[] = [
  {
    group: 'Start',
    pages: [
      {
        id: 'overview',
        label: SETTINGS.overview,
        hint: 'What runs when, and on what',
        icon: Workflow,
      },
    ],
  },
  {
    group: 'Work',
    pages: [
      { id: 'roles', label: SETTINGS.roles, hint: 'Your roles and what each runs', icon: UsersRound },
      {
        id: 'workflows',
        label: SETTINGS.workflows,
        hint: 'What starts each flow, and its command',
        icon: Wand,
      },
      {
        id: 'skills',
        label: SETTINGS.skills,
        hint: 'Where skills come from',
        icon: Sparkles,
      },
      {
        id: 'limits',
        label: SETTINGS.limits,
        hint: 'Parallel runs, budgets, allowed tools',
        icon: Gauge,
      },
      {
        id: 'accounts',
        label: SETTINGS.accounts,
        hint: 'Agent accounts and what each takes',
        icon: Bot,
      },
      { id: 'spend', label: SETTINGS.spend, hint: 'What runs cost, by day', icon: Coins },
      {
        id: 'compliance',
        label: SETTINGS.compliance,
        hint: 'What plans are checked against',
        icon: ShieldCheck,
      },
    ],
  },
  {
    group: 'Sources',
    pages: [
      {
        id: 'repos',
        label: SETTINGS.repos,
        hint: 'Organizations and the repos watched',
        icon: FolderGit2,
      },
      {
        id: 'connections',
        label: SETTINGS.connections,
        hint: 'GitHub, Linear, agent tools',
        icon: PlugZap,
      },
      {
        id: 'machines',
        label: SETTINGS.machines,
        hint: 'Machines, network, sync, updates',
        icon: Network,
      },
    ],
  },
  {
    group: 'You',
    pages: [
      {
        id: 'appearance',
        label: SETTINGS.appearance,
        hint: 'Notifications, look, how links open',
        icon: Palette,
      },
      { id: 'about', label: SETTINGS.about, hint: 'Setup, settings file, shortcuts', icon: BookOpen },
    ],
  },
]

const PAGES = NAV.flatMap((g) => g.pages)
// Basic (level.ts): the pages it keeps; the rest are Advanced's, named under the pages
const BASIC_PAGES = new Set<SettingsTab>(['repos', 'accounts', 'connections', 'spend', 'appearance', 'about'])
const ADVANCED_ONLY = PAGES.map((p) => p.id).filter((t) => !BASIC_PAGES.has(t))
// inside the new shell the list has three headings, not four: how it works sits with the work it explains
// and Roles is part of How it works (HowItWorksNext.tsx: a tab per role), so it has no page of its own
const GROUPS_NEXT: typeof NAV = [
  { group: 'Work', pages: [...NAV[0].pages, ...NAV[1].pages].filter((p) => p.id !== 'roles') },
  ...NAV.slice(2),
]
// own words for the pages whose content moved (How it works took Roles and Skills' Features)
const HINT_NEXT: Partial<Record<SettingsTab, string>> = {
  overview: 'Per role: what runs, with what',
  skills: 'Repositories and organization skills',
}
// what a page's title says in a Tip, so the page does not open with a paragraph
const HELP_NEXT: Partial<Record<SettingsTab, string>> = {
  repos:
    'Reviews, your PRs, plans, compliance and Ship act only on these workspaces, not on every organization your GitHub account belongs to. Each machine keeps them in its CODE_DIR and clones only the ones you allow.',
}
//, what moved into How it works: Roles, and Skills' Features tab (an old link or search lands there)
const merged = (t: SettingsTab, sub?: string): SettingsTab =>
  t === 'roles' || (t === 'skills' && sub === 'features') ? 'overview' : t

/** Settings as a modal with tabs: a native <dialog>, so it sits above everything and Esc / backdrop close it. */
/**
 * Settings, as a page of its own: grouped navigation, a search over every setting, and "How it works" first, so what
 * runs when (and with which skill and account) is the first thing you read. Esc or Back returns to where you were.
 */
export function SettingsDialog({
  open,
  tab: initial = 'overview',
  onTab,
  onClose,
  health,
  theme,
  onTheme,
  toast: shout,
  onSetup,
  embedded,
  single,
  back,
}: {
  back?: string // opened from a link on a page: what to go back to, in words ("the agreement")
  single?: boolean // embedded in one pane (a narrow window): the sections are a list of their own, a page has its way back to it
  embedded?: boolean // inside the new shell's content area (its rail stays): no layer, no top bar; the sections are the list column
  open: boolean
  tab?: SettingsTab
  onTab?: (t: SettingsTab) => void
  onClose: () => void
  health?: Health
  theme: Theme
  onTheme: (t: Theme) => void
  toast: Toast
  onSetup: () => void
}) {
  const [asked, setTabState] = useState<SettingsTab>(ALIAS[initial] ?? initial)
  // Basic (level.ts): six pages; one of Advanced's asked for (a link, the last page open) shows Workspaces instead
  const basic = useBasic()
  const levelSwitch = useLevelSwitch()
  // Basic: the pages that hold a setting kept from Advanced, marked in the list (the Kept card says which)
  const keptOn = new Set(useApi<{ customs: Custom[] }>('/level', { enabled: basic }).data?.customs.map((c) => c.page))
  const tab: SettingsTab =
    basic && !BASIC_PAGES.has(asked)
      ? 'repos'
      : merged(asked, new URLSearchParams(location.search).get('sub') ?? undefined)
  const [setup, setSetup] = useState<SetupView>()
  const [q, setQ] = useState('')
  const main = useRef<HTMLElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || !searchRef.current) return
      // the chat box holds the focus on every page: while it is empty, "/" here belongs to the field the chip names
      const box = t?.closest<HTMLTextAreaElement>('textarea[data-composer]')
      if (t?.closest('input, textarea, select, [contenteditable]') && !(box && !box.value)) return
      e.preventDefault()
      e.stopPropagation()
      searchRef.current.focus()
    }
    addEventListener('keydown', on, true)
    return () => removeEventListener('keydown', on, true)
  }, [])
  const [setupFailed, setSetupFailed] = useState<string>()
  // a write that failed is said on the row whose control made it (the last one clicked or focused), not in a corner;
  // one made outside a row still gets its toast
  const lastRow = useRef<Element | null>(null)
  const [fail, setFail] = useState<{ at: Element; why: string }>()
  const toast: Toast = (m, tone) => {
    if (tone === 'error' && lastRow.current?.isConnected) return setFail({ at: lastRow.current, why: m })
    setFail(undefined)
    shout(m, tone)
  }
  const touched = (e: { target: EventTarget }) => {
    const row = (e.target as Element).closest?.(`[${ROW}]`) ?? null
    if (row !== lastRow.current) {
      lastRow.current = row
      setFail(undefined)
    }
  }
  const loadSetup = (tries = 0): void => {
    setSetupFailed(undefined)
    api('/setup').then(setSetup, (e: Error) =>
      tries < 10 ? void setTimeout(() => loadSetup(tries + 1), 3000) : setSetupFailed(e.message),
    )
  }
  // the server may be restarting (an update): asked again every 3s for half a minute before it says so
  useEffect(() => {
    if (open) {
      setTabState(ALIAS[initial] ?? initial)
      loadSetup()
    }
  }, [open, initial]) // eslint-disable-line react-hooks/exhaustive-deps
  // the server read its setup again and it changed (a source of skills was fetched)
  useStale('/setup', () => api('/setup').then(setSetup, () => {}), open)
  // a phone: the sections are a list of their own (opened from the tab bar), a page is a screen with its way back to
  // them; not a strip of tabs to scroll sideways over a page. A page asked for by name (Adjust, Open Ship settings) opens
  const phone = usePhone() || !!single
  const [sections, setSections] = useState(false)
  useEffect(() => {
    if (open) setSections(initial === 'general' || initial === 'overview')
  }, [open, initial])
  const list = phone && sections
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector(':popover-open, dialog[open]')) {
        e.preventDefault()
        onClose()
      }
    }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [open, onClose])
  if (!open) return null
  const go = (to: SettingsTab, sub?: string) => {
    const t = merged(to, sub)
    // a setting of Advanced's, asked for in Basic (the search, Kept from Advanced): Advanced first, then its page
    if (basic && !BASIC_PAGES.has(t)) void levelSwitch.ask('advanced')
    setTabState(t)
    onTab?.(t)
    setQ('')
    setSections(false)
  }
  // (the row is taken when the write starts: a field saved as you leave it has lost the focus by the time it fails)
  const save: Save = (path, body, msg) => {
    const at = lastRow.current
    return api(path, body).then(
      (r) => {
        toast(msg)
        return r
      },
      (e: Error) => {
        if (at?.isConnected) setFail({ at, why: e.message })
        else shout(e.message, 'error')
        throw e
      },
    )
  }
  const saveConfig: SaveConfig = (body, msg) =>
    save('/config', body, msg)
      .then((s) => setSetup(s as SetupView))
      .catch(() => {})
  const uses = (w: 'review' | 'exec') => !setup || setup.config.workspaces.includes(w)
  const current = PAGES.find((t) => t.id === tab) ?? PAGES[0]
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const hits = words.length
    ? SETTINGS_INDEX.filter((x) => words.every((w) => `${x.say} ${x.has}`.toLowerCase().includes(w))).slice(0, 8)
    : []
  // a result opens its page and shows where the setting is: scrolled to, and lit for a moment
  const find = (x: Found) => {
    go(x.page, x.sub)
    // on a tab of its page: that tab first (settings/Skills.tsx)
    if (x.sub) {
      const u = new URL(location.href)
      u.searchParams.set('sub', x.sub)
      history.replaceState(history.state, '', u)
      dispatchEvent(new Event(SETTINGS_SUB))
    }
    const light = (tries: number) => {
      const el = titled(main.current, x.has)
      // a page that reads first draws its rows when the answer is in
      if (!el) {
        if (x.fold) main.current?.querySelector<HTMLElement>('[aria-expanded="false"]:has([data-set-name])')?.click()
        return void (tries && setTimeout(() => light(tries - 1), 200))
      }
      const row = el.closest<HTMLElement>(`[${ROW}], [data-row]`) ?? el.closest<HTMLElement>('section') ?? el
      row.scrollIntoView({ block: 'center', behavior: smooth() })
      row.animate(
        [
          { boxShadow: '0 0 0 2px var(--accent), 0 0 0 8px var(--accent-soft)' },
          { boxShadow: '0 0 0 2px transparent, 0 0 0 8px transparent' },
        ],
        { duration: 1600, easing: 'ease-out' },
      )
    }
    setTimeout(() => light(10), 320) // after the page has drawn (its rise-in)
  }

  const search = (
    <div className={embedded ? 'relative' : 'relative ml-auto w-[min(360px,50vw)]'}>
      <label className="flex items-center gap-2 card px-3 py-1.5">
        <Search className="size-4 text-fg-4" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find a setting…"
          aria-label="Find a setting"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && hits[0]) find(hits[0])
            if (e.key === 'Escape') {
              e.stopPropagation()
              setQ('')
            }
          }}
          className="w-full bg-transparent text-body outline-none placeholder:text-fg-4"
        />
      </label>
      {words.length > 0 && (
        <ul className="absolute inset-x-0 top-full z-10 mt-1.5 overflow-hidden rounded-ctl bg-surface-2 p-1 shadow-e3">
          {hits.map((x) => (
            <li key={x.say}>
              <Button
                variant="bare"
                onClick={() => find(x)}
                className="flex w-full items-center gap-2 rounded-ctl px-2.5 py-1.5 text-left text-body hov"
              >
                <span className="min-w-0 flex-1 truncate">{x.say}</span>
                {basic && !BASIC_PAGES.has(x.page) && (
                  <span className="rounded-chip bg-accent-soft px-1.5 text-micro font-medium text-accent-text">
                    Advanced
                  </span>
                )}
                <span className="text-meta text-fg-4">{SETTINGS[x.page]}</span>
              </Button>
            </li>
          ))}
          {!hits.length && <li className="px-2.5 py-2 text-small text-fg-3">No setting matches “{q.trim()}”.</li>}
        </ul>
      )}
    </div>
  )

  const pageBody = (
    <Settled className="space-y-6">
      {tab === 'overview' &&
        (embedded ? (
          <HowItWorksNext saveConfig={saveConfig} go={go} />
        ) : (
          <HowItWorks setup={setup} health={health} go={go} />
        ))}
      {tab === 'workflows' && (
        <>
          <WorkflowCards setup={setup} health={health} save={save} saveConfig={saveConfig} go={go} />
          <Workflows part="views" health={health} setup={setup} save={save} saveConfig={saveConfig} />
          {uses('review') && setup && <ReviewInRow setup={setup} onSaved={setSetup} />}
        </>
      )}
      {tab === 'skills' && (
        <Skills
          setup={setup}
          toast={toast}
          saveConfig={saveConfig}
          reload={() => api('/setup?fresh=1').then(setSetup)}
        />
      )}
      {/* every ceiling in one place: how many at once, how much money, which tools */}
      {tab === 'limits' && (
        <>
          <Workflows part="runs" health={health} setup={setup} save={save} saveConfig={saveConfig} />
          <Usage part="limits" health={health} setup={setup} save={save} saveConfig={saveConfig} />
          {uses('exec') && <Exec setup={setup} saveConfig={saveConfig} />}
        </>
      )}
      {tab === 'roles' && <RolesSettings />}
      {tab === 'accounts' && <Agents toast={toast} onConnections={() => go('connections')} />}
      {tab === 'compliance' && <ComplianceSettings setup={setup} saveConfig={saveConfig} toast={toast} />}
      {/* Basic: the one limit it keeps, beside what the runs cost */}
      {tab === 'spend' && basic && <DailyBudget health={health} save={save} alone />}
      {tab === 'spend' && <Usage part="numbers" health={health} setup={setup} save={save} saveConfig={saveConfig} />}
      {tab === 'repos' &&
        (setup ? (
          <Repositories
            setup={setup}
            health={health}
            toast={toast}
            saveConfig={saveConfig}
            reload={() => api('/setup?fresh=1').then(setSetup)}
          />
        ) : (
          // never the workspaces drawn empty while their repositories haven't come
          <p className="flex items-center gap-2 py-6 text-small text-fg-3">
            {setupFailed ? (
              <>
                Couldn't read the repositories ({setupFailed}).{' '}
                <Button
                  variant="bare"
                  onClick={() => loadSetup()}
                  className="font-medium text-accent-text hover:underline"
                >
                  Try again
                </Button>
              </>
            ) : (
              <>
                <Spinner size="md" />
                Loading the repositories…
              </>
            )}
          </p>
        ))}
      {tab === 'connections' && <Integrations setup={setup} saveConfig={saveConfig} go={go} toast={toast} />}
      {tab === 'machines' && embedded && <MachinesPage toast={toast} />}
      {tab === 'machines' && !embedded && (
        <>
          <Access toast={toast} />
          <MachinesSettings />
          <Update />
          <LiveUpdates toast={toast} />
          <details className="group/adv rounded-ctl ring-1 ring-line [&[open]]:pb-3">
            <summary className="cursor-pointer px-3.5 py-2.5 text-small font-medium text-fg-3 hover:text-fg-1">
              Advanced: control plane, sync, tailnet, machine key
            </summary>
            <div className="space-y-5 px-3.5 pt-1">
              <JoinRequests />
              <Machines />
              <MachineKey />
              <BackupKey />
              <Tailnet />
            </div>
          </details>
        </>
      )}
      {tab === 'appearance' && <Appearance setup={setup} theme={theme} onTheme={onTheme} saveConfig={saveConfig} />}
      {tab === 'about' && (
        <About
          setup={setup}
          onSetup={() => {
            onClose()
            onSetup()
          }}
        />
      )}
    </Settled>
  )

  // the new shell: a nav of its own (240px), then a page: its header (name, one line of what it holds), then the form column
  const navPages = GROUPS_NEXT.map((g) => ({
    ...g,
    pages: (basic ? g.pages.filter((t) => BASIC_PAGES.has(t.id)) : g.pages).filter(
      (t) => t.id !== 'workflows' || uses('review') || uses('exec'),
    ),
  })).filter((g) => g.pages.length)
  const nextBody = (
    <div ref={stageRef} className="stage flex min-h-0 flex-1">
      {levelSwitch.dialog}
      <nav
        aria-label="Settings sections"
        className={`flex min-h-0 shrink-0 flex-col border-r border-line ${phone ? (list ? 'flex-1 border-r-0' : 'hidden') : 'set-navcol w-nav-w'}`}
      >
        <div className="flex h-page-head shrink-0 items-center px-2">
          {/* the way back, where an app's settings have it: the top of their own sidebar (Esc does the same) */}
          <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={onClose}>
            {back ? `Back to ${back}` : 'Back to app'}
          </Button>
          <h1 className="sr-only">Settings</h1>
        </div>
        <div className={`relative w-full shrink-0 px-4 pb-2 ${list ? 'max-w-sm' : ''}`}>
          <SearchField
            ref={searchRef}
            value={q}
            onChange={setQ}
            label="Find a setting"
            placeholder="Find a setting…"
            data-filter=""
            onKeyDown={(e) => {
              if (e.key === 'Enter' && hits[0]) find(hits[0])
            }}
          />
          {!q && <Kbd keys={K.dialogFilter} className="pointer-events-none absolute right-6 top-1" />}
          {words.length > 0 && (
            // the result list is an overlay: opaque (--overlay), over the Kept row and the nav, never under them
            <ul
              aria-label="Matching settings"
              className="absolute inset-x-4 top-full z-40 mt-1 max-h-80 overflow-y-auto rounded-card border border-line bg-overlay p-1 shadow-e3"
            >
              {hits.map((x) => (
                <li key={x.say}>
                  <ListRow
                    size="2"
                    {...{ title: x.say }}
                    sub={
                      <>
                        {SETTINGS[x.page]}
                        {basic && !BASIC_PAGES.has(x.page) ? ' · Advanced' : ''}
                      </>
                    }
                    onClick={() => find(x)}
                  />
                </li>
              ))}
              {!hits.length && <li className="px-2 py-2 text-small text-fg-3">No setting matches “{q.trim()}”.</li>}
            </ul>
          )}
        </div>
        {basic && (
          <div className="shrink-0 px-2 pb-1">
            <Kept
              onOpen={(c) => {
                if (c.sub) {
                  const u = new URL(location.href)
                  u.searchParams.set('sub', c.sub)
                  history.replaceState(history.state, '', u)
                }
                go(c.page as SettingsTab, c.sub)
              }}
            />
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {navPages.map((g) => (
            <section key={g.group} aria-label={g.group}>
              <SectionLabel>{g.group}</SectionLabel>
              {g.pages.map((t) => (
                <ListRow
                  key={t.id}
                  size="sm"
                  lead={<t.icon className="size-4 text-fg-4" />}
                  title={t.label}
                  hint={t.id === 'machines' ? <MachinesWord /> : undefined}
                  current={tab === t.id && !list}
                  onClick={() => go(t.id)}
                />
              ))}
            </section>
          ))}
        </div>
        <div
          className={`flex w-full shrink-0 flex-col gap-2 border-t border-line px-4 py-2 ${list ? 'max-w-sm border-t-0' : ''}`}
        >
          <Segmented
            full
            size="sm"
            label="Basic or Advanced"
            value={basic ? 'basic' : 'advanced'}
            onChange={(l: Level) => void levelSwitch.ask(l)}
            options={[
              { id: 'basic', label: 'Basic' },
              { id: 'advanced', label: 'Advanced' },
            ]}
          />
        </div>
      </nav>
      <main
        ref={main}
        onClickCapture={touched}
        onFocusCapture={touched}
        className={`pane-main flex min-h-0 min-w-0 flex-1 flex-col ${list ? 'hidden' : ''}`}
      >
        {/* a phone has no sidebar beside the page: the page's head names it and holds the way to the sections */}
        {phone && (
          <PageHead
            name={current.label}
            sub={
              <span className="inline-flex max-w-full items-center gap-1">
                <span className="truncate">{HINT_NEXT[current.id] ?? current.hint}</span>
                {HELP_NEXT[current.id] && (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={CircleHelp}
                    label="About this page"
                    tipSide="bottom"
                    tip={
                      <span className="flex w-72 max-w-full whitespace-normal text-left">{HELP_NEXT[current.id]}</span>
                    }
                  />
                )}
              </span>
            }
            lead={
              phone ? (
                <IconButton icon={ArrowLeft} label="All settings" onClick={() => setSections(true)} />
              ) : back ? (
                // opened from a link on a page: one click (or Esc) goes back to it, as it was
                <Button variant="outline" size="sm" icon={ArrowLeft} keys="Esc" onClick={onClose}>
                  Back to {back}
                </Button>
              ) : undefined
            }
          />
        )}
        <PaneScroll dock>
          <RowFail.Provider value={fail ?? {}}>
            <LoadFail.Provider value={setupFailed && !setup ? { error: setupFailed, retry: () => loadSetup() } : {}}>
              <Caught key={tab} what={`Settings: ${current.label}`}>
                {/* the page's measure (settings.css .set-stage): the form column, the chat box on its edges, and at
                    ultra the context pane beside it; words and rows start on the column's own edge (flush-col) */}
                <div className="set-stage flex items-start gap-8 px-page-pad pb-6 pt-2">
                  <div data-settings-page className="set-col min-w-0 flex-1 animate-[fade-in_120ms]">
                    {!phone && (
                      <header className="set-title">
                        <h2>{current.label}</h2>
                        <p>{HINT_NEXT[current.id] ?? current.hint}</p>
                        {HELP_NEXT[current.id] && <p>{HELP_NEXT[current.id]}</p>}
                      </header>
                    )}
                    {/* (one column at every width: what stood in a pane beside the page is a section of it) */}
                    <AsideNode.Provider value={null}>{pageBody}</AsideNode.Provider>
                  </div>
                </div>
              </Caught>
            </LoadFail.Provider>
          </RowFail.Provider>
        </PaneScroll>
      </main>
    </div>
  )

  const body = (
    <>
      {!embedded && (
        <header className="flex shrink-0 items-center gap-3 border-b border-line px-4 py-3 md:px-6">
          <Button
            variant="bare"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-ctl px-2 py-1 text-small font-medium text-fg-3 transition-colors hov hover:text-fg-1"
          >
            <ArrowLeft className="size-4" />
            Back
          </Button>
          <h1 className="flex items-center gap-2 text-title font-semibold">
            <Settings2 className="size-4 text-fg-4" />
            Settings
          </h1>
          {search}
        </header>
      )}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <nav
          aria-label="Settings sections"
          className={`${phone ? (list ? 'flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 py-4' : 'hidden') : 'flex shrink-0 gap-1 overflow-x-auto border-b border-line px-3 py-2'} ${single ? '' : 'md:w-60 md:flex-col md:gap-4 md:overflow-y-auto md:border-b-0 md:border-r md:px-3'} ${embedded ? 'md:pb-5 md:pt-0' : 'md:py-5'}`}
          style={embedded && !single ? { width: 'var(--settings-nav, 15rem)' } : undefined}
        >
          {embedded && (
            <div className={`${single ? 'block' : 'hidden md:block'} shrink-0 space-y-2 pb-2`}>
              <h1 className="flex h-14 items-center px-2 text-title font-semibold">Settings</h1>
              {search}
            </div>
          )}
          {levelSwitch.dialog}
          {embedded && (
            <div className={`${single ? 'block' : 'hidden md:block'} shrink-0 px-1 pb-1`}>
              <Tabs
                full
                size="sm"
                label="Basic or Advanced"
                value={basic ? 'basic' : 'advanced'}
                onChange={(l: Level) => void levelSwitch.ask(l)}
                options={[
                  { id: 'basic', label: 'Basic' },
                  { id: 'advanced', label: 'Advanced' },
                ]}
              />
            </div>
          )}
          {(embedded ? GROUPS_NEXT : NAV)
            .map((g) => ({ ...g, pages: basic ? g.pages.filter((t) => BASIC_PAGES.has(t.id)) : g.pages }))
            .filter((g) => g.pages.length)
            .map((g) => (
              <div key={g.group} className={`flex shrink-0 gap-1 md:flex-col md:gap-0.5 ${list ? 'flex-col' : ''}`}>
                {embedded ? (
                  <h2 className={`label h-8 items-center px-2.5 text-fg-4 md:flex ${list ? 'flex' : 'hidden'}`}>
                    {g.group}
                  </h2>
                ) : (
                  <p className={`px-2.5 pb-1 text-meta font-medium text-fg-4 md:block ${list ? '' : 'hidden'}`}>
                    {g.group}
                  </p>
                )}
                {g.pages
                  .filter((t) => t.id !== 'workflows' || uses('review') || uses('exec'))
                  .map((t) => (
                    <Button
                      variant="bare"
                      key={t.id}
                      onClick={() => go(t.id)}
                      aria-current={tab === t.id}
                      className={`flex shrink-0 items-center gap-2.5 rounded-chip px-2.5 py-1.5 text-left text-body transition-colors ${list ? (embedded ? 'set-row' : 'min-h-11') : ''} ${tab === t.id && !list ? 'sel font-medium' : 'text-fg-2 hov hover:text-fg-1'}`}
                    >
                      <t.icon className={`size-4 shrink-0 ${tab === t.id ? 'text-accent-text' : 'text-fg-4'}`} />
                      {t.label}
                      {basic && keptOn.has(t.id) && (
                        <span className="ml-auto rounded-chip bg-accent-soft px-1.5 text-micro font-medium text-accent-text">
                          custom
                        </span>
                      )}
                    </Button>
                  ))}
              </div>
            ))}
          {/* Basic: what Advanced adds, named once under the pages, one click away */}
          {basic && embedded && (
            <p className={`${single ? 'block' : 'hidden md:block'} px-2.5 pt-2 text-meta text-fg-4`}>
              In Advanced: {ADVANCED_ONLY.map((t) => PAGES.find((p) => p.id === t)!.label).join(', ')}.{' '}
              <Button variant="ghost" size="sm" onClick={() => void levelSwitch.ask('advanced')} className="!px-1">
                Switch
              </Button>
            </p>
          )}
        </nav>
        <main
          ref={main}
          onClickCapture={touched}
          onFocusCapture={touched}
          className={`min-h-0 min-w-0 flex-1 overflow-y-auto ${list ? 'hidden' : ''}`}
        >
          <RowFail.Provider value={fail ?? {}}>
            <LoadFail.Provider value={setupFailed && !setup ? { error: setupFailed, retry: () => loadSetup() } : {}}>
              <Caught key={tab} what={`Settings: ${current.label}`}>
                <div className="mx-auto max-w-[880px] animate-[rise-in_220ms_var(--ease-snappy)] space-y-6 px-4 pb-16 pt-6 md:px-8">
                  {phone && !embedded && (
                    <button
                      onClick={() => setSections(true)}
                      className="btn-ghost -mx-2.5 -my-2 inline-flex min-h-10 items-center gap-1.5"
                    >
                      <ArrowLeft className="size-4" />
                      <Swap on={single} alt="Settings">
                        All settings
                      </Swap>
                    </button>
                  )}
                  {/* embedded in one pane: the way back to the sections is in the heading, as the other views have it */}
                  <header className={phone && embedded ? 'flex items-start gap-2' : undefined}>
                    {phone && embedded && (
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={ArrowLeft}
                        label="All settings"
                        onClick={() => setSections(true)}
                        className="mt-1 shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <h2 className="text-display font-semibold">{current.label}</h2>
                      <p className="mt-1 text-body text-fg-3">{(embedded && HINT_NEXT[current.id]) || current.hint}</p>
                    </div>
                  </header>
                  {pageBody}
                </div>
              </Caught>
            </LoadFail.Provider>
          </RowFail.Provider>
        </main>
      </div>
    </>
  )
  // embedded: in the new shell's content area (its rail stays); otherwise a layer over the whole window
  return embedded ? (
    <section aria-label="Settings" className="flex h-full min-h-0 flex-col text-fg-1">
      {nextBody}
    </section>
  ) : (
    <Shell
      label="Settings"
      className="grain fixed inset-0 z-50 flex animate-[fade-in_160ms] flex-col pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-fg-1"
    >
      {body}
    </Shell>
  )
}
