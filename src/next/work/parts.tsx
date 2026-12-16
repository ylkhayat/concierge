// The parts both work pages share: what the agent asked (pinned over the box), the Intent and Understanding tabs, the
// stack as a list, a view opened from the overview with its way back, and the small writes of the "more" menu.
import { askOnBookmark } from '../shell/notify.ts'
import { ArrowLeft, ArrowUpRight, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import type { CardView } from '../../../server/discussions.ts'
import { useAct } from '../../act.ts'
import { Btn, Button } from '../../design/Button.tsx'
import { Confirm } from '../../design/Confirm.tsx'
import { Dialog } from '../../design/Dialog.tsx'
import { Skeleton, SkeletonBox } from '../../design/Skeleton.tsx'
import type { StatusTone } from '../../design/StateBadge.tsx'
import { plain, type NavItem } from '../../components/StackNav.tsx'
import { Tabs } from '../../components/Tabs.tsx'
import { basicNow, useBasic } from '../../level.ts'
import { api, isTyping } from '../../lib.ts'
import { COST, pairAction, tileOf } from '../../thread/cards.ts'
import type { Discussions, Topic } from '../../thread/Discussion.tsx'
import { TopicCard } from '../../thread/Vitals.tsx'

type Toast = (m: string, tone?: 'ok' | 'error') => void

/** A kit Dialog's name, given as a spread: `{...named('Ways forward')}`. */
export const named = (title: ReactNode, description?: ReactNode) => ({ title, description })

/** What a card's tab shows beside its name: a dot while it is written, failed, or holds a question still open (and how many). */
export function cardMark(d: CardView | undefined): { dot?: StatusTone; count?: number; tip?: string; word?: string } {
  const tile = tileOf(d),
    view = d?.brief?.view
  const open = view && 'open' in view ? (view.open?.length ?? 0) : 0
  const count = open || undefined,
    asks = open ? `${open} question${open === 1 ? '' : 's'} still open · ` : '',
    q = open ? `${open} question${open === 1 ? '' : 's'} still open` : ''
  if (tile.state === 'writing')
    return { dot: 'run', count, tip: `${asks}Being written`, word: [q, 'being written'].filter(Boolean).join(', ') }
  if (tile.state === 'failed')
    return {
      dot: 'wait',
      count,
      tip: `${asks}${tile.why ?? 'Couldn’t be written'}`,
      word: [q, 'could not be written'].filter(Boolean).join(', '),
    }
  if (open) return { dot: 'wait', count, tip: `${asks}${tile.text}`, word: q }
  if (tile.state === 'stale')
    return { dot: 'idle', tip: `${tile.text} · ${tile.why ?? 'out of date'}`, word: 'out of date' }
  return { tip: tile.text }
}

/** The Board's Questions component: what Intent and Understanding still ask, each card a box and each question a box
 *  in it (none open: none). */
export function questionNodes(d?: { intent?: CardView; understanding?: CardView }): import('./whiteboard.ts').WNode[] {
  const per = (['intent', 'understanding'] as const)
    .map((t) => {
      const v = d?.[t]?.brief?.view,
        open = v && 'open' in v ? ((v.open as string[] | undefined) ?? []) : []
      return { t, open }
    })
    .filter((x) => x.open.length)
  const all = per.reduce((n, x) => n + x.open.length, 0)
  if (!all) return [{ key: 'questions', kind: 'component', title: 'Questions', sub: 'None open', tone: 'ok' }]
  return [
    { key: 'questions', kind: 'component', title: 'Questions', sub: `${all} open`, tone: 'wait' },
    ...per.flatMap(({ t, open }) => [
      {
        key: `q:${t}`,
        parent: 'questions',
        kind: 'question' as const,
        title: NAME[t],
        sub: `${open.length} open`,
        tone: 'wait' as const,
        points: open,
      },
      ...open.map((q, i) => ({
        key: `q:${t}:${i}`,
        parent: `q:${t}`,
        kind: 'question' as const,
        title: q.replace(/[*_`]+/g, ''),
        body: q,
      })),
    ]),
  ]
}

const SUB: Record<Topic, string> = {
  intent: 'What this change is meant to do, as the agent understood it',
  understanding: 'What you should know before you approve',
}
const NAME: Record<Topic, string> = { intent: 'Intent', understanding: 'Understanding' }
type CardProps = Omit<ComponentProps<typeof TopicCard>, 'topic' | 'd' | 'other' | 'fill'>
/** Intent's or Understanding's tab: the card as one page, in the tab's own scroll. A PR in a stack says first whether
 *  the cards are about this PR or the whole stack. */
export function CardTab({
  topic,
  d,
  scope,
  ...card
}: CardProps & {
  topic: Topic
  d?: Discussions
  scope?: { size: number; stack: boolean; set: (stack: boolean) => void }
}) {
  // one cause is said once: the two cards fail together (a budget reached, a machine gone), so one line says why and one
  // button writes both again; the card is told to be quiet about it (TopicCard's `quiet`: no alert, no retry, no bars)
  const basic = useBasic()
  const failed = [d?.intent, d?.understanding].filter((c) => tileOf(c).state === 'failed')
  const why = [
    ...new Set(failed.map((c) => tileOf(c).why?.replace(/^The card couldn.t be written:\s*/i, '')).filter(Boolean)),
  ].join(' · ')
  // "Start over" forgets both cards and what was asked: it is asked twice, on the button (the quiet card has none of its own)
  const over = pairAction(d?.intent, d?.understanding) === 'over' && !!d?.[topic]?.brief
  return (
    <div className="work-pane work-pane-pad space-y-3">
      {/* said on the tab of the card that failed (and on both when both did, naming the other) */}
      {failed.includes(d?.[topic] as CardView) && (
        <div role="alert" className="work-failed">
          <p>
            {failed.length > 1
              ? `${NAME[topic]} couldn’t be written, nor could ${NAME[topic === 'intent' ? 'understanding' : 'intent']}`
              : `${NAME[topic]} couldn’t be written`}
            {why && `: ${why}`}
          </p>
          {card.write && (
            <Btn variant="outline" size="sm" icon={RotateCcw} act={card.write} onClick={() => void card.write.run()}>
              Try again{!basicNow() && ` · ${COST}`}
            </Btn>
          )}
        </div>
      )}
      {scope && !basic && (
        <div className="flex h-7 items-center gap-2 text-small">
          <span className="text-fg-3">Intent and Understanding of</span>
          <Tabs
            size="sm"
            label="Scope"
            value={scope.stack ? 'stack' : 'pr'}
            onChange={(v) => scope.set(v === 'stack')}
            options={[
              { id: 'pr', label: 'This PR' },
              { id: 'stack', label: `The stack (${scope.size})` },
            ]}
          />
        </div>
      )}
      {d ? (
        <>
          <TopicCard
            {...card}
            quiet
            sub={SUB[topic]}
            topic={topic}
            d={d[topic]}
            other={d[topic === 'intent' ? 'understanding' : 'intent']}
          />
          {over && (
            <div className="flex h-8 items-center justify-end">
              <Confirm
                variant="ghost"
                size="sm"
                icon={RotateCcw}
                className="work-startover"
                confirm={basicNow() ? 'Confirm: start both over' : `Confirm: start both over (${COST})`}
                run={() => card.write.run(true)}
                detail="Forgets both cards and what was asked, and writes both from scratch. Your remarks stay."
              >
                Start over
              </Confirm>
            </div>
          )}
        </>
      ) : (
        <div className="card p-4">
          <Skeleton lines={7} size="body" />
        </div>
      )}
    </div>
  )
}

/** A view opened from the overview (the description, the ticket, how it changed direction): its way back on a row of its own. */
export function SubView({ back, onBack, children }: { back: string; onBack: () => void; children: ReactNode }) {
  return (
    <div>
      <div className="work-sub">
        <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={onBack}>
          {back}
        </Button>
      </div>
      {children}
    </div>
  )
}

/** The stack, bottom to top, each with how it stands: a row opens it here (or on GitHub where it isn't tracked here). */
export function StackList({
  items,
  current,
  onOpen,
}: {
  items: NavItem[]
  current?: string
  onOpen: (x: NavItem) => void
}) {
  return (
    <section aria-label="The stack, bottom to top" className="card p-2">
      <p className="label px-2 pb-1 pt-1 text-fg-4">Bottom</p>
      <ol className="work-stack">
        {items.map((x, i) => (
          <li key={x.id} className="work-stack-row" aria-current={x.id === current}>
            <span className="w-4 shrink-0 text-right text-micro tabular-nums text-fg-4">{i + 1}</span>
            <Button
              variant="ghost"
              size="sm"
              className="work-stack-open"
              tip={x.id === current ? 'You are here' : x.state}
              onClick={() => onOpen(x)}
            >
              <span aria-hidden className={`size-2 shrink-0 rounded-full ${x.dot}`} />
              <span className="shrink-0 font-mono font-semibold">{x.ref}</span>
              <span className="work-stack-name">{plain(x.title)}</span>
            </Button>
            <span className="shrink-0 text-meta text-fg-3">
              {x.state}
              {x.threads ? ` · ${x.threads} open` : ''}
            </span>
            {x.url && (
              <Button
                variant="ghost"
                size="sm"
                icon={ArrowUpRight}
                label={`${x.ref} on GitHub`}
                onClick={() => open(x.url, '_blank', 'noreferrer')}
              />
            )}
          </li>
        ))}
      </ol>
      <p className="label px-2 pb-1 pt-1 text-fg-4">Top</p>
    </section>
  )
}

/** [ and ] step down and up a stack, as the old header's stepper did. */
export function useStackKeys(prev: (() => void) | undefined, next: (() => void) | undefined) {
  useEffect(() => {
    if (!prev && !next) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e) || document.querySelector('dialog[open]')) return
      if (e.key === '[' && prev) {
        e.preventDefault()
        prev()
      }
      if (e.key === ']' && next) {
        e.preventDefault()
        next()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }) // (every render: the two closures are the page's newest)
}

/** The bookmark, as a row of the menu: shown at once, back as it was if the server refuses. */
export function usePin(key: string, given: boolean | undefined, toast: Toast) {
  const [mine, setMine] = useState<boolean>()
  useEffect(() => setMine(undefined), [given, key])
  const on = mine ?? !!given
  const pin = useAct((to: boolean) => api('/pins', { key, on: to }), { onError: () => setMine(undefined) })
  const toggle = () => {
    setMine(!on)
    // the browser asks once, on this click (notifications need a gesture): through the Alerts panel's own switch
    if (!on) askOnBookmark()
    void pin.elsewhere(
      toast,
      on ? 'Bookmark removed' : 'Bookmarked: it stays on top, and each change of its state is an alert',
    )(!on)
  }
  return { on, toggle }
}

/** The header's quiet details, all of them, where the row has no room for them (narrow): opened from the menu. */
export function Details({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog {...named('Details')} open={open} onClose={onClose} size="sm">
      <div className="work-details">{children}</div>
    </Dialog>
  )
}

/** An act started through one of the page's own commands (which say their result in a toast and never throw): pending
 *  on the button for as long as it runs. */
export const useVia = (run: () => unknown) =>
  useAct(async () => {
    await run()
  })

/** A write whose caller waits on it and says the result itself (a steer from a card, a remark sent on): through useAct,
 *  one at a time, and rejecting with the reason as the bare call did, so the caller's own words stay true. */
export function useSend() {
  const why = useRef<Error>(undefined),
    busy = useRef(false)
  const sending = useAct((url: string, body: unknown) => api(url, body), {
    onError: (e) => {
      why.current = e
    },
  })
  return (url: string, body: unknown): Promise<unknown> => {
    if (busy.current) return Promise.reject(new Error('Still sending the last one'))
    busy.current = true
    why.current = undefined
    return sending.run(url, body).then((r) => {
      busy.current = false
      if (why.current) throw why.current
      return r
    })
  }
}

/** The Explain tab before it is read: the tour's own layout (the perspective switch, the steps beside the step) at the
 *  sizes it will have, so what loads lands on it. */
export function ExplainSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading the explanation" className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2.5 border-b border-line px-3 py-2">
        <SkeletonBox className="h-11 w-full max-w-sm rounded-ctl" />
      </div>
      <div className="flex min-h-0 flex-1 md:flex-row">
        <div className="hidden min-h-0 flex-col gap-0.5 overflow-hidden border-r border-line bg-fill/60 p-2 md:flex md:w-66 md:shrink-0">
          <SkeletonBox className="mb-3 h-9 rounded-ctl" />
          {Array.from({ length: 8 }, (_, i) => (
            <SkeletonBox key={i} delay={i * 60} className="h-11 shrink-0 rounded-chip" />
          ))}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 px-8 py-6">
            <SkeletonBox className="h-4 w-20" />
            <SkeletonBox className="h-8 w-28 rounded-full" />
            <Skeleton lines={3} size="body" />
          </div>
          <div className="flex h-14 shrink-0 items-center justify-end px-6">
            <SkeletonBox className="h-9 w-36 rounded-ctl" />
          </div>
        </div>
      </div>
    </div>
  )
}
