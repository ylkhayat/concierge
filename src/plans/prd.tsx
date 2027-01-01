import {
  ArrowUpRight,
  Ban,
  Check,
  CircleHelp,
  Clock,
  ExternalLink,
  Link2,
  Lock,
  Minus,
  MousePointerClick,
  PencilLine,
  Plus,
  Target,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { useState } from 'react'
import { useAct } from '../act.ts'
import { api, param, setParam } from '../lib.ts'
import { refresh } from '../query.ts'
import type { Plan } from '../../server/plans.ts'
import { Md } from '../components/Md.tsx'
import { Inline } from '../components/ActivityFeed.tsx'
import { Badge } from '../design/Badge.tsx'
import { Grid } from '../design/layout/Grid.tsx'
import { Outdated, RestChip, RestsPop, RestsScope, useRests, type Rest } from '../next/kit/Rests.tsx'
import { nudged, sharesOf, Split } from '../next/kit/Split.tsx'
import { TONE } from '../design/tone.ts'
import { HoverCard, Tip } from '../design/Tip.tsx'
import { Chip } from '../design/Chip.tsx'
import { Empty } from '../design/Empty.tsx'
import { Tabs } from '../components/Tabs.tsx'
import { ChallengeLine, ChallengePart } from './challenge.tsx'
import { openPlan } from './ties.tsx'
import { ActBtn, Button } from '../design/Button.tsx'
import { Stack } from '../design/layout/Stack.tsx'
import { Skeleton, SkeletonBox } from '../design/Skeleton.tsx'
import { Slot } from '../design/Slot.tsx'
import { useApi } from '../query.ts'

/**
 * The plan's agreement (server: prd.ts), in place of the board: Product's part, which wins, and the engineering decisions
 * added as they are settled. The document lives on the plan's Linear project; a rewrite of Product's part waits in the draft.
 */
export function PrdPanel({ p, say }: { p: Plan; say: (t: string) => unknown }) {
  const q = useApi<{
    url?: string
    at?: string
    linear: boolean
    product: string
    eng: string
    repo?: string
    reads?: string
    held?: { product: boolean; code: boolean; decisions: number }
    rests?: Rest[]
    stale?: boolean
  }>(`/plans/${p.id}/prd?v=${encodeURIComponent(p.at)}`, { staleTime: 30_000 })
  const d = q.data
  // the agreement written again from what it rests on now, or kept as it is (next/kit/Rests.tsx shows both)
  const update = useAct(() => api(`/plans/${p.id}/deps/refresh`, {}).then(() => refresh('/plans')))
  const keep = useAct(() => api(`/plans/${p.id}/deps/keep`, {}).then(() => q.refetch()))
  const drafted = p.scenario?.ops.findLast((o) => o.op === 'prd')
  // one part at a time, so nothing is scrolled past to reach another: what was agreed, how it stands to the code,
  // what engineering decided. It opens on the part that waits on you (a direction to choose), else on Product.
  const g = p.ground
  const [asked, setPartState] = useState<Part>(
    () => (PARTS.find((x) => x === param('apart')) as Part | undefined) ?? (g && !g.chosen ? 'code' : 'product'),
  )
  // (a challenge that came to nothing takes its part with it)
  const part = asked === 'challenge' && !p.challenge ? 'product' : asked
  const setPart = (x: Part) => {
    setPartState(x)
    setParam('apart', x)
  }
  const held = d?.linear && (d.held?.product || d.held?.code || !!d.held?.decisions)
  // the page's own shape (its head, its tabs, the part's lines), so what arrives lands on it
  const loading = (
    <Stack gap={3} aria-label="Loading the agreement">
      <SkeletonBox className="h-3 w-64" />
      <Skeleton lines={6} />
    </Stack>
  )
  return (
    <RestsScope
      rests={d?.rests ?? []}
      stale={!!d?.stale}
      what="agreement"
      busy={p.busy}
      update={async () => void (await update.run())}
      keep={async () => void (await keep.run())}
      go={(r) => {
        if (r.where?.properties) dispatchEvent(new CustomEvent(PLAN_PROPERTIES))
        else if (r.where?.plan) openPlan(r.where.plan)
        else if (r.where?.reread) void say('Read the code again and write where it stands.')
      }}
    >
      <div className="flex h-full min-h-0 flex-col">
        {/* the head stays: the parts, where it lives, and what it rests on. Only the part below it scrolls */}
        <div className="flex shrink-0 flex-col gap-2 border-b border-line px-pane-pad pb-2 pt-3">
          <div className="flex min-h-row-sm flex-wrap items-center gap-x-3 gap-y-1">
            <Tabs
              size="sm"
              label="Parts of the agreement"
              value={part}
              onChange={(v) => setPart(v as Part)}
              options={[
                { id: 'product', label: 'Product' },
                { id: 'code', label: g ? `Code · ${g.findings.length}` : 'Code' },
                { id: 'decisions', label: 'Decisions' },
                ...(p.challenge ? [{ id: 'challenge', label: 'Challenge' }] : []),
              ]}
            />
            <Outdated />
            {/* (the right of the line: what it rests on as one control, then where it is kept, in two words with the
                whole of it on hover: neither is ever cut, and nothing here scrolls sideways) */}
            <span className="ml-auto flex shrink-0 items-center gap-2">
              <RestsPop />
              <Tip
                text={
                  held
                    ? `Held here until you publish: ${[
                        d!.held!.product && 'Product’s part',
                        d!.held!.code && 'the code',
                        d!.held!.decisions && `${d!.held!.decisions} decision${d!.held!.decisions === 1 ? '' : 's'}`,
                      ]
                        .filter(Boolean)
                        .join(', ')}`
                    : d?.url
                      ? 'This is on the Linear project'
                      : d?.linear
                        ? 'It goes to Linear when you send it'
                        : 'Kept in Concierge for now'
                }
              >
                <Badge tone={held ? 'accent' : 'neutral'}>
                  {held ? 'Held until you send it' : d?.url ? 'In Linear' : d?.linear ? 'Not sent' : 'Kept here'}
                </Badge>
              </Tip>
              {d?.url && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={ExternalLink}
                  onClick={() => open(d.url, '_blank', 'noreferrer')}
                >
                  Open in Linear
                </Button>
              )}
            </span>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-pane-pad py-3">
          <Slot hold={false} state={q.isLoading ? 'loading' : 'ready'} loading={loading}>
            <div key={part} className="part-in">
              {part === 'product' && (
                <div className="pb-3 empty:hidden">
                  <ChallengeLine p={p} open={() => setPart('challenge')} />
                </div>
              )}
              {part === 'challenge' ? (
                <ChallengePart p={p} say={say} />
              ) : part === 'product' ? (
                drafted?.op === 'prd' ? (
                  <Stack gap={2}>
                    <p className="flex flex-wrap items-center gap-2 text-meta text-fg-3">
                      <Badge tone="accent">In the draft</Badge>
                      <span className="min-w-0 flex-1">
                        {drafted.why ? `${drafted.why}. ` : ''}Apply puts it in the plan; it reaches Linear when you
                        publish.
                      </span>
                    </p>
                    <Product text={drafted.product} p={p} />
                    {d?.product && (
                      <details className="text-meta text-fg-3">
                        <summary className="cursor-pointer">As agreed before</summary>
                        <Md text={d.product} />
                      </details>
                    )}
                  </Stack>
                ) : d?.product ? (
                  <Product text={d.product} p={p} />
                ) : (
                  <Empty
                    title="Nothing agreed yet"
                    hint="Product’s part is written from the conversation: the goal, the scope, what is left out."
                    action={
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={p.busy}
                        onClick={() => void say('Write down what we have agreed so far in the PRD.')}
                      >
                        Ask the planner to write it down
                      </Button>
                    }
                  />
                )
              ) : part === 'code' ? (
                <Ground p={p} say={say} repo={d?.repo} reads={d?.reads} />
              ) : d?.eng ? (
                <div className="type-reading">
                  <Md text={d.eng} />
                </div>
              ) : (
                <Empty
                  title="No decisions yet"
                  hint="What engineering decides while planning is kept here, each with its reason."
                />
              )}
            </div>
          </Slot>
        </div>
      </div>
    </RestsScope>
  )
}
const PARTS = ['product', 'code', 'decisions', 'challenge'] as const
type Part = (typeof PARTS)[number]

