// A card's notes on the Board (notes.ts keeps them): what is written on it, the field to write one more, and the pin that
// opens them. The same on a box of the map and on a card of the Domain page.
import { useContext, useEffect, useRef } from 'react'
import { StickyNote, X } from 'lucide-react'
import { useAct } from '../../act.ts'
import { ActBtn, Btn, Button, IconButton } from '../../design/Button.tsx'
import { Tip } from '../../design/Tip.tsx'
import { useDraft } from '../../draft.ts'
import { api } from '../../lib.ts'
import { Pin } from '../kit/Pin.tsx'
import { NOTE_WORD, NotesCtx, NotesOpenCtx, notesAt } from './notes.ts'

/** What a note is written on: a card, by its key and its name. */
type Noted = { key: string; title: string }
/** What a box of the Board is drawn as, whatever its kind: where its notes belong, and what a press is "off". */
const BOX = '.xb-line, .xb-row, .xb-region, .xb-card'
/** The notes on the box you are on, in the Details pane's lower part (or the lane, where that pane is hidden): yours
 *  and the agent's in one shape, each to take off, then your own to type in. Yours are held until sent together. */
export function BoxNotes({
  n,
  by = BOX,
  onClose,
  focus,
}: {
  n: Noted
  /** what the box is drawn as (a selector) */
  by?: string
  onClose?: () => void
  focus?: boolean
}) {
  const c = useContext(NotesCtx)
  const [v, setV] = useDraft(`note:${c?.at}/${n.key}`)
  const add = useAct(async (text: string) => api(c!.at, { text, box: n.key, title: n.title }), {
    onDone: () => setV(''),
  })
  const send = useAct(() => api(`${c!.at}/send`, {}))
  const ask = useAct(() => api(`${c!.at}/ask`, { box: n.key, title: n.title }))
  // a press anywhere off its box while nothing is typed: the notes close, as they opened, by a press. With words in
  // the field they stay (several boxes can have theirs open at once), and so does what you typed
  const form = useRef<HTMLFormElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  const empty = !v.trim()
  useEffect(() => {
    if (!empty) return
    const away = (e: PointerEvent) => {
      const box = form.current?.closest(by)
      if (box && e.target instanceof Node && !box.contains(e.target)) close.current?.()
    }
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  }, [empty])
  if (!c) return null
  const failed = add.error ? `Not saved: ${add.error}` : (send.error ?? ask.error)
  const here = c.list.filter((x) => x.box === n.key),
    inside = notesAt(c.list, n.key) - here.length
  return (
    <>
      {(here.length > 0 || inside > 0) && (
        <ol className="xb-tf-turns" aria-label={`Notes on ${n.title}`}>
          {here.map((x) => (
            <li key={x.id} className="xb-tf-turn xb-boxnote" data-by={x.by}>
              <span className="xb-face" data-v={x.by === 'you' ? 'me' : 'agent'} aria-hidden>
                {x.by === 'you' ? 'Y' : 'A'}
              </span>
              <span>
                <b>{x.by === 'you' ? 'You' : 'Agent'}</b>
                {x.text} {x.held && c.agent && <em>held</em>}
                {x.answer && (
                  <span className="xb-note-answer">
                    <b>{NOTE_WORD[x.answer.state] ?? x.answer.state}</b>
                    {x.answer.text}
                  </span>
                )}{' '}
                <ActBtn size="sm" variant="ghost" run={() => api(`${c.at}/${x.id}/drop`, {})}>
                  {x.held && c.agent ? 'Take back' : 'Remove'}
                </ActBtn>
              </span>
            </li>
          ))}
          {inside > 0 && <li className="xb-note-none">{inside} more on the boxes inside it.</li>}
        </ol>
      )}
      <form
        ref={form}
        className="xb-note-write"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          if (v.trim() && !add.pending) void add.run(v.trim())
        }}
      >
        <input
          value={v}
          onChange={(e) => setV(e.target.value)}
          className="field min-w-24 flex-1"
          ref={
            focus
              ? (el) => void (el && !el.dataset.met && ((el.dataset.met = '1'), el.focus({ preventScroll: true })))
              : undefined
          }
          onKeyDown={(e) => {
            // (Esc closes these notes, and nothing else: the box stays picked, the page stays open)
            if (e.key !== 'Escape' || !onClose) return
            e.stopPropagation()
            e.nativeEvent.stopImmediatePropagation()
            onClose()
          }}
          aria-label={`Your note on ${n.title}`}
          aria-busy={add.pending || undefined}
          placeholder="Add a note…"
        />
        {c.agent && c.held > 0 && (
          <Btn size="sm" variant="primary" act={send} why="none" className="shrink-0">
            Send {c.held}
          </Btn>
        )}
        {onClose && <IconButton size="sm" icon={X} label="Close (Esc)" onClick={onClose} />}
      </form>
      {/* what the agent can add, and why a press of any of these failed: a line that is always there, so a reason moves
          nothing and takes no room from the field */}
      <div className="xb-note-foot">
        {c.agent && (
          <Btn
            size="sm"
            variant="ghost"
            tip="The agent writes what to know about this part: a risk, an assumption, what is left to check"
            act={ask}
            why="none"
            className="shrink-0"
          >
            Ask the agent
          </Btn>
        )}
        {failed && (
          <Tip text={failed}>
            <span role="alert" className="xb-note-why">
              {failed}
            </span>
          </Tip>
        )}
      </div>
    </>
  )
}
/** A box's notes, as a pin on it (kit/Pin.tsx): the note icon, with how many when there are some. Pressed, the notes
 *  open beside the box with the focus in "Note on this box…"; several boxes' notes stay open at once, Esc closes one. */
export function NotePin({ n, inCard, by = BOX }: { n: Noted; inCard?: boolean; by?: string }) {
  const c = useContext(NotesCtx),
    o = useContext(NotesOpenCtx)
  if (!c) return null
  const count = notesAt(c.list, n.key)
  // (a card holds its notes in itself, mapLayout makes the room: the pin only opens and closes them)
  if (inCard && o) {
    const on = o.open.has(n.key)
    return (
      <span className="xb-pin" data-kept={count ? '' : undefined}>
        <Button
          variant="ghost"
          size="sm"
          icon={StickyNote}
          label={count ? `${count} note${count === 1 ? '' : 's'} on ${n.title}` : `Add a note on ${n.title}`}
          aria-expanded={on}
          data-pin={on ? 'open' : count ? 'kept' : ''}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            o.set(n.key, !on)
          }}
        >
          {count || undefined}
        </Button>
      </span>
    )
  }
  return (
    <span className="xb-pin" data-kept={count ? '' : undefined}>
      <Pin
        icon={StickyNote}
        label={count ? `${count} note${count === 1 ? '' : 's'} on ${n.title}` : `Add a note on ${n.title}`}
        name={`Notes on ${n.title}`}
        count={count || undefined}
        open={o ? o.open.has(n.key) : undefined}
        onOpen={o ? (on) => o.set(n.key, on) : undefined}
        by={by}
        close={!o}
      >
        <BoxNotes n={n} by={by} onClose={o ? () => o.set(n.key, false) : undefined} />
      </Pin>
    </span>
  )
}
