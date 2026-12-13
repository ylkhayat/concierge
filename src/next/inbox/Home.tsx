// The home pane: what stands beside the list when nothing is open (wide windows). One card, "Start here", with the
// first thing to take and the one button of the screen; under it three quiet numbers. Never blank, never more.
import { Check } from 'lucide-react'
import { Button } from '../../design/Button.tsx'
import { plainClick, useSynced } from './Inbox.tsx'
import { useCounts, useInbox } from './useInbox.ts'
import type { Item } from './waiting.ts'

const Count = ({ n, label, known }: { n: number; label: string; known: boolean }) => (
  <div className="min-w-0 flex-1">
    <p className="h-8 text-display font-semibold tabular-nums text-fg-1">{known ? n : <span aria-hidden className="mt-2 block h-5 w-6 rounded-chip bg-fill" />}</p>
    <p className="truncate text-small text-fg-3">{label}</p>
  </div>
)

export function Home({ focus, onOpen, onWork }: { focus?: string; onOpen: (item: Item) => void; onWork: () => void }) {
  const live = useInbox(focus), counts = useCounts(focus), synced = useSynced()
  const top = live?.[0]
  return (
    <div className="flex h-full items-center justify-center overflow-y-auto px-8 py-10">
      <div className="w-full max-w-xl">
        {/* the card keeps one height whatever it says: reading, the first thing to take, or nothing */}
        <section aria-label="Start here" className="card flex h-44 flex-col p-6">
          {!live ? (
            <div aria-busy="true" aria-label="Reading what needs you" className="space-y-3">
              <span className="block h-3 w-20 rounded-chip bg-fill" /><span className="block h-5 w-4/5 rounded-chip bg-fill" /><span className="block h-3 w-2/5 rounded-chip bg-fill" />
            </div>
          ) : top ? (
            <>
              <h2 className="label text-fg-4">Start here</h2>
              <p className="mt-2 truncate text-title font-semibold text-fg-1">{top.title}</p>
              <p className="mt-1 truncate text-body text-fg-3">{top.why} <span className="font-mono text-meta text-fg-4">{top.ref}</span></p>
              <div className="mt-auto"><Button variant="primary" size="lg" onClick={() => onOpen(top)}>Open it</Button></div>
            </>
          ) : (
            <>
              <h2 className="label flex items-center gap-1.5 text-ok-text"><Check aria-hidden className="size-3.5" />All clear</h2>
              <p className="mt-2 text-title font-semibold text-fg-1">Nothing needs you</p>
              <p className="mt-1 h-5 text-body text-fg-3">{synced}</p>
              <div className="mt-auto"><a href="/work" onClick={plainClick(onWork)} className="rounded-chip text-small font-medium text-accent-text hover:underline">See all work</a></div>
            </>
          )}
        </section>
        <div className="mt-8 flex gap-6 px-6">
          <Count known={counts.known} n={counts.needs} label={counts.needs === 1 ? 'needs you' : 'need you'} />
          <Count known={counts.known} n={counts.working} label={counts.working === 1 ? 'agent at work' : 'agents at work'} />
          <Count known={counts.known} n={counts.shipped} label="shipped today" />
        </div>
      </div>
    </div>
  )
}
