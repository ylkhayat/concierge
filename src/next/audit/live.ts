// The app looks at its own layout in the browser it is really used in. The screen check (`pnpm verify:ui`) asks the
// predicates of src/design/audit/predicates.ts of made-up data at chosen sizes; a fault that only real data on a
// real window shows (a 3440-wide scaled one) was found by the owner. Here the same predicates are asked of the live
// page, and what they find is sent to the server (POST /api/ui/faults), where `pnpm ui:faults` reads it.
//
// When: after the page has been left alone for two seconds, nothing on it is moving or loading, and the browser is
// idle (schedule.ts); once per state and window size in a tab (report.ts `memory`); each predicate in an idle moment
// of its own, given up when a key or a press comes. Nothing is drawn, nothing is added to the page, nothing moves:
// the predicates only read (overlap lifts `pointer-events` and `inert` for its hit-test and puts them back in the
// same task, before a frame). The predicates are loaded when the first look is due, not with the app.
// What is sent: selectors and boxes (report.ts). Never the page's words.
import { VERSION } from '../../version.ts'
import { lookKey, memory, reportOf, stateOf, type FaultLike, type Probe, type Size } from './report.ts'
import { scheduler } from './schedule.ts'
import type { UiFaultReportBody } from '../../../shared/uiFaults.ts'

// the rules asked of the live page, the cheapest first. A rule added to predicates.ts is asked here once its cost on a
// real page has been measured (what these three cost is in the commit that added this file)
const RULES = ['over', 'overlap', 'clip'] as const
const SENDS = 20 // reports a tab may send in its life: a page that is broken everywhere says so twenty times, not for ever

const probe: Probe = {
  get pathname() {
    return location.pathname
  },
  get hash() {
    return location.hash
  },
  attr: (sel, name) => document.querySelector(sel)?.getAttribute(name) ?? undefined,
  has: (sel) => {
    try {
      return !!document.querySelector(sel)?.checkVisibility()
    } catch {
      return false // (a selector this browser doesn't know)
    }
  },
}
const sizeNow = (): Size => ({
  win: [innerWidth, innerHeight],
  zoom: Number(document.documentElement.style.zoom) || 1,
  dpr: devicePixelRatio,
})

// moving: an animation or a transition that will end is running. loading: a Skeleton stands in for what is coming.
// A spinner or a pulse that never ends (an agent at work) is neither: the page is as it will stay. And what loads is
// waited for LOADS times only: a Skeleton has the box of what it stands for, so a part that never arrives is looked at as it is
const LOADS = 8
const moving = () =>
  document.getAnimations().some((a) => {
    if (a.playState !== 'running') return false
    const end = a.effect?.getComputedTiming().endTime
    return typeof end === 'number' && Number.isFinite(end)
  })
const loading = () => !!document.querySelector('.shell-main [aria-busy="true"], .shell-main .skeleton')

/** What the looks cost and found in this tab, for a person at the console and for the checks: `__liveAudit`. */
export type Tally = {
  looks: number // looks made to their end
  given: number // looks given up because a person came back
  sent: number // reports sent
  ms: number[] // what each of the last looks cost the page's thread, all its predicates together
  at: number[] // when each began (performance.now())
  cost: Record<string, number> // the last look, predicate by predicate
  last?: UiFaultReportBody // the last report
}
const tally: Tally = { looks: 0, given: 0, sent: 0, ms: [], at: [], cost: {} }

let on = false
/** Starts once (NextApp). A browser with no idle callback never looks. */
export function startLiveAudit(send: (r: UiFaultReportBody) => void = post) {
  if (on || typeof document === 'undefined' || typeof requestIdleCallback !== 'function') return
  on = true
  ;(window as unknown as { __liveAudit: Tally }).__liveAudit = tally
  const seen = memory()
  let typing = false,
    waited = 0
  let load: Promise<typeof import('../../design/audit/predicates.ts')> | undefined
  let rules: typeof import('../../design/audit/predicates.ts') | undefined
  const s = scheduler({
    clock: {
      now: () => performance.now(),
      later: (f, ms) => void setTimeout(f, ms),
      idle: (f) => void requestIdleCallback(f, { timeout: 10_000 }),
    },
    busy: () => {
      if (document.hidden || typing || moving()) return true
      if (loading() && waited++ < LOADS) return true
      if (!document.querySelector('.shell')) return true // (the app has not drawn)
      if (!rules) {
        // the predicates are on their way: the look is asked for again once they are here
        load ??= import('../../design/audit/predicates.ts')
        void load.then((m) => (rules = m)).catch(() => {})
        return true
      }
      return false
    },
    steps: () => {
      const state = stateOf(probe),
        size = sizeNow(),
        key = lookKey(state, size)
      if (seen.has(key) || !rules) return []
      const found: FaultLike[] = []
      const began = performance.now(),
        cost: Record<string, number> = {}
      let ms = 0
      const timed =
        ([name, f]: [string, () => FaultLike[]]) =>
        () => {
          const t = performance.now()
          try {
            found.push(...f())
          } catch {
            /* a predicate that threw found nothing */
          }
          cost[name] = Math.round((performance.now() - t) * 10) / 10
          ms += performance.now() - t
        }
      return [
        ...RULES.map((name): [string, () => FaultLike[]] => [name, rules![name]]).map(timed),
        () => {
          // every predicate has answered and no key came in between: this state at this size is looked at
          seen.add(key)
          tally.looks++
          tally.ms.push(Math.round(ms * 10) / 10)
          tally.at.push(Math.round(began))
          tally.cost = cost
          if (tally.ms.length > 50) (tally.ms.shift(), tally.at.shift())
          const report = reportOf(found, state, size, ms, VERSION)
          if (!report) return
          tally.last = report
          if (tally.sent >= SENDS) return
          tally.sent++
          send(report)
        },
      ]
    },
    done: (whole) => {
      if (!whole) tally.given++
    },
  })
  const poke = () => {
    waited = 0
    s.poke()
  }
  const quiet = { capture: true, passive: true } as const
  for (const e of ['keydown', 'input', 'pointerdown', 'pointerup', 'wheel', 'scroll', 'popstate', 'hashchange'])
    addEventListener(e, poke, quiet)
  addEventListener('resize', poke, quiet)
  document.addEventListener('visibilitychange', poke, quiet)
  // a word being composed (an input method) is typing with no key between its parts
  addEventListener('compositionstart', () => (typing = true), quiet)
  addEventListener('compositionend', () => ((typing = false), poke()), quiet)
  poke()
}

function post(r: UiFaultReportBody) {
  void fetch('/api/ui/faults', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(r),
    keepalive: true,
  }).catch(() => {})
}
