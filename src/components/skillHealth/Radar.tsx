// A skill's six scores as a radar: one filled shape for the skill as it is, an outline for the skill once the pending
// change is in (or for another version). Axis names around it; a name tells its score and why on hover or focus (Tip).
// Its box is reserved at its size, loaded or not, so nothing moves when the scores arrive.
import { Tip } from '../../design/Tip.tsx'

export type RadarAxis = { id: string; label: string; score: number; why?: string }

const point = (cx: number, cy: number, r: number, i: number, n: number, v: number) => {
  const a = -Math.PI / 2 + (2 * Math.PI * i) / n
  return [cx + Math.cos(a) * r * (v / 100), cy + Math.sin(a) * r * (v / 100)] as const
}
const shape = (cx: number, cy: number, r: number, vs: number[]) =>
  vs.map((v, i) => point(cx, cy, r, i, vs.length, Math.max(4, v)).join(',')).join(' ')

/**
 * The radar, `size` px square. `axes` in order (clockwise from the top); `after` the same axes' scores for the outline;
 * `afterLabel` says what the outline is ("after the change", "v3").
 */
export function Radar({
  axes,
  after,
  afterLabel = 'after the change',
  size = 208,
  label,
}: {
  axes?: RadarAxis[]
  after?: number[]
  afterLabel?: string
  size?: number
  label: string
}) {
  const c = size / 2,
    r = size / 2 - 30
  const n = axes?.length || 6
  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={label}
      data-place="radar"
      data-place-kind="chart"
      data-place-what={
        axes &&
        `${label}: ${axes.map((a, i) => `${a.label} ${a.score}${after ? ` (${after[i]} ${afterLabel})` : ''}`).join(', ')}`
      }
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="absolute inset-0">
        {[25, 50, 75, 100].map((ring) => (
          <polygon
            key={ring}
            points={shape(
              c,
              c,
              r,
              Array.from({ length: n }, () => ring),
            )}
            fill="none"
            stroke={ring === 100 ? 'var(--line-strong)' : 'var(--line)'}
            strokeWidth={1}
          />
        ))}
        {Array.from({ length: n }, (_, i) => {
          const [x, y] = point(c, c, r, i, n, 100)
          return <line key={i} x1={c} y1={c} x2={x} y2={y} stroke="var(--line)" strokeWidth={1} />
        })}
        {axes && (
          <polygon
            points={shape(
              c,
              c,
              r,
              axes.map((a) => a.score),
            )}
            fill="var(--accent)"
            fillOpacity={0.16}
            stroke="var(--accent)"
            strokeWidth={2}
            strokeLinejoin="round"
          />
        )}
        {axes && after && (
          <polygon
            points={shape(c, c, r, after)}
            fill="none"
            stroke="var(--fg-2)"
            strokeWidth={1.5}
            strokeDasharray="4 3"
            strokeLinejoin="round"
          />
        )}
        {axes?.map((a, i) => {
          const [x, y] = point(c, c, r, i, n, Math.max(4, a.score))
          return (
            <circle key={a.id} cx={x} cy={y} r={3} fill="var(--accent)" stroke="var(--surface-2)" strokeWidth={2} />
          )
        })}
      </svg>
      {(axes ?? []).map((a, i) => {
        const [x, y] = point(c, c, r + 16, i, n, 100)
        const to = after?.[i]
        return (
          <span key={a.id} className="absolute" style={{ left: x, top: y, transform: 'translate(-50%, -50%)' }}>
            <Tip
              focusable
              text={`${a.label} ${a.score}${to !== undefined && to !== a.score ? `, ${to} ${afterLabel}` : ''}${a.why ? `\n${a.why}` : ''}`}
            >
              <span className="px-0.5 text-meta text-fg-3">{a.label}</span>
            </Tip>
          </span>
        )
      })}
    </div>
  )
}

/** A radar the size of a glyph, for a list row: the shape alone. */
export function MiniRadar({ scores, size = 16 }: { scores: number[]; size?: number }) {
  const c = size / 2,
    r = size / 2 - 1
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="shrink-0">
      <polygon
        points={shape(
          c,
          c,
          r,
          scores.map(() => 100),
        )}
        fill="none"
        stroke="var(--line-strong)"
        strokeWidth={1}
      />
      <polygon
        points={shape(c, c, r, scores)}
        fill="var(--accent)"
        fillOpacity={0.35}
        stroke="var(--accent)"
        strokeWidth={1}
      />
    </svg>
  )
}
