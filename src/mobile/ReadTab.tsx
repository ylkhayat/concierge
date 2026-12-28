// Read: the explanations to go through, one PR after another (grouped by stack as the desktop reads them). A row
// pushes its reader: the tour, then on to the next one.
import { ArrowUpRight, CircleEllipsis } from 'lucide-react'
import type { PrView, TicketView } from '../lib.ts'
import { readingList } from '../components/Read.tsx'
import { Count } from '../design/Count.tsx'
import { useSignal } from '../signals.ts'
import { stateOfPr } from '../../shared/workState.ts'
import { Empty } from '../design/Empty.tsx'
import { Cell, Group, Screen, SkeletonGroup, NavIcon, Tap, type BackTo } from './kit.tsx'
import { RULES, repoOf, TourBody, type Toast } from './parts.tsx'
import { on } from './TicketsTab.tsx'

export function ReadTab({
  prs,
  tickets,
  onOpen,
  onMenu,
  onRefresh,
  machine,
  top,
}: {
  prs?: PrView[]
  tickets: TicketView[]
  onOpen: (id: string) => void
  onMenu: () => void
  onRefresh: () => Promise<unknown>
  machine?: string
  top: number
}) {
  const groups = prs ? readingList(prs, tickets, RULES) : []
  const order = groups.flatMap((g) => g.prs)
  const unread = useSignal('to-read')
  return (
    <Screen
      name="Read"
      top={top}
      sub={
        prs ? (
          order.length ? (
            <>
              {`${order.length} explanation${order.length === 1 ? '' : 's'}`}
              {!!unread && (
                <>
                  {' · '}
                  <Count name="to-read" words />
                </>
              )}
              {on(machine)}
            </>
          ) : (
            'Nothing to read yet'
          )
        ) : (
          ' '
        )
      }
      trailing={<NavIcon icon={CircleEllipsis} label="More" onClick={onMenu} />}
      onRefresh={onRefresh}
    >
      {!prs ? (
        <SkeletonGroup rows={5} header={false} />
      ) : !order.length ? (
        <Empty className="py-16" title="Nothing to read yet" hint="Explain a pull request to read it here." />
      ) : (
        groups.map(({ unit, prs: list }) => (
          <Group key={unit.key} head={unit.kind !== 'pr' ? unit.title : undefined}>
            {list.map((p) => {
              const stale = p.explain?.headSha && p.explain.headSha !== p.headSha
              return (
                <Cell
                  key={p.id}
                  at={stateOfPr(p)}
                  text={p.title}
                  sub={`${repoOf(p)}#${p.number}${stale ? ' · explained for an earlier push' : ''}`}
                  onClick={() => onOpen(p.id)}
                />
              )
            })}
          </Group>
        ))
      )}
    </Screen>
  )
}

/** One explanation, pushed over the list: its tour, then on to the next in the reading order. */
export function ReadPage({
  pr,
  prs,
  tickets,
  toast,
  back,
  onNext,
}: {
  pr: PrView
  prs: PrView[]
  tickets: TicketView[]
  toast: Toast
  back: BackTo
  onNext: (id: string) => void
}) {
  const order = readingList(prs, tickets, RULES).flatMap((g) => g.prs)
  const next = order[order.findIndex((p) => p.id === pr.id) + 1]
  return (
    <Screen
      fill
      name={pr.title}
      back={back}
      trailing={
        <Tap className="ios-navbtn" aria-label="Open on GitHub" onClick={() => open(pr.url, '_blank')}>
          <ArrowUpRight aria-hidden />
        </Tap>
      }
    >
      <TourBody
        key={pr.id}
        pr={pr}
        prs={prs}
        toast={toast}
        onFinish={
          next
            ? { label: `Next: #${next.number}`, go: () => onNext(next.id) }
            : { label: 'All explanations', go: back.onBack }
        }
      />
    </Screen>
  )
}
