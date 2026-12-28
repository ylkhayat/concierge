// Live state: the PR list, the board, the machine's health, the alerts and the runs' feeds, as the event stream
// (/api/events) says them. They live in the one cache the reads live in (query.ts), under ['live', …]: a patch from
// the stream is written there, and each part of the page reads its own share through a selector, so a change to one
// PR draws that PR's row and page again and nothing else. Nothing here asks on a timer.
import { skipToken, useQueries, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import type { Alert } from '../server/alerts.ts'
import type { Notice } from '../server/notices.ts'
import {
  api,
  enc,
  knowReach,
  type Activity,
  type ExecView,
  type Health,
  type Me,
  type PrView,
  type TicketView,
} from './lib.ts'
import { offlineGate } from './liveCore.ts'
import { byFeed, grown, merged, patched, type Patch } from './liveState.ts'
import { queryClient, staleAll, staleNow } from './query.ts'
import { useScope } from './scope.ts'
import type { Signals } from '../shared/signals.ts'

/** Where each piece of live state is kept in the cache. */
export const LIVE = {
  prs: ['live', 'prs'],
  exec: ['live', 'exec'],
  health: ['live', 'health'],
  alerts: ['live', 'alerts'],
  signals: ['live', 'signals'],
  notices: ['live', 'notices'],
  connected: ['live', 'connected'],
  feed: (id: string) => ['live', 'feed', id],
} as const
const put = <T>(key: readonly unknown[], next: T | ((prev: T | undefined) => T | undefined)) => {
  queryClient.setQueryData<T>(key, next as never)
}

/**
 * The live event stream, shared by every tab (liveWorker.ts, a SharedWorker): it looks like an EventSource (onopen,
 * onerror, addEventListener, close), so the code below doesn't care. A browser without SharedWorker streams on its own.
 */
function liveEvents(
  scope?: string,
): Pick<EventSource, 'addEventListener' | 'close'> & { onopen: (() => void) | null; onerror: (() => void) | null } {
  const url = `/api/events${scope ? `?scope=${scope}` : ''}` // tabs share one stream per scope: the worker's name says which
  // (in the preview a page opened with ?mock=… or ?desk=n streams on its own: the mock knows it by its address, a worker
  // has none)
  const alone = import.meta.env.DEV && /[?&](mock|desk)=/.test(location.search)
  if (alone || typeof SharedWorker === 'undefined') return new EventSource(url) as never
  const t = Object.assign(new EventTarget(), {
    onopen: null as (() => void) | null,
    onerror: null as (() => void) | null,
    close: () => {},
  })
  let w: SharedWorker
  try {
    w = new SharedWorker(new URL('./liveWorker.ts', import.meta.url), {
      type: 'module',
      name: `concierge-live${scope ? `-${scope}` : ''}`,
    })
  } catch {
    return new EventSource(url) as never
  }
  w.port.onmessage = (m: MessageEvent<{ type: string; data?: string }>) => {
    const { type, data } = m.data
    if (type === 'open') t.onopen?.()
    if (type === 'error') t.onerror?.()
    t.dispatchEvent(new MessageEvent(type, { data }))
  }
  w.port.start()
  t.close = () => {
    w.port.postMessage('bye')
    w.port.close()
  }
  return t as never
}

/** Listen to the stream for `scope` and keep the cache as it says. Returns how to stop. */
function connect(scope: string | undefined): () => void {
  const es = liveEvents(scope)
  staleNow(['/runs']) // what was read in the other scope
  // up at once, down only if it lasts: a stream that comes back within a couple of seconds never shows Offline
  const link = offlineGate((up) => put(LIVE.connected, up))
  es.onopen = () => link.up()
  es.onerror = () => link.down()
  es.addEventListener('prs', (e) => put(LIVE.prs, JSON.parse(e.data) as PrView[])) // the whole list, when this page connects
  // then only what changed: the PRs that did, the ones that went, and the list's order
  es.addEventListener('prs-patch', (e) => {
    staleNow(['/load', '/runs'])
    const p = JSON.parse(e.data) as Patch<PrView>
    put<PrView[]>(LIVE.prs, (prev) => patched(prev ?? [], p))
  })
  // what the stream's own events imply changed elsewhere, and what the server says changed ('stale'): read again now
  es.addEventListener('stale', (e) => staleNow(JSON.parse(e.data)))
  es.addEventListener('health', (e) => {
    put(LIVE.health, JSON.parse(e.data) as Health)
    staleNow(['/load', '/providers', '/models', '/usage/accounts', '/machines', '/infra', '/update'])
  })
  es.addEventListener('exec', (e) => {
    put(LIVE.exec, JSON.parse(e.data) as ExecView)
    staleNow(['/stacks/drive', '/load', '/runs'])
  })
  // then only what changed: the tickets that did, the ones that went, their order, and the rest of the board if it moved
  es.addEventListener('exec-patch', (e) => {
    staleNow(['/stacks/drive', '/load', '/runs'])
    const { meta, ...p } = JSON.parse(e.data) as Patch<TicketView> & { meta?: Omit<ExecView, 'tickets'> }
    put<ExecView>(LIVE.exec, (prev) => (prev ? { ...prev, ...meta, tickets: patched(prev.tickets, p) } : prev))
  })
  es.addEventListener('signals', (e) => put(LIVE.signals, JSON.parse(e.data) as Signals))
  es.addEventListener('notices', (e) => put(LIVE.notices, JSON.parse(e.data) as Notice[]))
  es.addEventListener('alerts', (e) => put(LIVE.alerts, JSON.parse(e.data) as Alert[]))
  // a run's lines arrive many a second: gathered, and applied a few times a second, so a feed is drawn once for a
  // burst instead of once a line. Only feeds already read are kept (one never opened is read whole when it opens)
  let lines: { id: string; a: Activity }[] = [],
    flush: ReturnType<typeof setTimeout> | undefined
  const stale = new Set<string>()
  es.addEventListener('activity', (e) => {
    const x = JSON.parse(e.data) as { id: string; a: Activity }
    lines.push(x)
    stale.add(x.id.startsWith('exec:') ? `/exec/${x.id.slice(5)}/` : `/prs/${encodeURIComponent(x.id)}/background`)
    flush ??= setTimeout(() => {
      flush = undefined
      const got = lines
      lines = []
      staleNow([...stale])
      stale.clear()
      for (const [id, add] of byFeed(got)) {
        const had = peekFeed(id)
        if (had) put(LIVE.feed(id), grown(had, add))
        reading.get(id)?.push(...add)
      }
    }, 200)
  })
  // The feeds kept from before aren't followed on this stream (the server sends a run's lines only to the pages that
  // read its feed with the stream's id): the ones on screen are read again now, the others forgotten, so each is read
  // whole when it is opened again
  const refollow = () => {
    queryClient.removeQueries({ queryKey: ['live', 'feed'], predicate: (q) => !onScreen.has(q.queryKey[2] as string) })
    for (const id of onScreen.keys()) void readFeed(id).catch(() => {})
  }
  // the stream's id (its first word, and again after every drop)
  es.addEventListener('hello', (e) => {
    streamId = (e as MessageEvent<string>).data
    refollow()
  })
  // back after a drop: the stream resumed where it stopped (the server sent the patches missed, and what changed), and the
  // open feeds are read again, since the lines said meanwhile aren't remembered
  es.addEventListener('open', refollow)
  // the server couldn't resume it (it restarted, or the drop was long): the lists come in whole, and every read on screen
  // is read again too, since what the server said changed while this page wasn't listening is lost
  es.addEventListener('resync', staleAll)
  // something was just said to an agent: the open feeds read again, whatever the live stream is doing
  const reread = () => {
    for (const id of onScreen.keys()) void readFeed(id).catch(() => {})
  }
  addEventListener('feed-reread', reread)
  return () => {
    es.close()
    link.stop()
    if (flush) clearTimeout(flush)
    removeEventListener('feed-reread', reread)
  }
}

/** The page's one live connection: call it once, at the top (the desktop app, the phone's). Switching this machine /
 *  fleet reconnects with the other lists. */
export function useStream() {
  const scope = useScope().chosen
  useEffect(() => connect(scope), [scope])
}

// ── reading it ───────────────────────────────────────────────────────────────────────────────────────────────────────
// A part of the page reads through a selector and is drawn again only when what its selector gives back changes
// (compared by content: react-query's structural sharing), not for every event on the stream.
const useKept = <T, R = T>(key: readonly unknown[], select?: (d: T) => R): R | undefined =>
  useQuery<T, Error, R>({ queryKey: key, queryFn: skipToken, select }).data

/** The PR list (undefined until the stream said it). */
export const usePrs = () => useKept<PrView[]>(LIVE.prs)
/** Something worked out from the PR list: one PR, a count, the ones of a repository. */
export const usePrsOf = <R>(select: (prs: PrView[]) => R) => useKept(LIVE.prs, select)
/** The board: the tickets and what Ship is set up with. */
export const useExec = () => useKept<ExecView>(LIVE.exec)
export const useExecOf = <R>(select: (exec: ExecView) => R) => useKept(LIVE.exec, select)
export const useHealth = () => useKept<Health>(LIVE.health)
export const useHealthOf = <R>(select: (health: Health) => R) => useKept(LIVE.health, select)
const NO_ALERTS: Alert[] = []
export const useAlerts = () => useKept<Alert[]>(LIVE.alerts) ?? NO_ALERTS
/** The last things that were news (server/notices.ts); undefined until the stream says. */
export const useNotices = () => useKept<Notice[]>(LIVE.notices)
/** The signals (signals.ts reads one by its name). */
export const useSignalsOf = <R>(select: (s: Signals) => R) => useKept(LIVE.signals, select)
/** Whether the stream is up. */
export const useConnected = () => useKept<boolean>(LIVE.connected) ?? false
/** Something worked out from the PR list and the board together (what a frame around both shows: counts, what is open). */
export function useLists<R>(combine: (prs: PrView[] | undefined, exec: ExecView | undefined) => R): R {
  return useQueries({
    queries: [
      { queryKey: LIVE.prs, queryFn: skipToken },
      { queryKey: LIVE.exec, queryFn: skipToken },
    ],
    combine: (r) => combine(r[0].data as PrView[] | undefined, r[1].data as ExecView | undefined),
  })
}
/** The lists as they are now, for a handler (a key press, a tool call): reading them this way draws nothing again. */
export const livePrs = () => queryClient.getQueryData<PrView[]>(LIVE.prs)
export const liveExec = () => queryClient.getQueryData<ExecView>(LIVE.exec)

/** Who you are on GitHub, and how this page reaches the server's machine. */
export const useMe = () =>
  useQuery<Me>({
    queryKey: ['/me'],
    queryFn: () =>
      api('/me').then((m: Me) => {
        knowReach(m.reach)
        return m
      }),
    staleTime: Infinity,
  }).data

// ── feeds ────────────────────────────────────────────────────────────────────────────────────────────────────────────
// A run's feed is kept under ['live', 'feed', <key>] once it was read, and the stream's lines are added to the ones
// kept. "ticket:<id>" is a ticket's whole timeline, "exec:<run>" one run's feed, "visuals:<pr>" the conversation about
// a PR's screens (Design); anything else is a PR's
const NO_LINES: Activity[] = []
/** A feed as it is kept, if it is. */
export const peekFeed = (id: string) => queryClient.getQueryData<Activity[]>(LIVE.feed(id))
// the feeds on screen, by how many parts show each: the ones read again when the stream comes back
const onScreen = new Map<string, number>()
// the feeds being read for the first time: the page says it is loading instead of "nothing ran yet" until they land
const loadingFeeds = new Set<string>()
function loadingFeed(key: string, on: boolean) {
  if (on) loadingFeeds.add(key)
  else loadingFeeds.delete(key)
  dispatchEvent(new Event('feed-loading'))
}
/** Whether an item's feed is still being read for the first time. */
export function useFeedLoading(key: string) {
  const [on, setOn] = useState(() => loadingFeeds.has(key))
  useEffect(() => {
    const f = () => setOn(loadingFeeds.has(key))
    f()
    addEventListener('feed-loading', f)
    return () => removeEventListener('feed-loading', f)
  }, [key])
  return on
}
// the feeds whose first read failed, and why: nothing is known of them, so the page never says "nothing has run"
const failedFeeds = new Map<string, Error>()
/** Why an item's feed could not be read (nothing of it is here), and the way to read it again. */
export function useFeedFailed(key: string): { error?: Error; again: () => void } {
  const [error, setError] = useState(() => failedFeeds.get(key))
  useEffect(() => {
    const f = () => setError(failedFeeds.get(key))
    f()
    addEventListener('feed-loading', f)
    return () => removeEventListener('feed-loading', f)
  }, [key])
  return { error, again: () => openFeed(key) }
}
/** Read a feed for the part of the page that shows it, saying that it loads and, if it fails, why. */
function openFeed(id: string) {
  failedFeeds.delete(id)
  loadingFeed(id, !peekFeed(id))
  void readFeed(id)
    .catch((e: Error) => {
      if (!peekFeed(id)) failedFeeds.set(id, e)
    })
    .finally(() => loadingFeed(id, false))
}
const feedUrl = (key: string) =>
  key.startsWith('ticket:')
    ? `/exec/tickets/${key.slice(7)}/activity`
    : key.startsWith('exec:')
      ? `/exec/${key.slice(5)}/activity`
      : key.startsWith('visuals:')
        ? `/visuals/${enc(key.slice(8))}/activity`
        : key.startsWith('setup:')
          ? `/visuals/setup/${key.slice(6)}/activity`
          : /^design-(components|tokens):/.test(key)
            ? `/visuals/chat/${key.slice(7, key.indexOf(':'))}/${key.slice(key.indexOf(':') + 1)}/activity`
            : `/prs/${enc(key)}/activity`
const prefetching = new Set<string>()
// the lines that came over the live stream while a feed was being read: the answer was made before them, so they are
// put back after it (they were lost: the answer replaced the feed, and the run's newest lines vanished until the next)
const reading = new Map<string, Activity[]>()
const TAIL = 600 // an item opens with about its last 600 lines (whole runs); "Show earlier" reads the rest
// this page's live stream, by the id the server gave it: a feed read with it is one the stream then keeps up to date
// (the server sends a run's lines only to the pages that read its feed)
let streamId: string | undefined
const followed = (url: string, id: string) =>
  streamId ? `${url}${url.includes('?') ? '&' : '?'}sid=${streamId}&watch=${encodeURIComponent(id)}` : url
const tailed = (id: string) =>
  followed(
    id.startsWith('ticket:') || id.startsWith('exec:') || !/^[a-z-]+:/.test(id)
      ? `${feedUrl(id)}?tail=${TAIL}`
      : feedUrl(id),
    id,
  )
const KEPT = 30 // feeds kept that nothing shows: the oldest goes past it, so a long day doesn't keep every feed it ever read
function keepFeed(id: string, f: Activity[]) {
  put(LIVE.feed(id), f)
  const idle = queryClient
    .getQueryCache()
    .findAll({ queryKey: ['live', 'feed'] })
    .filter((q) => !onScreen.has(q.queryKey[2] as string) && q.queryKey[2] !== id)
  if (idle.length >= KEPT)
    for (const q of idle.sort((a, b) => a.state.dataUpdatedAt - b.state.dataUpdatedAt).slice(0, idle.length - KEPT + 1))
      queryClient.removeQueries({ queryKey: q.queryKey, exact: true })
}
/** The whole of a feed, when its earlier part is asked for (ActivityFeed's "Show earlier"). */
export function wholeFeed(id: string) {
  return api(followed(feedUrl(id), id)).then((f: Activity[]) => {
    keepFeed(id, f)
    return f
  })
}
/** Read a feed's newest part, into the cache, keeping what arrived live meanwhile. */
function readFeed(id: string): Promise<Activity[]> {
  const since: Activity[] = reading.get(id) ?? []
  reading.set(id, since)
  return api(tailed(id))
    .then((got: Activity[]) => {
      const whole = merged(id, got, since)
      keepFeed(id, whole)
      return whole
    })
    .finally(() => {
      if (reading.get(id) === since) reading.delete(id)
    })
}
/** An item's feed into the cache before it opens (a pointer resting on its row), so it opens whole instead of blank
 * for the time the fetch takes. Opening still fetches it fresh. */
export function prefetchFeed(key: string) {
  if (peekFeed(key) || prefetching.has(key)) return
  prefetching.add(key)
  readFeed(key)
    .catch(() => {})
    .finally(() => prefetching.delete(key))
}
/**
 * One item's feed, for the part of the page that shows it: what is kept at once (so going back to an item shows its
 * feed in the same frame), read fresh as it opens, and from then on the stream's lines as they come. A page kept
 * alive but hidden stops listening, and reads again when it is shown.
 */
export function useFeed(id: string | undefined): Activity[] {
  useEffect(() => {
    if (!id) return
    onScreen.set(id, (onScreen.get(id) ?? 0) + 1)
    openFeed(id)
    return () => {
      const n = (onScreen.get(id) ?? 1) - 1
      if (n > 0) onScreen.set(id, n)
      else onScreen.delete(id)
    }
  }, [id])
  return useKept<Activity[]>(LIVE.feed(id ?? '')) ?? NO_LINES
}

/**
 * Everything live at once, for a page that draws itself whole from it (the phone's app). `key`: whose feed to read;
 * given as a function of the board, it is worked out from the board as it is in this render. The desktop app reads
 * each piece where it is shown instead (the hooks above).
 */
export function useDeck(key: string | undefined | ((exec?: ExecView) => string | undefined)) {
  useStream()
  const me = useMe(),
    prs = usePrs(),
    health = useHealth(),
    connected = useConnected(),
    exec = useExec(),
    alerts = useAlerts()
  const selected = typeof key === 'function' ? key(exec) : key
  const feed = useFeed(selected)
  // one item's feed, right from the render that opens it: the open one's, else what is kept
  const feedOf = (k: string) => (k === selected ? feed : (peekFeed(k) ?? NO_LINES))
  return { me, prs, health, connected, feed, feedOf, exec, alerts }
}
