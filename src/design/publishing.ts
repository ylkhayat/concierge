// What a Publish button goes through after its second press, as a machine without React (publishing.test.ts). The
// press's own answer only says that the land started; the land ends later, and the server says so on the pull request.
// So: sent (the press is on its way, or the land has not shown yet), running (the server says it lands), published (it
// was seen to end: said for a moment, then the button goes or offers what is left), refused (back to rest, with why).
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
