// Remarks on a card, left while reading it. Any line of the Intent or Understanding story takes one: a small mark at
// the far right of the line (shown on hover, kept once there is a remark) opens a floating note to type in. They
// collect, and one button sends them all to the agent, which weighs each and adapts the review or the fix.
// ponytail: kept in this browser only (localStorage, like the ticked checks); move to the server when remarks must
// follow you across machines.
import { MessageSquare, MessageSquarePlus, Send, X } from 'lucide-react'
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useAct } from '../act.ts'
import { Btn } from '../design/Btn.tsx'

type Notes = Record<string, string> // the line's own words → your remark
type Ctx = { notes: Notes; set: (line: string, text: string) => void; open?: string; setOpen: (line?: string) => void }
const RemarksCtx = createContext<Ctx | null>(null)

const read = (k: string): Notes => { try { return JSON.parse(localStorage.getItem(k) ?? '{}') as Notes } catch { return {} } }

/** What the agent is sent: each remark under the line it is about, and what to do with them. */
export function remarksMessage(card: string, notes: Notes) {
  const kept = Object.entries(notes).filter(([, v]) => v.trim())
  return `My remarks while reading the ${card} card. Weigh each one against the code and the discussion: where it changes the review or the fix, say what changes and adapt your next moves; where it doesn't, answer it in a line.\n\n`
    + kept.map(([line, v]) => `- On "${line.slice(0, 240)}":\n  ${v.trim().replace(/\n/g, '\n  ')}`).join('\n')
}

/** Around a card's story: holds its remarks, and shows the one button that sends them once there are any. */
export function Remarks({ id, card, onSend, toast, children }: { id: string; card: string; onSend?: (text: string) => Promise<unknown>; toast: (m: string, tone?: 'ok' | 'error') => void; children: ReactNode }) {
  const key = `card-remarks:${id}`
  const [notes, setNotes] = useState<Notes>(() => read(key))
  const [open, setOpen] = useState<string>()
  useEffect(() => { setNotes(read(key)); setOpen(undefined) }, [key])
  const put = (n: Notes) => { setNotes(n); try { localStorage.setItem(key, JSON.stringify(n)) } catch { /* not kept */ } }
  const set = (line: string, text: string) => { const n = { ...notes }; if (text) n[line] = text; else delete n[line]; put(n) }
  const count = Object.values(notes).filter((v) => v.trim()).length
  const sending = useAct(() => onSend!(remarksMessage(card, notes)), { onDone: () => { put({}); setOpen(undefined); toast('Remarks sent to the agent') } })
  if (!onSend) return <>{children}</>
  return (
    <RemarksCtx.Provider value={{ notes, set, open, setOpen }}>
      {children}
      {count > 0 && (
        <div className="sticky bottom-0 z-10 flex items-center justify-end gap-2 pt-2 animate-[detail-in_200ms_var(--ease-snappy)]">
          <span className="rounded-full bg-surface-2/95 px-2 py-0.5 font-mono text-micro text-fg-3 shadow-e1 backdrop-blur">{count} remark{count === 1 ? '' : 's'}</span>
          <Btn variant="primary" size="sm" icon={Send} act={sending} className="shadow-e2" title="The agent weighs each remark and adapts the review or the fix">Send remarks</Btn>
        </div>
      )}
    </RemarksCtx.Provider>
  )
}

/** One line of the story that takes a remark: unchanged to look at; its mark sits in the right margin. */
export function Noted({ children }: { children: ReactNode }) {
  const c = useContext(RemarksCtx), ref = useRef<HTMLDivElement>(null), [line, setLine] = useState('')
  useLayoutEffect(() => { setLine((ref.current?.textContent ?? '').replace(/\s+/g, ' ').trim()) })
  if (!c) return <>{children}</>
  const text = c.notes[line] ?? '', isOpen = !!line && c.open === line, has = !!text.trim()
  return (
    <div className="group/noted relative">
      <div ref={ref}>{children}</div>
      <button onClick={() => c.setOpen(isOpen ? undefined : line)} aria-expanded={isOpen} aria-label={has ? 'Your remark on this line' : 'Leave a remark on this line'} title={has ? text : 'Leave a remark'}
              className={`btn-ghost absolute -right-8 top-0.5 grid size-6 place-items-center !p-0 transition-[opacity,background-color,color] duration-150 focus-visible:opacity-100 ${has ? 'text-accent-text opacity-100' : isOpen ? 'text-fg-2 opacity-100' : 'text-fg-4 opacity-0 hover:text-fg-2 group-hover/noted:opacity-100'}`}>
        {has ? <MessageSquare className="size-3.5" /> : <MessageSquarePlus className="size-3.5" />}
      </button>
      {isOpen && (
        <div className="absolute -right-8 top-8 z-20 w-72 max-w-[80vw] rounded-ctl bg-surface-2/95 p-2 shadow-e3 ring-1 ring-line backdrop-blur animate-[detail-in_200ms_var(--ease-snappy)]">
          <textarea autoFocus rows={3} value={text} onChange={(e) => c.set(line, e.target.value)} placeholder="Your remark…"
                    onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); c.setOpen(undefined) } }}
                    className="block w-full resize-none bg-transparent font-mono text-small leading-relaxed text-fg-1 outline-none placeholder:text-fg-4" />
          <div className="mt-1 flex items-center justify-between font-mono text-micro text-fg-4">
            <span>{has ? 'kept · sent with the others' : 'esc to fold'}</span>
            <span className="flex items-center gap-1">
              {has && <button onClick={() => { c.set(line, ''); c.setOpen(undefined) }} className="btn-ghost btn-sm inline-flex items-center gap-1 !px-1.5 !py-0 text-micro"><X className="size-3" />Remove</button>}
              <button onClick={() => c.setOpen(undefined)} className="btn-ghost btn-sm !px-1.5 !py-0 text-micro">Fold</button>
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
