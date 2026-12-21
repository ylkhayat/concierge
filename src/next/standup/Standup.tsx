// Standup, in the new design: a board of three columns that fills the pane and never scrolls the page: what you did
// since the last standup, what blocks you, what is today. The facts and what you do with them (read, your own lines,
// the written summary, copy) are the old view's own (src/components/Standup.tsx useStandup); this is how they are laid out and walked.
import { Swap } from '../../design/Swap.tsx'
import { KEYS } from '../../shortcuts.ts'
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Plus,
  FileText,
  FileType,
  PinOff,
  Users,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useView } from '../../App.tsx'
import { dayOf, nextStandup, planOf, progressOf, useStandup } from '../../components/Standup.tsx'
import { useFocus } from '../../components/StandupFlow.tsx'
import { Button, IconButton } from '../../design/Button.tsx'
import { atLeast, useBand } from '../../design/bands.ts'
import { Sheet as Dialog } from '../../design/Dialog.tsx'
import { ErrorState } from '../../design/Empty.tsx'
import { TabBar } from '../../design/TabBar.tsx'
import { Menu, type MenuItem } from '../../design/Menu.tsx'
import { isTyping, param, setParam } from '../../lib.ts'
import type { Say } from '../../toast.ts'
import { Bar, Page } from '../kit/Page.tsx'
import { PageHead } from '../kit/PageHead.tsx'
import { PaneHead, PaneScroll } from '../kit/Panes.tsx'
import { Pop } from '../kit/Pop.tsx'
import { DayPicker, Panel, SummaryBody } from './Parts.tsx'
import {
  copyAll,
  copyPicked,
  dayShort,
  endOf,
  markOfBlocker,
  markOfDid,
  markOfNext,
  PARTS,
  sinceDay,
  sinceWords,
  snapDay,
  stepDay,
  titleOf,
  type Line,
  type Part,
} from './standupDays.ts'
import './standup.css'

const asked = () => {
  const d = param('day')
  return d && /^\d{4}-\d\d-\d\d$/.test(d) ? d : undefined
}
const IDS: Part[] = ['did', 'blockers', 'next']

