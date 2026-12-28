// The parts of the shell that read the live state (live.ts) where they are shown: each reads its own share and is the
// only thing drawn again when that share changes. A page kept alive but hidden doesn't listen until it is shown again.
import { Rocket, Wallet } from 'lucide-react'
import { lazy, useEffect, useLayoutEffect, useMemo, useState, type ComponentProps } from 'react'
import { ordered, waiting, type Tab } from '../components/PrList.tsx'
import { orderedTickets } from '../components/ExecList.tsx'
import { Palette } from '../components/Palette.tsx'
import { RepoList } from '../components/RepoList.tsx'
import { StackPage } from '../thread/StackPage.tsx'
import { toast } from '../toast.ts'
import { useAway } from '../away.ts'
import { stackAt } from '../desk.ts'
import { deckKey, type Mode } from '../modes.ts'
import { inSettings } from '../copy.ts'
import { prefetchFeed, useNow, type PrView, type TicketView } from '../lib.ts'
import { peekFeed, useExecOf, useFeed, useHealth, useHealthOf, useLists, usePrsOf } from '../live.ts'

// the graph libraries load only when the codebase view opens; Design's, Settings' and the setup's code when first opened
const CodebaseView = lazy(() => import('../components/Codebase.tsx'))
const DesignWorkspace = lazy(() =>
  import('../components/DesignWorkspace.tsx').then((m) => ({ default: m.DesignWorkspace })),
)
const Onboarding = lazy(() => import('../components/Onboarding.tsx').then((m) => ({ default: m.Onboarding })))
const SettingsDialog = lazy(() => import('../components/Settings.tsx').then((m) => ({ default: m.SettingsDialog })))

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
          : `Connect Linear with your API key (${inSettings('connections')}), then pick the command that ships a ticket.`}
      </p>
      <button onClick={onOpen} className="btn-primary">
        Open Ship settings
      </button>
    </div>
  )
}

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
export const NONE: never[] = []
/** Without the PRs of a repository that isn't on this machine (the open one stays). */
export const herePrs = (all: PrView[], away: Set<string>, selected?: string) =>
  away.size ? all.filter((p) => !away.has(p.repo) || p.id === selected) : all
export const hereTickets = (all: TicketView[], away: Set<string>, selected?: string) =>
  away.size ? all.filter((t) => !t.repo || !away.has(t.repo) || t.id === selected) : all
/** PRs under the focus: its PRs (the open one stays listed, even from a link into another repo, and an open stack's). */
const focusedPrs = (prs: PrView[], tickets: TicketView[], focus?: string, selected?: string) => {
  if (!focus) return prs
  const stack = selected?.startsWith('stack:') ? stackAt(prs, tickets, selected.slice('stack:'.length)) : undefined
  return prs.filter((p) => p.repo === focus || p.id === selected || stack?.members.includes(p))
}
/** The focused repo's tickets; the open one always stays listed, even from a link into another repo. */
const scopedTickets = (tickets: TicketView[], focus?: string, selected?: string) =>
  focus ? tickets.filter((t) => t.repo === focus || t.id === selected) : tickets

type Lists = { mode: Mode; away: Set<string>; selected?: string; focus?: string; query: string; tab: Tab }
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
