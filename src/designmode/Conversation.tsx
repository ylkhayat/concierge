// The conversations beside a page: where they sit, the draft's, the agent's.
import { ArrowUp, Check, ExternalLink, MessageSquare, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Activity } from '../../server/runner.ts'
import type { VisualsTask } from '../../server/store.ts'
import type { TokenDraft } from '../../server/tokenDraft.ts'
import type { Act } from '../act.ts'
import { sendKey } from '../lib.ts'
import { ActivityFeed } from '../components/ActivityFeed.tsx'
import { Btn, Why } from '../design/Button.tsx'
import { Sheet } from '../design/Dialog.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { busy, useNarrow, type Toast } from './common.tsx'

/**
 * Where a conversation sits: a column beside the page where there is room for one; where there isn't (a tablet, a narrow
 * window), a button over the page's corner that opens it as a sheet from the bottom (the kit's Sheet: the page behind it
 * is inert and dimmed, Escape and a pull down close it, the focus comes back). It is never out of reach.
 */
export type Talk = { open?: boolean; onClose?: () => void; onHide?: () => void }
export function TalkFrame({ children, open, onClose, onHide }: Talk & { children: ReactNode }) {
  const narrow = useNarrow()
  if (narrow) {
    return (
      <Sheet open={!!open} onClose={() => onClose?.()} title="Conversation">
        <div className="-mx-5 flex h-[55dvh] min-h-0 flex-col">{children}</div>
      </Sheet>
    )
  }
  return (
    <aside
      aria-label="Conversation"
      className="flex w-[clamp(300px,34%,460px)] shrink-0 flex-col border-l border-line [[data-design=next]_&]:w-[clamp(300px,24%,400px)]"
    >
      <div className="flex items-center border-b border-line pl-4 pr-2">
        <p className="label flex-1 py-2.5 text-fg-4">Conversation</p>
        {onHide && (
          <Btn variant="ghost" size="sm" icon={X} iconClass="size-4" label="Hide the conversation" onClick={onHide} />
        )}
      </div>
      {children}
    </aside>
  )
}

/** The header's way to the conversation: on a narrow page it opens the sheet; on a wide one it opens the column, and is gone while that is open. */
export function TalkButton({
  narrow,
  open,
  onClick,
  tip,
}: {
  narrow: boolean
  open: boolean
  onClick: () => void
  tip?: string
}) {
  if (!narrow && open) return null
  return (
    <Btn variant="ghost" size="sm" icon={MessageSquare} onClick={onClick} tip={tip}>
      Conversation
    </Btn>
  )
}

/** The box a conversation is typed in: Enter sends (the sendKey of the page), a failed send puts the words back. */
function Compose({ say, placeholder }: { say: Act<[string]>; placeholder: string }) {
  const [text, setText] = useState('')
  const send = () => {
    const t = text.trim()
    if (!t) return
    setText('')
    void say.run(t).then((r) => {
      if (r === undefined) setText((x) => x || t)
    }) // it failed (or one was still on its way): what you wrote is not lost
  }
  const idle = !say.pending && !say.done
  return (
    <div className="p-2.5 max-lg:pb-4">
      <div className="flex items-end gap-2 rounded-card bg-surface-1 p-2 shadow-e1 ring-1 ring-line focus-within:ring-accent/40">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={1}
          placeholder={placeholder}
          aria-label="Your message"
          onKeyDown={(e) => {
            if (sendKey(e)) {
              e.preventDefault()
              send()
            }
          }}
          className="max-h-40 flex-1 resize-none bg-transparent px-2 py-1.5 text-body outline-none placeholder:text-fg-4"
        />
        <Btn
          variant="bare"
          act={say}
          onClick={send}
          icon={ArrowUp}
          iconClass="size-4"
          label="Send"
          why="none"
          className={`flex size-9 shrink-0 items-center justify-center rounded-ctl bg-accent text-on-accent ${idle && !text.trim() ? 'opacity-40' : ''}`}
        />
      </div>
      <Why className="px-1 pt-1">{say.error}</Why>
    </div>
  )
}

