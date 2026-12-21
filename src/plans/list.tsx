import { ArrowRight, Sparkles } from 'lucide-react'
import { useRef, useState, type CSSProperties } from 'react'
import type { Plan } from '../../server/plans.ts'
import { useAct } from '../act.ts'
import { Tabs } from '../components/Tabs.tsx'
import { Btn, Button, Why } from '../design/Button.tsx'
import { atLeast } from '../design/bands.ts'
import { Badge } from '../design/Badge.tsx'
import { Dot } from '../design/Dot.tsx'
import { Empty, ErrorState } from '../design/Empty.tsx'
import { Select } from '../design/Menu.tsx'
import { SearchField } from '../design/SearchField.tsx'
import { SkeletonBox, SkeletonRows } from '../design/Skeleton.tsx'
import { TabBar } from '../design/TabBar.tsx'
import { Bar, Col, Page } from '../next/kit/Page.tsx'
import { PageHead } from '../next/kit/PageHead.tsx'
import { PaneHead, PaneScroll } from '../next/kit/Panes.tsx'
import { ListRow } from '../next/kit/Row.tsx'
import type { Tracks } from './tracks.ts'
import { api, designNow } from '../lib.ts'
import { useBasic } from '../level.ts'
import { refresh, remember, useApi } from '../query.ts'
import { NextSteps } from '../components/NextSteps.tsx'
import { useDraft } from '../draft.ts'
import { useRegisterDock } from '../next/dock/register.ts'
import { MODES } from '../next/work/chatModes.ts'
import { Pick } from '../ui/Pick.tsx'
import { NEW_PLAN, planKey } from './dock.ts'
import { Chips, fmt, type LinearProject, type Org, type Toast } from './shared.tsx'

// the repository in focus is the one a new plan is for (its planner reads it); with none in focus the server picks the organization's first
const focusRepo = () => {
  const f = new URLSearchParams(location.search).get('focus')
  return f?.includes('/') ? { repo: f } : {}
}

/**
 * Starting a plan: pitch a new project on the left (its name, the brief, the method), or pick one of your Linear
 * projects in the list on the right to plan into it (yours to lead: it may also reshape the vision; else tickets only).
 */
