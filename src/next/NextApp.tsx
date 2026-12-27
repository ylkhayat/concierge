import { codebaseGuide } from './dock/assistant.ts'
import { K } from '../design/shortcuts.ts'
import { adopt, adv, useBasic } from '../level.ts'
import { ChatDock } from './dock/ChatDock.tsx'
import { Cursor } from './cursor/Cursor.tsx'
import { designDests, designViewOfDest } from './design/dock.ts'
import { useLevelSwitch } from './kit/LevelSwitch.tsx'
import { startUsage } from './kit/usage.ts'
// The desktop app's shell. Home is one Inbox; Work lists everything; the other views are mounted as they are. A slim rail of a few places, no footer bar (its parts sit behind
// the rail's Status control), one accent on every screen, and three arrangements chosen by the app's own width: one
// pane with a bar along the bottom; the rail and one pane; the rail, the list and the open item.
//
// It keeps its own place in the address (shell/route.ts) and reads the live lists through the hooks of live.ts and the
// `*Live` parts (./live.tsx).
import {
  Activity as Pulse,
  ArrowUpCircle,
  Check,
  CircleDot,
  GitPullRequest,
  ClipboardList,
  Component,
  Inbox as InboxIcon,
  Layers,
  LayoutGrid,
  Library,
  Map as MapIcon,
  Network,
  RefreshCw,
  Settings2,
  SwatchBook,
  type LucideIcon,
  AlertTriangle,
  Bell,
  Moon,
  Server,
  Sun,
} from 'lucide-react'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Toaster } from 'sonner'
import type { Alert } from '../../server/alerts.ts'
import {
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
} from './live.tsx'
import { useAct } from '../act.ts'
import { setAway, useAway } from '../away.ts'
import { knowApps } from '../appColor.ts'
import { ticketWaits } from '../components/ExecList.tsx'
import { AwayRepo } from '../components/NotHere.tsx'
import { tabOf } from '../components/PrList.tsx'
import type { SettingsTab } from '../components/Settings.tsx'
import { SAY } from '../copy.ts'
import { stackAt } from '../desk.ts'
import { useDeskTime } from '../deskTime.ts'
import { Avatar } from '../design/Avatar.tsx'
import { atLeast } from '../design/bands.ts'
import { Button } from '../design/Button.tsx'
import { Swap } from '../design/Swap.tsx'
import { Menu, type MenuItem } from '../design/Menu.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { useNewVersion, useReload } from '../fresh.ts'
import { useHeld } from '../held.ts'
import { api, critUrl, isTyping, param, setParam, useStable, useTheme, type PrView } from '../lib.ts'
import { liveExec, livePrs, useLists, useMe, useStream } from '../live.ts'
import { setMachineNames } from '../machineNames.ts'
import { appColor } from '../appColor.ts'
import { workspaceFor, type DesignFrom, type DesignView, type Visuals } from '../modes.ts'
import { useApi } from '../query.ts'
import { useJoined } from '../role.ts'
import { sayPlaceRole } from '../lib.ts'
import { scopeDefault, setScope, useScope } from '../scope.ts'
import type { SheetGroup } from '../components/ShortcutSheet.tsx'
import { toast, TOASTER } from '../toast.ts'
import { Caught } from '../ui/Caught.tsx'
import { label, VERSION } from '../version.ts'
import { VIEWS } from '../views.ts'
import { useWebMcp } from '../webmcp.ts'
import { Home } from './inbox/Home.tsx'
import { Calm, Inbox } from './inbox/Inbox.tsx'
import { inboxFrom, needsOf } from './inbox/useInbox.ts'
import type { Item } from './inbox/waiting.ts'
import { Open, type Opened } from './shell/Open.tsx'
import { rowsOf, summaryOf } from './presence/agentRows.ts'
import type { FrontDesk } from '../../shared/frontDesk.ts'
import { asItem, BottomBar, NavParts, Rail, type Place } from './shell/Rail.tsx'
import { ShellBoot } from './shell/Boot.tsx'
import { kindOfId, pathOf, routeOf, type Dest, type Kind, type Route } from './shell/route.ts'
import { AlertsButton, AlertsPopover } from './shell/Alerts.tsx'
import { fixOf, StatusSlot, useTroubles, useUpdate } from './shell/Status.tsx'
import { useArrangement, useMedia } from './shell/useArrangement.ts'
import { usePaneFocus } from './work/paneFocus.ts'
import { Work, WorkHome, type WorkList } from './shell/Work.tsx'
import './shell/shell.css'
import { KEYS } from '../shortcuts.ts'
import { KeyHints } from '../design/KeyHints.tsx'