export const PLAN_PROPERTIES = 'concierge:plan-properties'

// --- another project named in the agreement ([[Name]], or the title of a plan here): a button to it
const MARK = /\[\[([^\]\n]{1,120})\]\]/g
/** The text as read: a marked name is its name, in bold. */
const plain = (t: string) => t.replace(MARK, '**$1**')
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const LINK = '#project:'
/**
 * Text that may name other projects: each name is a link where it stands in the sentence, never a button on a line of
 * its own. It opens the plan when there is one here; else it says what a click does ("draft", or "bring in" for a
 * project of the tracker) and makes a plan here for it: tied to the tracker's when it has one, nothing changed there
 * (it may not be yours), nothing sent anywhere.
 */
function Named({ text, p, className }: { text: string; p: Plan; className?: string }) {
  const all = useApi<{ plans: { id: string; title: string }[] }>('/plans', { staleTime: 30_000 }).data?.plans ?? []
  const marked = [...text.matchAll(MARK)].map((m) => m[1].trim())
  const here = all.filter(
    (x) => x.id !== p.id && x.title.length > 3 && text.toLowerCase().includes(x.title.toLowerCase()),
  )
  const names = [...new Set([...marked, ...here.map((x) => x.title)].map((n) => n.toLowerCase()))]
    .map((n) => [...marked, ...here.map((x) => x.title)].find((x) => x.toLowerCase() === n)!)
    .filter((n) => !same(n, p.title))
    .slice(0, 6)
  const planOf = (n: string) => all.find((x) => same(x.title, n) && x.id !== p.id)
  const unknown = names.filter((n) => !planOf(n))
  const tracker = useApi<{ source: string; projects: { id: string; name: string }[] }>(
    unknown.length ? `/plans/projects${p.org ? `?org=${encodeURIComponent(p.org)}` : ''}` : undefined,
    { staleTime: 5 * 60_000 },
  ).data
  const extOf = (n: string) => tracker?.projects.find((x) => same(x.name, n))?.id
  const make = useAct(async (name: string) => {
    const about = { title: name, brief: `Named in the agreement of “${p.title}”.`, org: p.org, repo: p.repo }
    const made = (await api('/plans', about)) as Plan
    const project = extOf(name)
    if (project) await api(`/plans/${made.id}/project`, { project }).catch(() => {})
    await refresh('/plans')
    openPlan(made.id)
  })
  if (!names.length) return <Md text={plain(text)} className={className} />
  // each name, where it stands (marked first, then bare), becomes a reference the page draws itself
  const linkOf = (n: string) => `[${n}](${LINK}${encodeURIComponent(n)})`
  const esc = (n: string) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  let out = text.replace(MARK, (_, n: string) => (names.some((x) => same(x, n)) ? linkOf(n.trim()) : `**${n}**`))
  for (const n of names)
    out = out.replace(new RegExp(`(?<![\\[\\w])${esc(n)}(?![\\w\\]]|[^\\[\\]]*\\]\\()`, 'i'), () => linkOf(n))
  return (
    <>
      <Md
        text={out}
        className={className}
        link={(href) => {
          const at = href.indexOf(LINK)
          if (at < 0) return undefined
          const name = decodeURIComponent(href.slice(at + LINK.length))
          const plan = planOf(name),
            ext = !!extOf(name)
          const Icon = plan ? ArrowUpRight : ext ? Link2 : PencilLine
          const where = tracker?.source === 'github' ? 'GitHub' : 'Linear'
          return (
            <HoverCard
              into={false}
              card={
                // the kit's card shape (StateBadge): a head that names it and says what it is, a line of what it
                // means, and what a click does at its foot
                <span className="flex flex-col">
                  <span className="flex items-center gap-2 border-b border-line px-3 py-2">
                    <Icon aria-hidden className="size-3.5 shrink-0 text-fg-3" />
                    <span className="min-w-0 flex-1 truncate text-small font-medium text-fg-1">{name}</span>
                    <Badge tone={plan ? 'ok' : ext ? 'run' : 'idle'}>
                      {plan ? 'Plan here' : ext ? `In ${where}` : 'Not started'}
                    </Badge>
                  </span>
                  <span className="px-3 py-2 text-meta text-fg-2">
                    {plan
                      ? 'Another plan in Concierge, named in this agreement.'
                      : ext
                        ? `A project in ${where} with no plan here yet. It may not be yours: bringing it in changes nothing there.`
                        : 'No project by this name yet, here or in the tracker. A draft stays in Concierge until you publish it.'}
                  </span>
                  <span className="flex items-center gap-1.5 border-t border-line px-3 py-1.5 text-meta text-fg-3">
                    <MousePointerClick aria-hidden className="size-3.5 shrink-0" />
                    {plan ? 'Click to open it' : ext ? 'Click to bring it in' : 'Click to draft it'}
                  </span>
                </span>
              }
            >
              <Chip
                look="ghost"
                className="align-middle ring-1 ring-line-strong"
                icon={Icon}
                disabled={make.pending}
                onClick={() => (plan ? openPlan(plan.id) : void make.run(name))}
              >
                {name}
              </Chip>
            </HoverCard>
          )
        }}
      />
      {make.error && <p className="text-meta text-fail-text">{make.error}</p>}
    </>
  )
}

