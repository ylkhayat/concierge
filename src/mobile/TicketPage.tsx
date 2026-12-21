// A ticket, pushed over its list: its head, the one thing to do (start its agent, or stop it), its vitals, now and next,
// what it asks on Linear, what the agent said, its pull requests and Linear. "Tell the agent" is the chat bar over the
// tab bar; it opens in a sheet.
import { ArrowUpRight, Play, Square } from 'lucide-react'
import { useState } from 'react'
import type { Now } from '../../server/contract.ts'
import { useAct } from '../act.ts'
import { useArm } from '../arm.tsx'
import { startRun } from '../planHold.ts'
import { api, type Activity, type PrView, type TicketView, useWholeTicket } from '../lib.ts'
import { short } from '../time.ts'
import { groupOf } from '../components/ExecList.tsx'
import { statusMeta } from '../components/StatusBadge.tsx'
import { Md } from '../components/Md.tsx'
import { NextSteps } from '../components/NextSteps.tsx'
import { useNext } from '../components/Moves.tsx'
import { Dock, nowOf } from '../thread/Dock.tsx'
import { ShippingVital, useLaneActions, Vitals } from '../thread/Vitals.tsx'
import { useDiscussions } from '../thread/Discussion.tsx'
import { Cell, Group, Screen, Tap, type BackTo } from './kit.tsx'
import { Bg, ChatBar, Live, Said, type Toast } from './parts.tsx'
import { Sheet } from './Sheet.tsx'
import { push } from './nav.ts'

