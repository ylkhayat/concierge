// A whole stack's page: a PR's page (WorkLayout), only of several pull requests. The same Activity and
// Board and the same agent pointer on the board, read for the stack as a whole: one feed across its PRs and its agent,
// one map of the stack's cards with every PR's open threads and red checks.
// What only a stack has (what waits on you, the circuit, the agreement, the tickets) hangs over the page as a PR's
// panes do. The stack's own logic stays where it is (thread/StackPage.tsx); this is where its parts sit.
import type { LucideIcon } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import type { Intent, Understanding } from '../../../server/card.ts'
import type { Domain } from '../../../server/domain.ts'
import { useAct } from '../../act.ts'
import { ActivityFeed } from '../../components/ActivityFeed.tsx'
import type { MenuItem } from '../../design/Menu.tsx'
import type { Pub } from '../../design/PublishButton.tsx'
import { lookOf, wordOf, type Standing } from '../../../shared/workState.ts'
import { useBasic } from '../../level.ts'
import { api, enc, param, setParam, type Activity, type PrView } from '../../lib.ts'
import { useFeed, useFeedLoading } from '../../live.ts'
import { refresh, useApi } from '../../query.ts'
import { COST } from '../../thread/cards.ts'
import {
  useDiscussions,
  useWork,
  useWorkFeed,
  useWorkLoading,
  withTurns,
  type Discussions,
} from '../../thread/Discussion.tsx'
import { Board } from './Board.tsx'
import { concernsOf } from './feedback.ts'
import { mapNodes, mapOf, type Lens } from './mindmap.ts'
import { rolesOf } from './stackRoles.ts'
import { tileOf } from '../../thread/cards.ts'
import { againOf, PicturePeek, peekFacts, useWriteAhead, viewOf, type Fact, type FactTone } from './Picture.tsx'
import { cardMark } from './parts.tsx'
import { placeOf, type Slide } from './slides.ts'
import { DOMAIN } from './boardPages.ts'
import { useBoardPage } from './useBoardPage.ts'
import { DomainView } from '../../thread/DomainView.tsx'
import { reads, useJoined } from '../../role.ts'
import { useFrame, WorkLayout } from './WorkLayout.tsx'
import './work.css'

