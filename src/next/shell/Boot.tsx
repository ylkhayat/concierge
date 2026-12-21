// The new shell's first moments, before the setup check answers: its frame at its final geometry (the rail or the
// sidebar, the list column with its heading and still rows, the main pane), so nothing moves when the data lands.
// The places, the list and the chat box come into slots that are already there.
import { Reading } from '../inbox/Rows.tsx'
import { routeOf } from './route.ts'
import { useArrangement } from './useArrangement.ts'
import { atLeast } from '../../design/bands.ts'

export function ShellBoot() {
  const arr = useArrangement(null),
    { dest, selected } = routeOf(location.pathname, location.hash)
  const listed = dest === 'inbox' || dest === 'work'
  const beside = atLeast(arr, 'wide'),
    narrow = arr === 'narrow'
  const list = (
    <section aria-label="Loading" className="list-pane">
      <header className="shrink-0">
        <div className="lcol list-head">
          <h1 className="type-heading">{dest === 'inbox' ? 'Inbox' : 'Work'}</h1>
        </div>
      </header>
      <div className="relative min-h-0 flex-1">
        <div className="list-scroll">
          <div className="lcol h-full">
            <Reading />
          </div>
        </div>
      </div>
    </section>
  )
  return (
    <div
      data-arr={arr}
      aria-busy="true"
      className={`shell flex bg-bg-app text-fg-1 antialiased ${narrow ? 'flex-col' : ''}`}
      style={{ height: 'calc(100dvh / var(--z, 1))' }}
    >
      {!narrow && <nav aria-label="Places" className="rail" data-side={arr === 'ultra' ? '' : undefined} />}
      {listed && beside && <aside className="shell-list">{list}</aside>}
      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">{listed && !beside && !selected && list}</main>
    </div>
  )
}
