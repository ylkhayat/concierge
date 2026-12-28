// Publish: the one button that sends work out, the same on a pull request, a stack, a row and the phone, and the only
// one in the publish tone. The first press arms it: the whole of what will happen is said beside it and the button
// drains; a second press or Enter publishes; Escape, or a press anywhere else, and it is as it was. Then it says
// Publishing until the land is over, Published for a moment, and after a failure it is Publish again with the reason
// where the sentence was. All its words lie in one place, so it is as wide as the longest and nothing beside it moves.
//
// Where the words go: `PublishSay` is a line the page places beside the button (a header, the phone's foot); a row has
// no room for one, so `words="float"` shows them over the page beside the button while they matter.
import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { Check, TriangleAlert, Upload } from 'lucide-react'
import type { Publishing } from '../../shared/publish.ts'
import { useAct } from '../act.ts'
import { api } from '../lib.ts'
import { Button } from './Button.tsx'
import { armMachine } from './confirm.ts'
import { hide, showAt } from './pop.ts'
import { Spinner } from './Spinner.tsx'
import { Tip } from './Tip.tsx'
import { publishMachine, type Sent } from './publishing.ts'

const ARMED_MS = 8000 // longer than a yes or a no: there is a sentence to read (recipes.css pub-drain lasts as long)

type Stage = 'rest' | 'armed' | 'publishing' | 'published' | 'failed'
export type Pub = {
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

/** A Publish and where it stands. `view`: what it would do now (shared/publish.ts); `path` and `body`: the write; `key`: what it is
 *  for, so another pull request on the same page starts at rest. */
export function usePublishing(view: Publishing | undefined, path: string, body: object, key = path): Pub {
  const [armed, setArmed] = useState(false)
  const [held, setHeld] = useState(false)
  const [read, setRead] = useState(true)
  const [asked, setAsked] = useState<string>()
  const [sent, setSent] = useState<Sent>({ phase: 'rest' })
  const el = useRef<HTMLButtonElement>(null)
  const arm = useRef<ReturnType<typeof armMachine>>(undefined)
  arm.current ??= armMachine(setArmed, ARMED_MS)
  const land = useRef<ReturnType<typeof publishMachine>>(undefined)
  land.current ??= publishMachine(setSent)
  const act = useAct(() => api(path, body), {
    onDone: () => land.current?.answered(),
    onError: (e) => land.current?.refused(e.message || 'It did not go through'),
  })
  const [was, setWas] = useState(key)
  const { did, running, failed, does, also, off } = view ?? {}
  useEffect(() => {
    if (was === key) return
    arm.current?.disarm()
    land.current?.stop()
    land.current = publishMachine(setSent)
    setSent({ phase: 'rest' })
    setRead(true)
    setAsked(undefined)
    setWas(key)
  }, [key, was])
  useEffect(() => {
    if (was === key) land.current?.server(did === undefined ? undefined : { did, running, failed })
  }, [did, running, failed, was, key])
  // what it says changed under the press (a fix came in, one landed): it is asked again, never sent as something else
  useEffect(() => arm.current?.disarm(), [does, also, off, running])
  useEffect(
    () => () => {
      arm.current?.disarm()
      land.current?.stop()
    },
    [],
  )
  const under = sent.phase === 'sent' || sent.phase === 'running' || !!running
  const why = under || sent.phase === 'published' ? undefined : (sent.error ?? failed)
  // it is read at the next press anywhere, or after a while
  useEffect(() => {
    if (!why || read) return
    const off = () => setRead(true)
    const t = setTimeout(off, ARMED_MS)
    document.addEventListener('pointerdown', off)
    return () => {
      clearTimeout(t)
      document.removeEventListener('pointerdown', off)
    }
  }, [why, read])
  const go = () => {
    if (under || !view || view.off) return
    setRead(false)
    setAsked(view.label)
    land.current!.sent()
    void act.run()
  }
  return {
    stage: under ? 'publishing' : sent.phase === 'published' ? 'published' : armed ? 'armed' : why ? 'failed' : 'rest',
    on: !!view || sent.phase !== 'rest',
    view,
    asked,
    did: sent.did,
    why,
    read,
    held,
    el,
    disarm: () => arm.current?.disarm(),
    send: go,
    press: (keyboard = false) => {
      if (under || sent.phase === 'published' || !view || view.off) return
      setHeld(keyboard)
      // (Safari gives a pressed button no focus: without it Enter, Escape and leaving it would not be heard)
      el.current?.focus({ preventScroll: true })
      if (arm.current!.press(keyboard)) go()
    },
  }
}

/** What is said beside the button, by where it stands. */
function Said({ pub, id }: { pub: Pub; id?: string }) {
  const { view, stage } = pub
  if (stage === 'armed' && view)
    return (
      <span key={stage} id={id}>
        <b>{view.does}</b> {view.also}{' '}
        <span className="pub-again">
          Press again<span className="pub-esc">, or Esc</span>.
        </span>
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
  return <span key={stage}>{view?.off ?? view?.held}</span>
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
export function PublishSay({ pub, className = '' }: { pub: Pub; className?: string }) {
  if (!pub.on) return null
  return (
    <p data-stage={pub.stage} data-read={pub.read ? '' : undefined} className={`pub-say ${className}`}>
      <Said pub={pub} id={undefined} />
    </p>
  )
}

export function PublishButton({
  pub,
  size = 'md',
  words = 'beside',
  keys,
  className = '',
}: {
  pub: Pub
  size?: 'sm' | 'md' | 'lg'
  /** beside: the page shows `PublishSay`. float: the button shows its own words over the page, while there are some to read */
  words?: 'beside' | 'float'
  /** the shortcut that presses it */
  keys?: string
  className?: string
}) {
  const { stage, view, el } = pub
  const id = 'pub' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const note = useRef<HTMLSpanElement>(null)
  const float = words === 'float' && (stage === 'armed' || (stage === 'failed' && !pub.read))
  useEffect(() => {
    if (float && note.current && el.current) showAt(note.current, el.current, { side: 'bottom', align: 'end' })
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
  const tip = view?.off ?? (words === 'float' ? `${view?.does ?? now} ${view?.also ?? ''}` : undefined)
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
          label={
            words === 'float' && stage !== 'publishing' && stage !== 'published' ? `${label}: ${view?.held}` : undefined
          }
          data-stage={stage}
          className={`isolate overflow-hidden ${className}`}
          onClick={(e) => pub.press(e.detail === 0)}
          onBlur={pub.disarm}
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
          ? `${view.does} ${view.also ?? ''} Press again to publish. Escape cancels.`
          : stage === 'publishing'
            ? 'Publishing'
            : stage === 'published'
              ? `Published. ${pub.did ?? ''}`
              : stage === 'failed'
                ? `It was not published. ${pub.why}`
                : ''}
      </span>
      {words === 'float' && (
        <span ref={note} id={id} popover="manual" role="note" className="pop tip pointer-events-none">
          {(stage === 'armed' || stage === 'failed') && <Said pub={pub} />}
        </span>
      )}
    </>
  )
}
