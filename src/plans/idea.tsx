// Ideas (server/ideas.ts): a thought kept here before it is a project. Say it rough in the one chat box, in the context it is
// for (a workspace: Globex, personal…); the agent shapes it with you, keeps its brief, says how big it looks, and nothing
// leaves Concierge until you make it a project or an initiative, then "Put in Linear" like any plan.
import { ArrowRight, Lightbulb, Target } from 'lucide-react'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { Plan } from '../../server/plans.ts'
import type { Activity } from '../../server/runner.ts'
import { useAct } from '../act.ts'
import { ActivityFeed } from '../components/ActivityFeed.tsx'
import { NextSteps } from '../components/NextSteps.tsx'
import { Cluster } from '../design/layout/Cluster.tsx'
import { Stack } from '../design/layout/Stack.tsx'
import { atLeast } from '../design/bands.ts'
import { Badge } from '../design/Badge.tsx'
import { Btn, Why } from '../design/Button.tsx'
import { Empty } from '../design/Empty.tsx'
import { Select, type MenuItem } from '../design/Menu.tsx'
import { SkeletonText } from '../design/Skeleton.tsx'
import { TabBar } from '../design/TabBar.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { api } from '../lib.ts'
import { useBasic } from '../level.ts'
import { useRegisterDock } from '../next/dock/register.ts'
import { Bar, Col, Page } from '../next/kit/Page.tsx'
import { PageHead } from '../next/kit/PageHead.tsx'
import { PaneHead, PaneScroll } from '../next/kit/Panes.tsx'
import { Properties, Property } from '../next/kit/Row.tsx'
import type { Tracks } from './tracks.ts'
import { MODES } from '../next/work/chatModes.ts'
import { useMine } from '../mine.ts'
import { refresh, remember, useApi } from '../query.ts'
import { Pick, PickPill } from '../ui/Pick.tsx'
import { carryPick } from '../next/work/useModelChoice.ts'
import { NEW_PLAN, planKey } from './dock.ts'
import type { Org, Summary, Toast } from './shared.tsx'

const KEY = 'idea:context'
/** The context a new idea is for: the workspace in focus, else the one used last, else the first. '' is none. */
const remembered = () => {
  try {
    return new URLSearchParams(location.search).get('focus')?.split('/')[0] || localStorage.getItem(KEY) || undefined
  } catch {
    return undefined
  }
}

const REPO_KEY = 'idea:repo'
const rememberedRepo = () => {
  try {
    const f = new URLSearchParams(location.search).get('focus')
    return (f?.includes('/') ? f : undefined) || localStorage.getItem(REPO_KEY) || undefined
  } catch {
    return undefined
  }
}

/** A short line for a context: its owner, and where its work is managed. */
const where = (o: Org) => (o.personal ? 'You' : o.tracker === 'linear' ? 'Linear' : 'GitHub Projects')

/** The idea page's header and dock for a context chosen, kept for the next idea. */
function useContext() {
  const orgs = useApi<Org[]>('/orgs', { staleTime: 10 * 60_000 })
  const [ctx, setCtx] = useState<string | undefined>(remembered)
  const list = orgs.data ?? []
  const chosen = list.find((o) => o.owner === ctx) ?? list[0]
  // the repository the idea is for (its agent reads it): the one in focus, else the one used last here, else the first
  const repos = (chosen?.repos ?? []).map((r) => (r.includes('/') ? r : `${chosen!.owner}/${r}`))
  const [picked, setPicked] = useState<string | undefined>(rememberedRepo)
  const repo = repos.find((r) => r === picked) ?? repos[0]
  return {
    list,
    chosen,
    repos,
    repo,
    setRepo: (r: string) => {
      setPicked(r)
      try {
        localStorage.setItem(REPO_KEY, r)
      } catch {
        /* not kept */
      }
    },
    set: (owner: string) => {
      setCtx(owner)
      try {
        localStorage.setItem(KEY, owner)
      } catch {
        /* not kept */
      }
    },
  }
}

