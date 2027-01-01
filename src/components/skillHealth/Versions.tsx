// A skill's versions and any two compared. The timeline, newest first: each version a node with its score (a ring, and
// how it moved), its tokens a load (and how they moved), where it came from (upstream, approved here, on a PR and not
// on main yet), its date and hash, and what it did to a run's cost when that is measured (Revert on a worse one made
// here); a sparkline of score and tokens over the versions heads it. A click compares a version with the one before it,
// shift-click any two. Compare: the two radars over each other with each axis's move beside them, tokens and cost a
// run before and after, and the text as a diff (DiffReview WholeFile), each change saying the findings it touches.
import { useState, type MouseEvent, type ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import { SectionLabel } from '../../next/kit/Row.tsx'
import { Button } from '../../design/Button.tsx'
import { SkeletonRows } from '../../design/Skeleton.tsx'
import { Slot } from '../../design/Slot.tsx'
import { Stack } from '../../design/layout/Stack.tsx'
import { useApi } from '../../query.ts'
import type { HealthDetail, VersionText } from '../../../server/skillHealthRun.ts'
import type { Version, ProposalEvent } from '../../../server/skillVersions.ts'
import { AXES } from '../../../server/skillScore.ts'
import { WholeFile } from './DiffReview.tsx'
import { EffectLine, usd } from './Cost.tsx'
import { kTok } from './SkillHealth.tsx'
import { costOf, firstPick, pickOn, type Pick } from './timeline.ts'

const FROM = {
  first: 'First read',
  upstream: 'Upstream',
  approved: 'Approved here',
  reverted: 'Reverted',
} as const
const OUTCOME = {
  pending: 'waiting',
  committed: 'committed',
  overridden: 'patched',
  rejected: 'skipped',
  reverted: 'reverted',
  stale: 'stale',
  failed: 'failed',
  dropped: 'dropped: never reached main',
} as const
const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const linkOf = (c?: { sha: string; pr?: string; repo?: string }) =>
  c && (c.pr ?? (c.repo ? `https://github.com/${c.repo}/commit/${c.sha}` : undefined))
const prOf = (c?: { pr?: string }) => c?.pr && `PR #${c.pr.split('/').pop()}`
const effectsOf = (d: HealthDetail) => (d.measured.length ? d.measured : (d.proposal?.measured ?? []))

/** The two versions compared: the newest two until a click picks others (a version that lands is shown by itself). */
export function useVersionPick(d?: HealthDetail) {
  const [pick, setPick] = useState<Pick>()
  const vs = d?.versions ?? []
  const shown =
    pick && vs.some((v) => v.hash === pick.from) && vs.some((v) => v.hash === pick.to) ? pick : firstPick(vs)
  return { pick: shown, on: (hash: string, add: boolean) => setPick(pickOn(vs, shown, hash, add)) }
}

/** One block (SkillPanel's Versions tab): the timeline, then the compare under it. */
export function Versions({ d }: { d: HealthDetail }) {
  const v = useVersionPick(d)
  return (
    <Stack gap={3}>
      <Timeline d={d} pick={v.pick} onPick={v.on} />
      {v.pick && <Compare d={d} pick={v.pick} />}
    </Stack>
  )
}

/** How far a score moved (nothing when either version has none). */
const moved = (from?: number, to?: number) => (from === undefined || to === undefined ? 0 : to - from)
/** A signed change, coloured by whether it is better (`up`: higher is better). */
function Delta({ n, up = true, fmt = String }: { n: number; up?: boolean; fmt?: (n: number) => string }) {
  if (!n) return null
  const good = up ? n > 0 : n < 0
  return (
    <span className={`nums ${good ? 'text-ok-text' : 'text-fail-text'}`}>
      {n > 0 ? '+' : '−'}
      {fmt(Math.abs(n))}
    </span>
  )
}

/** A version's score as a ring: filled for the newer of the two compared, dashed for the older, quiet otherwise. */
function Ring({ score, role }: { score?: number; role?: 'from' | 'to' }) {
  const r = 11,
    len = 2 * Math.PI * r
  const v = Math.max(0, Math.min(100, score ?? 0))
  return (
    <span className="sk-ring" data-role={role}>
      <svg width={28} height={28} viewBox="0 0 28 28" aria-hidden>
        <circle cx={14} cy={14} r={r} fill="var(--surface-1)" stroke="var(--line)" strokeWidth={2} />
        <circle
          cx={14}
          cy={14}
          r={r}
          fill="none"
          stroke={role ? 'var(--accent)' : 'var(--fg-4)'}
          strokeWidth={2}
          strokeDasharray={role === 'from' ? '3 2' : `${(v / 100) * len} ${len}`}
          transform="rotate(-90 14 14)"
          strokeLinecap={role === 'from' ? 'butt' : 'round'}
        />
      </svg>
      <span className="nums">{score ?? '–'}</span>
    </span>
  )
}

/** Score (accent) and tokens (grey) over the versions, oldest at the left; the two compared marked. */
function Spark({ vs, pick }: { vs: Version[]; pick?: Pick }) {
  const W = 300,
    H = 36,
    pad = 4
  const x = (k: number) => (vs.length < 2 ? W / 2 : pad + (k * (W - 2 * pad)) / (vs.length - 1))
  const line = (ys: number[]) => {
    const lo = Math.min(...ys),
      hi = Math.max(...ys)
    return ys.map((y) => H - pad - ((y - lo) / (hi - lo || 1)) * (H - 2 * pad))
  }
  const first = vs[0],
    last = vs[vs.length - 1]
  // (someone else's skill is never scored: its tokens alone)
  const s = vs.every((v) => v.overall !== undefined) && line(vs.map((v) => v.overall!)),
    t = line(vs.map((v) => v.tokens))
  return (
    <Stack gap={1}>
      <div className="flex h-5 items-center gap-3 text-meta text-fg-3">
        {s && (
          <span className="nums inline-flex items-center gap-1.5">
            <span className="sk-key" data-k="score" />
            Score <span className="text-fg-1">{first.overall}</span> → <span className="text-fg-1">{last.overall}</span>
            <Delta n={moved(first.overall, last.overall)} />
          </span>
        )}
        <span className="nums inline-flex items-center gap-1.5">
          <span className="sk-key" data-k="tokens" />
          Tokens <span className="text-fg-1">{kTok(first.tokens)}</span> →{' '}
          <span className="text-fg-1">{kTok(last.tokens)}</span>
          <Delta n={last.tokens - first.tokens} up={false} fmt={kTok} />
        </span>
      </div>
      <svg
        className="sk-spark"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={s ? 'Score and tokens over the versions' : 'Tokens over the versions'}
      >
        <polyline
          points={t.map((y, k) => `${x(k)},${y}`).join(' ')}
          fill="none"
          stroke="var(--fg-4)"
          strokeWidth={1.5}
          strokeDasharray="3 2"
          vectorEffect="non-scaling-stroke"
        />
        {s && (
          <polyline
            points={s.map((y, k) => `${x(k)},${y}`).join(' ')}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
          />
        )}
        {vs.map((v, k) =>
          v.hash === pick?.from || v.hash === pick?.to ? (
            <line
              key={v.hash}
              x1={x(k)}
              x2={x(k)}
              y1={0}
              y2={H}
              stroke="var(--accent)"
              strokeOpacity={v.hash === pick?.to ? 0.6 : 0.3}
              strokeDasharray={v.hash === pick?.to ? undefined : '2 2'}
              vectorEffect="non-scaling-stroke"
            />
          ) : null,
        )}
      </svg>
    </Stack>
  )
}

/**
 * The timeline's room while the skill is read: the sparkline's (its legend line and its picture, when there is more
 * than one version) and a node a version, in the timeline's own shape, so the answer lands on it.
 */
export function TimelineRoom({ versions }: { versions: number }) {
  return (
    <Stack gap={2} aria-busy="true" aria-label="Loading">
      {versions > 1 && (
        <Stack gap={1}>
          <div className="flex h-5 items-center">
            <span className="skel-bar w-2/5" />
          </div>
          <div className="sk-spark" />
        </Stack>
      )}
      <SkeletonRows rows={Math.max(1, versions)} size="2" />
    </Stack>
  )
}

/** The versions, newest first, each a node to compare (see the file's head). */
export function Timeline({
  d,
  pick,
  onPick,
}: {
  d: HealthDetail
  pick?: Pick
  onPick: (hash: string, add: boolean) => void
}) {
  const vs = d.versions
  const effects = effectsOf(d)
  if (!vs.length) return <p className="text-small text-fg-3">No versions yet: the next check keeps the first.</p>
  const all = [...vs].reverse()
  return (
    <Stack gap={2}>
      {vs.length > 1 && <Spark vs={vs} pick={pick} />}
      <ol className="sk-tl">
        {d.coming && <ComingNode c={d.coming} prev={vs[vs.length - 1]} />}
        {all.map((v, k) => {
          const e = effects.find((x) => x.version === v.n)
          return (
            <VersionNode
              key={`${v.n}-${v.hash}`}
              v={v}
              prev={all[k + 1]}
              role={v.hash === pick?.to ? 'to' : v.hash === pick?.from ? 'from' : undefined}
              onPick={vs.length > 1 ? (ev) => onPick(v.hash, ev.shiftKey || ev.metaKey) : undefined}
              effect={e && <EffectLine e={e} d={d} />}
            />
          )
        })}
      </ol>
    </Stack>
  )
}

/** The version a committed change makes, before it is on the source's main: its estimated score, its PR or branch. */
function ComingNode({ c, prev }: { c: NonNullable<HealthDetail['coming']>; prev?: Version }) {
  const url = linkOf(c.commit)
  return (
    <li className="sk-node" data-coming="">
      <Ring score={c.overall} />
      <div className="sk-node-body">
        <div className="sk-node-line text-small">
          <span className="nums font-medium text-fg-2">v{c.n}</span>
          {prev && c.overall !== undefined && <Delta n={moved(prev.overall, c.overall)} />}
          <span className="min-w-0 truncate text-fg-3">
            On{' '}
            {url ? (
              <a className="text-accent-text" href={url} target="_blank" rel="noreferrer">
                {prOf(c.commit) ?? c.commit.sha.slice(0, 7)} <ExternalLink className="inline size-3" />
              </a>
            ) : (
              <span className="font-mono">{c.commit.branch}</span>
            )}{' '}
            · not on main yet
          </span>
          <span className="nums ml-auto shrink-0 text-meta text-fg-3">{date(c.at)}</span>
        </div>
        <div className="sk-node-line text-meta text-fg-3">
          <span className="nums">~{kTok(c.tokens)} tok</span>
          {prev && <Delta n={c.tokens - prev.tokens} up={false} fmt={kTok} />}
          {c.fixed.length > 0 && (
            <span className="min-w-0 truncate">fixes {[...new Set(c.fixed.map((f) => f.rule))].join(', ')}</span>
          )}
          {'note' in c && c.note && <span className="min-w-0 truncate">{c.note}</span>}
        </div>
      </div>
    </li>
  )
}

function VersionNode({
  v,
  prev,
  role,
  onPick,
  effect,
}: {
  v: Version
  prev?: Version
  role?: 'from' | 'to'
  onPick?: (e: MouseEvent) => void
  /** what it did to a run's cost against the version before: said in place of what was proposed against it */
  effect?: ReactNode
}) {
  const url = linkOf(v.by)
  return (
    <li className="sk-node" data-on={role}>
      <Ring score={v.overall} role={role} />
      <div className="sk-node-body">
        <div className="sk-node-line text-small">
          <span className="nums font-medium text-fg-1">v{v.n}</span>
          {prev && <Delta n={moved(prev.overall, v.overall)} />}
          <span className="min-w-0 truncate text-fg-2">
            {FROM[v.from]}
            {v.same ? <span className="text-fg-3"> · same as v{v.same}</span> : null}
          </span>
          {url && (
            <a className="shrink-0 text-meta text-accent-text" href={url} target="_blank" rel="noreferrer">
              {prOf(v.by) ?? v.by?.sha.slice(0, 7)} <ExternalLink className="inline size-3" />
            </a>
          )}
          <span className="nums ml-auto shrink-0 text-meta text-fg-3">{date(v.at)}</span>
        </div>
        <div className="sk-node-line text-meta text-fg-3">
          <span className="nums shrink-0">{kTok(v.tokens)} tok</span>
          {prev && <Delta n={v.tokens - prev.tokens} up={false} fmt={kTok} />}
          <span className="shrink-0 font-mono text-fg-4">{v.commit.slice(0, 7)}</span>
          <span className="flex min-w-0 flex-1 items-center">{effect ?? <Events events={v.proposals} />}</span>
        </div>
      </div>
      {onPick && (
        <Button variant="hit" className="sk-node-hit" aria-pressed={!!role} onClick={onPick}>
          <span className="sr-only">Compare v{v.n}</span>
        </Button>
      )}
    </li>
  )
}

/** What was proposed against a version, each as its origin and what became of it. */
function Events({ events }: { events: ProposalEvent[] }) {
  if (!events.length) return null
  return (
    <span className="truncate">
      {events
        .map(
          (e) =>
            `${e.origin === 'model' ? 'Analysed' : e.origin === 'copies' ? 'Newest copy' : 'Rules'}: ${e.edits} edit${e.edits === 1 ? '' : 's'} ${OUTCOME[e.outcome]}`,
        )
        .join(' · ')}
    </span>
  )
}

/** The two picked versions side by side: each axis's move, tokens and cost, then the text. */
export function Compare({ d, pick }: { d: HealthDetail; pick: Pick }) {
  const a = d.versions.find((v) => v.hash === pick.from)!,
    b = d.versions.find((v) => v.hash === pick.to)!
  const q = (h: string) => `/skills/health/version?key=${encodeURIComponent(d.key)}&hash=${h}`
  const qa = useApi<VersionText>(q(a.hash)),
    qb = useApi<VersionText>(q(b.hash))
  const ta = qa.data?.files,
    tb = qb.data?.files
  const paths = [...new Set([...(ta ?? []), ...(tb ?? [])].map((f) => f.path))]
  const effects = effectsOf(d)
  const ca = costOf(effects, a.n),
    cb = costOf(effects, b.n)
  // the findings each change touches: what the newer fixed (when it is the version a change landed as), what it still has
  // (when it is the skill as it is now)
  const findings = {
    fixed: d.landed?.n === b.n ? d.landed.fixed : [],
    open: b.hash === d.hash ? d.findings : [],
  }
  const rows: { label: string; from: string; to: string; delta: number; up?: boolean; fmt?: (n: number) => string }[] =
    [
      ...(a.overall === undefined || b.overall === undefined
        ? []
        : [
            ...AXES.map((x) => ({
              label: x.label,
              from: String(a.axes[x.id] ?? 0),
              to: String(b.axes[x.id] ?? 0),
              delta: (b.axes[x.id] ?? 0) - (a.axes[x.id] ?? 0),
            })),
            { label: 'Overall', from: String(a.overall), to: String(b.overall), delta: b.overall - a.overall },
          ]),
      {
        label: 'Tokens a load',
        from: kTok(a.tokens),
        to: kTok(b.tokens),
        delta: b.tokens - a.tokens,
        up: false,
        fmt: kTok,
      },
      {
        label: 'Cost a run',
        from: ca !== undefined ? usd(ca) : '–',
        to: cb !== undefined ? usd(cb) : '–',
        delta: ca !== undefined && cb !== undefined ? Math.round((cb - ca) * 100) / 100 : 0,
        up: false,
        fmt: usd,
      },
    ]
  return (
    <Stack gap={3}>
      {/* each number's move between the two, in as many columns as the room holds: no second radar (the page's one radar
          is the skill now, and with the change being reviewed) */}
      <dl className="sk-moves nums text-small" aria-label={`v${a.n} against v${b.n}`}>
        {rows.map((r) => (
          <div key={r.label} data-sum={r.label === 'Overall' ? '' : undefined}>
            <dt>{r.label}</dt>
            <dd className="text-fg-3">{r.from}</dd>
            <dd className="text-fg-4">→</dd>
            <dd className="text-fg-1">{r.to}</dd>
            <dd>
              <Delta n={r.delta} up={r.up} fmt={r.fmt} />
            </dd>
          </div>
        ))}
      </dl>
      {/* (only the state shown takes room: a version's text may be three lines or three hundred) */}
      <Slot
        hold={false}
        state={ta && tb ? 'ready' : qa.error || qb.error ? 'failed' : 'loading'}
        rows={6}
        size="sm"
        failed={<p className="text-small text-fg-3">The text of one of these versions was not kept.</p>}
      >
        <Stack gap={3}>
          {ta &&
            tb &&
            paths.map((p) => (
              <WholeFile
                key={`${p}:${a.hash}:${b.hash}`}
                skill={d.key.split('/').pop()}
                f={{
                  path: p,
                  before: ta.find((f) => f.path === p)?.text ?? '',
                  after: tb.find((f) => f.path === p)?.text ?? '',
                }}
                names={[`v${a.n}`, `v${b.n}`]}
                findings={findings}
              />
            ))}
        </Stack>
      </Slot>
    </Stack>
  )
}

/** Compare as a section of the skill's page: its name and which two, or nothing to compare with one version. */
export function CompareSection({ d, pick }: { d: HealthDetail; pick?: Pick }) {
  if (!pick) return null
  const a = d.versions.find((v) => v.hash === pick.from),
    b = d.versions.find((v) => v.hash === pick.to)
  return (
    <section className="sk-compare card">
      <SectionLabel
        end={
          <span className="nums text-meta text-fg-3">
            v{a?.n} → v{b?.n} · click a version, ⇧ click for any two
          </span>
        }
      >
        Compare
      </SectionLabel>
      <Compare d={d} pick={pick} />
    </section>
  )
}
