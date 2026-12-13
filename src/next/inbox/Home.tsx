// The home pane: what stands beside the list when nothing is open (wide windows). One card, "Start here", with the
// first thing to take and the one button of the screen; under it two quiet numbers. Never blank, never more.
import { Check } from 'lucide-react'
import { Button } from '../../design/Button.tsx'
import { useSynced } from './Inbox.tsx'
import { useCounts, useInbox } from './useInbox.ts'
import { isNext, type Item } from './waiting.ts'

const Count = ({ n, label, known }: { n: number; label: string; known: boolean }) => (
  <div className="min-w-0 flex-1">
    <p className="flex h-8 items-center text-display font-semibold tabular-nums text-fg-1">{known ? n : <span aria-hidden className="block h-5 w-6 rounded-chip bg-fill" />}</p>
    <p className="truncate text-small text-fg-3">{label}</p>
  </div>
)

export function Home({ focus, onOpen, onWork }: { focus?: string; onOpen: (item: Item) => void; onWork: () => void }) {
  const live = useInbox(focus), counts = useCounts(focus), synced = useSynced()
  const quiet = counts.known && counts.workingKnown && !counts.working && !counts.shipped // two zeros: the row keeps its place, unseen
  const top = live?.find((i) => !isNext(i)) ?? live?.[0] // what is owed first; with nothing owed, the first of up next
  return (
    <div className="flex h-full items-center justify-center overflow-y-auto px-8 py-10">
      <div className="w-full max-w-xl">
        {!live ? (
          <section aria-label="Start here" className="card flex h-44 flex-col p-6">
            <div aria-busy="true" aria-label="Reading what needs you" className="space-y-3">
              <span className="block h-3 w-20 rounded-chip bg-fill" /><span className="block h-5 w-4/5 rounded-chip bg-fill" /><span className="block h-3 w-2/5 rounded-chip bg-fill" />
            </div>
          </section>
        ) : top ? (
          // the card keeps one height whatever it says
          <section aria-label="Start here" className="card flex h-44 flex-col p-6">
            <h2 className="label text-fg-4">Start here</h2>
            <p className="mt-2 truncate text-title font-semibold text-fg-1">{top.title}</p>
            <p className="mt-1 truncate text-body text-fg-3">{top.why} <span className="font-mono text-meta text-fg-4">{top.ref}</span></p>
            <div className="mt-auto"><Button variant="primary" size="lg" onClick={() => onOpen(top)}>Open it</Button></div>
          </section>
        ) : (
          // the list beside it says "Nothing needs you": here only when it was read and the way on
          <section aria-label="Caught up" className="flex h-44 flex-col items-center justify-center gap-2 text-center">
            <span className="grid size-9 place-items-center rounded-full bg-ok/10 text-ok-text"><Check aria-hidden className="size-4" /></span>
            <p className="h-5 text-small text-fg-3">{synced}</p>
            <Button variant="quiet" onClick={onWork}>See all work</Button>
          </section>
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