// each view's code comes when the view is first opened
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
/** The Work list last looked at, per browser. */
const keptKind = (): Kind => {
  try {
    return localStorage.getItem('next:work') === 'ticket' ? 'ticket' : 'pr'
  } catch {
    return 'pr'
  }
}

/** Where the page opens: the address as it is, moved to the new shell's own paths. */
function firstRoute(): Route {
  const r = routeOf(location.pathname, location.hash)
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
  // the app looks at its own layout when it is left alone (audit/live.ts); loaded apart from the app, after it
  useEffect(() => {
    void import('./audit/live.ts').then((m) => m.startLiveAudit()).catch(() => {})
  }, [])
  const [root, setRoot] = useState<HTMLDivElement | null>(null) // the app's own box: its width picks the arrangement
  const arr = useArrangement(root)
  const paneFocus = usePaneFocus() // the kind of pane an item page shows asks for the room (work/paneFocus.ts)
  const [route, setRoute] = useState<Route>(firstRoute)
  const { dest, selected, design: designView } = route
  const listed = dest === 'inbox' || dest === 'work'
  useStream() // the one live connection (live.ts)
  const me = useMe()
  const [theme, setTheme] = useTheme()
  const joined = useJoined()
  // Design's places are there once you joined Design; nothing is switched
  const designer = joined.includes('design')
  const basic = useBasic()
  const levelSwitch = useLevelSwitch()

  // the agents (dev/overhaul/presence.md): the sidebar lists none. The Agents place wears how many are running, read
  // from the front desk's ledger the chat box keeps fresh; the switcher (dock/ChatDock.tsx) looks over them from any page
  const frontDesk = useApi<FrontDesk>('/frontdesk', { retry: false })
  const agentsRunning = Array.isArray(frontDesk.data?.ledger) ? summaryOf(rowsOf(frontDesk.data.ledger)).working : 0
  // ── the setup ───────────────────────────────────────────────────────────────────────────────────────────────────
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
  // the level is this browser's copy until the server has said it
  const [levelRead, setLevelRead] = useState(false)
  const [setupOpen, setSetupOpen] = useState(false)
  const [settingsOpen, setSettingsOpenState] = useState<SettingsTab | false>(
    () => (param('settings') as SettingsTab) ?? false,
  )
  const [settingsFrom, setSettingsFrom] = useState<string>()
  const setSettingsOpen = (t: SettingsTab | false) => {
    if (!t) setSettingsFrom(undefined)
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
    setSettingsFrom(undefined)
    setSettingsOpen((last as SettingsTab) || 'overview')
  }
  useEffect(() => {
    // a link on a page opens a settings page: it says where it was pressed (or nothing), and Settings offers the way back
    const f = (e: Event) => {
      const d = (e as CustomEvent<SettingsTab | { page: SettingsTab; from?: string }>).detail
      setSettingsFrom(typeof d === 'string' ? 'where you were' : (d.from ?? 'where you were'))
      setSettingsOpen(typeof d === 'string' ? d : d.page)
    }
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
        setLevelRead(true)
      },
      () => {
        setConfigured(true)
        setLevelRead(true)
      },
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

  // ── the focus: which repository you work on ─────────────────────────────────────────────────────────────────────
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
  // anything can send you to a place (Settings → Skills: "Health and changes live in Skills"); it leaves Settings
  const goNow = useRef(go)
  goNow.current = go
  useEffect(() => {
    const f = (e: Event) => goNow.current((e as CustomEvent<Dest>).detail)
    addEventListener('concierge:go', f)
    return () => removeEventListener('concierge:go', f)
  }, [])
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
  // whose place this tab is on, for what a run started here uses (lib.ts): Plans is product's and Design is design's,
  // once joined; anywhere else your base setup
  sayPlaceRole(
    dest === 'plans' && joined.includes('product') ? 'product' : dest === 'design' && designer ? 'design' : undefined,
  )
  // Basic: a view only Advanced has leaves for the inbox (the switch says so in its toast). Only once the level is the
  // server's: a browser with no copy yet starts as Basic, and a link to one of these views was sent to the inbox there
  useLayoutEffect(() => {
    if (levelRead && basic && (dest === 'agents' || dest === 'skills' || dest === 'codebase')) go('inbox')
  }, [basic, levelRead]) // eslint-disable-line react-hooks/exhaustive-deps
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

  // ── the tab says where you are and the one number ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    document.title = `${shell.needs ? `(${shell.needs}) ` : ''}${NAMES[dest]} · Concierge`
  }, [shell.needs, dest])
  const newer = useNewVersion(),
    reload = useReload()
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

  // ── keys: the places (g i, g w, …) and a list that is walked before it is opened ───────────────────────────────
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
        if (atLeast(arr, 'wide') || !selected) {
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
    else if (e.key === 'Enter' && listed && !selected && document.activeElement === document.body) {
      // nothing open and no row walked to yet: Enter opens the first one (the home pane's "Open")
      const first = document.querySelector<HTMLElement>('[data-inbox-row]')
      if (!first) return
      first.click()
    } else if (openPr && e.key === 'o') {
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
  const toKind = (k: Kind) => {
    setWorkKind(k)
    go('work')
  }
  const main: Place[] = [
    place('inbox', InboxIcon, KEYS.go('i'), { badge: shell.needs }),
    place('work', Layers, KEYS.go('w'), {
      // the sidebar lists Work's two lists under it (ultra): there the switch over the list is not drawn
      sub:
        kinds.length > 1
          ? [
              {
                key: 'work:pr',
                label: 'Pull requests',
                icon: GitPullRequest,
                href: '/review',
                on: dest === 'work' && kind === 'pr' && !settingsOpen,
                go: () => toKind('pr'),
                keys: KEYS.go('r'),
              },
              {
                key: 'work:ticket',
                label: 'Tickets',
                icon: CircleDot,
                href: '/ship',
                on: dest === 'work' && kind === 'ticket' && !settingsOpen,
                go: () => toKind('ticket'),
                keys: KEYS.go('e'),
              },
            ]
          : undefined,
    }),
    ...adv(basic, place('agents', Pulse, KEYS.go('u'), { badge: agentsRunning || undefined, badgeSays: 'running' })), // Basic: the agents are Concierge's business
  ]
  // Plans is in every role's rail: planning a project is not one role's work
  const own: Place[] = [
    place('plans', Network, KEYS.go('p')),
    ...(designer
      ? [
          place('design', MapIcon, KEYS.go('m'), {
            on: dest === 'design' && designView === 'map' && !settingsOpen,
            go: () => go('design', dest === 'design' ? selected : undefined, 'map'),
          }),
        ]
      : []),
  ]
  const designPlace = (view: 'components' | 'tokens', name: string, icon: LucideIcon, keys?: string): Place => ({
    key: `design:${view}`,
    label: name,
    icon,
    href: pathOf('design', undefined, view),
    on: dest === 'design' && designView === view && !settingsOpen,
    go: () => go('design', dest === 'design' ? selected : undefined, view),
    keys,
  })
  // the places that are not on the strip: behind "More" from three up, on the rail itself under that, and listed in
  // place in the sidebar. Basic: how the skills fare and the codebase's map are Advanced's
  const more: Place[] = [
    ...(designer && !basic
      ? [designPlace('components', 'Components', Component), designPlace('tokens', 'Tokens', SwatchBook, KEYS.go('t'))]
      : []),
    place('standup', ClipboardList, KEYS.go(chordOf('standup') ?? '')),
    ...adv(basic, place('skills', Library, KEYS.go(chordOf('skills') ?? ''))),
    ...(repos.length && !basic ? [place('codebase', MapIcon, KEYS.go('c'), { go: () => goCodebase() })] : []),
  ]
  const moreItems: MenuItem[] = more.map(asItem)
  const moreOn = more.find((p) => p.on)
  const chords: Record<string, () => void> = {
    i: () => go('inbox'),
    w: () => go('work'),
    ...(!basic && { u: () => go('agents') }),
    r: () => toKind('pr'),
    e: () => toKind('ticket'), // Review and Ship: Work, on that list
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
    ...(designer && { m: () => go('design', undefined, 'map') }),
    ...(designer && !basic && { t: () => go('design', undefined, 'tokens') }),
  }
  const dark = theme === 'dark' || (theme === 'system' && document.documentElement.classList.contains('dark'))
  // the repository switch: the rail's first control, and g 0 (every one) / g 1…9 (the nth) from anywhere
  const repoName = (r: string) => r.split('/')[1] ?? r
  const repoItems: MenuItem[] = [
    { heading: 'Show' },
    {
      id: 'repo:',
      label: 'Every repository',
      icon: focus ? LayoutGrid : Check,
      keys: K.goRepoAll,
      onSelect: () => pickRepo(undefined),
    },
    ...focusRepos.map((r, i) => ({
      id: `repo:${r}`,
      label: r,
      icon: r === focus ? Check : undefined,
      keys: i < 9 ? KEYS.go(String(i + 1)) : undefined,
      hint: away.has(r) ? 'Not on this machine' : held[r] ? 'No machine can work on it now' : undefined,
      onSelect: () => pickRepo(r),
    })),
  ]
  const troubles = useTroubles()
  const update = useUpdate()
  const { scope, several } = useScope()
  // You: who, then the three settings that are chosen in place (segmented rows: the menu stays open), then the ways out
  const youItems: MenuItem[] = [
    { heading: `${me?.name ?? me?.login ?? 'You'} · Concierge ${label(VERSION)}` },
    {
      segmented: 'Theme',
      value: theme,
      options: [
        { id: 'light', label: 'Light' },
        { id: 'dark', label: 'Dark' },
        { id: 'system', label: 'System' },
      ],
      onChange: (t: string) => setTheme(t as typeof theme),
    },
    // Basic or Advanced (level.ts): how much of Concierge you tune
    {
      segmented: 'Level',
      value: basic ? 'basic' : 'advanced',
      options: [
        { id: 'basic', label: 'Basic' },
        { id: 'advanced', label: 'Advanced' },
      ],
      onChange: (l: string) => void levelSwitch.ask(l as 'basic' | 'advanced'),
    },
    // the rail's first control switches the repository; without a rail (a narrow window) it is here
    ...(focusRepos.length > 1 && arr === 'narrow'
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
        ]
      : []),
    { separator: true as const },
    // several machines: which repositories the lists show (this machine's, or every machine's)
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
    { id: 'settings', label: 'Settings', icon: Settings2, keys: K.goSettings, onSelect: openSettings },
    // always there: one press looks for a newer version and takes it (Settings → Machines → Updates has the steps and
    // the other machines; this is the short way). Its hint says what it found
    {
      id: 'update',
      label: update.busy ? 'Updating Concierge…' : 'Update Concierge',
      icon: ArrowUpCircle,
      hint: update.error
        ? update.error
        : update.busy
          ? (update.says ?? 'Getting the newest version')
          : update.behind
            ? 'A newer version is out'
            : update.current
              ? 'Already the newest'
              : 'Look for a newer version and take it',
      disabled: update.busy,
      onSelect: update.run,
    },
  ]
  // switching to another repository closes what is open from the one you leave, so the new one's list is what shows
  const pickRepo = (r?: string) => {
    setFocus(r)
    if (dest === 'codebase' && r && repos.includes(r)) go('codebase', r)
    else if (listed && r && selected && shell.selRepo !== r) select(undefined)
  }
  const paletteViews = [...main, ...own]
  // the ? sheet: only what answers on this page, in groups (src/components/ShortcutSheet.tsx)
  const sheetGroups: SheetGroup[] = [
    {
      title: 'Go to',
      rows: [
        ...paletteViews.filter((p) => p.keys).map((p) => [p.keys!, p.label] as [string, string]),
        ...moreItems
          .filter((i): i is Extract<MenuItem, { id: string }> => 'id' in i && !!i.keys)
          .map((i) => [i.keys!, i.label] as [string, string]),
        [K.goAlerts, 'Alerts'],
        [K.goSettings, 'Settings'],
        [K.palette, 'Jump anywhere, run a command'],
      ],
    },
    {
      title: 'Lists',
      rows:
        listed || dest === 'codebase'
          ? [
              [K.listMove, 'Walk the list'],
              [K.listOpen, 'Open the row you are on'],
              ...(dest === 'work' || dest === 'codebase'
                ? ([[K.listFilter, 'Filter the list']] as [string, string][])
                : []),
              [K.listOut, 'Back to the list, clear the filter'],
            ]
          : [[K.dialogOut, 'Close']],
    },
    {
      title: 'Open item',
      rows:
        listed && selected
          ? [
              [`${K.paneActivity} / ${K.paneBoard}`, 'Activity or board'],
              [K.paneStack, 'The stack'],
              [K.itemWrite, 'Write in the box'],
              [K.itemMenu, 'The more menu'],
              [K.itemCrit, 'Open crit'],
              [K.itemResume, 'Resume the session in a terminal'],
              [K.itemGithub, 'Open on GitHub'],
            ]
          : [],
    },
    {
      title: 'Chat box',
      rows: [
        [K.chatSend, 'Send'],
        [K.chatLine, 'A new line'],
        [K.chatSlash, 'Places to go (in the box)'],
      ],
    },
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
  // a finger has no keyboard: the menus drop their shortcut hints there (their rows are taller in shell.css)
  const coarse = useMedia('(pointer: coarse)')
  const plain = (items: MenuItem[]): MenuItem[] =>
    coarse ? items.map((i) => ('keys' in i && i.keys ? { ...i, keys: undefined } : i)) : items

  // after every hook: an early return above one changes their count between renders
  if (configured === undefined) return <ShellBoot />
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

  const beside = atLeast(arr, 'wide') // the list and the open item side by side
  // focus: an item's pane has the room. The list is put away (mounted, its rows where they were) and the sidebar falls
  // back to the icon rail; the grid's tracks, and so the chat box and the agents strip, stay where they are (shell.css)
  const focused = paneFocus && beside && listed && !!selected && !settingsOpen
  const narrow = arr === 'narrow',
    ultra = arr === 'ultra',
    sidebar = ultra && !focused // the labelled sidebar stands in the rail's place
  const listShown = beside || !selected,
    itemShown = beside || !!selected
  const backLabel = dest === 'inbox' ? 'Inbox' : 'Work' // where the way back goes: the list's own name
  const hrefOf = (id: string) => pathOf('inbox', id)
  const workHref = (id: string) => pathOf('work', id)
  const openItem = (i: Item) => select(i.id)
  const codebaseRepo =
    dest === 'codebase' ? (selected ?? (focus && repos.includes(focus) ? focus : repos[0])) : undefined
  const awayFocus = listed && !!focus && away.has(focus)
  const myName = me?.name ?? me?.login ?? 'You'
  // the list of the place: beside the page it is the shell's own column, down to the window's foot; alone it is the page
  const list = !listed ? null : dest === 'inbox' ? (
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
      sidebar={ultra}
      beside={beside}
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
  )

  return (
    <div
      ref={setRoot}
      data-arr={arr}
      data-settings={settingsOpen ? '' : undefined}
      data-focus={focused ? 'main' : undefined}
      className="shell bg-bg-app text-fg-1 antialiased"
      style={{ height: 'calc(100dvh / var(--z, 1))', paddingTop: 'env(safe-area-inset-top)' }}
    >
      {!narrow && (
        <Caught what="The sidebar" line>
          <Rail
            side={sidebar}
            places={[...main, ...own]}
            more={more}
            hidden={coarse ? [] : [['g ,', 'Settings']]}
            head={
              focusRepos.length > 1 && (
                <Menu
                  variant="ghost"
                  label={focus ? `Repository: ${focus}. Switch` : 'Every repository. Switch'}
                  tip={sidebar ? undefined : (focus ?? 'Every repository')}
                  tipSide="right"
                  side={sidebar ? 'bottom' : 'right'}
                  align="start"
                  items={plain(repoItems)}
                  className="nav-item mb-1"
                >
                  <NavParts label={focus ? repoName(focus) : 'Every repository'}>
                    {focus ? (
                      <span
                        aria-hidden
                        className={`grid size-full place-items-center rounded-chip text-micro font-semibold uppercase ${appColor(focus).tile}`}
                      >
                        {repoName(focus).slice(0, 1)}
                      </span>
                    ) : (
                      <LayoutGrid aria-hidden />
                    )}
                  </NavParts>
                </Menu>
              )
            }
            foot={
              <>
                <StatusSlot troubles={troubles} up={update} side={sidebar} onSettings={setSettingsOpen} />
                <AlertsButton pop={alertsPop} side={sidebar} />
                <Menu
                  variant="ghost"
                  label={`${myName}: the theme, the level and Settings`}
                  tip={sidebar ? undefined : 'You, the theme and Settings'}
                  tipSide="right"
                  side="top"
                  align="start"
                  items={plain(youItems)}
                  data-on={settingsOpen ? '' : undefined}
                  className="nav-item"
                >
                  {/* a newer version is out: a dot on you, and the menu's "Update Concierge" */}
                  <NavParts label={myName} dot={update.behind && !update.busy}>
                    <Avatar name={myName} src={me?.avatar || undefined} />
                  </NavParts>
                </Menu>
              </>
            }
          />
        </Caught>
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
      <div className="shell-col">
        {newer !== undefined && (
          <div className="flex shrink-0 items-center gap-2.5 border-b border-accent/20 bg-accent/10 px-4 py-1.5 text-body text-accent-text">
            <RefreshCw aria-hidden className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">
              {reload.warned
                ? 'You have words here that are not sent or saved: a reload loses them.'
                : `${newer ? `${label(newer)} is live` : 'A newer version is live'}: this tab still runs ${label(VERSION)}.`}
            </span>
            <Button variant="quiet" size="sm" onClick={reload.press}>
              <Swap on={reload.warned} alt="Reload anyway">
                Reload
              </Swap>
            </Button>
          </div>
        )}
        <BudgetBanner onAdjust={() => setSettingsOpen('limits')} />
        {/* the frame's areas (shell.css): list | main over list | dock. The list column runs to the window's foot; the chat
            box is in the shell's own `dock` area, the same place on every page */}
        <div className="shell-body" data-listed={listed ? '' : undefined}>
          {beside && listed && !awayFocus && (
            <aside className={`shell-list ${settingsOpen || focused ? 'hidden' : ''}`}>
              <Caught what="The list" at={dest}>
                {list}
              </Caught>
            </aside>
          )}
          <div className="shell-main relative flex min-h-0 min-w-0 flex-col">
            {/* Settings fills the content area with the rail still there; what was open stays mounted behind it, as it was */}
            {settingsOpen && (
              <div className="shell-page shell-settings relative flex min-h-0 min-w-0 flex-1 flex-col">
                <Suspense fallback={null}>
                  <SettingsLive
                    embedded
                    single={!beside}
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
                    back={settingsFrom}
                    theme={theme}
                    onTheme={setTheme}
                    toast={toast}
                    onSetup={() => setSetupOpen(true)}
                  />
                </Suspense>
              </div>
            )}
            <div className={`shell-page relative flex min-h-0 min-w-0 flex-1 flex-col ${settingsOpen ? 'hidden' : ''}`}>
              <Caught key={dest} what={NAMES[dest]} at={selected}>
                <Suspense fallback={<Waiting />}>
                  {awayFocus ? (
                    <AwayRepo repo={focus!} onAllApps={() => setFocus(undefined)} />
                  ) : listed ? (
                    <>
                      {/* the list alone is the page; it stays mounted behind an open item: back on it, its rows are where they were */}
                      {!beside && (
                        <div className={listShown ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
                          <Caught what="The list" at={dest}>
                            {list}
                          </Caught>
                        </div>
                      )}
                      <main
                        data-detail
                        data-work-back={beside ? 'hide' : 'show'}
                        style={{ '--back-label': `"${backLabel}"` } as React.CSSProperties}
                        className={`min-h-0 min-w-0 flex-1 overflow-hidden ${itemShown ? 'block' : 'hidden'}`}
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
                                <Home focus={focus} hrefOf={hrefOf} onOpen={openItem} onWork={() => go('work')} />
                              ) : (
                                <WorkHome
                                  kind={kind}
                                  kinds={kinds}
                                  onKind={setWorkKind}
                                  hrefOf={workHref}
                                  onOpen={select}
                                />
                              )
                            ) : null
                          }
                          back={!beside && !!open.stack}
                          backLabel={backLabel}
                          onBack={() => select(undefined)}
                          onPr={goPr}
                          onTicket={goTicket}
                        />
                      </main>
                    </>
                  ) : dest === 'agents' ? (
                    <Agents
                      selected={selected}
                      onSelect={select}
                      onOpenPr={goPr}
                      onOpenTicket={goTicket}
                      onOpenPlan={(id) => {
                        setParam('plan', id)
                        go('plans')
                      }}
                      onReplay={(repo, q, kept) => {
                        codebaseGuide.pending = { repo, q, kept }
                        goCodebase(repos.includes(repo) ? repo : undefined)
                      }}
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
                        <aside className="shell-list">
                          <h1 className="list-head type-heading">Repositories</h1>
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
                        <CodebaseLive
                          repo={codebaseRepo}
                          repos={repos}
                          onRepo={(r) => go('codebase', r)}
                          toast={toast}
                        />
                      </main>
                    </div>
                  ) : (
                    <Calm
                      icon={MapIcon}
                      heading="No repository to map yet"
                      line="Add a repository in Settings and its map shows here."
                      className="h-full"
                      action="Open Settings"
                      onAction={() => setSettingsOpen('repos')}
                    />
                  )}
                </Suspense>
              </Caught>
            </div>
            {/* the one cursor of the app: it answers on the page itself (src/next/cursor) */}
            <Caught what="The pointer" line>
              <Cursor />
            </Caught>
          </div>
          {/* the one chat box of the app, under the whole stage: the list and the open item alike (src/next/dock) */}
          <Caught what="The chat box" line>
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
                  ...designDests({ designer, basic }),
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
          </Caught>
        </div>
      </div>
      {narrow && (
        <Caught what="The bar" line>
          <BottomBar
            anchor={bar}
            places={main}
            on={moreOn ?? [...own].find((p) => p.on)}
            more={plain([
              ...own.map(asItem),
              ...moreItems,
              { separator: true },
              ...troubles
                .filter((t) => t.id !== 'update')
                .map((t) => ({
                  id: `trouble:${t.id}`,
                  label: t.says,
                  icon: AlertTriangle,
                  onSelect: fixOf(t, setSettingsOpen, update.run) ?? (() => {}),
                })),
              ...youItems.slice(1),
            ])}
          />
        </Caught>
      )}
      <Caught what="Alerts" line>
        <AlertsPopover
          pop={alertsPop}
          onOpen={openAlert}
          onSettings={setSettingsOpen}
          isOpen={(a) =>
            a.kind === 'pr' ? shell.pr?.id === a.target : a.kind === 'ticket' ? shell.ticket === a.target : false
          }
        />
      </Caught>

      <Caught what="The key hints" line>
        <KeyHints />
      </Caught>
      {levelSwitch.dialog}
      <Caught what="The command palette" line>
        <PaletteLive
          selected={selected}
          onPr={goPr}
          onTicket={goTicket}
          sheet={sheetGroups}
          commands={[
            // Go to: each place with its own icon and keys (the rail's), its sub-lists too (Pull requests, Tickets)
            ...paletteViews
              .flatMap((p) => [p, ...(p.sub ?? [])])
              .map((p) => ({
                id: p.key,
                label: p.label,
                icon: p.icon,
                keys: p.keys,
                group: 'Go to' as const,
                run: p.go,
              })),
            ...more.map((p) => ({
              id: p.key,
              label: p.label,
              icon: p.icon,
              keys: p.keys,
              group: 'Go to' as const,
              run: p.go,
            })),
            { id: 'alerts', label: 'Alerts', icon: Bell, keys: K.goAlerts, group: 'Go to' as const, run: chords.a },
            ...(basic ? [] : repos).map((r) => ({
              id: `map:${r}`,
              label: `Codebase: ${r}`,
              icon: MapIcon,
              group: 'Go to' as const,
              run: () => goCodebase(r),
            })),
            { id: 'sync', label: SAY.refresh, hint: 'GitHub and Linear', icon: RefreshCw, run: sync },
            ...adv(basic, {
              id: 'load',
              label: 'What is running',
              hint: 'agents, crit servers',
              icon: Server,
              run: () => go('agents'),
            }),
            { id: 'settings', label: 'Settings', icon: Settings2, keys: K.goSettings, run: openSettings },
            {
              id: 'theme',
              label: `Switch to ${dark ? 'light' : 'dark'} theme`,
              icon: dark ? Sun : Moon,
              run: () => setTheme(dark ? 'light' : 'dark'),
            },
          ]}
        />
      </Caught>
      {beside ? (
        <Toaster
          position="bottom-left"
          offset={{ bottom: 48, left: 'calc(var(--shell-rail) + 12px)' }}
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
