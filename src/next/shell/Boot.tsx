// The new shell's first moments, before the setup check answers: its frame at its final geometry (the rail or the
// sidebar, the list column with its heading and still rows, the main pane), so nothing moves when the data lands.
// The places, the list and the chat box come into slots that are already there.
import {
  Activity as Pulse,
  Bell,
  ClipboardList,
  Inbox as InboxIcon,
  Layers,
  Network,
  type LucideIcon,
} from 'lucide-react'
import { useBasic } from '../../level.ts'
import { Reading } from '../inbox/Rows.tsx'
import { NavParts } from './Rail.tsx'
import { routeOf } from './route.ts'
import { useArrangement } from './useArrangement.ts'
import { atLeast } from '../../design/bands.ts'

const PLACES: [string, string, LucideIcon, [string, string][]?][] = [
  ['inbox', 'Inbox', InboxIcon],
  [
    'work',
    'Work',
    Layers,
    [
      ['pr', 'Pull requests'],
      ['ticket', 'Tickets'],
    ],
  ],
  ['agents', 'Agents', Pulse],
  ['plans', 'Plans', Network],
  ['standup', 'Standup', ClipboardList],
]

export function ShellBoot() {
  const basic = useBasic(),
    arr = useArrangement(null),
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
      {!narrow && (
        <nav aria-label="Places" className="rail" data-side={arr === 'ultra' ? '' : undefined}>
          {/* the places do not wait for the data: drawn at once, dimmed, where they will be (the same list as the shell's
              for a developer; a role with more places gets them when it is known) */}
          <span aria-hidden className="contents opacity-40">
            {PLACES.filter(([k]) => k !== 'agents' || !basic).map(([k, label, icon, sub]) => (
              <span key={k} className="contents">
                <span className="nav-item" data-on={k === dest ? '' : undefined}>
                  <NavParts icon={icon} label={label} />
                </span>
                {arr === 'ultra' &&
                  sub?.map(([sk, sl]) => (
                    <span key={sk} className="nav-item" data-sub="">
                      <span className="nav-name">{sl}</span>
                    </span>
                  ))}
              </span>
            ))}
            <span className="flex-1" />
            <span className="nav-item">
              <NavParts icon={Bell} label="Alerts" />
            </span>
            <span className="nav-item">
              <NavParts label="You">
                <span className="avatar" />
              </NavParts>
            </span>
          </span>
        </nav>
      )}
      {listed && beside && <aside className="shell-list">{list}</aside>}
      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">{listed && !beside && !selected && list}</main>
    </div>
  )
}
