// Concierge on a phone, as an iOS app: five tabs (Inbox, Tickets, PRs, Read, Agents) in a tab bar, each a page with a
// large title that folds into a glass bar; a tap on a row pushes its page from the right (‹ Back, or a swipe from the
// left edge, goes back); a row swipes left for its actions; pull down to read the lists again; the menu and the tour
// are sheets, and Standup is a page the menu opens. The pages are files of their own (InboxTab, TicketsTab, PrsTab,
// ReadTab, AgentsTab, PrPage, TicketPage, StandupPage); their parts are kit.tsx and Sheet.tsx, their look ios.css.
import { BookOpen, Bot, GitPullRequest, Inbox, Ticket as TicketIcon } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Toaster } from 'sonner'
import { toast, TOASTER } from '../toast.ts'
import { useAct } from '../act.ts'
import { api, useDeck, useNow, useTheme } from '../lib.ts'
import { staleAll } from '../query.ts'
import { Empty } from '../design/Empty.tsx'
import { Screen, TabBar, Tap, type BackTo, type TabDef } from './kit.tsx'
import { addressOf, back, backToRoot, begin, instead, openedBy, push, TAB_OF, type Tab } from './nav.ts'
import { keep, kept, MenuSheet, repoOf, TourSheet, type Open } from './parts.tsx'
import { InboxTab } from './InboxTab.tsx'
import { TicketsTab } from './TicketsTab.tsx'
import { PrsTab } from './PrsTab.tsx'
import { ReadPage, ReadTab } from './ReadTab.tsx'
import { StandupPage } from './StandupPage.tsx'
import { AgentsTab } from './AgentsTab.tsx'
import { PrPage } from './PrPage.tsx'
import { TicketPage } from './TicketPage.tsx'
import './ios.css'

const TITLE: Record<Tab, string> = {
  inbox: 'Inbox',
  tickets: 'Tickets',
  prs: 'Pull requests',
  read: 'Read',
  agents: 'Agents',
}
/** The tab you were on; the Inbox the first time (and for a tab there is no more). */
const keptTab = (): Tab => {
  const t = kept<Tab>('m-tab', 'inbox')
  return t in TITLE ? t : 'inbox'
}
/** A page pushed over the tab: `from` is where an edge swipe let it go, so it leaves from there. */
type Entry = Open & { key: number; leaving?: boolean; from?: number }
let seq = 0
const LEAVE = 400 // ms a page takes to leave (ios.css --ios-dur)

