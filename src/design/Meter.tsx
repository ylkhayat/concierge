// How much of something: a share of a whole (CPU used, a budget spent) as a bar, or how far along a few steps (a
// vital's stages) as segments. The one meter: a thin track, a fill in the tone of what it means (the accent unless
// it says something: `hotAt` turns it to the fail tone past a share), and its value said to a screen reader. It only
// ever changes its fill's width, so nothing around it moves. Numbers beside it are the caller's words.
import { TONE, type Tone } from './tone.ts'

type Common = {
  /** what is measured, for a screen reader: "CPU", "Intent" */
  label: string
  /** the value in words, when the number alone doesn't say it: "6 of 8 cores", "converging" */
  valueText?: string
  /** a tone (tone.ts), or `lane`: the colour of the lane it sits in (--lane) */
  tone?: Tone | 'lane'
  className?: string
}
const fillOf = (tone: Tone | 'lane') => (tone === 'lane' ? 'bg-lane' : TONE[tone].solid)
const SIZE = { sm: 'h-1', md: 'h-1.5' }

/** A bar: `value` of `max`. `part`: a share of the value that is shown apart (the agents' share of what the machine
 *  uses): it takes the tone, and the rest of the value a muted fill. */
export function Meter({
  label,
  value,
  max = 100,
  part,
  hotAt,
  tone = 'accent',
  size = 'md',
  valueText,
  className = '',
}: Common & { value: number; max?: number; part?: number; hotAt?: number; size?: keyof typeof SIZE }) {
  const share = (n: number) => (max > 0 ? Math.min(100, Math.max(0, (n / max) * 100)) : 0)
  const v = share(value),
    p = part === undefined ? undefined : Math.min(v, share(part))
  const hot = hotAt !== undefined && max > 0 && value / max >= hotAt
  const fill = hot ? TONE.fail.solid : fillOf(tone)
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={valueText}
      className={`flex overflow-hidden rounded-full bg-fill ${SIZE[size]} ${className}`}
    >
      {p === undefined ? (
        <span className={`rounded-full transition-all duration-300 ${fill}`} style={{ width: `${v}%` }} />
      ) : (
        <>
          <span className={`transition-all duration-300 ${fill}`} style={{ width: `${p}%` }} />
          <span className="bg-fill-strong transition-all duration-300" style={{ width: `${v - p}%` }} />
        </>
      )}
    </div>
  )
}

/** Segments: `value` of `steps` reached. `busy`: the last one reached breathes (work is going on in it). */
export function StepMeter({
  label,
  value,
  steps,
  busy,
  tone = 'accent',
  valueText,
  className = '',
}: Common & { value: number; steps: number; busy?: boolean }) {
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={steps}
      aria-valuenow={value}
      aria-valuetext={valueText}
      className={`flex gap-0.5 ${className}`}
    >
      {Array.from({ length: steps }, (_, i) => (
        <span
          key={i}
          className={`h-1 flex-1 rounded-full transition-colors duration-150 ${i < value ? fillOf(tone) : 'bg-fill-strong'} ${busy && i === value - 1 ? 'animate-pulse' : ''}`}
        />
      ))}
    </div>
  )
}
