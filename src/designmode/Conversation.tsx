// The conversations beside a page: where they sit, the draft's, the agent's.
import { ArrowUp, Check, ExternalLink, MessageSquare, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Activity } from '../../server/runner.ts'
import type { VisualsTask } from '../../server/store.ts'
import { sendKey } from '../lib.ts'
import type { TokenDraft } from '../../server/tokenDraft.ts'
import { bare } from '../board.ts'
import { ActivityFeed } from '../components/ActivityFeed.tsx'
import { Btn, Button } from '../design/Button.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { busy, type Toast } from './common.tsx'
import { wait } from './Board.tsx'

/**
 * Where a conversation sits: a column beside the page where there is room for one; where there isn't (a tablet, a narrow
 * window), a button over the page's corner that opens it as a sheet from the bottom, low enough that the page it talks
 * about (the preview a token change redraws) stays in sight above it. It is never out of reach.
 */
export function TalkFrame({ children }: { children: ReactNode }) {
  const [sheet, setSheet] = useState(false)
  useEffect(() => { if (!sheet) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setSheet(false) }; addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [sheet])
  return (
    <>
      {!sheet && <button onClick={() => setSheet(true)} className="btn-primary fixed bottom-12 right-4 z-30 inline-flex items-center gap-1.5 shadow-e2 lg:hidden"><MessageSquare className="size-4" />Conversation</button>}
      {sheet && <Btn variant="bare" aria-label="Close the conversation" onClick={() => setSheet(false)} className="fixed inset-0 z-40 animate-[fade-in_200ms] bg-black/10 lg:hidden" />}
      <aside aria-label="Conversation" className={`${sheet ? 'flex max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-50 max-lg:h-[55dvh] max-lg:animate-[sheet-in_260ms_var(--ease-snappy)] max-lg:rounded-t-panel max-lg:bg-surface-1 max-lg:shadow-e3' : 'hidden'} w-full shrink-0 flex-col lg:flex lg:w-[clamp(300px,34%,460px)] lg:border-l lg:border-line`}>
        <p className="label flex items-center border-b border-line px-4 py-2.5 text-fg-4">Conversation
          <button onClick={() => setSheet(false)} aria-label="Close the conversation" className="btn-ghost btn-sm -my-1 ml-auto px-1.5 lg:hidden"><X className="size-4" /></button>
        </p>
        {children}
      </aside>
    </>
  )
}

/**
 * The Tokens view's conversation: each message comes back in seconds as the draft (drawn on the preview), not a PR.
 * "Make the PR" hands the draft to the agent, which changes the code to it.
 */
export function DraftChat({ draft, task, onSay, onConfirm, onDiscard }: { draft?: TokenDraft; task?: VisualsTask & { prUrl?: string }; onSay: (text: string) => Promise<unknown>; onConfirm: () => void; onDiscard: () => void }) {
  const [text, setText] = useState('')
  const end = useRef<HTMLDivElement>(null)
  const turns = draft?.turns ?? [], n = draft?.changes.length ?? 0
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [turns.length, draft?.busy])
  const send = () => { const t = text.trim(); if (!t) return; setText(''); void onSay(t) }
  return (
    <TalkFrame>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3">
        {!turns.length && <p className="px-1 text-small text-fg-3">Say what to change: "a warmer accent", "rounder cards", "more contrast in dark". The preview shows it in seconds; nothing reaches the code until you make the PR.</p>}
        {turns.map((t, i) => (
          <div key={i} className={t.who === 'you' ? 'ml-8 rounded-card rounded-br-chip bg-accent/12 px-3 py-2 text-small text-fg-1' : 'mr-8 px-1 text-small text-fg-2'}>{t.text}</div>
        ))}
        {draft?.busy && <p className="inline-flex items-center gap-1.5 px-1 text-small text-fg-3"><Spinner size="sm" />Drafting…</p>}
        {draft?.error && <p className="px-1 text-small text-wait-text">{draft.error}</p>}
        {busy(task) && <p className="inline-flex items-center gap-1.5 px-1 text-small text-run-text"><Spinner size="sm" />{task?.state === 'queued' ? 'The PR waits for a machine with its checkout' : 'Making the PR…'}</p>}
        {!busy(task) && task?.prUrl && draft?.sent && <a href={task.prUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 px-1 text-small text-accent-text hover:underline"><ExternalLink className="size-3.5" />Open the PR</a>}
        <div ref={end} />
      </div>
      {n > 0 && (
        <div className="flex items-center gap-2 border-t border-line px-3 py-2">
          <span className="min-w-0 flex-1 text-meta text-fg-3">{n} change{n === 1 ? '' : 's'} on the preview</span>
          <button onClick={onDiscard} className="btn-ghost btn-sm">Discard</button>
          <button onClick={onConfirm} disabled={busy(task)} className="btn-primary btn-sm inline-flex items-center gap-1.5"><Check className="size-3.5" />Make the PR</button>
        </div>
      )}
      <div className="p-2.5">
        <div className="flex items-end gap-2 rounded-card bg-surface-1 p-2 shadow-e1 ring-1 ring-line focus-within:ring-accent/40">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder="A warmer accent, rounder cards…"
                    onKeyDown={(e) => { if (sendKey(e)) { e.preventDefault(); send() } }}
                    className="max-h-[160px] flex-1 resize-none bg-transparent px-2 py-1.5 text-body outline-none placeholder:text-fg-4" />
          <Button variant="bare" onClick={send} disabled={!text.trim()} aria-label="Send" className="flex size-9 shrink-0 items-center justify-center rounded-ctl bg-accent text-on-accent disabled:opacity-40"><ArrowUp className="size-4" /></Button>
        </div>
      </div>
    </TalkFrame>
  )
}

export function Conversation({ id, feed, live, onSay, toast, hint, placeholder }: { id: string; feed: Activity[]; live: boolean; onSay: (text: string) => Promise<unknown>; toast: Toast; hint?: string; placeholder?: string }) {
  const [text, setText] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)
  const shown = useMemo(() => feed, [feed])
  const send = () => { const t = text.trim(); if (!t) return; setText(''); void onSay(t) }
  return (
    <TalkFrame>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {shown.length ? <ActivityFeed key={id} feed={shown} live={live} toast={toast} />
          : <p className="px-4 py-3 text-small text-fg-3">{hint ?? 'Say what to look at: a screen, a state, a width. The agent captures it, and keeps what you said for the next commits.'}</p>}
      </div>
      <div className="p-2.5">
        <div className="flex items-end gap-2 rounded-card bg-surface-1 p-2 shadow-e1 ring-1 ring-line focus-within:ring-accent/40">
          <textarea ref={box} value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder={placeholder ?? 'Also at phone width, the empty state…'}
                    onKeyDown={(e) => { if (sendKey(e)) { e.preventDefault(); send() } }}
                    className="max-h-[160px] flex-1 resize-none bg-transparent px-2 py-1.5 text-body outline-none placeholder:text-fg-4" />
          <Button variant="bare" onClick={send} disabled={!text.trim()} aria-label="Send" className="flex size-9 shrink-0 items-center justify-center rounded-ctl bg-accent text-on-accent disabled:opacity-40"><ArrowUp className="size-4" /></Button>
        </div>
      </div>
    </TalkFrame>
  )
}

