// Standup, in the new design: one column to read before the meeting and say in it, top to bottom: what you did, what
// blocks you, what is next. The facts and what you do with them (read, your own lines, the written summary, copy)
// are the old view's own (src/components/Standup.tsx useStandup); this is only how they are laid out and walked.
import { Check, ChevronLeft, ChevronRight, Copy, FileText, FileType, PinOff, Users } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useView } from '../../App.tsx'
import { dayOf, nextStandup, planOf, progressOf, useStandup } from '../../components/Standup.tsx'
import { useFocus } from '../../components/StandupFlow.tsx'
import { Button } from '../../design/Button.tsx'
import type { MenuItem } from '../../design/Menu.tsx'
import { isTyping, param, setParam } from '../../lib.ts'
import type { Say } from '../../toast.ts'
import { PageHead } from '../kit/PageHead.tsx'
import { Pop } from '../kit/Pop.tsx'
import { DayPicker, Notice, Section, Summary } from './Parts.tsx'
import { copyAll, copyPicked, dayWords, endOf, PARTS, sinceDay, sinceWords, snapDay, stepDay, type Line, type Part } from './standupDays.ts'
import './standup.css'

const asked = () => { const d = param('day'); return d && /^\d{4}-\d\d-\d\d$/.test(d) ? d : undefined }

