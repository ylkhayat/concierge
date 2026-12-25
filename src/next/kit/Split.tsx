// One whole, split between a few things: a bar whose parts are their shares, and a handle between two neighbours that
// is dragged (or moved with the arrow keys) to give one what it takes from the other. The shares always add to 100,
// so the bar is the answer to "how much of each" at a glance, and nothing around it moves. Used for a mix of
// directions; right for any budget shared between two to four things.
//
// Each handle is the platform's own range input laid over the bar (kit.css `.split`): the browser places and moves
// it, no script measures anything, and the keyboard and a screen reader get a slider as they know it.
import { TONE, type Tone } from '../../design/tone.ts'
import './kit.css'

export type SplitPart = { id: string; label: string; tone: Tone }
/** The tones parts take in order, so a part's card can carry the same colour as its share. */
export const SPLIT_TONES: Tone[] = ['accent', 'run', 'ok', 'wait']

export function Split({
  label,
  parts,
  value,
  onChange,
  step = 5,
  disabled,
}: {
  /** what is split, for a screen reader: "Effort between the directions" */
  label: string
  parts: SplitPart[]
  /** each part's share, adding to 100 */
  value: Record<string, number>
  onChange: (v: Record<string, number>) => void
  step?: number
  disabled?: boolean
}) {
  const of = (id: string) => value[id] ?? 0
  // the handle after part i sits at the sum of the shares up to it; moving it trades between i and i + 1
  const upTo = (i: number) => parts.slice(0, i + 1).reduce((n, p) => n + of(p.id), 0)
  const put = (i: number, at: number) => {
    const a = parts[i].id,
      b = parts[i + 1].id
    const lo = upTo(i) - of(a),
      hi = upTo(i) + of(b)
    const to = Math.max(lo, Math.min(hi, at))
    onChange({ ...value, [a]: to - lo, [b]: hi - to })
  }
  return (
    <div role="group" aria-label={label} className={`split ${disabled ? 'opacity-60' : ''}`}>
      <div className="flex h-7 min-w-0 overflow-hidden rounded-ctl bg-fill">
        {parts.map((p) => (
          <div
            key={p.id}
            style={{ flexGrow: of(p.id), flexBasis: 0 }}
            className={`flex min-w-0 items-center justify-center overflow-hidden text-meta font-semibold text-on-accent ${TONE[p.tone].solid}`}
          >
            {of(p.id) >= 10 && <span className="truncate px-1.5 tabular-nums">{of(p.id)}%</span>}
          </div>
        ))}
      </div>
      {parts.slice(0, -1).map((p, i) => (
        <input
          key={p.id}
          type="range"
          className="split-handle"
          min={0}
          max={100}
          step={step}
          disabled={disabled}
          value={upTo(i)}
          aria-label={`Between ${p.label} and ${parts[i + 1].label}`}
          aria-valuetext={`${p.label} ${of(p.id)}%, ${parts[i + 1].label} ${of(parts[i + 1].id)}%`}
          onChange={(e) => put(i, Number(e.target.value))}
        />
      ))}
    </div>
  )
}
