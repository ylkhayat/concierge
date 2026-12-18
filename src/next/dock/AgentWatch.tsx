// The agent watch: a small surveillance-style panel in the dock row's left slot (.dock-watch, from 1440px up). Plain mono lines
// of what the agents you are NOT looking at are doing: one watched run shows its last three words (newest at the bottom, older
// ones fading), several show one line each. Fixed height, absolutely placed: lines arriving or leaving move nothing.
import { useRef } from 'react'
import { Button } from '../../design/Button.tsx'
import { useNow } from '../../lib.ts'
import { clockOf, trailAdd, type Line } from './watch.ts'

export function AgentWatch({
  lines,
  more,
  advanced,
  open,
}: {
  lines: Line[]
  more: number
  advanced: boolean
  open: (l: Line) => void
}) {
  const now = useNow(1000)
  const trails = useRef(new Map<string, string[]>())
  for (const l of lines) trails.current.set(l.key, trailAdd(trails.current.get(l.key), l.words))
  if (!lines.length) return null
  const one = lines.length === 1 ? lines[0] : undefined
  const clock = (l: Line) => (l.since ? clockOf(now - Date.parse(l.since)) : '')
  const row = (l: Line, children: React.ReactNode) => (
    <Button
      key={l.key}
      variant="ghost"
      size="sm"
      className="dock-watch-row"
      tip={`Open ${l.label}`}
      tipSide="right"
      onClick={() => open(l)}
    >
      {children}
    </Button>
  )
  return (
    <div className="dock-watch-in" role="status" aria-label="Agents at work elsewhere" data-n={lines.length}>
      {one ? (
        <>
          {row(
            one,
            <>
              <i className="dock-watch-dot" data-queued={one.queued ? '' : undefined} aria-hidden />
              <b>{one.label}</b>
              <span className="dock-watch-w">· {one.queued ? 'waiting' : 'working'}</span>
              {advanced && one.model && <span className="dock-watch-w">· {one.model}</span>}
              <time>{clock(one)}</time>
            </>,
          )}
          {/* (three lines reserved, the newest at the foot: older ones fade up; a quiet one still holds its place) */}
          {[2, 1, 0].map((back) => {
            const t = trails.current.get(one.key) ?? [],
              w = t[t.length - 1 - back]
            return (
              <p key={back} className="dock-watch-line" data-age={back}>
                {w && <span key={w}>› {w}</span>}
              </p>
            )
          })}
        </>
      ) : (
        <>
          {lines.map((l) =>
            row(
              l,
              <>
                <i className="dock-watch-dot" data-queued={l.queued ? '' : undefined} aria-hidden />
                <b>{l.label}</b>
                <span className="dock-watch-w dock-watch-words">
                  <span key={l.words}>{l.words}</span>
                </span>
                {advanced && l.model && <span className="dock-watch-w">· {l.model}</span>}
                <time>{clock(l)}</time>
              </>,
            ),
          )}
          {more > 0 && <p className="dock-watch-line dock-watch-more">+{more} more</p>}
        </>
      )}
    </div>
  )
}
