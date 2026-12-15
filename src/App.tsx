import { startRun } from './planHold.ts'
import {
  Clock,
  Coins,
  GitPullRequestArrow,
  PanelLeftClose,
  PanelLeftOpen,
  Rocket,
  Settings2,
  Map as MapIcon,
  Wallet,
  RefreshCw,
  TriangleAlert,
  WifiOff,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties } from 'react'
import { Avatar, ordered, PrList, tabOf, waiting, type Tab } from './components/PrList.tsx'
import { AccountNow, Load, LoadRibbon } from './components/Load.tsx'
import { Today } from './components/Today.tsx'
import { Palette } from './components/Palette.tsx'
import { Toaster } from 'sonner'
import { toast, TOASTER } from './toast.ts'
import { ListSkeleton, ThreadSkeleton } from './design/Skeleton.tsx'
import { AlertDock } from './components/Alerts.tsx'
import { usePinNotifications } from './components/PinButton.tsx'
import type { Alert } from '../server/alerts.ts'
import type { Prep } from '../server/plan.ts'
import { label, sha, VERSION } from './version.ts'
import type { SettingsTab } from './components/Settings.tsx'
import { ThemeButton, UpdateChip } from './components/StatusChips.tsx'
import { ExecList, groupOf, orderedTickets, ticketWaits, WAITS } from './components/ExecList.tsx'
import { PrThread } from './thread/PrThread.tsx'
import { TicketThread } from './thread/TicketThread.tsx'
import { ROLES, currentRole, setRole, useRole, type Role } from './role.ts'
import { setAway, useAway } from './away.ts'
import { setMachineNames } from './machineNames.ts'
import { scopeDefault } from './scope.ts'
import { AwayRepo, HeldBanner, NotHere } from './components/NotHere.tsx'
import { useHeld } from './held.ts'
import { RoleSwitch } from './components/RoleSwitch.tsx'
import { RepoList } from './components/RepoList.tsx'
import { ExecHome } from './components/ExecHome.tsx'
import { RepoPicker } from './components/RepoPicker.tsx'
import { knowApps } from './appColor.ts'
import { Activity, lazy, Suspense } from 'react'
import { useWebMcp } from './webmcp.ts'
import { Machine, ScopeSwitch } from './components/Machine.tsx'
import { stackAt } from './desk.ts'
import { StackPage } from './thread/StackPage.tsx'
import { focusBlock, useDeskTime } from './deskTime.ts'
import { useNewVersion } from './fresh.ts'
import {
  deckKey,
  designOn,
  designViewOf,
  readPlace,
  workspaceFor,
  type DesignFrom,
  type DesignView,
  type Mode,
  type Place,
  type Visuals,
} from './modes.ts'

// the graph libraries load only when the codebase view opens
const CodebaseView = lazy(() => import('./components/Codebase.tsx'))
// each view's code comes when the view is first opened, not with the first page: Review opens without Design's, Plans',
// Skills', Standup's, Settings' and the setup's
const Running = lazy(() => import('./components/Running.tsx').then((m) => ({ default: m.Running })))
const Standup = lazy(() => import('./components/Standup.tsx').then((m) => ({ default: m.Standup })))
const SkillsWorkspace = lazy(() =>
  import('./components/SkillsWorkspace.tsx').then((m) => ({ default: m.SkillsWorkspace })),
)
const PlansWorkspace = lazy(() =>
  import('./components/PlansWorkspace.tsx').then((m) => ({ default: m.PlansWorkspace })),
)
const DesignWorkspace = lazy(() =>
  import('./components/DesignWorkspace.tsx').then((m) => ({ default: m.DesignWorkspace })),
)
const Onboarding = lazy(() => import('./components/Onboarding.tsx').then((m) => ({ default: m.Onboarding })))
const SettingsDialog = lazy(() => import('./components/Settings.tsx').then((m) => ({ default: m.SettingsDialog })))
const Waiting = () => (
  <div className="flex h-full min-h-40 items-center justify-center">
    <Spinner size="lg" className="text-fg-3" />
  </div>
)
import {
  ago,
  api,
  critUrl,
  enc,
  isTyping,
  param,
  prefetchFeed,
  setParam,
  useNow,
  useStable,
  useTheme,
  type Health,
  type PrView,
  type TicketView,
} from './lib.ts'
import {
  liveExec,
  livePrs,
  peekFeed,
  useAlerts,
  useConnected,
  useExecOf,
  useFeed,
  useHealth,
  useHealthOf,
  useLists,
  useMe,
  usePrsOf,
  useStream,
} from './live.ts'
import { inSettings, SAY } from './copy.ts'
import { viewLabel, viewsFor } from './views.ts'
import { shortcuts } from './shortcuts.ts'
import { Caught } from './ui/Caught.tsx'
import { Settled } from './ui/Settled.tsx'
import { Spinner } from './design/Spinner.tsx'
import { Btn } from './design/Btn.tsx'
import { useAct } from './act.ts'
import { Meter as Bar } from './design/Meter.tsx'

const readHash = () => decodeURIComponent(location.hash.slice(1)) || undefined

// a view with a list and what is open beside it (Review, Ship): the same column and the same wait in both
const LIST_COL = 'w-full shrink-0 flex-col border-r border-line lg:flex lg:w-[320px] 2xl:w-[360px]'
// (the list's and the thread's skeletons: src/design/Skeleton.tsx)

const modeOf = (): Mode => {
  const p = location.pathname
  return p.startsWith('/ship') || p.startsWith('/exec')
    ? 'exec'
    : p.startsWith('/standup')
      ? 'standup'
      : p.startsWith('/running')
        ? 'running'
        : p.startsWith('/skills')
          ? 'skills'
          : p.startsWith('/plans')
            ? 'plans'
            : p.startsWith('/design')
              ? 'design'
              : 'review'
}
// each view keeps its place (the open item, the filter), per browser: back on it, from the rail, another role or a
// bare address, it is as you left it
const placeOf = (key: string): Place => {
  try {
    return readPlace(localStorage.getItem(`place:${key}`))
  } catch {
    return {}
  }
}
const keepPlace = (key: string, p: Place) => {
  try {
    localStorage.setItem(`place:${key}`, JSON.stringify(p))
  } catch {
    /* private window */
  }
}
/** The open item a view comes back to (the codebase map is Review's own place, never another view's). */
const backTo = (m: Mode) => {
  const s = placeOf(m).selected
  return s?.startsWith('codebase:') ? undefined : s
}
/**
 * The view to open on, agreeing with the role (the rail shows that role's views): a bare address opens the role's own,
 * where you last were in it (its view and its open item); a link to a view of another role (a PR link, /ship, while
 * you read as PM) opens it and takes that role, so the rail and the view never disagree (the rail said PM while Review
 * showed).
 */
const firstMode = (): Mode => {
  const m = modeOf(),
    r = currentRole(),
    rail = ROLES[r].rail
  if (location.pathname === '/' && !location.hash) {
    let last: string | null = null
    try {
      last = localStorage.getItem(`mode:${r}`)
    } catch {
      /* none kept */
    }
    const own = (last && rail.includes(last) ? last : rail[0]) as Mode,
      sel = backTo(own)
    history.replaceState(history.state, '', PATH[own] + location.search + (sel ? `#${enc(sel)}` : ''))
    return own
  }
  if (rail.includes(m)) return m
  const other = (Object.keys(ROLES) as Role[]).find((x) => !ROLES[x].pending && ROLES[x].rail.includes(m))
  if (other) setRole(other)
  return m
}
// links from before Ship was named (/exec) still open it, and the address bar says /ship
if (location.pathname.startsWith('/exec'))
  history.replaceState(history.state, '', `/ship${location.pathname.slice(5)}${location.search}${location.hash}`)
// the Desk is gone, and Read and Focus are the phone's (src/mobile): their links open Review, on the PR they named
if (/^\/(read|focus)\b/.test(location.pathname))
  history.replaceState(history.state, '', `/review${location.search}${location.hash}`)
if (location.pathname.startsWith('/desk'))
  history.replaceState(history.state, '', `/review${location.search}${location.hash}`)
const designPath = (v: DesignView) => (v === 'map' ? '/design' : `/design/${v}`)
const PATH: Record<Mode, string> = {
  review: '/review',
  exec: '/ship',
  read: '/read',
  focus: '/focus',
  standup: '/standup',
  running: '/running',
  skills: '/skills',
  plans: '/plans',
  design: '/design',
}

