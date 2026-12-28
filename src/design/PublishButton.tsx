// Publish: the one button that sends work out, the same on a pull request, a stack, a row and the phone, and the only
// one in the publish tone. The first press arms it: the whole of what will happen is said beside it and the button
// drains; a second press or Enter publishes; Escape, or a press anywhere else, and it is as it was. Then it says
// Publishing until the land is over, Published for a moment, and after a failure it is Publish again with the reason
// where the sentence was. All its words lie in one place, so it is as wide as the longest and nothing beside it moves.
//
// Where the words go: `PublishSay` is a line the page places beside the button (a header, the phone's foot); a row has
// no room for one, so `words="float"` shows them over the page beside the button while they matter.
import { useEffect, useId, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { Check, TriangleAlert, Upload } from 'lucide-react'
import type { Publishing } from '../../shared/publish.ts'
import { useAct } from '../act.ts'
import { api } from '../lib.ts'
import { Button } from './Button.tsx'
import { hide, showAt } from './pop.ts'
import { Spinner } from './Spinner.tsx'
import { Tip } from './Tip.tsx'
import { ARMED_MS, leftBy, storeOf } from './publishing.ts'

type Stage = 'rest' | 'armed' | 'publishing' | 'published' | 'failed'
export type Pub = {
  key: string
  stage: Stage
  /** there is something to publish, being published, or just published: the button has its place */
  on: boolean
  view?: Publishing
  /** what it was called when it was pressed: its width until it is over, whatever is left to publish by then */
  asked?: string
  did?: string
  why?: string
  /** the reason has been read, or was there before you pressed: it no longer lies over the page (a row, a narrow header),
   *  only in the line that says how the work stands */
  read: boolean
  /** armed from the keyboard: no timer runs, so nothing drains */
  held: boolean
  press: (keyboard?: boolean) => void
  /** as if pressed twice: for words that say it themselves (a command typed in the box) */
  send: () => void
  disarm: () => void
  el: RefObject<HTMLButtonElement | null>
}

/** A Publish and where it stands. `view`: what it would do now (shared/publish.ts); `path` and `body`: the write; `key`:
 *  what it lands, which every button of it shares (publishing.ts); `facts`: what the server says of it, where this place
 *  has nothing to offer though there is something to publish. */
export function usePublishing(
  view: Publishing | undefined,
  path: string,
  body: object,
  key = path,
  facts: Publishing | undefined = view,
): Pub {
  const store = storeOf(key)
  const { armed, held, read, asked, sent } = useSyncExternalStore(store.hear, store.get)
  const el = useRef<HTMLButtonElement>(null)
  const act = useAct(() => api(path, body), {
    onDone: () => sentBy.current?.answered(),
    onError: (e) => sentBy.current?.refused(e.message || 'It did not go through'),
  })
  // (the answer is the Publish's that was pressed, whatever this place shows by then)
  const sentBy = useRef<typeof store>(undefined)
  const { did, running, failed } = facts ?? {}
  useEffect(() => {
    storeOf(key).server(did === undefined ? undefined : { did, running, failed })
  }, [did, running, failed, key])
  // what it says changed under the press (a fix came in, one landed): it is asked again, never sent as something else
  const says = [view?.does, view?.also, view?.off, view?.running].join('|'),
    said = useRef({ key, says })
  useEffect(() => {
    if (said.current.key === key && said.current.says !== says) storeOf(key).disarm()
    said.current = { key, says }
  }, [key, says])
  const under = sent.phase === 'sent' || sent.phase === 'running' || !!view?.running
  const why = under || sent.phase === 'published' ? undefined : (sent.error ?? view?.failed)
  // a press anywhere but on a button of this Publish lets go of it; a reason is read at the next press, or after a while
  const unread = !!why && !read
  useEffect(() => {
    if (!armed && !unread) return
    const t = unread ? setTimeout(store.reading, ARMED_MS) : undefined
    const deaf = leftBy(document, key, store)
    return () => {
      clearTimeout(t)
      deaf()
    }
  }, [armed, unread, key, store])
  const go = () => {
    sentBy.current = store
    void act.run()
  }
  const can = !under && !!view && !view.off
  return {
    key,
    stage: under ? 'publishing' : sent.phase === 'published' ? 'published' : armed ? 'armed' : why ? 'failed' : 'rest',
    on: !!view || sent.phase !== 'rest',
    view,
    asked,
    did: sent.did,
    why,
    read,
    held,
    el,
    disarm: store.disarm,
    send: () => {
      if (can && store.go(view.label)) go()
    },
    press: (keyboard = false) => {
      if (!can) return
      // (Safari gives a pressed button no focus: without it Enter, Escape and leaving it would not be heard)
      el.current?.focus({ preventScroll: true })
      if (store.press(view.label, keyboard)) go()
    },
  }
}

/** The way out of a pressed Publish, as the device has it: seen in the sentence, and heard. */
const leaving = () =>
  matchMedia('(hover: none), (pointer: coarse)').matches
    ? { say: 'tap away', hear: 'A tap elsewhere' }
    : { say: 'Esc', hear: 'Escape' }

/** What is said beside the button, by where it stands. */
function Said({ pub, id, whole }: { pub: Pub; id?: string; whole?: boolean }) {
  const { view, stage } = pub
  if (stage === 'armed' && view)
    return (
      <span key={stage} id={id}>
        <b>{view.does}</b> {view.also} <span className="pub-again">Press again, or {leaving().say}.</span>
      </span>
    )
  if (stage === 'publishing') return <span key={stage}>{view?.step ?? pub.did ?? 'On its way'}</span>
  if (stage === 'published') return <span key={stage}>{pub.did ?? 'Published'}</span>
  if (stage === 'failed')
    return (
      <span key={stage} className="pub-failed">
        <TriangleAlert aria-hidden /> {pub.why}
      </span>
    )
  return <span key={stage}>{view?.off ?? (whole && view ? `${view.does} ${view.also ?? ''}` : view?.held)}</span>
}

/** Both on one line: the words at the left, the button at the end (the phone, a card). */
export const PublishRow = ({ pub, size = 'lg' }: { pub: Pub; size?: 'sm' | 'md' | 'lg' }) => (
  <div className="pub-row">
    <PublishSay pub={pub} />
    <PublishButton pub={pub} size={size} />
  </div>
)

/** The line beside the button, where the page has a place for one: what is held, then what the press will do, then how
 *  it went. Its box is the page's and does not change with its words. */
export function PublishSay({
  pub,
  whole,
  className = '',
}: {
  pub: Pub
  /** the sentence is said before the press too, where there is room */ whole?: boolean
  className?: string
}) {
  if (!pub.on) return null
  return (
    <p data-stage={pub.stage} data-read={pub.read ? '' : undefined} className={`pub-say ${className}`}>
      <Said pub={pub} whole={whole} />
    </p>
  )
}

export function PublishButton({
  pub,
  size = 'md',
  words = 'beside',
  keys,
  of,
  reach = true,
  className = '',
}: {
  pub: Pub
  size?: 'sm' | 'md' | 'lg'
  /** beside: the page shows `PublishSay`. float: the button shows its own words over the page, while there are some to read.
   *  ask: only the sentence of the first press, where the place says a failure itself */
  words?: 'beside' | 'float' | 'ask'
  /** the shortcut that presses it */
  keys?: string
  /** in a list: which one it is (#107), for a reader who hears the button alone */
  of?: string
  /** the tab key stops at it (a long list of rows stops at the row you are on only) */
  reach?: boolean
  className?: string
}) {
  const { stage, view, el } = pub
  const id = 'pub' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const note = useRef<HTMLSpanElement>(null)
  const apart = words !== 'beside'
  const [here, setHere] = useState(false) // pressed on this button: the sentence shows once, where you pressed
  const float =
    apart && (here || words === 'ask') && (stage === 'armed' || (words === 'float' && stage === 'failed' && !pub.read))
  useEffect(() => {
    // (a row under the page that was opened from it, on the phone: the page says it, and this would lie over that)
    const covered = el.current?.closest('[aria-hidden="true"]')
    if (float && !covered && note.current && el.current)
      showAt(note.current, el.current, { side: 'bottom', align: 'end' })
    else hide(note.current)
  }, [float, stage, el])
  if (!pub.on) return null
  const over = stage === 'publishing' || stage === 'published'
  const label = (over ? pub.asked : undefined) ?? view?.label ?? 'Publish'
  const now = stage === 'publishing' ? 'Publishing' : stage === 'published' ? 'Published' : label
  // every word it will say, each with its mark, on one cell: as wide as the longest from the start
  const forms = [
    { word: label, mark: <Upload aria-hidden /> },
    { word: 'Publishing', mark: now === 'Publishing' && <Spinner /> },
    { word: 'Published', mark: <Check aria-hidden /> },
  ]
  // (always in the tooltip's wrapper, off once pressed: a button whose wrapper came and went would be another button, and
  // lose the focus that Enter, Escape and a press elsewhere are heard by)
  const tip = view?.off ?? (view ? `${view.does} ${view.also ?? ''}` : now)
  return (
    <>
      <Tip text={tip} keys={keys} side="bottom" off={stage !== 'rest'}>
        <Button
          ref={el}
          variant="publish"
          size={size}
          aria-busy={stage === 'publishing' || undefined}
          data-act={
            stage === 'publishing' ? 'pending' : stage === 'published' ? 'done' : stage === 'failed' ? 'failed' : 'idle'
          }
          disabled={!!view?.off && (stage === 'rest' || stage === 'failed')}
          data-pub={pub.key}
          tabIndex={reach ? undefined : -1}
          label={
            apart || of
              ? [`${now}${of ? ` ${of}` : ''}`, stage !== 'publishing' && stage !== 'published' && view?.held]
                  .filter(Boolean)
                  .join(': ')
              : undefined
          }
          data-stage={stage}
          className={`isolate overflow-hidden ${className}`}
          onClick={(e) => {
            setHere(true)
            pub.press(e.detail === 0)
          }}
          onBlur={(e) => {
            // (to the same Publish's other button, in the pane beside: it is still being pressed)
            if (e.relatedTarget?.getAttribute('data-pub') !== pub.key) pub.disarm()
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || stage !== 'armed') return
            e.preventDefault()
            e.stopPropagation()
            pub.disarm()
          }}
        >
          {stage === 'armed' && <span aria-hidden className={`pub-drain ${pub.held ? 'arm-held' : ''}`} />}
          <span className="swap justify-items-center">
            {forms.map((f) => (
              <span
                key={f.word}
                className="pub-form"
                data-off={f.word === now ? undefined : ''}
                aria-hidden={f.word !== now || undefined}
              >
                <span className="pub-mark">{f.mark}</span>
                {f.word}
              </span>
            ))}
          </span>
        </Button>
      </Tip>
      <span role="status" className="sr-only">
        {stage === 'armed' && view
          ? `${view.does} ${view.also ?? ''} Press again to publish. ${leaving().hear} cancels.`
          : stage === 'publishing'
            ? 'Publishing'
            : stage === 'published'
              ? `Published. ${pub.did ?? ''}`
              : stage === 'failed'
                ? `It was not published. ${pub.why}`
                : ''}
      </span>
      {apart && (
        <span ref={note} id={id} popover="manual" role="note" className="pop tip pointer-events-none">
          {(stage === 'armed' || stage === 'failed') && <Said pub={pub} />}
        </span>
      )}
    </>
  )
}