export function Standup({ onOpenTicket, toast }: { onOpenTicket: (id: string) => void; toast: Say }) {
  const today = nextStandup()
  const [day, setDayState] = useState(() => snapDay(asked() ?? today, today))
  const setDay = (d: string) => { const to = snapDay(d, today); setDayState(to); setParam('day', to === today ? null : to) }
  const [picked, setPickedState] = useState<string[]>(() => (param('teams') ?? '').split(',').filter(Boolean))
  const setPicked = (ts: string[]) => { setPickedState(ts); setParam('teams', ts.length ? ts.join(',') : null) }
  const past = day !== today
  const from = sinceDay(day)
  const { tickets } = useView()
  const { failed, read, s, copied, writing, write, notes, setNotes, busy, teams, done, blockers, plan, copy, copyWritten, did, next, empty } = useStandup(from, picked, toast, tickets, { day, until: past ? endOf(day) : undefined })
  // the facts are this day's once the read that came back counts from where this day counts from (else the last day's are still on screen)
  const here = !!s && new Date(s.since).getTime() === dayOf(from).getTime()
  const focus = useFocus(day)

  const lines: Record<Part, Line[]> = {
    did: done.map((d) => ({ id: d.id, title: d.title, what: progressOf(d), project: d.project, url: d.url })),
    blockers: blockers.map((b) => ({ id: b.id, title: b.title, what: b.why, project: b.project, url: b.url })),
    next: plan.map((n) => ({ id: n.id, title: n.title, what: planOf(n), project: n.project, url: n.url })),
  }
  const nPicked = new Set([...lines.did, ...lines.blockers, ...lines.next].filter((l) => focus.on.has(l.id)).map((l) => l.id)).size
  const mineOf = (p: Part) => notes[p] ?? []
  const total = lines.did.length + lines.blockers.length + lines.next.length + PARTS.reduce((n, p) => n + mineOf(p.id).length, 0)
  const nothing = here && !failed && total === 0

  // a day with nothing offers one line to add; once you press it the three parts show, ready for it
  const [adding, setAdding] = useState(false)
  useEffect(() => setAdding(false), [day])
  const fields = useRef<Partial<Record<Part, HTMLInputElement | null>>>({})
  const addLine = (p: Part, line: string) => setNotes(p, [...mineOf(p), line])
  const removeLine = (p: Part, i: number) => { const before = mineOf(p); setNotes(p, before.filter((_, j) => j !== i)); toast('Removed your line', 'ok', { undo: () => setNotes(p, before) }) }
  const markdown = (md: string, what: string) => void navigator.clipboard.writeText(md).then(() => toast(what), () => toast('Could not copy', 'error'))

  // the keys: j / k walk the rows across the parts, [ ] step a day, t is today, c copies. Space and Enter are the row's own.
  // (Mine, not the kit's: a tooltip left open by a resting pointer must not stop them.)
  const column = useRef<HTMLDivElement>(null)
  const latest = useRef({ day, today, setDay, copy, can: false })
  latest.current = { day, today, setDay, copy, can: here && total > 0 }
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || isTyping(e)) return
      if (document.querySelector('dialog[open], :popover-open:not([role=tooltip])')) return
      const l = latest.current
      if (e.key === 'j' || e.key === 'k') {
        const rows = [...(column.current?.querySelectorAll<HTMLElement>('[data-nav]') ?? [])]
        if (!rows.length) return
        const at = rows.findIndex((r) => r === document.activeElement || r.contains(document.activeElement))
        const down = e.key === 'j'
        const to = rows[Math.min(Math.max((at < 0 ? (down ? -1 : rows.length) : at) + (down ? 1 : -1), 0), rows.length - 1)]
        to.focus(); to.scrollIntoView({ block: 'nearest' })
      } else if (e.key === '[') l.setDay(stepDay(l.day, -1, l.today))
      else if (e.key === ']') l.setDay(stepDay(l.day, 1, l.today))
      else if (e.key === 't') l.setDay(l.today)
      else if (e.key === 'c') { if (l.can) l.copy() }
      else return
      e.preventDefault()
    }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  }, [])

  const more: MenuItem[] = [
    { id: 'md', label: 'Copy as Markdown', icon: FileType, hint: 'Plain text, every ticket a link', disabled: !here || !total, onSelect: () => markdown(copyAll(did, blockers, next, notes), 'Standup copied as Markdown') },
    ...(nPicked ? [{ id: 'picked', label: `Copy the ${nPicked} to talk about`, icon: Copy, onSelect: () => markdown(copyPicked(did, blockers, next, focus.on), 'Copied what you will talk about') } as MenuItem,
      { id: 'clear', label: 'Let every pick go', icon: PinOff, onSelect: focus.clear } as MenuItem] : []),
    ...(s?.written && here ? [{ id: 'written', label: 'Copy the written summary', icon: FileText, onSelect: copyWritten } as MenuItem] : []),
    ...(teams.length > 1 ? [{ separator: true } as MenuItem, { heading: 'Speak for' } as MenuItem,
      ...teams.map((t) => ({ id: `team-${t}`, label: t, icon: picked.includes(t) ? Check : Users, hint: picked.includes(t) ? 'In. Press to leave it out' : picked.length ? 'Out. Press to add it' : 'In (every team is)', onSelect: () => setPicked(picked.includes(t) ? picked.filter((x) => x !== t) : [...picked, t].sort()) } as MenuItem)),
      ...(picked.length ? [{ id: 'all-teams', label: 'Every team', onSelect: () => setPicked([]) } as MenuItem] : [])] : []),
  ]

  return (
    <main className="@container flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHead name="Standup" moreLabel="More about this standup" more={more}
        sub={<span className="flex items-center gap-1 px-0.5">
          <Pop label={<span className="inline-block w-36 text-left">{dayWords(day)}</span>} name="Pick a day" place={{ side: 'bottom', align: 'start' }}>
            <DayPicker day={day} today={today} busy={busy} onPick={setDay} />
          </Pop>
          <span className="w-28 shrink-0 truncate text-small text-fg-3 max-@4xl:hidden">{sinceWords(day)}</span>
          <Button variant="ghost" size="sm" icon={ChevronLeft} label="Previous working day" keys="[" onClick={() => setDay(stepDay(day, -1, today))} />
          <Button variant="ghost" size="sm" icon={ChevronRight} label="Next working day" keys="]" disabled={!past} onClick={() => setDay(stepDay(day, 1, today))} />
          {past && <Button variant="ghost" size="sm" keys="t" onClick={() => setDay(today)}>Today</Button>}
        </span>}
        help={{
          what: 'Read what to say, then say it, top to bottom. Pin the tickets you will talk about; the Copy menu can copy just those.',
          keys: [['j / k', 'walk the rows'], ['Space', 'talk about this one'], ['↵', 'open its ticket'], ['[ / ]', 'step a working day'], ['t', 'go to today'], ['c', 'copy the facts']],
        }}
        primary={<Button variant="primary" icon={copied ? Check : Copy} onClick={copy} disabled={!here || total === 0} keys="c">Copy</Button>} />
      <div className="min-h-0 flex-1 overflow-y-auto" style={{ scrollbarGutter: 'stable' }}>
        <div className="flex flex-col gap-6 px-2 pb-10 pt-2 @7xl:flex-row @7xl:items-start @7xl:gap-10">
          <div ref={column} key={day} className="standup-in w-full min-w-0 max-w-180 @7xl:shrink-0">
            {failed && !here ? (
              <Notice role="alert" action={<Button variant="quiet" onClick={() => void read()}>Try again</Button>}>Couldn’t read your standup. Nothing is lost; try again in a moment.</Notice>
            ) : nothing && !adding ? (
              <Notice action={<Button variant="quiet" onClick={() => { setAdding(true); setTimeout(() => fields.current.did?.focus(), 50) }}>Add a line</Button>}>Nothing to report {sinceWords(day)}</Notice>
            ) : (
              <div className="flex flex-col gap-6">
                {PARTS.map((p) => (
                  <Section key={p.id} part={p.id} name={p.name} none={p.none} add={p.add} lines={here ? lines[p.id] : undefined} mine={here ? mineOf(p.id) : []} reading={p.id === 'did' ? 3 : p.id === 'blockers' ? 1 : 2}
                           wait={past && p.id !== 'did' ? 'Not kept for a day that has passed' : undefined}
                           picks={focus.on} onOpen={onOpenTicket} onPick={focus.toggle} onAdd={(l) => addLine(p.id, l)} onRemove={(i) => removeLine(p.id, i)} field={(el) => { fields.current[p.id] = el }} />
                ))}
              </div>
            )}
          </div>
          <aside className="order-first w-full min-w-0 max-w-180 px-3 @7xl:sticky @7xl:top-2 @7xl:order-none @7xl:w-90 @7xl:max-w-none @7xl:shrink-0 @7xl:px-0">
            <Summary key={day} w={here ? s?.written : undefined} reading={!here && !failed} writing={writing} past={past} empty={!here || empty} onWrite={write} onCopy={copyWritten} onOpen={onOpenTicket} />
          </aside>
        </div>
      </div>
    </main>
  )
}
