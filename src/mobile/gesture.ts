// The arithmetic of the phone's gestures, apart from the components that use it (and so testable): where a dragged
// sheet comes to rest, and how a swiped row gives way past its actions.

export type Detent = 'half' | 'full'

/** Where a sheet let go at `y` (its offset from fully open), moving at `v` px/ms, comes to rest: flung, the next stop
 *  that way (down from half: closed); otherwise the nearest of full, half and closed (`h`, its own height). */
export function settle(y: number, v: number, stops: { half?: number; full: number }, h: number): Detent | 'close' {
  const half = stops.half
  if (v > 0.9) return half !== undefined && y < half ? 'half' : 'close'
  if (v < -0.9) return half !== undefined && y > half ? 'half' : 'full'
  const points: [Detent | 'close', number][] = [
    ['full', stops.full],
    ['close', h],
  ]
  if (half !== undefined) points.push(['half', half])
  return points.reduce((a, b) => (Math.abs(b[1] - y) < Math.abs(a[1] - y) ? b : a))[0]
}

/** A row swiped to `v` (negative: left) with `max` px of actions: it doesn't go right, and past its actions it gives
 *  way slowly. */
export const rubber = (v: number, max: number) => (v > 0 ? 0 : v < -max ? -max + (v + max) * 0.3 : v)

/** Whether a swipe that has moved (dx, dy) is sideways (a row's, the edge's), up or down (the page's scroll), or not
 *  yet either. */
export const direction = (dx: number, dy: number, slop = 8): 'x' | 'y' | undefined =>
  Math.abs(dx) > slop && Math.abs(dx) > Math.abs(dy) ? 'x' : Math.abs(dy) > slop ? 'y' : undefined
