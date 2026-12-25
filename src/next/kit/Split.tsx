// One whole, shared between a few things: a bar whose parts are their shares (they add to 100), so "how much of each"
// is read at a glance and nothing around it moves. It only shows: each thing's weight is set on its own Slider, all of
// them free to move, and the shares follow. Used for a mix of directions; right for any budget shared between a few.
import { TONE, type Tone } from '../../design/tone.ts'
import './kit.css'

export type SplitPart = { id: string; label: string; tone: Tone }
/** The tones parts take in order, so a part's card and its slider carry the same colour as its share. */
export const SPLIT_TONES: Tone[] = ['accent', 'run', 'ok', 'wait']

/** Weights as shares of one whole: whole numbers adding to 100 (the largest takes what rounding leaves). None: none. */
export function sharesOf(weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + Math.max(0, b), 0)
  if (!sum) return weights.map(() => 0)
  const out = weights.map((w) => Math.round((Math.max(0, w) / sum) * 100))
  out[out.indexOf(Math.max(...out))] += 100 - out.reduce((a, b) => a + b, 0)
  return out
}

export function Split({
  label,
  parts,
  value,
}: {
  /** what is shared, for a screen reader: "Effort between the directions" */
  label: string
  parts: SplitPart[]
  /** each part's share, adding to 100 */
  value: Record<string, number>
}) {
  const of = (id: string) => value[id] ?? 0
  return (
    <div
      role="img"
      aria-label={`${label}: ${parts.map((p) => `${p.label} ${of(p.id)}%`).join(', ')}`}
      className="flex h-6 min-w-0 gap-px overflow-hidden rounded-ctl bg-fill"
    >
      {parts.map((p) => (
        <div
          key={p.id}
          style={{ flexGrow: of(p.id), flexBasis: 0 }}
          className={`split-part flex min-w-0 items-center justify-center overflow-hidden text-meta font-semibold text-on-accent ${TONE[p.tone].solid}`}
        >
          {of(p.id) >= 10 && <span className="truncate px-1.5 tabular-nums">{of(p.id)}%</span>}
        </div>
      ))}
    </div>
  )
}

/**
 * How much of one thing, from nothing to all of it: the platform's own range input in the kit's dress (kit.css
 * `.slider`), filled to its value in the tone of what it sets. Dragged, clicked anywhere on its track, or moved with
 * the arrow keys.
 */
export function Slider({
  label,
  value,
  onChange,
  tone = 'accent',
  step = 5,
  disabled,
}: {
  label: string
  /** 0 to 100 */
  value: number
  onChange: (v: number) => void
  tone?: Tone
  step?: number
  disabled?: boolean
}) {
  return (
    <input
      type="range"
      className={`slider ${TONE[tone].text}`}
      style={{ ['--slider-at' as string]: `${value}%` }}
      min={0}
      max={100}
      step={step}
      disabled={disabled}
      value={value}
      aria-label={label}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  )
}
