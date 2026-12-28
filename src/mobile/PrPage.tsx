// A pull request, pushed over its list: its head (where it is, what it is, where it stands), Stop while an agent works,
// its vitals, the explanation (a tap reads the tour), now and next with the flow's own step, what the agent said, the
// tickets it belongs to and its links. "Tell the agent" is the chat bar over the tab bar; it opens in a sheet.
import {
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  MessagesSquare,
  Sparkles,
  Square,
  Ticket as TicketIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Overlay } from '../../server/explain.ts'
import type { Now } from '../../server/contract.ts'
import { useAct } from '../act.ts'
import { api, critUrl, enc, type Activity, type PrView } from '../lib.ts'
import { short } from '../time.ts'
import { StateChip } from '../design/StateMark.tsx'
import { standingOf } from '../now.ts'
import { stateOfPr, wordOf } from '../../shared/workState.ts'
import { NextSteps } from '../components/NextSteps.tsx'
import { Step } from '../components/Focus.tsx'
import { PublishRow } from '../design/PublishButton.tsx'
import { usePublishPr } from '../publishing.ts'
import { publishOnly } from '../../shared/publish.ts'
import { useNext } from '../components/Moves.tsx'
import { plain } from '../components/ActivityFeed.tsx'
import { Dock, nowOf } from '../thread/Dock.tsx'
import { ShippingVital, useLaneActions, Vitals } from '../thread/Vitals.tsx'
import { useDiscussions } from '../thread/Discussion.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { Cell, Group, Screen, Tap, type BackTo } from './kit.tsx'
import { Bg, busyPr, ChatBar, Live, repoOf, Said, type Toast } from './parts.tsx'
import { Sheet } from './Sheet.tsx'
import { push } from './nav.ts'

const headlines = new Map<string, { headline: string; what: string; risk: string } | null>()

