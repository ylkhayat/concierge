// Earlier: the runs that ended, under the ones at work (GET /agents/history, server/agentHistory.ts), by the work they
// were for, the newest work first. A piece of work is one line that opens on its runs; a run opens beside the list
// (PastPane.tsx). An answer of the guide, or a run for no work in particular, is its own line.
import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import type { Past } from '../../../server/agentHistory.ts'
import { Button } from '../../design/Button.tsx'
import { Coded } from '../../design/Coded.tsx'
import { plainWords } from '../../design/codeWords.ts'
import { SkeletonRows } from '../../design/Skeleton.tsx'
import { StateMark } from '../../design/StateMark.tsx'
import { wordOf } from '../../../shared/workState.ts'
import { ListRow } from '../kit/Row.tsx'
import { repoShort } from './agentRows.ts'
import { byWork, dayOf, dayTime, endState, endWords, pastMatches, thisWeek, workState } from './past.ts'
import { Heading } from './Part.tsx'
import { Named, StateWord, Under } from './Now.tsx'

const n = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`
const WHEN = 160 // the day's column: as wide as Now's age and control, so the states stand in one line
const PAGE = 20 // works drawn before "Show more"
const GONE: Partial<Record<Past['kind'], string>> = {
  pr: 'A pull request no longer listed',
  ticket: 'A ticket no longer listed',
}
export const titleOf = (p: Past) => p.title || GONE[p.kind] || 'A run'

export function Earlier({
  list,
  loading,
  now,
  words,
  narrow,
  current,
  onPick,
}: {
  list?: Past[]
  loading: boolean
  now: number
  words: string
  /** a row takes two lines */
  narrow: boolean
  /** the key of the one open beside the list */
  current?: string
  onPick: (p: Past) => void
}) {
  // the newest work is open; what you open or close stays so
  const [hand, setHand] = useState<Record<string, boolean>>({})
  const [most, setMost] = useState(PAGE)
  if (!list)
    return loading ? (
      <section aria-label="Earlier" aria-busy>
        <Heading>Earlier</Heading>
        <SkeletonRows rows={6} />
      </section>
    ) : null
  const works = byWork(list).filter((w) => w.runs.some((p) => pastMatches(p, words)))
  if (!works.length) return null
  const first = works.find((w) => !w.alone)
  const run = (p: Past, latest: boolean, under: boolean) => {
    const at = endState(p, latest),
      when = dayTime(p.at, now),
      ended = endWords(p)
    return (
      <ListRow
        key={p.key}
        className={`ag-row ${under ? 'ag-under' : ''}`}
        lead={<StateMark state={at} />}
        {...{
          title: under ? (
            <>
              <span className="ag-task">{p.task}</span>
              <span className="ag-title font-normal text-fg-2">
                <Coded text={ended} />
              </span>
            </>
          ) : (
            <Named task={p.task} title={titleOf(p)} />
          ),
        }}
        label={plainWords(`${p.task} ${under ? ended : titleOf(p)}, ${wordOf(at)}, ${when}`)}
        {...(narrow
          ? { size: '2' as const, sub: <Under at={at} rest={[when, under ? undefined : repoShort(p.repo)]} /> }
          : {
              hint: under ? '' : repoShort(p.repo),
              slots: [
                { w: 144, node: <StateWord at={at} />, align: 'start' as const, key: 'state' },
                { w: WHEN, node: when, key: 'when' },
              ],
            })}
        current={p.key === current}
        onClick={() => onPick(p)}
      />
    )
  }
  return (
    <section aria-label="Earlier">
      <Heading note={`${n(thisWeek(list, now), 'run')} this week, by the work they were for`}>Earlier</Heading>
      {works.slice(0, most).map((w) => {
        const p = w.latest
        if (w.alone) return run(p, true, false)
        const k = `${p.kind}:${p.id}`,
          open = hand[k] ?? (w === first || w.runs.some((r) => r.key === current)),
          at = workState(w),
          runs = n(w.runs.length, 'run'),
          day = dayOf(p.at, now)
        return (
          <div key={k}>
            <ListRow
              className="ag-row"
              data-work={k}
              lead={<ChevronRight aria-hidden data-open={open || undefined} className="ag-chev size-3.5" />}
              {...{
                title: (
                  <>
                    <span className="ag-ref">{p.ref}</span>
                    <span className="ag-title">
                      <Coded text={titleOf(p)} />
                    </span>
                  </>
                ),
              }}
              label={plainWords(`${p.ref} ${titleOf(p)}, ${runs}, ${wordOf(at)}, ${open ? 'open' : 'closed'}`)}
              {...(narrow
                ? { size: '2' as const, sub: <Under at={at} rest={[runs, day]} /> }
                : {
                    slots: [
                      { w: 64, node: runs, key: 'runs' },
                      { w: 144, node: <StateWord at={at} />, align: 'start' as const, key: 'state' },
                      { w: WHEN, node: day, key: 'day' },
                    ],
                  })}
              onClick={() => setHand((h) => ({ ...h, [k]: !open }))}
            />
            {open && w.runs.map((r, i) => run(r, i === 0, true))}
          </div>
        )
      })}
      {works.length > most && (
        <div className="px-pane-pad py-2">
          <Button variant="ghost" size="sm" onClick={() => setMost((m) => m + PAGE)}>
            {`Show ${Math.min(PAGE, works.length - most)} more`}
          </Button>
        </div>
      )}
    </section>
  )
}
