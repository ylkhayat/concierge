// The Inbox: every open piece of work, what needs you first (waiting.ts). Three headings are open, each row with the one
// thing to do with it on it: what is ready to publish, what needs you, what failed. The others are one line each, with
// how many and what comes next. It holds still while you read it (hold.ts): a row that was acted on says so in its
// place, and what the live lists would add or move waits behind a pill until you press it or look away.
// It is worked from the keyboard: the row you are on is filled, Enter presses its button, and the keys at the foot do
// the rest (`onKey`). Beside it, where there is room, a pane says what that button will do (Preview.tsx).
import {
  Archive,
  AlarmClock,
  Check,
  ChevronRight,
  Inbox as InboxIcon,
  RotateCw,
  Sparkles,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ActBtn, Button, IconButton } from '../../design/Button.tsx'
import { Count } from '../../design/Count.tsx'
import { Empty } from '../../design/Empty.tsx'
import { Kbd } from '../../design/Kbd.tsx'
import { K } from '../../design/shortcuts.ts'
import { StateMark, stateText } from '../../design/StateMark.tsx'
import { useBasic } from '../../level.ts'
import { useNow, useStable } from '../../lib.ts'
import { useConnected } from '../../live.ts'
import { short } from '../../time.ts'
import { SETUP, setupRows } from '../../../shared/setup.ts'
import { HEADING_SIGNAL, type Scope } from '../../../shared/signals.ts'
import { wordOf, type GroupName } from '../../../shared/workState.ts'
import { openSetup, useSetup } from '../../setup.ts'
import { useNext, useSignal } from '../../signals.ts'
import { useLevelSwitch } from '../kit/LevelSwitch.tsx'
import { GoneRow, GroupHead, WorkRow } from '../kit/Row.tsx'
import { sectionsOf } from '../shell/workRows.ts'
import { letGo, usePressed } from './acts.ts'
import { isLeft, untilSays, type Left } from './away.ts'
import { bringBack, broughtBack, forget, nextUndo, putAway, undoLast, useLeft } from './awayStore.ts'
import { keys, useSayCurrent } from './current.ts'
import { usePublishHeld } from './heldStore.ts'
import { Meanwhile, useAwayRead, type AwayPart } from './Meanwhile.tsx'
import { doVerb, RowButton, useRowPublish } from './RowButton.tsx'
import { plainClick, Reading } from './Rows.tsx'
import { SkillPlans, useSkillLines } from './SkillPlans.tsx'
import { AwayMenu, SnoozeButton } from './SnoozeButton.tsx'
import { useHeldList } from './useHeldList.ts'
import { useItems } from './useInbox.ts'
import { useVerbs } from './useVerb.ts'
import type { Facts } from './useVerb.ts'
import { awaySays, closedGroups, hintOf, inList, isYours, type Item } from './waiting.ts'
import './inbox.css'

const GIVE_UP = 8000 // ms without the live connection before the wait is said to have failed

export { plainClick }

/** The one calm block for an empty place: said once, with the one way on. No card, no border: the kit's Empty, under
 *  the names the lists use (`quiet`: one line a row tall, for a section with nothing in it). */
export function Calm({
  icon = Check,
  heading,
  line,
  action,
  onAction,
  quiet,
  className,
}: {
  icon?: LucideIcon
  heading: string
  line?: ReactNode
  action?: string
  onAction?: () => void
  quiet?: boolean
  className?: string
}) {
  // (the kit names the sentence `title`: given as an object, since the design ratchet counts every such attribute as a tooltip)
  const says = { title: heading, hint: line }
  return quiet ? (
    <Empty quiet className={className} {...says} />
  ) : (
    <Empty
      icon={icon}
      className={className}
      {...says}
      action={
        action && (
          <Button variant="quiet" onClick={onAction}>
            {action}
          </Button>
        )
      }
    />
  )
}

const SEEN = 'level-intro'
/** The first time this browser opens the app in Basic: one line over the foot of the list saying Concierge
 *  starts condensed, with the way to Advanced and "Got it". Gone once answered. */