/** Starting an idea: choose the context it is for, then say it in the box. The first words are the brief; the agent answers. */
export function NewIdea({ onMade, toast }: { onMade: (id: string) => void; toast: Toast }) {
  const c = useContext()
  const basic = useBasic()
  const fail = (e: Error) => toast(e.message, 'error')
  const make = useAct((body: object) => api('/plans', body) as Promise<Plan>, { onError: fail })
  const hello = useAct(
    async (id: string, text: string) => {
      await carryPick(planKey(NEW_PLAN), planKey(id))
      return api(`/plans/${id}/say`, { text }) as Promise<Plan>
    },
    {
      onError: (e) => toast(`The idea is kept, but the agent did not start: ${e.message}`, 'error'),
    },
  )
  // the words are the brief; the idea is made in the chosen context and the agent answers. A failure throws: the words go back in the box
  const makeFrom = async (text: string) => {
    const first = text
      .trim()
      .split('\n')[0]
      .replace(/^#+\s*/, '')
    const p = await make.run({
      title: first.length > 60 ? `${first.slice(0, 59).trimEnd()}…` : first,
      brief: text,
      idea: true,
      org: c.chosen?.owner,
      repo: c.repo,
    })
    if (!p) throw new Error('The idea was not kept')
    remember(`/plans/${p.id}`, p)
    await hello.run(p.id, text)
    refresh('/plans')
    onMade(p.id)
    return p
  }
  useRegisterDock({
    id: 'ideas:new',
    key: planKey(NEW_PLAN),
    mode: MODES.plan,
    label: 'New idea',
    subject: 'New idea',
    basic,
    box: (
      <NextSteps
        thread={planKey(NEW_PLAN)}
        replyUrl="/plans"
        shipTo={makeFrom}
        sendsTo="The agent"
        stepper
        toast={toast}
        placeholder="An idea, as rough as it is: what if…"
      />
    ),
    place: planKey(NEW_PLAN),
  })
  return (
    <Page label="New idea" head={<PageHead name="New idea" />}>
      <section aria-label="Keep an idea" className="flex min-w-0 flex-1 flex-col">
        <PaneScroll dock>
          <Col dock className="plan-dockcol flex min-h-full flex-col justify-center gap-3 py-6">
            <Lightbulb aria-hidden className="size-5 text-accent-text" />
            <h2 className="type-heading">Keep an idea here first</h2>
            <p className="type-small max-w-[var(--measure)] text-fg-3">
              Say it rough in the box below. You shape it with the agent; nothing goes to{' '}
              {c.chosen ? where(c.chosen) : 'a tracker'} until you make it a project.
            </p>
            {/* its row is kept whether the contexts have come or not: nothing moves when they do */}
            <div className="flex h-ctl-md items-center gap-2">
              {c.list.length > 0 && (
                <>
                  <span className="type-meta text-fg-3">For</span>
                  <Select
                    size="md"
                    look="ghost"
                    label="The context this idea is for"
                    value={c.chosen?.owner}
                    onChange={c.set}
                    options={c.list.map((o) => ({ value: o.owner, label: o.owner, hint: where(o) }))}
                  />
                  {c.repos.length > 0 && (
                    <Select
                      size="md"
                      look="ghost"
                      label="The repository this idea is for"
                      value={c.repo}
                      onChange={c.setRepo}
                      options={c.repos.map((r) => ({ value: r, label: r.split('/').pop()! }))}
                    />
                  )}
                </>
              )}
            </div>
          </Col>
        </PaneScroll>
      </section>
    </Page>
  )
}

const SIZE = {
  project: 'Looks like a project · 2 to 4 weeks',
  initiative: 'Looks like an initiative · several projects',
} as const

/** One idea: its brief and size on top, the conversation under it, what to do next as chips, and the two ways forward. */
export function IdeaView({
  id,
  toast,
  initiatives,
  tracks,
  onMade,
  onFolded,
  onLeave,
}: {
  id: string
  toast: Toast
  initiatives: Summary[]
  /** the page's layout (tracks.ts) */
  tracks?: Tracks
  /** the idea became a plan: the page shows it as one */
  onMade: () => void
  /** the idea was folded into a project: the page shows that project */
  onFolded: (id: string) => void
  /** the idea was set aside: leave it (the list, or the next plan) */
  onLeave: () => void
}) {
  const basic = useBasic()
  const path = `/plans/${id}`
  const q = useApi<Plan>(path)
  const p = q.data
  const key = planKey(id)
  const say = useAct((text: string) => api(`${path}/say`, { text }) as Promise<Plan>, {
    apply: (r) => remember(path, r),
    onError: (e) => toast(e.message, 'error'),
  })
  const [tab, setTab] = useState<'chat' | 'brief'>('chat')
  const [into, setInto] = useState<string>()
  useEffect(() => setInto(p?.idea?.within), [p?.idea?.within])
  const promote = useAct(
    (as: 'project' | 'initiative') =>
      api(`${path}/promote`, { as, ...(as === 'project' && into ? { within: into } : {}) }) as Promise<Plan>,
    {
      apply: (r) => {
        remember(path, r)
        refresh('/plans')
        onMade()
      },
    },
  )
  const about = useAct(
    (target: string | null, effect?: string) => api(`${path}/about`, { about: target, effect }) as Promise<Plan>,
    { apply: (r) => remember(path, r), onError: (e) => toast(e.message, 'error') },
  )
  const fold = useAct((target: string) => api(`${path}/fold`, { into: target }) as Promise<Plan>, {
    apply: () => refresh('/plans'),
  })
  const drop = useAct((dropped: boolean) => api(`${path}/drop`, { dropped }) as Promise<Plan>, {
    apply: (r) => {
      remember(path, r)
      refresh('/plans')
      if (r.idea?.dropped) onLeave()
    },
  })
  useRegisterDock({
    id: `ideas:${id}`,
    key,
    mode: MODES.plan,
    label: 'Idea',
    subject: 'Idea',
    basic,
    box: (
      <NextSteps
        thread={key}
        replyUrl={`${path}/say`}
        shipTo={async (text) => {
          const r = await say.run(text)
          if (!r) throw new Error('It was not sent')
          return r
        }}
        sendsTo="The agent"
        stepper
        toast={toast}
        placeholder={p?.messages.length ? 'Answer, push back, or add to it…' : 'Say more about it…'}
      />
    ),
    place: key,
  })
  const said = useMemo<Activity[]>(
    () => [
      ...(p?.messages ?? []).map((m): Activity =>
        m.who === 'you' ? { at: m.at, kind: 'you', text: m.text } : { at: m.at, kind: 'text', text: m.text || '…' },
      ),
      ...(p?.busy && p.live ? [{ at: p.at, kind: 'text' as const, text: p.live }] : []),
    ],
    [p],
  )
  const feed = useMine(key, said)
  if (!p)
    return (
      <Page label="Loading the idea" head={<PageHead name={<span className="skel-bar h-4 w-48" />} />}>
        <section className="flex min-w-0 flex-1 flex-col">
          <PaneScroll dock>
            <Col dock className="pt-4">
              <SkeletonText blocks={3} />
            </Col>
          </PaneScroll>
        </section>
      </Page>
    )
  const idea = p.idea
  const asks = p.busy ? [] : (p.asks ?? [])
  const suggest = p.busy ? [] : (p.suggest ?? [])
  const size = idea?.size
  const projects = initiatives.filter(
    (x) => (x.kind !== 'initiative' && !x.idea && !x.org) || !p.org || x.org === p.org,
  )
  const target = projects.find((x) => x.id === idea?.about)
  const effect = idea?.effect
  const published = !!target?.made
  const folding = !!target && (effect === 'supplement' || effect === 'reshape')
  const inside = initiatives.filter((x) => x.kind === 'initiative' && !x.idea && (!x.org || !p.org || x.org === p.org))
  const band = tracks?.band ?? 'wide'
  const side = atLeast(band, 'wide')
  const rightW = band === 'ultra' ? 440 : 360
  const clip = (t: string) => (t.length > 28 ? `${t.slice(0, 27)}…` : t)
  const conversation = (
    <PaneScroll dock>
      <Col dock className="plan-dockcol space-y-4 py-4">
        {feed.length > 0 ? (
          <ActivityFeed feed={feed} live={!!p.busy} still toast={toast} pin={false} />
        ) : (
          <Empty quiet {...{ title: 'Nothing said yet' }} />
        )}
        {asks.map((a, i) => (
          <div key={i} className="space-y-2 px-4">
            <p className="type-small font-medium">{a.q}</p>
            <Pick
              ink
              label={a.q}
              value={a.pick ?? -1}
              onChange={(j) => void say.run(`${a.q} ${a.options[j]}`)}
              options={a.options.map((o, j) => ({ value: j, label: o }))}
            />
          </div>
        ))}
        {suggest.length > 0 && (
          <Cluster gap={2} align="stretch" className="px-4">
            {suggest.map((x) => (
              <PickPill key={x} on={false} onClick={() => void say.run(x)}>
                {x}
              </PickPill>
            ))}
          </Cluster>
        )}
        {p.error && <Why className="px-4">{p.error}</Why>}
      </Col>
    </PaneScroll>
  )
  // the brief as a properties pane, not a card: its words, what it is about, where it goes
  const brief = (
    <>
      <PaneHead
        end={
          p.busy ? (
            <Spinner size="xs" className="text-run-text" />
          ) : size ? (
            <Badge tone="accent" size="micro">
              {size === 'initiative' ? 'Initiative' : 'Project'}
            </Badge>
          ) : undefined
        }
      >
        Brief
      </PaneHead>
      <PaneScroll>
        <Stack gap={2} className="px-pane-pad pb-3 pt-1">
          <p className="type-small whitespace-pre-wrap text-fg-1">{p.brief || 'Nothing yet.'}</p>
          {idea?.why && <p className="type-meta text-fg-3">{idea.why}</p>}
          {size && <p className="type-meta text-fg-3">{SIZE[size]}</p>}
        </Stack>
        <Properties>
          {projects.length > 0 && (
            <Property name="About">
              <Select
                size="md"
                look="ghost"
                label="The project it is about"
                value={idea?.about ?? ''}
                align="end"
                onChange={(v) => void about.run(v || null, v ? (effect ?? 'supplement') : undefined)}
                options={[
                  { value: '', label: 'No project' },
                  ...projects.map((x) => ({ value: x.id, label: x.title, hint: x.made ? 'Published' : 'Draft' })),
                ]}
              />
            </Property>
          )}
          {target && (
            <Property name="Relation">
              <Select
                size="md"
                look="ghost"
                label="What it does to the project"
                value={effect ?? 'supplement'}
                align="end"
                onChange={(v) => void about.run(target.id, v)}
                options={[
                  { value: 'supplement', label: 'Adds to it' },
                  { value: 'reshape', label: 'Reshapes it' },
                  { value: 'separate', label: 'Separate' },
                ]}
              />
            </Property>
          )}
          {size !== 'initiative' && !folding && inside.length > 0 && (
            <Property name="Part of">
              <Select
                size="md"
                look="ghost"
                label="Part of an initiative"
                value={into ?? ''}
                align="end"
                onChange={(v) => setInto(v || undefined)}
                options={[
                  { value: '', label: 'No initiative' },
                  ...inside.map((x) => ({ value: x.id, label: x.title })),
                ]}
              />
            </Property>
          )}
        </Properties>
        {target && effect && (
          <p className="type-meta px-pane-pad pt-1 text-fg-3">
            {published ? 'Published: its tickets are in the tracker.' : 'Still a draft: free to change.'}
          </p>
        )}
        <Why className="px-pane-pad">{promote.error ?? fold.error ?? drop.error}</Why>
      </PaneScroll>
    </>
  )
  const more: MenuItem[] = [
    size === 'initiative'
      ? {
          id: 'one',
          label: 'Make it one project instead',
          disabled: !!p.busy || promote.pending,
          onSelect: () => void promote.run('project'),
        }
      : {
          id: 'own',
          label: target ? 'Make it a project of its own' : 'Make it an initiative',
          disabled: !!p.busy || promote.pending,
          onSelect: () => void promote.run(target ? 'project' : 'initiative'),
        },
    { id: 'aside', label: 'Set aside', onSelect: () => void drop.run(true) },
  ]
  return (
    <Page
      label="The idea"
      head={
        <PageHead
          name={p.title}
          status={{
            tone: p.busy ? 'run' : 'idle',
            label: 'Idea',
            live: !!p.busy,
            sentence: [p.org, p.costUsd ? `$${p.costUsd.toFixed(2)}` : ''].filter(Boolean).join(' · ') || undefined,
          }}
          primary={
            idea &&
            (folding ? (
              <Btn
                variant="primary"
                size="md"
                icon={ArrowRight}
                busy={fold.pending}
                disabled={!!p.busy}
                onClick={() => void fold.run(target.id).then((r) => r && onFolded(target.id))}
                why="none"
              >
                {effect === 'reshape' ? 'Reshape' : 'Add to'} “{clip(target.title)}”
              </Btn>
            ) : (
              <Btn
                variant="primary"
                size="md"
                icon={size === 'initiative' ? Target : ArrowRight}
                busy={promote.pending}
                disabled={!!p.busy}
                onClick={() => void promote.run(size === 'initiative' ? 'initiative' : 'project')}
                why="none"
              >
                {size === 'initiative' ? 'Make it an initiative' : 'Make it a project'}
              </Btn>
            ))
          }
          more={more}
        />
      }
      bar={
        side ? undefined : (
          <Bar>
            <TabBar
              label="What the page shows"
              value={tab}
              onChange={setTab}
              tabs={[
                { id: 'chat', label: 'Chat' },
                { id: 'brief', label: 'Brief' },
              ]}
            />
          </Bar>
        )
      }
    >
      {(side || tab === 'chat') && (
        <section
          aria-label="Conversation"
          style={{ '--right-w': side ? `${rightW}px` : '0px' } as CSSProperties}
          className="flex min-w-0 flex-1 flex-col"
        >
          {conversation}
        </section>
      )}
      {side ? (
        <aside aria-label="Brief" className="plan-context" style={{ '--context-w': `${rightW}px` } as CSSProperties}>
          {brief}
        </aside>
      ) : (
        tab === 'brief' && (
          <section aria-label="Brief" className="flex min-w-0 flex-1 flex-col">
            {brief}
          </section>
        )
      )}
    </Page>
  )
}
