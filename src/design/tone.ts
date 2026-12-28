// One meaning per colour, said once. A status anywhere in the app (a badge, a chip, a pill, a dot, a meter) takes its
// colour from this table by what it means, never by a colour's name:
//   idle  nothing is happening, or nothing to say (grey)
//   run   something is working (blue)
//   wait  it waits on you (amber)
//   ok    done, safe (green)
//   fail  failed, blocked (red)
//   publish  done and held here: one press sends it (violet)
//   accent  the workspace's own colour: a choice that is on, a count that is yours (never a status)
// Four forms of each: `soft` (a tinted pill), `text` (words only), `dot` (a 6px mark) and `solid` (the colour itself,
// a bar's fill). The same five used to be written out in five files with five slightly different washes.
export type Tone = 'idle' | 'run' | 'wait' | 'ok' | 'fail' | 'publish' | 'accent'

// whole class names: Tailwind only ships the classes it can read in the source
export const TONE: Record<Tone, { soft: string; text: string; dot: string; solid: string; ring: string }> = {
  idle: { soft: 'bg-fill text-fg-3', text: 'text-fg-3', dot: 'bg-fg-4', solid: 'bg-fg-4', ring: 'ring-line-strong' },
  run: { soft: 'bg-run/12 text-run-text', text: 'text-run-text', dot: 'bg-run', solid: 'bg-run', ring: 'ring-run/30' },
  wait: {
    soft: 'bg-wait/12 text-wait-text',
    text: 'text-wait-text',
    dot: 'bg-wait',
    solid: 'bg-wait',
    ring: 'ring-wait/30',
  },
  ok: { soft: 'bg-ok/12 text-ok-text', text: 'text-ok-text', dot: 'bg-ok', solid: 'bg-ok', ring: 'ring-ok/30' },
  fail: {
    soft: 'bg-fail/12 text-fail-text',
    text: 'text-fail-text',
    dot: 'bg-fail',
    solid: 'bg-fail',
    ring: 'ring-fail/30',
  },
  publish: {
    soft: 'bg-publish/12 text-publish-text',
    text: 'text-publish-text',
    dot: 'bg-publish',
    solid: 'bg-publish',
    ring: 'ring-publish/30',
  },
  accent: {
    soft: 'bg-accent-soft text-accent-text',
    text: 'text-accent-text',
    dot: 'bg-accent',
    solid: 'bg-accent',
    ring: 'ring-accent/40',
  },
}
export const TONES = Object.keys(TONE) as Tone[]

/** The names older markup still says (a colour, or "quiet"), as the meaning each had. New code says the meaning. */
const OLD = {
  zinc: 'idle',
  quiet: 'idle',
  neutral: 'idle',
  blue: 'run',
  amber: 'wait',
  emerald: 'ok',
  rose: 'fail',
  warn: 'wait',
  off: 'idle',
} as const
export type AnyTone = Tone | keyof typeof OLD
export const toneOf = (t: AnyTone): Tone => (t in OLD ? OLD[t as keyof typeof OLD] : (t as Tone))
