// What a Publish button goes through after its second press, as a machine without React (publishing.test.ts). The
// press's own answer only says that the land started; the land ends later, and the server says so on the pull request.
// So: sent (the press is on its way, or the land has not shown yet), running (the server says it lands), published (it
// was seen to end: said for a moment, then the button goes or offers what is left), refused (back to rest, with why).
import { armMachine } from './confirm.ts'

type Timers = { set: (f: () => void, ms: number) => unknown; clear: (t: unknown) => void }
const clock: Timers = {
  set: (f, ms) => setTimeout(f, ms),
  clear: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
}
export type Phase = 'rest' | 'sent' | 'running' | 'published'
export type Sent = { phase: Phase; did?: string; error?: string }
/** What the server says of it now (shared/publish.ts publishOf); nothing: there is nothing left to publish. */
type Seen = { did: string; running?: boolean; failed?: string } | undefined

export const SAID_MS = 5000 // how long "Published" stays
export const QUIET_MS = 8000 // a land that started and never showed was over before the page heard of it

export function publishMachine(emit: (s: Sent) => void, timers: Timers = clock) {
  let s: Sent = { phase: 'rest' }
  let seen: Seen,
    did: string | undefined, // what this press sends, kept from before: what is held is gone once it has landed
    answered = false,
    t: unknown
  const set = (next: Sent) => {
    timers.clear(t)
    s = next
    emit(s)
  }
  const published = () => {
    set({ phase: 'published', did })
    t = timers.set(() => set({ phase: 'rest' }), SAID_MS)
  }
  return {
    /** The second press. */
    sent() {
      did = seen?.did
      answered = false
      set({ phase: 'sent' })
    },
    /** The server took it. */
    answered() {
      if (s.phase !== 'sent') return
      answered = true
      if (!seen) return published()
      t = timers.set(() => (seen?.failed ? set({ phase: 'rest' }) : published()), QUIET_MS)
    },
    refused(why: string) {
      set({ phase: 'rest', error: why })
    },
    /** What the server says now, each time it changes. */
    server(now: Seen) {
      seen = now
      if (now?.running) {
        if (s.phase !== 'running') set({ phase: 'running' })
      } else if (s.phase === 'running') {
        if (now?.failed) set({ phase: 'rest' })
        else published()
      } else if (s.phase === 'sent') {
        if (answered && !now) published()
      } else if (now) did = now.did
    },
    stop: () => timers.clear(t),
  }
}

export const ARMED_MS = 8000 // longer than a yes or a no: there is a sentence to read (recipes.css pub-drain lasts as long)

/** One Publish, however many buttons show it. */
export type Shown = {
  armed: boolean
  /** armed from the keyboard: no timer runs, so nothing drains */
  held: boolean
  /** the reason of the last failure has been read, or was there before you pressed */
  read: boolean
  /** what the button was called when it was pressed */
  asked?: string
  sent: Sent
}
const REST: Shown = { armed: false, held: false, read: true, sent: { phase: 'rest' } }

/** The state of one Publish: a row, the pane beside it, a stack's line and the page all show this one, so a press on
 *  any of them moves them all, and what one has sent another cannot send again. */
export function publishStore(timers?: Timers & { now: () => number }) {
  let now = REST
  const heard = new Set<() => void>()
  const put = (more: Partial<Shown>) => {
    now = { ...now, ...more }
    heard.forEach((f) => f())
  }
  const arm = armMachine((armed) => put({ armed }), ARMED_MS, timers),
    land = publishMachine((sent) => put({ sent }), timers)
  const under = () => now.sent.phase === 'sent' || now.sent.phase === 'running'
  const store = {
    get: () => now,
    hear: (f: () => void) => {
      heard.add(f)
      return () => {
        heard.delete(f)
        // (nobody shows it any more: it is not left armed for whoever comes next)
        if (!heard.size) arm.disarm()
      }
    },
    disarm: () => arm.disarm(),
    reading: () => now.read || put({ read: true }),
    /** A press: the first arms it, the second says true, once: send it. */
    press(label: string, keyboard = false): boolean {
      if (now.sent.phase !== 'rest') return false
      if (!now.armed) put({ held: keyboard })
      return arm.press(keyboard) && store.go(label)
    },
    /** As if pressed twice. */
    go(label: string): boolean {
      if (under()) return false
      arm.disarm()
      put({ read: false, asked: label })
      land.sent()
      return true
    },
    answered: land.answered,
    refused: land.refused,
    server: land.server,
  }
  return store
}
const stores = new Map<string, ReturnType<typeof publishStore>>()
export function storeOf(key: string) {
  const s = stores.get(key) ?? publishStore()
  stores.set(key, s)
  return s
}

/** A press anywhere but on a button of this Publish lets go of it, and its reason is read. Heard until the answer is
 *  called. */
export function leftBy(page: Document, key: string, s: Pick<ReturnType<typeof publishStore>, 'disarm' | 'reading'>) {
  const off = (e: Event) => {
    if ((e.target as Element | null)?.closest?.('[data-pub]')?.getAttribute('data-pub') === key) return
    s.disarm()
    s.reading()
  }
  page.addEventListener('pointerdown', off)
  return () => page.removeEventListener('pointerdown', off)
}
