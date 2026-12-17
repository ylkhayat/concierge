// The companion layout primitive: a lane (the conversation) and a pane (the live picture it is about), laid out by the band
// the page's width is in (companion.ts). Beside each other where there is room (wide, mid); where there is not (tabbed, single)
// the lane fills the box and the page offers the pane as a tab of its own, in the lane's place: it asks `tracks.beside`.
import type { CSSProperties, ReactNode } from 'react'
import { type Tracks } from './companion.ts'
import './companion.css'

export function Companion({
  tracks,
  lane,
  pane,
  laneLabel,
  paneLabel,
}: {
  tracks: Tracks
  lane: ReactNode
  /** drawn only beside the lane */
  pane: ReactNode
  laneLabel: string
  paneLabel: string
}) {
  const style = { '--lane-w': `${tracks.lane ?? 0}px`, '--pane-min': `${tracks.paneMin ?? 0}px` } as CSSProperties
  return (
    <div className="companion" data-band={tracks.band} data-beside={tracks.beside ? '' : undefined} style={style}>
      <section aria-label={laneLabel} className="companion-lane">
        {lane}
      </section>
      {tracks.beside && (
        <section aria-label={paneLabel} className="companion-pane">
          {pane}
        </section>
      )}
    </div>
  )
}
