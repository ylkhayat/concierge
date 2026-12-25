import { Ban, Check, CircleHelp, Clock, ExternalLink, Link2, Lock, Target, Users, type LucideIcon } from 'lucide-react'
import { useAct } from '../act.ts'
import { api } from '../lib.ts'
import { refresh } from '../query.ts'
import type { Plan } from '../../server/plans.ts'
import { Md } from '../components/Md.tsx'
import { Inline } from '../components/ActivityFeed.tsx'
import { Badge } from '../design/Badge.tsx'
import { Grid } from '../design/layout/Grid.tsx'
import { Tip } from '../design/Tip.tsx'
import { TONE } from '../design/tone.ts'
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
  }>(`/plans/${p.id}/prd?v=${encodeURIComponent(p.at)}`, { staleTime: 30_000 })
  const d = q.data
  const drafted = p.scenario?.ops.findLast((o) => o.op === 'prd')
  // the page's own shape (its title line, the two cards), so what arrives lands on it
  const loading = (
    <Stack gap={3} aria-label="Loading the PRD">
      <div className="flex h-7 items-center">
        <SkeletonBox className="h-5 w-16" />
      </div>
      {[4, 3].map((lines) => (
        <section key={lines} className="card px-3.5 py-3">
          <SkeletonBox className="mb-2 h-3 w-48" />
          <Skeleton lines={lines} />
        </section>
      ))}
    </Stack>
  )
  return (
    <div className="h-full overflow-y-auto px-pane-pad py-4">
      {/* (the pane holds the place: only the state shown takes room) */}
      <Slot hold={false} state={q.isLoading ? 'loading' : 'ready'} loading={loading}>
        <Stack gap={3}>
          <div className="flex h-7 items-center gap-3">
            <h2 className="type-heading">Agreement</h2>
            <span className="min-w-0 truncate text-meta text-fg-3">
              {d?.url ? 'On the Linear project' : d?.linear ? 'Goes to Linear when first written' : 'Kept here for now'}
            </span>
            {d?.url && (
              <a
                href={d.url}
                target="_blank"
                rel="noreferrer"
                className="ml-auto inline-flex items-center gap-1 text-meta font-medium text-accent-text hover:underline"
              >
                Open in Linear
                <ExternalLink className="size-3" />
              </a>
            )}
          </div>
          {d?.linear && (d.held?.product || d.held?.code || !!d.held?.decisions) && (
            <p className="flex flex-wrap items-center gap-2 rounded-ctl bg-accent-soft/60 px-2.5 py-1.5 text-meta text-fg-2">
              <span className="min-w-0 flex-1">
                Held in Concierge, not in Linear yet:{' '}
                {[
                  d.held.product && 'Product’s part',
                  d.held.code && 'where the code stands',
                  d.held.decisions && `${d.held.decisions} decision${d.held.decisions === 1 ? '' : 's'}`,
                ]
                  .filter(Boolean)
                  .join(', ')}
                . Nothing is written until you publish.
              </span>
              <ActBtn
                variant="outline"
                size="sm"
                run={() => api(`/plans/${p.id}/prd/publish`, {}).then(() => refresh('/plans'))}
                className="shrink-0"
              >
                Publish to Linear
              </ActBtn>
            </p>
          )}
          <section className="card px-3.5 py-3">
            <p className="mb-1.5 label text-fg-4">
              Product: what we agreed <span className="ml-1 normal-case tracking-normal text-fg-4">· wins</span>
            </p>
            {drafted?.op === 'prd' ? (
              <>
                <p className="mb-2 flex flex-wrap items-center gap-2 text-meta text-fg-3">
                  <Badge tone="accent">In the draft</Badge>
                  <span className="min-w-0 flex-1">
                    {drafted.why ? `${drafted.why}. ` : ''}Apply puts it in the plan; it reaches Linear when you
                    publish.
                  </span>
                </p>
                <Product text={drafted.product} />
                {d?.product && (
                  <details className="mt-2 text-meta text-fg-3">
                    <summary className="cursor-pointer">As agreed before</summary>
                    <Md text={d.product} />
                  </details>
                )}
              </>
            ) : d?.product ? (
              <Product text={d.product} />
            ) : (
              <Stack gap={2} align="start">
                <p className="text-small text-fg-3">Nothing agreed yet.</p>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={p.busy}
                  onClick={() => void say('Write down what we have agreed so far in the PRD.')}
                >
                  Ask the planner to write it down
                </Button>
              </Stack>
            )}
          </section>
          <Ground p={p} say={say} repo={d?.repo} reads={d?.reads} />
          <section className="card px-3.5 py-3">
            <p className="mb-1.5 label text-fg-4">Engineering decisions</p>
            {d?.eng ? <Md text={d.eng} /> : <p className="text-small text-fg-3">None yet.</p>}
          </section>
        </Stack>
      </Slot>
    </div>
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
// whole class names (Tailwind ships only what it reads)
const TINT = {
  fail: 'bg-fail/8 ring-fail/30',
  wait: 'bg-wait/8 ring-wait/30',
  accent: 'bg-accent-soft/50 ring-accent/40',
  run: 'bg-run/8 ring-run/30',
  ok: 'bg-ok/8 ring-ok/30',
} as const
/** The text cut at its top headings: what stands before the first, then each section with its title. */
export function sectionsOf(md: string): { lead: string; parts: { title: string; body: string }[] } {
  const depth = Math.min(...[...md.matchAll(/^(#{1,4}) +\S/gm)].map((m) => m[1].length))
  if (!Number.isFinite(depth)) return { lead: md.trim(), parts: [] }
  const cut = md.split(new RegExp(`^#{${depth}} +(.+)$`, 'm'))
  const parts = []
  for (let i = 1; i < cut.length; i += 2) parts.push({ title: cut[i].trim(), body: (cut[i + 1] ?? '').trim() })
  return { lead: cut[0].trim(), parts }
}
function Product({ text }: { text: string }) {
  const { lead, parts } = sectionsOf(text)
  if (!parts.length) return <Md text={text} />
  // the goal (or the problem) leads, whole width and plain; the rest are cards, as many on a line as fit
  const first = /^(goal|problem|outcome|why)\b/i.test(parts[0].title) ? parts[0] : undefined
  const cards = first ? parts.slice(1) : parts
  return (
    <Stack gap={3}>
      {lead && <Md text={lead} />}
      {first && (
        <div>
          <p className="mb-1 flex items-center gap-1.5 text-meta font-medium text-fg-3">
            <Target aria-hidden className="size-3.5" />
            {first.title}
          </p>
          <div className="type-reading text-fg-1">
            <Md text={first.body} />
          </div>
        </div>
      )}
      {!!cards.length && (
        <Grid gap={2} min="side">
          {cards.map((c, i) => {
            const look = LOOKS.find(([re]) => re.test(c.title))?.[1] ?? {}
            const Icon = look.icon
            return (
              <div
                key={`${c.title}${i}`}
                className={`min-w-0 rounded-ctl px-3 py-2.5 ring-1 ${look.tone ? TINT[look.tone] : 'ring-line'} ${c.body.length > 700 ? 'col-span-full' : ''}`}
              >
                <p
                  className={`mb-1 flex items-center gap-1.5 text-meta font-semibold ${look.tone ? TONE[look.tone].text : 'text-fg-2'}`}
                >
                  {Icon && <Icon aria-hidden className="size-3.5 shrink-0" />}
                  {c.title}
                </p>
                <div className="text-meta text-fg-2">
                  <Md text={c.body || '_Nothing yet._'} />
                </div>
              </div>
            )
          })}
        </Grid>
      )}
    </Stack>
  )
}

// how the plan stands to the code, in the order that matters to read: what it goes against first, what it keeps last
const KIND = {
  changes: { label: 'Changes', tone: 'wait', says: 'The code goes another way today' },
  blocks: { label: 'In the way', tone: 'fail', says: 'To deal with first' },
  missing: { label: 'Adds', tone: 'run', says: 'Not in the code yet' },
  exists: { label: 'Builds on', tone: 'ok', says: 'Kept as it is' },
} as const
const ORDER = ['changes', 'blocks', 'missing', 'exists'] as const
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
      <section className="card px-3.5 py-3">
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
  const files = new Set(g.findings.flatMap((f) => f.files)).size
  const where = reads ?? repo
  return (
    <section className="card px-3.5 py-3">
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
        <div>
          <p className="text-small font-semibold text-fg-1">{g.chosen ? 'Direction' : 'Choose a direction'}</p>
          <p className="mb-2 text-meta text-fg-3">
            {g.chosen
              ? 'Tickets are drafted for the one you chose.'
              : 'No ticket is drafted until you choose one. You can switch later.'}
          </p>
          {g.directions.length ? (
            <Grid gap={2} min="side">
              {g.directions.map((d) => {
                const on = d.id === g.chosen
                return (
                  <div
                    key={d.id}
                    className={`flex flex-col items-start gap-2 rounded-ctl px-3 py-2.5 ring-1 ${on ? 'bg-accent-soft/40 ring-accent/50' : 'ring-line'}`}
                  >
                    <p className="flex flex-wrap items-center gap-2 text-small font-medium text-fg-1">
                      <Inline text={d.title} />
                      {on && (
                        <Badge tone="accent" icon={Check}>
                          Chosen
                        </Badge>
                      )}
                    </p>
                    {d.how && (
                      <p className="text-meta text-fg-2">
                        <Inline text={coded(d.how)} />
                      </p>
                    )}
                    {(d.cost || d.leaves) && (
                      <dl className="flex flex-col gap-1 text-meta">
                        {d.cost && (
                          <div className="flex gap-2">
                            <dt className="shrink-0 text-fg-4">Cost</dt>
                            <dd className="text-fg-3">
                              <Inline text={coded(d.cost)} />
                            </dd>
                          </div>
                        )}
                        {d.leaves && (
                          <div className="flex gap-2">
                            <dt className="shrink-0 text-fg-4">Leaves</dt>
                            <dd className="text-fg-3">
                              <Inline text={coded(d.leaves)} />
                            </dd>
                          </div>
                        )}
                      </dl>
                    )}
                    {!on && (
                      <ActBtn
                        variant={g.chosen ? 'outline' : 'primary'}
                        size="sm"
                        run={() => api(`/plans/${p.id}/direction`, { direction: d.id }).then(() => refresh('/plans'))}
                        disabled={p.busy}
                        className="mt-auto"
                      >
                        {g.chosen ? 'Switch to this' : 'Choose this direction'}
                      </ActBtn>
                    )}
                  </div>
                )
              })}
            </Grid>
          ) : (
            <Button variant="primary" size="sm" act={ways} disabled={p.busy}>
              Ask for directions
            </Button>
          )}
        </div>
        <div>
          <p className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-fg-3">
            <span className="text-small font-semibold text-fg-1">The plan against the code</span>
            {ORDER.filter((k) => g.findings.some((f) => f.kind === k)).map((k) => (
              <Tip key={k} text={KIND[k].says}>
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden className={`size-1.5 rounded-full ${TONE[KIND[k].tone].dot}`} />
                  {KIND[k].label} {g.findings.filter((f) => f.kind === k).length}
                </span>
              </Tip>
            ))}
          </p>
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {ORDER.flatMap((k) => g.findings.filter((f) => f.kind === k)).map((f) => (
              <li key={f.id} className="flex flex-col gap-x-3 gap-y-1 py-1.5 @mid:flex-row @mid:items-baseline">
                <span
                  className={`flex w-20 shrink-0 items-center gap-1.5 text-meta font-medium ${TONE[KIND[f.kind].tone].text}`}
                >
                  <span aria-hidden className={`size-1.5 rounded-full ${TONE[KIND[f.kind].tone].dot}`} />
                  {KIND[f.kind].label}
                </span>
                <div className="min-w-0 flex-1 text-meta">
                  <p className="text-fg-1">
                    <Inline text={coded(f.text)} />
                  </p>
                  {f.plan && (
                    <p className="text-fg-3">
                      <span className="text-fg-4">Plan: </span>
                      <Inline text={coded(f.plan)} />
                    </p>
                  )}
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-1 @mid:basis-1/3 @mid:justify-end">
                  {tickets(f.id).map((n) => (
                    <Badge key={n.id} tone="accent">
                      {n.short ?? n.title}
                    </Badge>
                  ))}
                  {f.files.map((x) => (
                    <FileRef key={x} path={x} repo={where} />
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </Stack>
    </section>
  )
}
