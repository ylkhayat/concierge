// The one way to respond to a card: on the line itself. Any line of the Intent or Understanding story takes a remark:
// a small mark at the far right of the line opens a note to type in. Remarks are kept with the card on the server, by
// the line's id (its place in the card: server/card.ts linesOf), so a card written again keeps them where they were
// said and they follow the reader to another device. They collect, and one button sends the new ones to the agent,
// which weighs each and adapts the review or the fix.
// (They were kept in one browser's localStorage, by the line's own words: a rewrite orphaned them. What a browser still
// holds is sent to the server once, and left where it is.)
import { Check, MessageSquare, MessageSquarePlus, Send, X } from 'lucide-react'
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Remark } from '../../server/card.ts'
import type { Topic } from '../../server/discussions.ts'
import { useAct } from '../act.ts'
import { Btn, Why } from '../design/Btn.tsx'
import { api } from '../lib.ts'
import type { Discussions } from './Discussion.tsx'

type Notes = Record<string, Remark> // the line's id → what you said on it
type Ctx = {
  notes: Notes
  save: (line: string, text: string, on: string) => Promise<unknown>
  say: (line: string, text: string, on: string) => Promise<unknown>
  open?: string
  setOpen: (line?: string) => void
  see: (line: string, there: boolean) => void
  clickOnly?: boolean
}
const RemarksCtx = createContext<Ctx | null>(null)

/** What the agent is sent: each new remark under the line it is about (as it read when the remark was made), and what to do with them. */
export function remarksMessage(card: string, notes: Notes) {
  const kept = Object.values(notes).filter((r) => r.text.trim() && !r.sentAt)
  return (
    `My remarks while reading the ${card} card. Weigh each one against the code and the discussion: where it changes the review or the fix, say what changes and adapt your next moves; where it doesn't, answer it in a line.\n\n` +
    kept.map((r) => `- On "${r.on.slice(0, 240)}":\n  ${r.text.trim().replace(/\n/g, '\n  ')}`).join('\n')
  )
}

// what this browser kept before remarks were stored with the card: read once, sent, and marked as moved (never deleted)
const oldKey = (target: string, topic: Topic) => `card-remarks:${target}:${topic}`
function oldNotes(target: string, topic: Topic): Record<string, string> | undefined {
  try {
    if (localStorage.getItem(`${oldKey(target, topic)}:moved`)) return undefined
    const v = JSON.parse(localStorage.getItem(oldKey(target, topic)) ?? '{}') as Record<string, string>
    return Object.values(v).some((x) => typeof x === 'string' && x.trim()) ? v : undefined
  } catch {
    return undefined
  }
}

/** Around a card's story: holds its remarks, and shows the one button that sends them once there are new ones. */
export function Remarks({
  target,
  topic,
  notes = {},
  onChange,
  onSend,
  openOn = 'rest',
  children,
}: {
  target: string
  topic: Topic
  notes?: Notes
  onChange: (all: Discussions) => void
  openOn?: 'rest' | 'click' // 'click': a line's exchange opens only from its mark, and stays until closed (resting moves nothing)
  onSend?: (text: string) => Promise<unknown> // to the work's agent: it starts a run
  children: ReactNode
}) {
  const card = topic === 'intent' ? 'Intent' : 'Understanding'
  const [open, setOpen] = useState<string>()
  // which lines are on the page: a remark whose line is gone (the card was written again, shorter) is listed at the foot
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set()),
    [counted, setCounted] = useState(false)
  const see = useRef((line: string, there: boolean) =>
    setSeen((s) => {
      if (s.has(line) === there) return s
      const n = new Set(s)
      if (there) n.add(line)
      else n.delete(line)
      return n
    }),
  ).current
  useEffect(() => {
    setCounted(true)
  }, []) // (after the lines' own effects: every line on the page has said so by now)
  useEffect(() => {
    setOpen(undefined)
  }, [target, topic])
  // this browser's remarks from before: taken by the server once
  useEffect(() => {
    const old = oldNotes(target, topic)
    if (!old) return
    void (api('/discussions/remarks/take', { target, topic, notes: old }) as Promise<Discussions>).then(
      (all) => {
        onChange(all)
        try {
          localStorage.setItem(`${oldKey(target, topic)}:moved`, new Date().toISOString())
        } catch {
          /* asked again next time: the server takes each once */
        }
      },
      () => {},
    )
  }, [target, topic])
  // kept (or, with no words, taken off), or said: sent at once and answered on the line
  const put = (how: '' | '/say') => (line: string, text: string, on: string) =>
    (api(`/discussions/remark${how}`, { target, topic, line, text, on }) as Promise<Discussions>).then(onChange)
  const save = put(''),
    say = put('/say')
  const fresh = Object.values(notes).filter((r) => r.text.trim() && !r.sentAt).length
  const sending = useAct(
    async () => {
      await onSend!(remarksMessage(card, notes))
      onChange(await (api('/discussions/remarks/sent', { target, topic }) as Promise<Discussions>))
    },
    { onDone: () => setOpen(undefined) },
  )
  const gone = counted ? Object.entries(notes).filter(([id, r]) => !seen.has(id) && r.text.trim()) : []
  return (
    <RemarksCtx.Provider value={{ notes, save, say, open, setOpen, see, clickOnly: openOn === 'click' }}>
      {children}
      {gone.length > 0 && (
        <section className="space-y-2 border-t border-line pt-4" aria-label="Remarks on lines this card no longer has">
          <p className="text-small text-fg-3">You said this on lines the card no longer has:</p>
          {gone.map(([id, r]) => (
            <Gone key={id} id={id} r={r} />
          ))}
        </section>
      )}
      {onSend && fresh > 0 && (
        <div className="sticky bottom-0 z-10 flex items-center justify-end gap-2 pt-2 animate-[detail-in_200ms_var(--ease-snappy)]">
          <span className="rounded-full bg-surface-2/95 px-2 py-0.5 text-micro text-fg-3 shadow-e1 backdrop-blur">
            {fresh} new remark{fresh === 1 ? '' : 's'} · sending starts a run
          </span>
          <Btn
            variant="primary"
            size="sm"
            icon={Send}
            act={sending}
            className="shadow-e2"
            title="The agent weighs each remark and adapts the review or the fix"
          >
            Send to the agent
          </Btn>
        </div>
      )}
    </RemarksCtx.Provider>
  )
}

