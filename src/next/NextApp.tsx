import { adopt, adv, useBasic } from '../level.ts'
import { ChatDock } from './dock/ChatDock.tsx'
import { designDests, designViewOfDest } from './design/dock.ts'
import { useLevelSwitch } from './kit/LevelSwitch.tsx'
import { startUsage } from './kit/usage.ts'
// The new shell (the "next" design, behind its switch: lib.ts designNow). Home is one Inbox; Work lists everything;
// the other views are today's, mounted as they are. A slim rail of a few places, no footer bar (its parts sit behind
// the rail's Status control), one accent on every screen, and three arrangements chosen by the app's own width: one
// pane with a bar along the bottom; the rail and one pane; the rail, the list and the open item.
//
// It keeps its own place in the address (shell/route.ts) and reads the live lists through the same hooks and the
// same `*Live` parts as the old shell (App.tsx), which is untouched and is what shows when the switch is off.
import {
  Activity as Pulse,
  Check,
  SlidersHorizontal,
  Sparkles,
  ClipboardList,
  Component,
  Inbox as InboxIcon,
  Layers,
  LayoutGrid,
  Library,
  Map as MapIcon,
  Monitor,
  Moon,
  Network,
  RefreshCw,
  Settings2,
  Sun,
  SwatchBook,
  Undo2,
  type LucideIcon,
  AlertTriangle,
  Server,
} from 'lucide-react'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Toaster } from 'sonner'
import type { Alert } from '../../server/alerts.ts'
import {
  Boot,
  BudgetBanner,
  CodebaseLive,
  DesignLive,
  herePrs,
  hereTickets,
  idsInView,
  NONE,
  OnboardingLive,
  PaletteLive,
  ReadAhead,
  RepoListLive,
  SettingsLive,
} from '../App.tsx'
import { useAct } from '../act.ts'
import { setAway, useAway } from '../away.ts'
import { knowApps } from '../appColor.ts'
import { ticketWaits } from '../components/ExecList.tsx'
import { AwayRepo } from '../components/NotHere.tsx'
import { Avatar, tabOf } from '../components/PrList.tsx'
import type { SettingsTab } from '../components/Settings.tsx'
import { SAY } from '../copy.ts'
import { stackAt } from '../desk.ts'
import { useDeskTime } from '../deskTime.ts'
import { Button } from '../design/Button.tsx'
import { Menu, type MenuItem } from '../design/Menu.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { useNewVersion } from '../fresh.ts'
import { useHeld } from '../held.ts'
import { api, critUrl, isTyping, param, setDesign, setParam, useStable, useTheme, type PrView } from '../lib.ts'
import { liveExec, livePrs, useLists, useMe, useStream } from '../live.ts'
import { setMachineNames } from '../machineNames.ts'
import { appColor } from '../appColor.ts'
import { workspaceFor, type DesignFrom, type DesignView, type Visuals } from '../modes.ts'
import { useApi } from '../query.ts'
import { currentRole, ready, ROLES, setRole, useRole, type Role, type RolesView } from '../role.ts'
import { scopeDefault, setScope, useScope } from '../scope.ts'
import { shortcuts } from '../shortcuts.ts'
import { toast, TOASTER } from '../toast.ts'
import { Caught } from '../ui/Caught.tsx'
import { label, VERSION } from '../version.ts'
import { VIEWS } from '../views.ts'
import { useWebMcp } from '../webmcp.ts'
import { Home } from './inbox/Home.tsx'
import { Inbox } from './inbox/Inbox.tsx'
import { inboxFrom, needsOf } from './inbox/useInbox.ts'
import type { Item } from './inbox/waiting.ts'
import { OWN_BACK } from './pages.ts'
import { Open, type Opened } from './shell/Open.tsx'
import { BottomBar, Rail, type Place } from './shell/Rail.tsx'
import { kindOfId, pathOf, routeOf, type Dest, type Kind, type Route } from './shell/route.ts'
import { AlertsButton, AlertsPopover } from './shell/Alerts.tsx'
import { fixOf, TroubleButton, useTroubles, useUpdate } from './shell/Status.tsx'
import { useArrangement, useMedia } from './shell/useArrangement.ts'
import { Work, WorkHome, type WorkList } from './shell/Work.tsx'
import './shell/shell.css'
import { KEYS } from '../shortcuts.ts'
import { KeyHints } from '../design/KeyHints.tsx'

// each view's code comes when the view is first opened (as in the old shell)
const Agents = lazy(() => import('./agents/Agents.tsx').then((m) => ({ default: m.Agents })))
const Standup = lazy(() => import('./standup/Standup.tsx').then((m) => ({ default: m.Standup })))
const SkillsWorkspace = lazy(() =>
  import('../components/SkillsWorkspace.tsx').then((m) => ({ default: m.SkillsWorkspace })),
)
const PlansWorkspace = lazy(() =>
  import('../components/PlansWorkspace.tsx').then((m) => ({ default: m.PlansWorkspace })),
)
const Waiting = () => (
  <div className="flex h-full min-h-40 items-center justify-center">
    <Spinner size="lg" className="text-fg-3" />
  </div>
)

const MORE_ICON: Partial<Record<Dest, LucideIcon>> = {
  standup: ClipboardList,
  skills: Library,
  codebase: MapIcon,
  plans: Network,
  design: MapIcon,
}
const NAMES: Record<Dest, string> = {
  inbox: 'Inbox',
  work: 'Work',
  agents: 'Agents',
  standup: 'Standup',
  skills: 'Skills',
  plans: 'Plans',
  design: 'Design',
  codebase: 'Codebase',
}
const chordOf = (key: string) => VIEWS.find((v) => v.key === key)?.chord
/** The Work list last looked at, per browser (its own key: the old shell's `mode:*` and `place:*` are left alone). */
const keptKind = (): Kind => {
  try {
    return localStorage.getItem('next:work') === 'ticket' ? 'ticket' : 'pr'
  } catch {
    return 'pr'
  }
}