function LevelNote() {
  const basic = useBasic()
  const [gone, setGone] = useState(() => {
    try {
      return !!localStorage.getItem(SEEN)
    } catch {
      return true
    }
  })
  const done = () => {
    try {
      localStorage.setItem(SEEN, '1')
    } catch {
      /* private window */
    }
    setGone(true)
  }
  const sw = useLevelSwitch()
  if (!basic || gone) return sw.dialog
  return (
    <aside aria-label="About Basic" className="level-note">
      {/* one line: what it is, the way to Advanced, and the way to dismiss it (the list's rows end above it) */}
      <div className="px-pane-pad">
        <Sparkles aria-hidden className="mr-1 size-4 shrink-0 text-accent-text" />
        <span className="min-w-0 flex-1 truncate text-fg-1">Concierge starts in Basic</span>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Switch to Advanced"
          onClick={() => {
            done()
            void sw.ask('advanced')
          }}
        >
          Advanced
        </Button>
        <Button variant="quiet" size="sm" onClick={done}>
          Got it
        </Button>
        {sw.dialog}
      </div>
    </aside>
  )
}

/** "6 waiting on you · 26 are moving without you": the sums of the headings under it. */
export function InboxSum({ scope }: { scope: Scope }) {
  const both = [useSignal('waiting-on-you', scope), useSignal('moving', scope)].every(Boolean)
  return (
    <>
      <Count name="waiting-on-you" scope={scope} words />
      {both && ' · '}
      <Count name="moving" scope={scope} words />
    </>
  )
}
/** What the empty Inbox says is going on: how many move by themselves and which is likely next. The Working heading
 *  under it does not say the next one again. */
export function CalmLine({ scope }: { scope: Scope }) {
  const moving = useSignal('moving', scope),
    next = useNext(scope)
  if (!moving) return moving === 0 && 'What is open is set aside or snoozed.'
  return (
    <>
      <Count name="moving" scope={scope} words />.{next && ` The next is likely ${next.ref}: ${next.why}.`}
    </>
  )
}

type Row = Item & { section: string; gone?: boolean }
export const placed = (i: Item): Row => ({ ...i, section: i.kind === 'setup' ? SETUP : i.group })
export const signalOf = (heading: string) => (heading === SETUP ? 'setup' : HEADING_SIGNAL[heading as GroupName])
const asNow = (rows: Row[], now: Map<string, Item>) =>
  rows.map((r): Row => {
    const is = r.gone && now.get(r.key)
    return is ? { ...is, section: r.section, gone: true } : r
  })
const UNDO_FOR = 8000 // ms a line that can be undone keeps its place once the list is left alone

/** One row, with its press, its keys and the two ways to put it away. */
function InboxRow({
  item,
  facts: { of, verb },
  on,
  beside,
  now,
  href,
  onPick,
  onOpen,
}: {
  item: Row
  facts: Facts
  on: boolean
  /** what stands beside the list (the pane, or its page) says what this row's button will do */
  beside: boolean
  now: number
  href?: string
  onPick: () => void
  onOpen: (i: Item) => void
}) {
  const { error } = usePressed(item.key, item.state.state),
    pub = useRowPublish(of, verb),
    puts = item.kind !== 'setup'
  return (
    <WorkRow
      lead={<StateMark state={item.state.state} />}
      id={item.ref}
      name={item.title}
      from={item.from}
      word={<span className={stateText(item.state.state)}>{wordOf(item.state)}</span>}
      age={short(item.at, now)}
      fail={error ?? pub?.why}
      current={on}
      link={{
        href,
        'data-inbox-row': item.open,
        'data-key': item.key,
        onClick: plainClick(onPick),
      }}
      // (it left the open headings: its state says why, and there is nothing to press until the list is let in)
      act={
        (pub || !item.gone) && (
          <RowButton item={item} verb={verb} pub={pub} words={beside ? 'beside' : 'ask'} onOpen={onOpen} reach={on} />
        )
      }
      keys={!item.gone && <Kbd keys={K.listOpen} />}
      menu={!item.gone && puts && <AwayMenu item={item} now={now} />}
      // (with none to put away its place stays, so the states of the list start at one place)
      more={
        puts ? (
          !item.gone && (
            <>
              <IconButton
                icon={Archive}
                size="sm"
                label="Set aside"
                keys={K.inboxAside}
                tabIndex={on ? undefined : -1}
                onClick={() => void putAway(item, 'aside')}
              />
              <SnoozeButton item={item} now={now} reach={on} />
            </>
          )
        ) : (
          <span />
        )
      }
    />
  )
}

