// The assistant's answer, a fixed block above the dock's box (the card of dev/overhaul: assistant-design.md s4). It is an
// overlay on the page's foot, absolutely placed on the dock row: it takes no room, so when it comes, streams or goes, nothing
// moves, not the box and not the page. Always the same size: three lines of answer (the rest scrolls inside), one line below
// for the places it points to (chips the person presses, each through the dock's own moves), what it cost (Advanced only) and
// the quiet words (stopped, capped, part of the list). Stop and Close sit at the corner in fixed places.
import {
  CircleSlash,
  Cog,
  Filter,
  GitPullRequest,
  LayoutPanelLeft,
  RefreshCw,
  Sparkles,
  Square,
  Ticket,
  Wrench,
  X,
} from 'lucide-react'
import { useEffect, useRef, type ComponentType } from 'react'
import { useAct } from '../../act.ts'
import { Button } from '../../design/Button.tsx'
import { api } from '../../lib.ts'
import { chipsOf, cappedNote, costLine, offerCall, type AnswerChip, type Card, type ChipIcon } from './assistant.ts'
import { assistant } from './assistantStore.ts'
import type { NavAction, NavCtx } from './nav.ts'

const ICON: Record<ChipIcon, ComponentType<{ className?: string; 'aria-hidden'?: boolean }>> = {
  pr: GitPullRequest,
  ticket: Ticket,
  pane: LayoutPanelLeft,
  settings: Cog,
  filter: Filter,
  ci: RefreshCw,
  fix: Wrench,
  explain: Sparkles,
}

function Offer({ chip, done }: { chip: Extract<AnswerChip, { kind: 'offer' }>; done: () => void }) {
  const c = offerCall(chip.pr, chip.action)
  const act = useAct(() => api(c.path, c.body), { onDone: done })
  return (
    <Button
      variant="ghost"
      size="sm"
      icon={ICON[chip.icon] as never}
      act={act}
      why="none"
      tip={act.error ?? `${chip.label} on PR ${chip.pr.split('#').pop()}`}
    >
      {chip.label}
    </Button>
  )
}

export function AssistantCard({
  card,
  nav,
  go,
  advanced,
  line,
}: {
  card: Card
  nav: NavCtx
  go: (a: NavAction) => void
  advanced: boolean
  line?: boolean // the older of the card and the Board's ask strip: one line, the strip is the whole one (stack.ts)
}) {
  const running = card.state === 'thinking' || card.state === 'streaming'
  const text = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    // the answer as it is written: the last of it in view
    if (card.state === 'streaming' && text.current) text.current.scrollTop = text.current.scrollHeight
  }, [card.text, card.state])
  const chips =
    card.state === 'done' || card.state === 'stopped'
      ? chipsOf(
          card.go
            ? [card.go, ...card.intents.filter((i) => JSON.stringify(i) !== JSON.stringify(card.go))]
            : card.intents,
          nav,
        )
      : []
  const quiet = card.state === 'unavailable' || card.state === 'failed'
  const note =
    card.state === 'stopped'
      ? 'Stopped'
      : card.state === 'done'
        ? [
            cappedNote(card.capped),
            // what it was drawn from, in plain words (Advanced only)
            advanced && card.looked ? `Looked at: ${card.looked}${card.truncated ? ', part of it' : ''}` : '',
          ]
            .filter(Boolean)
            .join(' · ')
        : ''
  return (
    <section
      className="dock-card"
      data-assistant
      data-state={card.state}
      data-line={line ? '' : undefined}
      aria-label="Assistant"
      aria-live="polite"
      aria-busy={running || undefined}
    >
      <div className="dock-card-in">
        <p ref={text} className="dock-card-text" data-quiet={quiet ? '' : undefined}>
          {card.state === 'thinking' ? (
            <span className="dock-card-think">
              <Sparkles aria-hidden className="size-3.5 shrink-0 animate-pulse text-accent" />
              <span className="animate-pulse">Thinking</span>
            </span>
          ) : quiet ? (
            <>
              <CircleSlash aria-hidden className="mr-1.5 inline size-3.5 shrink-0" />
              {card.message}
            </>
          ) : (
            card.text
          )}
        </p>
        <div className="dock-card-keys">
          {running && <Button variant="ghost" size="sm" icon={Square} label="Stop" onClick={() => assistant.stop()} />}
          <Button variant="ghost" size="sm" icon={X} label="Close (Esc)" onClick={() => assistant.close()} />
        </div>
        <div className="dock-card-foot">
          {chips.map((c) =>
            c.kind === 'go' ? (
              <Button
                key={c.id}
                variant={c.primary ? 'primary' : 'ghost'}
                size="sm"
                icon={ICON[c.icon] as never}
                tip="Go there"
                onClick={() => go(c.action)}
              >
                {c.label}
              </Button>
            ) : (
              <Offer key={c.id} chip={c} done={() => undefined} />
            ),
          )}
          <span className="dock-card-note">{note}</span>
          {advanced && card.cost && card.state === 'done' && (
            <span className="dock-card-cost">{costLine(card.cost)}</span>
          )}
        </div>
      </div>
    </section>
  )
}
