// A past agent, opened from Earlier: how it ended, what it left (its last words, the moves it offered, the commands it
// ran in the background), the skills it used, and the one thing to do with it. A pull request's or a ticket's agent is
// continued: its page opens, and what you say there goes on in this agent's session, with what it knows. A guide's
// answer is walked again on the Codebase map, with no model.
import { ArrowRight, Play } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Past } from '../../../server/agentHistory.ts'
import { Button } from '../../design/Button.tsx'
import { Coded } from '../../design/Coded.tsx'
import { Stack } from '../../design/layout/Stack.tsx'
import { Md } from '../../components/Md.tsx'
import { elapsed } from './agentRows.ts'
import { ENDED, TONE, mins } from './Earlier.tsx'
import { Block, Fact, Head } from './Inspector.tsx'

const KIND: Record<Past['kind'], string> = { pr: 'Pull request', ticket: 'Ticket', guide: 'Guide' }
const CMD: Record<NonNullable<Past['commands']>[number]['ended'], string> = {
  running: 'still running',
  ended: 'ended',
  stopped: 'stopped',
}

export function PastPane({
  p,
  now,
  basic,
  close,
  onGo,
  runs = [],
  onPick,
}: {
  p: Past
  /** every run of this piece of work, newest first (this one among them), and what picking another does */
  runs?: readonly Past[]
  onPick?: (p: Past) => void
  now: number
  basic: boolean
  close?: ReactNode
  /** continue it (open its page), or walk its tour again */
  onGo: () => void
}) {
  const guide = p.kind === 'guide'
  return (
    <Stack gap={3} scroll className="h-full min-h-0 overflow-x-hidden pb-4">
      <Head
        kind={
          <>
            <span aria-hidden className={`size-2 rounded-full ${TONE[p.ended]}`} />
            <span>
              Earlier · {KIND[p.kind]}
              {!guide && ` · ${p.what}`}
            </span>
          </>
        }
        head={
          <Coded
            text={p.title || (p.kind === 'pr' ? 'A pull request no longer listed' : 'A ticket no longer listed')}
          />
        }
        side={<span className="font-mono">{p.ref}</span>}
        close={close}
      />
      <Stack gap={2} align="start" className="shrink-0 px-pane-pad">
        <Button variant="primary" size="sm" icon={guide ? Play : ArrowRight} onClick={onGo}>
          {guide ? (p.tour ? 'Walk its tour again' : 'Show its answer again') : 'Continue'}
        </Button>
        <p className="text-meta text-fg-3">
          {guide
            ? 'On the Codebase map, from what it kept. No model is asked.'
            : 'Opens it. What you say there goes on in this agent’s session, with what it knows.'}
        </p>
      </Stack>
      <Block name="How it ended">
        <Fact k="Ended">
          {ENDED[p.ended]} · {elapsed(p.at, now)} ago
        </Fact>
        {p.error && <Fact k="Why">{p.error.split('\n')[0]}</Fact>}
        {p.ms != null && <Fact k="Ran">{mins(p.ms)}</Fact>}
        {p.turns != null && <Fact k="Turns">{p.turns}</Fact>}
        {!!p.steers && <Fact k="Steered">{p.steers === 1 ? 'once' : `${p.steers} times`}</Fact>}
        {!basic && p.costUsd != null && <Fact k="Cost">${p.costUsd.toFixed(2)}</Fact>}
        {guide && p.repo && <Fact k="Asked on">{p.repo}</Fact>}
        {guide && (
          <Fact k="Tour">{p.tour ? `${p.tour} step${p.tour === 1 ? '' : 's'}` : 'none: answered in words'}</Fact>
        )}
      </Block>
      {p.said && (
        <Block name="Its last words">
          <Md text={p.said} className="break-words text-small text-fg-2" />
        </Block>
      )}
      {runs.length > 1 && (
        <Block name={`Its ${runs.length} runs`}>
          <Stack as="ul" gap={0.5} className="text-small">
            {runs.map((r) => (
              <li key={r.key}>
                <Button
                  variant="row"
                  aria-current={r.key === p.key || undefined}
                  onClick={() => onPick?.(r)}
                  className="flex w-full items-center gap-2 text-left"
                >
                  <span aria-hidden className={`size-2 shrink-0 rounded-full ${TONE[r.ended]}`} />
                  <span className="min-w-0 flex-1 truncate text-fg-2">
                    {ENDED[r.ended]}
                    {r.ms != null && ` · ran ${mins(r.ms)}`}
                  </span>
                  <span className="shrink-0 text-meta tabular-nums text-fg-4">{elapsed(r.at, now)} ago</span>
                  {!basic && r.costUsd != null && (
                    <span className="w-12 shrink-0 text-right text-meta tabular-nums text-fg-4">
                      ${r.costUsd.toFixed(2)}
                    </span>
                  )}
                </Button>
              </li>
            ))}
          </Stack>
        </Block>
      )}
      {!!p.offered?.length && (
        <Block name="It offered">
          <Stack as="ul" gap={1} className="text-small text-fg-2">
            {p.offered.map((o) => (
              <li key={o.title} className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 break-words">
                  <Coded text={o.title} />
                </span>
                {o.pick && <span className="shrink-0 text-meta text-fg-4">its pick</span>}
              </li>
            ))}
          </Stack>
        </Block>
      )}
      {!!p.skills?.length && (
        <Block name="Skills it used">
          <Stack as="ul" gap={1} className="font-mono text-meta text-fg-2">
            {p.skills.map((s) => (
              <li key={s} className="break-all">
                {s}
              </li>
            ))}
          </Stack>
        </Block>
      )}
      {!!p.commands?.length && (
        <Block name="Commands it ran">
          <Stack as="ul" gap={1}>
            {p.commands.map((c, i) => (
              <li key={`${i}:${c.cmd}`} className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 break-all font-mono text-meta text-fg-2">{c.cmd}</span>
                <span className="shrink-0 text-meta text-fg-4">{CMD[c.ended]}</span>
              </li>
            ))}
          </Stack>
        </Block>
      )}
    </Stack>
  )
}
