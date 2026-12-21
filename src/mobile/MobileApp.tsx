import { startRun } from '../planHold.ts'
import { Swap } from '../design/Swap.tsx'
import { useSettled } from '../settle.ts'
import {
  ArrowUpRight,
  BookOpen,
  Bot,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  GitPullRequest,
  LoaderCircle,
  Check,
  Copy,
  Megaphone,
  MessagesSquare,
  Moon,
  MoreHorizontal,
  Play,
  RefreshCw,
  Monitor,
  Sparkles,
  Square,
  Sun,
  Ticket as TicketIcon,
  Zap,
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Toaster } from 'sonner'
import { toast, TOASTER } from '../toast.ts'
import { useAct } from '../act.ts'
import { Btn, Why } from '../design/Btn.tsx'
import type { Overlay } from '../../server/explain.ts'
import type { RunEvent } from '../../server/lifecycle.ts'
import {
  ago,
  api,
  critUrl,
  enc,
  useDeck,
  useNow,
  useTheme,
  type Activity,
  type PrView,
  type TicketView,
  useWholeTicket,
} from '../lib.ts'
import { useArm } from '../arm.tsx'
import { groupOf, GROUPS, ticketWaits } from '../components/ExecList.tsx'
import { waiting } from '../components/PrList.tsx'
import { Read, readingList } from '../components/Read.tsx'
import type { Rules } from '../desk.ts'
import { statusMeta } from '../components/StatusBadge.tsx'
import { Md } from '../components/Md.tsx'
import { NextSteps } from '../components/NextSteps.tsx'
import { Tour } from '../components/Tour.tsx'
import { Step } from '../components/Focus.tsx'
import { useNext } from '../components/Moves.tsx'
import { Dock, nowOf } from '../thread/Dock.tsx'
import type { Now } from '../../server/contract.ts'
import { plain } from '../components/ActivityFeed.tsx'
import { Sheet } from './Sheet.tsx'
import { ShippingVital, useLaneActions, Vitals } from '../thread/Vitals.tsx'
import { useDiscussions } from '../thread/Discussion.tsx'
import { List as BackgroundList, useBackground } from '../components/Background.tsx'
import { lastWorkday, Own, planOf, progressOf, useStandup, WrittenPanel } from '../components/Standup.tsx'
import { Button } from '../design/Button.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { Empty } from '../design/Empty.tsx'

type Tab = 'tickets' | 'prs' | 'read' | 'standup' | 'agents'
type Open = { kind: 'pr' | 'ticket'; id: string }
const kept = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k)
    return v ? (JSON.parse(v) as T) : d
  } catch {
    return d
  }
}
const keep = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {
    /* private window */
  }
}
const RULES: Rules = { waiting, ticketGroup: (t) => groupOf(t).id }
/** A phone on its side: little height, so the head scrolls away with the page and the tabs lose their words. */
const SHORT = '(max-height: 480px)'
function useShort() {
  const [short, set] = useState(() => matchMedia(SHORT).matches)
  useEffect(() => {
    const m = matchMedia(SHORT)
    const f = () => set(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return short
}
const busyPr = (p: PrView) => p.status === 'preparing' || p.status === 'queued' || p.status === 'posting'
/** What waits on you: the one count, for the tab's badge, the head's line and the two sides' badges. */
const waitsOnYou = (p: PrView) => !p.closed && !busyPr(p) && (p.flow.state === 'asks' || waiting(p))
/** A sheet keeps its height when its state changes while it is open (not started, running, failed). */
const SHEET_MIN = { minHeight: '58dvh' }

/**
 * Concierge on a phone: its own app, not the desktop one squeezed. Four tabs, Tickets (by team and repo), PRs
 * (to review and yours), Read (the explanations, one PR after another) and Agents (what they are doing and what they did); a tap opens a bottom sheet with what
 * it is, what it waits on and the one step to take; explanations read in a sheet of their own. The page scrolls
 * like any page; swipe sideways between tabs.
 */
export function MobileApp() {
  const [tab, setTabState] = useState<Tab>(() => kept('m-tab', 'tickets'))
  const setTab = (t: Tab) => {
    setTabState(t)
    keep('m-tab', t)
    scrollTo({ top: 0 })
  }
  const [open, setOpen] = useState<Open>()
  const [tour, setTour] = useState<string>()
  const [reading, setReading] = useState<string>() // Read: the PR whose explanation is open
  const [menu, setMenu] = useState(false)
  const { me, prs, exec, alerts, health, feed } = useDeck(
    open?.kind === 'pr' ? open.id : open?.kind === 'ticket' ? `ticket:${open.id}` : undefined,
  )
  const now = useNow()
  const short = useShort()
  const tickets = exec?.tickets ?? []

  // swipe sideways between the tabs (not inside a row of chips, and only a clearly sideways swipe)
  const main = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = main.current!
    let t0: { x: number; y: number } | undefined
    const start = (e: TouchEvent) => {
      t0 = (e.target as HTMLElement).closest('[data-noswipe]')
        ? undefined
        : { x: e.touches[0].clientX, y: e.touches[0].clientY }
    }
    const end = (e: TouchEvent) => {
      if (!t0) return
      const dx = e.changedTouches[0].clientX - t0.x,
        dy = e.changedTouches[0].clientY - t0.y
      t0 = undefined
      if (Math.abs(dx) < 80 || Math.abs(dx) < 2.2 * Math.abs(dy)) return
      const order: Tab[] = ['tickets', 'prs', 'read', 'standup', 'agents']
      const n = order[order.indexOf(tab) + (dx < 0 ? 1 : -1)]
      if (n) setTab(n)
    }
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchend', end)
    return () => {
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchend', end)
    }
  })

  const pr = open?.kind === 'pr' ? prs?.find((p) => p.id === open.id) : undefined
  const ticket = open?.kind === 'ticket' ? tickets.find((t) => t.id === open.id) : undefined
  const tourPr = tour ? prs?.find((p) => p.id === tour) : undefined
  const ticketsWaiting = tickets.filter(ticketWaits).length
  const prsWaiting = (prs ?? []).filter(waitsOnYou).length
  const toRead = prs
    ? readingList(prs, tickets, RULES)
        .flatMap((g) => g.prs)
        .filter(waiting).length
    : 0
  const working = (prs ?? []).filter(busyPr).length + tickets.filter((t) => t.busy).length

  return (
    <div
      className={`min-h-dvh bg-fill/60 pb-[calc(68px+env(safe-area-inset-bottom))] text-fg-1 antialiased`}
      style={short ? { paddingBottom: 'calc(52px + env(safe-area-inset-bottom))' } : undefined}
    >
      <div ref={main}>
        {!prs ? (
          <First />
        ) : tab === 'tickets' ? (
          <Tickets
            tickets={tickets}
            now={now}
            onOpen={(id) => setOpen({ kind: 'ticket', id })}
            onMenu={() => setMenu(true)}
            machine={me?.machine}
          />
        ) : tab === 'prs' ? (
          <Prs
            prs={prs}
            now={now}
            onOpen={(id) => setOpen({ kind: 'pr', id })}
            onMenu={() => setMenu(true)}
            machine={me?.machine}
          />
        ) : // the explanations, one PR after another (the desktop's Read): the list scrolls as a page like the other tabs;
        // a tour fills the screen down to the tabs (pinned to them: a height from 100dvh is off on an iPhone; a grid row, as
        // pinning alone gives the tour no height to fill and it would grow past the screen instead of scrolling)
        tab === 'read' ? (
          <div
            data-noswipe={reading ? '' : undefined}
            className={
              reading
                ? `fixed inset-x-0 top-0 z-30 grid grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] bg-fill/60 pt-[env(safe-area-inset-top)] bottom-[calc(61px+env(safe-area-inset-bottom))]`
                : ''
            }
            style={reading && short ? { bottom: 'calc(49px + env(safe-area-inset-bottom))' } : undefined}
          >
            {reading ? (
              <Read prs={prs} tickets={tickets} rules={RULES} selected={reading} onSelect={setReading} toast={toast} />
            ) : (
              <ReadTab
                prs={prs}
                tickets={tickets}
                onOpen={setReading}
                onMenu={() => setMenu(true)}
                machine={me?.machine}
              />
            )}
          </div>
        ) : tab === 'standup' ? (
          <StandupTab
            tickets={tickets}
            toast={toast}
            onOpen={(id) => setOpen({ kind: 'ticket', id })}
            onMenu={() => setMenu(true)}
            machine={me?.machine}
          />
        ) : (
          <Agents
            prs={prs}
            tickets={tickets}
            alerts={alerts}
            now={now}
            onOpen={setOpen}
            onMenu={() => setMenu(true)}
            machine={me?.machine}
          />
        )}
      </div>

      {/* the tabs: thumb height, clear of the home bar */}
      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-white/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl dark:bg-zinc-950/85">
        {(
          [
            ['tickets', TicketIcon, 'Tickets', ticketsWaiting],
            ['prs', GitPullRequest, 'Pull requests', prsWaiting],
            ['read', BookOpen, 'Read', toRead],
            ['standup', Megaphone, 'Standup', 0],
            ['agents', Bot, 'Agents', working],
          ] as const
        ).map(([k, Icon, label, n]) => (
          <Button
            variant="bare"
            key={k}
            onClick={() => setTab(k)}
            aria-current={tab === k}
            className={`group relative flex items-center justify-center ${short ? 'h-12' : 'h-[60px]'}`}
          >
            <span
              className={`flex ${short ? 'h-10' : 'h-[52px]'} w-[64px] flex-col items-center justify-center gap-0.5 rounded-card transition-[background-color,color,scale] duration-200 group- ${tab === k ? 'bg-accent/12 text-accent-text' : 'text-fg-3'}`}
            >
              <span className="relative flex h-7 items-center justify-center">
                <Icon className="size-[22px]" />
                {n > 0 && (
                  <span
                    className={`absolute -right-3.5 -top-1 min-w-[18px] rounded-full px-1 text-center text-micro font-bold leading-[18px] text-white ring-2 ring-white dark:ring-zinc-950 ${k === 'agents' ? 'bg-run' : 'bg-wait'}`}
                  >
                    {n}
                  </span>
                )}
              </span>
              <span className={`text-micro font-semibold ${short ? 'sr-only' : ''}`}>
                {label === 'Pull requests' ? 'PRs' : label}
              </span>
            </span>
          </Button>
        ))}
      </nav>

      {pr && (
        <PrSheet
          key={pr.id}
          pr={pr}
          feed={feed}
          now={now}
          toast={toast}
          onClose={() => setOpen(undefined)}
          onTour={() => setTour(pr.id)}
          onTicket={(id) => setOpen({ kind: 'ticket', id })}
        />
      )}
      {ticket && (
        <TicketSheet
          key={ticket.id}
          t={ticket}
          prs={prs ?? []}
          feed={feed}
          now={now}
          toast={toast}
          onClose={() => setOpen(undefined)}
          onPr={(id) => setOpen({ kind: 'pr', id })}
        />
      )}
      {tourPr && <TourSheet pr={tourPr} prs={prs ?? []} toast={toast} onClose={() => setTour(undefined)} />}
      {menu && <Menu health={health} toast={toast} onClose={() => setMenu(false)} />}
      <Toaster
        position="top-center"
        theme={document.documentElement.classList.contains('dark') ? 'dark' : 'light'}
        offset={56}
        {...TOASTER}
      />
    </div>
  )
}

/** Before the first read lands: a spinner, and after a few seconds the plain truth (the stream reconnects by itself). */
function First() {
  const [late, setLate] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setLate(true), 8000)
    return () => clearTimeout(t)
  }, [])
  return (
    <div className="flex h-dvh flex-col items-center justify-center gap-4 px-8 text-center">
      {late ? (
        <>
          <p className="text-reading text-fg-2">Concierge isn’t answering. It keeps trying.</p>
          <Button
            variant="bare"
            onClick={() => location.reload()}
            className="flex h-11 items-center rounded-full bg-fill px-5 text-reading font-semibold"
          >
            Reload
          </Button>
        </>
      ) : (
        <LoaderCircle className="size-6 animate-spin text-fg-3" />
      )}
    </div>
  )
}