/** Where a row was: what became of it, and the way back. */
const LeftRow = ({ item, left, last }: { item: Item; left: Left; last: boolean }) => (
  <GoneRow
    icon={left.says.startsWith('Snoozed') ? <AlarmClock className="size-3.5" /> : <Archive className="size-3.5" />}
    act={
      <ActBtn
        variant="ghost"
        size="sm"
        keys={K.inboxUndo}
        run={() => bringBack(item, left.says.startsWith('Snoozed') ? 'snoozed' : 'aside')}
      >
        Undo
        {last && <Kbd keys={K.inboxUndo} className="inbox-key" />}
      </ActBtn>
    }
  >
    {`${left.says}: ${left.ref} ${left.title}`}
  </GoneRow>
)

export function Inbox({
  focus,
  selected,
  beside,
  hrefOf,
  onOpen,
  onWork,
  onAllRepos,
  onRepos,
  onAway,
}: {
  focus?: string
  selected?: string
  /** a pane stands beside the list: a press on a row shows it there, and a second one opens it */
  beside: boolean
  hrefOf: (id: string) => string
  onOpen: (id: string) => void
  onWork: () => void
  onAllRepos: () => void
  /** to where the repositories are chosen: the one thing to do when there is no work at all */
  onRepos: () => void
  /** to the list one part of what happened while you were away is in; those approved are here */
  onAway: (part: Exclude<AwayPart, 'approved'>) => void
}) {
  const read = useItems(focus),
    skills = useSkillLines(),
    setup = useSetup(),
    now = useNow(),
    connected = useConnected(),
    verbs = useVerbs(focus),
    left = useLeft(),
    scope = useMemo(() => ({ repo: focus }), [focus]),
    next = useNext(scope),
    said = useSignal('moving', scope) !== undefined,
    // with the ready plans, so their lines never arrive after the rest; and where nothing needs you, with the numbers
    // its sentence and the pane beside it are made of
    { read: awayRead, away: wasAway } = useAwayRead(),
    // (the line of what happened while you were away comes before anything is drawn under it, so it moves nothing)
    first = awayRead && (said || !wasAway),
    all = skills && setup && first && (said || read?.some((i) => !i.away && isYours(i))) ? read : undefined
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set()),
    [awayOpen, setAwayOpen] = useState(false),
    [at, setAt] = useState<{ key?: string; i: number }>({ i: 0 })
  // what is wrong with Concierge itself is first: it is rare, and it holds the work back
  const ours = useMemo(() => setupRows(setup ?? []), [setup]),
    yours = useMemo(() => all && [...ours, ...inList(all).filter(isYours)].map(placed), [all, ours]),
    closed = useMemo(() => (all ? closedGroups(all) : []), [all]),
    away = useMemo(() => all?.filter((i) => i.away) ?? [], [all])
  const wait = left.size ? UNDO_FOR : undefined
  const open = useHeldList(yours, focus ?? '', wait)
  const shut = useHeldList(
    useMemo(
      () => (all ? closed.filter((g) => unfolded.has(g.group)).flatMap((g) => g.items.map(placed)) : undefined),
      [all, closed, unfolded],
    ),
    `${focus ?? ''}|${[...unfolded].join()}`,
    wait,
  )
  // a row that left its heading but is still somewhere is drawn as it is now, in its place
  const nowOf = useMemo(() => {
    const m = new Map<string, Item>()
    for (const i of [...ours, ...(all ?? [])]) if (!m.has(i.key) || !i.away) m.set(i.key, i)
    return m
  }, [all, ours])
  const rows = useMemo(() => asNow(open.held.rows, nowOf), [open.held.rows, nowOf]),
    below = useMemo(() => asNow(shut.held.rows, nowOf), [shut.held.rows, nowOf])
  const leftOf = (r: Row): Left | undefined => {
    if (r.kind === 'setup') return undefined
    const l = left.get(r.key)
    if (isLeft(l, !r.gone, Date.now())) return l
    return r.gone && r.away
      ? {
          says: r.away.how === 'aside' ? 'Set aside' : `Snoozed ${untilSays(r.away.until)}`,
          title: r.title,
          ref: r.ref,
          done: 1,
        }
      : undefined
  }
  // nothing needs you: said once, where the rows would be; what moves by itself is under it
  const calm = !!all && !rows.length && !skills?.plans.length && !skills?.news.length
  const pill = open.pill || (unfolded.size ? shut.pill : '')
  const letIn = () => {
    open.letIn()
    shut.letIn()
  }
  // what was brought back is let in at once: it is what you asked for
  useEffect(() => {
    const k = broughtBack()
    if (!k || !yours?.some((r) => r.key === k)) return
    broughtBack(true)
    setAt({ key: k, i: 0 })
    if (!open.held.rows.some((r) => r.key === k && !r.gone)) letIn()
  })
  // (the line of a row that the list let go of is forgotten with it)
  useEffect(() => forget(new Set([...rows, ...below].map((r) => r.key))))

  // ── the row you are on ─────────────────────────────────────────────────────────────────────────────────────────────
  const walk = [...rows, ...below].filter((r) => !leftOf(r) && !(r.kind === 'setup' && r.gone))
  // (nothing needs you: a heading you unfold puts you on none of its rows, so Enter stops no agent you did not choose)
  const chosen = walk.find((r) => r.key === at.key),
    cur = chosen ?? (rows.length ? walk[Math.min(at.i, walk.length - 1)] : undefined)
  // back from an item, you are on its row
  const was = useRef(selected)
  useEffect(() => {
    const id = selected ?? was.current
    was.current = selected
    const r = id === undefined ? undefined : walk.find((x) => x.open === id)
    if (r && r.key !== at.key) setAt({ key: r.key, i: walk.indexOf(r) })
  })
  const list = useRef<HTMLDivElement>(null)
  const linkOf = (key?: string) =>
    key === undefined ? null : list.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)
  const goTo = (r: Row | undefined, focusIt = true) => {
    if (!r) return
    if (r.key !== cur?.key) {
      letGo(cur?.key)
      curPub?.disarm()
    }
    setAt({ key: r.key, i: walk.indexOf(r) })
    if (!focusIt) return
    const el = linkOf(r.key)
    el?.focus({ preventScroll: true })
    el?.closest('.wrow')?.scrollIntoView({ block: 'nearest' })
  }
  const openIt = (i: Item) => {
    const s = i.kind === 'setup' ? setup?.find((x) => x.key === i.id) : undefined
    if (s) void openSetup(s)
    else onOpen(i.open)
  }
  // the assistant beside starts from the first row drawn, by its own work's key
  usePublishHeld(
    'inbox',
    useMemo(
      () => all && open.held.rows.flatMap((r) => (r.kind === 'setup' ? [] : { ...r, key: r.lead.key })),
      [all, open.held.rows],
    ),
  )
  // on no row: the pane shows what is likely to need you next, and says so
  const soon = !cur && next ? nowOf.get(next.key) : undefined,
    why = next?.why
  useSayCurrent(useMemo(() => all && (cur ? [cur] : soon ? [{ ...soon, soon: why }] : []), [all, cur, soon, why]))

  // Publish of the row you are on, for the keys: the press its button and the pane's show
  const curFacts = cur && verbs(cur),
    curPub = useRowPublish(curFacts?.of, curFacts?.verb)
  const onKey = useStable((e: KeyboardEvent): boolean => {
    if (document.querySelector(':popover-open')) return false // a menu has the keys
    const i = cur ? walk.indexOf(cur) : -1
    if (e.key === 'j' || e.key === 'ArrowDown') goTo(walk[Math.min(i + 1, walk.length - 1)])
    else if (e.key === 'k' || e.key === 'ArrowUp') goTo(walk[Math.max(i - 1, 0)])
    else if (e.key === K.inboxUndo) return !!undoLast()
    else if (e.key === 'Escape') {
      if (curPub?.stage !== 'armed') return letGo(cur?.key)
      curPub.disarm()
    } else if (!cur) return false
    else if (e.key === 'Enter') {
      // on another control Enter is that control's
      const el = document.activeElement
      if (el && el !== document.body && !el.matches('[data-inbox-row]')) return false
      if (e.repeat) return true
      if (curPub) curPub.press(true)
      else if (!cur.gone) doVerb(cur, verbs(cur).verb, openIt, true)
    } else if (e.key === K.inboxOpen) openIt(cur)
    else if (cur.gone || cur.kind === 'setup')
      return false // (what is wrong with Concierge itself is not put away)
    else if (e.key === K.inboxAside) {
      const next = walk[i + 1] ?? walk[i - 1]
      void putAway(cur, 'aside')
      goTo(next)
    } else if (e.key === K.inboxSnooze) {
      // (the button, or in a narrow list the one both are behind: whichever is drawn)
      const b = [...(list.current?.querySelectorAll<HTMLElement>(`[data-snooze="${CSS.escape(cur.key)}"]`) ?? [])].find(
        (x) => x.offsetParent,
      )
      if (!b) return false
      b.click()
    } else return false
    return true
  })
  useEffect(() => {
    keys.on = onKey
    return () => {
      keys.on = undefined
    }
  }, [onKey])

  // the lists never came and the connection is down: said, instead of rows that wait for ever
  const [lost, setLost] = useState(false),
    here = !!all
  useEffect(() => {
    if (here || connected) {
      setLost(false)
      return
    }
    const t = setTimeout(() => setLost(true), GIVE_UP)
    return () => clearTimeout(t)
  }, [here, connected])

  const draw = (rs: Row[]) =>
    rs.map((r) => {
      const l = leftOf(r)
      return (
        <li
          key={r.key}
          // a press on a row's Publish is on that row: the pane beside says what it will send
          onFocus={(e) =>
            (e.target as Element).matches('[data-pub]') && r.key !== cur?.key && !selected && goTo(r, false)
          }
        >
          {r.kind === 'setup' && r.gone ? (
            <GoneRow icon={<Check className="size-3.5" />}>{`No longer waits: ${r.title}`}</GoneRow>
          ) : l ? (
            <LeftRow item={nowOf.get(r.key) ?? r} left={l} last={nextUndo() === r.key} />
          ) : (
            <InboxRow
              item={r}
              facts={verbs(r)}
              beside={selected ? selected === r.open : beside && cur?.key === r.key}
              on={!selected ? cur?.key === r.key : selected === r.open}
              now={now}
              href={r.kind === 'setup' ? undefined : hrefOf(r.open)}
              onPick={() => (beside && !selected && cur?.key !== r.key ? goTo(r) : openIt(r))}
              onOpen={openIt}
            />
          )}
        </li>
      )
    })
  // what was approved while you were away is under All clear: unfolded, and brought into sight
  const toClear = useRef(false)
  useEffect(() => {
    if (!toClear.current || !unfolded.has('All clear')) return
    toClear.current = false
    list.current?.querySelector('.inbox-closed > section:last-child')?.scrollIntoView({ block: 'start' })
  })
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set())
  const flip = (set: ReadonlySet<string>, k: string) => {
    const next = new Set(set)
    if (!next.delete(k)) next.add(k)
    return next
  }
  const curVerb = cur && !cur.gone ? verbs(cur).verb : undefined

  return (
    <section aria-label="Inbox" className="inbox">
      <header className="inbox-head">
        <h1 className="type-heading">Inbox</h1>
        <p className="inbox-sum">{all && !calm && <InboxSum scope={scope} />}</p>
        {/* what waits out: in the heading's row, over nothing the list holds, so pressing it is the only thing that moves a row */}
        <span aria-live="polite" className="inbox-pill">
          <Button
            variant="quiet"
            size="sm"
            icon={RotateCw}
            onClick={letIn}
            tabIndex={pill ? 0 : -1}
            className={`shrink-0 transition-opacity duration-150 motion-reduce:transition-none ${pill ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
            tip="Show the list as it is now"
            tipSide="bottom"
          >
            {pill || 'Up to date'}
          </Button>
        </span>
        {focus && (
          <Button
            variant="ghost"
            size="sm"
            icon={X}
            onClick={onAllRepos}
            tip={`Only ${focus} is listed. Show every repository`}
            tipSide="bottom"
          >
            {focus.split('/')[1] ?? focus}
          </Button>
        )}
        {all && !calm && (
          <Button variant="ghost" size="sm" onClick={onWork} className="inbox-all">
            See all work
          </Button>
        )}
      </header>
      {first && (
        <Meanwhile
          scope={scope}
          onOpen={(part) => {
            if (part !== 'approved') return onAway(part)
            setUnfolded((u) => new Set(u).add('All clear'))
            toClear.current = true
          }}
        />
      )}
      <div className="inbox-room" {...open.bind}>
        {(first || lost) && (
          <div className="list-scroll">
            <div ref={list} className={`work-rows ${all ? '' : 'h-full'}`}>
              {!all ? (
                lost ? (
                  <div role="alert" className="state-line">
                    <span className="min-w-0 flex-1 text-fg-2">Concierge is not answering</span>
                    <Button variant="quiet" size="sm" onClick={() => location.reload()}>
                      Try again
                    </Button>
                  </div>
                ) : (
                  <Reading label="Reading what needs you" />
                )
              ) : (
                <>
                  {calm &&
                    (all.length || setup?.length ? (
                      <Calm
                        heading="Nothing needs you"
                        line={<CalmLine scope={scope} />}
                        action="See all work"
                        onAction={onWork}
                        className="inbox-calm-said"
                      />
                    ) : focus ? (
                      <Calm
                        icon={InboxIcon}
                        heading={`No open work in ${focus.split('/')[1] ?? focus}`}
                        line="Its pull requests, the reviews asked of you and your tickets show here."
                        action="Show every repository"
                        onAction={onAllRepos}
                      />
                    ) : (
                      <Calm
                        icon={InboxIcon}
                        heading="No open work yet"
                        line="Choose the repositories you work in. Your pull requests, the reviews asked of you and your tickets then show here."
                        action="Choose repositories"
                        onAction={onRepos}
                      />
                    ))}
                  {sectionsOf(rows).map((s) => (
                    <section key={s.title}>
                      <GroupHead
                        count={{ name: signalOf(s.title), scope }}
                        open={!folded.has(s.title)}
                        onToggle={() => setFolded((f) => flip(f, s.title))}
                      >
                        {s.title}
                      </GroupHead>
                      {!folded.has(s.title) && <ul>{draw(s.rows)}</ul>}
                    </section>
                  ))}
                  <SkillPlans {...skills!} />
                  <div className="inbox-closed">
                    {closed.map((g) => (
                      <section key={g.group}>
                        <GroupHead
                          count={{ name: HEADING_SIGNAL[g.group], scope }}
                          hint={calm && g.group === 'Working' ? undefined : hintOf(g.group, g.items, now, next)}
                          open={unfolded.has(g.group)}
                          onToggle={() => setUnfolded((u) => flip(u, g.group))}
                        >
                          {g.group}
                        </GroupHead>
                        {unfolded.has(g.group) && <ul>{draw(below.filter((r) => r.section === g.group))}</ul>}
                      </section>
                    ))}
                  </div>
                  {away.length > 0 && (
                    <section aria-label="Set aside and snoozed" className="inbox-away">
                      <Button
                        variant="row"
                        aria-expanded={awayOpen}
                        onClick={() => setAwayOpen((o) => !o)}
                        className="inbox-away-hit"
                      >
                        {awaySays(away)}
                        <ChevronRight aria-hidden className={awayOpen ? 'rotate-90' : ''} />
                      </Button>
                      {awayOpen && (
                        <ul>
                          {away.map((i) => (
                            <li key={`${i.away!.how}:${i.key}`}>
                              <WorkRow
                                quiet
                                lead={<StateMark state={i.state.state} />}
                                id={i.ref}
                                name={i.title}
                                from={i.away!.how === 'aside' ? '' : untilSays(i.away!.until)}
                                word={i.away!.how === 'aside' ? 'Set aside' : 'Snoozed'}
                                age={short(i.at, now)}
                                link={{ href: hrefOf(i.open), onClick: plainClick(() => openIt(i)) }}
                                act={
                                  <ActBtn variant="ghost" size="sm" run={() => bringBack(i, i.away!.how)}>
                                    Bring back
                                  </ActBtn>
                                }
                              />
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
      {/* the keys, where there are any to press; on the row you are on Enter's is beside its button */}
      {!selected && all && !!walk.length && (
        <p aria-hidden className="inbox-keys">
          <span>
            <Kbd keys={K.listMoveArrows} /> move
          </span>
          {curVerb && (
            <span>
              <Kbd keys={K.listOpen} /> {curVerb.word.toLowerCase().replace(/\bci\b/, 'CI')}
            </span>
          )}
          {cur && (
            <>
              <span>
                <Kbd keys={K.inboxOpen} /> open
              </span>
              {cur.kind !== 'setup' && (
                <>
                  <span>
                    <Kbd keys={K.inboxAside} /> set aside
                  </span>
                  <span>
                    <Kbd keys={K.inboxSnooze} /> snooze
                  </span>
                </>
              )}
            </>
          )}
          {nextUndo() !== undefined && (
            <span>
              <Kbd keys={K.inboxUndo} /> undo
            </span>
          )}
        </p>
      )}
      <LevelNote />
    </section>
  )
}
