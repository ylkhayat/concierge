// The parts both work pages share: what the agent asked (pinned over the box), a card's mark, the stack as a list, and
// the small writes of the "more" menu.
import { askOnBookmark } from '../shell/notify.ts'
import { ArrowUpRight } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { CardView } from '../../../server/discussions.ts'
import { useAct } from '../../act.ts'
import { Button, IconButton } from '../../design/Button.tsx'
import { Dialog } from '../../design/Dialog.tsx'
import type { StatusTone } from '../../design/StateBadge.tsx'
import { StateMark, stateText } from '../../design/StateMark.tsx'
import { plain, type NavItem } from '../../components/StackNav.tsx'
import { api, isTyping } from '../../lib.ts'
import { tileOf } from '../../thread/cards.ts'
import { ListRow, SectionLabel } from '../kit/Row.tsx'

type Toast = (m: string, tone?: 'ok' | 'error') => void

/** A kit Dialog's name, given as a spread: `{...named('Ways forward')}`. */
export const named = (title: ReactNode, description?: ReactNode) => ({ title, description })

/** What a card's tab shows beside its name: a dot while it is written, failed, or holds a question still open (and how many). */
export function cardMark(d: CardView | undefined): {
  dot?: Exclude<StatusTone, 'publish'>
  count?: number
  tip?: string
  word?: string
} {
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

/** The stack, bottom to top, each with how it stands: a flat list of the kit's rows (no card, nothing boxed). A row
 *  opens it here; the arrow at its end opens it on GitHub. The one you are on is a fill. */
export function StackRows({
  items,
  current,
  onOpen,
}: {
  /** `held`: what it holds until the stack is published. `answer`: it asks you something, its one button here */
  items: (NavItem & { held?: string; answer?: () => void })[]
  current?: string
  onOpen: (x: NavItem) => void
}) {
  const asks = items.some((x) => x.answer) // (the button's place is on every row then: the columns stay in line)
  return (
    <section aria-label="The stack, bottom to top">
      <SectionLabel count={items.length}>Pull requests, bottom to top</SectionLabel>
      <ol>
        {items.map((x, i) => (
          <li key={x.id}>
            <ListRow
              lead={<span className="work-stack-pos">{i + 1}</span>}
              title={
                <>
                  <span className="work-stack-ref">{x.ref}</span> {plain(x.title)}
                </>
              }
              hint={x.held || undefined}
              label={`${x.ref} ${plain(x.title)}`}
              slots={[
                // (where it stands in the stack: a cell of its own width, so the state column below it never moves)
                {
                  w: 48,
                  node:
                    i === 0 ? (
                      <span className="work-stack-end">bottom</span>
                    ) : i === items.length - 1 ? (
                      <span className="work-stack-end">top</span>
                    ) : undefined,
                  align: 'end',
                },
                {
                  w: 144,
                  node: (
                    <span className="flex items-center gap-2">
                      {x.at ? <StateMark state={x.at} /> : <span aria-hidden className={`dot ${x.dot}`} />}
                      <span className={`truncate ${x.at ? stateText(x.at) : ''}`}>{x.state}</span>
                    </span>
                  ),
                  align: 'start',
                },
                { w: 56, node: x.threads ? `${x.threads} open` : undefined },
              ]}
              current={x.id === current}
              onClick={() => onOpen(x)}
              shown={asks}
              actions={
                <>
                  {x.answer ? (
                    <Button variant="outline" size="sm" onClick={x.answer}>
                      Answer
                    </Button>
                  ) : (
                    asks && (
                      <span aria-hidden className="btn-outline btn-sm invisible">
                        Answer
                      </span>
                    )
                  )}
                  {x.url && (
                    <IconButton
                      size="sm"
                      icon={ArrowUpRight}
                      label={`${x.ref} on GitHub`}
                      onClick={() => open(x.url, '_blank', 'noreferrer')}
                    />
                  )}
                </>
              }
            />
          </li>
        ))}
      </ol>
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

/** The page's quiet details, where no context pane stands beside it (under ultra): opened from the menu. */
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
