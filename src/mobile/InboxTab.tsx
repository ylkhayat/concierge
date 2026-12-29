// The Inbox on the phone: the desktop's list by the desktop's rules (shared/inbox.ts sorts it, next/inbox/ presses its
// buttons and puts its rows away), drawn as the phone draws a list. The headings are the ones the rules return, whatever
// they are: what is your move is open, the rest folded, each with its signal. A row has its one step as a button and
// swipes left to be set aside or snoozed; a tap opens it. It holds still under a thumb: a row that was acted on says
// so where it stands, and what the live lists would move waits until the list is left alone.
import { AlarmClock, Archive, Ban, Check, ChevronRight, CircleEllipsis, Inbox as InboxIcon } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { SETUP, setupRows } from '../../shared/setup.ts'
import { wordOf, type GroupName } from '../../shared/workState.ts'
import { ActBtn, Button } from '../design/Button.tsx'
import { Count } from '../design/Count.tsx'
import { Empty } from '../design/Empty.tsx'
import { stateText } from '../design/StateMark.tsx'
import { decideJoin } from '../settings/joins.ts'
import { openSetupOnPhone, useSetup } from '../setup.ts'
import { toast } from '../toast.ts'
import { useSignal } from '../signals.ts'
import { short } from '../time.ts'
import { usePressed } from '../next/inbox/acts.ts'
import { isLeft, snoozeChoices, untilSays, type Left } from '../next/inbox/away.ts'
import { bringBack, broughtBack, forget, putAway, useLeft } from '../next/inbox/awayStore.ts'
import { CalmLine, InboxSum, placed, signalOf } from '../next/inbox/Inbox.tsx'
import { RowButton, useRowPublish } from '../next/inbox/RowButton.tsx'
import { useHeldList } from '../next/inbox/useHeldList.ts'
import { useItems } from '../next/inbox/useInbox.ts'
import { useVerbs, type Facts } from '../next/inbox/useVerb.ts'
import type { Verb } from '../next/inbox/verb.ts'
import { closedGroups, inList, isYours, type Item } from '../next/inbox/waiting.ts'
import { sectionsOf } from '../next/shell/workRows.ts'
import { Cell, Group, NavIcon, Screen, SkeletonGroup, Tap } from './kit.tsx'
import type { Open } from './parts.tsx'
import './inboxTab.css'

const ALL = {} // the scope of everything: the phone picks no repository
const HOLD_MS = 8000 // how long a touch, or a line that can be undone, keeps the list as it is

/** The heading it was shown under stays its own until the list is let in; `gone`: it is in no list any more. */
type Row = Item & { section: string; gone?: boolean }

/** What a row's button does here. One that can do nothing now says why in a tooltip, which a thumb never sees: the
 *  item is opened in its place, and its page says it. */
export const onPhone = (verb: Verb): Verb =>
  verb.off ? { word: 'Open', tip: 'Opens its page', look: 'soft', open: verb.open } : verb

/** The line under a title: a part that has no room is left out whole, the last first, and none is cut to "#1…". */
const Line = ({ words }: { words: ReactNode[] }) => (
  <span className="ios-inbox-line ios-sub ios-dim">
    {words.filter(Boolean).map((w, i) => (
      <span key={i}>
        {i > 0 && '· '}
        {w}
      </span>
    ))}
  </span>
)

