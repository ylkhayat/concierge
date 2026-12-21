import { LaneFoldCtx, NextPanel } from '../next/work/Next.tsx'
import { Swap } from '../design/Swap.tsx'
import { pathOf } from '../next/work/path.ts'
import { NextSteps } from '../components/NextSteps.tsx'
import { useDockVerbs } from '../next/dock/verbs.ts'
import { stackVerbs } from '../next/work/stackChat.ts'
import { ActivityFeed } from '../components/ActivityFeed.tsx'
// A stack as one thing: its pull requests in a compact table (bottom first), what waits on you across all of them as
// one answer, the actions that make sense for the whole stack, and the tickets it carries. Nothing is stored for a
// stack: every number here is rolled up from its PRs as they are now, so unstacking or restacking just changes what the
// page shows. A single PR is a stack of one. Each PR keeps its own conversation, one click away.
import {
  ArrowRight,
  ArrowUpRight,
  Check as Tick,
  ChevronRight,
  CircleCheck,
  Compass,
  Inbox,
  GitCompareArrows,
  Layers,
  Pencil,
  RefreshCw,
  Scale,
  Send,
  Ticket,
  TriangleAlert,
  Workflow,
  type LucideIcon,
} from 'lucide-react'
import { Fragment, useContext, useEffect, useState, type ComponentProps } from 'react'
import { askLine, optionsOf } from '../../server/reply.ts'
import { useNext } from '../components/Moves.tsx'
import { sayNow, settle, useMineList } from '../mine.ts'
import type { StackCheck } from '../../server/stackCheck.ts'
import { ArmLabel, useArm } from '../arm.tsx'
import { useAct } from '../act.ts'
import { ActBtn, Btn, Why } from '../design/Btn.tsx'
import type { Say } from '../toast.ts'
import { useBasic } from '../level.ts'
import { api, type Activity, designNow, type PrView, type TicketView, sendKey, useNow } from '../lib.ts'
import { StackLayout } from '../next/work/StackLayout.tsx'
import { StackRows } from '../next/work/parts.tsx'
import { refresh, remember, useApi } from '../query.ts'
import { StatusBadge, statusMeta } from '../components/StatusBadge.tsx'
import { plain } from '../components/StackNav.tsx'
import type { StackView } from '../desk.ts'
import { useStackNext } from './StackNext.tsx'
import { Dock } from './Dock.tsx'
import { StateBadge } from '../design/StateBadge.tsx'
import { Helpers } from './Helpers.tsx'
import { Circuit } from './Circuit.tsx'
import { Composer, Pill, ThreadHeader, ThreadLayout, type Tone } from '../ui/Thread.tsx'
import { Button, IconButton } from '../design/Button.tsx'
import { Badge } from '../design/Badge.tsx'
import { Tip } from '../design/Tip.tsx'
import { Spinner } from '../design/Spinner.tsx'

// what its agent asks you, once it has finished
// the PRs that wait on you, by what they wait for (CI failing is one reason, whatever its sentence says)
const askOf = (p: PrView) =>
  p.job && p.job.state !== 'running' && p.job.state !== 'queued' ? askLine(p.job.next) : undefined
/** The board's lane for the stack: open, the panel with the stack agent's own cards; folded, the one line only (those
 *  cards are not one line). */
function StackLane({ action, ...p }: ComponentProps<typeof NextPanel>) {
  const folded = useContext(LaneFoldCtx)
  return <NextPanel {...p} action={folded ? undefined : action} />
}
const busy = (p: PrView) => p.status === 'preparing' || p.status === 'queued' || p.status === 'posting'
/**
 * Where the stack's parts sit: the chat's layout, or in the new design the PR page's frame (next/work/StackLayout.tsx),
 * given the same parts and its head in that page's terms.
 */