export function StackLayout<Id extends string>({
  subject,
  back,
  crumb,
  name,
  chip,
  say,
  meta,
  more,
  rows,
  children,
  tabs,
  tab,
  onTab,
  pane,
  next,
  box,
  members,
  publish,
  drive,
  toast,
}: {
  subject: string
  back?: { label: string; go: () => void }
  crumb: { text: string; href: string; tip: string } // what it is and where: "Stack of 3 · app"
  name: string
  chip: Standing
  say: { lead: ReactNode; rest?: ReactNode; tip: string } // who has the move, then the counts
  meta?: ReactNode // its size, for the details
  more: MenuItem[]
  rows: ReactNode // its tickets, shown while it has no pull request yet (its pull requests are the list's rows)
  children?: ReactNode // what you told the stack, and its agent's run
  tabs: { id: Id; label: string; icon?: LucideIcon }[] // what only a stack has: each a pane over the page
  tab: Id
  onTab: (t: Id) => void
  pane: ReactNode // the open pane's body
  next?: ReactNode // now and next: the board's lane when nothing is picked
  box?: ReactNode // the message to the whole stack
  members: PrView[] // its pull requests, bottom first
  publish?: Pub // the stack's one Publish, in the header
  drive?: { id: string; live: boolean; since?: string } // the stack agent's run: the pointer follows it while it works
  toast: (m: string, tone?: 'ok' | 'error') => void
}) {
  const [frame] = useFrame()
  const basic = useBasic()
  const bottom = members[0]
  // --- the slides and the panes, in the URL as a PR's are
  const [slide, setSlide0] = useState<Slide>(() => placeOf(param('pane'), []).slide)
  const setSlide = (s: Slide) => {
    setSlide0(s)
    setParam('pane', s === 'board' ? 'board' : null)
  }
  const [open, setOpen] = useState<string>()
  const hats = reads(useJoined())
  const pager = useBoardPage(subject, { on: slide === 'board', domainFirst: !hats.code && !!hats.domain })
  // --- the stack's cards (Intent and Understanding of the whole stack), its feed, its agent's run
  const target = bottom && `stack:${bottom.repo}#${bottom.number}`
  const member = bottom ? `pr:${bottom.id}` : ''
  const talks = useDiscussions(target)
  const work = useWork(member)
  const own = useFeed(bottom?.id)
  const feed = useWorkFeed(member, work, withTurns(own, talks.d))
  // (the same read as the run's feed below it: the live stream refreshes it at each step)
  const runQ = useApi<Activity[]>(drive ? `/exec/${drive.id}/activity?end=${drive.live ? 0 : 1}` : undefined),
    run = runQ.data
  // (every part of the conversation: shown at the first of them, it grew under the reader as the others came)
  const feedLoading = useFeedLoading(bottom?.id ?? ''),
    partsLoading = useWorkLoading(member, work),
    loading = feedLoading || partsLoading || talks.wait || runQ.isLoading
  const working = !!drive?.live || members.some((p) => p.status === 'preparing' || p.status === 'posting')
  // the pointer on the board walks with the stack agent's run while it works, else with the stack's feed
  const pointed = drive?.live && run ? run : feed
  // --- the map: the stack as one piece of work, every PR's open threads pinned to it, every red check on it
  const [lens, setLens0] = useState<Lens>(() => {
    try {
      return localStorage.getItem('board-lens') === 'business' ? 'business' : 'technical'
    } catch {
      return 'technical'
    }
  })
  const setLens = (l: Lens) => {
    setLens0(l)
    try {
      localStorage.setItem('board-lens', l)
    } catch {
      /* kept for this visit */
    }
  }
  const write = useAct(() => (api('/discussions/refresh', { target, member }) as Promise<Discussions>).then(talks.set))
  useWriteAhead(`stack:${target}`, slide === 'board', talks.d, write)
  // the product lens of the whole stack, one for all its PRs (written on request)
  const domainPath = bottom && `/stacks/domain?pr=${enc(bottom.id)}`
  const dom = useApi<{ domain: Domain | null; writing?: boolean }>(lens === 'business' ? domainPath : undefined)
  const writeDomain = useAct(() => api('/stacks/domain', { pr: bottom?.id }), {
    onDone: () => domainPath && refresh(domainPath),
  })
  const intent = viewOf<Intent>(talks.d?.intent),
    understanding = viewOf<Understanding>(talks.d?.understanding)
  // what each PR does for the work: from its title's type and the files it changes against the files the Solution names
  const files = useApi<{ number: number; files?: string[] }[]>(bottom && `/stacks/files?pr=${enc(bottom.id)}`, {
    staleTime: 300_000,
  }).data
  const claimed = useMemo(() => (understanding?.points ?? []).flatMap((p) => (p.file ? [p.file] : [])), [understanding])
  const roles = useMemo(
    () =>
      rolesOf(
        members.map((p) => ({
          number: p.number,
          title: p.title,
          files: files?.find((f) => f.number === p.number)?.files,
        })),
        claimed,
      ),
    [members, files, claimed],
  )
  const nodes = useMemo(() => {
    const red = members.flatMap((p) =>
      (p.ci?.failing ?? []).map((f) => ({ name: `#${p.number} ${f}`, tone: 'fail' as const })),
    )
    const root = mapOf({
      lens,
      title: name,
      intent,
      understanding,
      domain: dom.data?.domain,
      checks: red,
      ci: red.length ? 'fail' : members.every((p) => p.ci?.state === 'success') ? 'ok' : undefined,
      forwardPanel: true,
      forward: [],
      stack: members.map((p, i) => ({ number: p.number, title: p.title, here: false, role: roles.all[i].role })),
      writing: write.pending || tileOf(talks.d?.understanding).state === 'writing',
      write: {
        business: dom.data?.writing
          ? undefined
          : { label: basic ? 'Write it' : `Write it (${COST})`, go: () => void writeDomain.run() },
        technical: { label: 'Write it', go: () => void write.run() },
      },
    })
    // each PR's open threads, named by their PR so two PRs' threads never read as one
    const concerns = members.flatMap((p) =>
      concernsOf(p).map((c) => ({ ...c, key: `${p.number}:${c.key}`, words: `#${p.number} ${c.words}` })),
    )
    // each part carries the PRs that serve it: a step, the PRs that change its file; the stack's groups, their PRs;
    // the Checks, the PRs that check
    const again = againOf(talks.d, write, basic)
    return mapNodes(root, concerns, lens).nodes.map((n) => {
      if (n.key === 'work' && again) return { ...n, open: again }
      const role = /^stack\/(prep|core|check|side)$/.exec(n.key)?.[1]
      const prs = role
        ? roles.all.filter((x) => x.role === role)
        : n.key === 'solution/gives/check'
          ? roles.all.filter((x) => x.role === 'check')
          : n.key.startsWith('solution/process/') && n.term?.proof?.[0]
            ? roles.on(n.term.proof[0].file)
            : []
      return prs.length ? { ...n, prs } : n
    })
  }, [basic, lens, name, intent, understanding, members, dom.data, roles, talks.d, write.pending]) // eslint-disable-line react-hooks/exhaustive-deps
  const picture = (
    <div className="work-board">
      <Board
        nodes={nodes}
        map={{ lens, setLens }}
        pager={pager}
        domain={
          domainPath && (
            <DomainView
              path={domainPath}
              post={{ path: '/stacks/domain', body: { pr: bottom?.id } }}
              focus={hats.domain ?? 'product'}
              on={slide === 'board' && pager.at === DOMAIN}
            />
          )
        }
        feed={pointed}
        working={working}
        since={drive?.live ? drive.since : undefined}
        subject={subject}
        rest={next}
        restKey="outcome/next"
        onGo={() => setSlide('activity')}
      />
    </div>
  )
  const count = feed.filter((a) => a.kind !== 'section').length
  // the context pane's Board block: where the stack's two cards stand, one line each (its dot: a question open, being
  // written, failed; none when written and current)
  const facts: Fact[] = (
    [
      ['intent', 'Intent', talks.d?.intent],
      ['understanding', 'Understanding', talks.d?.understanding],
    ] as const
  ).map(([k, word, d]) => {
    const tile = tileOf(d),
      mark = cardMark(d)
    const tone: FactTone = mark.dot ?? (tile.state === 'ready' ? 'ok' : 'idle')
    return { k, tone, text: `${word}: ${mark.word ?? tile.text}` }
  })
  return (
    <WorkLayout
      frame={frame}
      subject={subject}
      loading={loading}
      back={back}
      crumb={crumb}
      name={name}
      more={more}
      publish={publish}
      chip={chip}
      say={{ lead: say.lead, rest: say.rest ?? '', time: '' }}
      sayTip={say.tip}
      details={[
        { name: 'Pull requests', node: <span className="nums">{members.length}</span> },
        ...(meta ? [{ name: 'Size', node: meta }] : []),
      ]}
      slide={slide}
      onSlide={setSlide}
      turn={pager.turner}
      picture={picture}
      boardCounts={false}
      peekLabel="Intent and understanding"
      picturePeek={peekFacts(facts).length ? <PicturePeek facts={peekFacts(facts)} /> : undefined}
      live={{
        feed,
        working,
        since: drive?.live ? drive.since : undefined,
        tone: lookOf(chip.state).tone,
        label: wordOf(chip),
      }}
      panes={tabs.map((t) => ({
        id: t.id,
        label: t.label,
        title: t.label,
        icon: t.icon,
        button: true,
        body: open === t.id ? pane : null,
      }))}
      pane={open}
      onPane={(id) => {
        setOpen(id)
        if (id) onTab(id as Id)
      }}
      box={box}
    >
      {members.length === 0 && <div className="work-whole-rows">{rows}</div>}
      {count > 0 && <ActivityFeed here={member} places={work?.members} feed={feed} live={working} toast={toast} />}
      {children}
    </WorkLayout>
  )
}