// --- the shared pieces ------------------------------------------------------------------------------------------------

/** A tab's head: its title (large, folding into a slim glass bar as the page scrolls), what it holds, and its filters. */
function Head({
  title,
  sub,
  onMenu,
  machine,
  children,
}: {
  title: string
  sub: string
  onMenu: () => void
  machine?: string
  children?: ReactNode
}) {
  const short = useShort()
  const [slim0, setSlim] = useState(() => scrollY > 36)
  const slim = slim0 || short
  useEffect(() => {
    const f = () => setSlim(scrollY > 36)
    addEventListener('scroll', f, { passive: true })
    return () => removeEventListener('scroll', f)
  }, [])
  return (
    <header
      className={`${short ? '' : 'sticky top-0'} z-20 pt-[env(safe-area-inset-top)] backdrop-blur-xl transition-[background-color,box-shadow] duration-200 ${slim ? 'bg-fill/80 shadow-[0_1px_0_rgb(0_0_0/0.06)] dark:shadow-[0_1px_0_rgb(255_255_255/0.06)]' : 'bg-fill/60'}`}
    >
      <div
        className={`flex items-center gap-3 px-5 transition-[padding] duration-200 ${slim ? 'pb-1.5 pt-1.5' : 'pb-2 pt-3'}`}
      >
        <div className="min-w-0 flex-1">
          {/* on its side the slim head keeps what the page holds (the waiting count), beside the title */}
          <div className="flex min-w-0 items-baseline gap-3">
            <h1
              className={`origin-left shrink-0 truncate font-bold leading-tight tracking-tight transition-[font-size] duration-200 ease-[var(--ease-out)] ${slim ? 'text-title' : 'text-display'}`}
            >
              {title}
            </h1>
            {short && <p className="min-w-0 truncate text-body text-fg-3">{sub}</p>}
          </div>
          {!slim && (
            <p className="truncate text-body text-fg-3">
              {sub}
              {machine && <span className="text-fg-3"> · on {machine[0].toUpperCase() + machine.slice(1)}</span>}
            </p>
          )}
        </div>
        <Button
          variant="bare"
          onClick={onMenu}
          aria-label="More"
          className={`flex shrink-0 items-center justify-center rounded-full text-fg-2 transition-all ${slim ? 'relative size-8 before:absolute before:-inset-2' : 'size-11 bg-surface-1 shadow-sm ring-1 ring-line '}`}
        >
          <MoreHorizontal className="size-5" />
        </Button>
      </div>
      {children}
    </header>
  )
}

type ChipGroup = { value: string; options: { id: string; label: string; n?: number }[]; onChange: (v: string) => void }
/** One row of choices that scrolls sideways under the title, several groups divided by a hairline (the only sideways
 *  scroll, so swipes there stay in it). */
