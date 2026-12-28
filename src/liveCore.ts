// What the live worker (liveWorker.ts) does, with the browser taken out so it can be tested: one event stream held for
// every tab, the latest PR list, board, health and alerts kept (patches applied as they come), and what is sent to the
// tabs. It remembers the id of the last event it got and says it when it opens the stream again (?last=), so the server
// sends what was missed ('resync' when it can't); and it opens the stream again when nothing was heard for a while
// (the server says 'ping' every 20 s, so a quiet stream is a dead one: a proxy that dropped it without telling anyone).
import { patched } from './liveState.ts'

export type Msg = { type: string; data?: string }
/** What of an EventSource this needs (and what a test can stand in for). */
export type Source = {
  readyState: number
  onopen: (() => void) | null
  onerror: (() => void) | null
  addEventListener(name: string, fn: (e: MessageEvent<string>) => void): void
  close(): void
}
export const CLOSED = 2 // EventSource.CLOSED

/** How long without a word (an event or the server's ping) before the stream is taken for dropped. */
export const SILENT_MS = 60_000
/** A drop that is over in this long is not shown (the page says Offline after it, not before). */
export const OFFLINE_AFTER_MS = 2000

const NAMES = [
  'hello',
  'prs',
  'prs-patch',
  'exec',
  'exec-patch',
  'signals',
  'notices',
  'health',
  'alerts',
  'activity',
  'stale',
  'resync',
]

export function createLive(o: {
  scope?: string
  open: (url: string) => Source
  send: (m: Msg) => void
  silentMs?: number
}) {
  const silentMs = o.silentMs ?? SILENT_MS
  let es: Source | undefined
  let open = false
  let prs: { id: string }[] | undefined, exec: { tickets: { id: string }[] } | undefined
  let health: string | undefined, alerts: string | undefined, signals: string | undefined, notices: string | undefined
  let hello: string | undefined // this stream's id (the server's first word): the tabs read their feeds with it
  let lastId: string | undefined // the id of the last event that had one: what the server resumes from
  let wait = 1000,
    retry: ReturnType<typeof setTimeout> | undefined,
    watchdog: ReturnType<typeof setTimeout> | undefined

  const urlNow = () => {
    const q = [o.scope && `scope=${o.scope}`, lastId && `last=${encodeURIComponent(lastId)}`].filter(Boolean)
    return `/api/events${q.length ? `?${q.join('&')}` : ''}`
  }
  const heard = () => {
    clearTimeout(watchdog)
    watchdog = setTimeout(() => {
      // nothing for too long: say so, and open the stream anew (its id is kept, so it resumes)
      down()
      reopen()
    }, silentMs)
  }
  const down = () => {
    if (open) o.send({ type: 'error' })
    open = false
  }
  const reopen = () => {
    clearTimeout(retry)
    retry = undefined
    es?.close()
    start()
  }
  function start() {
    const mine = (es = o.open(urlNow()))
    heard()
    mine.onopen = () => {
      if (es !== mine) return
      open = true
      wait = 1000
      heard()
      o.send({ type: 'open' })
    }
    mine.onerror = () => {
      if (es !== mine) return
      open = false
      o.send({ type: 'error' })
      // The browser retries a dropped stream by itself (and says the last id itself), but gives up for good (CLOSED) when
      // the answer was an error (a 502 from the proxy while the server restarts, a 404 mid-deploy). Then nothing would
      // ever connect again, for every tab at once: so a closed stream is opened anew, after a wait that grows to 15 s.
      if (mine.readyState === CLOSED && !retry) {
        retry = setTimeout(() => {
          retry = undefined
          if (es === mine) start()
        }, wait)
        wait = Math.min(wait * 2, 15000)
      }
    }
    for (const name of NAMES) {
      mine.addEventListener(name, (e) => {
        if (es !== mine) return
        heard()
        const data = e.data
        if (e.lastEventId) lastId = e.lastEventId
        if (name === 'hello') hello = data
        else if (name === 'resync')
          prs = exec = undefined // what comes next is whole; a patch can't land on what was before
        else if (name === 'prs') prs = JSON.parse(data)
        else if (name === 'prs-patch' && prs) prs = patched(prs, JSON.parse(data))
        else if (name === 'exec') exec = JSON.parse(data)
        else if (name === 'exec-patch' && exec) {
          const d = JSON.parse(data)
          exec = { ...exec, ...d.meta, tickets: patched(exec.tickets, d) }
        } else if (name === 'health') health = data
        else if (name === 'alerts') alerts = data
        else if (name === 'signals') signals = data
        else if (name === 'notices') notices = data
        o.send({ type: name, data })
      })
    }
    mine.addEventListener('ping', () => {
      if (es === mine) heard()
    })
  }
  return {
    start,
    lastId: () => lastId,
    /** What is current, for a tab that just opened: it starts where the others are. */
    current(): Msg[] {
      const m: Msg[] = []
      if (open) m.push({ type: 'open' })
      if (hello) m.push({ type: 'hello', data: hello })
      if (prs) m.push({ type: 'prs', data: JSON.stringify(prs) })
      if (exec) m.push({ type: 'exec', data: JSON.stringify(exec) })
      if (signals) m.push({ type: 'signals', data: signals })
      if (notices) m.push({ type: 'notices', data: notices })
      if (health) m.push({ type: 'health', data: health })
      if (alerts) m.push({ type: 'alerts', data: alerts })
      return m
    },
  }
}

/**
 * Whether the page says it is connected: going up is at once, going down only if it lasts (a stream that comes back
 * within `ms` never shows Offline, so the status doesn't flicker and nothing under it moves).
 */
export function offlineGate(set: (connected: boolean) => void, ms = OFFLINE_AFTER_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined
  return {
    up() {
      clearTimeout(timer)
      timer = undefined
      set(true)
    },
    down() {
      timer ??= setTimeout(() => {
        timer = undefined
        set(false)
      }, ms)
    },
    stop() {
      clearTimeout(timer)
      timer = undefined
    },
  }
}
