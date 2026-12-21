// The panel's first view: the PR at a glance, as a rail of cards beside the conversation (a supporting pane: about a
// third of the width, meaningful only next to the chat). Everything here is a summary with its depth one click away
// (the tour, the description, the stack's own PRs): never a second reading surface competing with the conversation.
import { Swap } from '../design/Swap.tsx'
import { ArrowRight, Sparkles } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useAct } from '../act.ts'
import { Btn } from '../design/Btn.tsx'
import { Skeleton } from '../design/Skeleton.tsx'
import type { Overlay } from '../../server/explain.ts'
import { api, type PrView, type TicketView } from '../lib.ts'
import { SignInHere } from '../components/MachineSignIn.tsx'
import { ciLabel, ciTone } from '../components/PrStack.tsx'
import { useApi, explainPath, keepSame } from '../query.ts'
import { StatusBadge } from '../components/StatusBadge.tsx'
import { Md } from '../components/Md.tsx'
import { VisualsGlance } from '../components/DesignWorkspace.tsx'
import { phaseDoing } from '../phases.ts'

const enc = encodeURIComponent
/** The PR's latest screens from Design, when it has any: a glance, and the way to the whole of it. */
function VisualsPanel({ id }: { id: string }) {
  const open = () => {
    location.assign(`/design#${encodeURIComponent(id)}`)
  }
  return (
    <VisualsGlance id={id}>
      {(strip) => (
        <Panel
          title="What it looks like"
          aside={
            <button onClick={open} className={more}>
              Open in Design
              <ArrowRight className="size-3.5" />
            </button>
          }
        >
          {strip}
        </Panel>
      )}
    </VisualsGlance>
  )
}
const Panel = ({
  title,
  aside,
  children,
  fill,
}: {
  title: string
  aside?: ReactNode
  children: ReactNode
  fill?: boolean
}) => (
  <section className={`card ${fill ? 'flex min-h-0 flex-col' : 'shrink-0'}`}>
    <div className="flex shrink-0 items-center gap-2 border-b border-line px-3.5 py-2">
      <h3 className="min-w-0 flex-1 truncate text-small font-semibold text-fg-1">{title}</h3>
      {aside}
    </div>
    <div className={`px-3.5 py-3 ${fill ? 'flex min-h-0 flex-col' : ''}`}>{children}</div>
  </section>
)
const Fact = ({
  k,
  tone,
  children,
}: {
  k: string
  tone: 'ok' | 'wait' | 'fail' | 'run' | 'idle'
  children: ReactNode
}) => (
  <p className="flex items-baseline gap-2.5 py-1 text-small">
    <span className="w-20 shrink-0 text-fg-3">{k}</span>
    <span
      aria-hidden
      className={`size-1.5 shrink-0 translate-y-[-1px] rounded-full ${tone === 'ok' ? 'bg-ok' : tone === 'wait' ? 'bg-wait' : tone === 'fail' ? 'bg-fail' : tone === 'run' ? 'animate-pulse bg-run' : 'bg-fg-4'}`}
    />
    <span className="min-w-0 flex-1 text-fg-1">{children}</span>
  </p>
)
const more = 'inline-flex items-center gap-1 text-meta font-medium text-accent-text hover:underline'

