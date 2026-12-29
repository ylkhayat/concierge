// Asking twice, as a machine without React (confirm.test.ts): a first press arms the control for a moment, a second
// one goes. Left alone it disarms by itself; armed from the keyboard it waits (`hold`) until it is pressed again,
// left (blur) or cancelled (Escape): a timer isn't a fair test of how fast someone finds a key. A second press that
// follows the first too closely is a double-click, not an answer, and is ignored.
type Timers = { set: (f: () => void, ms: number) => unknown; clear: (t: unknown) => void; now: () => number }
const clock: Timers = {
  set: (f, ms) => setTimeout(f, ms),
  clear: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
}

export const ARM_MS = 3000 // how long it stays armed (the wash drains for as long: recipes.css arm-drain)
export const DOUBLE_MS = 300 // a second press sooner than this is the same gesture

/** A key held down: a browser clicks a focused button again for each repeat of Enter, so a long press would arm it and
 *  then answer it. The button refuses the repeats (Button.tsx): one press of a key is one click. */
export const isHeldEnter = (e: { key: string; repeat: boolean }) => e.repeat && e.key === 'Enter'

export function armMachine(emit: (armed: boolean) => void, ms = ARM_MS, timers: Timers = clock) {
  let armed = false,
    since = 0,
    t: unknown
  const set = (v: boolean) => {
    if (armed !== v) {
      armed = v
      emit(v)
    }
  }
  return {
    /** A press. Arms it and says false; armed already, disarms it and says true: go. */
    press(hold = false): boolean {
      if (armed) {
        if (timers.now() - since < DOUBLE_MS) return false
        timers.clear(t)
        set(false)
        return true
      }
      timers.clear(t)
      since = timers.now()
      set(true)
      if (!hold) t = timers.set(() => set(false), ms)
      return false
    },
    disarm() {
      timers.clear(t)
      set(false)
    },
    armed: () => armed,
  }
}