export function NewPlan({
  onMade,
  toast,
  tracks,
  initial = 'project',
}: {
  onMade: (id: string) => void
  toast: Toast
  /** the new design: the page's layout (tracks.ts) */
  tracks?: Tracks
  initial?: 'project' | 'initiative'
}) {
  const [title, setTitle] = useState(''),
    [brief, setBrief] = useState(''),
    [method, setMethod] = useState<Plan['method']>('agile')
  // the new design: a project ships fast (3 weeks unless you say otherwise; Longer: none set), and bigger work is an
  // initiative of projects (server/initiative.ts)
  const nx = designNow() === 'next'
  const basic = useBasic()
  // the new design: the brief is written in the one chat box under the page (its draft is this page's: planKey('new')), and Enter
  // there starts the plan like the button does
  const [said, setSaid] = useDraft(planKey(NEW_PLAN))
  const [appetite, setAppetite] = useState(nx ? 3 : 0) // weeks the work is worth; 0: none set
  const [kind, setKind] = useState<'project' | 'initiative'>(initial)
  const initiative = nx && kind === 'initiative'
  const [which, setWhich] = useState<string>() // 'new', or the project being planned into
  // Three writes in a row: the plan, its project, the planner's first words. If one fails the plan that was made is still
  // opened, with what did not go through said; only when the plan itself was not made does the page stay, the reason beside the button
  const failed = useRef<string[]>([])
  const gather = (what: string) => (e: Error) => {
    failed.current.push(`${what}: ${e.message}`)
  }
  const made = useAct((b: object) => api('/plans', b) as Promise<Plan>)
  const linked = useAct((id: string, project: string) => api(`/plans/${id}/project`, { project }) as Promise<Plan>, {
    onError: gather('It is not linked to the project'),
  })
  const hello = useAct((id: string, text: string) => api(`/plans/${id}/say`, { text }) as Promise<Plan>, {
    onError: gather('The planner did not start'),
  })
  const go = useAct(async (key: string, body: object, link: string | undefined, first: string) => {
    setWhich(key)
    failed.current = []
    const p = await made.run(body)
    if (!p) {
      setWhich(undefined)
      return
    }
    remember(`/plans/${p.id}`, p)
    const ok = !link || (await linked.run(p.id, link))
    if (ok) await hello.run(p.id, first) // the planner is not started without the project it was to plan into
    refresh('/plans')
    if (failed.current.length)
      toast(
        `The plan is made, but: ${failed.current.join('; ')}. Say it again in its chat, or link it under Change.`,
        'error',
      )
    if (nx) setSaid('') // (the brief was written in the box: it is spent)
    onMade(p.id)
  })
  const start = (key: string, body: object, link: string | undefined, first: string) =>
    void go.run(key, body, link, first)
  const busy = go.pending ? which : undefined
  // the dock's send: the words are the brief; the plan is made (as the form says: its kind, appetite, method), the planner starts
  // ("Break this down"), and the new plan opens. A failure throws: the words go back into the box, the reason under it
  const makeFrom = async (text: string) => {
    const first = text
      .trim()
      .split('\n')[0]
      .replace(/^#+\s*/, '')
    const p = (await api('/plans', {
      title: title.trim() || (first.length > 60 ? `${first.slice(0, 59).trimEnd()}…` : first),
      brief: text,
      method,
      ...(initiative ? { kind: 'initiative' } : { appetite }),
      org: new URLSearchParams(location.search).get('focus')?.split('/')[0] || undefined,
      ...focusRepo(),
    })) as Plan
    remember(`/plans/${p.id}`, p)
    await (
      api(`/plans/${p.id}/say`, {
        text: initiative ? 'Shape this into projects that each ship on their own in 2 to 4 weeks.' : 'Break this down.',
      }) as Promise<Plan>
    ).catch((e: Error) => toast(`The plan is made, but the planner did not start: ${e.message}`, 'error'))
    refresh('/plans')
    setSaid('')
    onMade(p.id)
    return p
  }
  useRegisterDock({
    id: 'plans:new',
    key: planKey(NEW_PLAN),
    mode: MODES.plan,
    label: 'New plan',
    basic,
    box: (
      <NextSteps
        thread={planKey(NEW_PLAN)}
        replyUrl="/plans"
        shipTo={makeFrom}
        sendsTo="The planner"
        stepper
        toast={toast}
        placeholder="The problem, who has it, what success looks like, the constraints and the deadline…"
      />
    ),
    place: planKey(NEW_PLAN),
  })
  // for the application in focus, its organization (its compliance profile); none in focus: decided by the server (yours)
  const pitch = () =>
    start(
      'new',
      {
        title,
        brief: words,
        method,
        ...(initiative ? { kind: 'initiative' } : { appetite }),
        org: new URLSearchParams(location.search).get('focus')?.split('/')[0] || undefined,
        ...focusRepo(),
        ...focusRepo(),
      },
      undefined,
      initiative ? 'Shape this into projects that each ship on their own in 2 to 4 weeks.' : 'Break this down.',
    )
  const words = nx ? said : brief
  const [tab, setTab] = useState<'new' | 'linear'>('new')
  const onPlan = (x: LinearProject, ask: string, source: 'linear' | 'github', org?: string) =>
    source === 'github'
      ? // a GitHub Project: the plan reads it as context (planning into it, tickets and all, is Linear's for now)
        start(
          x.id,
          { title: x.name, brief: [x.description, ask].filter(Boolean).join('\n\n'), method, appetite, org },
          undefined,
          `This plan is for the GitHub Project "${x.name}" (${x.url}).${ask.trim() ? `\n${ask}` : ' Break it down.'}`,
        )
      : start(
          x.id,
          { title: x.name, brief: ask, method, appetite, org },
          x.id,
          ask.trim()
            ? `Plan this into the project:\n${ask}`
            : 'Read the project against its vision: what is missing to reach it? Propose the tickets.',
        )
  if (nx) {
    const side = !!tracks && atLeast(tracks.band, 'wide')
    return (
      <Page
        label="New plan"
        head={
          <PageHead
            name="New plan"
            tools={
              <Tabs
                label="What it is"
                value={kind}
                onChange={setKind}
                options={[
                  { id: 'project', label: 'Project' },
                  { id: 'initiative', label: 'Initiative' },
                ]}
              />
            }
            help={{
              what: 'Write the brief in the box below. An agent breaks it down into a map while you watch; you shape it together, and it goes to Linear when you say so.',
              keys: [['↵', 'start the plan']],
            }}
          />
        }
        bar={
          side ? undefined : (
            <Bar>
              <TabBar
                label="How to start"
                value={tab}
                onChange={setTab}
                tabs={[
                  { id: 'new', label: 'New' },
                  { id: 'linear', label: 'From Linear' },
                ]}
              />
            </Bar>
          )
        }
      >
        {(side || tab === 'new') && (
          <section
            aria-label="The brief"
            style={{ '--right-w': side ? '340px' : '0px' } as CSSProperties}
            className="flex min-w-0 flex-1 flex-col"
          >
            <PaneScroll dock>
              <Col dock className="plan-dockcol space-y-6 pt-6">
                <label className="block space-y-2">
                  <span className="type-small text-fg-2">{initiative ? 'Initiative' : 'Project'}</span>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={initiative ? 'Name the initiative' : 'Name the project'}
                    className="field w-full"
                  />
                </label>
                {!initiative && (
                  <div className="space-y-2">
                    <p className="type-small text-fg-2">Appetite</p>
                    <Tabs
                      label="Appetite"
                      value={String(appetite)}
                      onChange={(v) => setAppetite(Number(v))}
                      options={[
                        { id: '2', label: '2 weeks' },
                        { id: '3', label: '3 weeks' },
                        { id: '4', label: '4 weeks' },
                        { id: '0', label: 'Longer' },
                      ]}
                    />
                  </div>
                )}
                {!basic && (
                  <div className="space-y-2">
                    <p className="type-small text-fg-2">Method</p>
                    <Tabs
                      label="Method"
                      value={method}
                      onChange={setMethod}
                      options={[
                        { id: 'agile', label: 'Agile' },
                        { id: 'waterfall', label: 'Waterfall' },
                      ]}
                    />
                  </div>
                )}
                <Why>{made.error}</Why>
              </Col>
            </PaneScroll>
          </section>
        )}
        {(side || tab === 'linear') && (
          <aside
            aria-label="Your projects"
            className={side ? 'plan-context' : 'flex min-w-0 flex-1 flex-col'}
            style={side ? ({ '--context-w': '340px' } as CSSProperties) : undefined}
          >
            <ProjectPane
              busy={busy}
              error={made.error && which && which !== 'new' ? { key: which, message: made.error } : undefined}
              onPlan={onPlan}
            />
          </aside>
        )}
      </Page>
    )
  }
  const field =
    'w-full rounded-ctl bg-surface-1 px-3 py-2 text-body text-fg-1 outline-none ring-1 ring-line transition-shadow placeholder:text-fg-4 focus:ring-2 focus:ring-accent/40'
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-155 px-5 py-10">
          <div className="space-y-4 card p-5">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-ctl bg-accent-soft text-accent-text">
                <Sparkles className="size-5" />
              </span>
              <div>
                <h2 className="text-title font-semibold tracking-tight text-fg-1">
                  {initiative ? 'Pitch a new initiative' : 'Pitch a new project'}
                </h2>
                <p className="text-small text-fg-3">
                  Write the brief. An agent breaks it down into a map while you watch; you shape it together, and it
                  goes to Linear when you say so.
                </p>
              </div>
            </div>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={initiative ? 'Name the initiative' : 'Name the project'}
              className={`${field} font-semibold`}
            />
            {nx ? (
              <p className="rounded-ctl bg-fill/60 px-3 py-2 text-small text-fg-3">
                Write the brief in the box below: the problem, who has it, what success looks like, the constraints and
                the deadline. Enter starts the plan.
              </p>
            ) : (
              <textarea
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                rows={8}
                placeholder="The problem, who has it, what success looks like, the constraints and the deadline."
                className={`${field} resize-y`}
              />
            )}
            {nx && (
              <Tabs
                label="What it is"
                value={kind}
                onChange={setKind}
                options={[
                  { id: 'project', label: 'A project' },
                  { id: 'initiative', label: 'An initiative of projects' },
                ]}
              />
            )}
            {!initiative && (
              <div className="space-y-1.5">
                <p className="text-small font-medium text-fg-1">
                  Appetite{' '}
                  <span className="font-normal text-fg-3">
                    {nx
                      ? '· a project ships in 2 to 4 weeks; bigger work is an initiative of projects'
                      : '· how much time it is worth; the plan fits its scope into it'}
                  </span>
                </p>
                <Chips
                  label="Appetite"
                  value={appetite}
                  options={
                    nx
                      ? [
                          [2, '2 weeks'],
                          [3, '3 weeks'],
                          [4, '4 weeks'],
                          [0, 'Longer'],
                        ]
                      : [
                          [0, 'Not set'],
                          [1, '1 week'],
                          [2, '2 weeks'],
                          [4, '4 weeks'],
                          [6, '6 weeks'],
                          [12, 'A quarter'],
                        ]
                  }
                  onChange={setAppetite}
                />
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              {!basic && (
                <Tabs
                  label="Method"
                  value={method}
                  onChange={setMethod}
                  options={[
                    { id: 'agile', label: 'Agile' },
                    { id: 'waterfall', label: 'Waterfall' },
                  ]}
                />
              )}
              <Btn
                variant="primary"
                size="lg"
                icon={Sparkles}
                busy={busy === 'new'}
                onClick={pitch}
                disabled={!!busy || !words.trim()}
                why="none"
                className="ml-auto shadow-[0_8px_24px_-10px_var(--accent)] transition-transform disabled:opacity-40 disabled:shadow-none"
              >
                Break it down
              </Btn>
            </div>
            <Why>{made.error}</Why>
          </div>
        </div>
      </div>
      <ProjectList
        busy={busy}
        error={made.error && which && which !== 'new' ? { key: which, message: made.error } : undefined}
        onPlan={onPlan}
      />
    </div>
  )
}

/** What both project pickers read: the organizations, the open one's projects, where it manages its work, the filter. */
function useProjects() {
  const orgsQ = useApi<Org[]>('/orgs', { staleTime: 10 * 60_000 })
  const [org, setOrg] = useState<string>()
  const o = orgsQ.data?.find((x) => x.owner === org) ?? orgsQ.data?.[0]
  const q = useApi<{ source: 'linear' | 'github'; projects: LinearProject[] }>(
    o ? `/plans/projects?org=${encodeURIComponent(o.owner)}` : undefined,
    { staleTime: 5 * 60_000 },
  )
  // where the organization manages its work: a failure shows under the switch (it used to say nothing)
  const tracker = useAct((t: 'linear' | 'github') => api('/orgs', { owner: o?.owner, tracker: t }), {
    onDone: () => {
      refresh('/orgs')
      refresh('/plans/projects')
    },
  })
  const where = q.data?.source === 'github' ? 'GitHub Projects' : 'Linear'
  const [find, setFind] = useState(''),
    [open, setOpen] = useState<string>(),
    [ask, setAsk] = useState('')
  const list = (q.data?.projects ?? [])
    .filter((x) => x.name.toLowerCase().includes(find.trim().toLowerCase()))
    .sort((a, b) => Number(b.mine) - Number(a.mine))
  return { orgsQ, setOrg, o, q, tracker, where, find, setFind, open, setOpen, ask, setAsk, list }
}

/**
 * An organization's projects, from where it manages its work: Linear (the ones you lead first) or its GitHub Projects.
 * Pick the organization first (yours, or one whose repositories you watch): your personal work never lists a company's
 * Linear projects. Pick a project to plan into it.
 */
export function ProjectList({
  busy,
  error,
  onPlan,
}: {
  busy?: string
  error?: { key: string; message: string }
  onPlan: (x: LinearProject, ask: string, source: 'linear' | 'github', org?: string) => void
}) {
  const { orgsQ, setOrg, o, q, tracker, where, find, setFind, open, setOpen, ask, setAsk, list } = useProjects()
  // nothing to pick from, and no other organization or tracker to try: the column would say only that, so it is not drawn
  // (the new design keeps the column: it came while the form was drawn and went when its reads ended, and the form moved with it)
  if (
    designNow() !== 'next' &&
    !orgsQ.isLoading &&
    !q.isLoading &&
    !q.error &&
    !list.length &&
    !find &&
    (orgsQ.data?.length ?? 0) <= 1 &&
    q.data?.source !== 'github' &&
    !o /* (an organization keeps its Linear / GitHub Projects switch within reach) */
  )
    return null
  return (
    <aside aria-label="Your Linear projects" className="hidden w-90 shrink-0 flex-col border-l border-line lg:flex">
      <div className="space-y-2 px-4 pb-2 pt-5">
        <h3 className="text-body font-semibold text-fg-1">Or plan into a project</h3>
        {(orgsQ.data?.length ?? 0) > 1 && o && (
          <Pick
            label="Organization"
            value={o.owner}
            onChange={(v) => {
              setOrg(v)
              setFind('')
              setOpen(undefined)
            }}
            options={orgsQ.data!.map((x) => ({
              value: x.owner,
              label: x.owner,
              hint: x.personal ? 'You' : x.tracker === 'linear' ? 'Linear' : 'GitHub Projects',
            }))}
          />
        )}
        {o && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-fg-3">
            <span>{o.personal ? 'You manage' : `${o.owner} manages`} its work in</span>
            <Tabs
              size="sm"
              label={`Where ${o.owner} manages its work`}
              value={o.tracker}
              onChange={(t) => void tracker.run(t)}
              options={[
                { id: 'linear', label: 'Linear' },
                { id: 'github', label: 'GitHub Projects' },
              ]}
            />
            {o.guessed && <span className="text-fg-4">(a guess: change it if not)</span>}
            <Why className="basis-full">{tracker.error}</Why>
          </div>
        )}
        <p className="text-meta text-fg-3">
          {q.data?.source === 'github'
            ? 'Its description comes in as the plan’s context.'
            : 'Its vision, tickets and timeline come in. If you lead it, the plan may reshape its vision; otherwise it only adds tickets.'}
        </p>
        <input
          value={find}
          onChange={(e) => setFind(e.target.value)}
          placeholder={`Find a project in ${where}`}
          className="w-full rounded-ctl bg-hover px-2.5 py-1.5 text-small text-fg-1 outline-none placeholder:text-fg-4 focus:ring-1 focus:ring-accent/40"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {q.isLoading ? (
          <div aria-busy="true" aria-label="Loading the projects" className="space-y-0.5 px-0">
            {Array.from({ length: 7 }, (_, i) => (
              <SkeletonBox key={i} className="h-11" delay={i * 90} />
            ))}
          </div>
        ) : q.error ? (
          <p className="px-3 py-2 text-small text-fail-text">{(q.error as Error).message}</p>
        ) : !list.length ? (
          <p className="px-3 py-2 text-small text-fg-3">
            {find ? 'No project matches.' : `No open projects in ${where}${o ? ` for ${o.owner}` : ''}.`}
          </p>
        ) : (
          list.map((x, i) => (
            <div
              key={x.id}
              className="animate-[rise-in_220ms_var(--ease-snappy)_both]"
              style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }}
            >
              <Button
                variant="bare"
                onClick={() => {
                  setOpen(open === x.id ? undefined : x.id)
                  setAsk('')
                }}
                aria-expanded={open === x.id}
                className={`flex w-full items-start gap-2.5 rounded-ctl px-2.5 py-2 text-left transition-colors ${open === x.id ? 'sel' : 'hover:bg-hover/60'}`}
              >
                <span className={`mt-1.5 size-2 shrink-0 rounded-full ${x.mine ? 'bg-accent' : 'bg-fg-4/40'}`} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-small font-medium text-fg-1">{x.name}</span>
                  <span className="block truncate text-micro text-fg-3">
                    {q.data?.source === 'github' ? (
                      (x.description ?? 'GitHub Project')
                    ) : (
                      <>
                        {x.mine ? 'You lead it' : `Led by ${x.lead ?? 'no one'}`}
                        {x.targetDate ? ` · due ${fmt(x.targetDate)}` : ''}
                      </>
                    )}
                  </span>
                </span>
                {x.mine && (
                  <span className="shrink-0 rounded-full bg-accent-soft px-1.5 py-px text-micro font-medium text-accent-text">
                    Yours
                  </span>
                )}
              </Button>
              {open === x.id && (
                <div className="mx-2 mb-2 mt-1 space-y-2 animate-[detail-in_160ms_var(--ease-snappy)]">
                  <textarea
                    value={ask}
                    onChange={(e) => setAsk(e.target.value)}
                    rows={3}
                    placeholder="What to add (optional): leave empty and it finds what is missing to reach the vision"
                    className="w-full resize-none rounded-ctl bg-surface-1 px-2.5 py-1.5 text-small text-fg-1 outline-none ring-1 ring-line placeholder:text-fg-4 focus:ring-accent/40"
                  />
                  <Btn
                    variant="primary"
                    icon={ArrowRight}
                    busy={busy === x.id}
                    onClick={() => onPlan(x, ask, q.data?.source ?? 'linear', o?.owner)}
                    disabled={!!busy}
                    why="none"
                    className="w-full disabled:opacity-50"
                  >
                    {q.data?.source === 'github'
                      ? 'Plan for it'
                      : `Plan into ${x.mine ? 'your project' : 'it: tickets only'}`}
                  </Btn>
                  {error?.key === x.id && <Why>{error.message}</Why>}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </aside>
  )
}

/**
 * The same pick for the new design, as a pane: its head, the organization and where it manages its work, a filter, and the
 * projects as one-line rows. A pressed project opens in place (what to add, and the one button), the way a row of the inbox does.
 */
export function ProjectPane({
  busy,
  error,
  onPlan,
}: {
  busy?: string
  error?: { key: string; message: string }
  onPlan: (x: LinearProject, ask: string, source: 'linear' | 'github', org?: string) => void
}) {
  const { orgsQ, setOrg, o, q, tracker, where, find, setFind, open, setOpen, ask, setAsk, list } = useProjects()
  const github = q.data?.source === 'github'
  return (
    <>
      <PaneHead>Or plan into a project</PaneHead>
      <div className="space-y-2 px-pane-pad pb-2">
        {(orgsQ.data?.length ?? 0) > 1 && o && (
          <Select
            size="md"
            look="ghost"
            label="Organization"
            value={o.owner}
            onChange={(v) => {
              setOrg(v)
              setFind('')
              setOpen(undefined)
            }}
            options={orgsQ.data!.map((x) => ({
              value: x.owner,
              label: x.owner,
              hint: x.personal ? 'You' : x.tracker === 'linear' ? 'Linear' : 'GitHub Projects',
            }))}
          />
        )}
        {o && (
          <Tabs
            size="md"
            label={`Where ${o.owner} manages its work`}
            value={o.tracker}
            onChange={(t) => void tracker.run(t)}
            options={[
              { id: 'linear', label: 'Linear' },
              { id: 'github', label: 'GitHub Projects' },
            ]}
          />
        )}
        <Why>{tracker.error}</Why>
        <SearchField value={find} onChange={setFind} label={`Find a project in ${where}`} />
      </div>
      <PaneScroll>
        {q.isLoading || orgsQ.isLoading ? (
          <SkeletonRows rows={6} size="2" />
        ) : q.error ? (
          <ErrorState
            quiet
            {...{ title: "Couldn't load the projects" }}
            error={q.error}
            retry={() => void q.refetch()}
          />
        ) : !list.length ? (
          <Empty
            quiet
            {...{ title: find ? 'No project matches' : `No open projects in ${where}${o ? ` for ${o.owner}` : ''}` }}
          />
        ) : (
          list.map((x) => (
            <div key={x.id}>
              <ListRow
                size="2"
                lead={<Dot tone={x.mine ? 'accent' : 'idle'} />}
                title={x.name}
                sub={
                  github
                    ? (x.description ?? 'GitHub Project')
                    : `${x.mine ? 'You lead it' : `Led by ${x.lead ?? 'no one'}`}${x.targetDate ? ` · due ${fmt(x.targetDate)}` : ''}`
                }
                slots={[
                  {
                    w: 40,
                    node: x.mine ? (
                      <Badge tone="accent" size="micro">
                        Yours
                      </Badge>
                    ) : undefined,
                  },
                ]}
                current={open === x.id}
                onClick={() => {
                  setOpen(open === x.id ? undefined : x.id)
                  setAsk('')
                }}
              />
              {open === x.id && (
                <div className="space-y-2 px-pane-pad pb-3 pt-1">
                  <textarea
                    value={ask}
                    onChange={(e) => setAsk(e.target.value)}
                    rows={3}
                    aria-label="What to add"
                    placeholder="What to add (optional): leave empty and it finds what is missing to reach the vision"
                    className="plan-inspect-text"
                  />
                  <p className="text-meta text-fg-3">
                    {github
                      ? 'Its description comes in as the plan’s context.'
                      : x.mine
                        ? 'You lead it: the plan may reshape its vision, applied when you accept it.'
                        : 'Someone else leads it: the plan only adds tickets.'}
                  </p>
                  <Button
                    variant="primary"
                    size="md"
                    icon={ArrowRight}
                    busy={busy === x.id}
                    onClick={() => onPlan(x, ask, q.data?.source ?? 'linear', o?.owner)}
                    disabled={!!busy}
                  >
                    {github ? 'Plan for it' : `Plan into ${x.mine ? 'your project' : 'it: tickets only'}`}
                  </Button>
                  {error?.key === x.id && <Why>{error.message}</Why>}
                </div>
              )}
            </div>
          ))
        )}
      </PaneScroll>
    </>
  )
}