/**
 * The Tokens view's conversation: each message comes back in seconds as the draft (drawn on the preview), not a PR.
 * "Make the PR" hands the draft to the agent, which changes the code to it.
 */
export function DraftChat({
  draft,
  task,
  say,
  confirm,
  discard,
  talk,
}: {
  talk: Talk
  draft?: TokenDraft
  task?: VisualsTask & { prUrl?: string }
  say?: Act<[string]> // none: the new design, where the box is the dock's (src/next/design/DesignDock.tsx)
  confirm: Act
  discard: Act
}) {
  const end = useRef<HTMLDivElement>(null)
  const turns = draft?.turns ?? [],
    n = draft?.changes.length ?? 0
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [turns.length, draft?.busy])
  return (
    <TalkFrame {...talk}>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3">
        {!turns.length && (
          <p className="px-1 text-small text-fg-3">
            Say what to change: "a warmer accent", "rounder cards", "more contrast in dark". The preview shows it in
            seconds; nothing reaches the code until you make the PR.
          </p>
        )}
        {turns.map((t, i) => (
          <div
            key={i}
            className={
              t.who === 'you'
                ? 'ml-8 rounded-card rounded-br-chip bg-accent/12 px-3 py-2 text-small text-fg-1'
                : 'mr-8 px-1 text-small text-fg-2'
            }
          >
            {t.text}
          </div>
        ))}
        {draft?.busy && (
          <p className="inline-flex items-center gap-1.5 px-1 text-small text-fg-3">
            <Spinner size="sm" />
            Drafting…
          </p>
        )}
        {draft?.error && <p className="px-1 text-small text-wait-text">{draft.error}</p>}
        {busy(task) && (
          <p className="inline-flex items-center gap-1.5 px-1 text-small text-run-text">
            <Spinner size="sm" />
            {task?.state === 'queued' ? 'The PR waits for a machine with its checkout' : 'Making the PR…'}
          </p>
        )}
        {!busy(task) && task?.prUrl && draft?.sent && (
          <a
            href={task.prUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-1 text-small text-accent-text hover:underline"
          >
            <ExternalLink className="size-3.5" />
            Open the PR
          </a>
        )}
        <div ref={end} />
      </div>
      {n > 0 && (
        <div className="flex items-center gap-2 border-t border-line px-3 py-2">
          <span className="min-w-0 flex-1 text-meta text-fg-3">
            {n} change{n === 1 ? '' : 's'} on the preview
          </span>
          <Btn variant="ghost" size="sm" act={discard} why="none">
            Discard
          </Btn>
          <Btn variant="primary" size="sm" icon={Check} act={confirm} why="none" disabled={busy(task)}>
            Make the PR
          </Btn>
        </div>
      )}
      <Why className="px-3 pb-1">{discard.error ?? confirm.error}</Why>
      {say && <Compose say={say} placeholder="A warmer accent, rounder cards…" />}
    </TalkFrame>
  )
}

export function Conversation({
  id,
  feed,
  live,
  say,
  toast,
  hint,
  placeholder,
  talk,
}: {
  talk?: Talk
  id: string
  feed: Activity[]
  live: boolean
  say?: Act<[string]> // none: the new design, where the box is the dock's
  toast: Toast
  hint?: string
  placeholder?: string
}) {
  const shown = useMemo(() => feed, [feed])
  return (
    <TalkFrame {...talk}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {shown.length ? (
          <ActivityFeed key={id} feed={shown} live={live} toast={toast} />
        ) : (
          <p className="px-4 py-3 text-small text-fg-3">
            {hint ??
              'Say what to look at: a screen, a state, a width. The agent captures it, and keeps what you said for the next commits.'}
          </p>
        )}
      </div>
      {say && <Compose say={say} placeholder={placeholder ?? 'Also at phone width, the empty state…'} />}
    </TalkFrame>
  )
}