export function MobileApp() {
  const [theme, setTheme] = useTheme() // here, so the app follows the phone's light and dark while it is open
  const [first] = useState(() => openedBy(location.pathname, location.hash)) // what the address asked for
  const [tab, setTabState] = useState<Tab>(() => first.tab ?? keptTab())
  const [stack, setStack] = useState<Entry[]>(() => (first.at ? [{ ...first.at, key: 0 }] : []))
  const [menu, setMenu] = useState(false)
  const [tour, setTour] = useState<string>()
  const [top, setTop] = useState(0) // the tab tapped again at its root: its page scrolls to the top
  const [edge, setEdgeState] = useState<number>() // how far the top page is dragged from the left edge
  const edgeAt = useRef<number>(undefined)
  const setEdge = (x: number | undefined) => setEdgeState((edgeAt.current = x))
  const live = stack.filter((e) => !e.leaving)
  const head = live.at(-1)
  const { me, prs, exec, alerts, health, feed, feedOf } = useDeck(
    head?.kind === 'pr' ? head.id : head?.kind === 'ticket' ? `ticket:${head.id}` : undefined,
  )
  const now = useNow()
  const tickets = exec?.tickets ?? []

  const pop = (key: number) => {
    const from = edgeAt.current
    setStack((s) => s.map((e) => (e.key === key ? { ...e, leaving: true, from } : e)))
    setEdge(undefined)
    setTimeout(() => setStack((s) => s.filter((e) => e.key !== key)), LEAVE)
  }
  const open = (o: Open) => {
    const e = { ...o, key: ++seq }
    setStack((s) => [...s, e])
    push(() => pop(e.key), addressOf(o))
  }
  useEffect(() => {
    if (first.at) begin(() => pop(0), addressOf(tab), addressOf(first.at)) // the page the address opened gets its place in the history
    // a link followed while the app is open changes the address alone: an entry with no state of ours
    const linked = () => {
      if (history.state) return
      const to = openedBy(location.pathname, location.hash)
      if (to.tab) setTabState(to.tab)
      if (!to.at) return
      const e = { ...to.at, key: ++seq }
      setStack((s) => [...s.filter((x) => x.leaving), e])
      begin(() => pop(e.key), addressOf(TAB_OF[e.kind]), addressOf(to.at))
    }
    addEventListener('hashchange', linked)
    return () => removeEventListener('hashchange', linked)
  }, []) // once: what it calls holds nothing of a render
  const setTab = (t: Tab) => {
    if (t === tab) {
      if (live.length) backToRoot()
      else setTop((n) => n + 1)
      return
    }
    setStack([])
    backToRoot(addressOf(t))
    setTabState(t)
    keep('m-tab', t)
  }
  const openMenu = () => {
    setMenu(true)
    push(() => setMenu(false))
  }
  const openStandup = () => {
    const e: Entry = { kind: 'standup', id: '', key: ++seq }
    setStack((s) => [...s, e])
    instead(() => pop(e.key), addressOf(e))
  }
  // pull to refresh: the server reads GitHub and Linear now, and every list on screen is read again
  const polling = useAct(() => api('/poll', {}))
  const refresh = () => {
    staleAll()
    return polling.elsewhere(toast)()
  }

  const tabs: TabDef<Tab>[] = [
    { id: 'inbox', icon: Inbox, label: 'Inbox', signal: { name: 'waiting-on-you' } },
    {
      id: 'tickets',
      icon: TicketIcon,
      label: 'Tickets',
      signal: { name: 'waiting-on-you', scope: { list: 'ticket' } },
    },
    { id: 'prs', icon: GitPullRequest, label: 'PRs', signal: { name: 'waiting-on-you', scope: { list: 'pr' } } },
    { id: 'read', icon: BookOpen, label: 'Read', signal: { name: 'to-read' } },
    { id: 'agents', icon: Bot, label: 'Agents', signal: { name: 'working' }, tone: 'run' },
  ]

  const openId = (kind: Open['kind']) => (id: string) => open({ kind, id })
  const common = { now, toast, onMenu: openMenu, onRefresh: refresh, machine: me?.machine, top }
  const root =
    tab === 'inbox' ? (
      <InboxTab onOpen={open} {...common} />
    ) : tab === 'tickets' ? (
      <TicketsTab tickets={exec?.tickets} onOpen={openId('ticket')} {...common} />
    ) : tab === 'prs' ? (
      <PrsTab prs={prs} onOpen={openId('pr')} {...common} />
    ) : tab === 'read' ? (
      <ReadTab prs={prs} tickets={tickets} onOpen={openId('read')} {...common} />
    ) : (
      <AgentsTab prs={prs} tickets={tickets} alerts={alerts} onOpen={open} {...common} />
    )

  /** The name a page goes by in the "‹ Back" of the page over it. */
  const titleOf = (e?: Entry) => {
    if (!e) return TITLE[tab]
    if (e.kind === 'ticket') return e.id
    if (e.kind === 'standup') return 'Standup'
    const p = prs?.find((x) => x.id === e.id)
    return e.kind === 'read' ? 'Read' : p ? `${repoOf(p)}#${p.number}` : 'Back'
  }
  const page = (e: Entry, i: number): ReactNode => {
    const backTo: BackTo = { label: titleOf(stack[i - 1]), onBack: back }
    if (e.kind === 'standup')
      return <StandupPage tickets={tickets} toast={toast} back={backTo} onOpen={openId('ticket')} />
    const f = e === head ? feed : feedOf(e.kind === 'ticket' ? `ticket:${e.id}` : e.id)
    if (e.kind === 'ticket') {
      const t = tickets.find((x) => x.id === e.id)
      if (t)
        return <TicketPage t={t} prs={prs ?? []} feed={f} now={now} toast={toast} back={backTo} onPr={openId('pr')} />
    } else {
      const pr = prs?.find((x) => x.id === e.id)
      if (pr && e.kind === 'read')
        return (
          <ReadPage
            pr={pr}
            prs={prs!}
            tickets={tickets}
            toast={toast}
            back={backTo}
            onNext={(id) => setStack((s) => s.map((x) => (x.key === e.key ? { ...x, id } : x)))}
          />
        )
      if (pr)
        return (
          <PrPage
            pr={pr}
            prs={prs ?? []}
            feed={f}
            now={now}
            toast={toast}
            back={backTo}
            onTour={() => {
              setTour(pr.id)
              push(() => setTour(undefined))
            }}
            onTicket={openId('ticket')}
          />
        )
    }
    const read = e.kind === 'ticket' ? exec : prs // its list is in, and it isn't there
    return (
      <Screen name="" back={backTo}>
        <Empty
          className="py-16"
          title={read ? 'It is gone' : 'Loading…'}
          hint={read ? 'It closed or moved.' : undefined}
        />
      </Screen>
    )
  }

  const tourPr = tour ? prs?.find((p) => p.id === tour) : undefined
  const topKey = head?.key
  return (
    <div className="ios">
      <div className="ios-stack">
        <Page under={live.length > 0} underDx={live.length === 1 ? edge : undefined}>
          {root}
        </Page>
        {stack.map((e, i) => {
          const isTop = e.key === topKey
          const under = !e.leaving && !isTop
          const nextLive = live[live.indexOf(e) + 1]
          return (
            <Page
              key={e.key}
              pushed
              leaving={e.leaving}
              from={e.from}
              under={under}
              dx={isTop ? edge : undefined}
              underDx={under && nextLive?.key === topKey ? edge : undefined}
              onDrag={isTop ? setEdge : undefined}
            >
              {page(e, i)}
            </Page>
          )
        })}
      </div>
      <TabBar tabs={tabs} value={tab} onChange={setTab} />
      <Late on={!prs} />
      <MenuSheet open={menu} health={health} theme={theme} setTheme={setTheme} onStandup={openStandup} />
      <TourSheet pr={tourPr} prs={prs ?? []} toast={toast} />
      <Toaster
        position="top-center"
        theme={document.documentElement.classList.contains('dark') ? 'dark' : 'light'}
        offset={56}
        {...TOASTER}
      />
    </div>
  )
}

