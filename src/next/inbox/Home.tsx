// The home pane: what stands beside the list when nothing is open (wide windows). One card: under each of the list's
// counted sections one line per kind that is in it (its count, its colour, the words the rows use), each opening the
// first of its kind, and the one button of the screen. Under it, one quiet line. Never blank, never more.
import { Button } from '../../design/Button.tsx'
import { CaughtUp } from './Inbox.tsx'
import { useCounts, useInbox } from './useInbox.ts'
import { summaryOf, type Item, type Tone } from './waiting.ts'

const DOT: Record<Tone, string> = { wait: 'bg-wait', fail: 'bg-fail', run: 'bg-run', idle: 'bg-fg-4', ok: 'bg-ok' }

export function Home({ focus, onOpen, onWork }: { focus?: string; onOpen: (item: Item) => void; onWork: () => void }) {
  const live = useInbox(focus), counts = useCounts(focus)
  const groups = live ? summaryOf(live) : []
  const top = live?.[0] // the first of what waits: what the one button opens
  return (
    <div className="flex h-full justify-center overflow-y-auto px-8 pt-24">
      <div className="w-full max-w-lg">
        {/* the card keeps one height whatever it says, and the line under it keeps its place */}
        {!live ? (
          <section aria-label="Summary" className="card h-96 p-6">
            <div aria-busy="true" aria-label="Reading what needs you" className="space-y-4">
              {[60, 48, 54].map((w) => <span key={w} className="block h-4 rounded-chip bg-fill" style={{ width: `${w}%` }} />)}
            </div>
          </section>
        ) : groups.length ? (
          <section aria-label="What waits" className="card flex h-96 flex-col p-6">
            <div className="min-h-0 flex-1 overflow-y-auto" style={{ scrollbarGutter: 'stable' }}>
              {groups.map((g) => (
                <div key={g.title}>
                  <h2 className="label flex h-8 items-center gap-2 text-fg-4">{g.title}<span className="tabular-nums text-fg-3">{g.n}</span></h2>
                  <ul>
                    {g.kinds.map((k) => (
                      <li key={k.label}>
                        <Button variant="ghost" className="-mx-2 h-9 w-full justify-start gap-3 text-body text-fg-1" onClick={() => onOpen(k.first)}>
                          <span className="w-6 shrink-0 text-right font-semibold tabular-nums">{k.n}</span>
                          <span aria-hidden className={`size-2 shrink-0 rounded-full ${DOT[k.tone]}`} />
                          <span className="min-w-0 truncate font-normal">{k.label}</span>
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="pt-4">{top && <Button variant="primary" size="lg" onClick={() => onOpen(top)}>Open the first</Button>}</div>
          </section>
        ) : (
          // the list beside it says only when it was read: here the message and the way on
          <div className="flex h-96 items-start justify-center"><CaughtUp onWork={onWork} /></div>
        )}
        <p className="mt-6 h-5 px-6 text-small tabular-nums text-fg-3">{counts.known ? `${counts.shipped} shipped today` : ''}</p>
      </div>
    </div>
  )
}