export function Overview({
  pr,
  prs,
  onSelect,
  onOpen,
  toast,
  ci,
  steady,
}: {
  pr: PrView
  prs: PrView[]
  onSelect: (id: string) => void
  ci?: { tone: 'ok' | 'wait' | 'fail' | 'idle'; text: string } // (the next design) a row for what its checks say
  steady?: boolean // (the next design) the summary's place keeps one height while it loads and after, so the cards below stay put
  onOpen: (tab: 'explain' | 'description' | 'stack') => void // the depth behind a card
  toast: (m: string, tone?: 'ok' | 'error') => void
}) {
  // the same read as the Explain tab (so it is already there when you open the tour)
  const task = pr.explain
  const q = useApi<{ overlay?: Overlay; stale: boolean }>(explainPath(pr), {
    placeholderData: keepSame(`/prs/${enc(pr.id)}/explain`),
  })
  const b = q.data?.overlay?.business
  // asked for here and accepted: said at once, until the list says the same (its state changing drops this)
  const [begun, setBegun] = useState(false)
  useEffect(() => setBegun(false), [pr.id, task?.state, task?.endedAt])
  const writing = begun || task?.state === 'running' || task?.state === 'queued'
  const explain = useAct(() => api(`/prs/${enc(pr.id)}/explain`, {}), { apply: () => setBegun(true) })
  // still being read: neither "explained" nor "not explained" is known yet. It used to say "Not explained yet" and
  // offer Explain for the moment the read took, on PRs that had an explanation
  const reading = !q.data && !q.isError

  const approved = (pr.verdicts ?? []).filter((v) => v.state === 'APPROVED').length,
    asked = (pr.verdicts ?? []).length
  const changes = (pr.verdicts ?? []).filter((v) => v.state === 'CHANGES_REQUESTED').map((v) => v.who)
  const findings = pr.crit?.aiComments ?? 0,
    blocking = pr.crit?.blocking ?? 0
  const stack = pr.stack && pr.stack.length > 1 ? pr.stack : undefined

  return (
    <div className="space-y-3 p-3.5">
      {/* the facts only: its status is the header's, and what to do about it (with why) the Next panel's */}
      <Panel title="Where it stands">
        {pr.mine ? (
          <>
            <Fact
              k="Review"
              tone={changes.length ? 'fail' : asked && approved === asked ? 'ok' : asked ? 'wait' : 'idle'}
            >
              {changes.length
                ? `${changes.join(', ')} asked for changes`
                : asked
                  ? `${approved} of ${asked} approved`
                  : 'No reviewer yet'}
            </Fact>
            <Fact k="Threads" tone={pr.awaiting ? 'wait' : pr.unresolved ? 'idle' : 'ok'}>
              {pr.unresolved
                ? `${pr.unresolved} open${pr.awaiting ? `, ${pr.awaiting} waiting on you` : ', none waiting on you'}`
                : 'None open'}
            </Fact>
          </>
        ) : (
          <Fact k="Findings" tone={blocking ? 'fail' : findings ? 'wait' : 'idle'}>
            {findings
              ? `${findings} from the review${blocking ? `, ${blocking} blocking` : ', none blocking'}`
              : pr.job
                ? 'Nothing flagged'
                : 'Not reviewed yet'}
          </Fact>
        )}
        {ci && (
          <Fact k="CI" tone={ci.tone}>
            {ci.text}
          </Fact>
        )}
        {pr.behindBase && (
          <Fact k="Base" tone="wait">
            Behind the PR below it: needs a rebase
          </Fact>
        )}
        {/* (the size of the change is the header's, said once) */}
        <Fact k="Into" tone="idle">
          <span className="block truncate font-mono text-meta" title={pr.base}>
            {pr.base}
          </span>
        </Fact>
      </Panel>

      {/* Design's screens of it, after its change (nothing when none were captured) */}
      <VisualsPanel id={pr.id} />
      <Panel
        title="In one minute"
        aside={
          b ? (
            <span
              className={`rounded-full px-1.5 text-micro font-semibold ${b.risk === 'high' ? 'bg-fail/12 text-fail-text' : b.risk === 'medium' ? 'bg-wait/14 text-wait-text' : 'bg-ok/12 text-ok-text'}`}
            >
              {b.risk} risk
            </span>
          ) : steady ? (
            <span aria-hidden className="invisible text-micro font-semibold">
              risk
            </span>
          ) : undefined
        }
      >
        <div className={steady ? 'flow-root min-h-28' : undefined}>
          {b ? (
            <>
              <p className="text-body font-semibold leading-snug tracking-tight text-fg-1">{b.headline}</p>
              <div className="mt-1.5 space-y-1.5 text-small leading-relaxed text-fg-2">
                <Md text={b.what} />
                <Md text={b.why} />
              </div>
              {b.riskWhy && <p className="mt-1.5 text-meta text-fg-3">{b.riskWhy}</p>}
              <div className="mt-2.5 flex items-center gap-3">
                <button onClick={() => onOpen('explain')} className={more}>
                  Take the tour
                  <ArrowRight className="size-3.5" />
                </button>
                {q.data?.stale && <span className="text-meta text-fg-4">written for an older push</span>}
              </div>
            </>
          ) : reading ? (
            <Skeleton lines={steady ? 5 : 4} />
          ) : (
            <div className="flex items-center gap-3">
              <p className="min-w-0 flex-1 text-small text-fg-3">
                {writing
                  ? 'Being explained now…'
                  : steady
                    ? 'Not written yet'
                    : 'Not explained yet: what it means, and a tour of the change.'}
              </p>
              {!writing && (
                <Btn variant="quiet" size="sm" className="shrink-0" icon={Sparkles} act={explain}>
                  Explain
                </Btn>
              )}
            </div>
          )}
        </div>
        <button onClick={() => onOpen('description')} className={`${more} mt-2 ${b && !steady ? '' : 'block'}`}>
          The author’s description
          <ArrowRight className="size-3.5" />
        </button>
      </Panel>

      {!pr.mine && pr.job?.critKey?.startsWith('cc-') && <Findings pr={pr} toast={toast} />}

      {stack && (
        <Panel
          title="The stack"
          aside={
            <button onClick={() => onSelect(`stack:${pr.id}`)} className={more}>
              {stack.length} PRs · open the stack
              <ArrowRight className="size-3.5" />
            </button>
          }
        >
          <ul className="-mx-1.5">
            {stack.map((s) => {
              const p = prs.find((x) => x.repo === s.repo && x.number === s.number),
                here = s.number === pr.number
              return (
                <li key={s.number}>
                  <button
                    onClick={() => p && !here && onSelect(p.id)}
                    disabled={!p || here}
                    aria-current={here}
                    className={`flex w-full items-center gap-2 rounded-ctl px-1.5 py-1 text-left text-small transition-colors ${here ? 'bg-accent-soft/60' : 'enabled:hover:bg-hover'}`}
                  >
                    <span className="shrink-0 font-mono text-meta text-fg-3">#{s.number}</span>
                    <span className={`min-w-0 flex-1 truncate ${here ? 'font-medium text-fg-1' : 'text-fg-2'}`}>
                      {s.title}
                    </span>
                    {p ? (
                      <StatusBadge status={p.status} mine={p.mine} compact />
                    ) : (
                      <span className="text-meta text-fg-4">not tracked</span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        </Panel>
      )}
    </div>
  )
}

export type Finding = { id: string; path?: string; line?: number; end?: number; body: string; dropped: boolean }
/** Where a finding is, as its row says it (the card's list of them says it the same way). */
export const findingWhere = (f: Finding) =>
  f.path ? `${f.path}${f.line ? `:${f.line}${f.end && f.end !== f.line ? `–${f.end}` : ''}` : ''}` : 'The whole PR'
/** A review read in Concierge (no crit): each finding the agent wrote, kept or dropped before you post. Dropped ones
 *  aren't posted; the counts and the Next panel follow at once. */
function Findings({ pr, toast }: { pr: PrView; toast: (m: string, tone?: 'ok' | 'error') => void }) {
  const q = useApi<{ own: boolean; findings: Finding[] }>(`/prs/${enc(pr.id)}/findings`)
  const list = q.data?.findings ?? []
  const set = (f: Finding, dropped: boolean) =>
    api(`/prs/${enc(pr.id)}/findings/${enc(f.id)}`, { dropped }).then(
      () => q.refetch(),
      (e: Error) => toast(e.message, 'error'),
    )
  const kept = list.filter((f) => !f.dropped).length
  return (
    <Panel
      title="Findings"
      aside={
        list.length ? (
          <span className="text-meta tabular-nums text-fg-3">
            {kept} of {list.length} to post
          </span>
        ) : undefined
      }
    >
      {!list.length ? (
        <p className="text-small text-fg-3">
          {pr.job?.state === 'running' ? 'The review is writing them now…' : 'The review found nothing to flag.'}
        </p>
      ) : (
        <ul className="-my-1 divide-y divide-line">
          {list.map((f) => (
            <li key={f.id} id={`finding-${f.id}`} className={`py-2 ${f.dropped ? 'opacity-50' : ''}`}>
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-mono text-meta text-fg-3" title={f.path}>
                  {findingWhere(f)}
                </span>
                <button
                  onClick={() => void set(f, !f.dropped)}
                  className="shrink-0 rounded-full px-2 text-meta font-medium text-fg-3 ring-1 ring-line transition-colors hover:text-fg-1"
                >
                  <Swap on={f.dropped} alt="Keep">
                    Drop
                  </Swap>
                </button>
              </div>
              <div className={`mt-1 text-small leading-relaxed text-fg-2 ${f.dropped ? 'line-through' : ''}`}>
                <Md text={f.body} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

/** The ticket at a glance, beside its conversation: where it stands, its pull requests, and what it asks for. */
export function TicketOverview({
  t,
  why,
  onPr,
  onOpen,
  onStack,
}: {
  t: TicketView
  why?: string // (the status line the page already shows: no longer said here again)
  onPr: (p: { repo: string; number: number; title?: string }) => void
  onOpen: () => void // the whole ticket
  onStack?: (id: string) => void // its PRs as one stack (a single PR is a stack of one)
}) {
  const run = t.run
  const said = t.lastComment
  // the agent's line only for what the page says nowhere else (it waits in the queue and why; it ended, and what it cost):
  // at work or failed, the Now line under this panel says it, with the reason
  const done = !!run && !t.busy && !t.queued && run.state !== 'failed'
  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-3.5">
      {/* the facts only: its state is the header's (with its Linear state), and what happens next the Next panel's.
          With nothing to say (no run, nobody commented) the card is left out: "No run yet, no comments" said the header again */}
      {(done || t.queued || t.waitsOn || t.agentWaiting || said) && (
        <Panel title="Where it stands">
          {(done || t.queued) && (
            <Fact
              k="Agent"
              tone={
                t.queued
                  ? 'idle'
                  : t.busy
                    ? 'run'
                    : run?.state === 'failed'
                      ? 'fail'
                      : run?.state === 'done'
                        ? 'ok'
                        : 'idle'
              }
            >
              {t.queued
                ? `Queued: ${t.queued.why}`
                : t.busy
                  ? `Working${run?.phase ? `: ${phaseDoing(run.phase).toLowerCase()}` : ''}`
                  : run
                    ? `${run.label ?? 'Ship'} ${run.state}${run.state === 'failed' && run.error ? `: ${run.error}` : ''}${run.costUsd ? ` · $${run.costUsd.toFixed(2)}` : ''}`
                    : 'No run yet'}
            </Fact>
          )}
          {/* the one sign-in it waits for, made here (a <p> can't hold it: beside it, under its words) */}
          {t.queued?.signIn && (
            <div className="pl-[6.625rem]">
              <SignInHere machine={t.queued.signIn.machine} account={t.queued.signIn.account} />
            </div>
          )}
          {t.waitsOn && (
            <Fact k="Stack" tone="wait">
              Ready; submitted once {t.waitsOn} {t.waitsOn.includes(',') ? 'are' : 'is'} too
            </Fact>
          )}
          <Fact k="Linear" tone={t.agentWaiting ? 'wait' : 'idle'}>
            {t.agentWaiting ? 'The agent asked on the ticket' : said ? `${said.by} commented last` : 'No comments'}
          </Fact>
        </Panel>
      )}

      {t.prs.length > 0 && (
        <Panel
          title={t.prs.length > 1 ? 'Its pull requests' : 'Its pull request'}
          aside={
            onStack ? (
              <button onClick={() => onStack(`stack:ticket:${t.id}`)} className={more}>
                Open the stack
                <ArrowRight className="size-3.5" />
              </button>
            ) : undefined
          }
        >
          <ul className="-mx-1.5">
            {t.prs.map((p) => (
              <li key={`${p.repo}#${p.number}`}>
                <button
                  onClick={() => onPr(p)}
                  className="flex w-full items-center gap-2 rounded-ctl px-1.5 py-1 text-left text-small transition-colors hover:bg-hover"
                >
                  <span className="shrink-0 font-mono text-meta text-fg-3">#{p.number}</span>
                  <span className="min-w-0 flex-1 truncate text-fg-1">
                    {p.title ?? `${p.repo.split('/').pop()}#${p.number}`}
                  </span>
                  {!!p.openThreads && (
                    <span className="shrink-0 text-meta text-wait-text">
                      {p.openThreads} thread{p.openThreads === 1 ? '' : 's'}
                    </span>
                  )}
                  <span
                    role="img"
                    aria-label={ciLabel(p)}
                    title={ciLabel(p)}
                    className={`size-2 shrink-0 rounded-full ring-2 ${ciTone(p)}`}
                  />
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {/* what it asks for, all of it, scrolling inside the card where it is long (two lines of it sat over an empty
          column); the Ticket tab has it with its comments */}
      <Panel title="The ticket" fill>
        {t.description.trim() ? (
          <div className="min-h-12 overflow-y-auto text-small leading-relaxed text-fg-2">
            <Md text={t.description} />
          </div>
        ) : (
          <p className="text-small text-fg-3">No description.</p>
        )}
        <button onClick={onOpen} className={`${more} mt-2 shrink-0 self-start`}>
          Open the ticket and its comments
          <ArrowRight className="size-3.5" />
        </button>
      </Panel>
    </div>
  )
}