export function PrPage({
  pr,
  feed,
  prs,
  now,
  toast,
  back,
  onTour,
  onTicket,
}: {
  pr: PrView
  prs: PrView[]
  feed: Activity[]
  now: number
  toast: Toast
  back: BackTo
  onTour: () => void
  onTicket: (id: string) => void
}) {
  const own = stateOfPr(pr)
  const busy = busyPr(pr)
  const key = `${pr.id}:${pr.explain?.endedAt ?? ''}`
  const [line, setLine] = useState(headlines.get(key))
  useEffect(() => {
    if (headlines.has(key) || !pr.explain) return // a rewrite in progress still has the previous one to read
    api(`/prs/${enc(pr.id)}/explain`).then(
      (d: { overlay?: Overlay }) => {
        const v = d.overlay
          ? { headline: d.overlay.business.headline, what: d.overlay.business.what, risk: d.overlay.business.risk }
          : null
        headlines.set(key, v)
        setLine(v)
      },
      () => {
        headlines.set(key, null)
        setLine(null)
      },
    )
  }, [key])
  const stopping = useAct(() => api(`/prs/${enc(pr.id)}/cancel`, {}))
  const explaining = useAct(() => api(`/prs/${enc(pr.id)}/explain`, {}))
  const post = (path: string, body: object, msg: string) =>
    api(`/prs/${enc(pr.id)}/${path}`, body).then(
      () => {
        toast(msg)
        history.back()
      },
      (e: Error) => toast(e.message, 'error'),
    )
  const crit = critUrl(pr)
  const target = `pr:${pr.id}`,
    talks = useDiscussions(target)
  const steerMain = (text: string) => api(`/prs/${enc(pr.id)}/${busy ? 'steer' : 'reply'}`, { text })
  const lane = useLaneActions({ d: talks.d, target, onChange: talks.set, onSteer: steerMain, toast })
  // now and next: the same read and the same dock as the desktop's thread (thread/Dock.tsx)
  const nextUrl = `/prs/${enc(pr.id)}/next`,
    nextQ = useNext(nextUrl)
  // Publish stands under the title, with what it sends beside it: alone, it is not offered a second time below
  const pub = usePublishPr(pr, prs)
  const steps = nextQ.data?.steps
  const offer =
    pub.on && nextQ.data && steps
      ? {
          ...nextQ,
          data: { ...nextQ.data, steps: { ...steps, directions: steps.directions?.filter((d) => !publishOnly(d)) } },
        }
      : nextQ
  const asks = pr.flow.state === 'asks'
  const fallback: Now = busy
    ? {
        who: 'agent',
        state: pr.status === 'queued' ? 'queued' : 'working',
        line: pr.status === 'queued' ? 'Queued' : 'The agent is working',
        since: pr.status === 'queued' ? undefined : pr.job?.startedAt,
        tone: 'run',
      }
    : asks
      ? { who: 'you', state: 'asks', line: 'The agent asks you', tone: 'wait' }
      : { who: 'nobody', state: 'waiting', line: pr.flow.why, tone: 'idle' }
  const here = nowOf(nextQ, fallback)
  const at = standingOf(here, own) ?? own
  const step =
    !busy &&
    !asks &&
    (pr.flow.next === 'crit'
      ? !!crit
      : ['post', 'fix', 'finalize', 'retry', 'rerequest', 'merge'].includes(pr.flow.next ?? ''))
  const [composing, setComposing] = useState(false)
  const compose = () => {
    setComposing(true)
    push(() => setComposing(false))
  }
  const placeholder = busy
    ? 'Tell it something while it works'
    : pr.closed
      ? 'It is done: ask for new work after it'
      : 'Ask an agent to do something on this PR'
  const stackAt = pr.stack
    ? ` · ${pr.stack.findIndex((s) => s.number === pr.number) + 1}/${pr.stack.length} in stack`
    : ''
  const tickets = pr.linked?.filter((l) => l.kind === 'ticket') ?? []
  return (
    <>
      <Screen
        name={`${repoOf(pr)}#${pr.number}`}
        back={back}
        below
        head={
          <div className="ios-head pb-1">
            <p className="ios-foot ios-dim">
              {repoOf(pr)}#{pr.number}
              {stackAt}
            </p>
            <h1 className="mt-1 ios-title2">{pr.title}</h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-2 ios-sub ios-dim">
              <StateChip at={at} />
              <span className="text-ok-text ios-num">+{pr.additions}</span>
              <span className="text-fail-text ios-num">−{pr.deletions}</span>
              <span className="ios-num">{short(pr.updatedAt, now)}</span>
            </p>
            {pub.on && (
              <div className="mt-3">
                <PublishRow pub={pub} />
              </div>
            )}
          </div>
        }
      >
        <div className="ios-detail pt-4">
          {busy && (
            <Tap
              act={stopping}
              why="beside"
              icon={Square}
              iconClass="size-4 fill-current"
              className="ios-btn ios-body"
              data-tone="stop"
              busyText="Stopping…"
            >
              Stop the agent
            </Tap>
          )}
          <Vitals
            inline
            shipping={
              <ShippingVital
                title={wordOf(at)}
                tone={here.tone === 'idle' ? 'run' : here.tone}
                busy={busy}
                at={busy ? 1 : 2}
              />
            }
            topics={{ target, d: talks.d, onChange: talks.set, onSteer: steerMain, toast, here: pr.number }}
          />
          {busy && <Live feed={feed} />}
          <Bg base={`/prs/${enc(pr.id)}`} count={pr.background} live={busy} toast={toast} />
          {/* an explanation always has a place: the one there is (while a newer one is written), it being written, or a way to start one */}
          {!line &&
            (pr.explain?.state === 'running' || pr.explain?.state === 'queued' ? (
              <p className="ios-tinted flex items-center gap-3 ios-sub">
                <Spinner size="lg" className="text-accent" />
                {pr.explain.state === 'queued'
                  ? 'Its explanation waits its turn…'
                  : 'Its explanation is being written…'}
              </p>
            ) : line === null || !pr.explain ? (
              <Tap
                act={explaining}
                onClick={() => void explaining.elsewhere(toast, 'Explaining this PR')()}
                className="ios-tinted flex w-full items-center gap-3 text-left ios-headline ios-tint"
              >
                <Sparkles className="size-5 shrink-0" />
                {pr.explain?.state === 'failed' ? 'Its explanation failed: try again' : 'Explain this PR'}
              </Tap>
            ) : (
              // its headline is being read: the card's shape holds its place, so what is under it doesn't move
              <div className="ios-tinted flex items-start gap-3" aria-hidden>
                <BookOpen className="mt-0.5 size-5 shrink-0 text-accent opacity-40" />
                <span className="min-w-0 flex-1 space-y-2 py-0.5">
                  <span className="ios-bone h-4 w-11/12" />
                  <span className="ios-bone h-4 w-3/5" />
                  <span className="ios-bone mt-3 h-3.5 w-full" />
                  <span className="ios-bone h-3.5 w-4/5" />
                  <span className="ios-bone mt-3 h-3.5 w-2/5" />
                </span>
              </div>
            ))}
          {line && (
            <Tap onClick={onTour} className="ios-tinted flex w-full items-start gap-3 text-left">
              <BookOpen className="mt-0.5 size-5 shrink-0 text-accent" />
              <span className="min-w-0 flex-1">
                <span className="block ios-headline">{line.headline}</span>
                {(pr.explain?.state === 'running' || pr.explain?.state === 'queued') && (
                  <span className="mt-1 flex items-center gap-1.5 ios-foot ios-dim">
                    <Spinner size="sm" />A newer one is being written for the latest push
                  </span>
                )}
                {line.what && <span className="mt-1 block ios-clamp2 ios-sub text-fg-2">{plain(line.what)}</span>}
                <span className="mt-2 inline-flex items-center gap-1 ios-sub ios-tint font-semibold">
                  Read the tour · {line.risk} risk
                  <ChevronRight className="size-4" />
                </span>
              </span>
            </Tap>
          )}
          <Dock
            next={offer}
            fallback={fallback}
            here={[pr.id, target]}
            replyUrl={`/prs/${enc(pr.id)}/reply`}
            replanUrl={pr.mine ? `/prs/${enc(pr.id)}/replan` : undefined}
            busy={busy}
            own={step ? <Step pr={pr} post={post} /> : undefined}
          />
          {pr.job?.summary && !busy && <Said text={pr.job.summary} at={pr.job.endedAt} now={now} />}
          {tickets.length > 0 && (
            <Group head="Tickets">
              {tickets.map((l) => (
                <Cell key={l.id} icon={TicketIcon} text={l.id} onClick={() => onTicket(l.id)} />
              ))}
            </Group>
          )}
          <Group>
            <Cell icon={ArrowUpRight} text="Open on GitHub" href={pr.url} chevron={false} />
            {crit ? (
              <Cell
                icon={MessagesSquare}
                text={pr.mine ? 'Fix in crit' : 'Review in crit'}
                href={crit}
                chevron={false}
              />
            ) : (
              <Cell
                icon={MessagesSquare}
                text={<span className="ios-dim">crit isn't running</span>}
                chevron={false}
                disabled
              />
            )}
          </Group>
        </div>
      </Screen>
      <ChatBar placeholder={placeholder} onOpen={compose} />
      <Sheet open={composing} heading="Tell the agent" detents={['half', 'full']}>
        <NextSteps
          thread={target}
          attach={lane}
          replyUrl={`/prs/${enc(pr.id)}/reply`}
          nextUrl={nextUrl}
          offered={offer.data?.steps?.directions}
          toast={toast}
          placeholder={busy ? 'Tell it something while it works: it reads it between steps' : placeholder}
        />
      </Sheet>
    </>
  )
}