export function Standup({ onOpenTicket, toast }: { onOpenTicket: (id: string) => void; toast: Say }) {
  const today = nextStandup()
  const [day, setDayState] = useState(() => snapDay(asked() ?? today, today))
  const setDay = (d: string) => {
    const to = snapDay(d, today)
    setDayState(to)
    setParam('day', to === today ? null : to)
  }
  const [picked, setPickedState] = useState<string[]>(() => (param('teams') ?? '').split(',').filter(Boolean))
  const setPicked = (ts: string[]) => {
    setPickedState(ts)
    setParam('teams', ts.length ? ts.join(',') : null)
  }
  const past = day !== today
  const from = sinceDay(day)
  const { tickets } = useView()
  const {
    failed,
    read,
    s,
    copied,
    writing,
    write,
    notes,
    setNotes,
    busy,
    teams,
    done,
    blockers,
    plan,
    copy,
    copyWritten,
    did,
    next,
    empty,
  } = useStandup(from, picked, toast, tickets, { day, until: past ? endOf(day) : undefined })
  // the facts are this day's once the read that came back counts from where this day counts from (else the last day's are still on screen)
  const here = !!s && new Date(s.since).getTime() === dayOf(from).getTime()
  const focus = useFocus(day)

  const lines: Record<Part, Line[]> = {
    did: done.map((d) => ({
      id: d.id,
      title: d.title,
      what: progressOf(d),
      mark: markOfDid(progressOf(d)),
      project: d.project,
      url: d.url,
    })),
    blockers: blockers.map((b) => ({
      id: b.id,
      title: b.title,
      what: b.why,
      mark: markOfBlocker(b.kind),
      project: b.project,
      url: b.url,
    })),
    next: plan.map((n) => ({
      id: n.id,
      title: n.title,
      what: planOf(n),
      mark: markOfNext(n.kind),
      project: n.project,
      url: n.url,
    })),
  }
  const mineOf = (p: Part) => notes[p] ?? []
  const nPicked = new Set(
    [...lines.did, ...lines.blockers, ...lines.next].filter((l) => focus.on.has(l.id)).map((l) => l.id),
  ).size
  const total =
    lines.did.length + lines.blockers.length + lines.next.length + IDS.reduce((n, p) => n + mineOf(p).length, 0)
  const countOf = (p: Part) => (here ? lines[p].length + mineOf(p).length : undefined)

  const [col, setColState] = useState(0) // under wide: the one column shown (3 is the summary)
  const setCol = (i: number) => setColState(i)
  const [adding, setAdding] = useState<Part | null>(null)
  const [summary, setSummary] = useState(false)
  useEffect(() => setAdding(null), [day])
  const addLine = (p: Part, line: string) => setNotes(p, [...mineOf(p), line])
  const removeLine = (p: Part, i: number) => {
    const before = mineOf(p)
    setNotes(
      p,
      before.filter((_, j) => j !== i),
    )
    toast('Removed your line', 'ok', { undo: () => setNotes(p, before) })
  }
  const markdown = (md: string, what: string) =>
    void navigator.clipboard.writeText(md).then(
      () => toast(what),
      () => toast('Could not copy', 'error'),
    )

  // the keys. j / k walk the rows across the columns, h / l and the arrows move between columns, 1 2 3 jump to one, [ ] step a day,
  // t is today, c copies, s is the summary. Space and Enter are the row's own. (Mine, not the kit's: a tooltip left
  // open by a resting pointer must not stop them.)
  const board = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const latest = useRef({ day, today, setDay, copy, can: false, col })
  latest.current = { day, today, setDay, copy, can: here && total > 0, col }
  useEffect(() => {
    const goCol = (i: number) => {
      setCol(i)
      setTimeout(
        () =>
          board.current?.querySelector<HTMLElement>(`[data-col="${i}"] [data-nav], [data-col="${i}"] button`)?.focus(),
        30,
      )
    }
    const f = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || isTyping(e)) return
      if (document.querySelector('dialog[open], :popover-open:not([role=tooltip])')) return
      const l = latest.current
      const at = Number(
        (document.activeElement as HTMLElement | null)?.closest('[data-col]')?.getAttribute('data-col') ?? l.col,
      )
      if (e.key === 'j' || e.key === 'k') {
        const rows = [...(board.current?.querySelectorAll<HTMLElement>('[data-nav]') ?? [])].filter(
          (r) => r.offsetParent !== null,
        )
        if (!rows.length) return
        const i = rows.findIndex((r) => r === document.activeElement)
        const down = e.key === 'j'
        const to =
          rows[Math.min(Math.max((i < 0 ? (down ? -1 : rows.length) : i) + (down ? 1 : -1), 0), rows.length - 1)]
        to.focus()
        to.scrollIntoView({ block: 'nearest' })
      } else if (e.key === 'h' || e.key === 'ArrowLeft') goCol(Math.max(0, at - 1))
      else if (e.key === 'l' || e.key === 'ArrowRight') goCol(Math.min(2, at + 1))
      else if (e.key === '1' || e.key === '2' || e.key === '3') goCol(Number(e.key) - 1)
      else if (e.key === '[') l.setDay(stepDay(l.day, -1, l.today))
      else if (e.key === ']') l.setDay(stepDay(l.day, 1, l.today))
      else if (e.key === 't') l.setDay(l.today)
      else if (e.key === 'c') {
        if (l.can) l.copy()
      } else if (e.key === 's') setSummary(true)
      else return
      e.preventDefault()
    }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  }, [])

  const more: MenuItem[] = [
    {
      id: 'md',
      label: 'Copy as Markdown',
      icon: FileType,
      disabled: !here || !total,
      onSelect: () => markdown(copyAll(did, blockers, next, notes), 'Copied as Markdown'),
    },
    ...(nPicked
      ? [
          {
            id: 'picked',
            label: `Copy the ${nPicked} picked`,
            icon: Copy,
            onSelect: () => markdown(copyPicked(did, blockers, next, focus.on), 'Copied'),
          } as MenuItem,
          { id: 'clear', label: 'Clear picks', icon: PinOff, onSelect: focus.clear } as MenuItem,
        ]
      : []),
    ...(s?.written && here
      ? [{ id: 'written', label: 'Copy the summary', icon: FileText, onSelect: copyWritten } as MenuItem]
      : []),
    ...(teams.length > 1
      ? [
          { separator: true } as MenuItem,
          { heading: 'Teams' } as MenuItem,
          ...teams.map(
            (t) =>
              ({
                id: `team-${t}`,
                label: t,
                icon: picked.includes(t) ? Check : Users,
                onSelect: () => setPicked(picked.includes(t) ? picked.filter((x) => x !== t) : [...picked, t].sort()),
              }) as MenuItem,
          ),
          ...(picked.length
            ? [{ id: 'all-teams', label: 'Every team', onSelect: () => setPicked([]) } as MenuItem]
            : []),
        ]
      : []),
  ]
  const written = here ? s?.written : undefined
  const noneOf = (p: Part) =>
    p === 'did'
      ? titleOf('did', day, today) === 'Yesterday'
        ? 'Nothing yesterday'
        : `Nothing ${sinceWords(day)}`
      : PARTS.find((x) => x.id === p)!.none

  const band = useBand(stage)
  const wide = !!band && atLeast(band, 'wide')
  const ultra = band === 'ultra'
  const sheet = summary && wide && !ultra
  const summaryBody = (
    <SummaryBody
      w={written}
      reading={!here && !failed}
      writing={writing}
      past={past}
      onOpen={(id) => {
        setSummary(false)
        onOpenTicket(id)
      }}
    />
  )
  const summaryActions = (
    <>
      {written && !writing && (
        <Button variant="quiet" size="sm" icon={Copy} onClick={copyWritten}>
          Copy
        </Button>
      )}
      {!past && (
        <Button variant="primary" size="sm" busy={writing} disabled={writing || !here || empty} onClick={write}>
          <Swap on={written} alt="Write again">
            Write it now
          </Swap>
        </Button>
      )}
    </>
  )

  return (
    <Page
      label="Standup"
      head={
        <PageHead
          name="Standup"
          tools={
            <span className="flex items-center gap-1">
              <IconButton
                icon={ChevronLeft}
                label="Previous working day"
                keys={KEYS.prev}
                onClick={() => setDay(stepDay(day, -1, today))}
              />
              <Pop
                label={<span className="inline-block w-24 text-center nums">{dayShort(day)}</span>}
                name="Pick a day"
                place={{ side: 'bottom', align: 'start' }}
              >
                <DayPicker day={day} today={today} busy={busy} onPick={setDay} />
              </Pop>
              <IconButton
                icon={ChevronRight}
                label="Next working day"
                keys={KEYS.next}
                disabled={!past}
                onClick={() => setDay(stepDay(day, 1, today))}
              />
              {past && (
                <Button variant="ghost" size="sm" keys={KEYS.today} onClick={() => setDay(today)}>
                  Today
                </Button>
              )}
            </span>
          }
          help={{
            what: 'Pin what you will talk about.',
            keys: [
              ['j / k', 'walk the rows'],
              ['h / l / 1 / 2 / 3', 'columns'],
              ['Space', 'pin a row'],
              ['Enter', 'open its ticket'],
              ['[ / ]', 'step a day'],
              ['t', 'today'],
              ['c', 'copy'],
              ['s', 'summary'],
            ],
          }}
          primary={
            <>
              {!ultra && wide && (
                <Button variant="ghost" icon={FileText} keys={KEYS.summary} onClick={() => setSummary(true)}>
                  Summary
                  {written && <span aria-hidden className="ml-1 size-1.5 rounded-full bg-accent" />}
                </Button>
              )}
              <span className="inline-flex items-center gap-px">
                <Button
                  variant="primary"
                  size="lg"
                  icon={copied ? Check : Copy}
                  onClick={copy}
                  disabled={!here || total === 0}
                  keys={KEYS.copy}
                  className="rounded-r-none"
                >
                  Copy
                </Button>
                <Menu
                  variant="primary"
                  size="lg"
                  icon={ChevronDown}
                  label="Copy as, and the teams"
                  items={more}
                  side="bottom"
                  align="end"
                  className="rounded-l-none"
                />
              </span>
            </>
          }
        />
      }
      bar={
        wide ? undefined : (
          <Bar
            end={
              col < 3 ? (
                <IconButton
                  icon={Plus}
                  label="Add a line"
                  aria-expanded={adding === IDS[col]}
                  onClick={() => setAdding(adding === IDS[col] ? null : IDS[col])}
                />
              ) : undefined
            }
          >
            <TabBar
              label="Column"
              value={col === 3 ? 'summary' : IDS[col]}
              onChange={(v) => setCol(v === 'summary' ? 3 : IDS.indexOf(v))}
              tabs={[
                ...IDS.map((p) => ({
                  id: p,
                  label: titleOf(p, day, today),
                  count: countOf(p),
                  tone: p === 'blockers' && (countOf(p) ?? 0) > 0 ? ('fail' as const) : undefined,
                })),
                { id: 'summary' as const, label: 'Summary' },
              ]}
            />
          </Bar>
        )
      }
    >
      <div ref={stage} className="min-h-0 flex-1">
        <div ref={board} className="sd-board" data-band={band} data-dock-stage="">
          {PARTS.map((p, i) => (
            <Panel
              key={p.id}
              part={p.id}
              index={i}
              {...{ title: titleOf(p.id, day, today) }}
              none={noneOf(p.id)}
              add={p.add}
              active={wide || col === i}
              lines={here ? lines[p.id] : undefined}
              mine={here ? mineOf(p.id) : []}
              picks={focus.on}
              quiet={past && p.id !== 'did' ? 'Only known for today' : undefined}
              error={
                failed && !here && i === 0 ? (
                  <ErrorState quiet align="start" {...{ title: 'Couldn’t read it' }} retry={() => void read()} />
                ) : undefined
              }
              adding={adding === p.id}
              onAdding={(on) => setAdding(on ? p.id : null)}
              onOpen={onOpenTicket}
              onPick={focus.toggle}
              onAdd={(l) => addLine(p.id, l)}
              onRemove={(j) => removeLine(p.id, j)}
            />
          ))}
          {(ultra || (!wide && col === 3)) && (
            <section aria-label="Summary" className="sd-col sd-summary">
              <PaneHead end={summaryActions}>
                <span className="type-small font-medium text-fg-1">Summary</span>
              </PaneHead>
              <PaneScroll>
                <div className="px-pane-pad pb-4">{summaryBody}</div>
              </PaneScroll>
            </section>
          )}
        </div>
      </div>
      <Dialog
        open={sheet}
        edge="right"
        onClose={() => setSummary(false)}
        {...{ title: 'Summary' }}
        footer={summaryActions}
      >
        {summaryBody}
      </Dialog>
    </Page>
  )
}