export function TicketPage({
  t: given,
  prs,
  feed,
  now,
  toast,
  back,
  onPr,
}: {
  t: TicketView
  prs: PrView[]
  feed: Activity[]
  now: number
  toast: Toast
  back: BackTo
  onPr: (id: string) => void
}) {
  const t = useWholeTicket(given) // its whole texts: the board carries their start
  const g = groupOf(t)
  const run = t.run
  const { armed, arm } = useArm()
  const starting = useAct(() => startRun({ ids: [t.id] }))
  const start = () => arm('run', () => void starting.elsewhere(toast, `Running ${t.id}`)())
  // Stop is pending until the server answers, runs once, and says why beside it when refused
  const stopping = useAct(() => api(`/exec/${run!.id}/cancel`, {}))
  const linked = t.prs.map((x) => prs.find((p) => p.id === `${x.repo}#${x.number}`) ?? x)
  const asksOnLinear = g.id === 'needs-you' && t.lastComment
  const target = `ticket:${t.id}`,
    talks = useDiscussions(target)
  const steerMain = (text: string) =>
    api(
      t.busy || !run || !(run.state === 'done' || run.state === 'failed')
        ? `/exec/tickets/${t.id}/steer`
        : `/exec/${run.id}/reply`,
      { text },
    )
  const lane = useLaneActions({ d: talks.d, target, onChange: talks.set, onSteer: steerMain, toast })
  const nextUrl = run ? `/exec/${run.id}/next` : undefined,
    nextQ = useNext(nextUrl)
  const handedBack = !!run && !t.busy && (run.state === 'done' || run.state === 'failed')
  const fallback: Now = t.busy
    ? {
        who: 'agent',
        state: t.queued ? 'queued' : 'working',
        line: t.queued ? 'Queued' : 'The agent is working',
        detail: run?.phase,
        since: t.queued ? undefined : run?.startedAt,
        tone: 'run',
      }
    : { who: 'nobody', state: 'waiting', line: g.title, tone: g.id === 'needs-you' ? 'wait' : 'idle' }
  const here = nowOf(nextQ, fallback)
  const stands = t.busy
    ? t.queued
      ? 'Queued'
      : 'Working'
    : handedBack
      ? run!.state === 'failed'
        ? 'Failed'
        : 'Done'
      : g.id === 'needs-you'
        ? 'Asks you'
        : 'Not started'
  const [composing, setComposing] = useState(false)
  const compose = () => {
    setComposing(true)
    push(() => setComposing(false))
  }
  const placeholder = t.busy
    ? 'Tell it something while it works'
    : handedBack
      ? 'Tell the agent what to do next…'
      : `What should ${t.id}’s agent do?`
  return (
    <>
      <Screen
        name={t.id}
        back={back}
        below={!!t.repo}
        head={
          <div className="ios-head pb-1">
            <p className="ios-foot ios-dim">{[t.id, t.repo?.split('/')[1]].filter(Boolean).join(' · ')}</p>
            <h1 className="mt-1 ios-title2">{t.title}</h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-2 ios-sub ios-dim">
              <span className={`ios-dot ${g.dot ?? 'bg-fg-4'} ${t.busy ? 'animate-pulse' : ''}`} />
              <span className="text-fg-2">{g.title}</span>
              <span className="ios-num">{short(t.updatedAt, now)}</span>
            </p>
          </div>
        }
      >
        <div className="ios-detail pt-4">
          {t.busy ? (
            <Tap
              act={stopping}
              why="beside"
              disabled={!run}
              icon={Square}
              iconClass="size-4 fill-current"
              className="ios-btn ios-body"
              data-tone="stop"
              busyText="Stopping…"
            >
              Stop the agent
            </Tap>
          ) : !asksOnLinear && t.repo ? (
            <Tap act={starting} onClick={start} className="ios-btn ios-body" data-tone="go">
              <Play className="size-4 fill-current" />
              {armed === 'run' ? 'Tap again to start the agent' : run ? 'Run again' : 'Start the agent'}
            </Tap>
          ) : null}
          <Vitals
            inline
            shipping={
              <ShippingVital
                title={stands}
                tone={here.tone === 'idle' ? 'run' : here.tone}
                busy={t.busy}
                at={t.busy ? 1 : run ? 2 : 1}
              />
            }
            topics={{ target, d: talks.d, onChange: talks.set, onSteer: steerMain, toast }}
          />
          <Dock
            next={nextQ}
            fallback={fallback}
            here={run ? [`exec:${run.id}`, run.id, target] : [target]}
            replyUrl={run ? `/exec/${run.id}/reply` : undefined}
            busy={t.busy}
          />
          {t.busy && <Live feed={feed} />}
          {run && <Bg base={`/exec/${run.id}`} count={t.background} live={t.busy} toast={toast} />}
          {asksOnLinear && (
            <div className="ios-tinted space-y-2" data-tone="wait">
              <p className="ios-headline text-wait-text">It asks on Linear</p>
              <Md text={t.lastComment!.body.slice(0, 1500)} className="!text-reading [&_p]:!my-1" />
              <a
                href={t.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 ios-sub font-semibold text-wait-text"
              >
                Answer on Linear
                <ArrowUpRight className="size-4" />
              </a>
            </div>
          )}
          {run?.summary && !t.busy && <Said text={run.summary} at={run.endedAt} now={now} />}
          {linked.length > 0 && (
            <Group head="Pull requests">
              {linked.map((p) =>
                'id' in p ? (
                  <Cell
                    key={p.id}
                    dot={statusMeta(p.status, p.mine).dot}
                    text={p.title}
                    sub={`#${p.number} · ${statusMeta(p.status, p.mine).label}`}
                    onClick={() => onPr(p.id)}
                  />
                ) : (
                  <Cell
                    key={p.url}
                    icon={ArrowUpRight}
                    text={p.title ?? p.url}
                    sub={`#${p.number}`}
                    href={p.url}
                    chevron={false}
                  />
                ),
              )}
            </Group>
          )}
          <Group>
            <Cell icon={ArrowUpRight} text="Open on Linear" href={t.url} chevron={false} />
          </Group>
        </div>
      </Screen>
      {t.repo && <ChatBar placeholder={placeholder} onOpen={compose} />}
      {t.repo && (
        <Sheet open={composing} heading="Tell the agent" detents={['half', 'full']}>
          <NextSteps
            thread={target}
            attach={lane}
            replyUrl={handedBack ? `/exec/${run.id}/reply` : `/exec/tickets/${t.id}/steer`}
            nextUrl={nextUrl}
            offered={nextQ.data?.steps?.directions}
            toast={toast}
            placeholder={t.busy ? 'Tell it something while it works: it reads it between steps' : placeholder}
          />
        </Sheet>
      )}
    </>
  )
}