function InboxRow({
  item,
  facts: { of, verb },
  left,
  name,
  now,
  onOpen,
}: {
  item: Row
  facts: Facts
  /** it was put away: its line says so in its place, with the way back */
  left?: Left
  name: string
  now: number
  onOpen: () => void
}) {
  const { error } = usePressed(item.key, item.state.state),
    pub = useRowPublish(of, verb),
    fail = error ?? pub?.why
  // it left its heading, or was put away: nothing to press until the list is let in, and its button keeps its room, so
  // the words beside it stay as they are
  const over = !!left || (!pub && (item.gone || item.section !== placed(item).section))
  const last = useRef(verb)
  if (!over) last.current = verb
  const step = onPhone(last.current)
  return (
    <>
      <Cell
        at={left ? undefined : item.state}
        icon={left && (left.says.startsWith('Snoozed') ? AlarmClock : Archive)}
        text={item.title}
        line={
          <Line
            words={
              left
                ? [left.says, name]
                : [
                    // (a word its heading says already is not said again on every row)
                    wordOf(item.state) !== item.section && (
                      <b className={stateText(item.state.state)}>{wordOf(item.state)}</b>
                    ),
                    item.kind === 'setup' && item.detail,
                    item.kind === 'stack' ? `stack of ${of.pr?.stack?.length}` : name,
                    short(item.at, now),
                  ]
            }
          />
        }
        onClick={onOpen}
        acts={
          over
            ? undefined
            : item.kind === 'setup' // (never put away)
              ? of.setup?.join && [
                  {
                    key: 'deny',
                    label: 'Deny',
                    icon: Ban,
                    tone: 'stop',
                    run: () =>
                      void decideJoin(of.setup!.join!.id, false).catch((e: Error) => toast(e.message, 'error')),
                  },
                ]
              : [
                  {
                    key: 'aside',
                    label: 'Set aside',
                    icon: Archive,
                    tone: 'plain',
                    run: () => void putAway(item, 'aside'),
                  },
                  {
                    key: 'snooze',
                    label: 'Snooze',
                    icon: AlarmClock,
                    tone: 'go',
                    run: () => void putAway(item, snoozeChoices(new Date(now))[0]),
                  },
                ]
        }
        act={
          <span className="ios-inbox-act">
            <span data-off={over ? '' : undefined}>
              {step.word === 'Open' && !pub ? (
                // the row itself opens it: a button that says so on every row is one too many
                <Tap className="ios-inbox-go" onClick={onOpen} aria-label={`Open ${name || item.title}`}>
                  <ChevronRight aria-hidden className="ios-chev" />
                </Tap>
              ) : (
                <RowButton item={item} verb={step} pub={pub} words="ask" onOpen={onOpen} size="md" />
              )}
            </span>
            {/* (its room is there from the start: a row that is put away keeps its title as it was) */}
            <span data-off={left ? undefined : ''}>
              <ActBtn
                variant="ghost"
                run={() => bringBack(item, left?.says.startsWith('Snoozed') ? 'snoozed' : 'aside')}
              >
                Undo
              </ActBtn>
            </span>
          </span>
        }
      />
      {fail && !left && (
        <li role="alert" className="ios-cell ios-inbox-fail ios-foot">
          {fail}
        </li>
      )}
    </>
  )
}

/** A touch on the list keeps it as it is for a while after: a thumb doesn't rest over a list as a pointer does. */
function useTouched() {
  const [at, setAt] = useState<number>()
  useEffect(() => {
    if (at === undefined) return
    const t = setTimeout(() => setAt(undefined), HOLD_MS)
    return () => clearTimeout(t)
  }, [at])
  return { touched: at !== undefined, onPointerDown: () => setAt(Date.now()) }
}