/** Where the page opens: the address as it is, moved to the new shell's own paths, and the role a link belongs to. */
function firstRoute(): Route {
  const r = routeOf(location.pathname, location.hash)
  // a link to a view only another role has (Plans, Design) opens it and takes that role, so the rail shows where you are
  const own = (Object.keys(ROLES) as Role[]).find(
    (x) => !ROLES[x].pending && r.dest === (x === 'product' ? 'plans' : x === 'design' ? 'design' : ''),
  )
  if (own && currentRole() !== own) setRole(own)
  const u = new URL(location.href),
    [path, hash = ''] = pathOf(r.dest, r.selected, r.design).split('#')
  if (u.pathname !== path || u.hash.replace(/^#/, '') !== hash) {
    u.pathname = path
    u.hash = hash
    history.replaceState(history.state, '', u)
  }
  return r
}

export function NextApp() {
  useEffect(startUsage, [])
  const [root, setRoot] = useState<HTMLDivElement | null>(null) // the app's own box: its width picks the arrangement
  const arr = useArrangement(root)
  const [route, setRoute] = useState<Route>(firstRoute)
  const { dest, selected, design: designView } = route
  const listed = dest === 'inbox' || dest === 'work'
  useStream() // the one live connection (live.ts)
  const me = useMe()
  const [theme, setTheme] = useTheme()
  const role = useRole()
  const basic = useBasic()
  const levelSwitch = useLevelSwitch()

  // ── the setup, as the old shell reads it ────────────────────────────────────────────────────────────────────────
  const [configured, setConfigured] = useState<boolean | undefined>(() => {
    try {
      return localStorage.getItem('configured') === '1' || undefined
    } catch {
      return undefined
    }
  })
  useEffect(() => {
    try {
      if (configured !== undefined) localStorage.setItem('configured', configured ? '1' : '0')
    } catch {
      /* private window */
    }
  }, [configured])
  const [setupOpen, setSetupOpen] = useState(false)
  const [settingsOpen, setSettingsOpenState] = useState<SettingsTab | false>(
    () => (param('settings') as SettingsTab) ?? false,
  )
  const setSettingsOpen = (t: SettingsTab | false) => {
    setSettingsOpenState(t)
    setParam('settings', t || null)
  }
  const openSettings = () => {
    let last: string | null = null
    try {
      last = localStorage.getItem('settings:last')
    } catch {
      /* none kept */
    }
    setSettingsOpen((last as SettingsTab) || 'overview')
  }
  useEffect(() => {
    const f = (e: Event) => setSettingsOpen((e as CustomEvent<SettingsTab>).detail)
    addEventListener('concierge:settings', f)
    return () => removeEventListener('concierge:settings', f)
  }, [])
  const [repos, setRepos] = useState<string[]>([])
  const [visuals, setVisuals] = useState<Visuals>()
  const [spaces, setSpaces] = useState<string[]>(['review', 'exec'])
  const [linearApp, setLinearApp] = useState(false)
  const [machines, setMachines] = useState(0)
  useEffect(() => {
    if (me && machines) scopeDefault(!!me.viewer?.here, machines > 1)
  }, [me, machines])
  useEffect(() => {
    api('/setup?light=1').then(
      (s) => {
        setConfigured(s.configured)
        setAway(s.away, s.clones)
        setMachineNames(s.machineNames)
        setMachines(s.machines?.length ?? 0)
        setRepos(Object.keys(s.config.repos))
        setVisuals(s.config.visuals ?? {})
        setSpaces(s.config.workspaces)
        setLinearApp(s.config.linearDesktop)
        adopt(s.config.level) // Basic or Advanced as the server has it (another machine may have switched)
      },
      () => setConfigured(true),
    )
  }, [configured, setupOpen, settingsOpen])
  // Linear links open in the desktop app when the setting says so: one listener for every link on the page
  useEffect(() => {
    if (!linearApp) return
    const open = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest?.('a[href^="https://linear.app/"]') as HTMLAnchorElement | null
      if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return
      e.preventDefault()
      location.href = a.href.replace(/^https:\/\/linear\.app\//, 'linear://')
    }
    addEventListener('click', open, true)
    return () => removeEventListener('click', open, true)
  }, [linearApp])
  const roles = useApi<RolesView>('/roles', { staleTime: 60_000 })
  const joined = ready(roles.data?.joined ?? ['developer']).length
    ? ready(roles.data?.joined ?? ['developer'])
    : (['developer'] as Role[])
  useEffect(() => {
    if (roles.data && !joined.includes(role)) setRole(joined[0])
  }, [roles.data, role]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── the focus: which repository you work on, shared with the old shell (the same key) ───────────────────────────
  const [focus, setFocusState] = useState<string | undefined>(() => {
    try {
      return param('focus') || localStorage.getItem('focus') || localStorage.getItem('exec-repo') || undefined
    } catch {
      return param('focus')
    }
  })
  const setFocus = (r?: string) => {
    setFocusState(r)
    setParam('focus', r)
    try {
      if (r) localStorage.setItem('focus', r)
      else localStorage.removeItem('focus')
    } catch {
      /* private window */
    }
  }

  // ── what the frame shows of the lists: what is open and the counts; drawn again only when one of them moves ──────
  const away = useAway(),
    held = useHeld()
  const [workKind, setWorkKindState] = useState<Kind>(() => route.kind ?? keptKind())
  const setWorkKind = (k: Kind) => {
    setWorkKindState(k)
    try {
      localStorage.setItem('next:work', k)
    } catch {
      /* private window */
    }
  }
  const hint: Kind | undefined = selected
    ? dest === 'work' && route.kind
      ? route.kind
      : kindOfId(selected)
    : undefined
  const shell = useLists((all, exec) => {
    const prs = all && herePrs(all, away, selected),
      tickets = hereTickets(exec?.tickets ?? NONE, away, selected)
    const stack =
      listed && selected?.startsWith('stack:') && prs
        ? stackAt(prs, tickets, selected.slice('stack:'.length))
        : undefined
    const t = listed ? tickets.find((x) => x.id === selected) : undefined
    const p = listed && !(t && hint === 'ticket') ? prs?.find((x) => x.id === selected) : undefined
    const inbox = inboxFrom(all, exec, away, focus)
    return {
      prs: !!prs,
      exec: exec && { configured: exec.configured, at: !!exec.at, hasKey: exec.hasKey },
      pr: p && { id: p.id, tab: tabOf(p) },
      ticket: p ? undefined : t?.id,
      stack: stack && { key: stack.key, tab: stack.members[0] ? tabOf(stack.members[0]) : undefined },
      needs: needsOf(inbox),
      execWaiting: tickets.filter(ticketWaits).length,
      ticketRepos: [...new Set(tickets.map((x) => x.repo).filter((r): r is string => !!r))],
      selRepo:
        (prs ?? (NONE as PrView[])).find((x) => x.id === selected?.replace(/^stack:/, ''))?.repo ??
        tickets.find((x) => x.id === selected?.replace(/^ticket:/, ''))?.repo,
    }
  })
  const focusRepos = [...new Set([...repos, ...shell.ticketRepos])]
  knowApps(focusRepos) // each app its own colour in the lists
  const kinds: Kind[] = [
    ...(spaces.includes('review') ? ['pr' as const] : []),
    ...(spaces.includes('exec') ? ['ticket' as const] : []),
  ]
  const kind: Kind = kinds.length === 1 ? kinds[0] : workKind
  const found = !!(shell.pr || shell.ticket || shell.stack)
  // a link straight to an item while the list it is found in is still being read: its page is on its way
  const opening =
    listed &&
    !!selected &&
    !found &&
    (!shell.prs || (hint === 'ticket' && (!shell.exec || (shell.exec.configured && !shell.exec.at))))
  const open: Opened = {
    pr: shell.pr?.id,
    ticket: shell.ticket,
    stack: shell.stack?.key,
    opening,
    missing: listed && !!selected && !found && !opening,
  }
  // Work lists what is open: a ticket opened from a PR's page turns the switch to Tickets (once, when it opens)
  const openKind: Kind | undefined = shell.ticket
    ? 'ticket'
    : shell.pr || shell.stack
      ? selected?.startsWith('stack:ticket:')
        ? 'ticket'
        : 'pr'
      : undefined
  useEffect(() => {
    if (dest === 'work' && openKind) setWorkKind(openKind)
  }, [dest, selected, openKind]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── moving about: every place has an address, and the browser's Back works ──────────────────────────────────────
  const write = (r: Route, how: 'push' | 'replace') => {
    const u = new URL(location.href)
    u.searchParams.delete('step')
    const [path, hash = ''] = pathOf(r.dest, r.selected, r.design).split('#')
    u.pathname = path
    u.hash = hash
    history[how === 'push' ? 'pushState' : 'replaceState'](null, '', u)
    setRoute(r)
    if (settingsOpen) setSettingsOpen(false) // a place on the rail leaves Settings
  }
  /** To a place, with nothing open (or `sel`). */
  const go = (d: Dest, sel?: string, view: DesignView = designView) => {
    if (d === dest && sel === selected && view === designView) {
      // already there, behind Settings: the click leaves Settings for it
      if (settingsOpen) setSettingsOpen(false)
      return
    }
    write({ dest: d, selected: sel, design: view }, 'push')
  }
  /** Opens an item in the place you are in (the inbox or Work), or shuts it. The first one opened is a step Back
   *  returns from; walking from one to the next is not. */
  const select = (id?: string) => {
    if (id === selected) return
    write(
      {
        dest: listed || dest === 'design' || dest === 'standup' || dest === 'agents' ? dest : 'work',
        selected: id,
        design: designView,
      },
      id && !selected ? 'push' : 'replace',
    )
  }
  const goPr = (id: string) => {
    if (listed) select(id)
    else {
      setWorkKind('pr')
      go('work', id)
    }
  }
  const goTicket = (id: string) => {
    if (listed) select(id)
    else {
      setWorkKind('ticket')
      go('work', id)
    }
  }
  const goCodebase = (
    repo = (focus && repos.includes(focus) ? focus : undefined) ??
      (dest === 'codebase' ? selected : undefined) ??
      repos[0],
  ) => go('codebase', repo)
  useEffect(() => {
    const read = () => setRoute(routeOf(location.pathname, location.hash))
    addEventListener('popstate', read)
    addEventListener('hashchange', read)
    return () => {
      removeEventListener('popstate', read)
      removeEventListener('hashchange', read)
    }
  }, [])
  // another role: its own place leaves the rail with it (Design is Design's; Plans is everyone's)
  useLayoutEffect(() => {
    if (dest === 'design' && role !== 'design') go('inbox')
  }, [role]) // eslint-disable-line react-hooks/exhaustive-deps
  // Basic: a view only Advanced has leaves for the inbox (the switch says so in its toast)
  useLayoutEffect(() => {
    if (basic && (dest === 'agents' || dest === 'skills' || dest === 'codebase')) go('inbox')
  }, [basic]) // eslint-disable-line react-hooks/exhaustive-deps
  // Design shows where it is on: arriving on a repository where it is off moves to one where it is on (modes.ts)
  const shownIn = useRef<Dest>(undefined)
  useLayoutEffect(() => {
    if (!visuals) return
    const cameFrom = shownIn.current
    shownIn.current = dest
    let kept: DesignFrom | undefined
    try {
      const k = JSON.parse(localStorage.getItem('design-from') ?? 'null')
      if (typeof k?.picked === 'string') kept = k
    } catch {
      /* none kept */
    }
    const next = workspaceFor(
      dest === 'design' ? 'design' : 'review',
      cameFrom === 'design' ? 'design' : cameFrom && 'review',
      focus,
      repos,
      visuals,
      kept,
    )
    try {
      if (next.from) localStorage.setItem('design-from', JSON.stringify(next.from))
      else localStorage.removeItem('design-from')
    } catch {
      /* private window */
    }
    if (next.focus !== focus) setFocus(next.focus)
  }, [dest, visuals]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── one accent on every screen; the tab says where you are and the one number ────────────────────────────────────
  useEffect(() => {
    document.documentElement.dataset.mode = 'review'
  }, [])
  useEffect(() => {
    document.title = `${shell.needs ? `(${shell.needs}) ` : ''}${NAMES[dest]} · Concierge`
  }, [shell.needs, dest])
  const newer = useNewVersion()
  useEffect(() => {
    try {
      const was = localStorage.getItem('deck-version')
      if (was && was !== VERSION && VERSION !== 'dev') toast(`Updated to ${label(VERSION)}`)
      localStorage.setItem('deck-version', VERSION)
    } catch {
      /* no storage: nothing to compare */
    }
  }, [])
  useDeskTime()

  // ── the writes of the frame itself ───────────────────────────────────────────────────────────────────────────────
  const refresh = useAct(() => Promise.all([api('/poll', {}), api('/exec/poll', {}).catch(() => undefined)]), {
    onError: (e) => toast(e.message, 'error'),
  })
  const resume = useAct((id: string) => api(`/prs/${encodeURIComponent(id)}/resume-terminal`, {}))
  const sync = () => void refresh.run()

  // ── keys: the old shell's, with the new places (g i, g w) and a list that is walked before it is opened ─────────
  const workList = useRef<WorkList>({ query: '', tab: 'review' })
  const alertsPop = useRef<HTMLDivElement>(null),
    bar = useRef<HTMLElement>(null)
  const chord = useRef(0)
  const onKey = useStable((e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (document.querySelector('dialog[open]')) return // a modal is up: Esc closes it, list keys wait
    if (settingsOpen && !chord.current && e.key !== 'g') return // Settings has its own Esc; the lists behind it are not walked
    if (isTyping(e)) {
      if (e.key === 'Escape') (e.target as HTMLElement).blur()
      return
    }
    const down = e.key === 'j' || e.key === 'ArrowDown',
      up = e.key === 'k' || e.key === 'ArrowUp'
    const filter = document.querySelector<HTMLInputElement>('input[data-filter]')
    const openPr = shell.pr && livePrs()?.find((p) => p.id === shell.pr!.id) // the open PR as it is now
    // g then a place's key comes first: g k is Skills, not "up" (k)
    if (chord.current && Date.now() - chord.current < 900 && e.key in chords) {
      chord.current = 0
      chords[e.key]()
    } else if (listed && (down || up) && !document.querySelector(':popover-open')) {
      const rows = [...document.querySelectorAll<HTMLElement>('[data-inbox-row]')]
      if (dest === 'inbox' || rows.length) {
        // the inbox is walked with the focus (Enter opens the row it is on); with an item open beside or over the
        // list, walking shows the next one
        if (!rows.length) return
        const at = Math.max(
          rows.indexOf(document.activeElement as HTMLElement),
          rows.findIndex((r) => r.dataset.inboxRow === selected),
        )
        const to = rows[Math.min(Math.max(at + (down ? 1 : -1), 0), rows.length - 1)]
        if (selected) select(to.dataset.inboxRow)
        if (arr === 'three' || !selected) {
          to.focus()
          to.scrollIntoView({ block: 'nearest' })
        }
      } else {
        const ids = idsInView(livePrs(), liveExec(), {
          mode: kind === 'pr' ? 'review' : 'exec',
          away,
          selected,
          focus,
          ...workList.current,
        })
        if (!ids.length) return
        const i = ids.indexOf(selected ?? '')
        select(ids[down ? Math.min(i + 1, ids.length - 1) : Math.max(i - 1, 0)])
      }
    } else if (e.key === '/' && filter) filter.focus()
    else if (openPr && e.key === 'o') {
      const u = critUrl(openPr)
      if (u) window.open(u, '_blank')
    } else if (e.key === 'g') chord.current = Date.now()
    else if (openPr?.job && e.key === 'r') void resume.elsewhere(toast, 'Opened the session in Terminal')(openPr.id)
    else if (e.key === 'Escape' && !document.querySelector(':popover-open') && listed && selected) select(undefined)
    else return
    e.preventDefault()
  })
  useEffect(() => {
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [onKey])

  // ── the places: the rail, "More", the palette and the g keys all read these ─────────────────────────────────────
  const place = (d: Dest, icon: LucideIcon, keys?: string, more: Partial<Place> = {}): Place => ({
    key: d,
    label: NAMES[d],
    icon,
    href: pathOf(d),
    on: dest === d && !settingsOpen,
    go: () => go(d),
    keys,
    ...more,
  })
  const main: Place[] = [
    place('inbox', InboxIcon, KEYS.go('i'), { badge: shell.needs }),
    place('work', Layers, KEYS.go('w')),
    ...adv(basic, place('agents', Pulse, KEYS.go('u'))), // Basic: the agents are Concierge's business
  ]
  // Plans is in every role's rail: planning a project is not one role's work
  const own: Place[] = [
    place('plans', Network, KEYS.go('p')),
    ...(role === 'design'
      ? [
          place('design', MapIcon, KEYS.go('m'), {
            go: () => go('design', dest === 'design' ? selected : undefined, 'map'),
          }),
        ]
      : []),
  ]
  const designItems: MenuItem[] =
    role !== 'design' || basic
      ? []
      : [
          { heading: 'Design' },
          {
            id: 'design:components',
            label: 'Components',
            icon: Component,
            onSelect: () => go('design', dest === 'design' ? selected : undefined, 'components'),
          },
          {
            id: 'design:tokens',
            label: 'Tokens',
            icon: SwatchBook,
            keys: KEYS.go('t'),
            onSelect: () => go('design', dest === 'design' ? selected : undefined, 'tokens'),
          },
          { separator: true },
        ]
  const moreItems: MenuItem[] = [
    ...designItems,
    {
      id: 'standup',
      label: 'Standup',
      icon: ClipboardList,
      keys: KEYS.go(chordOf('standup') ?? ''),
      onSelect: () => go('standup'),
    },
    // Basic: how the skills fare and the codebase's map are Advanced's
    ...adv<MenuItem>(basic, {
      id: 'skills',
      label: 'Skills',
      icon: Library,
      keys: KEYS.go(chordOf('skills') ?? ''),
      onSelect: () => go('skills'),
    }),
    ...(repos.length && !basic
      ? [{ id: 'codebase', label: 'Codebase', icon: MapIcon, keys: KEYS.go('c'), onSelect: () => goCodebase() }]
      : []),
  ]
  const moreOn = !settingsOpen && (dest === 'standup' || dest === 'skills' || dest === 'codebase')
  const chords: Record<string, () => void> = {
    i: () => go('inbox'),
    w: () => go('work'),
    ...(!basic && { u: () => go('agents') }),
    r: () => {
      setWorkKind('pr')
      go('work')
    },
    e: () => {
      setWorkKind('ticket')
      go('work')
    }, // the old shell's Review and Ship: Work, on that list
    s: () => go('standup'),
    ...(!basic && {
      k: () => go('skills'),
      c: () => {
        if (repos.length) goCodebase()
      },
    }),
    h: () => {
      const p = shell.pr && livePrs()?.find((x) => x.id === shell.pr!.id)
      if (p?.url) window.open(p.url, '_blank')
    },
    '0': () => {
      if (focusRepos.length > 1) pickRepo(undefined)
    },
    ...Object.fromEntries(
      focusRepos.slice(0, 9).map((r, i) => [
        String(i + 1),
        () => {
          if (focusRepos.length > 1) pickRepo(r)
        },
      ]),
    ),
    p: () => go('plans'),
    // what the rail's foot holds: the alerts, and Settings (in You)
    a: () => document.querySelector<HTMLElement>('[data-alerts-button]')?.click(),
    ',': () => openSettings(),
    ...(role === 'design' && { m: () => go('design', undefined, 'map') }),
    ...(role === 'design' && !basic && { t: () => go('design', undefined, 'tokens') }),
  }
  const dark = theme === 'dark' || (theme === 'system' && document.documentElement.classList.contains('dark'))
  const oldDesign = () => {
    setDesign('')
    location.assign('/' + location.search)
  }
  // the repository switch: the rail's first control, and g 0 (every one) / g 1…9 (the nth) from anywhere
  const repoName = (r: string) => r.split('/')[1] ?? r
  const repoItems: MenuItem[] = [
    { heading: 'Show' },
    {
      id: 'repo:',
      label: 'Every repository',
      icon: focus ? LayoutGrid : Check,
      keys: 'g 0',
      onSelect: () => pickRepo(undefined),
    },
    ...focusRepos.map((r, i) => ({
      id: `repo:${r}`,
      label: r,
      icon: r === focus ? Check : undefined,
      keys: i < 9 ? `g ${i + 1}` : undefined,
      hint: away.has(r) ? 'Not on this machine' : held[r] ? 'No machine can work on it now' : undefined,
      onSelect: () => pickRepo(r),
    })),
  ]
  const troubles = useTroubles()
  const update = useUpdate()
  const { scope, several } = useScope()
  const youItems: MenuItem[] = [
    { heading: `${me?.name ?? me?.login ?? 'You'} · Concierge ${label(VERSION)}` },
    ...(joined.length > 1
      ? [
          ...joined.map((r) => ({
            id: `role:${r}`,
            label: `Work as ${ROLES[r].label}`,
            icon: r === role ? Check : ROLES[r].icon,
            onSelect: () => setRole(r),
          })),
          { separator: true as const },
        ]
      : []),
    // the rail's first control switches the repository; without a rail (a narrow window) it is here
    ...(focusRepos.length > 1 && arr === 'one'
      ? [
          { heading: 'Repository' },
          {
            id: 'repo:',
            label: 'Every repository',
            icon: focus ? undefined : Check,
            onSelect: () => pickRepo(undefined),
          },
          ...focusRepos.map((r) => ({
            id: `repo:${r}`,
            label: r,
            icon: r === focus ? Check : undefined,
            hint: away.has(r) ? 'Not on this machine' : held[r] ? 'No machine can work on it now' : undefined,
            onSelect: () => pickRepo(r),
          })),
          { separator: true as const },
        ]
      : []),
    {
      id: 'theme',
      label: dark ? 'Light theme' : 'Dark theme',
      icon: dark ? Sun : Moon,
      onSelect: () => setTheme(dark ? 'light' : 'dark'),
    },
    ...(theme !== 'system'
      ? [{ id: 'theme:system', label: 'Match the system theme', icon: Monitor, onSelect: () => setTheme('system') }]
      : []),
    // several machines: which repositories the lists show (this machine's, or every machine's)
    // Basic or Advanced (level.ts): how much of Concierge you tune
    { heading: 'Level' },
    {
      id: 'level:basic',
      label: 'Basic',
      icon: basic ? Check : Sparkles,
      hint: 'Concierge decides the rest',
      onSelect: () => void levelSwitch.ask('basic'),
    },
    {
      id: 'level:advanced',
      label: 'Advanced',
      icon: basic ? SlidersHorizontal : Check,
      hint: 'Every control and setting',
      onSelect: () => void levelSwitch.ask('advanced'),
    },
    { separator: true as const },
    ...(several && !basic
      ? [
          {
            id: 'scope',
            label: scope === 'fleet' ? 'Show this machine only' : 'Show every machine',
            icon: Server,
            onSelect: () => setScope(scope === 'fleet' ? 'here' : 'fleet'),
          },
        ]
      : []),
    { id: 'settings', label: 'Settings', icon: Settings2, onSelect: openSettings },
    { separator: true },
    {
      id: 'old',
      label: 'Back to the old design',
      icon: Undo2,
      hint: 'This preview stays one switch away, in Settings',
      onSelect: oldDesign,
    },
  ]
  // switching to another repository closes what is open from the one you leave, so the new one's list is what shows
  const pickRepo = (r?: string) => {
    setFocus(r)
    if (dest === 'codebase' && r && repos.includes(r)) go('codebase', r)
    else if (listed && r && selected && shell.selRepo !== r) select(undefined)
  }
  const paletteViews = [...main, ...own]
  const keys: [string, string][] = [
    ['⌘K', 'Jump anywhere, run a command'],
    ['?', 'These shortcuts'],
    ...paletteViews.filter((p) => p.keys).map((p) => [p.keys!, p.label] as [string, string]),
    ...moreItems
      .filter((i): i is Extract<MenuItem, { id: string }> => 'id' in i && !!i.keys)
      .map((i) => [i.keys!, i.label] as [string, string]),
    ['g a', 'Alerts'],
    ['g ,', 'Settings'],
    ['j / k', 'Walk the list (the arrows too)'],
    ['↵', 'Open the row you are on'],
    ['Esc', 'Back to the list, clear the filter, close'],
    ...(dest === 'work' || dest === 'codebase' ? ([['/', 'Filter the list']] as [string, string][]) : []), // only where there is a filter to find
    // what the pages answer to, as the old shell lists it
    ...shortcuts([], false).filter(([k]) => !['⌘K', '?', 'j / k', '/', 'Esc'].includes(k)),
  ]

  useWebMcp({
    get prs() {
      const all = livePrs()
      return all && herePrs(all, away, selected)
    },
    get tickets() {
      return hereTickets(liveExec()?.tickets ?? NONE, away, selected)
    },
    openPr: goPr,
    openTicket: goTicket,
  })
  const openAlert = useStable((a: Alert) =>
    a.kind === 'pr' ? goPr(a.target) : a.kind === 'ticket' ? goTicket(a.target) : undefined,
  )
  const wideWindow = useMedia('(min-width: 1024px)')
  // a finger has no keyboard: the menus drop their shortcut hints there (their rows are taller in shell.css)
  const coarse = useMedia('(pointer: coarse)')
  const plain = (items: MenuItem[]): MenuItem[] =>
    coarse ? items.map((i) => ('keys' in i && i.keys ? { ...i, keys: undefined } : i)) : items

  // after every hook: an early return above one changes their count between renders
  if (configured === undefined) return <Boot />
  if (configured === false || setupOpen) {
    return (
      <Suspense fallback={<Waiting />}>
        <OnboardingLive
          theme={theme}
          onTheme={setTheme}
          toast={toast}
          onDone={() => {
            setConfigured(true)
            setSetupOpen(false)
          }}
          onClose={configured ? () => setSetupOpen(false) : undefined}
        />
        <Toaster position="bottom-right" theme={theme} {...TOASTER} />
      </Suspense>
    )
  }

  const labelled = true // a name under every icon, at every rail width (a tip is not there on touch)
  const beside = arr === 'three' // the list and the open item side by side
  const listShown = beside || !selected,
    itemShown = beside || !!selected
  const backLabel = dest === 'inbox' ? 'Inbox' : 'Work' // where the way back goes: the list's own name
  const hrefOf = (id: string) => pathOf('inbox', id)
  const workHref = (id: string) => pathOf('work', id)
  const openItem = (i: Item) => select(i.id)
  const codebaseRepo =
    dest === 'codebase' ? (selected ?? (focus && repos.includes(focus) ? focus : repos[0])) : undefined
  const column = `min-w-0 flex-col border-line ${beside ? 'flex shrink-0 border-r' : listShown ? 'flex flex-1' : 'hidden'}`
  const columnStyle = beside ? { width: 'clamp(320px, 28%, 400px)' } : undefined

  return (
    <div
      ref={setRoot}
      className={`grain flex bg-bg-app text-fg-1 antialiased ${arr === 'one' ? 'flex-col' : ''}`}
      style={{ height: 'calc(100dvh / var(--z, 1))', paddingTop: 'env(safe-area-inset-top)' }}
    >
      {arr !== 'one' && (
        <Rail
          places={[...main, ...own]}
          more={plain(moreItems)}
          hidden={coarse ? [] : [['g ,', 'Settings']]}
          moreOn={moreOn}
          moreName={moreOn ? NAMES[dest] : undefined}
          moreIcon={moreOn ? MORE_ICON[dest] : undefined}
          labelled={labelled}
          head={
            focusRepos.length > 1 && (
              <Menu
                variant="ghost"
                label={focus ? `Repository: ${focus}. Switch` : 'Every repository. Switch'}
                tip={labelled ? undefined : (focus ?? 'Every repository')}
                tipSide="right"
                side="right"
                align="start"
                items={plain(repoItems)}
                className={`mb-2 w-full flex-col gap-0.5 px-0 ${labelled ? 'h-14' : 'h-11'}`}
              >
                {focus ? (
                  <span
                    aria-hidden
                    className={`grid size-6 place-items-center rounded-ctl text-micro font-semibold uppercase ${appColor(focus).tile}`}
                  >
                    {repoName(focus).slice(0, 2)}
                  </span>
                ) : (
                  <span aria-hidden className="grid size-6 place-items-center rounded-ctl bg-fill text-fg-2">
                    <LayoutGrid className="size-3.5" />
                  </span>
                )}
                {labelled && (
                  <span className="max-w-full truncate px-1 text-micro font-medium">
                    {focus ? repoName(focus) : 'All'}
                  </span>
                )}
              </Menu>
            )
          }
          foot={
            <>
              <AlertsButton pop={alertsPop} labelled={labelled} />
              <TroubleButton labelled={labelled} onSettings={setSettingsOpen} />
              <Menu
                variant="ghost"
                label="You"
                tip={labelled ? undefined : 'You, the theme and Settings'}
                tipSide="right"
                side="right"
                align="end"
                items={plain(youItems)}
                className={`w-full flex-col gap-0.5 px-0 ${labelled ? 'h-14' : 'h-11'} ${settingsOpen ? 'sel text-accent-text' : ''}`}
              >
                {me ? (
                  <Avatar src={me.avatar} className="size-6" />
                ) : (
                  <span aria-hidden className="size-6 rounded-full bg-fill" />
                )}
                {labelled && <span className="text-micro font-medium">You</span>}
              </Menu>
            </>
          }
        />
      )}
      {listed && dest === 'work' && (
        <ReadAhead
          mode={kind === 'pr' ? 'review' : 'exec'}
          selected={selected}
          focus={focus}
          query={workList.current.query}
          tab={workList.current.tab}
        />
      )}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {newer !== undefined && (
          <div className="flex shrink-0 items-center gap-2.5 border-b border-accent/20 bg-accent/10 px-4 py-1.5 text-body text-accent-text">
            <RefreshCw aria-hidden className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">
              {newer ? `${label(newer)} is live` : 'A newer version is live'}: this tab still runs {label(VERSION)}.
            </span>
            <Button variant="quiet" size="sm" onClick={() => location.reload()}>
              Reload
            </Button>
          </div>
        )}
        <BudgetBanner onAdjust={() => setSettingsOpen('limits')} />
        {/* Settings fills the content area with the rail still there; what was open stays mounted behind it, as it was */}
        {settingsOpen && (
          <div
            className="relative flex min-h-0 min-w-0 flex-1 flex-col"
            style={{ '--settings-nav': beside ? 'clamp(320px, 28%, 400px)' : '15rem' } as React.CSSProperties}
          >
            {settingsOpen && (
              <Suspense fallback={null}>
                <SettingsLive
                  embedded
                  single={arr !== 'three'}
                  open={!!settingsOpen}
                  tab={settingsOpen || 'general'}
                  onTab={(t) => {
                    setParam('settings', t)
                    try {
                      localStorage.setItem('settings:last', t)
                    } catch {
                      /* private window */
                    }
                  }}
                  onClose={() => setSettingsOpen(false)}
                  theme={theme}
                  onTheme={setTheme}
                  toast={toast}
                  onSetup={() => setSetupOpen(true)}
                />
              </Suspense>
            )}
          </div>
        )}
        <div className={`relative flex min-h-0 min-w-0 flex-1 flex-col ${settingsOpen ? 'hidden' : ''}`}>
          <Caught key={dest} what={NAMES[dest]}>
            <Suspense fallback={<Waiting />}>
              {listed && focus && away.has(focus) ? (
                <AwayRepo repo={focus} onAllApps={() => setFocus(undefined)} />
              ) : listed ? (
                <div className="flex min-h-0 flex-1">
                  <aside className={column} style={columnStyle}>
                    {/* the inbox stays mounted behind an open item: back on it, its rows are where they were */}
                    {dest === 'inbox' ? (
                      <Inbox
                        focus={focus}
                        selected={selected}
                        beside={beside}
                        hrefOf={hrefOf}
                        onOpen={openItem}
                        onWork={() => go('work')}
                        onAgents={basic ? undefined : () => go('agents')}
                        onAllRepos={() => setFocus(undefined)}
                      />
                    ) : (
                      <Work
                        kind={kind}
                        kinds={kinds}
                        onKind={setWorkKind}
                        focus={focus}
                        selected={selected}
                        hrefOf={workHref}
                        onSelect={select}
                        exec={shell.exec}
                        openTab={shell.pr?.tab ?? shell.stack?.tab}
                        onExecSettings={() => setSettingsOpen('exec')}
                        onList={(l) => {
                          workList.current = l
                        }}
                      />
                    )}
                  </aside>
                  <main
                    data-detail
                    data-work-back={beside ? 'hide' : 'show'}
                    style={{ '--back-label': `"${dest === 'inbox' ? 'Inbox' : 'Work'}"` } as React.CSSProperties}
                    className={`min-w-0 flex-1 overflow-hidden ${itemShown ? 'block' : 'hidden'}`}
                  >
                    <Open
                      selected={selected}
                      open={open}
                      toast={toast}
                      refreshing={refresh.pending}
                      onSync={sync}
                      home={
                        beside ? (
                          dest === 'inbox' ? (
                            <Home focus={focus} onOpen={openItem} onWork={() => go('work')} />
                          ) : (
                            <WorkHome kind={kind} focus={focus} />
                          )
                        ) : null
                      }
                      back={!beside && (!!open.stack || (OWN_BACK === 'lg' && wideWindow))}
                      backLabel={backLabel}
                      onBack={() => select(undefined)}
                      onPr={goPr}
                      onTicket={goTicket}
                    />
                  </main>
                </div>
              ) : dest === 'agents' ? (
                <Agents
                  selected={selected}
                  onSelect={select}
                  onOpenPr={goPr}
                  onOpenTicket={goTicket}
                  onWork={() => go('work')}
                  toast={toast}
                />
              ) : dest === 'standup' ? (
                <Standup onOpenTicket={goTicket} toast={toast} />
              ) : dest === 'skills' ? (
                <SkillsWorkspace toast={toast} />
              ) : dest === 'plans' ? (
                <PlansWorkspace toast={toast} />
              ) : dest === 'design' ? (
                <DesignLive view={designView} selected={selected} onSelect={select} focus={focus} toast={toast} />
              ) : codebaseRepo ? (
                <div className="flex min-h-0 flex-1">
                  {beside && (
                    <aside className={column} style={columnStyle}>
                      <h1 className="flex h-page-head shrink-0 items-center px-pane-pad text-title font-semibold text-fg-1">
                        Repositories
                      </h1>
                      <div className="min-h-0 flex-1">
                        <RepoListLive
                          selected={codebaseRepo}
                          onSelect={(r) => {
                            setFocus(r)
                            go('codebase', r)
                          }}
                        />
                      </div>
                    </aside>
                  )}
                  <main className="min-w-0 flex-1 overflow-hidden">
                    <CodebaseLive repo={codebaseRepo} repos={repos} onRepo={(r) => go('codebase', r)} toast={toast} />
                  </main>
                </div>
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-1 px-6 text-center">
                  <p className="text-body font-medium text-fg-1">No repository to map yet</p>
                  <p className="max-w-sm text-small text-fg-3">Add a repository in Settings and its map shows here.</p>
                  <div className="mt-3">
                    <Button variant="quiet" onClick={() => setSettingsOpen('repos')}>
                      Open Settings
                    </Button>
                  </div>
                </div>
              )}
            </Suspense>
          </Caught>
        </div>
        {/* the one chat box of the app, under the whole stage: the list and the open item alike (src/next/dock) */}
        <ChatDock
          shell={{
            dest,
            basic,
            toast,
            hasList: !!selected && listed,
            openPr: shell.pr?.id,
            openTicket: shell.ticket,
            dests: [
              { id: 'inbox', label: NAMES.inbox },
              { id: 'work', label: NAMES.work },
              ...(basic ? [] : [{ id: 'agents', label: NAMES.agents }]),
              { id: 'standup', label: NAMES.standup },
              ...(basic ? [] : [{ id: 'skills', label: NAMES.skills }]),
              { id: 'plans', label: NAMES.plans },
              ...designDests({ role, basic }),
              ...(basic || !repos.length ? [] : [{ id: 'codebase', label: NAMES.codebase }]),
            ],
            goPr,
            goTicket,
            goDest: (d, arg) => {
              const v = designViewOfDest(d) // (/design, /components, /tokens: Design, on that view)
              if (v) go('design', undefined, v)
              else if (d === 'codebase') goCodebase(arg)
              else go(d as Dest)
            },
            openSettings: (page) => (page ? setSettingsOpen(page as SettingsTab) : openSettings()),
            toList: () => select(undefined),
            // the way back to where you are now, made before a move (Esc or "Back" in the note)
            here: () => {
              const r = route,
                was = settingsOpen
              return () => {
                write(r, 'push')
                setSettingsOpen(was)
              }
            },
          }}
        />
      </div>
      {arr === 'one' && (
        <BottomBar
          anchor={bar}
          places={main}
          moreOn={moreOn || dest === 'plans' || dest === 'design'}
          moreName={moreOn || dest === 'plans' || dest === 'design' ? NAMES[dest] : undefined}
          moreIcon={moreOn || dest === 'plans' || dest === 'design' ? MORE_ICON[dest] : undefined}
          more={plain([
            ...own.map((p) => ({ id: p.key, label: p.label, icon: p.icon, keys: p.keys, onSelect: p.go })),
            ...moreItems,
            { separator: true },
            ...troubles.map((t) => ({
              id: `trouble:${t.id}`,
              label: t.says,
              icon: AlertTriangle,
              onSelect: fixOf(t, setSettingsOpen, update.run) ?? (() => {}),
            })),
            ...youItems.slice(1),
          ])}
        />
      )}
      <AlertsPopover
        pop={alertsPop}
        onOpen={openAlert}
        onSettings={setSettingsOpen}
        isOpen={(a) =>
          a.kind === 'pr' ? shell.pr?.id === a.target : a.kind === 'ticket' ? shell.ticket === a.target : false
        }
      />

      <KeyHints />
      {levelSwitch.dialog}
      <PaletteLive
        selected={selected}
        onPr={goPr}
        onTicket={goTicket}
        keys={keys}
        commands={[
          ...paletteViews.map((p) => ({ id: p.key, label: `Go to ${p.label}`, run: p.go })),
          ...moreItems
            .filter((i): i is Extract<MenuItem, { id: string }> => 'id' in i)
            .map((i) => ({ id: i.id, label: `Go to ${i.label}`, run: i.onSelect })),
          ...(basic ? [] : repos).map((r) => ({ id: `map:${r}`, label: `Codebase: ${r}`, run: () => goCodebase(r) })),
          { id: 'sync', label: SAY.refresh, hint: 'GitHub and Linear', run: sync },
          ...adv(basic, {
            id: 'load',
            label: 'What is running',
            hint: 'agents, crit servers',
            run: () => go('agents'),
          }),
          { id: 'settings', label: 'Settings', run: openSettings },
          {
            id: 'theme',
            label: `Switch to ${dark ? 'light' : 'dark'} theme`,
            run: () => setTheme(dark ? 'light' : 'dark'),
          },
          { id: 'old-design', label: 'Back to the old design', run: oldDesign },
        ]}
      />
      {beside ? (
        <Toaster
          position="bottom-left"
          offset={{ bottom: 56, left: 80 + 12 }}
          style={{ '--width': '296px' } as React.CSSProperties}
          theme={theme}
          {...TOASTER}
        />
      ) : (
        <Toaster position="top-center" offset={8} theme={theme} {...TOASTER} />
      )}
    </div>
  )
}