export function App() {
  // each window keeps its own mode: /exec is Exec, everything else Review
  const [mode, setModeState] = useState<Mode>(firstMode)
  const [selected, setSelected] = useState(readHash)
  const [picked, setPicked] = useState<string[]>([])
  const [pickedPrs, setPickedPrs] = useState<string[]>([]) // Review's picks, for a planned batch of reviews
  const [query, setQueryState] = useState(() => param('q') ?? '')
  const setQuery = (q: string) => {
    setQueryState(q)
    setParam('q', q)
  }
  // Refresh and the `r` shortcut: one run at a time each; a failure is said in a toast (the controls are small)
  const poll = useAct((exec: boolean) => api(exec ? '/exec/poll' : '/poll', {}))
  const resume = useAct((id: string) => api(`/prs/${enc(id)}/resume-terminal`, {}))
  // Design's view (its map, its components, its tokens), from the address
  const [designView, setDesignView] = useState<DesignView>(() => designViewOf(location.pathname))
  // the one live connection: what it says lands in the cache (live.ts), and each part of the page reads its own share
  // of it, so a change to one PR draws its row and its page again, not the app
  useStream()
  const me = useMe()
  const [theme, setTheme] = useTheme()
  const role = useRole()
  // another role: its own workspaces, back where you were in them. Before paint: in an effect, one frame showed the
  // new role's rail over the old role's view
  const roleWas = useRef(role)
  useLayoutEffect(() => {
    if (roleWas.current === role) return
    roleWas.current = role
    let last: string | null = null
    try {
      last = localStorage.getItem(`mode:${role}`)
    } catch {}
    const rail = ROLES[role].rail
    setMode((last && rail.includes(last) ? last : rail[0]) as Mode)
  }, [role]) // eslint-disable-line react-hooks/exhaustive-deps
  // first run (nothing configured) shows onboarding; Settings can reopen it later
  // set up before: draw the app at once instead of waiting on /setup (it is checked again right after)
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
    } catch {}
  }, [configured])
  const [setupOpen, setSetupOpen] = useState(false)
  // false when closed, else the tab to open on
  const [settingsOpen, setSettingsOpenState] = useState<SettingsTab | false>(
    () => (param('settings') as SettingsTab) ?? false,
  )
  const setSettingsOpen = (t: SettingsTab | false) => {
    setSettingsOpenState(t)
    setParam('settings', t || null)
  }
  // anything can open Settings at a tab (the Next panel's "Change what's suggested")
  useEffect(() => {
    const f = (e: Event) => setSettingsOpen((e as CustomEvent<SettingsTab>).detail)
    addEventListener('concierge:settings', f)
    return () => removeEventListener('concierge:settings', f)
  }, [])
  const [repos, setRepos] = useState<string[]>([])
  const [visuals, setVisuals] = useState<Visuals>() // where Design is on (Settings → Repositories)
  const [spaces, setSpaces] = useState<Mode[]>(['review', 'exec'])
  const [onPhoneAsDesktop] = useState(() => {
    try {
      return sessionStorage.getItem('desktop') === '1'
    } catch {
      return false
    }
  })
  const views = viewsFor(role, spaces) // this role's views: the rail, ⌘K and the g keys all read it
  const [linearApp, setLinearApp] = useState(false)
  const [missing, setMissing] = useState<string[]>([]) // skills the settings run that this machine lacks
  const [machines, setMachines] = useState(0)
  // opened on this machine's localhost: its own view; through the tailnet link: the whole fleet (scope.ts)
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
        setMissing(s.needed.filter((x: { found: boolean }) => !x.found).map((x: { name: string }) => x.name))
      },
      () => setConfigured(true),
    )
  }, [configured, setupOpen, settingsOpen])
  // Linear links open in the desktop app: linear://<same path>. One listener covers every link on the page.
  useEffect(() => {
    if (!linearApp) return
    const open = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest?.('a[href^="https://linear.app/"]') as HTMLAnchorElement | null
      if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return // modified clicks keep the browser
      e.preventDefault()
      location.href = a.href.replace(/^https:\/\/linear\.app\//, 'linear://')
    }
    addEventListener('click', open, true)
    return () => removeEventListener('click', open, true)
  }, [linearApp])

  // toasts (toast.ts): errors and what happened elsewhere; a click's own result shows on its control

  const away = useAway() // this machine's view: repositories not on it, whose PRs and tickets aren't listed or opened here
  const held = useHeld() // repositories no machine can work on now, and why
  // what the frame itself shows of the lists: a few counts and names, so it is drawn again only when one of them moves
  const shell = useLists((prs, exec) => shellOf(prs, exec, away, mode, selected))
  const select = (id?: string) => {
    if (id === selected) return
    // switching items: at once, in the frame of the click. A crossfade (a view transition on the detail pane) waited
    // a frame for its snapshot and then held the new page under a ~300ms fade; the row lit before the page did
    setSelected(id)
    // the query (tabs, view, focus…) stays; a tour step belongs to the PR it was on
    const u = new URL(location.href)
    u.searchParams.delete('step')
    u.hash = id ? enc(id) : ''
    history.replaceState(null, '', u)
  }
  useEffect(() => {
    const f = () => {
      setTab(undefined)
      setSelected(readHash())
    }
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])

  // the place is kept as it changes, whichever way you leave (the rail, a link to a PR or ticket, Back), not only
  // from the rail: going back finds the item you last had open, not an older one
  const codebaseNow = mode === 'review' && selected?.startsWith('codebase:')
  useEffect(() => {
    keepPlace(codebaseNow ? 'codebase' : mode, { selected, query })
  }, [mode, codebaseNow, selected, query])
  const setMode = (m: Mode, view?: DesignView) => {
    try {
      localStorage.setItem(`mode:${role}`, m)
    } catch {}
    // Design's views share its place (the project open), each its own address
    if (m === 'design' && view && view !== designView) {
      setDesignView(view)
      if (m === mode) {
        history.pushState(null, '', designPath(view) + location.search + location.hash)
        return
      }
    }
    if (m === mode && !codebaseRepo) return
    const back = placeOf(m),
      sel = backTo(m)
    history.pushState(
      null,
      '',
      (m === 'design' ? designPath(view ?? designView) : PATH[m]) + location.search + (sel ? `#${enc(sel)}` : ''),
    )
    // at once, in one render: the view, its item and its filter together. A crossfade (a view transition) held the
    // old view on screen while the new one drew; the new view has its own entrance (below)
    setModeState(m)
    setSelected(sel)
    setQuery(back.query ?? '')
  }
  useEffect(() => {
    const f = () => {
      setModeState(modeOf())
      setDesignView(designViewOf(location.pathname))
      setSelected(readHash())
    }
    addEventListener('popstate', f)
    return () => removeEventListener('popstate', f)
  }, [])

  // exec mode: the selected ticket and the feed of its latest run
  const ticket = shell.ticket // its feed: its whole timeline, every run a chapter
  // the last pages opened, kept alive hidden (Activity, below): back on one, it is there as you left it (ponytail: 4).
  // The one just opened is among them in the same render (it was a render later: a frame with nothing in the pane)
  const [recentT, setRecentT] = useState<string[]>([])
  useEffect(() => {
    if (ticket) setRecentT((r) => [ticket, ...r.filter((x) => x !== ticket)].slice(0, 4))
  }, [ticket])
  const recentTickets = ticket && !recentT.includes(ticket) ? [ticket, ...recentT].slice(0, 4) : recentT
  // the focus: which application you are working on, shared by every workspace (Review, Ship, Codebase); per browser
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
  const focusRepos = [...new Set([...repos, ...shell.ticketRepos])]
  // Design shows where it is on: arriving on a workspace where it is off moves to one where it is on, leaving goes back
  // (modes.ts). Before paint, so the view never draws in the workspace it is leaving
  const shownIn = useRef<Mode>(undefined)
  useLayoutEffect(() => {
    if (!visuals) return // known once /setup answers
    const cameFrom = shownIn.current
    shownIn.current = mode
    let kept: DesignFrom | undefined
    try {
      const k = JSON.parse(localStorage.getItem('design-from') ?? 'null')
      if (typeof k?.picked === 'string') kept = k
    } catch {
      /* none kept */
    }
    const next = workspaceFor(mode, cameFrom, focus, repos, visuals, kept)
    try {
      if (next.from) localStorage.setItem('design-from', JSON.stringify(next.from))
      else localStorage.removeItem('design-from')
    } catch {
      /* private window */
    }
    if (next.focus !== focus) setFocus(next.focus)
  }, [mode, visuals]) // eslint-disable-line react-hooks/exhaustive-deps
  // in Design the picker offers the workspaces it is on in (and the one you are in)
  const pickable =
    mode === 'design' && focusRepos.some((r) => designOn(visuals, r))
      ? focusRepos.filter((r) => designOn(visuals, r) || r === focus)
      : focusRepos
  knowApps(focusRepos) // each app its own colour in the lists
  const execWaiting = shell.execWaiting // dimmed or set aside: not now
  const runPicked = (stacks?: string[][], note?: string, prep?: Prep, mode?: 'one-pr') =>
    startRun<{ stacks: string[][]; prep?: Prep; merge?: boolean }>({ ids: picked, stacks, note, prep, mode }).then(
      (r: { stacks: string[][]; prep?: Prep; merge?: boolean }) => {
        toast(
          mode
            ? `One agent works ${picked.length} together into one PR${r.merge ? ', merged once checks pass' : ''}`
            : r.prep
              ? `A short prep for ${r.prep.ids.join(', ')} first, then all ${picked.length} at once`
              : picked.length > 1
                ? `Running all ${picked.length} at once: ${r.stacks.map((s) => s.join(' → ')).join('  ·  ')}`
                : `Running ${picked[0]}`,
        )
        select(picked[0])
        setPicked([])
      },
      (e: Error) => toast(e.message, 'error'),
    )

  const [pickedTab, setTabState] = useState<Tab | undefined>(() => {
    const l = param('list')
    return l === 'review' || l === 'mine' ? l : undefined
  }) // a link with another value falls back, it never breaks the page
  const setTab = (t?: Tab) => {
    setTabState(t)
    setParam('list', t)
  }
  const pr = shell.pr
  const [recentP, setRecentP] = useState<string[]>([])
  useEffect(() => {
    if (pr) setRecentP((r) => [pr.id, ...r.filter((x) => x !== pr.id)].slice(0, 4))
  }, [pr?.id])
  const recentPrs = pr && !recentP.includes(pr.id) ? [pr.id, ...recentP].slice(0, 4) : recentP
  // "codebase:owner/repo" selects the codebase view instead of a PR
  const codebaseRepo =
    mode === 'review' && selected?.startsWith('codebase:') ? selected.slice('codebase:'.length) : undefined
  // "stack:<any of its PRs>" selects the stack itself: found from that PR as the stack is now, so a link survives restacking
  const stack = shell.stack
  const stackPage = stack && (
    <Detail key={stack.key}>
      <StackLive selected={selected!} onSelect={(id) => goPr(id)} onTicket={(id) => goTicket(id)} />
    </Detail>
  )
  // a link straight to a PR, a stack or a ticket, while the list it is found in is still being read: its page is on
  // its way, so its skeleton shows, not Today (which flashed first and was then replaced)
  const opening =
    !!selected &&
    !codebaseRepo &&
    (mode === 'review'
      ? !shell.prs
      : mode === 'exec'
        ? !shell.exec || (shell.exec.configured && !shell.exec.at)
        : false)
  const detailOpen = !!pr || !!codebaseRepo || !!ticket || !!stack || opening
  // the list follows the open PR (link, notification, hash) until you pick a tab yourself
  const tab = pickedTab ?? pr?.tab ?? stack?.tab ?? 'review'
  const needsYou = shell.needsYou
  // the desk: one unit (a stack, a ticket with its PRs, a lone PR) at a time, under the same focus
  const newer = useNewVersion()
  // once per build: say what you're on now, so you know an update reached you
  useEffect(() => {
    try {
      const was = localStorage.getItem('deck-version')
      if (was && was !== VERSION && VERSION !== 'dev') toast(`Updated to ${label(VERSION)}`)
      localStorage.setItem('deck-version', VERSION)
    } catch {
      /* no storage: nothing to compare */
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useDeskTime() // a topic put off, a focus block started or over
  // explanations on PRs waiting on you: what Read's badge counts
  useEffect(() => {
    if ((mode === 'review' || mode === 'exec') && !spaces.includes(mode)) setMode(spaces[0])
  }, [spaces.join()]) // eslint-disable-line react-hooks/exhaustive-deps
  // re-themes the whole page, dialogs and popovers too: each workspace has its accent hue (index.css)
  useEffect(() => {
    document.documentElement.dataset.mode = codebaseRepo ? 'codebase' : mode
  }, [mode, codebaseRepo])
  useEffect(() => {
    const n = mode === 'exec' ? execWaiting : needsYou
    document.title = `${n ? `(${n}) ` : ''}${codebaseRepo ? 'Codebase' : viewLabel(mode, designView)} · Concierge`
  }, [needsYou, execWaiting, mode, designView, codebaseRepo])

  // g then r / e / s / c: to a view; g then h: the open PR on GitHub
  const chord = useRef(0)
  // bound once for the page's life (it was taken off and put back on every render); it reads the page, and the lists,
  // as they are when the key is pressed
  const onKey = useStable((e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (document.querySelector('dialog[open]')) return // a modal is up: Esc closes it, list keys wait
    if (isTyping(e)) {
      if (e.key === 'Escape') (e.target as HTMLElement).blur()
      return
    }
    // the list keys belong to the views that have a list: elsewhere they would open a PR behind the view
    const listed = (mode === 'review' && !codebaseRepo) || mode === 'exec'
    const down = e.key === 'j' || e.key === 'ArrowDown',
      up = e.key === 'k' || e.key === 'ArrowUp'
    const ids = listed && (down || up) ? listedIds({ mode, away, selected, focus, query, tab }) : []
    const i = ids.indexOf(selected ?? '')
    const filter = document.querySelector<HTMLInputElement>('input[data-filter]')
    const open = pr && livePrs()?.find((p) => p.id === pr.id) // the open PR as it is now
    if (ids.length && down) select(ids[Math.min(i + 1, ids.length - 1)])
    else if (ids.length && up) select(ids[Math.max(i - 1, 0)])
    else if (e.key === '/' && filter) filter.focus()
    else if (open && e.key === 'o') {
      const u = critUrl(open)
      if (u) window.open(u, '_blank')
    } else if (
      chord.current &&
      Date.now() - chord.current < 900 &&
      (e.key === 'h' || e.key === 'c' || views.some((v) => v.chord === e.key))
    ) {
      // g then a view's key: only the views this role has (views.ts), so the rail always shows where you are
      chord.current = 0
      const to = views.find((v) => v.chord === e.key)
      if (e.key === 'h') {
        if (open?.url) window.open(open.url, '_blank')
      } else if (e.key === 'c') {
        if (role === 'developer') goCodebase()
      } else if (to) setMode(to.mode, to.design)
    } else if (e.key === 'g') chord.current = Date.now()
    else if (open?.job && e.key === 'r') void resume.elsewhere(toast, 'Opened the session in Terminal')(open.id)
    else if (e.key === 'Escape' && !document.querySelector(':popover-open')) select(undefined)
    else return
    e.preventDefault()
  })
  useEffect(() => {
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [onKey])

  const refresh = () => void poll.elsewhere(toast)(false)

  // the gear opens Settings where you last were in it; the first time, on How it works
  const openSettings = () => {
    let last: string | null = null
    try {
      last = localStorage.getItem('settings:last')
    } catch {
      /* none kept */
    }
    setSettingsOpen((last as SettingsTab) || 'overview')
  }
  const goCodebase = (repo = (focus && repos.includes(focus) ? focus : undefined) ?? codebaseRepo ?? repos[0]) => {
    if (mode !== 'review') {
      history.pushState(null, '', '/' + location.search)
      setModeState('review')
    }
    setSelected(`codebase:${repo}`)
    history.replaceState(null, '', `#${enc(`codebase:${repo}`)}`)
  }
  const goTicket = (id: string) => {
    history.pushState(null, '', `/ship${location.search}#${enc(id)}`)
    setModeState('exec')
    setSelected(id)
  }
  const goPr = (id: string) => {
    history.pushState(null, '', `/${location.search}#${enc(id)}`)
    setModeState('review')
    setSelected(id)
  }
  // the agent in the browser (Gemini in Chrome) can use Concierge: its tools read the lists as they are when called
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
  const waitingBadge = (n: number) =>
    n > 0 && (
      <span className="flex items-center gap-1.5 rounded-full bg-wait/10 px-2.5 py-1 text-meta font-semibold text-wait-text ring-1 ring-wait/20">
        <span className="size-1.5 rounded-full bg-wait" />
        {n} waiting on you
      </span>
    )
  const refreshBtn = (
    <Btn
      variant="bare"
      why="none"
      icon={RefreshCw}
      label={mode === 'exec' ? 'Refresh from Linear' : 'Refresh from GitHub'}
      act={poll}
      onClick={() => void poll.elsewhere(toast)(mode === 'exec')}
      iconClass={poll.pending ? '' : 'transition-transform duration-500 group-hover:rotate-90'}
      className="group rounded-chip p-1 transition-colors hover:bg-hover hover:text-fg-1"
    />
  )

  // the two workspaces: Review reads and judges (list + detail), Exec ships (board + console)
  // what the focus picker counts: the current workspace's work in each application
  // which application the open item is in: switching to another one closes it, so the new one's list (empty or not) is what shows
  // (Design's too: a blueprint is `repo:<repo>`, a ticket `ticket:<id>`)
  const repoOfSelected = () =>
    selected?.startsWith('codebase:')
      ? selected.slice(9)
      : selected?.startsWith('repo:')
        ? selected.slice(5)
        : shell.selRepo
  // what HeldBanner says: in the workspaces that show an application's work, the open item's application, else the
  // focused one, else every one held (a repository away from this machine has its own page instead)
  const heldInView = (): [string, string][] => {
    if (!['review', 'exec', 'focus', 'read'].includes(mode)) return []
    const r = repoOfSelected() ?? focus
    const list = r ? (held[r] ? [r] : []) : Object.keys(held)
    return list.filter((x) => !away.has(x) && (!focusRepos.length || focusRepos.includes(x))).map((x) => [x, held[x]])
  }
  // the rail's pill sits behind the active workspace (its icon and its name), and glides to the next one on a switch;
  // measured again whenever the rail's contents move (the focus picker loading, a badge, a resize)
  const railRef = useRef<HTMLElement>(null),
    pillRef = useRef<HTMLSpanElement>(null)
  // the sidebar: icons only, or wide with names (kept per browser); either way the role, then the application, then
  // the role's workspaces
  // the rail: icons only, or open with the modes, the application and the workspaces by name (its toggle sits at the
  // top, beside the mode); kept per browser
  const [wide, setWideState] = useState(() => {
    try {
      return localStorage.getItem('rail-wide') === '1'
    } catch {
      return false
    }
  })
  // wide enough for the list and the open thread side by side (lg): where the toasts stand depends on it
  const [roomy, setRoomy] = useState(() => matchMedia('(min-width: 1024px)').matches)
  useEffect(() => {
    const m = matchMedia('(min-width: 1024px)'),
      f = () => setRoomy(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  const setWide = (w: boolean) => {
    setWideState(w)
    try {
      localStorage.setItem('rail-wide', w ? '1' : '0')
    } catch {}
  }
  const W = (narrow: string, w: string) => (wide ? w : narrow)
  const Head = ({ children }: { children: string }) =>
    wide ? <span className="hidden px-2.5 pb-0.5 pt-2 label text-fg-4 md:block">{children}</span> : null
  const [pill, setPill] = useState<{ top: number; height: number }>()
  const measurePill = () => {
    // layout pixels (offsetTop), not the screen's: the page is scaled with CSS zoom, which getBoundingClientRect includes
    const on = railRef.current?.querySelector<HTMLElement>('[data-rail="on"]')
    const next = on && on.offsetParent === railRef.current ? { top: on.offsetTop, height: on.offsetHeight } : undefined
    setPill((p) => (p?.top === next?.top && p?.height === next?.height ? p : next))
  }
  useLayoutEffect(measurePill)
  useEffect(() => {
    const t = setTimeout(measurePill, 320)
    return () => clearTimeout(t)
  }, [wide]) // after the width settles
  useEffect(() => {
    if (!railRef.current) return
    const o = new ResizeObserver(measurePill)
    o.observe(railRef.current)
    for (const c of railRef.current.children) o.observe(c)
    return () => o.disconnect()
  }, [])
  const rail = (
    // on a phone: a tab bar along the bottom, clear of the home bar; from md up the rail on the left
    <nav
      ref={railRef}
      aria-label="Views"
      style={{ viewTransitionName: 'rail' }}
      className={`fixed inset-x-0 bottom-0 z-40 flex h-[calc(58px+env(safe-area-inset-bottom))] items-stretch justify-around border-t border-line bg-surface-2/90 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:relative md:h-auto md:shrink-0 md:flex-col md:justify-start md:gap-1 md:overflow-y-auto md:border-r md:border-t-0 md:bg-bg-rail md:py-3 md:backdrop-blur-none md:transition-[width] md:duration-300 md:ease-[var(--ease-snappy)] ${W('md:w-[60px] md:items-center md:px-0', 'md:w-[232px] md:items-stretch md:px-2')}`}
    >
      {/* the role heads the rail: the workspaces below are that role's own */}
      <span className="hidden md:contents">
        <RoleSwitch wide={wide} onJoin={() => setSettingsOpen('roles')} />
        <span className={`my-1.5 hidden h-px bg-line md:block ${W('w-10', 'mx-2')}`} />
      </span>
      {/* then the focus (which application); the workspaces below are what you do in it */}
      {focusRepos.length > 1 && (
        <span className="hidden md:contents">
          <Head>Repositories</Head>
          <RepoPickerLive
            wide={wide}
            value={focus}
            repos={pickable}
            mode={mode}
            selected={selected}
            onChange={(r) => {
              setFocus(r)
              if (codebaseRepo && r) select(`codebase:${r}`)
              else if (r && selected && repoOfSelected() !== r) select(undefined)
            }}
          />
          <span className={`my-2 hidden h-px bg-line md:block ${W('w-10', 'mx-2')}`} />
        </span>
      )}
      <Head>Views</Head>
      {/* the role's views (views.ts); one accent pill slides to the active one (railPill) */}
      {/* (each role's views are its own buttons: a view two roles share, at a different place in each, is drawn there
          for the new role, not carried across from where it was) */}
      <span
        ref={pillRef}
        aria-hidden
        className={`pointer-events-none absolute hidden sel rounded-ctl ${W('left-1/2 w-10 -translate-x-1/2', 'inset-x-2')} transition-[top,height,opacity] duration-300 ease-[var(--ease-spring)] md:block`}
        style={{ top: pill?.top, height: pill?.height, opacity: pill ? 1 : 0 }}
      />
      {views
        .map((v) => ({
          m: v.mode,
          Icon: v.icon,
          label: v.label,
          hint: v.hint,
          view: v.design,
          chord: v.chord,
          n: v.mode === 'review' ? needsYou : v.mode === 'exec' ? execWaiting : 0,
        }))
        .map(({ m, Icon, label, n, hint, view, chord }) => {
          const on = mode === m && !(m === 'review' && codebaseRepo) && (!view || view === designView)
          return (
            <button
              key={`${role}:${view ? `design:${view}` : m}`}
              data-rail={on ? 'on' : undefined}
              onClick={() => {
                setMode(m, view)
                if (m === 'review' && codebaseRepo) select(undefined)
              }}
              title={`${label} · ${hint}${chord ? ` (g ${chord})` : ''}`}
              aria-current={on}
              className={`group relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-ctl py-1 transition-[background-color,scale] duration-150 md:flex-none md:py-0 ${W('md:size-10', 'md:h-9 md:w-full md:flex-row md:justify-start md:gap-2.5 md:px-1')} ${on ? '' : 'md:hover:bg-hover'}`}
            >
              <span
                data-rail-icon
                className={`relative flex size-8 items-center justify-center transition-colors duration-150 ${on ? 'text-accent-text' : 'text-fg-3 group-hover:text-fg-1'}`}
              >
                <Icon className="size-[18px]" />
                {n > 0 && !wide && (
                  <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-wait px-1 text-center text-micro font-semibold tabular-nums leading-4 text-white ring-2 ring-[var(--bg-rail)]">
                    {n}
                  </span>
                )}
              </span>
              {/* named on a phone's tab bar; on the rail the icon alone, its name in the tooltip (the landing page's rail) */}
              <span
                className={`text-micro font-medium transition-colors duration-150 ${W('md:sr-only', 'md:flex-1 md:text-left md:text-small')} ${on ? 'text-accent-text' : 'text-fg-3 group-hover:text-fg-1'}`}
              >
                {label}
              </span>
              {n > 0 && wide && (
                <span className="hidden rounded-full bg-wait px-1.5 text-micro font-semibold tabular-nums leading-4 text-white md:inline">
                  {n}
                </span>
              )}
            </button>
          )
        })}
      {repos.length > 0 && role === 'developer' && (
        <span className="hidden md:contents">
          <button
            data-rail={codebaseRepo ? 'on' : undefined}
            onClick={() => goCodebase()}
            title="Codebase map (g c)"
            aria-current={!!codebaseRepo}
            className={`group relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-ctl py-1 transition-[background-color,scale] duration-150 md:flex-none md:py-0 ${W('md:size-10', 'md:h-9 md:w-full md:flex-row md:justify-start md:gap-2.5 md:px-1')} ${codebaseRepo ? '' : 'md:hover:bg-hover'}`}
          >
            <span
              data-rail-icon
              className={`flex size-8 items-center justify-center transition-colors duration-150 ${codebaseRepo ? 'text-accent-text' : 'text-fg-3 group-hover:text-fg-1'}`}
            >
              <MapIcon className="size-[18px]" />
            </span>
            <span
              className={`text-micro font-medium transition-colors duration-150 ${W('md:sr-only', 'md:text-small')} ${codebaseRepo ? 'text-accent-text' : 'text-fg-3 group-hover:text-fg-1'}`}
            >
              Codebase
            </span>
          </button>
        </span>
      )}
      <span className="hidden md:block md:flex-1" />
      {/* the foot stays in view when the window is too short for every view above it: those scroll, it does not */}
      <span
        className={`contents md:sticky md:bottom-0 md:-mb-3 md:flex md:shrink-0 md:flex-col md:gap-1 md:bg-bg-rail md:pb-3 ${W('md:items-center', 'md:items-stretch')}`}
      >
        {/* the foot: every tool in one group, one size each (the machine's load, the theme, Settings, and
          the rail's own toggle last); then you. On a phone the ribbon has the load and Settings the theme */}
        <span
          className={`hidden md:flex md:items-center md:gap-0.5 ${W('md:flex-col', 'md:flex-row md:px-0.5')} [&>button]:flex [&>button]:size-9 [&>button]:shrink-0 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-ctl [&>button]:p-0`}
        >
          <Load
            toast={toast}
            onOpen={(t) => (t.kind === 'pr' ? goPr(t.id) : t.kind === 'ticket' ? goTicket(t.id) : goCodebase(t.id))}
          />
          <ThemeButton theme={theme} onTheme={setTheme} />
          <button
            onClick={openSettings}
            title="Settings"
            aria-label="Settings"
            className="group text-fg-3 transition-colors hov hover:text-fg-1"
          >
            <Settings2 className="size-4 transition-transform duration-500 group-hover:rotate-90" />
          </button>
          <button
            onClick={() => setWide(!wide)}
            title={wide ? 'Close the sidebar: icons only' : 'Open the sidebar: roles and views by name'}
            aria-label={wide ? 'Close the sidebar' : 'Open the sidebar'}
            className={`text-fg-4 transition-colors hov hover:text-fg-1 ${W('', 'md:ml-auto')}`}
          >
            {wide ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
          </button>
        </span>
        {/* Settings on a phone's tab bar */}
        <button
          onClick={openSettings}
          aria-label="Settings"
          className="flex flex-1 items-center justify-center rounded-ctl p-2 text-fg-3 md:hidden"
        >
          <Settings2 className="size-4" />
        </button>
        {me && (
          <a
            href={`https://github.com/${me.login}`}
            target="_blank"
            rel="noreferrer"
            title={`${me.name ?? me.login} · Concierge ${label(VERSION)}${sha(VERSION) ? ` (commit ${sha(VERSION)})` : ''}`}
            className={`mt-1 hidden items-center gap-2.5 rounded-ctl border-t border-line pt-2.5 md:flex ${W('justify-center', 'mx-0.5 px-1.5')}`}
          >
            <Avatar src={me.avatar} className="size-7 shrink-0" />
            {wide && (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-small font-medium text-fg-1">{me.name ?? me.login}</span>
                <span className="block font-mono text-micro tabular-nums text-fg-4">Concierge {label(VERSION)}</span>
              </span>
            )}
          </a>
        )}
        {!me && (
          <span
            title={`This tab runs Concierge ${label(VERSION)}${sha(VERSION) ? ` (commit ${sha(VERSION)})` : ''}`}
            className={`hidden pb-1 pt-1 font-mono text-micro tabular-nums text-fg-4 md:block ${W('text-center', 'md:px-2.5')}`}
          >
            {wide ? `Concierge ${label(VERSION)}` : label(VERSION)}
          </span>
        )}
      </span>
    </nav>
  )

  const reviewFrame = (
    <div className="relative flex min-h-0 flex-1">
      {/* the Codebase column picks a repository: with one or none there is nothing to pick */}
      {(!codebaseRepo || repos.length > 1) && (
        <aside className={`${LIST_COL} ${detailOpen ? 'hidden' : 'flex'}`}>
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-4 pb-1 pt-4">
            <a
              href="#"
              onClick={(e) => {
                e.preventDefault()
                select(undefined)
              }}
              className="text-title font-semibold tracking-tight"
            >
              {codebaseRepo ? 'Codebase' : 'Review'}
            </a>
            {!codebaseRepo && waitingBadge(needsYou)}
          </div>
          <div className="min-h-0 flex-1">
            {/* in Codebase the left column picks the repository; elsewhere it is the PR list */}
            {codebaseRepo ? (
              <RepoListLive
                selected={codebaseRepo}
                onSelect={(r) => {
                  setFocus(r)
                  select(`codebase:${r}`)
                }}
              />
            ) : (
              <ReviewList
                focus={focus}
                selected={selected}
                onSelect={select}
                query={query}
                onQuery={setQuery}
                tab={tab}
                onTab={setTab}
                picked={pickedPrs}
                onPick={setPickedPrs}
                toast={toast}
              />
            )}
          </div>
        </aside>
      )}
      <main data-detail className={`min-w-0 flex-1 overflow-hidden lg:block ${detailOpen ? 'block' : 'hidden'}`}>
        {codebaseRepo ? (
          <div key="codebase" className="h-full animate-[detail-in_180ms_var(--ease-snappy)]">
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center">
                  <Spinner size="lg" className="text-fg-3" />
                </div>
              }
            >
              <CodebaseLive repo={codebaseRepo} repos={repos} onRepo={(r) => select(`codebase:${r}`)} toast={toast} />
            </Suspense>
          </div>
        ) : stackPage ? (
          stackPage
        ) : pr ? null : opening ? (
          <ThreadSkeleton />
        ) : (
          <TodayLive
            missing={missing}
            onSkills={() => setSettingsOpen('skills')}
            me={me?.name ?? me?.login}
            selected={selected}
            focus={focus}
            onPr={select}
            onTicket={goTicket}
          />
        )}
        {/* the last PRs opened stay alive, hidden (Activity): back on one, it is there at once, as you left it */}
        {recentPrs.map((id) => (
          <Activity key={id} mode={!codebaseRepo && !stackPage && id === pr?.id ? 'visible' : 'hidden'}>
            <Detail>
              <PrPageLive
                id={id}
                selected={selected}
                onBack={() => select(undefined)}
                toast={toast}
                onSelect={select}
                onOpenLinked={(l) => (l.kind === 'ticket' ? goTicket(l.id) : select(l.id))}
                refreshing={poll.pending}
                onSync={refresh}
              />
            </Detail>
          </Activity>
        ))}
      </main>
    </div>
  )

  // Exec has Review's shape: tickets on the left, the open one on the right; the accent and the work differ
  const execFrame = (
    <div className="relative flex min-h-0 flex-1">
      <aside className={`${LIST_COL} ${ticket || opening ? 'hidden' : 'flex'}`}>
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-4 pb-1 pt-4">
          <a
            href="/ship"
            onClick={(e) => {
              e.preventDefault()
              select(undefined)
            }}
            className="text-title font-semibold tracking-tight"
          >
            Ship
          </a>
          {waitingBadge(execWaiting)}
        </div>
        <div className="min-h-0 flex-1">
          {shell.exec && !shell.exec.configured ? (
            <ExecSetupHint onOpen={() => setSettingsOpen('exec')} hasKey={shell.exec.hasKey} />
          ) : shell.exec?.at ? (
            <ShipList
              focus={focus}
              selected={selected}
              onSelect={select}
              picked={picked}
              onPick={setPicked}
              onRun={runPicked}
              query={query}
              onQuery={setQuery}
              toast={toast}
              waiting={execWaiting}
              onAllApps={() => setFocus(undefined)}
            />
          ) : (
            <ListSkeleton />
          )}
        </div>
      </aside>
      <main
        data-detail
        className={`@container min-w-0 flex-1 overflow-hidden lg:block ${ticket || stack || opening ? 'block' : 'hidden'}`}
      >
        {stackPage ? (
          stackPage
        ) : ticket ? null : opening ? (
          <ThreadSkeleton />
        ) : (
          <ExecHomeLive
            repo={focus}
            selected={selected}
            onTicket={select}
            onPr={goPr}
            onMap={focus && repos.includes(focus) ? () => goCodebase(focus) : undefined}
          />
        )}
        {recentTickets.map((id) => (
          <Activity key={id} mode={!stackPage && id === ticket ? 'visible' : 'hidden'}>
            <Detail>
              <TicketPageLive
                id={id}
                selected={selected}
                onSelect={select}
                onBack={() => select(undefined)}
                toast={toast}
                onOpenLinked={(l) => (l.kind === 'pr' ? goPr(l.id) : select(l.id))}
              />
            </Detail>
          </Activity>
        ))}
      </main>
    </div>
  )

  // after every hook: a hook below an early return changes their count between renders and crashes the page
  // until the setup is known: the page's background, not the app, so a first run never flashes the app before its onboarding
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

  return (
    // on a phone the page stops above the tab bar and below the notch
    <div className="grain flex h-[calc(100dvh/var(--z))] bg-bg-app pb-[calc(58px+env(safe-area-inset-bottom))] pt-[env(safe-area-inset-top)] text-fg-1 antialiased md:pb-0">
      {rail}
      <ReadAhead mode={mode} selected={selected} focus={focus} query={query} tab={tab} />
      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* soft glow in the workspace's accent */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(60%_100%_at_50%_0%,color-mix(in_oklch,var(--color-violet-500)_9%,transparent),transparent)]" />
        {newer !== undefined && (
          <button
            onClick={() => location.reload()}
            className="relative z-20 flex items-center gap-2.5 border-b border-accent/20 bg-accent/10 px-4 py-2 text-left text-body text-accent-text transition-colors hover:bg-accent/15"
          >
            <RefreshCw className="size-4 shrink-0" />
            {newer ? `${label(newer)} is live` : 'A newer version is live'}: this tab still runs {label(VERSION)}.
            <span className="ml-auto font-semibold">Reload</span>
          </button>
        )}
        {/* no machine can work on what is in view: the open item's application, else the focused one, else every one held */}
        <HeldBanner held={heldInView()} />
        <BudgetBanner onAdjust={() => setSettingsOpen('limits')} />
        {/* one view at a time, drawn afresh on a switch (its entrance a short fade-in, never the old view fading out
            over it); Review and Ship share a shape, so without the key one was patched into the other */}
        {/* the desktop app asked for on a phone (the phone app's menu): the way back to the phone's own */}
        {onPhoneAsDesktop && (
          <button
            onClick={() => {
              try {
                sessionStorage.removeItem('desktop')
              } catch {
                /* private window */
              }
              location.assign('/')
            }}
            className="shrink-0 border-b border-line bg-accent-soft px-4 py-2 text-left text-small font-medium text-accent-text md:hidden"
          >
            This is the desktop view. Back to the phone app
          </button>
        )}
        <div
          key={mode}
          className="relative flex min-h-0 min-w-0 flex-1 flex-col animate-[fade-in_160ms_var(--ease-out)]"
        >
          <Caught key={mode} what={viewLabel(mode, designView)}>
            <Suspense fallback={<Waiting />}>
              {focus && away.has(focus) && ['review', 'exec', 'focus', 'read'].includes(mode) ? (
                <AwayRepo repo={focus} onAllApps={() => setFocus(undefined)} />
              ) : mode === 'exec' ? (
                execFrame
              ) : mode === 'standup' ? (
                <Settled fill>
                  <StandupLive onOpenTicket={goTicket} toast={toast} selected={selected} />
                </Settled>
              ) : mode === 'running' ? (
                <Settled fill>
                  <Running onOpenPr={goPr} onOpenTicket={goTicket} toast={toast} />
                </Settled>
              ) : mode === 'skills' ? (
                <SkillsWorkspace toast={toast} />
              ) : mode === 'plans' ? (
                <PlansWorkspace toast={toast} />
              ) : mode === 'design' ? (
                <DesignLive view={designView} selected={selected} onSelect={select} focus={focus} toast={toast} />
              ) : (
                reviewFrame
              )}
            </Suspense>
          </Caught>
        </div>
        {/* the status bar: which machine, the sync, the account and spend, the load, what happened, auto; each opens upward */}
        {/* narrow, what doesn't fit slides sideways instead of being cut off */}
        <footer className="relative z-30 flex h-7 shrink-0 items-center gap-1 overflow-hidden whitespace-nowrap border-t border-line bg-bg-rail px-2 text-meta text-fg-3 max-md:overflow-x-auto max-md:[scrollbar-width:none]">
          {/* nothing here moves when something beside it changes its words: a part whose width changes sits where it
              grows into the empty middle (the sync's words, the alerts), or in a slot of its own width (the update chip,
              whose words go from none to "Waiting for agents…"). Before, the sync's words pushed the refresh button
              along, and the update chip pushed the spend, the load and the alerts */}
          <Machine me={me} />
          <ScopeSwitch />
          {refreshBtn}
          <SyncState mode={mode} />
          <span className="flex-1" />
          {/* a system alert (GitHub sync, memory, the Claude login) is about Concierge itself: nothing to open */}
          {/* in a focus block the alerts wait, faded, until it ends */}
          <span className={focusBlock() ? 'pointer-events-none opacity-30' : 'contents'}>
            <AlertsLive onOpen={openAlert} />
          </span>
          {/* its place is kept until the figures are in (the width of the bare amount), so nothing beside it is pushed */}
          <SpendLive onOpen={() => setSettingsOpen('usage')} />
          {/* the machine's load needs the width: below 1280 it is one click away in the rail's gauge */}
          <span className="hidden xl:contents">
            <LoadRibbon />
          </span>
          <span className="flex w-44 shrink-0 justify-end max-md:w-auto">
            <UpdateChip onOpen={() => setSettingsOpen('machines')} />
          </span>
        </footer>
      </div>

      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsLive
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
      <PaletteLive
        selected={selected}
        onPr={goPr}
        onTicket={goTicket}
        keys={shortcuts(views, role === 'developer' && repos.length > 0)}
        commands={[
          ...views.map((v) => ({
            id: v.key,
            label: `Go to ${v.label}`,
            hint: v.hint,
            run: () => setMode(v.mode, v.design),
          })),
          ...(role === 'developer'
            ? repos.map((r) => ({ id: `map:${r}`, label: `Codebase map: ${r}`, run: () => goCodebase(r) }))
            : []),
          {
            id: 'today',
            label: 'Today',
            hint: 'what waits on you',
            run: () => {
              goPr('')
              select(undefined)
            },
          },
          { id: 'sync', label: SAY.refresh, hint: 'GitHub and Linear', run: refresh },
          {
            id: 'load',
            label: 'What is running',
            hint: 'agents, crit servers',
            run: () => document.getElementById('load')?.showPopover(),
          },
          { id: 'settings', label: 'Settings', run: openSettings },
          {
            id: 'theme',
            label: `Switch to ${document.documentElement.classList.contains('dark') ? 'light' : 'dark'} theme`,
            run: () => setTheme(document.documentElement.classList.contains('dark') ? 'light' : 'dark'),
          },
        ]}
      />
      {/* where a toast covers nothing you act on: bottom-right it sat on the next step's dock, the one place a click
          was just made. Wide, it stands in the list's column, clear of the rail and above the status bar (the open
          thread's box and dock are right of it); narrower, where the thread takes the whole width, over the title */}
      {roomy ? (
        <Toaster
          position="bottom-left"
          offset={{ bottom: 40, left: (wide ? 232 : 60) + 12 }}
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

/** The status bar's spend: the account in use and today's spend; the full meter opens above it. */
export function SpendChip({ health, onOpen }: { health: Health; onOpen: () => void }) {
  const cap = health.settings?.dailyBudgetUsd ?? null,
    today = health.spentToday
  const tone =
    cap != null && today >= cap ? 'text-fail-text' : cap != null && today >= cap * 0.75 ? 'text-wait-text' : 'text-fg-2'
  return (
    <>
      <button
        popoverTarget="spend"
        style={{ anchorName: '--spend' } as CSSProperties}
        title={
          health.now?.standingInFor
            ? `${health.now.label} takes new work in place of ${health.now.standingInFor}${health.now.why ? `: ${health.now.why}` : ''}`
            : 'AI spend and the account in use'
        }
        className="inline-flex items-center gap-1 rounded-chip px-1.5 leading-[18px] text-fg-3 transition-colors duration-150 hov hover:text-fg-1"
      >
        {health.now && (
          <span className={`hidden max-w-52 truncate sm:inline ${health.now.standingInFor ? 'text-wait-text' : ''}`}>
            {health.now.label}
            {health.now.standingInFor ? ` for ${health.now.standingInFor}` : ''} ·
          </span>
        )}
        <span className={`tabular-nums ${tone}`}>${today.toFixed(2)}</span>
        <span className="text-fg-4">today</span>
      </button>
      <div
        id="spend"
        popover="auto"
        style={{ positionAnchor: '--spend', positionArea: 'top span-left', inset: 'auto' } as CSSProperties}
        className="m-0 mb-1.5 w-72 rounded-card border-0 bg-surface-2 p-1.5 text-fg-2 shadow-e2"
      >
        <SpendMeter
          health={health}
          onOpen={() => {
            document.getElementById('spend')?.hidePopover()
            onOpen()
          }}
        />
      </div>
    </>
  )
}

/** AI spend at a glance: today against the daily budget, and the last 7 days. Click to set the budget. */
export function SpendMeter({ health, onOpen }: { health: Health; onOpen: () => void }) {
  const today = health.spentToday
  const cap = health.settings?.dailyBudgetUsd ?? null
  const days = health.spendDays ?? []
  const week = days.reduce((n, d) => n + d.usd, 0)
  const pct = cap ? Math.min(100, (today / cap) * 100) : 0
  const tone = pct >= 100 ? 'bg-fail' : pct >= 75 ? 'bg-wait' : 'bg-accent'
  const peak = Math.max(...days.map((d) => d.usd), cap ?? 0, 0.01)
  return (
    <button
      onClick={onOpen}
      title={
        cap
          ? `$${today.toFixed(2)} of a $${cap} daily budget · $${week.toFixed(2)} over 7 days`
          : 'No daily budget: click to set one'
      }
      className="group w-full rounded-ctl px-2 py-1.5 text-left transition-colors hover:bg-hover"
    >
      <div className="flex items-baseline gap-1.5 text-meta">
        <Coins
          className={`size-3.5 shrink-0 self-center ${pct >= 100 ? 'text-fail-text' : pct >= 75 ? 'text-wait-text' : 'text-fg-3'}`}
        />
        <span className="font-medium text-fg-2 ">AI spend today</span>
        <span className="ml-auto font-mono text-small font-semibold tabular-nums text-fg-1 ">${today.toFixed(2)}</span>
        <span className="font-mono text-micro tabular-nums text-fg-3">{cap != null ? `/ $${cap}` : 'no cap'}</span>
      </div>
      <div className="mt-1.5 flex items-center gap-2.5">
        {cap != null ? (
          <Bar
            label="AI spend today"
            value={Math.max(2, pct)}
            valueText={`$${today.toFixed(2)} of $${cap}`}
            tone={pct >= 100 ? 'fail' : pct >= 75 ? 'wait' : 'accent'}
            className="flex-1"
          />
        ) : (
          <span className="flex-1 text-micro text-fg-3 group-hover:text-accent-text">Set a daily budget</span>
        )}
        <span className="flex h-4 shrink-0 items-end gap-[2px]" aria-hidden>
          {days.map((d, i) => (
            <span
              key={d.day}
              className={`w-1.5 rounded-sm ${i === days.length - 1 ? tone : 'bg-fill-strong'}`}
              style={{ height: `${Math.max(12, (d.usd / peak) * 100)}%` }}
              title={`${d.day}: $${d.usd.toFixed(2)}`}
            />
          ))}
        </span>
        <span className="shrink-0 font-mono text-micro tabular-nums text-fg-3">${week.toFixed(2)} 7d</span>
      </div>
      <AccountNow now={health.now} routing={health.routing} />
    </button>
  )
}

export function ExecSetupHint({ onOpen, hasKey }: { onOpen: () => void; hasKey: boolean }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
      <span className="flex size-12 items-center justify-center rounded-card bg-accent/10">
        <Rocket className="size-6 text-accent" />
      </span>
      <p className="text-body font-medium">Ship your Linear tickets from here</p>
      <p className="text-small text-fg-3">
        {hasKey
          ? 'Pick the command that ships a ticket (ship-tickets works out of the box) and the repository each Linear team maps to.'
          : `Connect Linear with your API key (${inSettings('machines')}), then pick the command that ships a ticket.`}
      </p>
      <button onClick={onOpen} className="btn-primary">
        Open Ship settings
      </button>
    </div>
  )
}

/** The first load, before the setup check answers: the logo, as index.html draws it before any script runs. */
export const Boot = () => (
  <div className="grain flex h-dvh items-center justify-center bg-bg-app">
    <span className="flex size-11 animate-pulse items-center justify-center rounded-ctl bg-accent text-on-accent">
      <GitPullRequestArrow className="size-6" />
    </span>
  </div>
)

/** An opened PR, stack or ticket: shown at once, no entrance (switching items is instant). What it holds (the chat's
 *  turns, the vitals) would fade in as its data lands; for the page's first moments that is held back (.fresh,
 *  index.css), so it just shows. What comes in after that still fades in. */
export function Detail({ children }: { children: React.ReactNode }) {
  const [fresh, setFresh] = useState(true)
  // each time it is shown, not only the first: a page kept alive hidden (Activity) is drawn again when you come back to
  // it, and its entrances ran again then (the panel dipped and flashed on every return). Before the paint, so none shows
  useLayoutEffect(() => {
    setFresh(true)
    const t = setTimeout(() => setFresh(false), 1200)
    return () => clearTimeout(t)
  }, [])
  return <div className={`h-full ${fresh ? 'fresh' : ''}`}>{children}</div>
}

// ── the lists, read where they are shown ─────────────────────────────────────────────────────────────────────────────
// The frame above holds no list: each part below reads its own share of the live state (live.ts) and is the only thing
// drawn again when that share changes. A page kept alive but hidden doesn't listen until it is shown again.
export const NONE: never[] = []
/** Without the PRs of a repository that isn't on this machine (the open one stays). */
export const herePrs = (all: PrView[], away: Set<string>, selected?: string) =>
  away.size ? all.filter((p) => !away.has(p.repo) || p.id === selected) : all
export const hereTickets = (all: TicketView[], away: Set<string>, selected?: string) =>
  away.size ? all.filter((t) => !t.repo || !away.has(t.repo) || t.id === selected) : all
/** Review under the focus: its PRs (the open one stays listed, even from a link into another repo, and an open stack's). */
export const focusedPrs = (prs: PrView[], tickets: TicketView[], focus?: string, selected?: string) => {
  if (!focus) return prs
  const stack = selected?.startsWith('stack:') ? stackAt(prs, tickets, selected.slice('stack:'.length)) : undefined
  return prs.filter((p) => p.repo === focus || p.id === selected || stack?.members.includes(p))
}
/** The focused repo's tickets; the open one always stays listed, even from a link into another repo. */
export const scopedTickets = (tickets: TicketView[], focus?: string, selected?: string) =>
  focus ? tickets.filter((t) => t.repo === focus || t.id === selected) : tickets

export type Lists = { mode: Mode; away: Set<string>; selected?: string; focus?: string; query: string; tab: Tab }
/** The ids of the list in view, in its order: what j and k walk, and what is read ahead. */
export function idsInView(all: PrView[] | undefined, exec: { tickets: TicketView[] } | undefined, v: Lists): string[] {
  const tickets = hereTickets(exec?.tickets ?? NONE, v.away, v.selected)
  if (v.mode === 'exec') return orderedTickets(scopedTickets(tickets, v.focus, v.selected), v.query).map((t) => t.id)
  return v.mode === 'review' && all
    ? ordered(focusedPrs(herePrs(all, v.away, v.selected), tickets, v.focus, v.selected), v.query, v.tab).map(
        (p) => p.id,
      )
    : []
}
/** The same, from the lists as they are this instant (a key press). */
export const listedIds = (v: Lists) => idsInView(livePrs(), liveExec(), v)

/** What the frame shows of the lists: whether they are in, what is open, and the counts on the rail. */
export function shellOf(
  all: PrView[] | undefined,
  exec: { tickets: TicketView[]; configured: boolean; at?: string; hasKey: boolean } | undefined,
  away: Set<string>,
  mode: Mode,
  selected?: string,
) {
  const prs = all && herePrs(all, away, selected),
    tickets = hereTickets(exec?.tickets ?? NONE, away, selected)
  const pr = mode !== 'exec' ? prs?.find((p) => p.id === selected) : undefined
  const stack =
    selected?.startsWith('stack:') && prs ? stackAt(prs, tickets, selected.slice('stack:'.length)) : undefined
  return {
    prs: !!prs,
    needsYou: prs?.filter(waiting).length ?? 0,
    pr: pr && { id: pr.id, tab: tabOf(pr) },
    stack: stack && { key: stack.key, tab: stack.members[0] ? tabOf(stack.members[0]) : undefined },
    exec: exec && { configured: exec.configured, at: !!exec.at, hasKey: exec.hasKey },
    ticket: mode !== 'review' ? tickets.find((t) => t.id === selected)?.id : undefined,
    execWaiting: tickets.filter(ticketWaits).length,
    ticketRepos: [...new Set(tickets.map((t) => t.repo).filter((r): r is string => !!r))],
    // which application the open item is in
    selRepo:
      (prs ?? (NONE as PrView[])).find((p) => p.id === selected?.replace(/^stack:/, ''))?.repo ??
      tickets.find((t) => t.id === selected?.replace(/^ticket:/, ''))?.repo,
  }
}

/** The PRs and tickets this page lists, and the ones under the focus. Whoever calls it is drawn again when a PR or a
 *  ticket changes: the lists and the open page do, the frame never does. */
export function useView(selected?: string, focus?: string) {
  const away = useAway()
  const prs = usePrsOf((all) => herePrs(all, away, selected))
  const tickets: TicketView[] = useExecOf((e) => hereTickets(e.tickets, away, selected)) ?? NONE
  const focused = useMemo(() => prs && focusedPrs(prs, tickets, focus, selected), [prs, tickets, focus, selected])
  const scoped = useMemo(() => scopedTickets(tickets, focus, selected), [tickets, focus, selected])
  return { away, prs, tickets, focused, scoped }
}

export function ReviewList({ focus, ...p }: Omit<ComponentProps<typeof PrList>, 'prs'> & { focus?: string }) {
  const { focused } = useView(p.selected, focus)
  return focused ? <PrList prs={focused} {...p} /> : <ListSkeleton tabs />
}
export function ShipList({
  focus,
  waiting: all,
  ...p
}: Omit<ComponentProps<typeof ExecList>, 'tickets' | 'missing' | 'now' | 'elsewhere'> & {
  focus?: string
  waiting: number
}) {
  const { scoped } = useView(p.selected, focus)
  const missing = useExecOf((e) => e.missing)
  return (
    <ExecList
      tickets={scoped}
      missing={missing}
      now={useNow()}
      elsewhere={focus ? all - scoped.filter((t) => !t.dimmed && WAITS.includes(groupOf(t).id)).length : 0}
      {...p}
    />
  )
}
export function TodayLive({
  selected,
  ...p
}: Omit<ComponentProps<typeof Today>, 'prs' | 'tickets' | 'health' | 'now'> & { selected?: string }) {
  const { focused, scoped } = useView(selected, p.focus)
  return <Today prs={focused ?? NONE} tickets={scoped} health={useHealth()} now={useNow()} {...p} />
}
export function ExecHomeLive({
  selected,
  ...p
}: Omit<ComponentProps<typeof ExecHome>, 'tickets' | 'prs' | 'now'> & { selected?: string }) {
  const { prs, scoped } = useView(selected, p.repo)
  return <ExecHome tickets={scoped} prs={prs ?? NONE} now={useNow()} {...p} />
}
/** An open PR's page: the PR, its feed and the clock are read here, so they reach this page and no other. */
export function PrPageLive({
  id,
  selected,
  refreshing,
  onSync,
  ...p
}: Omit<ComponentProps<typeof PrThread>, 'pr' | 'feed' | 'now' | 'prs' | 'sync'> & {
  id: string
  selected?: string
  refreshing: boolean
  onSync: () => void
}) {
  const { away, prs } = useView(selected)
  const feed = useFeed(id),
    now = useNow()
  const sync = useHealthOf((h) => ({ at: h.lastPollAt, polling: !!h.polling }))
  const pr = prs?.find((x) => x.id === id)
  if (!pr) return null
  return away.has(pr.repo) ? (
    <NotHere repo={pr.repo} what="pull request" />
  ) : (
    <PrThread
      pr={pr}
      feed={feed}
      now={now}
      prs={prs ?? NONE}
      sync={{ at: sync?.at, syncing: !!sync?.polling || refreshing, onSync }}
      {...p}
    />
  )
}
export function TicketPageLive({
  id,
  selected,
  ...p
}: Omit<ComponentProps<typeof TicketThread>, 't' | 'actions' | 'missing' | 'feed' | 'sync'> & {
  id: string
  selected?: string
}) {
  const { away, tickets } = useView(selected)
  const board = useExecOf((e) => ({ actions: e.actions, missing: e.missing, at: e.at, polling: !!e.polling }))
  const feed = useFeed(`ticket:${id}`)
  const onSync = useStable(() => void api('/exec/poll', {}).catch(() => {}))
  const t = tickets.find((x) => x.id === id)
  if (!t) return null
  return t.repo && away.has(t.repo) ? (
    <NotHere repo={t.repo} what="ticket" />
  ) : (
    <TicketThread
      t={t}
      actions={board?.actions ?? NONE}
      missing={board?.missing}
      feed={feed}
      sync={{ at: board?.at, syncing: !!board?.polling, onSync }}
      {...p}
    />
  )
}
export function StackLive({
  selected,
  onSelect,
  onTicket,
}: {
  selected: string
  onSelect: (id: string) => void
  onTicket: (id: string) => void
}) {
  const { prs, tickets } = useView(selected)
  const stack = useMemo(
    () => (prs ? stackAt(prs, tickets, selected.slice('stack:'.length)) : undefined),
    [prs, tickets, selected],
  )
  return stack ? (
    <StackPage
      stack={stack}
      prs={prs ?? NONE}
      waiting={waiting}
      onSelect={onSelect}
      onTicket={onTicket}
      toast={toast}
    />
  ) : null
}
/** What the focus picker counts: the current workspace's work in each application. */
export function RepoPickerLive({
  repos,
  mode,
  selected,
  ...p
}: Omit<ComponentProps<typeof RepoPicker>, 'repos' | 'total' | 'unit'> & {
  repos: string[]
  mode: Mode
  selected?: string
}) {
  const away = useAway(),
    held = useHeld()
  const c = useLists((all, exec) => {
    const prs = all ? herePrs(all, away, selected) : (NONE as PrView[]),
      tickets = hereTickets(exec?.tickets ?? NONE, away, selected)
    return {
      total: mode === 'exec' ? tickets.length : prs.length,
      repos: repos.map((r) =>
        mode === 'exec'
          ? {
              repo: r,
              tickets: tickets.filter((t) => t.repo === r).length,
              waiting: tickets.filter((t) => t.repo === r && WAITS.includes(groupOf(t).id)).length,
              away: away.has(r),
              held: held[r],
            }
          : {
              repo: r,
              tickets: prs.filter((x) => x.repo === r).length,
              waiting: prs.filter((x) => x.repo === r && waiting(x)).length,
              away: away.has(r),
              held: held[r],
            },
      ),
    }
  })
  return <RepoPicker repos={c.repos} total={c.total} unit={mode === 'exec' ? 'ticket' : 'PR'} {...p} />
}
export const RepoListLive = (p: Omit<ComponentProps<typeof RepoList>, 'now' | 'version'>) => (
  <RepoList {...p} now={useNow()} version={useHealthOf((h) => h.lastPollAt)} />
)
export const CodebaseLive = (p: Omit<ComponentProps<typeof CodebaseView>, 'health'>) => (
  <CodebaseView {...p} health={useHealth()} />
)
export const OnboardingLive = (p: Omit<ComponentProps<typeof Onboarding>, 'health'>) => (
  <Onboarding {...p} health={useHealth()} />
)
export const SettingsLive = (p: Omit<ComponentProps<typeof SettingsDialog>, 'health'>) => (
  <SettingsDialog {...p} health={useHealth()} />
)
export function StandupLive({
  selected,
  ...p
}: Omit<ComponentProps<typeof Standup>, 'tickets'> & { selected?: string }) {
  return <Standup {...p} tickets={useView(selected).tickets} />
}
export function PaletteLive({
  selected,
  ...p
}: Omit<ComponentProps<typeof Palette>, 'prs' | 'tickets'> & { selected?: string }) {
  const { prs, tickets } = useView(selected)
  return <Palette prs={prs ?? NONE} tickets={tickets} {...p} />
}
/** Design reads the conversation of what is open in it (a capture's, a baseline's setup, a view's own). */
export function DesignLive(p: Omit<ComponentProps<typeof DesignWorkspace>, 'feedOf' | 'ticketRepo'>) {
  const { tickets } = useView(p.selected)
  const key = deckKey('design', p.selected, () => false, p.view)
  const feed = useFeed(key)
  return (
    <DesignWorkspace
      {...p}
      ticketRepo={(id) => tickets.find((t) => t.id === id)?.repo}
      feedOf={(id) => {
        const k = deckKey('design', id, () => false, p.view) ?? ''
        return k === key ? feed : (peekFeed(k) ?? NONE)
      }}
    />
  )
}
/** The items either side of the open one, read ahead once the page is idle: j / k (or the next row down) opens them
 *  whole instead of empty for the time the fetch takes (a row the pointer rests on is read ahead by its list). */
export function ReadAhead(v: Omit<Lists, 'away'>) {
  const away = useAway(),
    { mode } = v
  const around = useLists((all, exec) => {
    if (!v.selected) return ''
    const ids = idsInView(all, exec, { ...v, away }),
      at = ids.indexOf(v.selected)
    return at < 0 ? '' : [ids[at - 1], ids[at + 1]].filter(Boolean).join(' ')
  })
  useEffect(() => {
    if (!around) return
    const go = () => {
      for (const id of around.split(' ')) prefetchFeed(mode === 'exec' ? `ticket:${id}` : id)
    }
    if (typeof requestIdleCallback === 'undefined') {
      const t = setTimeout(go, 300)
      return () => clearTimeout(t)
    }
    const t = requestIdleCallback(go, { timeout: 1000 })
    return () => cancelIdleCallback(t)
  }, [around, mode])
  return null
}

// ── the status bar's live parts ──────────────────────────────────────────────────────────────────────────────────────
/** How the sync with GitHub (in Ship: Linear) stands; the only part of the bar the clock redraws. */
export function SyncState({ mode }: { mode: Mode }) {
  const health = useHealth(),
    connected = useConnected(),
    now = useNow()
  const execAt = useExecOf((e) => e.at)
  const paused = !!health?.traffic?.slowedUntil && health.traffic.slowedUntil > Date.now()
  return (
    // a phone: its icon or dot alone (the words for the screen reader), never a word cut in half
    <span
      className="flex min-w-0 items-center gap-1.5 truncate"
      title={
        paused
          ? `${health?.pollError ?? 'GitHub asked Concierge to slow down'}. GitHub counts every client of your account (your agents' gh too); Concierge asked it ${health?.traffic?.lastMinute ?? 0} times in the last minute${health?.traffic?.refused ? `, and it refused ${health.traffic.refused.what}` : ''}.`
          : health?.pollError
      }
    >
      {!connected ? (
        <>
          <WifiOff className="size-3.5 shrink-0 text-fail-text" />
          <span className="max-sm:sr-only">reconnecting</span>
        </>
      ) : // GitHub asked to slow down: a pause that ends by itself, not a failure
      paused ? (
        <>
          <Clock className="size-3.5 shrink-0 text-wait-text" />
          <span className="max-sm:sr-only">
            GitHub paused until{' '}
            {new Date(health!.traffic!.slowedUntil!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        </>
      ) : health?.pollError ? (
        <>
          <TriangleAlert className="size-3.5 shrink-0 text-fail-text" />
          <span className="max-sm:sr-only">GitHub sync failed</span>
        </>
      ) : health?.polling ? (
        <>
          <Spinner size="sm" />
          <span className="max-sm:sr-only">syncing</span>
        </>
      ) : (
        <>
          <span className="size-1.5 shrink-0 rounded-full bg-ok shadow-[0_0_0_3px_rgb(16_185_129/0.15)]" />
          <span className="max-sm:sr-only">synced {ago(mode === 'exec' ? execAt : health?.lastPollAt, now)}</span>
        </>
      )}
    </span>
  )
}
export function AlertsLive({ onOpen }: { onOpen: (a: Alert) => void }) {
  const alerts = useAlerts()
  usePinNotifications(alerts, onOpen)
  return <AlertDock alerts={alerts} now={useNow()} onOpen={onOpen} />
}
export function SpendLive({ onOpen }: { onOpen: () => void }) {
  const health = useHealth()
  // its place is kept until the figures are in (the width of the bare amount), so nothing beside it is pushed
  return health ? (
    <SpendChip health={health} onOpen={onOpen} />
  ) : (
    <span aria-hidden className="invisible inline-flex items-center gap-1 px-1.5 leading-[18px] tabular-nums">
      $0.00 today
    </span>
  )
}
export function BudgetBanner({ onAdjust }: { onAdjust: () => void }) {
  const over = useHealthOf((h) => (h.overBudget ? { spent: h.spentToday, cap: h.settings.dailyBudgetUsd } : null))
  if (!over) return null
  return (
    <div className="relative z-20 flex items-center gap-2.5 border-b border-wait/20 bg-wait/10 px-4 py-2 text-body text-wait-text">
      <Wallet className="size-4 shrink-0" />
      <span>
        Daily budget reached: ${over.spent.toFixed(2)} of ${over.cap}. Queued runs wait until tomorrow or a higher cap.
      </span>
      <button
        onClick={onAdjust}
        className="ml-auto rounded-ctl px-2.5 py-1 font-medium transition-colors hover:bg-wait/15"
      >
        Adjust
      </button>
    </div>
  )
}