export function InboxTab({
  now,
  onOpen,
  onMenu,
  onRefresh,
  top,
}: {
  now: number
  onOpen: (o: Open) => void
  onMenu: () => void
  onRefresh: () => Promise<unknown>
  top: number
}) {
  const read = useItems(),
    setup = useSetup(),
    verbs = useVerbs(),
    left = useLeft(),
    { touched, onPointerDown } = useTouched()
  // where nothing needs you, with the numbers its sentence is made of, so it never says one thing and then another
  const said = useSignal('moving') !== undefined,
    all = setup && (said || read?.some((i) => !i.away && isYours(i))) ? read : undefined
  const live =
    all &&
    [...setupRows(setup ?? []), ...inList(all).filter(isYours), ...closedGroups(all).flatMap((g) => g.items)].map(
      placed,
    )
  const { held, letIn, bind } = useHeldList(live, '', left.size || touched ? HOLD_MS : undefined)
  const rows: Row[] = held.rows,
    away = all?.filter((i) => i.away) ?? []
  useEffect(() => {
    // what was brought back is let in at once: it is what you asked for
    const k = broughtBack()
    if (k && live?.some((r) => r.key === k)) {
      broughtBack(true)
      letIn()
    }
    // (the line of a row that the list let go of is forgotten with it)
    forget(new Set(rows.map((r) => r.key)))
  })
  const many = new Set(all?.map((i) => i.repo).filter(Boolean)).size > 1
  const nameOf = (i: Item) => (many && i.lead.kind === 'pr' ? i.id.split('/').at(-1)! : i.ref)
  // what a row opens: its item; of Setup, the page of Settings where it is put right
  const open = (i: Item) => () => {
    const { kind, id } = i.lead
    if (kind !== 'setup') return onOpen({ kind, id })
    const s = setup?.find((x) => x.key === id)
    if (s) void openSetupOnPhone(s)
  }
  const sections = sectionsOf(rows),
    yours = sections.filter((s) => s.title === SETUP || isYours({ group: s.title as GroupName }))
  return (
    <Screen
      name="Inbox"
      top={top}
      sub={yours.length ? <InboxSum scope={ALL} /> : ' '}
      trailing={<NavIcon icon={CircleEllipsis} label="More" onClick={onMenu} />}
      onRefresh={() => onRefresh().then(letIn)}
    >
      <div className="ios-inbox" onPointerDown={onPointerDown} {...bind}>
        {!all ? (
          <>
            <SkeletonGroup rows={2} />
            <SkeletonGroup rows={5} />
          </>
        ) : !all.length && !rows.length ? (
          <Empty
            icon={InboxIcon}
            className="py-16"
            title="No open work yet"
            hint="Choose the repositories you work in. Your pull requests, the reviews asked of you and your tickets then show here."
            action={
              <span className="ios-inbox-act">
                <Button variant="quiet" onClick={() => location.assign('/?desktop=1&settings=repos')}>
                  Choose repositories
                </Button>
              </span>
            }
          />
        ) : (
          <>
            {!yours.length && (
              <Empty
                icon={Check}
                className="inbox-calm-said py-16"
                title="Nothing needs you"
                hint={<CalmLine scope={ALL} />}
              />
            )}
            {sections.map((s) => (
              <Group
                key={s.title}
                folded={!yours.includes(s)}
                head={
                  <>
                    {s.title}
                    <Count name={signalOf(s.title)} className="ios-num" />
                  </>
                }
              >
                {s.rows.map((r) => {
                  const l = left.get(r.key)
                  return (
                    <InboxRow
                      key={r.key}
                      item={r}
                      facts={verbs(r)}
                      left={isLeft(l, !r.gone, Date.now()) ? l : undefined}
                      name={nameOf(r)}
                      now={now}
                      onOpen={open(r)}
                    />
                  )
                })}
              </Group>
            ))}
            {away.length > 0 && (
              <Group head="Set aside and snoozed" folded>
                {away.map((i) => (
                  <Cell
                    key={`${i.away!.how}:${i.key}`}
                    icon={i.away!.how === 'aside' ? Archive : AlarmClock}
                    text={i.title}
                    line={
                      <Line
                        words={[
                          i.away!.how === 'aside' ? 'Set aside' : `Snoozed ${untilSays(i.away!.until)}`,
                          nameOf(i),
                        ]}
                      />
                    }
                    onClick={open(i)}
                    act={
                      <span className="ios-inbox-act">
                        <ActBtn variant="ghost" run={() => bringBack(i, i.away!.how)}>
                          Bring back
                        </ActBtn>
                      </span>
                    }
                  />
                ))}
              </Group>
            )}
          </>
        )}
      </div>
    </Screen>
  )
}