/** A page of the stack: the tab's root, or one pushed over it. The top pushed page goes back with a drag from the
 *  left edge (the page under it follows, from a third behind); let go past a third of the width, or flung, it leaves. */
function Page({
  pushed,
  leaving,
  under,
  from,
  dx,
  underDx,
  onDrag,
  children,
}: {
  pushed?: boolean
  leaving?: boolean
  under?: boolean
  from?: number
  dx?: number
  underDx?: number
  onDrag?: (x: number | undefined) => void
  children: ReactNode
}) {
  const g = useRef<{ x0: number; y0: number; dir?: 'x'; last: number; lt: number; v: number }>(undefined)
  const swipe =
    pushed && onDrag
      ? {
          onPointerDown: (e: React.PointerEvent) => {
            if (e.button !== 0 || e.clientX > 24) return
            g.current = { x0: e.clientX, y0: e.clientY, last: e.clientX, lt: Date.now(), v: 0 }
          },
          onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
            const s = g.current
            if (!s) return
            const x = e.clientX - s.x0,
              y = e.clientY - s.y0
            if (!s.dir) {
              if (x > 8 && x > Math.abs(y)) {
                s.dir = 'x'
                e.currentTarget.setPointerCapture(e.pointerId)
              } else if (Math.abs(y) > 8) g.current = undefined
              return
            }
            const t = Date.now()
            s.v = (e.clientX - s.last) / Math.max(1, t - s.lt)
            s.last = e.clientX
            s.lt = t
            onDrag(Math.max(0, x))
          },
          onPointerUp: (e: React.PointerEvent) => {
            const s = g.current
            g.current = undefined
            if (!s?.dir) return
            const x = e.clientX - s.x0
            if (x > innerWidth * 0.35 || s.v > 0.5) back()
            else onDrag(undefined)
          },
          onPointerCancel: () => {
            g.current = undefined
            onDrag(undefined)
          },
        }
      : {}
  const at = leaving ? from : dx
  return (
    <div
      className="ios-screen"
      data-pushed={pushed ? '' : undefined}
      data-leaving={leaving ? '' : undefined}
      data-under={under ? '' : undefined}
      data-dragging={dx !== undefined && !leaving ? '' : undefined}
      data-dragging-under={underDx !== undefined ? '' : undefined}
      aria-hidden={under || leaving || undefined}
      style={
        at !== undefined
          ? { translate: `${at}px 0` }
          : underDx !== undefined
            ? { translate: `${-30 * (1 - Math.min(1, underDx / innerWidth))}% 0` }
            : undefined
      }
      {...swipe}
    >
      {children}
    </div>
  )
}

/** Before the first read lands, after a few seconds: the plain truth (the stream reconnects by itself). */
function Late({ on }: { on: boolean }) {
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!on) return setLate(false)
    const t = setTimeout(() => setLate(true), 8000)
    return () => clearTimeout(t)
  }, [on])
  if (!late) return null
  return (
    <div className="ios-chatbar" style={{ position: 'fixed', zIndex: 31 }}>
      <div className="flex items-center gap-3 px-1">
        <p className="flex-1 ios-sub ios-dim">Concierge isn’t answering. It keeps trying.</p>
        <Tap className="ios-navbtn ios-headline" onClick={() => location.reload()}>
          Reload
        </Tap>
      </div>
    </div>
  )
}
