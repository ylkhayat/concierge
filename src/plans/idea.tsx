// Ideas (server/ideas.ts): a thought kept here before it is a project. Say it rough in the one chat box, in the context it is
// for (a workspace: Bliro, personal…); the agent shapes it with you, keeps its brief, says how big it looks, and nothing
// leaves Concierge until you make it a project or an initiative, then "Put in Linear" like any plan.
import { ArrowLeft, ArrowRight, Lightbulb, Target } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { Plan } from '../../server/plans.ts'
import type { Activity } from '../../server/runner.ts'
import { useAct } from '../act.ts'
import { ActivityFeed } from '../components/ActivityFeed.tsx'
import { NextSteps } from '../components/NextSteps.tsx'
import { Btn, Button, Why } from '../design/Button.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { api } from '../lib.ts'
import { useBasic } from '../level.ts'
import { useRegisterDock } from '../next/dock/register.ts'
import { PageHead } from '../next/kit/PageHead.tsx'
import { MODES } from '../next/work/chatModes.ts'
import { useMine } from '../mine.ts'
import { refresh, remember, useApi } from '../query.ts'
import { Pick } from '../ui/Pick.tsx'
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
  const hello = useAct((id: string, text: string) => api(`/plans/${id}/say`, { text }) as Promise<Plan>, {
    onError: (e) => toast(`The idea is kept, but the agent did not start: ${e.message}`, 'error'),
  })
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
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <Lightbulb aria-hidden className="size-7 text-accent-text" />
      <p className="text-body font-semibold text-fg-1">Keep an idea here first</p>
      <p className="max-w-sm text-small text-fg-3">
        Say it rough in the box below. You shape it with the agent; nothing goes to{' '}
        {c.chosen ? where(c.chosen) : 'a tracker'} until you make it a project.
      </p>
      {/* its row is kept whether the contexts have come or not: nothing moves when they do */}
      <div className="flex h-24 flex-col items-center gap-1.5">
        {c.list.length > 0 && (
          <>
            <span className="text-meta text-fg-3">For</span>
            <Pick
              label="The context this idea is for"
              value={c.chosen?.owner ?? ''}
              onChange={c.set}
              options={c.list.map((o) => ({ value: o.owner, label: o.owner, hint: where(o) }))}
            />
            {c.repos.length > 0 && (
              <Pick
                label="The repository this idea is for"
                value={c.repo ?? ''}
                onChange={c.setRepo}
                options={c.repos.map((r) => ({ value: r, label: r.split('/').pop()! }))}
              />
            )}
          </>
        )}
      </div>
    </div>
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
  onBack,
  onMade,
  onFolded,
}: {
  id: string
  toast: Toast
  initiatives: Summary[]
  onBack?: () => void
  /** the idea became a plan: the page shows it as one */
  onMade: () => void
  /** the idea was folded into a project: the page shows that project */
  onFolded: (id: string) => void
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
      if (r.idea?.dropped) onBack?.()
    },
  })
  useRegisterDock({
    id: `ideas:${id}`,
    key,
    mode: MODES.plan,
    label: 'Idea',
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
  if (!p) return <div aria-busy="true" className="min-h-0 flex-1" />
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
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHead
        name={p.title}
        sub={`Idea${p.org ? ` · ${p.org}` : ''}${p.costUsd ? ` · $${p.costUsd.toFixed(2)}` : ''}`}
        primary={
          idea &&
          (folding ? (
            <Btn
              variant="primary"
              icon={ArrowRight}
              busy={fold.pending}
              disabled={!!p.busy}
              onClick={() => void fold.run(target.id).then((r) => r && onFolded(target.id))}
              why="none"
            >
              {effect === 'reshape' ? 'Reshape' : 'Add to'} “
              {target.title.length > 28 ? `${target.title.slice(0, 27)}…` : target.title}”
            </Btn>
          ) : (
            <Btn
              variant="primary"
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
      />
      {onBack && (
        <div className="shrink-0 px-3 pt-1">
          <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={onBack}>
            All plans
          </Button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-190 space-y-4 px-5 py-4">
          <section aria-label="The idea" className="space-y-2 rounded-ctl bg-fill px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-meta font-medium text-fg-3">The brief</span>
              {size && (
                <span className="rounded-full bg-accent-soft px-2 py-px text-micro font-medium text-accent-text">
                  {SIZE[size]}
                </span>
              )}
              {p.busy && <Spinner size="xs" className="text-run-text" />}
            </div>
            <p className="whitespace-pre-wrap text-small text-fg-1">{p.brief || 'Nothing yet.'}</p>
            {idea?.why && <p className="text-meta text-fg-3">{idea.why}</p>}
            {/* what it is about, if it is about a project that exists: where that stands decides how much a change costs */}
            {target && effect && (
              <p className="text-small text-fg-1">
                {effect === 'supplement' ? 'Adds to' : effect === 'reshape' ? 'Reshapes' : 'Stands apart from'}{' '}
                <span className="font-medium">{target.title}</span>
                <span className="text-fg-3">
                  {' '}
                  · {published ? 'published: its tickets are in the tracker' : 'still a draft: free to change'}
                </span>
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {projects.length > 0 && (
                <select
                  aria-label="The project it is about"
                  value={idea?.about ?? ''}
                  onChange={(e) =>
                    void about.run(e.target.value || null, e.target.value ? (effect ?? 'supplement') : undefined)
                  }
                  className="field max-w-72 text-small"
                >
                  <option value="">About no project</option>
                  {projects.map((x) => (
                    <option key={x.id} value={x.id}>
                      About {x.title} · {x.made ? 'published' : 'draft'}
                    </option>
                  ))}
                </select>
              )}
              {target && (
                <Pick
                  label="What it does to the project"
                  value={effect ?? 'supplement'}
                  onChange={(v) => void about.run(target.id, v)}
                  options={[
                    { value: 'supplement', label: 'Adds to it' },
                    { value: 'reshape', label: 'Reshapes it' },
                    { value: 'separate', label: 'Separate' },
                  ]}
                />
              )}
              {size !== 'initiative' && !folding && inside.length > 0 && (
                <select
                  aria-label="Part of an initiative"
                  value={into ?? ''}
                  onChange={(e) => setInto(e.target.value || undefined)}
                  className="field max-w-72 text-small"
                >
                  <option value="">Not part of an initiative</option>
                  {inside.map((x) => (
                    <option key={x.id} value={x.id}>
                      Part of {x.title}
                    </option>
                  ))}
                </select>
              )}
              {size === 'initiative' ? (
                <Btn
                  variant="outline"
                  size="sm"
                  disabled={!!p.busy || promote.pending}
                  onClick={() => void promote.run('project')}
                  why="none"
                >
                  Make it one project instead
                </Btn>
              ) : (
                <Btn
                  variant="outline"
                  size="sm"
                  disabled={!!p.busy || promote.pending}
                  onClick={() => void promote.run(target ? 'project' : 'initiative')}
                  why="none"
                >
                  {target ? 'Make it a project of its own' : 'Make it an initiative'}
                </Btn>
              )}
              <Button variant="ghost" size="sm" onClick={() => void drop.run(true)}>
                Set aside
              </Button>
            </div>
            <Why>{promote.error ?? fold.error ?? drop.error}</Why>
          </section>
          {feed.length > 0 && <ActivityFeed feed={feed} live={!!p.busy} toast={toast} pin={false} />}
          {asks.map((a, i) => (
            <div key={i} className="space-y-1.5">
              <p className="text-small font-medium text-fg-1">{a.q}</p>
              <Pick
                label={a.q}
                value={a.pick ?? -1}
                onChange={(j) => void say.run(`${a.q} ${a.options[j]}`)}
                options={a.options.map((o, j) => ({ value: j, label: o }))}
              />
            </div>
          ))}
          {suggest.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {suggest.map((s) => (
                <Button key={s} variant="ghost" size="sm" onClick={() => void say.run(s)}>
                  {s}
                </Button>
              ))}
            </div>
          )}
          {p.error && <Why>{p.error}</Why>}
        </div>
      </div>
    </div>
  )
}
