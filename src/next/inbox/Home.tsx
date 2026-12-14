// The home pane: what stands beside the list when nothing is open (wide windows). One card, "Start here", with the
// first thing to take and the one button of the screen; under it two quiet numbers. Never blank, never more.
import { Button } from '../../design/Button.tsx'
import { CaughtUp, useSynced } from './Inbox.tsx'
import { useCounts, useInbox } from './useInbox.ts'
import { kindsOf, type Item } from './waiting.ts'

const Count = ({ n, label, known }: { n: number; label: string; known: boolean }) => (
  <div className="min-w-0 flex-1">
    <p className="flex h-8 items-center text-display font-semibold tabular-nums text-fg-1">{known ? n : <span aria-hidden className="block h-5 w-6 rounded-chip bg-fill" />}</p>
    <p className="truncate text-small text-fg-3">{label}</p>
  </div>
)

export function Home({ focus, onOpen, onWork }: { focus?: string; onOpen: (item: Item) => void; onWork: () => void }) {
  const live = useInbox(focus), counts = useCounts(focus), synced = useSynced()
  const quiet = counts.known && counts.workingKnown && !counts.working && !counts.shipped // two zeros: the row keeps its place, unseen
  const kinds = live ? kindsOf(live) : []
  const top = live?.[0] // the first of what waits: what the one button opens
  return (
    <div className="flex h-full items-center justify-center overflow-y-auto px-8 py-10">
      <div className="w-full max-w-xl">
        {!live ? (
          <section aria-label="Summary" className="card flex h-64 flex-col p-6">
            <div aria-busy="true" aria-label="Reading what needs you" className="space-y-4">
              {[60, 48, 54].map((w) => <span key={w} className="block h-4 rounded-chip bg-fill" style={{ width: `${w}%` }} />)}
            </div>
          </section>
        ) : top ? (
          // the card keeps one height whatever it says (room for every kind, the most there can be)
          <section aria-label="What waits" className="card flex h-64 flex-col p-6">
            <ul className="space-y-1">
              {kinds.map((k) => (
                <li key={k.id}>
                  <Button variant="ghost" className="-mx-2 h-8 w-full justify-start text-body text-fg-1" onClick={() => onOpen(k.first)}>
                    <span className="min-w-0 truncate"><span className="font-semibold tabular-nums">{k.label.split(' ')[0]}</span>{k.label.slice(k.label.indexOf(' '))}</span>
                  </Button>
                </li>
              ))}
            </ul>
            <div className="mt-auto"><Button variant="primary" size="lg" onClick={() => onOpen(top)}>Open the first</Button></div>
          </section>
        ) : (
          // the list beside it says "Nothing needs you": here the one calm card, and the way on
          <div className="flex h-64 items-center justify-center"><CaughtUp synced={synced} onWork={onWork} /></div>
        )}
        {/* the numbers are the other places' own; two zeros are not worth a row */}
        <div aria-hidden={quiet} className={`mt-8 flex gap-6 px-6 ${quiet ? 'invisible' : ''}`}>
          <Count known={counts.workingKnown} n={counts.working} label={counts.working === 1 ? 'agent at work' : 'agents at work'} />
          <Count known={counts.known} n={counts.shipped} label="shipped today" />
        </div>
      </div>
    </div>
  )
}