function Chips({ groups }: { groups: ChipGroup[] }) {
  const shown = groups.filter((g) => g.options.length > 2)
  const row = useRef<HTMLDivElement>(null)
  // a fade at the right edge says there is more to scroll to; with nothing cut off there is none
  const [more, setMore] = useState(false)
  useEffect(() => {
    const el = row.current
    if (!el) return
    const f = () => setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 4)
    f()
    el.addEventListener('scroll', f, { passive: true })
    addEventListener('resize', f)
    return () => {
      el.removeEventListener('scroll', f)
      removeEventListener('resize', f)
    }
  })
  if (!shown.length) return null
  return (
    <div
      ref={row}
      data-noswipe
      className={`-mt-1 flex items-center gap-1.5 overflow-x-auto px-5 pb-2.5 pt-1 [scrollbar-width:none] ${more ? '[mask-image:linear-gradient(90deg,#000_82%,transparent)]' : ''}`}
    >
      {shown.map((g, gi) => [
        gi > 0 && <span key={`d${gi}`} aria-hidden className="mx-1 h-5 w-px shrink-0 bg-fill-strong" />,
        ...g.options.map((o) => (
          <Button
            variant="bare"
            key={`${gi}:${o.id}`}
            onClick={() => g.onChange(o.id)}
            aria-pressed={g.value === o.id}
            className={`relative flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-body font-medium before:absolute before:-inset-y-1 before:inset-x-0 transition-[background-color,color,scale] duration-150 ${g.value === o.id ? 'sel text-fg-1' : 'bg-surface-1 text-fg-2 ring-1 ring-line '}`}
          >
            {o.label}
            {o.n !== undefined && <span className="tabular-nums opacity-55">{o.n}</span>}
          </Button>
        )),
      ])}
    </div>
  )
}