/** A remark whose line is gone: the line as it read, what you said, and a way to take it off. */
function Gone({ id, r }: { id: string; r: Remark }) {
  const c = useContext(RemarksCtx)!
  const off = useAct(() => c.save(id, '', ''))
  return (
    <div className="flex items-start gap-2 text-small">
      <p className="min-w-0 flex-1 leading-snug text-fg-2">
        <span className="text-fg-4">On “{r.on.slice(0, 160)}”:</span> {r.text}
        {r.sentAt && <span className="text-fg-4"> · sent</span>}
      </p>
      <Btn variant="ghost" size="sm" icon={X} act={off} className="shrink-0">
        Remove
      </Btn>
    </div>
  )
}

/**
 * One line of the story that takes a remark (`id`: its place in the card): unchanged to look at. Resting on the line
 * opens its exchange beside it with the cursor already in the box: type, Enter, and the answer comes back there in a
 * line or two. An answer that means the work should change says so, and that step is in the plan (the Next card).
 */
export function Noted({ id, children }: { id: string; children: ReactNode }) {
  const c = useContext(RemarksCtx),
    ref = useRef<HTMLDivElement>(null),
    box = useRef<HTMLTextAreaElement>(null),
    end = useRef<HTMLDivElement>(null)
  const saved = c?.notes[id],
    isOpen = !!c && c.open === id
  const [draft, setDraft] = useState('')
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined),
    wrap = useRef<HTMLDivElement>(null),
    resting = useRef(false)
  // where the exchange opens: in the empty space right of the story when the page has it (nothing read is covered), else under the line
  const [beside, setBeside] = useState(false)
  useLayoutEffect(() => {
    if (!isOpen || !wrap.current) return
    let edge = window.innerWidth
    for (let el = wrap.current.parentElement; el; el = el.parentElement)
      if (getComputedStyle(el).overflowX !== 'visible') {
        edge = Math.min(edge, el.getBoundingClientRect().right)
        break
      }
    setBeside(wrap.current.getBoundingClientRect().right + 40 + 320 + 12 <= edge)
  }, [isOpen])
  const see = c?.see
  useEffect(() => {
    see?.(id, true)
    return () => see?.(id, false)
  }, [id, see])
  useEffect(() => () => clearTimeout(rest.current), [])
  const said = saved?.said ?? (saved?.text.trim() ? [{ by: 'you' as const, text: saved.text, at: saved.at }] : [])
  useEffect(() => {
    if (isOpen) {
      box.current?.focus({ preventScroll: true })
      end.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [isOpen, said.length])
  // the line as it reads now goes with the remark (read when it is sent, not on every render)
  const send = useAct(
    (text: string) => c!.say(id, text, (ref.current?.textContent ?? '').replace(/\s+/g, ' ').trim()),
    { onDone: () => setDraft('') },
  )
  const off = useAct(() => c!.save(id, '', ''), { onDone: () => c!.setOpen(undefined) })
  if (!c) return <>{children}</>
  const has = said.length > 0,
    steer = saved?.steer
  // resting on the line opens it (a pass over it on the way elsewhere does not); leaving folds it unless words are being typed
  // (a move counts as well as an entry: the pointer may already be on the line when it is drawn, or when its exchange was folded)
  const enter = () => {
    if (c.clickOnly) return
    if (isOpen) {
      clearTimeout(rest.current)
      return
    }
    if (resting.current) return
    clearTimeout(rest.current)
    resting.current = true
    rest.current = setTimeout(() => {
      resting.current = false
      c.setOpen(id)
    }, 280)
  }
  const leave = () => {
    if (c.clickOnly) return
    clearTimeout(rest.current)
    resting.current = false
    if (isOpen && !draft.trim() && !send.pending) rest.current = setTimeout(() => c.setOpen(undefined), 350)
  }
  return (
    <div
      ref={wrap}
      data-remark="line"
      className="group/noted relative"
      onMouseEnter={enter}
      onMouseMove={enter}
      onMouseLeave={leave}
    >
      <div ref={ref}>{children}</div>
      <button
        data-remark="mark"
        onClick={() => c.setOpen(isOpen ? undefined : id)}
        aria-expanded={isOpen}
        aria-label={has ? 'Your remarks on this line' : 'Leave a remark on this line'}
        className={`btn-ghost absolute -right-8 top-0.5 grid size-6 place-items-center !p-0 transition-[opacity,background-color,color] duration-150 focus-visible:opacity-100 ${steer ? 'text-accent-text opacity-100' : has ? 'text-fg-3 opacity-100' : isOpen ? 'text-fg-2 opacity-100' : 'text-fg-4 opacity-0 hover:text-fg-2 group-hover/noted:opacity-100'}`}
      >
        {steer ? (
          <Check className="size-3.5" />
        ) : has ? (
          <MessageSquare className="size-3.5" />
        ) : (
          <MessageSquarePlus className="size-3.5" />
        )}
      </button>
      {isOpen && (
        <div
          data-remark="box"
          className={`absolute z-20 w-80 max-w-[80vw] overflow-hidden rounded-ctl bg-surface-2/95 shadow-e3 ring-1 ring-line backdrop-blur animate-[detail-in_200ms_var(--ease-snappy)] ${beside ? 'left-full top-0 ml-10' : '-right-8 top-8'}`}
        >
          {has && (
            <div className="max-h-56 space-y-1.5 overflow-y-auto px-2.5 pt-2.5">
              {said.map((t, i) => (
                <p key={i} className={`text-meta leading-snug ${t.by === 'you' ? 'text-fg-1' : 'text-fg-2'}`}>
                  <span className={`mr-1.5 label ${t.by === 'you' ? 'text-fg-4' : 'text-accent-text'}`}>
                    {t.by === 'you' ? 'You' : 'Agent'}
                  </span>
                  {t.text}
                </p>
              ))}
              {saved?.busy && (
                <p className="text-meta text-fg-4">
                  <span className="mr-1.5 label text-accent-text">Agent</span>answering…
                </p>
              )}
              {steer && (
                <p className="rounded bg-accent/10 px-1.5 py-1 text-micro leading-snug text-accent-text">
                  In the plan: {steer.text}
                </p>
              )}
              <div ref={end} />
            </div>
          )}
          <div className={`flex items-end gap-1 px-2.5 py-2 ${has ? 'mt-1.5 border-t border-line' : ''}`}>
            <textarea
              ref={box}
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={has ? 'Reply…' : 'A remark on this line…'}
              aria-label="Your remark on this line"
              maxLength={600}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  c.setOpen(undefined)
                } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  if (draft.trim() && !send.pending) void send.run(draft)
                }
              }}
              className="block max-h-24 min-h-5 w-full resize-none bg-transparent text-meta leading-snug text-fg-1 outline-none placeholder:text-fg-4 [field-sizing:content]"
            />
            <Btn
              variant="ghost"
              size="sm"
              icon={Send}
              busy={send.pending}
              disabled={!draft.trim()}
              onClick={() => void send.run(draft)}
              className="shrink-0 !px-1.5 !py-0.5"
              aria-label="Send"
              title="Send (Enter)"
            />
          </div>
          <Why>{send.error ?? off.error}</Why>
          <div className="flex items-center justify-between px-2.5 pb-1.5 text-micro text-fg-4">
            <span>enter sends · esc folds</span>
            {has && (
              <Btn
                variant="ghost"
                size="sm"
                icon={X}
                busy={off.pending}
                onClick={() => void off.run()}
                className="!px-1.5 !py-0 text-micro"
              >
                Clear
              </Btn>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