function Frame<Id extends string>({
  nx,
  ...p
}: ComponentProps<typeof ThreadLayout<Id>> & {
  nx?: Pick<
    ComponentProps<typeof StackLayout>,
    'crumb' | 'name' | 'chip' | 'say' | 'meta' | 'more' | 'members' | 'drive' | 'toast'
  > & {
    labels: Partial<Record<string, string>>
    icons: Partial<Record<string, LucideIcon>>
  }
}) {
  if (!nx) return <ThreadLayout {...p} />
  const { labels, icons, ...head } = nx
  return (
    <StackLayout
      {...head}
      subject={p.subject ?? ''}
      rows={p.vitals}
      tabs={p.tabs.map((t) => ({ id: t.id, label: labels[t.id] ?? String(t.label), icon: icons[t.id] }))}
      tab={p.tab}
      onTab={p.onTab}
      pane={p.pane}
      next={p.next}
      box={p.composer}
    >
      {p.children}
    </StackLayout>
  )
}
export function StackPage({
  stack,
  prs,
  waiting,
  onSelect,
  onTicket,
  toast,
}: {
  stack: StackView
  prs: PrView[]
  waiting: (p: PrView) => boolean
  onSelect: (id: string) => void
  onTicket: (id: string) => void
  toast: Say
}) {
  const { members, all, tickets } = stack
  const { card } = useStackNext({ stack: all, prs, toast })
  // the panel opens on what waits on you, when anything does; you move between them, never both at once
  const asks = members.filter((p) => waiting(p) || !!askOf(p)),
    working = members.filter((p) => busy(p) || !!p.stackWorking) // its own run, or a helper of the stack's run on it now
  // no agent has looked at them yet: started bottom first, each after the one below it (it reads what that one found)
  const fresh = members.filter((p) => p.flow.next === 'run' && !p.job && !p.missing.length)
  // the actions a PR's own menu offers for "its stack", here where the stack is: each says how many PRs it reaches
  const enc = encodeURIComponent,
    anchor = members[0]
  type Action = {
    id: string
    label: string
    hint: string
    confirm?: string
    missing: string[]
    counts: { stack?: number }
  }
  const actions = useApi<Action[]>(
    anchor
      ? `/prs/${enc(anchor.id)}/actions?v=${members.map((p) => `${p.status}${p.headSha.slice(0, 5)}`).join('')}`
      : undefined,
    { placeholderData: (prev) => prev },
  )
  const offered = (actions.data ?? []).filter(
    (a) =>
      (a.counts.stack ?? 0) > 0 &&
      !a.missing.length && // only the ones whose count is exact: whether a check failed isn't known here, and the terminal one needs your own machine
      !['cancel', 'crit-stop', 'explain', 'rerun', 'rerun-ci', 'fix-ci', 'review-stack'].includes(a.id),
  )
  const { armed, arm } = useArm()
  const act = (a: Action) => {
    const go = () =>
      api(`/prs/${enc(anchor.id)}/actions`, { action: a.id, scope: 'stack' }).then(
        (r: { label: string; count: number }) => toast(`${r.label}: ${r.count} PR${r.count === 1 ? '' : 's'}`),
        (e: Error) => toast(e.message, 'error'),
      )
    return a.confirm ? arm(a.id, go) : go()
  }
  const add = members.reduce((n, p) => n + p.additions, 0),
    del = members.reduce((n, p) => n + p.deletions, 0)
  const [tabPicked, setTab] = useState<'answer' | 'flow' | 'check' | 'tickets' | 'prs'>()
  // the pipeline's circuit by default: where each PR stands and what lands next; what waits on you comes first when anything does
  const basic = useBasic()
  const tabAsked = tabPicked === 'answer' && !card ? 'flow' : (tabPicked ?? (card ? 'answer' : 'flow'))
  // (Basic has no Circuit or Agreement: it opens on what waits, else on the tickets)
  const tab = basic && (tabAsked === 'flow' || tabAsked === 'check') ? (card ? 'answer' : 'tickets') : tabAsked
  // the stack's own chat: one message, sent to each PR's agent in its own conversation (each told it is one of several).
  // What was said and what came back is read from the PRs themselves, so there is nothing to keep for the stack
  const [words, setWords] = useState('')
  const [skip] = useState<string[]>([]) // the PRs left out of the next message
  const to = members.filter((p) => !skip.includes(p.id))
  // one agent for the whole stack (drive-stack): your words, the check's issues and every PR's open work in one run
  const drivePath = anchor ? `/stacks/drive?pr=${enc(anchor.id)}` : undefined
  const onGitHub = useApi<{ url: string | null }>(
    all.length > 1 ? `/stacks/github?repo=${enc(all[0].repo)}&prs=${all.map((p) => p.number).join(',')}` : undefined,
    { staleTime: 300_000 },
  ).data
  const driven = useApi<{
    run: { id: string; state: string; summary?: string; costUsd?: number; helpers?: boolean; at?: string } | null
  }>(drivePath, { refetchInterval: 60_000 }) // its run's changes refresh it at once (query.ts staleNow)
  const driveRun = driven.data?.run,
    driving = driveRun?.state === 'running' || driveRun?.state === 'queued'
  // words for the stack's agent: where they went is said (it differs: queued, taken in mid-run, a new run); a refusal
  // is the caller's to show, on the button it came from (driveTo) or as a toast (drive, from the box)
  const driveTo = (text = '') =>
    api('/stacks/drive', { pr: anchor?.id, text, push: true }).then((r: { sent?: string; busy?: string[] }) => {
      toast(
        r.sent === 'queued'
          ? 'Sent: the stack agent reads it as it starts'
          : r.sent
            ? `Sent to the running stack agent: it takes it in after its current step${r.busy?.length ? ` (it leaves ${r.busy.join(', ')} to their own agents)` : ''}`
            : 'One agent resolves the whole stack now, bottom first',
      )
      if (drivePath) refresh(drivePath)
    })
  const driveEnd = driveRun?.summary?.match(/STACK (done|needs you:.*)$/m)?.[1]
  // the stack agent's one question: answered here with a tap (its choices) or in the composer, which starts the next run
  const asked = !driving && driveEnd?.startsWith('needs you:') ? driveEnd.slice('needs you:'.length).trim() : undefined
  // "publish the fixes" isn't a question: Publish is the button below, so the usual step card shows instead
  const stackAsk = asked && !(/\bpublish/i.test(asked) && !optionsOf(asked).length) ? asked : undefined
  const stackOpts = stackAsk ? optionsOf(stackAsk) : []
  // a step that broke on a PR (linking the stack on GitHub, say): nothing retries it by itself
  const failed = members.filter((p) => p.flow.state === 'tool-failed')
  // conflicts between PRs (the Agreement check): only then is one agent for the whole stack worth starting
  const checkPath = anchor ? `/prs/${enc(anchor.id)}/stack-check` : undefined
  const checkSig = members.map((p) => `${p.headSha.slice(0, 5)}${p.job?.endedAt ?? ''}`).join('')
  const failGroups = [
    ...failed
      .reduce((g, p) => g.set(p.flow.why, [...(g.get(p.flow.why) ?? []), p]), new Map<string, PrView[]>())
      .entries(),
  ]
  // Drive: every PR of yours goes on to ready-to-publish by itself on the server (index.ts driveTick), each on its own side
  // branch, none waiting for another; one still running gets its next step as it ends. Publish lands the ready ones from the
  // bottom up and posts their replies
  const mineHere = members.filter((p) => p.mine)
  // the server's pipeline (server/pipeline.ts) says where each PR stands and what the stack may do next: the page only
  // shows it, so the two can never disagree. The count is only the PRs pushed toward ready that still have a way to go
  const plan = members.find((p) => p.plan)?.plan
  // with no plan yet, the same counts read from the PRs the header and the table list, so the card never says "nothing"
  // while the table shows work
  const mineYours = mineHere.filter((p) => waiting(p) || !!askOf(p)).length,
    mineBusy = mineHere.filter((p) => busy(p) || !!p.stackWorking).length
  const tally = plan?.counts ?? { busy: mineBusy, ready: 0, yours: mineYours, todo: 0, done: 0 }
  const goal = plan?.goal ?? mineYours + mineBusy
  // who hasn't approved, on the PRs Publish takes: asked to review again once their fixes land (ticked here)
  // the switch flips with the click and goes back if the server refuses (settle.ts `pending`, PrList's overrides)
  // ponytail: the override is dropped when the list's value changes; an answer that says yes and changes nothing would keep it until the page is left
  const listReq = members.some((p) => p.rerequestOn)
  const [reqSaid, setReqSaid] = useState<boolean>()
  useEffect(() => setReqSaid(undefined), [listReq])
  const reqOn = reqSaid ?? listReq
  const req = useAct(
    (on: boolean) => {
      setReqSaid(on)
      return api('/stacks/rerequest', { pr: anchor.id, on })
    },
    { onError: () => setReqSaid(undefined) },
  )
  const setReq = (on: boolean) => void req.run(on)
  // what Publish takes: the plan's land, from the bottom up to the highest PR that is ready or has fixes waiting
  const readyN = plan?.land?.fixes ?? 0
  const landIds = plan?.land?.ids ?? []
  const askers = [...new Set(members.filter((p) => landIds.includes(p.id)).flatMap((p) => p.reviewers ?? []))]
  // the PRs only you can move on, each with where to answer it
  // what runs in the stack now, said above every side tab: is it safe to click, or is another PR still being worked
  const work = [
    ...(driving ? ['the stack agent'] : []),
    ...members.flatMap((p) => [
      ...(p.job && (p.job.state === 'running' || p.job.state === 'queued')
        ? [`#${p.number} ${p.job.kind}${p.job.state === 'queued' ? ' (queued)' : ''}`]
        : []),
      ...(p.op?.state === 'running' ? [`#${p.number} ${p.op.label.toLowerCase()}`] : []),
    ]),
  ]
  const wipBar = (
    <div
      className={`flex shrink-0 items-center gap-2 border-b border-line px-3.5 py-1.5 text-meta ${work.length ? 'text-run-text' : 'text-fg-3'}`}
      title={work.join('\n') || undefined}
    >
      {work.length ? <Spinner size="xs" /> : <Tick className="size-3 shrink-0 text-ok-text" />}
      <span className="min-w-0 truncate">
        {work.length ? `Working: ${work.join(', ')}. What it touches may still change` : 'Nothing running: safe to act'}
      </span>
    </div>
  )
  const publishing = useAct(
    (): Promise<{ landing: number[]; posting: number[] }> => api('/stacks/publish', { pr: anchor.id }),
    {
      onDone: (r) =>
        toast(
          `Landing ${r.landing.length} PR${r.landing.length === 1 ? '' : 's'}, then posting the replies of ${r.posting.map((n) => `#${n}`).join(', ')}`,
        ),
    },
  )
  // a Publish landing now (one push for the PRs it took): say so, or the page looks like nothing happened
  const landingNow = members.filter((p) => p.lane === 'landing')
  // someone else's stack: what's next is reviewing what no agent has read yet, then a verdict on each the review finished.
  // The findings pick it (as on the PR, PrDetail Findings): nothing blocking is an approve, done here in one go; a blocking
  // finding is your call, on its PR
  const decide = mineHere.length ? [] : members.filter((p) => p.flow.next === 'post')
  const answers = mineHere.length ? [] : members.filter((p) => p.flow.next === 'answer')
  const verdictOf = (p: PrView) => ((p.crit?.blocking ?? 0) > 0 ? 'COMMENT' : 'APPROVE') as 'COMMENT' | 'APPROVE'
  const toApprove = decide.filter((p) => verdictOf(p) === 'APPROVE'),
    toComment = decide.filter((p) => verdictOf(p) === 'COMMENT')
  const reviewing = useAct(() => api('/review/run', { stacks: [fresh.map((p) => p.id)] }))
  // a verdict to GitHub for each: what couldn't start is the reason shown on the button (the rest went)
  const accept = (ps: PrView[]) =>
    Promise.allSettled(ps.map((p) => api(`/prs/${enc(p.id)}/submit`, { event: verdictOf(p) }))).then((rs) => {
      const bad = rs.filter((r) => r.status === 'rejected')
      if (bad.length)
        throw new Error(
          ps.length === 1
            ? ((bad[0] as PromiseRejectedResult).reason?.message ?? "It couldn't start")
            : `${ps.length - bad.length} going to GitHub; ${bad.length} couldn't start`,
        )
    })
  const accepting = useAct(() => accept(decide))
  // a land that just went through: said for a while, or Publish only vanishes and the page looks like nothing happened
  // ponytail: the 15 minutes are checked on render, so the line leaves at the next update after that
  const landed = landingNow.length
    ? undefined
    : members
        .map((p) => p.op)
        .find(
          (o) =>
            (o?.action === 'publish' || o?.action === 'smart-rebase') &&
            o.state === 'done' &&
            o.result?.startsWith('landed') &&
            o.endedAt &&
            Date.now() - Date.parse(o.endedAt) < 15 * 60_000,
        )
  // a Publish that failed: said on the card (it fails in the background, after the click), until the next one starts
  const pubFailed = landingNow.length
    ? undefined
    : members
        .map((p) => p.op)
        .find(
          (o) =>
            (o?.action === 'publish' || o?.action === 'smart-rebase') &&
            o.state === 'failed' &&
            Date.now() - Date.parse(o.endedAt ?? o.at) < 60 * 60_000,
        )
  const step = {
    why: landingNow.length
      ? `Landing ${landingNow.length} PR${landingNow.length === 1 ? '' : 's'}`
      : goal
        ? `${goal} of your ${mineHere.length} PRs have work left: ${[tally.busy && `${tally.busy} working`, tally.yours && `${tally.yours} wait on you`, tally.ready && `${tally.ready} ready to publish`, tally.todo && `${tally.todo} not started`].filter(Boolean).join(', ')}.`
        : 'Nothing left to do on your PRs here.',
  }
  // one primary button: Publish when something is ready. Nothing starts by itself: the card above offers the moves
  const spinning = tally.busy > 0
  const stepBtn = mineHere.length > 0 && (
    <span className="inline-flex flex-wrap items-center gap-2">
      {readyN > 0 && !landingNow.length && (
        <Btn
          variant="primary"
          size="sm"
          className="shrink-0"
          icon={Send}
          act={publishing}
          armed={armed === 'publish'}
          onClick={() => arm('publish', () => void publishing.run())}
          tip={`Land the fixes and restack the ${readyN} PR${readyN === 1 ? '' : 's'}, then post their replies`}
        >
          {armed === 'publish' ? (
            <ArmLabel>{`Confirm: smart publish ${readyN}`}</ArmLabel>
          ) : (
            <>Smart publish · {readyN}</>
          )}
        </Btn>
      )}
    </span>
  )
  const toggle = (on: boolean, set: (v: boolean) => void, label: string, title: string) => (
    <Button
      variant="bare"
      type="button"
      role="switch"
      data-act="switch"
      aria-checked={on}
      onClick={() => void set(!on)}
      tip={title}
      className={`inline-flex items-center gap-1 transition-colors ${on ? 'text-ok-text' : 'text-fg-3 hover:text-fg-1'}`}
    >
      <span
        className={`flex size-3 items-center justify-center rounded ${on ? 'bg-ok text-white' : 'ring-1 ring-line-strong'}`}
      >
        {on && <Tick className="size-2" strokeWidth={3} />}
      </span>
      {label}
    </Button>
  )
  const stepOpts = mineHere.length > 0 && (
    <div className="flex flex-wrap items-center gap-3 text-meta">
      <span className="text-fg-4">When publishing</span>
      {toggle(
        reqOn,
        setReq,
        `ask ${askers.length ? `${askers.length} reviewer${askers.length === 1 ? '' : 's'}` : 'reviewers'} again`,
        askers.length
          ? `Once the fixes land, ask ${askers.join(', ')} to review again`
          : "Once the fixes land, ask who hasn't approved to review again",
      )}
      <Why>{req.error}</Why>
    </div>
  )
  const [more, setMore] = useState(false)
  // your words to the stack show the moment you send them (mine.ts), tagged with the run there was then: they stay
  // until the stack agent's next run has them, and come back into the box if the send fails, with why under it
  const thread = `stack:${anchor?.id ?? ''}`,
    justSent = useMineList(thread)
  const saying = useAct(async (said: string) => {
    const id = sayNow(thread, said, { tag: driveRun?.id ?? '' })
    setWords('')
    try {
      await driveTo(said)
      settle(thread, id, true, Infinity)
    } catch (e) {
      settle(thread, id, false)
      setWords(said)
      throw e
    }
  })
  const say = () => {
    if (words.trim() && to.length) void saying.run(words.trim())
  }
  // the stack agent's next moves: the same read and the same card as a PR's or a ticket's
  // every PR's next moves read together into one offer (server/stackOffer.ts): one card, one Go, as on a single PR
  const stackNext = useNext(anchor ? `/stacks/${encodeURIComponent(anchor.id)}/next` : undefined)
  const MARK = '\n\n(To the whole stack'
  const talks = new Map<string, { words: string; at: string; to: PrView[] }>()
  for (const p of members) {
    const said = p.job?.said
    if (!said?.includes(MARK)) continue
    const w = said.slice(0, said.indexOf(MARK)),
      t = talks.get(w) ?? { words: w, at: p.job!.queuedAt, to: [] }
    talks.set(w, { ...t, at: t.at < p.job!.queuedAt ? t.at : p.job!.queuedAt, to: [...t.to, p] })
  }
  const chat = [...talks.values()].sort((a, b) => a.at.localeCompare(b.at))
  const fact = (n: number, label: string, tone: Tone) => (
    <Pill tone={n ? tone : 'quiet'}>
      <span className="mr-1 font-semibold tabular-nums">{n}</span>
      {label}
    </Pill>
  )
  const cell = 'whitespace-nowrap px-2 py-1.5 text-right tabular-nums'
  const nx = designNow() === 'next'
  // the new design: the stack is what the box talks to (its chip, its verbs in the slash list); its words go to its agent
  const said = stackVerbs(stack.key, members, tickets)
  useDockVerbs(nx && members.length > 0 ? said : undefined)
  // (the new design's foot is the box's frame already)
  const Box = nx ? Fragment : Composer

  const ownNode = (() => {
    const own = stackAsk ? (
      <div className="card px-3.5 py-2.5 text-small">
        <p className="text-fg-1">
          <span className="mr-1.5 inline-block size-1.5 rounded-full bg-wait align-middle" />
          The stack agent asks: {stackAsk}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {stackOpts.map((o, i) => (
            <ActBtn
              key={o}
              variant="outline"
              size="sm"
              run={() => driveTo(`Your question: ${stackAsk}\nMy answer: (${String.fromCharCode(97 + i)}) ${o}`)}
              className="max-w-full truncate text-left"
              title={o}
            >
              ({String.fromCharCode(97 + i)}) {o}
            </ActBtn>
          ))}
          <span className="text-meta text-fg-3">
            {stackOpts.length ? 'or answer below' : 'Answer below: the next run starts with it'}
          </span>
          {stepBtn && <span className="ml-auto">{stepBtn}</span>}
        </div>
      </div>
    ) : // something to land (or landing, or a land that failed): the step card, with Publish, even while a PR waits on you
    // (it lists those too). Before, the "waits on you" panel hid Publish whenever one PR asked anything
    !mineHere.length && (fresh.length > 0 || decide.length > 0 || answers.length > 0) ? (
      <div className="card space-y-2 px-3.5 py-2.5 text-small">
        {decide.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="size-1.5 shrink-0 rounded-full bg-ok" />
            <span className="min-w-48 flex-1 text-fg-1">
              {decide.length} reviewed:{' '}
              {[
                toApprove.length && `${toApprove.length} to approve`,
                toComment.length && `${toComment.length} with blocking findings to post`,
              ]
                .filter(Boolean)
                .join(', ')}
              . Each row below says which; Edit opens its PR.
            </span>
            <Btn
              variant="primary"
              size="sm"
              className="shrink-0"
              icon={Tick}
              act={accepting}
              armed={armed === 'accept'}
              onClick={() => arm('accept', () => void accepting.run())}
              tip="Each PR's suggested verdict goes to GitHub: an approve (non-blocking findings as comments), or the findings as comments where one blocks"
            >
              {armed === 'accept' ? (
                <ArmLabel>{`Confirm: accept ${decide.length}`}</ArmLabel>
              ) : (
                <>Accept all {decide.length}</>
              )}
            </Btn>
          </div>
        )}
        {answers.map((p) => (
          <Button
            key={p.id}
            variant="ghost"
            onClick={() => onSelect(p.id)}
            tip={askOf(p) ?? p.flow.why}
            className="!flex w-full !justify-start !gap-2 p-0 text-left text-small font-normal"
          >
            <span className="size-1.5 shrink-0 rounded-full bg-wait" />
            <span className="min-w-0 flex-1 truncate text-fg-2">
              #{p.number}: the agent asks you: {askOf(p) ?? p.flow.why}
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 font-medium text-accent-text">
              Answer
              <ArrowRight className="size-3.5" />
            </span>
          </Button>
        ))}
        {fresh.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="size-1.5 shrink-0 rounded-full bg-wait" />
            <span className="min-w-48 flex-1 text-fg-1">
              {fresh.length} not reviewed yet: #{fresh[0].number}
              {fresh.length > 1 ? `–#${fresh.at(-1)!.number}` : ''}
            </span>
            <Btn
              variant={decide.length ? 'outline' : 'primary'}
              size="sm"
              className="shrink-0"
              icon={ArrowRight}
              act={reviewing}
            >
              Review {fresh.length === 1 ? 'it' : `the ${fresh.length}`}
            </Btn>
          </div>
        )}
      </div>
    ) : card && !readyN && !landingNow.length && !pubFailed ? undefined : asks.length === 1 &&
      !readyN &&
      !landingNow.length &&
      !pubFailed ? (
      <Button
        variant="bare"
        onClick={() => onSelect(asks[0].id)}
        className="card flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-small transition-colors hover:bg-hover"
      >
        <span className="size-1.5 shrink-0 rounded-full bg-wait" />
        <span className="min-w-0 flex-1 truncate text-fg-1">
          Only #{asks[0].number} waits on you: {askOf(asks[0]) ?? asks[0].flow.why}
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 font-medium text-accent-text">
          Open
          <ArrowRight className="size-3.5" />
        </span>
      </Button>
    ) : // nothing asks, nothing runs: say what's left, so a finished run never leaves you with a quiet page
    mineHere.length > 0 || failed.length > 0 ? (
      <div className="card max-h-[40vh] space-y-2 overflow-y-auto px-3.5 py-2.5 text-small">
        {landingNow.length > 0 && <Landing prs={landingNow} />}
        {mineHere.length > 0 && !landingNow.length && (
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`size-1.5 shrink-0 rounded-full ${landingNow.length || spinning ? 'bg-run animate-pulse' : goal ? 'bg-wait' : 'bg-ok'}`}
            />
            <span className="min-w-48 flex-1 text-fg-1">{step.why}</span>
            {/* the last Publish, as a badge: what it landed or why it failed shows on hover, never as lines of its own */}
            {pubFailed ? (
              <StateBadge
                tone="fail"
                label="publish failed"
                title="Publish failed"
                at={
                  pubFailed.endedAt &&
                  new Date(pubFailed.endedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                }
                detail={pubFailed.result ?? pubFailed.last ?? 'It stopped without saying why'}
                hint="Nothing was pushed. Publish again once this is put right."
              />
            ) : (
              landed && (
                <StateBadge
                  tone="ok"
                  label="published"
                  title="Published"
                  at={new Date(landed.endedAt!).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  detail={landed.result ?? ''}
                />
              )
            )}
            {stepBtn}
          </div>
        )}
        {mineHere.length > 0 && !landingNow.length && <div className="pl-3.5">{stepOpts}</div>}
        {offered.some((a) => a.id !== 'smart-rebase') && (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant="bare"
              onClick={() => setMore(!more)}
              aria-expanded={more}
              className="text-meta text-fg-3 hover:text-fg-1"
            >
              {more ? 'Less' : `More actions (${offered.filter((a) => a.id !== 'smart-rebase').length})`}
            </Button>
            {more &&
              offered
                .filter((a) => a.id !== 'smart-rebase')
                .map((a) => (
                  <Button
                    key={a.id}
                    variant="ghost"
                    size="sm"
                    armed={armed === a.id}
                    onClick={() => act(a)}
                    tip={a.confirm ? a.confirm.replace('{n}', `${a.counts.stack} PRs`) : a.hint}
                  >
                    {armed === a.id ? (
                      <ArmLabel>{`Confirm: ${a.label.toLowerCase()}`}</ArmLabel>
                    ) : (
                      <>
                        {a.label}
                        <span className="ml-1 tabular-nums text-fg-3">{a.counts.stack}</span>
                      </>
                    )}
                  </Button>
                ))}
          </div>
        )}
        {/* one line per failure, not per PR: a land that failed once fails on every PR it held */}
        {failGroups.map(([why, ps]) => (
          <Button
            variant="bare"
            key={why}
            onClick={() => onSelect(ps[0].id)}
            tip={ps.map((p) => `#${p.number}`).join(', ')}
            className="flex w-full items-center gap-2 text-left hover:text-fg-1"
          >
            <TriangleAlert className="size-3.5 shrink-0 text-fail-text" />
            <span className="min-w-0 flex-1 truncate text-fg-2">
              {ps.length > 1 ? `#${ps[0].number}–#${ps.at(-1)!.number} (${ps.length})` : `#${ps[0].number}`}: {why}
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 font-medium text-accent-text">
              Open
              <ArrowRight className="size-3.5" />
            </span>
          </Button>
        ))}
      </div>
    ) : undefined
    return own && <div className="[&_.card]:bg-transparent [&_.card]:px-0 [&_.card]:shadow-none">{own}</div>
  })()
  const stops = pathOf({
    pr: {
      questions: asks.length,
      ci: members.some((p) => p.ci?.state === 'failure')
        ? 'failure'
        : members.some((p) => p.ci?.state === 'pending')
          ? 'pending'
          : members.length && members.every((p) => p.ci?.state === 'success')
            ? 'success'
            : undefined,
      unpublished: members.some((p) => !!p.fixWaiting) || undefined,
      approved: members.length ? members.every((p) => p.reviewDecision === 'APPROVED') : undefined,
      merged: false,
    },
  })
  return (
    // the chat's own layout, so a stack reads like a PR: its header, the PRs where the conversation is, what waits on
    // you docked under them, and a panel beside. The page itself never scrolls: each part scrolls inside its place
    <Frame
      nx={
        nx
          ? {
              crumb: {
                href: onGitHub?.url ?? members[0]?.url ?? '',
                tip: 'Open on GitHub',
                // (a stack of several is named in the title; its crumb is where it lives)
                text:
                  all.length > 1
                    ? ((members[0]?.repo ?? tickets[0]?.repo)?.split('/')[1] ?? '')
                    : `${
                        all.length === 0
                          ? `${tickets.length} ticket${tickets.length === 1 ? '' : 's'}, no PR yet`
                          : 'Stack of one'
                      } · ${(members[0]?.repo ?? tickets[0]?.repo)?.split('/')[1] ?? ''}`,
              },
              members,
              drive: driveRun ? { id: driveRun.id, live: driving, since: driveRun.at } : undefined,
              toast,
              icons: { prs: Layers, answer: Inbox, flow: Workflow, check: Scale, tickets: Ticket },
              name:
                all.length > 1
                  ? `Stack of ${all.length}`
                  : plain(all[0]?.title ?? members[0]?.title ?? stack.title ?? ''),
              chip: asks.length
                ? { tone: 'wait', label: 'Your move' }
                : working.length
                  ? { tone: 'run', label: 'Working' }
                  : { tone: 'idle', label: 'Nothing waits' },
              say: {
                lead: asks.length
                  ? `${asks.length} wait${asks.length === 1 ? 's' : ''} on you`
                  : working.length
                    ? `${working.length} agent${working.length === 1 ? '' : 's'} working`
                    : 'Nothing waits on you',
                rest: [
                  asks.length && working.length ? `${working.length} working` : '',
                  fresh.length ? `${fresh.length} not started` : '',
                ]
                  .filter(Boolean)
                  .join(' · '),
              },
              meta: (
                <span className="text-meta tabular-nums text-fg-3">
                  <span className="text-ok-text">+{add}</span> <span className="text-fail-text">−{del}</span>
                </span>
              ),
              more: onGitHub?.url
                ? [
                    {
                      id: 'github',
                      label: 'This stack on GitHub',
                      icon: ArrowUpRight,
                      onSelect: () => void window.open(onGitHub.url!, '_blank', 'noreferrer'),
                    },
                  ]
                : [],
              labels: {
                answer: `Waits on you ${asks.length}`,
                tickets: tickets.length ? `Tickets ${tickets.length}` : 'Tickets',
              },
            }
          : undefined
      }
      subject={stack.key}
      tab={tab}
      onTab={setTab}
      header={
        <ThreadHeader
          title={plain(all[0]?.title ?? members[0]?.title ?? stack.title ?? '')}
          crumb={
            <>
              <Layers className="size-3.5 text-accent-text" />
              <span className="font-medium text-accent-text">
                {all.length === 0
                  ? `Stack · ${tickets.length} ticket${tickets.length === 1 ? '' : 's'}, no pull request yet`
                  : all.length === 1
                    ? 'A stack of one'
                    : `Stack · ${all.length} pull requests`}
              </span>
              <span className="font-mono">{(members[0]?.repo ?? tickets[0]?.repo)?.split('/')[1]}</span>
            </>
          }
          status={
            <>
              {fact(asks.length, 'waiting on you', 'wait')}
              {fact(working.length, working.length === 1 ? 'agent working' : 'agents working', 'run')}
              {fact(fresh.length, 'not started', 'quiet')}
              <span className="text-meta tabular-nums text-fg-3">
                <span className="text-ok-text">+{add}</span> <span className="text-fail-text">−{del}</span>
              </span>
            </>
          }
          actions={
            onGitHub?.url && (
              <Tip text="This stack on GitHub">
                <a
                  href={onGitHub.url}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-ghost btn-sm inline-flex shrink-0 items-center gap-1 whitespace-nowrap"
                >
                  GitHub
                  <ArrowUpRight className="size-3.5" />
                </a>
              </Tip>
            )
          }
        />
      }
      next={
        anchor &&
        (nx ? (
          <StackLane
            stops={stops}
            next={stackNext}
            replyUrl={`/stacks/${encodeURIComponent(anchor.id)}/reply`}
            idle={asks.length ? `Waits on you: ${asks.map((p) => `#${p.number}`).join(', ')}` : undefined}
            action={ownNode}
          />
        ) : (
          <Dock
            next={stackNext}
            fallback={
              asks.length
                ? {
                    who: 'you',
                    state: 'waiting',
                    line: `Waits on you: ${asks.map((p) => `#${p.number}`).join(', ')}`,
                    tone: 'wait',
                  }
                : working.length
                  ? {
                      who: 'agent',
                      state: 'working',
                      line: `${working.length === 1 ? 'An agent is' : `${working.length} agents are`} working`,
                      tone: 'run',
                    }
                  : { who: 'nobody', state: 'done', line: 'Nothing waits on you here', tone: 'idle' }
            }
            replyUrl={`/stacks/${encodeURIComponent(anchor.id)}/reply`}
            own={ownNode}
          />
        ))
      }
      vitals={
        <div className="max-h-72 overflow-auto">
          {all.length === 0 && (
            <ul className="divide-y divide-line">
              {tickets.map((t) => (
                <TicketRow key={t.id} t={t} onOpen={() => onTicket(t.id)} />
              ))}
            </ul>
          )}
          <table className="w-full text-small">
            <tbody className="divide-y divide-line">
              {all.map((s, i) => {
                const p = members.find((m) => m.number === s.number)
                if (!p)
                  return (
                    <tr key={s.number} className="text-fg-4">
                      <td className="w-8 py-1.5 pl-4 tabular-nums">{i + 1}</td>
                      <td className="px-2 py-1.5" colSpan={4}>
                        <span className="font-mono text-meta">#{s.number}</span> {plain(s.title ?? '')}{' '}
                        <span className="text-meta">· not tracked here</span>
                      </td>
                    </tr>
                  )
                const ask = askOf(p),
                  findings = p.crit?.aiComments ?? 0,
                  blocking = p.crit?.blocking ?? 0
                return (
                  <tr
                    key={p.id}
                    onClick={() => onSelect(p.id)}
                    title={`${p.title}\n${ask ? `Asks: ${ask}` : p.flow.why}`}
                    className="cursor-pointer transition-colors hover:bg-hover"
                  >
                    <td className="w-8 py-1.5 pl-4 align-top tabular-nums text-fg-4">{i + 1}</td>
                    <td
                      className="max-w-0 px-2 py-1.5"
                      style={{ paddingLeft: 8 + Math.min(s.depth, 3) * 14 }}
                      title={s.depth ? `Built on #${p.below ?? '?'}` : 'On the base branch'}
                    >
                      <Button
                        variant="bare"
                        onClick={(e) => {
                          e.stopPropagation()
                          onSelect(p.id)
                        }}
                        className="block w-full truncate text-left"
                      >
                        <span className="font-mono text-meta text-fg-3">#{p.number}</span>{' '}
                        <span className="font-medium text-fg-1">{plain(p.title)}</span>
                      </Button>
                      <span className={`block truncate text-meta ${ask ? 'text-wait-text' : 'text-fg-3'}`}>
                        {ask ? `Asks: ${ask}` : p.flow.why}
                      </span>
                    </td>
                    <td className="w-px whitespace-nowrap px-2 py-1.5 align-top">
                      <StatusBadge status={p.status} mine={p.mine} />
                    </td>
                    <td
                      className={`${cell} w-px align-top text-meta`}
                      title="Findings from the review · reviewers' threads open"
                    >
                      {findings ? (
                        <span className={blocking ? 'text-fail-text' : 'text-fg-2'}>
                          {findings} found{blocking ? `, ${blocking} blocking` : ''}
                        </span>
                      ) : null}
                      {findings && p.unresolved ? <span className="text-fg-4"> · </span> : null}
                      {p.unresolved ? (
                        <span className={p.awaiting ? 'text-wait-text' : 'text-fg-2'}>
                          {p.awaiting ? `${p.awaiting} waiting on you` : `${p.unresolved} open threads`}
                        </span>
                      ) : null}
                    </td>
                    <td
                      className="w-px whitespace-nowrap px-2 py-1 align-top text-meta"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {!p.mine && p.flow.next === 'post' ? (
                        <span className="inline-flex items-center gap-1">
                          {/* it posts to GitHub: asked twice, as "Accept all" is (one click on a row used to send a verdict) */}
                          <ActBtn
                            variant="outline"
                            size="sm"
                            run={() => accept([p])}
                            confirm={{
                              armed: armed === `accept:${p.id}`,
                              arm: (go) => arm(`accept:${p.id}`, go),
                              label: verdictOf(p) === 'APPROVE' ? 'Confirm: approve' : 'Confirm: comment',
                            }}
                            tip={
                              verdictOf(p) === 'APPROVE'
                                ? 'Approve on GitHub; non-blocking findings go up as comments'
                                : 'Post the findings as comments: one blocks'
                            }
                          >
                            {verdictOf(p) === 'APPROVE' ? 'Approve' : 'Comment'}
                          </ActBtn>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onSelect(p.id)}
                            tip="Open it: change the verdict, drop findings or add a note before it posts"
                          >
                            Edit
                          </Button>
                        </span>
                      ) : !p.mine && fresh.includes(p) ? (
                        <ActBtn variant="ghost" size="sm" run={() => api(`/prs/${enc(p.id)}/run`, {})}>
                          Review
                        </ActBtn>
                      ) : // yours and waiting on you: what moves it on, right on the row
                      p.mine && p.lane === 'yours' ? (
                        <span className="inline-flex items-center gap-1">
                          {(p.flow.next === 'read' || p.flow.also.includes('read')) && (
                            <ActBtn
                              variant="ghost"
                              size="sm"
                              run={() => api(`/prs/${enc(p.id)}/read`, {})}
                              tip="None of it needs an answer: it stops waiting on you, without a run"
                            >
                              Nothing to answer
                            </ActBtn>
                          )}
                          {p.flow.next === 'answer' ? (
                            <Button variant="outline" size="sm" onClick={() => onSelect(p.id)} tip={ask ?? p.flow.why}>
                              Answer
                            </Button>
                          ) : (
                            !driving && (
                              <ActBtn
                                variant="outline"
                                size="sm"
                                run={() =>
                                  driveTo(
                                    `Work #${p.number} (${p.head}) to ready: ${ask ?? p.flow.why} Read its open comments and threads, fix what needs fixing, and draft a reply for each.`,
                                  )
                                }
                                tip="The stack's agent reads its threads, fixes what needs fixing and drafts the replies"
                              >
                                Fix it
                              </ActBtn>
                            )
                          )}
                        </span>
                      ) : null}
                    </td>
                    <td className={`${cell} w-px pr-4 align-top text-meta`}>
                      <span className="text-ok-text">+{p.additions}</span>{' '}
                      <span className="text-fail-text">−{p.deletions}</span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      }
      composer={
        members.length > 0 &&
        (nx ? (
          // the new design: the one chat box, the same as a PR's and a ticket's (its mode chip, where it goes, Send inside the box)
          <NextSteps
            thread={thread}
            replyUrl="/stacks/drive"
            shipTo={driveTo}
            sendsTo="The stack’s agent"
            stepper
            toast={toast}
            placeholder={said.placeholder}
          />
        ) : (
          <Box>
            {/* the stack agent's next moves, the same live panel as a PR's or a ticket's: Go runs them */}
            <div className="flex items-end gap-2">
              <textarea
                value={words}
                onChange={(e) => setWords(e.target.value)}
                rows={2}
                onKeyDown={(e) => {
                  if (sendKey(e)) {
                    e.preventDefault()
                    say()
                  }
                }}
                placeholder="Tell the stack: one agent works it through, bottom first…"
                aria-label="A message to the whole stack"
                className="max-h-40 min-h-[52px] flex-1 resize-none rounded-ctl bg-surface-1 px-3 py-2 text-body outline-none ring-1 ring-line placeholder:text-fg-4 focus:ring-accent/50"
              />
              <Btn
                variant="primary"
                icon={Send}
                iconClass="size-4"
                act={saying}
                why="none"
                disabled={!words.trim() || !to.length}
                onClick={say}
                tip="Send (Enter)"
              >
                Send
              </Btn>
            </div>
            <Why className="mt-1">{saying.error}</Why>
          </Box>
        ))
      }
      tabs={[
        // (the new design's page is about its pull requests: they are the first tab)
        ...(nx ? [{ id: 'prs' as const, label: 'Pull requests' }] : []),
        ...(card
          ? [
              {
                id: 'answer' as const,
                label: 'Waits on you',
                badge: (
                  <span className="ml-1.5 rounded-full bg-wait/15 px-1.5 text-micro font-semibold tabular-nums text-wait-text">
                    {asks.length}
                  </span>
                ),
              },
            ]
          : []),
        ...(basic
          ? []
          : [
              { id: 'flow' as const, label: 'Circuit', rail: true },
              { id: 'check' as const, label: 'Agreement', rail: true },
            ]),
        {
          id: 'tickets' as const,
          label: 'Tickets',
          badge: tickets.length ? (
            <span className="ml-1.5 rounded-full bg-fill px-1.5 text-micro font-semibold tabular-nums text-fg-2">
              {tickets.length}
            </span>
          ) : undefined,
          rail: true,
        },
      ]}
      pane={
        <div className="flex h-full min-h-0 flex-col">
          {wipBar}
          <div className="min-h-0 flex-1 overflow-auto">
            {tab === 'prs' ? (
              <div className="work-pane work-pane-pad">
                <StackRows
                  items={members.map((p) => {
                    const m = statusMeta(p.status, p.mine)
                    return {
                      id: p.id,
                      kind: 'pr' as const,
                      ref: `#${p.number}`,
                      title: p.title,
                      url: p.url,
                      dot: m.dot,
                      state: m.label,
                      threads: p.mine ? p.unresolved : undefined,
                    }
                  })}
                  onOpen={(i) => onSelect(i.id)}
                />
              </div>
            ) : tab === 'answer' && card ? (
              <div className="flex h-full min-h-0 flex-col p-3.5">{card}</div>
            ) : tab === 'flow' ? (
              <Circuit members={members} base={anchor?.base ?? 'base'} onSelect={onSelect} />
            ) : tab === 'tickets' ? (
              tickets.length ? (
                <ul className="divide-y divide-line">
                  {tickets.map((t) => (
                    <TicketRow key={t.id} t={t} onOpen={() => onTicket(t.id)} />
                  ))}
                </ul>
              ) : (
                <p className="p-4 text-small text-fg-3">No ticket of yours is linked to these pull requests.</p>
              )
            ) : all.length > 1 && anchor ? (
              <Check path={checkPath!} sig={checkSig} members={members} onSelect={onSelect} toast={toast} />
            ) : (
              <p className="p-4 text-small text-fg-3">A stack of one has nothing to compare with.</p>
            )}
          </div>
        </div>
      }
    >
      {/* the stack's conversation: what you told all of it, and where each agent is with that */}
      {chat.map((m) => (
        <div key={m.at + m.words} className="border-t border-line px-4 py-3 text-small">
          <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-card bg-accent-soft/70 px-3 py-1.5 text-fg-1">
            {m.words}
          </p>
          <ul className="mt-2 space-y-1">
            {m.to.map((p) => {
              const j = p.job!,
                going = j.state === 'running' || j.state === 'queued'
              return (
                <li key={p.id}>
                  <Button
                    variant="bare"
                    onClick={() => onSelect(p.id)}
                    className="flex w-full items-baseline gap-2 rounded-ctl px-1.5 py-0.5 text-left transition-colors hover:bg-hover"
                  >
                    <span className="shrink-0 font-mono text-meta text-fg-3">#{p.number}</span>
                    <span
                      className={`min-w-0 flex-1 truncate ${going ? 'text-run-text' : j.state === 'done' ? 'text-fg-2' : 'text-fail-text'}`}
                    >
                      {j.state === 'queued'
                        ? 'Queued'
                        : j.state === 'running'
                          ? 'Working on it…'
                          : j.state === 'done'
                            ? (j.summary ?? 'Done').replace(/\s+/g, ' ').slice(0, 220)
                            : `${j.state}${j.error ? `: ${j.error}` : ''}`}
                    </span>
                  </Button>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      {/* the stack's own run (Resolve the stack): its feed live, here where the stack is */}
      {driveRun && <DriveFeed id={driveRun.id} live={driving} toast={toast} helpers={driveRun.helpers !== false} />}
      {/* shown until the stack agent's next run has it: a run newer than the one there when you sent it */}
      {justSent
        .filter((m) => !talks.has(m.text) && (driveRun?.id ?? '') === m.tag)
        .map((m) => (
          <div key={m.id} className="border-t border-line px-4 py-3 text-small">
            <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-card bg-accent-soft/70 px-3 py-1.5 text-fg-1">
              {m.text}
            </p>
            <p className="mt-1 text-right text-meta text-fg-3">
              One agent works it through the stack, bottom first: its work shows below
            </p>
          </div>
        ))}
    </Frame>
  )
}

function DriveFeed({
  id,
  live,
  toast,
  helpers,
}: {
  id: string
  live: boolean
  toast: (m: string, tone?: 'ok' | 'error') => void
  helpers: boolean
}) {
  // read again as it ends (live → done), so its final answer is there even when the last live update was missed
  const feed = useApi<Activity[]>(`/exec/${id}/activity?end=${live ? 0 : 1}`, {
    refetchInterval: live ? 30_000 : false,
  }) // each new step refreshes it at once; this covers a missed one
  return (
    <div className="border-t border-line px-4 py-3">
      <p className="label mb-2 flex items-center gap-1.5 text-fg-3">
        <Layers className="size-3.5" />
        Resolving the stack{live ? '…' : ''}
      </p>
      <ActivityFeed feed={feed.data ?? []} live={live} toast={toast} />
      {helpers ? (
        <Helpers run={id} live={live} />
      ) : (
        live && (
          <p className="mt-3 text-meta text-fg-3">
            This run is on a provider without helpers (Claude's plan window is full): it works the PRs one after
            another, so there are none to watch. Runs on Claude fan out again.
          </p>
        )
      )}
    </div>
  )
}

function TicketRow({ t, onOpen }: { t: TicketView; onOpen: () => void }) {
  const run = t.run
  const line = t.queued
    ? `Queued: ${t.queued.why}`
    : t.busy
      ? `Agent working${run?.phase ? `: ${run.phase}` : ''}`
      : t.waitsOn
        ? `Ready; submitted once ${t.waitsOn} ${t.waitsOn.includes(',') ? 'are' : 'is'} too`
        : run
          ? `${run.label ?? 'Ship'} ${run.state}`
          : 'No run yet'
  return (
    <li>
      <Button
        variant="bare"
        onClick={onOpen}
        className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-small transition-colors hover:bg-hover"
      >
        <span className="shrink-0 font-mono text-meta text-fg-3">{t.id}</span>
        <span className="min-w-0 flex-1 truncate text-fg-1">{t.title}</span>
        <span
          className={`shrink-0 text-meta ${t.busy ? 'text-run-text' : run?.state === 'failed' || run?.state === 'interrupted' ? 'text-fail-text' : 'text-fg-3'}`}
        >
          {line}
        </span>
        <span className="shrink-0 rounded-full bg-fill px-1.5 text-micro font-medium text-fg-2">{t.state}</span>
      </Button>
    </li>
  )
}

/** Where the stack's PRs disagree with each other: read on demand (each PR was only ever looked at on its own). */
function Check({
  path,
  sig,
  members,
  onSelect,
  toast,
}: {
  path: string
  sig: string
  members: PrView[]
  onSelect: (id: string) => void
  toast: (m: string, tone?: 'ok' | 'error') => void
}) {
  type Dir = { text: string; by: 'check' | 'you'; at: string }
  type Got = { check: (StackCheck & { stale: boolean }) | null; checking?: boolean; direction?: Dir | null }
  const q = useApi<Got>(`${path}?v=${sig}`, { placeholderData: (prev) => prev })
  const [busyNow, setBusy] = useState(false)
  const c = q.data?.check,
    checking = busyNow || !!q.data?.checking
  const run = () => {
    setBusy(true)
    api(path, {})
      .then(
        (r: Got) => remember(`${path}?v=${sig}`, { ...r, direction: r.direction ?? q.data?.direction }),
        (e: Error) => toast(e.message, 'error'),
      )
      .finally(() => setBusy(false))
  }
  const open = (n: number) => {
    const p = members.find((m) => m.number === n)
    if (p) onSelect(p.id)
  }
  // the direction the stack follows: written by the check, yours to change, given to every agent on these PRs
  const dir = q.data?.direction
  const [draft, setDraft] = useState<string>()
  // an inconsistency is fixed by the agents of the PRs it crosses: each is told what was found and the fix, and does its PR's part
  const [fixing, setFixing] = useState<string[]>([])
  const fix = (issues: StackCheck['issues']) => {
    const ids = [...new Set(issues.flatMap((x) => x.prs))]
      .map((n) => members.find((m) => m.number === n)?.id)
      .filter((x): x is string => !!x)
    if (!ids.length) return toast('None of its PRs is tracked here', 'error')
    const text = `The stack's agreement check found ${issues.length === 1 ? 'this' : 'these'} across its pull requests. Fix what belongs to your PR, and say what you changed.\n\n${issues.map((x) => `- ${x.title} (${x.prs.map((n) => `#${n}`).join(', ')}): ${x.why}\n  Fix: ${x.fix}`).join('\n')}`
    setFixing((f) => [...f, ...issues.map((x) => x.title)])
    api('/stacks/drive', { pr: ids[0], text, push: true }).then(
      () => {
        toast('One agent resolves these across the stack now')
        refresh('/stacks/drive')
      },
      (e: Error) => {
        toast(e.message, 'error')
        setFixing((f) => f.filter((t) => !issues.some((x) => x.title === t)))
      },
    )
  }
  const saveDir = () =>
    api(path.replace(/stack-check$/, 'stack-direction'), { text: draft ?? '' }).then(
      (r: { direction: Dir | null }) => {
        remember(`${path}?v=${sig}`, { ...q.data, direction: r.direction } as Got)
        setDraft(undefined)
        toast(r.direction ? 'The stack follows this direction now' : 'Direction dropped')
      },
      (e: Error) => toast(e.message, 'error'),
    )
  const [openIssue, setOpenIssue] = useState<number>()
  const nx = designNow() === 'next'
  const state = !c
    ? { label: 'Not checked yet', cls: 'bg-fill text-fg-3' }
    : c.issues.length
      ? {
          label: `${c.issues.length} disagreement${c.issues.length === 1 ? '' : 's'}`,
          cls: 'bg-wait/15 text-wait-text',
        }
      : { label: 'They agree', cls: 'bg-ok/12 text-ok-text' }
  const tone = !c ? 'idle' : c.issues.length ? 'wait' : 'ok'
  return (
    <section data-stack-check="" className="space-y-3 p-3.5 text-small">
      {/* where the stack stands: one line, the check's state and how fresh it is, and the way to read it again */}
      <div className="flex items-center gap-2">
        <GitCompareArrows className="size-4 shrink-0 text-accent-text" />
        {nx ? (
          <Badge tone={tone}>{state.label}</Badge>
        ) : (
          <span className={`rounded-full px-2 py-0.5 text-meta font-medium ${state.cls}`}>{state.label}</span>
        )}
        {c && (
          <Tip text={c.stale ? 'Read before the last push or run: check again to read what changed' : undefined}>
            <span className="min-w-0 truncate text-meta text-fg-4">
              {c.stale ? 'out of date' : `${c.read.length} of ${members.length} PRs read`}
            </span>
          </Tip>
        )}
        <span className="flex-1" />
        <Button
          variant={c && !c.stale ? 'ghost' : 'outline'}
          size="sm"
          icon={RefreshCw}
          busy={checking}
          busyText="Reading…"
          disabled={members.length < 2}
          onClick={run}
          tip={members.length < 2 ? 'Needs two PRs' : 'Read across what each PR’s agent found and decided'}
          className="shrink-0"
        >
          <Swap on={!c} alt="Check">
            Refresh
          </Swap>
        </Button>
      </div>

      {/* the direction: a callout of its own, since every agent on these PRs holds to it */}
      <div data-callout="" className="rounded-ctl bg-accent-soft/40 px-3 py-2.5 ring-1 ring-accent/20">
        <div className="flex items-center gap-2">
          <Compass className="size-3.5 shrink-0 text-accent-text" />
          <Tip text="Every agent on these PRs is told to hold to it, and the stack’s answer is read against it">
            <h3 className="label text-accent-text">Direction</h3>
          </Tip>
          {dir && <span className="text-micro text-fg-4">{dir.by === 'you' ? 'yours' : 'from the check'}</span>}
          <span className="flex-1" />
          {draft === undefined ? (
            nx ? (
              <IconButton
                size="sm"
                icon={Pencil}
                label={dir ? 'Edit the direction' : 'Write the direction'}
                onClick={() => setDraft(dir?.text ?? '')}
              />
            ) : (
              <Button
                variant="bare"
                icon={Pencil}
                label={dir ? 'Edit the direction' : 'Write the direction'}
                onClick={() => setDraft(dir?.text ?? '')}
                className="rounded-chip p-1 text-fg-3 transition-colors hover:bg-hover hover:text-fg-1"
              />
            )
          ) : (
            <span className="flex gap-1">
              <Button variant="ghost" size="sm" onClick={() => setDraft(undefined)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" onClick={() => void saveDir()}>
                Save
              </Button>
            </span>
          )}
        </div>
        {draft !== undefined ? (
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={5}
            placeholder={'- one rule or decision per line, that every PR of the stack holds to'}
            className="field mt-2 w-full resize-y font-mono text-meta leading-relaxed"
          />
        ) : dir ? (
          <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-fg-1">{dir.text}</p>
        ) : (
          <p className="mt-1.5 text-fg-3">
            None yet. The check writes one from what the PRs show, or write it yourself.
          </p>
        )}
      </div>

      {!c ? (
        <p className="px-0.5 text-fg-3">
          Each PR was reviewed on its own. The check reads what every PR’s agent found and decided, and reports only
          what crosses PRs: one question decided two ways, a change above that a PR below contradicts, the same fix
          twice.
        </p>
      ) : c.issues.length === 0 ? (
        <p className="flex items-start gap-2 px-0.5 text-fg-2">
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-ok-text" />
          <span>Nothing crosses PRs. {c.agrees}</span>
        </p>
      ) : (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 px-0.5">
            <h3 className="label flex-1 text-fg-3">Where they disagree</h3>
            {c.issues.length > 1 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => fix(c.issues)}
                disabled={c.issues.every((x) => fixing.includes(x.title))}
              >
                Have the agents fix all {c.issues.length}
              </Button>
            )}
          </div>
          {/* one row each, folded to its claim; open for why and the fix */}
          {c.issues.map((x, i) => {
            const isOpen = openIssue === i,
              sent = fixing.includes(x.title)
            return (
              <div key={i} data-issue="" className="overflow-hidden rounded-ctl ring-1 ring-line">
                <Button
                  variant="bare"
                  onClick={() => setOpenIssue(isOpen ? undefined : i)}
                  aria-expanded={isOpen}
                  className="flex w-full items-start gap-2 px-3 py-2 text-left transition-colors hover:bg-hover"
                >
                  <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-wait-text" />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium text-fg-1">{x.title}</span>
                    {!isOpen && <span className="mt-0.5 block truncate text-meta text-fg-3">{x.why}</span>}
                  </span>
                  <span className="flex shrink-0 gap-1">
                    {x.prs.map((n) => (
                      <span key={n} className="rounded-full bg-fill px-1.5 font-mono text-micro text-fg-3">
                        #{n}
                      </span>
                    ))}
                  </span>
                  <ChevronRight
                    className={`mt-0.5 size-3.5 shrink-0 text-fg-4 transition-transform ${isOpen ? 'rotate-90' : ''}`}
                  />
                </Button>
                {isOpen && (
                  <div className="space-y-1.5 border-t border-line px-3 py-2.5 pl-8">
                    <p className="leading-relaxed text-fg-2">{x.why}</p>
                    <p className="leading-relaxed text-fg-2">
                      <span className="font-medium text-fg-1">Fix: </span>
                      {x.fix}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <Button variant="primary" size="sm" onClick={() => fix([x])} disabled={sent}>
                        <Swap on={sent} alt="Sent to the agents">
                          Have the agent{x.prs.length === 1 ? '' : 's'} fix it
                        </Swap>
                      </Button>
                      {x.prs.map((n) => (
                        <Button key={n} variant="ghost" size="sm" onClick={() => open(n)}>
                          Open #{n}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
          {c.agrees && <p className="px-0.5 pt-1 text-meta text-fg-3">{c.agrees}</p>}
        </div>
      )}
      {c && c.unread.length > 0 && (
        <p className="px-0.5 text-meta text-fg-4">
          Not checked (nothing to read yet: no run, and no commits found): {c.unread.map((n) => `#${n}`).join(', ')}
        </p>
      )}
    </section>
  )
}

/** A Publish landing now: what it lands, how long it has run, and its last steps at a fixed height (commands as code,
 *  what it says as text), so the card never jumps while it works. */
function Landing({ prs }: { prs: PrView[] }) {
  const now = useNow(1000)
  const op = prs.map((p) => p.op).find((o) => o?.state === 'running')
  const secs = op ? Math.max(0, Math.floor((now - Date.parse(op.at)) / 1000)) : 0
  const steps = op?.steps ?? (op?.last ? [{ text: op.last, at: op.at }] : [])
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Spinner size="sm" className="text-run-text" />
        {/* the land itself, then Concierge posting their drafted replies, a few seconds apart (no agent) */}
        <span className="font-medium text-fg-1">
          {op ? 'Landing' : 'Posting the replies on'} {prs.length} PR{prs.length === 1 ? '' : 's'}
        </span>
        <span className="font-mono text-meta text-fg-3">
          #{prs[0].number}
          {prs.length > 1 && ` → #${prs.at(-1)!.number}`}
        </span>
        <Tip text="Running for">
          <span className="ml-auto font-mono text-meta tabular-nums text-fg-3">
            {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
          </span>
        </Tip>
      </div>
      {/* three rows always: an older step fades, the newest is brightest */}
      <ol className="flex h-17 flex-col justify-end gap-1 pl-5.5">
        {steps.map((x, i) => {
          const tone = i === steps.length - 1 ? 'text-fg-1' : 'text-fg-4'
          return (
            <li key={`${x.at}-${i}`} className="flex h-5 min-w-0 items-center" title={x.text}>
              {'cmd' in x && x.cmd ? (
                <code
                  className={`max-w-full truncate rounded-chip bg-fill px-1.5 font-mono text-micro leading-5 ${tone}`}
                >
                  <span className="select-none text-fg-4">$ </span>
                  {x.text}
                </code>
              ) : (
                <span className={`truncate text-meta ${tone}`}>{x.text}</span>
              )}
            </li>
          )
        })}
      </ol>
      <p className="pl-5.5 text-micro text-fg-4">One push for all of them; the replies post after it.</p>
    </div>
  )
}
