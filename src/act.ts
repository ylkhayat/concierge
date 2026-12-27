// One write, from the click to its answer. Every button used to keep this by hand (a `pending` flag, a timer that
// cleared it, a toast seconds later) and each did it a little differently: a spinner on the wrong button, a failure
// that said nothing, a second click that ran the thing twice. useAct is the one way: pending from the call until the
// server answers, no second run meanwhile (a click, Enter, a slash command and a shortcut all go through run), a brief
// tick when it went through, the reason next to the control when it didn't. Btn (src/design/Btn.tsx) draws it.
import { useEffect, useRef, useState } from 'react'

/** What a write says a read now holds: the read's path (as useApi was given it) and its new answer. */
export type View = { path: string; data: unknown }
// Where an answer's views go: the query cache, which query.ts plugs in here as it loads. Not imported from there, so
// this file stays free of the browser (query.ts reads lib.ts, which needs a page) and its machine is tested in node.
export const views = { apply: (_: View[]) => {} }

export type ActState = { pending: boolean; done: boolean; error?: string }
export type ActOpts<T> = { onDone?: (v: T) => void; onError?: (e: Error) => void; apply?: (v: T) => void }
export const DONE_MS = 900 // how long the tick shows

type Tell = (msg: string, tone?: 'ok' | 'error') => void
type Timers = { set: (f: () => void, ms: number) => unknown; clear: (t: unknown) => void }
const clock: Timers = {
  set: (f, ms) => setTimeout(f, ms),
  clear: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
}

/**
 * The state machine alone, without React (act.test.ts): idle → pending → done (for DONE_MS) → idle, or → failed until
 * the next run or reset. `emit` is told every change while the control is drawn (`drawn`); `views` takes what the answer
 * says the page now shows. A page you leave is hidden, not gone (Activity in Open.tsx): its write still settles, and the
 * control says where it stands when the page is back.
 */
export function actMachine<A extends unknown[], T>(
  fn: (...a: A) => Promise<T>,
  opts: () => ActOpts<T> | undefined,
  emit: (s: ActState) => void,
  toCache: (v: View[]) => void = () => {},
  timers: Timers = clock,
) {
  let s: ActState = { pending: false, done: false }
  let tick: unknown,
    gen = 0,
    watched = true,
    told = s
  const tell = () => {
    if (!watched || told === s) return
    told = s
    emit(s)
  }
  const set = (next: ActState) => {
    s = next
    tell()
  }
  /** Runs it, unless it is already under way. Never throws: resolves to the answer, or undefined when it failed or was ignored. */
  const go = async (a: A, say?: Tell, ok?: string): Promise<T | undefined> => {
    if (s.pending) return undefined
    timers.clear(tick)
    const mine = ++gen
    set({ pending: true, done: false })
    try {
      const v = await fn(...a)
      // the convention for write endpoints: { …, view?: { path, data }[] } is what the reads now say, so the page
      // changes in this same answer and the live stream only confirms
      const view = (v as { view?: unknown } | null | undefined)?.view
      if (Array.isArray(view)) toCache(view as View[])
      opts()?.apply?.(v)
      if (mine !== gen) return v // reset meanwhile: the answer is applied, the control stays as it was put
      set({ pending: false, done: true })
      tick = timers.set(() => {
        if (mine === gen) set({ pending: false, done: false })
      }, DONE_MS)
      opts()?.onDone?.(v)
      if (ok) say?.(ok)
      return v
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e))
      if (mine === gen) set({ pending: false, done: false, error: err.message || 'It failed' })
      opts()?.onError?.(err)
      say?.(err.message || 'It failed', 'error')
      return undefined
    }
  }
  const run = (...a: A) => go(a)
  /** The same run, started from where no control shows it (a command of the box, a shortcut): what it did (`ok`) and
   *  why it failed are also said through `say`, a toast. Still one run at a time with the control's own. */
  const elsewhere =
    (say: Tell, ok?: string) =>
    (...a: A) =>
      go(a, say, ok)
  const reset = () => {
    gen++
    timers.clear(tick)
    set({ pending: false, done: false })
  }
  return {
    run,
    elsewhere,
    reset,
    state: () => s,
    /** Whether the control is on screen. Off, nothing is emitted; on again, it is told the state as it is now. */
    drawn: (on: boolean) => {
      watched = on
      tell()
    },
  }
}

export type Act<A extends unknown[] = any[], T = any> = ActState & {
  run: (...a: A) => Promise<T | undefined>
  elsewhere: (say: Tell, ok?: string) => (...a: A) => Promise<T | undefined>
  reset: () => void
} // eslint-disable-line @typescript-eslint/no-explicit-any

/** A write a control starts: `run` it, show `pending`, `done` and `error` (Btn does, given `act`). */
export function useAct<T, A extends unknown[] = []>(fn: (...a: A) => Promise<T>, opts?: ActOpts<T>): Act<A, T> {
  const [s, setS] = useState<ActState>({ pending: false, done: false })
  const latest = useRef({ fn, opts })
  latest.current = { fn, opts } // the newest closure runs, whichever render made the machine
  const m = useRef<ReturnType<typeof actMachine<A, T>>>(undefined)
  m.current ??= actMachine<A, T>(
    (...a) => latest.current.fn(...a),
    () => latest.current.opts,
    setS,
    (v) => views.apply(v),
  )
  useEffect(() => {
    m.current?.drawn(true)
    return () => m.current?.drawn(false)
  }, [])
  return { ...s, run: m.current.run, elsewhere: m.current.elsewhere, reset: m.current.reset }
}