/** A group in a list: its title and count, folded when it is the kind you rarely need. */
function Section({
  title,
  dot,
  n,
  folded,
  children,
}: {
  title: string
  dot?: string
  n: number
  folded?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(!folded)
  if (!n) return null
  return (
    <section className="px-4 pt-4">
      <Button
        variant="bare"
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center gap-2 px-1 text-left"
      >
        {dot && <span className={`size-2 rounded-full ${dot}`} />}
        <h2 className="text-reading font-semibold text-fg-2 ">{title}</h2>
        <span className="text-body tabular-nums text-fg-3">{n}</span>
        <ChevronDown
          className={`ml-auto size-4 text-fg-3 transition-transform duration-200 ${open ? '' : '-rotate-90'}`}
        />
      </Button>
      {open && <ol className="overflow-hidden card ">{children}</ol>}
    </section>
  )
}

function Row({
  onClick,
  dot,
  top,
  text,
  meta,
  right,
}: {
  onClick: () => void
  dot: string
  top: ReactNode
  text: string
  meta?: ReactNode
  right?: ReactNode
}) {
  return (
    <li className="border-b border-line last:border-0 ">
      <Button
        variant="bare"
        onClick={onClick}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors active:bg-hover"
      >
        <span className={`size-2.5 shrink-0 rounded-full ${dot}`} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-small text-fg-3">{top}</span>
          <span className="mt-0.5 line-clamp-2 text-reading font-medium leading-snug">{text}</span>
          {meta && (
            <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-small text-fg-3">{meta}</span>
          )}
        </span>
        {right}
        <ChevronRight className="size-4 shrink-0 text-fg-4" />
      </Button>
    </li>
  )
}

// --- Standup: the three parts to say, as rows; your notes and the written summary under them --------------------------

/** The standup on the phone: the desktop's facts (useStandup) as lists to read out, Copy at the top, a tap opens the ticket. */
function StandupTab({
  tickets,
  toast,
  onOpen,
  onMenu,
  machine,
}: {
  tickets: TicketView[]
  toast: (m: string, tone?: 'ok' | 'error') => void
  onOpen: (id: string) => void
  onMenu: () => void
  machine?: string
}) {
  const [from] = useState(lastWorkday) // ponytail: the last working day; the desktop picks another day and teams
  const {
    s,
    copied,
    copy,
    copyWritten,
    write,
    writing,
    notes,
    setNotes,
    done,
    blockers,
    plan,
    titles,
    since,
    day,
    empty,
  } = useStandup(from, [], toast, tickets)
  const top = (id: string, project?: string) => (
    <>
      <span className="font-mono font-medium">{id}</span>
      {project && <span className="truncate">{project}</span>}
    </>
  )
  return (
    <>
      <Head
        machine={machine}
        title="Standup"
        sub={since ? `What changed since ${since}` : 'Gathering what you did…'}
        onMenu={onMenu}
      >
        <div className="px-5 pb-2.5">
          <Button variant="quiet" size="sm" icon={copied ? Check : Copy} onClick={copy} disabled={!s}>
            Copy the facts
          </Button>
        </div>
      </Head>
      {!s ? (
        <div className="flex justify-center py-16">
          <LoaderCircle className="size-6 animate-spin text-fg-3" />
        </div>
      ) : (
        <>
          {empty && <Empty className="py-16" title="Nothing on your tickets for this standup yet." />}
          <Section title="Did" dot="bg-ok" n={done.length}>
            {done.map((d) => (
              <Row
                key={d.id}
                onClick={() => onOpen(d.id)}
                dot="bg-ok"
                top={top(d.id, d.project)}
                text={d.title}
                meta={<span>{progressOf(d)}</span>}
              />
            ))}
          </Section>
          <Section title="Blocked" dot="bg-fail" n={blockers.length}>
            {blockers.map((b) => (
              <Row
                key={b.id}
                onClick={() => onOpen(b.id)}
                dot="bg-fail"
                top={top(b.id, b.project)}
                text={b.title}
                meta={<span className="text-fail-text">{b.why}</span>}
              />
            ))}
          </Section>
          <Section title="Next" dot="bg-accent" n={plan.length}>
            {plan.map((n) => (
              <Row
                key={n.id}
                onClick={() => onOpen(n.id)}
                dot="bg-accent"
                top={top(n.id, n.project)}
                text={n.title}
                meta={<span>{planOf(n)}</span>}
              />
            ))}
          </Section>
          <section className="space-y-3 px-4 pt-5">
            <h2 className="px-1 text-reading font-semibold text-fg-2">Your notes</h2>
            <Own
              title="Did"
              own={notes.did}
              onOwn={(l) => setNotes('did', l)}
              placeholder="Something you did (a call, a spike)"
            />
            <Own
              title="Blocked"
              own={notes.blockers}
              onOwn={(l) => setNotes('blockers', l)}
              placeholder="A blocker (design, an answer, access)"
            />
            <Own title="Next" own={notes.next} onOwn={(l) => setNotes('next', l)} placeholder="A plan for today" />
          </section>
          <div className="px-4 pb-6 pt-5">
            <WrittenPanel
              w={s.written}
              day={day}
              writing={writing}
              onWrite={write}
              onCopy={copyWritten}
              onOpen={onOpen}
              titles={titles}
              empty={empty}
            />
          </div>
        </>
      )}
    </>
  )
}

// --- Tickets: by team and repo ---------------------------------------------------------------------------------------

function Tickets({
  tickets: all,
  now,
  onOpen,
  onMenu,
  machine,
}: {
  tickets: TicketView[]
  now: number
  onOpen: (id: string) => void
  onMenu: () => void
  machine?: string
}) {
  const tickets = all.filter((t) => t.bucket !== 'closed') // kept only so what names them still opens
  const manyRepos = new Set(tickets.map((t) => t.repo).filter(Boolean)).size > 1 // a repo is named on a row only when there is a choice
  const teams = [...new Set(tickets.map((t) => t.team))].sort()
  const [team, setTeamState] = useState<string>(() => kept('m-team', 'all'))
  const setTeam = (v: string) => {
    setTeamState(v)
    keep('m-team', v)
    setRepo('all')
  }
  const inTeam = team === 'all' ? tickets : tickets.filter((t) => t.team === team)
  const repos = [...new Set(inTeam.map((t) => t.repo).filter((r): r is string => !!r))].sort()
  const [repo, setRepo] = useState('all')
  const list = repo === 'all' ? inTeam : inTeam.filter((t) => t.repo === repo)
  const asks = list.filter(ticketWaits).length // one count everywhere (it said 3 where the desktop said 6: to fix is waiting on you too)
  return (
    <>
      <Head
        machine={machine}
        title="Tickets"
        sub={`${list.length} ticket${list.length === 1 ? '' : 's'}${asks ? ` · ${asks} waiting on you` : ''}`}
        onMenu={onMenu}
      >
        <Chips
          groups={[
            {
              value: team,
              onChange: setTeam,
              options: [
                { id: 'all', label: 'All teams', n: tickets.length },
                ...teams.map((x) => ({ id: x, label: x, n: tickets.filter((t) => t.team === x).length })),
              ],
            },
            {
              value: repo,
              onChange: setRepo,
              options: [
                { id: 'all', label: 'All repos' },
                ...repos.map((r) => ({
                  id: r,
                  label: r.split('/')[1] ?? r,
                  n: inTeam.filter((t) => t.repo === r).length,
                })),
              ],
            },
          ]}
        />
      </Head>
      {!list.length &&
        (all.length ? (
          <Empty className="py-16" title="No tickets here" hint="Try another team or repo." />
        ) : (
          <Empty className="py-16" title="No tickets yet" hint="Tickets assigned to you in Linear show up here." />
        ))}
      {GROUPS.map((g) => {
        const rows = list.filter((t) => groupOf(t).id === g.id)
        return (
          <Section
            key={g.id}
            title={g.title}
            dot={g.dot}
            n={rows.length}
            folded={['backlog', 'shipped', 'triage', 'handed'].includes(g.id)}
          >
            {rows.map((t) => (
              <Row
                key={t.id}
                onClick={() => onOpen(t.id)}
                dot={g.dot ?? 'bg-fg-4'}
                top={
                  <>
                    <span className="font-mono font-medium">{t.id}</span>
                    {manyRepos && t.repo && <span>{t.repo.split('/')[1]}</span>}
                  </>
                }
                text={t.title}
                meta={
                  <>
                    {t.queued ? (
                      <span>Queued · {t.queued.why}</span>
                    ) : t.busy ? (
                      <span className="text-fg-2">agent at work{t.run?.phase ? ` · ${t.run.phase}` : ''}</span>
                    ) : t.bucket === 'needs-you' ? (
                      <span className="font-medium text-wait-text">asked you</span>
                    ) : t.bucket === 'tend' ? (
                      <span className="font-medium text-fail-text">needs fixing</span>
                    ) : /^(to ?do|in progress|backlog|triage)$/i.test(t.state) ? null : (
                      <span>{t.state}</span>
                    )}
                    {t.prs.length > 0 && (
                      <span>
                        {t.prs.length} PR{t.prs.length === 1 ? '' : 's'}
                      </span>
                    )}
                    <span>{ago(t.updatedAt, now)}</span>
                  </>
                }
              />
            ))}
          </Section>
        )
      })}
    </>
  )
}

function TicketSheet({
  t: given,
  prs,
  feed,
  now,
  toast,
  onClose,
  onPr,
}: {
  t: TicketView
  prs: PrView[]
  feed: Activity[]
  now: number
  toast: (m: string, tone?: 'ok' | 'error') => void
  onClose: () => void
  onPr: (id: string) => void
}) {
  const t = useWholeTicket(given) // its whole texts: the board carries their start
  const g = groupOf(t)
  const run = t.run
  const { armed, arm } = useArm()
  const starting = useAct(() => startRun({ ids: [t.id] }))
  const start = () => arm('run', () => void starting.elsewhere(toast, `Running ${t.id}`)())
  // Stop is pending until the server answers, runs once, and says why beside it when refused
  const stopping = useAct(() => api(`/exec/${run!.id}/cancel`, {}))
  const linked = t.prs.map((x) => prs.find((p) => p.id === `${x.repo}#${x.number}`) ?? x)
  const asksOnLinear = g.id === 'needs-you' && t.lastComment
  // its vitals: where shipping stands, and Intent and Understanding, a tap each (a tap on one not assessed starts it)
  const target = `ticket:${t.id}`,
    talks = useDiscussions(target)
  const steerMain = (text: string) =>
    api(
      t.busy || !run || !(run.state === 'done' || run.state === 'failed')
        ? `/exec/tickets/${t.id}/steer`
        : `/exec/${run.id}/reply`,
      { text },
    )
  const lane = useLaneActions({ d: talks.d, target, onChange: talks.set, onSteer: steerMain, toast })
  // now and next: the same read and the same dock as the desktop's thread (thread/Dock.tsx), no reading of its own
  const nextUrl = run ? `/exec/${run.id}/next` : undefined,
    nextQ = useNext(nextUrl)
  const handedBack = !!run && !t.busy && (run.state === 'done' || run.state === 'failed')
  const fallback: Now = t.busy
    ? {
        who: 'agent',
        state: t.queued ? 'queued' : 'working',
        line: t.queued ? 'Queued' : 'The agent is working',
        detail: run?.phase,
        since: t.queued ? undefined : run?.startedAt,
        tone: 'run',
      }
    : { who: 'nobody', state: 'waiting', line: g.title, tone: g.id === 'needs-you' ? 'wait' : 'idle' }
  const here = nowOf(nextQ, fallback)
  return (
    <Sheet
      onClose={onClose}
      title={
        <>
          <span className="flex flex-wrap items-center gap-x-2 text-small text-fg-3">
            <span className="font-mono">{t.id}</span>
          </span>
          <span className="mt-1 line-clamp-4 block text-display font-semibold leading-snug tracking-tight">
            {t.title}
          </span>
        </>
      }
      footer={
        t.busy ? (
          <Btn
            variant="bare"
            act={stopping}
            disabled={!run}
            icon={Square}
            iconClass="size-4 fill-current"
            className="flex h-12 w-full items-center justify-center gap-2 rounded-card bg-fill text-reading font-semibold text-fg-2"
            busyText="Stopping…"
          >
            Stop the agent
          </Btn>
        ) : !asksOnLinear && t.repo ? (
          <Btn
            variant="bare"
            act={starting}
            why="none"
            onClick={start}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-card bg-accent text-reading font-semibold text-on-accent"
          >
            <Play className="size-4 fill-current" />
            {armed === 'run' ? 'Tap again to start the agent' : run ? 'Run again' : 'Start the agent'}
          </Btn>
        ) : undefined
      }
    >
      <div className="space-y-5 pt-1" style={SHEET_MIN}>
        {/* the tile says the state in a word; the line under it says the rest (a failure's whole reason), once */}
        <Vitals
          inline
          shipping={
            <ShippingVital
              title={
                t.busy
                  ? t.queued
                    ? 'Queued'
                    : 'Working'
                  : handedBack
                    ? run!.state === 'failed'
                      ? 'Failed'
                      : 'Done'
                    : g.id === 'needs-you'
                      ? 'Asks you'
                      : 'Not started'
              }
              tone={here.tone === 'idle' ? 'run' : here.tone}
              busy={t.busy}
              at={t.busy ? 1 : run ? 2 : 1}
            />
          }
          topics={{ target, d: talks.d, onChange: talks.set, onSteer: steerMain, toast }}
        />
        {/* Stop is the sheet's own button below, a thumb wide: the line doesn't carry a second one */}
        <Dock
          next={nextQ}
          fallback={fallback}
          here={run ? [`exec:${run.id}`, run.id, target] : [target]}
          replyUrl={run ? `/exec/${run.id}/reply` : undefined}
          busy={t.busy}
        />
        {t.busy && <Live feed={feed} />}
        {run && <Bg base={`/exec/${run.id}`} count={t.background} live={t.busy} toast={toast} />}
        {asksOnLinear && (
          <div className="space-y-2 rounded-card bg-wait/7 p-4 ring-1 ring-wait/25">
            <p className="text-body font-semibold text-wait-text">It asks on Linear</p>
            <Md text={t.lastComment!.body.slice(0, 1500)} className="!text-reading [&_p]:!my-1" />
            <a
              href={t.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-reading font-semibold text-wait-text"
            >
              Answer on Linear
              <ArrowUpRight className="size-4" />
            </a>
          </div>
        )}
        {/* you can always steer it: a reply in its session once it handed back, otherwise words it reads between steps, or a new run */}
        {t.repo && (
          <div className="space-y-2">
            <p className="text-body font-semibold text-fg-3">Tell the agent</p>
            <NextSteps
              thread={target}
              attach={lane}
              replyUrl={handedBack ? `/exec/${run.id}/reply` : `/exec/tickets/${t.id}/steer`}
              nextUrl={nextUrl}
              offered={nextQ.data?.steps?.directions}
              toast={toast}
              placeholder={
                t.busy
                  ? 'Tell it something while it works: it reads it between steps'
                  : handedBack
                    ? 'Tell the agent what to do next…'
                    : `What should ${t.id}’s agent do?`
              }
            />
          </div>
        )}
        {run?.summary && !t.busy && <Said text={run.summary} at={run.endedAt} now={now} />}
        {linked.length > 0 && (
          <div className="space-y-2">
            <p className="text-body font-semibold text-fg-3">Pull requests</p>
            <ol className="overflow-hidden rounded-card ring-1 ring-line ">
              {linked.map((p) =>
                'id' in p ? (
                  <Row
                    key={p.id}
                    onClick={() => onPr(p.id)}
                    dot={statusMeta(p.status, p.mine).dot}
                    top={<span className="font-mono">#{p.number}</span>}
                    text={p.title}
                    meta={<span>{statusMeta(p.status, p.mine).label}</span>}
                  />
                ) : (
                  <li key={p.url} className="border-b border-line px-4 py-3 last:border-0 ">
                    <a href={p.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-reading">
                      <span className="font-mono text-fg-3">#{p.number}</span>
                      <span className="min-w-0 flex-1 truncate">{p.title ?? p.url}</span>
                      <ArrowUpRight className="size-4 text-fg-3" />
                    </a>
                  </li>
                ),
              )}
            </ol>
          </div>
        )}
        <a
          href={t.url}
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-center gap-1.5 py-1 text-reading font-medium text-fg-3"
        >
          Open on Linear
          <ArrowUpRight className="size-4" />
        </a>
      </div>
    </Sheet>
  )
}

// --- Read: the explanations to go through ------------------------------------------------------------------------------

function ReadTab({
  prs,
  tickets,
  onOpen,
  onMenu,
  machine,
}: {
  prs: PrView[]
  tickets: TicketView[]
  onOpen: (id: string) => void
  onMenu: () => void
  machine?: string
}) {
  const order = readingList(prs, tickets, RULES).flatMap((g) => g.prs)
  const unread = order.filter(waiting).length
  return (
    <>
      <Head
        machine={machine}
        title="Read"
        sub={
          order.length
            ? `${order.length} explanation${order.length === 1 ? '' : 's'}${unread ? ` · ${unread} waiting on you` : ''}`
            : 'Nothing to read yet'
        }
        onMenu={onMenu}
      />
      {!order.length && (
        <Empty className="py-16" title="Nothing to read yet" hint="Explain a pull request to read it here." />
      )}
      {order.length > 0 && (
        <section className="px-4 pt-3">
          <ol className="overflow-hidden card ">
            {order.map((p) => {
              const m = statusMeta(p.status, p.mine)
              const stale = p.explain?.headSha && p.explain.headSha !== p.headSha
              return (
                <Row
                  key={p.id}
                  onClick={() => onOpen(p.id)}
                  dot={m.dot}
                  top={
                    <span className="font-mono font-medium">
                      {p.repo.split('/')[1]}#{p.number}
                    </span>
                  }
                  text={p.title}
                  meta={
                    <>
                      <span>{m.label}</span>
                      {stale && <span className="text-wait-text">explained for an earlier push</span>}
                    </>
                  }
                />
              )
            })}
          </ol>
        </section>
      )}
    </>
  )
}

// --- Pull requests: to review and yours ---------------------------------------------------------------------------------

function Prs({
  prs,
  now,
  onOpen,
  onMenu,
  machine,
}: {
  prs: PrView[]
  now: number
  onOpen: (id: string) => void
  onMenu: () => void
  machine?: string
}) {
  const [side, setSideState] = useState<'review' | 'mine'>(() => kept('m-side', 'review'))
  const setSide = (v: 'review' | 'mine') => {
    setSideState(v)
    keep('m-side', v)
  }
  const open = prs.filter((p) => !p.closed)
  const mine = side === 'mine'
  const list = open.filter((p) => !!p.mine === mine)
  const asks0 = list.filter((p) => !busyPr(p) && p.flow.state === 'asks')
  const needs0 = list.filter((p) => !busyPr(p) && !asks0.includes(p) && waiting(p))
  const work0 = list.filter(busyPr)
  const done0 = list.filter(
    (p) => !asks0.includes(p) && !needs0.includes(p) && !work0.includes(p) && ['reviewed', 'clear'].includes(p.status),
  )
  const rest0 = list.filter((p) => ![...asks0, ...needs0, ...work0, ...done0].includes(p))
  // as on the desktop list (settle.ts): rows keep their section while updates still come in, then move once, so the
  // list under your thumb doesn't reshuffle on every patch
  const waits = open.filter(waitsOnYou).length
  const [asks, needs, work, done, rest] = useSettled(
    [asks0, needs0, work0, done0, rest0].map((ps, i) => ({ t: String(i), units: ps.map((x) => [x]) })),
    (x: PrView) => x.id,
    (x) => x.t,
    side,
  ).map((x) => x.units.flat())
  const row = (p: PrView) => {
    const m = statusMeta(p.status, p.mine)
    return (
      <Row
        key={p.id}
        onClick={() => onOpen(p.id)}
        dot={m.dot}
        top={
          <>
            <span className="font-mono font-medium">
              {p.repo.split('/')[1]}#{p.number}
            </span>
            {p.stack && (
              <span>
                {p.stack.findIndex((s) => s.number === p.number) + 1}/{p.stack.length} in stack
              </span>
            )}
          </>
        }
        text={p.title}
        meta={
          <>
            <span>{m.label}</span>
            <span className="text-ok-text">+{p.additions}</span>
            <span className="text-fail-text">−{p.deletions}</span>
            <span>{ago(p.updatedAt, now)}</span>
          </>
        }
        right={
          p.explain?.state === 'done' ? (
            <Sparkles className="size-4 shrink-0 text-accent" aria-label="explained" />
          ) : undefined
        }
      />
    )
  }
  return (
    <>
      <Head
        machine={machine}
        title="Pull requests"
        sub={waits ? `${waits} waiting on you` : open.length ? 'Nothing waiting on you' : '0 open'}
        onMenu={onMenu}
      >
        <div className="px-5 pb-3">
          <div className="grid grid-cols-2 rounded-ctl bg-fill/70 p-1">
            {(['review', 'mine'] as const).map((v) => (
              <Button
                variant="bare"
                key={v}
                onClick={() => setSide(v)}
                className={`relative h-10 rounded-ctl text-reading font-semibold transition-all before:absolute before:-inset-y-0.5 before:inset-x-0 ${side === v ? 'sel' : 'text-fg-3'}`}
              >
                {v === 'review' ? 'To review' : 'Mine'}{' '}
                <span className="tabular-nums opacity-50">
                  {open.filter((p) => !!p.mine === (v === 'mine')).length}
                </span>
                {/* what waits on you on each side, so the other side's never hides */}
                {((w) =>
                  w > 0 && (
                    <span className="ml-1.5 inline-block min-w-[18px] rounded-full bg-wait px-1 align-[1px] text-meta font-bold leading-[18px] text-white">
                      {w}
                    </span>
                  ))(open.filter((p) => !!p.mine === (v === 'mine') && waitsOnYou(p)).length)}
              </Button>
            ))}
          </div>
        </div>
      </Head>
      {!list.length && (
        <Empty
          className="py-16"
          title={mine ? 'None of your pull requests is open' : 'No pull requests to review'}
          hint={
            mine
              ? 'Pull requests you open on GitHub show up here.'
              : 'Pull requests GitHub asks you to review show up here.'
          }
        />
      )}
      <Section title="The agent asks you" dot="bg-accent" n={asks.length}>
        {asks.map(row)}
      </Section>
      <Section title="Waiting on you" dot="bg-wait" n={needs.length}>
        {needs.map(row)}
      </Section>
      <Section title="Agents at work" dot="bg-run" n={work.length}>
        {work.map(row)}
      </Section>
      <Section title={mine ? 'Waiting on others' : 'Not started'} dot="bg-fg-4" n={rest.length}>
        {rest.map(row)}
      </Section>
      <Section title="Done" dot="bg-ok" n={done.length} folded>
        {done.map(row)}
      </Section>
    </>
  )
}

const headlines = new Map<string, { headline: string; what: string; risk: string } | null>()

function PrSheet({
  pr,
  feed,
  now,
  toast,
  onClose,
  onTour,
  onTicket,
}: {
  pr: PrView
  feed: Activity[]
  now: number
  toast: (m: string, tone?: 'ok' | 'error') => void
  onClose: () => void
  onTour: () => void
  onTicket: (id: string) => void
}) {
  const m = statusMeta(pr.status, pr.mine)
  const busy = busyPr(pr)
  const key = `${pr.id}:${pr.explain?.endedAt ?? ''}`
  const [line, setLine] = useState(headlines.get(key))
  useEffect(() => {
    if (headlines.has(key) || !pr.explain) return // a rewrite in progress still has the previous one to read
    api(`/prs/${enc(pr.id)}/explain`).then(
      (d: { overlay?: Overlay }) => {
        const v = d.overlay
          ? { headline: d.overlay.business.headline, what: d.overlay.business.what, risk: d.overlay.business.risk }
          : null
        headlines.set(key, v)
        setLine(v)
      },
      () => {
        headlines.set(key, null)
        setLine(null)
      },
    )
  }, [key])
  const done = (msg: string) => {
    toast(msg)
    history.back()
  }
  const stopping = useAct(() => api(`/prs/${enc(pr.id)}/cancel`, {}))
  const explaining = useAct(() => api(`/prs/${enc(pr.id)}/explain`, {}))
  const post = (path: string, body: object, msg: string) =>
    api(`/prs/${enc(pr.id)}/${path}`, body).then(
      () => done(msg),
      (e: Error) => toast(e.message, 'error'),
    )
  const crit = critUrl(pr)
  const target = `pr:${pr.id}`,
    talks = useDiscussions(target)
  const steerMain = (text: string) => api(`/prs/${enc(pr.id)}/${busy ? 'steer' : 'reply'}`, { text })
  const lane = useLaneActions({ d: talks.d, target, onChange: talks.set, onSteer: steerMain, toast })
  // now and next: the same read and the same dock as the desktop's thread (thread/Dock.tsx), no reading of its own
  const nextUrl = `/prs/${enc(pr.id)}/next`,
    nextQ = useNext(nextUrl)
  const asks = pr.flow.state === 'asks'
  const fallback: Now = busy
    ? {
        who: 'agent',
        state: pr.status === 'queued' ? 'queued' : 'working',
        line: pr.status === 'queued' ? 'Queued' : 'The agent is working',
        since: pr.status === 'queued' ? undefined : pr.job?.startedAt,
        tone: 'run',
      }
    : asks
      ? { who: 'you', state: 'asks', line: 'The agent asks you', tone: 'wait' }
      : { who: 'nobody', state: 'waiting', line: pr.flow.why, tone: 'idle' }
  const here = nowOf(nextQ, fallback)
  // the tile says where it stands, in a word; the line under it says why (the flow's reason), so neither repeats the other
  const stands = busy ? (pr.status === 'queued' ? 'Queued' : 'Working') : asks ? 'Asks you' : m.label
  // the step panel opens only when there is a step in it
  const step =
    !busy &&
    !asks &&
    (pr.flow.next === 'crit'
      ? !!crit
      : ['post', 'publish', 'fix', 'finalize', 'retry', 'rerequest', 'merge'].includes(pr.flow.next ?? ''))
  return (
    <Sheet
      onClose={onClose}
      title={
        <>
          <span className="flex flex-wrap items-center gap-x-2 text-small text-fg-3">
            <span className="font-mono">
              {pr.repo.split('/')[1]}#{pr.number}
            </span>
            {pr.stack && (
              <span>
                {pr.stack.findIndex((s) => s.number === pr.number) + 1}/{pr.stack.length} in stack
              </span>
            )}
          </span>
          <span className="mt-1 line-clamp-4 block text-display font-semibold leading-snug tracking-tight">
            {pr.title}
          </span>
        </>
      }
      footer={
        busy ? (
          <Btn
            variant="bare"
            act={stopping}
            icon={Square}
            iconClass="size-4 fill-current"
            className="flex h-12 w-full items-center justify-center gap-2 rounded-card bg-fill text-reading font-semibold text-fg-2"
            busyText="Stopping…"
          >
            Stop the agent
          </Btn>
        ) : undefined
      }
    >
      <div className="space-y-5 pt-1" style={SHEET_MIN}>
        <Vitals
          inline
          shipping={
            <ShippingVital
              title={stands}
              tone={here.tone === 'idle' ? 'run' : here.tone}
              busy={busy}
              at={busy ? 1 : 2}
            />
          }
          topics={{ target, d: talks.d, onChange: talks.set, onSteer: steerMain, toast, here: pr.number }}
        />
        {busy && <Live feed={feed} />}
        <Bg base={`/prs/${enc(pr.id)}`} count={pr.background} live={busy} toast={toast} />
        {/* an explanation always has a place: the one there is (while a newer one is written), it being written, or a way to start one */}
        {!line &&
          (pr.explain?.state === 'running' || pr.explain?.state === 'queued' ? (
            <p className="flex items-center gap-3 rounded-card bg-accent/7 p-4 text-reading text-fg-2 ring-1 ring-accent/25 ">
              <Spinner size="lg" className="text-accent" />
              {pr.explain.state === 'queued' ? 'Its explanation waits its turn…' : 'Its explanation is being written…'}
            </p>
          ) : line === null || !pr.explain ? (
            <Btn
              variant="bare"
              act={explaining}
              why="none"
              onClick={() => void explaining.elsewhere(toast, 'Explaining this PR')()}
              className="flex w-full items-center gap-3 rounded-card bg-accent/7 p-4 text-left text-reading font-semibold text-accent-text ring-1 ring-accent/25"
            >
              <Sparkles className="size-5 shrink-0" />
              {pr.explain?.state === 'failed' ? 'Its explanation failed: try again' : 'Explain this PR'}
            </Btn>
          ) : null)}
        {line && (
          <Button
            variant="bare"
            onClick={onTour}
            className="flex w-full items-start gap-3 rounded-card bg-accent/7 p-4 text-left ring-1 ring-accent/25"
          >
            <BookOpen className="mt-0.5 size-5 shrink-0 text-accent" />
            <span className="min-w-0 flex-1">
              <span className="block text-reading font-semibold leading-snug">{line.headline}</span>
              {(pr.explain?.state === 'running' || pr.explain?.state === 'queued') && (
                <span className="mt-1 flex items-center gap-1.5 text-small text-fg-3">
                  <Spinner size="sm" />A newer one is being written for the latest push
                </span>
              )}
              {line.what && (
                <span className="mt-1 line-clamp-3 block text-body leading-relaxed text-fg-2 ">{plain(line.what)}</span>
              )}
              <span className="mt-2 inline-flex items-center gap-1 text-body font-semibold text-accent-text">
                Read the tour · {line.risk} risk
                <ChevronRight className="size-4" />
              </span>
            </span>
          </Button>
        )}
        {/* Stop is the sheet's own button below, a thumb wide: the line doesn't carry a second one. The flow's own step
            (review, publish, merge) sits under what is offered */}
        <Dock
          next={nextQ}
          fallback={fallback}
          here={[pr.id, target]}
          replyUrl={`/prs/${enc(pr.id)}/reply`}
          replanUrl={pr.mine ? `/prs/${enc(pr.id)}/replan` : undefined}
          busy={busy}
          own={step ? <Step pr={pr} post={post} /> : undefined}
        />
        {/* you can always steer it, whatever is offered: while it works it reads this between steps; otherwise it starts a run with your words */}
        <div className="space-y-2">
          <p className="text-body font-semibold text-fg-3">Tell the agent</p>
          <NextSteps
            thread={target}
            attach={lane}
            replyUrl={`/prs/${enc(pr.id)}/reply`}
            nextUrl={nextUrl}
            offered={nextQ.data?.steps?.directions}
            toast={toast}
            placeholder={
              busy
                ? 'Tell it something while it works: it reads it between steps'
                : pr.closed
                  ? 'It is done: ask for new work after it'
                  : 'Ask an agent to do something on this PR'
            }
          />
        </div>
        {pr.job?.summary && !busy && <Said text={pr.job.summary} at={pr.job.endedAt} now={now} />}
        {pr.linked?.some((l) => l.kind === 'ticket') && (
          <div className="flex flex-wrap gap-2">
            {pr.linked
              .filter((l) => l.kind === 'ticket')
              .map((l) => (
                <Button
                  variant="bare"
                  key={l.id}
                  onClick={() => onTicket(l.id)}
                  className="relative flex h-9 items-center gap-1.5 rounded-full bg-fill px-3 text-body font-medium before:absolute before:-inset-y-1 before:inset-x-0"
                >
                  <TicketIcon className="size-3.5" />
                  {l.id}
                </Button>
              ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <a
            href={pr.url}
            target="_blank"
            rel="noreferrer"
            className="flex h-11 items-center justify-center gap-1.5 rounded-card bg-fill text-reading font-medium"
          >
            <GitPullRequest className="size-4" />
            GitHub
          </a>
          {crit ? (
            <a
              href={crit}
              target="_blank"
              rel="noreferrer"
              className="flex h-11 items-center justify-center gap-1.5 rounded-card bg-fill text-reading font-medium"
            >
              <MessagesSquare className="size-4" />
              crit
            </a>
          ) : (
            <span className="flex h-11 items-center justify-center rounded-card bg-fill/60 text-body text-fg-3">
              crit isn't running
            </span>
          )}
        </div>
      </div>
    </Sheet>
  )
}

/** The guided tour, in a sheet of its own nearly the full height: swipe or tap through its steps. */
function TourSheet({
  pr,
  prs,
  toast,
  onClose,
}: {
  pr: PrView
  prs: PrView[]
  toast: (m: string, tone?: 'ok' | 'error') => void
  onClose: () => void
}) {
  const [o, setO] = useState<Overlay | null>()
  const explaining = useAct(() => api(`/prs/${enc(pr.id)}/explain`, {}))
  useEffect(() => {
    api(`/prs/${enc(pr.id)}/explain`).then(
      (d: { overlay?: Overlay }) => setO(d.overlay ?? null),
      () => setO(null),
    )
  }, [pr.id, pr.explain?.endedAt])
  return (
    <Sheet
      tall
      onClose={onClose}
      title={
        <span className="block truncate text-reading font-semibold">
          <span className="font-mono text-fg-3">#{pr.number}</span> {pr.title}
        </span>
      }
    >
      <div data-noswipe className="-mx-5 -mb-5 h-full">
        {o === undefined ? (
          <div className="flex h-40 items-center justify-center">
            <Spinner size="lg" className="text-fg-3" />
          </div>
        ) : o === null ? (
          <Empty className="py-16" title="This explanation couldn't be loaded." />
        ) : (
          <Tour
            pr={pr}
            o={o}
            onExplain={() => void explaining.elsewhere(toast, 'Explaining the latest push')()}
            busy={pr.explain?.state === 'running'}
            prs={prs}
            toast={toast}
            onFinish={{ label: 'Done', go: () => history.back() }}
          />
        )}
      </div>
    </Sheet>
  )
}

// --- Agents: what they are doing and what they did ----------------------------------------------------------------------

function Agents({
  prs,
  tickets,
  alerts,
  now,
  onOpen,
  onMenu,
  machine,
}: {
  prs: PrView[]
  tickets: TicketView[]
  alerts: ReturnType<typeof useDeck>['alerts']
  now: number
  onOpen: (o: Open) => void
  onMenu: () => void
  machine?: string
}) {
  const [runs, setRuns] = useState<(RunEvent & { startedAt?: string })[]>()
  useEffect(() => {
    const get = () =>
      api('/runs?days=2').then(
        (r: { runs: RunEvent[] }) => setRuns(r.runs.slice(0, 40)),
        () => setRuns([]),
      )
    void get()
    const t = setInterval(get, 30_000)
    return () => clearInterval(t)
  }, [])
  const workingPrs = prs.filter(busyPr),
    workingTickets = tickets.filter((t) => t.busy)
  const news = alerts
    .filter((a) => !a.seen || a.at > a.seen)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 20)
  const openAlert = (a: (typeof alerts)[number]) => {
    if (a.kind === 'pr' || a.kind === 'ticket') onOpen({ kind: a.kind, id: a.target })
  }
  const tone = {
    done: 'bg-ok',
    failed: 'bg-fail',
    cancelled: 'bg-fg-4',
    interrupted: 'bg-wait',
    running: 'bg-run',
    queued: 'bg-fg-4',
  } as const
  return (
    <>
      <Head
        machine={machine}
        title="Agents"
        sub={`${workingPrs.length + workingTickets.length} at work · ${news.length} update${news.length === 1 ? '' : 's'}`}
        onMenu={onMenu}
      />
      <Section title="At work now" dot="bg-run" n={workingPrs.length + workingTickets.length}>
        {workingPrs.map((p) => (
          <Row
            key={p.id}
            onClick={() => onOpen({ kind: 'pr', id: p.id })}
            dot="bg-run animate-pulse"
            top={
              <>
                <span className="font-mono">#{p.number}</span>
                <span>{p.job?.kind}</span>
              </>
            }
            text={p.title}
            meta={
              <span>
                {p.job?.startedAt
                  ? `${statusMeta(p.status, p.mine).label} · since ${ago(p.job.startedAt, now)}`
                  : statusMeta(p.status, p.mine).label}
              </span>
            }
          />
        ))}
        {workingTickets.map((t) => (
          <Row
            key={t.id}
            onClick={() => onOpen({ kind: 'ticket', id: t.id })}
            dot="bg-run animate-pulse"
            top={<span className="font-mono">{t.id}</span>}
            text={t.title}
            meta={<span>{t.run?.phase ?? 'working'}</span>}
          />
        ))}
      </Section>
      <Section title="Updates" dot="bg-wait" n={news.length}>
        {news.map((a) => (
          <Row
            key={a.key}
            onClick={() => openAlert(a)}
            dot={a.updates.at(-1)?.tone === 'you' ? 'bg-wait' : a.updates.at(-1)?.tone === 'warn' ? 'bg-fail' : 'bg-ok'}
            top={<span>{ago(a.at, now)}</span>}
            text={a.title}
            meta={<span className="line-clamp-2">{a.updates.at(-1)?.text}</span>}
          />
        ))}
      </Section>
      <Section title="Recent runs" dot="bg-fg-4" n={runs?.length ?? 0}>
        {(runs ?? []).map((r) => (
          <Row
            key={`${r.entity}${r.id}${r.run}`}
            onClick={() => {
              if (r.entity === 'job' || r.entity === 'explain' || r.entity === 'op') onOpen({ kind: 'pr', id: r.id })
            }}
            dot={tone[r.to as keyof typeof tone] ?? 'bg-fg-4'}
            top={
              <>
                <span className="font-mono">{r.id.split('/').pop()}</span>
                <span>{r.kind ?? r.entity}</span>
              </>
            }
            text={`${r.to}${r.cause && r.cause !== r.to ? ` · ${r.cause}` : ''}`}
            meta={
              <>
                <span>{ago(r.at, now)}</span>
                {r.costUsd ? <span>${r.costUsd.toFixed(2)}</span> : null}
                {r.refused ? <span className="text-wait-text">{r.refused} refused</span> : null}
              </>
            }
          />
        ))}
      </Section>
      {runs === undefined && (
        <div className="flex justify-center py-8">
          <Spinner size="lg" className="text-fg-3" />
        </div>
      )}
      {runs && !runs.length && !workingPrs.length && !workingTickets.length && !news.length && (
        <Empty
          className="py-16"
          title="No agents at work"
          hint="Agents you start on tickets and pull requests, and what they did, show up here."
        />
      )}
    </>
  )
}

/** What the agent left running in the background, when there is any. */
function Bg({
  base,
  count,
  live,
  toast,
}: {
  base: string
  count: number
  live: boolean
  toast: (m: string, tone?: 'ok' | 'error') => void
}) {
  const v = useBackground(base, count, live)
  if (!v || (!v.tasks.length && !v.procs.length)) return null
  return (
    <div className="space-y-2">
      <p className="text-body font-semibold text-fg-3">Running in the background</p>
      <BackgroundList v={v} base={base} toast={toast} />
    </div>
  )
}

/** What an agent is doing right now: its last few steps, the newest at the bottom. */
function Live({ feed }: { feed: Activity[] }) {
  const since = feed.findLastIndex((a) => a.kind === 'section')
  const steps = feed
    .slice(since + 1)
    .filter((a) => a.kind === 'tool' || a.kind === 'text')
    .slice(-4)
  return (
    <div className="rounded-card bg-run/6 p-4 ring-1 ring-run/20">
      <ol className="space-y-1.5">
        {steps.length ? (
          steps.map((a, i) => (
            <li key={i} className={`line-clamp-2 text-body ${i === steps.length - 1 ? 'text-fg-1 ' : 'text-fg-3'}`}>
              {a.kind === 'tool' && <span className="mr-1.5 font-mono text-small text-run-text">{a.tool}</span>}
              {a.kind === 'tool' ? a.text : plain(a.text)}
            </li>
          ))
        ) : (
          <li className="text-body text-fg-3">Starting…</li>
        )}
      </ol>
    </div>
  )
}

/** The agent's last message, folded to a few lines; a tap shows it all. */
function Said({ text, at, now }: { text: string; at?: string; now: number }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded-card bg-fill/60 p-4 ring-1 ring-line ">
      <p className="mb-1.5 flex items-center gap-2 text-body font-semibold text-fg-3">
        <Bot className="size-4" />
        What the agent said<span className="ml-auto font-normal normal-case tracking-normal">{ago(at, now)}</span>
      </p>
      <div
        className={open ? '' : 'max-h-28 overflow-hidden [mask-image:linear-gradient(to_bottom,black_60%,transparent)]'}
      >
        <Md text={text} className="!text-reading [&_p]:!my-1" />
      </div>
      <Button variant="bare" onClick={() => setOpen(!open)} className="mt-1 text-body font-semibold text-accent-text">
        <Swap on={open} alt="Show less">
          Show all
        </Swap>
      </Button>
    </div>
  )
}

/** The rest, in one sheet: sync, auto-review, theme, the full desktop view, what today cost. */
function Menu({
  health,
  toast,
  onClose,
}: {
  health: ReturnType<typeof useDeck>['health']
  toast: (m: string, tone?: 'ok' | 'error') => void
  onClose: () => void
}) {
  const [theme, setTheme] = useTheme()
  const item = 'flex h-14 w-full items-center gap-3 px-4 text-left text-reading active:bg-hover'
  // both are writes: pending on their row, once, and a failure said under it (they had no error handling at all)
  const refresh = useAct(() => api('/poll', {}))
  // the server's answer is shown at once; the live health then says the same
  const [autoSaid, setAutoSaid] = useState<boolean>()
  useEffect(() => setAutoSaid(undefined), [health?.autoStart])
  const autoOn = autoSaid ?? health?.autoStart
  const auto = useAct((): Promise<{ autoStart: boolean }> => api('/auto-start', { on: !autoOn }), {
    apply: (h) => setAutoSaid(h.autoStart),
  })
  return (
    <Sheet onClose={onClose} title={<span className="text-title font-semibold">Concierge</span>}>
      <ol className="overflow-hidden rounded-card bg-fill/60 ring-1 ring-line [&>li+li]:border-t [&>li+li]:border-line">
        <li>
          <Btn variant="bare" why="none" act={refresh} icon={RefreshCw} iconClass="size-5 text-fg-3" className={item}>
            Refresh
            <span className="ml-auto text-body text-fg-3">
              {health?.lastPollAt ? `synced ${ago(health.lastPollAt, Date.now())}` : ''}
            </span>
          </Btn>
          <Why className="px-4 pb-2">{refresh.error}</Why>
        </li>
        <li>
          <Btn
            variant="bare"
            why="none"
            act={auto}
            disabled={!health}
            icon={Zap}
            iconClass={`size-5 ${autoOn ? 'fill-accent text-accent' : 'text-fg-3'}`}
            className={item}
          >
            Auto-review<span className="ml-auto text-body text-fg-3">{autoOn ? 'on' : 'off'}</span>
          </Btn>
          <Why className="px-4 pb-2">{auto.error}</Why>
        </li>
        <li>
          <Button variant="bare" className={item} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? <Sun className="size-5 text-fg-3" /> : <Moon className="size-5 text-fg-3" />}
            {theme === 'dark' ? 'Light theme' : 'Dark theme'}
          </Button>
        </li>
        <li>
          <a className={item} href="/?desktop=1">
            <Monitor className="size-5 text-fg-3" />
            The full desktop view
          </a>
        </li>
      </ol>
      {health && (
        <p className="flex items-center gap-2 px-1 pt-4 text-body text-fg-3">
          <CheckCheck className="size-4" />
          AI spend today ${health.spentToday.toFixed(2)}
          {health.settings.dailyBudgetUsd ? ` of $${health.settings.dailyBudgetUsd}` : ''}
        </p>
      )}
    </Sheet>
  )
}
