// The one way to respond to a card: on the line itself. Any line of the Intent or Understanding story takes a remark:
// a small mark at the far right of the line opens a note to type in. Remarks are kept with the card on the server, by
// the line's id (its place in the card: server/card.ts linesOf), so a card written again keeps them where they were
// said and they follow the reader to another device. They collect, and one button sends the new ones to the agent,
// which weighs each and adapts the review or the fix.
// (They were kept in one browser's localStorage, by the line's own words: a rewrite orphaned them. What a browser still
// holds is sent to the server once, and left where it is.)
import { Check, MessageSquare, MessageSquarePlus, Send, X } from 'lucide-react'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Remark } from '../../server/card.ts'
import type { Topic } from '../../server/discussions.ts'
import { useAct } from '../act.ts'
import { Btn, Why } from '../design/Btn.tsx'
import { api } from '../lib.ts'
import type { Discussions } from './Discussion.tsx'

type Notes = Record<string, Remark> // the line's id → what you said on it
type Ctx = { notes: Notes; save: (line: string, text: string, on: string) => Promise<unknown>; open?: string; setOpen: (line?: string) => void; see: (line: string, there: boolean) => void }
const RemarksCtx = createContext<Ctx | null>(null)

/** What the agent is sent: each new remark under the line it is about (as it read when the remark was made), and what to do with them. */
export function remarksMessage(card: string, notes: Notes) {
  const kept = Object.values(notes).filter((r) => r.text.trim() && !r.sentAt)
  return `My remarks while reading the ${card} card. Weigh each one against the code and the discussion: where it changes the review or the fix, say what changes and adapt your next moves; where it doesn't, answer it in a line.\n\n`
    + kept.map((r) => `- On "${r.on.slice(0, 240)}":\n  ${r.text.trim().replace(/\n/g, '\n  ')}`).join('\n')
}

// what this browser kept before remarks were stored with the card: read once, sent, and marked as moved (never deleted)
const oldKey = (target: string, topic: Topic) => `card-remarks:${target}:${topic}`
function oldNotes(target: string, topic: Topic): Record<string, string> | undefined {
  try {
    if (localStorage.getItem(`${oldKey(target, topic)}:moved`)) return undefined
    const v = JSON.parse(localStorage.getItem(oldKey(target, topic)) ?? '{}') as Record<string, string>
    return Object.values(v).some((x) => typeof x === 'string' && x.trim()) ? v : undefined
  } catch { return undefined }
}

