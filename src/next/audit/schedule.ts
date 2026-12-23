// When the page may look at itself (live.ts): never while a person is using it. Anything a person does (a key, a
// press, a wheel, a resize, a move in the history) is a `poke`; the look waits until nothing has been done for
// `quiet` ms, then until nothing on the page is moving or loading, then for the browser to be idle, and it is given
// up the moment the next thing is done. A poke costs one clock read (the timer is armed once and re-reads the clock
// when it fires: nothing is cancelled and set again on every key). Pure: the clock is handed in, so it is tested
// without a browser.

export type Clock = {
  now(): number
  /** Call `f` in about `ms`. */
  later(f: () => void, ms: number): void
  /** Call `f` when the browser has nothing else to do. */
  idle(f: () => void): void
}
export type Options = {
  clock: Clock
  /** How long nothing must have been done (ms). */
  quiet?: number
  /** How long to wait before asking again while the page moves or loads (ms), and how often at most. */
  again?: number
  tries?: number
  /** Whether the page is moving, loading, hidden, or has a word half typed: no look now. */
  busy(): boolean
  /** The look, as steps: each is run in an idle moment of its own, and none after the next poke. The last one that
   *  runs is told whether the look reached its end (`whole`). */
  steps(): (() => void)[]
  /** After the last step, or when a poke ended the look early. */
  done?(whole: boolean): void
}

export function scheduler({ clock, quiet = 2000, again = 1000, tries = 30, busy, steps, done }: Options) {
  let last = 0,
    gen = 0,
    armed = false,
    tried = 0
  const arm = (ms: number) => {
    armed = true
    clock.later(check, ms)
  }
  function check() {
    const left = quiet - (clock.now() - last)
    if (left > 0) return arm(left) // something was done since: wait out the rest
    if (busy()) {
      // moving or loading: ask again, a bounded number of times (a spinner that never stops must not keep a timer alive)
      if (++tried < tries) return arm(again)
      armed = false
      return
    }
    armed = false
    const mine = gen,
      todo = steps()
    let i = 0
    const next = () => {
      if (gen !== mine) return done?.(false) // a person is back: the poke that came has armed the next look
      if (i >= todo.length) return done?.(true)
      todo[i++]()
      clock.idle(next)
    }
    clock.idle(next)
  }
  return {
    /** Something was done on the page: no look for `quiet` ms from now. */
    poke() {
      last = clock.now()
      gen++
      tried = 0
      if (!armed) arm(quiet)
    },
  }
}
