// The presses of the Inbox's rows. One record for each row, so its button, Enter, and the button of the pane beside
// are one act: they show the same, and a second press while it is under way does nothing (act.ts actMachine). A verb
// that is asked once more arms first (design/confirm.ts). It lives outside the list: a row that scrolls away, or a
// list that is put behind an open item, keeps what its press came to.
import { useSyncExternalStore } from 'react'
import { actMachine, views } from '../../act.ts'
import { armMachine } from '../../design/confirm.ts'
import { api } from '../../lib.ts'
import { startRun } from '../../planHold.ts'
import { pressedOf, REST, type Pressed, type Verb } from './verb.ts'

/** "Started" stays until the row's state says it (a moment), or this long where nothing ever does. */
const SAID_MS = 8000

type Rec = { now: Pressed; press: (v: Verb, was: string, keyboard: boolean) => void; drop: () => void }
const recs = new Map<string, Rec>()
const heard = new Set<() => void>()
const tell = () => heard.forEach((f) => f())

/** The one line of the Inbox that writes: a row's step (`start`: through the run's own start, as its page does), and
 *  putting a row away (awayStore.ts). */
export const send = ({ path, body, start }: NonNullable<Verb['write']>): Promise<unknown> =>
  start ? startRun(body as { ids: string[] }) : api(path, body)

function make(): Rec {
  let verb: Verb | undefined
  const rec: Rec = { now: REST, press: () => {}, drop: () => {} }
  const put = (now: Pressed) => {
    rec.now = now
    tell()
  }
  const m = actMachine(
    () => send(verb!.write!),
    () => undefined,
    (s) => put({ phase: s.pending ? 'pending' : s.done ? 'done' : 'rest', error: s.error, was: rec.now.was }),
    (v) => views.apply(v),
    { set: (f) => setTimeout(f, SAID_MS), clear: (t) => clearTimeout(t as ReturnType<typeof setTimeout>) },
  )
  const arm = armMachine((on) =>
    put(on ? { ...rec.now, phase: 'sure', error: undefined } : { ...rec.now, phase: 'rest' }),
  )
  rec.press = (v, was, keyboard) => {
    // (one that just went through is not sent again by a press meant for it)
    if (rec.now.phase === 'pending' || (rec.now.phase === 'done' && rec.now.was === was)) return
    if (v.sure && !arm.press(keyboard)) {
      if (rec.now.phase === 'sure') put({ ...rec.now, was, held: keyboard })
      return
    }
    verb = v
    rec.now = { ...rec.now, was }
    void m.run()
  }
  rec.drop = () => arm.disarm()
  return rec
}
const recOf = (key: string) => {
  const r = recs.get(key) ?? make()
  recs.set(key, r)
  return r
}

export const press = (key: string, verb: Verb, was: string, keyboard = false) => recOf(key).press(verb, was, keyboard)
/** Lets go of a verb that waits for its second press; true when one did. */
export const letGo = (key?: string): boolean => {
  const r = key === undefined ? undefined : recs.get(key)
  if (r?.now.phase !== 'sure') return false
  r.drop()
  return true
}
/** Says on the row why something about it did not go through (it could not be set aside). */
export const failed = (key: string, error: string, was: string) => {
  recOf(key).now = { phase: 'rest', error, was }
  tell()
}

export const usePressed = (key: string | undefined, state: string): Pressed =>
  pressedOf(
    useSyncExternalStore(
      (f) => {
        heard.add(f)
        return () => void heard.delete(f)
      },
      () => (key === undefined ? undefined : recs.get(key)?.now),
    ),
    state,
  )