/** Around a card's story: holds its remarks, and shows the one button that sends them once there are new ones. */
export function Remarks({ target, topic, notes = {}, onChange, onSend, children }: {
  target: string; topic: Topic; notes?: Notes; onChange: (all: Discussions) => void
  onSend?: (text: string) => Promise<unknown> // to the work's agent: it starts a run
  children: ReactNode
}) {
  const card = topic === 'intent' ? 'Intent' : 'Understanding'
  const [open, setOpen] = useState<string>()
  // which lines are on the page: a remark whose line is gone (the card was written again, shorter) is listed at the foot
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set()), [counted, setCounted] = useState(false)
  const see = useRef((line: string, there: boolean) => setSeen((s) => { if (s.has(line) === there) return s; const n = new Set(s); if (there) n.add(line); else n.delete(line); return n })).current
  useEffect(() => { setCounted(true) }, []) // (after the lines' own effects: every line on the page has said so by now)
  useEffect(() => { setOpen(undefined) }, [target, topic])
  // this browser's remarks from before: taken by the server once
  useEffect(() => {
    const old = oldNotes(target, topic)
    if (!old) return
    void (api('/discussions/remarks/take', { target, topic, notes: old }) as Promise<Discussions>).then((all) => { onChange(all); try { localStorage.setItem(`${oldKey(target, topic)}:moved`, new Date().toISOString()) } catch { /* asked again next time: the server takes each once */ } }, () => {})
  }, [target, topic])
  const save = (line: string, text: string, on: string) => (api('/discussions/remark', { target, topic, line, text, on }) as Promise<Discussions>).then(onChange)
  const fresh = Object.values(notes).filter((r) => r.text.trim() && !r.sentAt).length
  const sending = useAct(async () => { await onSend!(remarksMessage(card, notes)); onChange(await (api('/discussions/remarks/sent', { target, topic }) as Promise<Discussions>)) }, { onDone: () => setOpen(undefined) })
  const gone = counted ? Object.entries(notes).filter(([id, r]) => !seen.has(id) && r.text.trim()) : []
  return (
    <RemarksCtx.Provider value={{ notes, save, open, setOpen, see }}>
      {children}
      {gone.length > 0 && (
        <section className="space-y-2 border-t border-line pt-4" aria-label="Remarks on lines this card no longer has">
          <p className="text-small text-fg-3">You said this on lines the card no longer has:</p>
          {gone.map(([id, r]) => <Gone key={id} id={id} r={r} />)}
        </section>
      )}
      {onSend && fresh > 0 && (
        <div className="sticky bottom-0 z-10 flex items-center justify-end gap-2 pt-2 animate-[detail-in_200ms_var(--ease-snappy)]">
          <span className="rounded-full bg-surface-2/95 px-2 py-0.5 text-micro text-fg-3 shadow-e1 backdrop-blur">{fresh} new remark{fresh === 1 ? '' : 's'} · sending starts a run</span>
          <Btn variant="primary" size="sm" icon={Send} act={sending} className="shadow-e2" title="The agent weighs each remark and adapts the review or the fix">Send to the agent</Btn>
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
      <p className="min-w-0 flex-1 leading-snug text-fg-2"><span className="text-fg-4">On “{r.on.slice(0, 160)}”:</span> {r.text}{r.sentAt && <span className="text-fg-4"> · sent</span>}</p>
      <Btn variant="ghost" size="sm" icon={X} act={off} className="shrink-0">Remove</Btn>
    </div>
  )
}

/** One line of the story that takes a remark (`id`: its place in the card): unchanged to look at; its mark sits in the right margin. */
export function Noted({ id, children }: { id: string; children: ReactNode }) {
  const c = useContext(RemarksCtx), ref = useRef<HTMLDivElement>(null)
  const saved = c?.notes[id], isOpen = !!c && c.open === id
  const [draft, setDraft] = useState('')
  useEffect(() => { if (isOpen) setDraft(saved?.text ?? '') }, [isOpen])
  const see = c?.see
  useEffect(() => { see?.(id, true); return () => see?.(id, false) }, [id, see])
  // the line as it reads now goes with the remark (read when it is saved, not on every render)
  const keep = useAct((text: string) => c!.save(id, text, (ref.current?.textContent ?? '').replace(/\s+/g, ' ').trim()), { onDone: () => c!.setOpen(undefined) })
  if (!c) return <>{children}</>
  const has = !!saved?.text.trim(), sent = has && !!saved?.sentAt
  const fold = () => { if (draft.trim() !== (saved?.text ?? '')) void keep.run(draft); else c.setOpen(undefined) }
  return (
    <div className="group/noted relative">
      <div ref={ref}>{children}</div>
      <button onClick={() => (isOpen ? fold() : c.setOpen(id))} aria-expanded={isOpen} aria-label={sent ? 'Your remark on this line (sent)' : has ? 'Your remark on this line' : 'Leave a remark on this line'} title={has ? saved!.text : 'Leave a remark'}
              className={`btn-ghost absolute -right-8 top-0.5 grid size-6 place-items-center !p-0 transition-[opacity,background-color,color] duration-150 focus-visible:opacity-100 ${sent ? 'text-fg-3 opacity-100' : has ? 'text-accent-text opacity-100' : isOpen ? 'text-fg-2 opacity-100' : 'text-fg-4 opacity-0 hover:text-fg-2 group-hover/noted:opacity-100 [@media(hover:none)]:opacity-60'}`}>
        {sent ? <Check className="size-3.5" /> : has ? <MessageSquare className="size-3.5" /> : <MessageSquarePlus className="size-3.5" />}
      </button>
      {isOpen && (
        <div className="absolute -right-8 top-8 z-20 w-72 max-w-[80vw] rounded-ctl bg-surface-2/95 p-2 shadow-e3 ring-1 ring-line backdrop-blur animate-[detail-in_200ms_var(--ease-snappy)]">
          <textarea autoFocus rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="What do you know about this line? Where is it wrong?" aria-label="Your remark on this line" maxLength={2000}
                    onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); e.stopPropagation(); fold() } }}
                    className="block w-full resize-none bg-transparent text-small leading-relaxed text-fg-1 outline-none placeholder:text-fg-4" />
          <Why>{keep.error}</Why>
          <div className="mt-1 flex items-center justify-between text-micro text-fg-4">
            <span>{sent && draft.trim() === saved!.text ? 'sent to the agent' : 'kept with the card · esc to fold'}</span>
            <span className="flex items-center gap-1">
              {has && <Btn variant="ghost" size="sm" icon={X} busy={keep.pending} onClick={() => void keep.run('')} className="!px-1.5 !py-0 text-micro">Remove</Btn>}
              <Btn variant="ghost" size="sm" busy={keep.pending} onClick={fold} className="!px-1.5 !py-0 text-micro">{draft.trim() !== (saved?.text ?? '') ? 'Keep' : 'Fold'}</Btn>
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
