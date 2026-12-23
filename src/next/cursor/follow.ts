// One way of moving for everything a guide moves: its pointer, its bubble, and the Board's camera. A FOLLOWER goes to a goal
// that may change at any moment, and a new goal never restarts it: it carries on from where it is AND how fast it is going, so
// a step skipped, another one picked, or a stop while under way bends the move, never cuts it. Pure (follow.test.ts).
//
// It is a critically damped spring (no overshoot, no wobble) that follows the goal through one smoothing stage, so the move
// also starts without a kick: place, speed and acceleration are all continuous. `pace` (ω, 1/s) is the one number: how soon it
// is there. A longer way takes a slower pace (paceOf), so the fastest moment of a trip across a wide screen stays followable.
//
// Considered and not used: `motion`'s spring (a second animation clock beside d3-zoom's transform, and its retarget takes the
// speed but restarts the acceleration), d3-interpolateZoom (the van Wijk path: a timed curve between two views, it knows no
// speed, so a retarget under way starts from rest), CSS transitions (a transition retargeted mid-way restarts its curve).

export type Follower = {
  /** where it is */
  x: number[]
  /** how fast, per second */
  v: number[]
  /** the smoothed goal the spring follows */
  g: number[]
}
export const follower = (at: readonly number[]): Follower => ({ x: [...at], v: at.map(() => 0), g: [...at] })

const H = 4 // ms: the step it is integrated by, whatever a frame took (a late frame moves as far as the time that passed)
/** How near (in its own units) and how slow counts as there. */
export const NEAR = 0.25

/** Moves `f` toward `goal` for `ms` of time at `pace`. Returns false once it is there (it is then exactly on the goal). */
export function follow(f: Follower, goal: readonly number[], pace: number, ms: number, near = NEAR): boolean {
  let left = Math.min(ms, 100) // (a tab that slept: it does not leap)
  while (left > 0) {
    const h = Math.min(H, left) / 1000
    left -= H
    for (let i = 0; i < f.x.length; i++) {
      f.g[i] += (goal[i] - f.g[i]) * Math.min(1, pace * h)
      f.v[i] += (pace * pace * (f.g[i] - f.x[i]) - 2 * pace * f.v[i]) * h
      f.x[i] += f.v[i] * h
    }
  }
  for (let i = 0; i < f.x.length; i++)
    if (Math.abs(goal[i] - f.x[i]) > near || Math.abs(f.v[i]) > near * pace * 2 || Math.abs(goal[i] - f.g[i]) > near)
      return true
  jump(f, goal)
  return false
}
/** There at once (reduced motion; a first place). */
export function jump(f: Follower, at: readonly number[]) {
  for (let i = 0; i < f.x.length; i++) {
    f.x[i] = f.g[i] = at[i]
    f.v[i] = 0
  }
}
/** Where it comes to rest if it is let go now: the goal that stops it soonest without turning back. */
export const coast = (f: Follower, pace: number): number[] => f.x.map((x, i) => x + (2 * f.v[i]) / pace)
export const moving = (f: Follower): boolean => f.v.some((v) => v !== 0)

/** The pace for a way of `px` pixels: brisk for a hop (about 0.45s), slower the longer the way (about 0.8s across 3000px),
 *  so its sharpest change of speed stays under PUSH whatever the screen. */
export const PACE_MAX = 18,
  PACE_MIN = 7,
  PUSH = 80_000 // px/s²
export const paceOf = (px: number): number =>
  Math.max(PACE_MIN, Math.min(PACE_MAX, Math.sqrt(PUSH / (0.23 * Math.max(1, px)))))