// --- Product's part, read as its sections: each a card, the ones that set a limit told apart by colour and icon
type Look = { tone?: 'fail' | 'wait' | 'accent' | 'run' | 'ok'; icon?: LucideIcon }
const LOOKS: [RegExp, Look][] = [
  [/out of scope|non[- ]?goals?|not doing|won.?t do/i, { tone: 'fail', icon: Ban }],
  [/\blater\b|not now|deferred|after (the )?first/i, { tone: 'wait', icon: Clock }],
  [/still open|open questions?|to be decided|unknowns?/i, { tone: 'accent', icon: CircleHelp }],
  [/depends on|dependenc/i, { tone: 'run', icon: Link2 }],
  [/constraints?|rules|limits/i, { icon: Lock }],
  [/users?|personas?|who it is for/i, { icon: Users }],
  [/scope|first release|agreed|checkpoints/i, { tone: 'ok', icon: Check }],
]
/** The text cut at its top headings: what stands before the first, then each section with its title. */
export function sectionsOf(md: string): { lead: string; parts: { title: string; body: string }[] } {
  const depth = Math.min(...[...md.matchAll(/^(#{1,4}) +\S/gm)].map((m) => m[1].length))
  if (!Number.isFinite(depth)) return { lead: md.trim(), parts: [] }
  const cut = md.split(new RegExp(`^#{${depth}} +(.+)$`, 'm'))
  const parts = []
  for (let i = 1; i < cut.length; i += 2) parts.push({ title: cut[i].trim(), body: (cut[i + 1] ?? '').trim() })
  return { lead: cut[0].trim(), parts }
}
function Product({ text, p }: { text: string; p: Plan }) {
  const { lead, parts } = sectionsOf(text)
  // what limits the plan and is set somewhere: its own properties (appetite, method, repository) and the workspace's rules
  const set = useRests().rests.filter((r) => r.kind === 'plan-set' || r.kind === 'rules')
  if (!parts.length) return <Md text={text} />
  // the goal (or the problem) leads, as the one sentence to read; the rest are plain rows, a property each: its name
  // with a small icon in the colour of what it means (left out, later, still open), its content beside it. No fills:
  // the colour is in the mark, the page stays calm.
  const first = /^(goal|problem|outcome|why)\b/i.test(parts[0].title) ? parts[0] : undefined
  const rows = first ? parts.slice(1) : parts
  return (
    <div className="@container flex flex-col gap-3">
      {lead && <Md text={plain(lead)} />}
      {first && (
        <div className="type-reading text-fg-1">
          <p className="mb-0.5 flex items-center gap-1.5 text-meta font-medium text-fg-3">
            <Target aria-hidden className="size-3.5" />
            {first.title}
          </p>
          <Named text={first.body} p={p} />
        </div>
      )}
      {!!rows.length && (
        <dl className="flex flex-col divide-y divide-line border-y border-line">
          {rows.map((c, i) => {
            const look = LOOKS.find(([re]) => re.test(c.title))?.[1] ?? {}
            const Icon = look.icon
            return (
              <div key={`${c.title}${i}`} className="flex flex-col gap-x-4 gap-y-0.5 py-1.5 @mid:flex-row">
                <dt className="flex shrink-0 items-center gap-1.5 self-start text-meta font-medium text-fg-2 @mid:w-36 @mid:pt-0.5">
                  {Icon && (
                    <Icon
                      aria-hidden
                      className={`size-3.5 shrink-0 ${look.tone ? TONE[look.tone].text : 'text-fg-4'}`}
                    />
                  )}
                  {c.title}
                </dt>
                <dd className="min-w-0 flex-1 text-meta text-fg-2">
                  <Named text={c.body || '_Nothing yet._'} p={p} className="prose-dense" />
                  {/* the constraints that are settings: each a way to where it is changed */}
                  {/constraints?|rules|limits/i.test(c.title) && !!set.length && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {set.map((r) => (
                        <RestChip key={r.id} r={r} />
                      ))}
                    </div>
                  )}
                </dd>
              </div>
            )
          })}
        </dl>
      )}
    </div>
  )
}

// how the plan stands to the code, in the order that matters to read: what it goes against first, what it keeps last
const KIND = {
  changes: { label: 'Changes', tone: 'wait', says: 'The code goes another way today' },
  blocks: { label: 'In the way', tone: 'fail', says: 'To deal with first' },
  missing: { label: 'Adds', tone: 'run', says: 'Not in the code yet' },
  exists: { label: 'Builds on', tone: 'ok', says: 'Kept as it is' },
} as const
// (what is in the way comes first: it is dealt with before anything else)
const ORDER = ['blocks', 'changes', 'missing', 'exists'] as const
// a name from the code written bare in a sentence (a file, a path, a snake_case name) reads as code
const CODEISH =
  /(?<![`\w/.-])((?:[\w.-]+\/)+[\w.-]+|[\w-]+\.(?:py|tsx?|jsx?|mjs|md|json|ya?ml|sql|go|rs|rb|java|kt|swift|css|html|sh|toml)|[a-z]+(?:_[a-z0-9]+)+)(?![`\w/-])/g
const coded = (t: string) =>
  t
    .split(/(`[^`\n]+`)/)
    .map((part) => (part.startsWith('`') ? part : part.replace(CODEISH, '`$1`')))
    .join('')

/** A file a finding rests on: its folder and name (the whole path on hover), a link to it on the repository's default branch. */
function FileRef({ path, repo }: { path: string; repo?: string }) {
  const parts = path.split('/'),
    name = parts.pop()!,
    dir = parts.at(-1)
  const inside = (
    <>
      {dir && (
        <span className="text-fg-4">
          {parts.length > 1 ? '…/' : ''}
          {dir}/
        </span>
      )}
      {name}
    </>
  )
  const cls = 'rounded bg-fill px-1.5 py-0.5 font-mono text-micro text-fg-2'
  return (
    <Tip text={path}>
      {repo && /^[\w.-]+\/[\w.-]+$/.test(repo) ? (
        <a
          href={`https://github.com/${repo}/blob/HEAD/${path}`}
          target="_blank"
          rel="noreferrer"
          className={`${cls} transition-colors hover:bg-fill-strong hover:text-fg-1`}
        >
          {inside}
        </a>
      ) : (
        <span className={cls}>{inside}</span>
      )}
    </Tip>
  )
}

/**
 * Where the code stands for this plan (server: planGround.ts): what the planner read before any ticket, each finding
 * with its files and the tickets that came from it, then the directions. Choosing one is what lets tickets be drafted.
 */
function Ground({ p, say, repo, reads }: { p: Plan; say: (t: string) => unknown; repo?: string; reads?: string }) {
  const g = p.ground
  const reread = useAct(
    async () => void (await say('The code moved since you read it. Read those files again and write where it stands.')),
  )
  const first = useAct(
    async () => void (await say('Read the repository for this brief and write where the code stands.')),
  )
  const ways = useAct(
    async () =>
      void (await say(
        'Give the directions to choose between for what you found in the code: the shortest, and one that keeps more control.',
      )),
  )
  if (!g)
    return (
      <section>
        <p className="mb-1.5 label text-fg-4">Where the code stands</p>
        {reads ? (
          <Stack gap={2} align="start">
            <p className="text-small text-fg-3">
              {p.busy ? 'The planner is working. ' : 'Not read yet. '}The planner reads{' '}
              <code className="rounded bg-fill px-1 py-px font-mono text-meta text-fg-2">{reads}</code> and writes what
              is there, what is missing and the ways to go. Another repository is set in the plan&apos;s properties.
            </p>
            <Button variant="primary" size="sm" act={first} disabled={p.busy}>
              Read the code
            </Button>
          </Stack>
        ) : (
          <p className="text-small text-fg-3">
            {repo
              ? `${repo} is not checked out on this machine, so its code cannot be read here.`
              : 'This plan has no repository. Set one in its properties to plan from the code.'}
          </p>
        )}
      </section>
    )
  const tickets = (f: string) => p.nodes.filter((n) => n.from === f)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const files = new Set(g.findings.flatMap((f) => f.files)).size
  const where = reads ?? repo
  return (
    <section>
      <p className="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="label text-fg-4">Where the code stands</span>
        <span className="text-meta text-fg-4">
          {g.findings.length} finding{g.findings.length === 1 ? '' : 's'} in {files} file{files === 1 ? '' : 's'}, read
          at <code className="font-mono">{g.sha.slice(0, 9)}</code>
        </span>
      </p>
      {!!g.moved?.length && (
        <p className="mb-2 flex flex-wrap items-center gap-2 rounded-ctl bg-accent-soft/60 px-2.5 py-1.5 text-meta text-fg-2">
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            Changed since:
            {g.moved.slice(0, 4).map((f) => (
              <FileRef key={f} path={f} repo={where} />
            ))}
            {g.moved.length > 4 ? `and ${g.moved.length - 4} more` : ''}
          </span>
          <Button variant="outline" size="sm" act={reread}>
            Read again
          </Button>
        </p>
      )}
      <Stack gap={4} className="@container">
        <Directions p={p} g={g} ways={ways} />
        <div>
          <p className="mb-2 text-small font-semibold text-fg-1">The plan against the code</p>
          {/* (a board: one column per kind, which says the kind once; a card is only the finding, what the plan does
              about it, and its files. As many columns as the pane holds; in a narrow one they are a list of groups) */}
          <Grid gap={4} align="start">
            {ORDER.filter((k) => g.findings.some((f) => f.kind === k)).map((k) => {
              const of = g.findings.filter((f) => f.kind === k)
              return (
                <section key={k} className="min-w-0">
                  <Tip text={KIND[k].says}>
                    <h4 className="mb-1.5 inline-flex items-center gap-2 text-small font-medium text-fg-1">
                      <span aria-hidden className={`size-1.5 rounded-full ${TONE[KIND[k].tone].dot}`} />
                      {KIND[k].label}
                      <span className="font-normal text-fg-4">{of.length}</span>
                    </h4>
                  </Tip>
                  <Stack as="ul" gap={2}>
                    {of.map((f) => (
                      <li
                        key={f.id}
                        className="flex min-w-0 flex-col gap-1 rounded-ctl bg-surface-1 px-2.5 py-2 text-meta shadow-e1"
                      >
                        <p className="text-fg-1">
                          <Inline text={coded(f.text)} />
                        </p>
                        {f.plan && (
                          <p className="text-fg-3">
                            <Inline text={coded(f.plan)} />
                          </p>
                        )}
                        {(!!f.files.length || !!tickets(f.id).length) && (
                          <p className="flex flex-wrap items-center gap-1 pt-0.5">
                            {tickets(f.id).map((n) => (
                              <Badge key={n.id} tone="accent">
                                {n.short ?? n.title}
                              </Badge>
                            ))}
                            {(open[f.id] ? f.files : f.files.slice(0, 1)).map((x) => (
                              <FileRef key={x} path={x} repo={where} />
                            ))}
                            {f.files.length > 1 && (
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-expanded={!!open[f.id]}
                                tip={open[f.id] ? 'Show the first file only' : 'Show every file'}
                                onClick={() => setOpen((o) => ({ ...o, [f.id]: !o[f.id] }))}
                              >
                                {open[f.id] ? 'Less' : `+${f.files.length - 1}`}
                              </Button>
                            )}
                          </p>
                        )}
                      </li>
                    ))}
                  </Stack>
                </section>
              )
            })}
          </Grid>
        </div>
      </Stack>
    </section>
  )
}

/**
 * The ways to go, which are not exclusive: one bar holds their shares, and its dividers move them (two parts trade, the
 * whole stays 100). Each way is a row under it with its own share, stepped from the row too. It starts from what you
 * set, else from the planner's own split, else all on the first. One button drafts the tickets for the split.
 */
function Directions({ p, g, ways }: { p: Plan; g: NonNullable<Plan['ground']>; ways: ReturnType<typeof useAct> }) {
  const ds = g.directions.slice(0, 4) // (more ways than this is a planner that has not chosen)
  const leans = ds.some((d) => d.lean !== undefined)
  const byId = (v: number[]) => Object.fromEntries(ds.map((d, i) => [d.id, v[i]]))
  const lean = byId(ds.map((d) => d.lean ?? 0))
  const start = g.mix
    ? byId(ds.map((d) => g.mix![d.id] ?? 0))
    : g.chosen
      ? byId(ds.map((d) => (d.id === g.chosen ? 100 : 0)))
      : leans
        ? lean
        : byId(ds.map((_, i) => (i === 0 ? 100 : 0)))
  const sharesIn = (w: Record<string, number>) => byId(sharesOf(ds.map((d) => w[d.id] ?? 0)))
  const was = sharesIn(start),
    would = sharesIn(lean)
  const [share, setShare] = useState<Record<string, number>>(was)
  const moved = ds.some((d) => share[d.id] !== was[d.id])
  const offLean = leans && ds.some((d) => share[d.id] !== would[d.id])
  const any = ds.some((d) => share[d.id] > 0)
  const many = ds.length > 1
  const even = byId(sharesOf(ds.map(() => 1)))
  const isEven = ds.every((d) => share[d.id] === even[d.id])
  if (!ds.length)
    return (
      <Stack gap={2} align="start">
        <p className="text-small font-semibold text-fg-1">No directions yet</p>
        <Button variant="primary" size="sm" act={ways} disabled={p.busy}>
          Ask for directions
        </Button>
      </Stack>
    )
  return (
    <div className="rounded-card bg-surface-1 shadow-e1">
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-3 pt-2.5 pb-2">
        <span className="text-small font-semibold text-fg-1">{g.chosen ? 'Direction' : 'Choose the direction'}</span>
        <span className="text-meta text-fg-4">
          {many ? 'They can be mixed: drag a divider, or step a share. ' : ''}
          {g.chosen ? 'Tickets are drafted for this split.' : 'No ticket is drafted until you confirm.'}
        </span>
      </p>
      {many && (
        <div className="px-3 pb-2.5">
          <Split
            label="Effort between the directions"
            parts={ds.map((d) => ({ id: d.id, label: d.title }))}
            value={share}
            onChange={setShare}
            disabled={p.busy}
          />
        </div>
      )}
      {/* (a way is a row: its name, what it is, what it prepares, its share. In a narrow pane the share stays beside
          the name and the rest goes under) */}
      <ul>
        {ds.map((d) => {
          const v = share[d.id] ?? 0
          return (
            <li
              key={d.id}
              className="flex flex-wrap items-start gap-x-4 gap-y-1 border-t border-line px-3 py-2.5 text-meta"
            >
              <p
                className={`order-1 min-w-0 flex-1 text-small font-medium text-fg-1 transition-opacity @wide:w-56 @wide:flex-none ${v > 0 ? '' : 'opacity-50'}`}
              >
                <Inline text={d.title} />
              </p>
              <div
                className={`order-3 flex min-w-0 basis-full flex-col gap-1 transition-opacity @wide:order-2 @wide:flex-1 @wide:basis-0 ${v > 0 ? '' : 'opacity-50'}`}
              >
                {d.how && (
                  <p className="text-fg-2">
                    <Inline text={coded(d.how)} />
                  </p>
                )}
                {(
                  [
                    ['Cost', d.cost],
                    ['Leaves', d.leaves],
                    ['Prepares', d.serves],
                  ] as const
                )
                  .filter(([, t]) => t)
                  .map(([k, t]) => (
                    <div key={k} className="flex gap-2 text-fg-3">
                      <span className="shrink-0 text-fg-4">{k}</span>
                      <span className="min-w-0">
                        {k === 'Prepares' ? (
                          <Named text={t!} p={p} className="prose-dense" />
                        ) : (
                          <Inline text={coded(t!)} />
                        )}
                      </span>
                    </div>
                  ))}
              </div>
              {many && (
                <div className="order-2 flex shrink-0 items-center gap-0.5 @wide:order-3">
                  {/* (what the planner would give it, beside what you give it: always there, so nothing moves) */}
                  {leans && <span className="mr-2 text-fg-4">planner {would[d.id] ?? 0}%</span>}
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={Minus}
                    label={`Less of ${d.title}`}
                    disabled={p.busy || v === 0}
                    onClick={() => setShare((s) => nudged(s, d.id, -5))}
                  />
                  <output className="w-10 text-center text-small font-medium tabular-nums text-fg-1">{v}%</output>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={Plus}
                    label={`More of ${d.title}`}
                    disabled={p.busy || v === 100}
                    onClick={() => setShare((s) => nudged(s, d.id, 5))}
                  />
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {/* (the row is always there: a weight moved turns its buttons on, nothing appears or leaves) */}
      {
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2">
          <ActBtn
            variant="primary"
            size="sm"
            icon={Check}
            disabled={p.busy || !any || (!!g.chosen && !moved)}
            tip={
              !any
                ? 'Give at least one way some weight'
                : g.chosen && !moved
                  ? 'Tickets are drafted for this split. Move a weight to change it.'
                  : undefined
            }
            run={() => api(`/plans/${p.id}/direction`, { mix: share }).then(() => refresh('/plans'))}
          >
            {g.chosen ? 'Draft tickets for the new split' : 'Draft tickets for this split'}
          </ActBtn>
          <Button variant="ghost" size="sm" disabled={!moved} onClick={() => setShare(was)}>
            Reset
          </Button>
          {many && (
            <Button
              variant="ghost"
              size="sm"
              disabled={isEven || p.busy}
              tip={isEven ? 'They are equal now' : 'Give every direction the same share'}
              onClick={() => setShare(even)}
            >
              Equal shares
            </Button>
          )}
          {leans && many && (
            <Button
              variant="ghost"
              size="sm"
              disabled={!offLean || p.busy}
              tip={offLean ? 'Set the weights the planner would choose' : 'This is the planner’s split'}
              onClick={() => setShare(would)}
            >
              Use the planner’s split
            </Button>
          )}
        </div>
      }
    </div>
  )
}
