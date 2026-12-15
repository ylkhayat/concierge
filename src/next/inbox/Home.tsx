// The home pane: what stands beside the list when nothing is open (wide windows). One card, "what to do first": the
// first item of the list that is ON SCREEN (the held list, so the pane and the list never disagree while the "2 new"
// pill waits), why it waits, the one button, one plain sentence for what comes after it, and last, quietly, what shipped
// today. Never blank, and it does not repeat the list.
import { Button } from '../../design/Button.tsx'
import { useHeldRows } from './heldStore.ts'
import { useCounts } from './useInbox.ts'
import { thenOf, type Item } from './waiting.ts'

type Held = Item & { gone?: boolean }

export function Home({ focus, onOpen }: { focus?: string; onOpen: (item: Item) => void; onWork?: () => void }) {
  const rows = useHeldRows<Held>('inbox'),
    counts = useCounts(focus)
  const waiting = rows?.filter((r) => !r.gone),
    top = waiting?.[0]
  const shipped = counts.known ? `${counts.shipped} shipped today` : ''
  return (
    <div className="flex h-full justify-center overflow-y-auto px-8 pt-24">
      <div className="w-full max-w-lg">
        {/* one height whatever it says: the card does not grow or shrink as the list is read */}
        {!rows ? (
          <section aria-label="What to do first" className="card h-72 p-6">
            <div aria-busy="true" aria-label="Reading what needs you" className="space-y-4">
              {[40, 72, 54].map((w) => (
                <span key={w} className="block h-4 rounded-chip bg-fill" style={{ width: `${w}%` }} />
              ))}
            </div>
          </section>
        ) : top ? (
          <section aria-label="What to do first" className="card flex h-72 flex-col p-6">
            <h2 className="label flex h-8 items-center text-fg-4">Start here</h2>
            <p className="line-clamp-3 text-title font-semibold text-fg-1">{top.title}</p>
            <p className="mt-1 truncate text-body text-fg-2">
              <span className="font-mono text-meta text-fg-4">{top.ref}</span> {top.why}
            </p>
            <div className="mt-5">
              <Button variant="primary" size="lg" onClick={() => onOpen(top)}>
                Open it
              </Button>
            </div>
            <div className="mt-auto space-y-1">
              <p className="line-clamp-2 h-10 text-small text-fg-3">{thenOf(waiting!.slice(1))}</p>
              <p className="h-5 text-small tabular-nums text-fg-4">{shipped}</p>
            </div>
          </section>
        ) : (
          // nothing waits: the same card at the same height, saying what was done
          <section
            aria-label="Nothing waits"
            className="card flex h-72 flex-col items-center justify-center p-6 text-center"
          >
            <p className="text-title font-semibold text-fg-1">You are caught up</p>
            <p className="mt-1 h-5 text-small tabular-nums text-fg-3">{shipped}</p>
          </section>
        )}
      </div>
    </div>
  )
}
