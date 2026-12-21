// A skill's versions, newest first: when each was first read, where it came from (upstream, a change approved here, a
// revert), its source commit, its score and how it moved, and what was proposed against it with what became of that.
// Two versions picked side by side: one radar with both shapes, and their text as a diff.
import { useState, type ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import { ListRow } from '../../next/kit/Row.tsx'
import { Select } from '../../design/Menu.tsx'
import { SkeletonRows } from '../../design/Skeleton.tsx'
import { Tip } from '../../design/Tip.tsx'
import { useApi } from '../../query.ts'
import type { HealthDetail, VersionText } from '../../../server/skillHealthRun.ts'
import type { Version, ProposalEvent } from '../../../server/skillVersions.ts'
import { AXES } from '../../../server/skillScore.ts'
import { MiniRadar, Radar } from './Radar.tsx'
import { WholeFile } from './DiffReview.tsx'
import { EffectLine } from './Cost.tsx'

const FROM = {
  first: 'First read',
  upstream: 'Upstream',
  approved: 'Landed · approved here',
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
} as const
const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const linkOf = (c?: { sha: string; pr?: string; repo?: string }) =>
  c && (c.pr ?? (c.repo ? `https://github.com/${c.repo}/commit/${c.sha}` : undefined))
const scores = (v: Version) => AXES.map((a) => v.axes[a.id] ?? 0)

export function Versions({ d }: { d: HealthDetail }) {
  const vs = d.versions
  // what each version did to a run's cost, read from the runs now (the analysis's copy when there is none)
  const effects = d.measured.length ? d.measured : (d.proposal?.measured ?? [])
  // the newest two until you pick: a version that lands becomes the current one by itself
  const [pa, setA] = useState<string>()
  const [pb, setB] = useState<string>()
  const a = pa ?? (vs.length > 1 ? vs[vs.length - 2].hash : undefined)
  const b = pb ?? vs[vs.length - 1]?.hash
  if (!vs.length) return <p className="text-small text-fg-3">No versions yet: the next check keeps the first.</p>
  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-card bg-surface-1">
        {d.coming && <ComingRow c={d.coming} prev={vs[vs.length - 1]} />}
        {[...vs].reverse().map((v, i, all) => (
          <VersionRow
            key={`${v.n}-${v.hash}`}
            v={v}
            prev={all[i + 1]}
            picked={v.hash === a || v.hash === b}
            effect={
              effects.find((e) => e.version === v.n) && <EffectLine e={effects.find((e) => e.version === v.n)!} d={d} />
            }
          />
        ))}
      </div>
      {vs.length > 1 && (
        <>
          <div className="flex items-center gap-2 text-small text-fg-2">
            <span>Compare</span>
            <Pick label="From version" value={a} vs={vs} onChange={setA} />
            <span className="text-fg-3">→</span>
            <Pick label="To version" value={b} vs={vs} onChange={setB} />
          </div>
          {a && b && <Compare skillKey={d.key} a={vs.find((v) => v.hash === a)!} b={vs.find((v) => v.hash === b)!} />}
        </>
      )}
    </div>
  )
}

function Pick({
  label,
  value,
  vs,
  onChange,
}: {
  label: string
  value?: string
  vs: Version[]
  onChange: (h: string) => void
}) {
  return (
    <Select<string>
      size="sm"
      label={label}
      value={value}
      onChange={onChange}
      options={[...vs]
        .reverse()
        .map((v) => ({ value: v.hash, label: `v${v.n}`, hint: `${date(v.at)} · ${v.overall}` }))}
    />
  )
}

/** The version a committed change makes, before it is on the source's main: its estimated scores, its branch or PR. */
function ComingRow({ c, prev }: { c: NonNullable<HealthDetail['coming']>; prev?: Version }) {
  const url = linkOf(c.commit)
  const delta = prev && c.overall !== undefined ? c.overall - prev.overall : 0
  return (
    <ListRow
      size="sm"
      lead={c.axes ? <MiniRadar scores={c.axes} /> : undefined}
      title={
        <span className="flex items-baseline gap-2">
          <span className="nums font-medium text-fg-2">v{c.n}</span>
          <span className="text-fg-3">
            On{' '}
            {c.commit.pr ? `PR #${c.commit.pr.split('/').pop()}` : <span className="font-mono">{c.commit.branch}</span>}{' '}
            · not on main yet
          </span>
        </span>
      }
      hint={
        c.fixed.length ? (
          <span className="truncate text-fg-3">Fixes {c.fixed.map((f) => f.rule).join(', ')}</span>
        ) : undefined
      }
      slots={[
        {
          w: 72,
          node: url ? (
            <a className="inline-flex items-center gap-1 text-accent-text" href={url} target="_blank" rel="noreferrer">
              {c.commit.pr ? 'PR' : c.commit.sha.slice(0, 7)} <ExternalLink className="size-3" />
            </a>
          ) : (
            <span className="font-mono text-fg-3">{c.commit.sha.slice(0, 7)}</span>
          ),
        },
        { w: 48, node: <span className="nums text-fg-3">{date(c.at)}</span> },
        {
          w: 56,
          node: (
            <Tip focusable text="Estimated: the scores once it lands">
              <span className="nums text-fg-3">
                ~{c.overall ?? '–'}
                {delta !== 0 && ` ${delta > 0 ? '+' : ''}${delta}`}
              </span>
            </Tip>
          ),
        },
      ]}
    />
  )
}

function VersionRow({
  v,
  prev,
  picked,
  effect,
}: {
  v: Version
  prev?: Version
  picked: boolean
  /** what it did to a run's cost against the version before: said in place of what was proposed against it */
  effect?: ReactNode
}) {
  const delta = prev ? v.overall - prev.overall : 0
  const url = linkOf(v.by)
  return (
    <ListRow
      size="sm"
      current={picked}
      lead={<MiniRadar scores={scores(v)} />}
      title={
        <span className="flex items-baseline gap-2">
          <span className="nums font-medium text-fg-1">v{v.n}</span>
          <span className="text-fg-2">{FROM[v.from]}</span>
          {v.same && <span className="text-fg-3">same as v{v.same}</span>}
        </span>
      }
      hint={effect ?? <Events events={v.proposals} />}
      slots={[
        {
          w: 72,
          node: url ? (
            <a className="inline-flex items-center gap-1 text-accent-text" href={url} target="_blank" rel="noreferrer">
              {v.by?.pr ? `PR #${v.by.pr.split('/').pop()}` : v.by?.sha.slice(0, 7)} <ExternalLink className="size-3" />
            </a>
          ) : (
            <Tip focusable text="The commit of its source when it was read">
              <span className="font-mono text-fg-3">{v.commit.slice(0, 7)}</span>
            </Tip>
          ),
        },
        { w: 48, node: <span className="nums text-fg-3">{date(v.at)}</span> },
        {
          w: 56,
          node: (
            <span className="nums">
              <span className="text-fg-1">{v.overall}</span>
              {delta !== 0 && (
                <span className="text-fg-3">
                  {' '}
                  {delta > 0 ? '+' : ''}
                  {delta}
                </span>
              )}
            </span>
          ),
        },
      ]}
    />
  )
}

/** What was proposed against a version, each as its origin and what became of it. */
function Events({ events }: { events: ProposalEvent[] }) {
  if (!events.length) return null
  return (
    <span className="truncate text-fg-3">
      {events
        .map(
          (e) =>
            `${e.origin === 'model' ? 'Analysed' : e.origin === 'copies' ? 'Newest copy' : 'Rules'}: ${e.edits} edit${e.edits === 1 ? '' : 's'} ${OUTCOME[e.outcome]}`,
        )
        .join(' · ')}
    </span>
  )
}

function Compare({ skillKey, a, b }: { skillKey: string; a: Version; b: Version }) {
  const q = (h: string) => `/skills/health/version?key=${encodeURIComponent(skillKey)}&hash=${h}`
  const qa = useApi<VersionText>(q(a.hash)),
    qb = useApi<VersionText>(q(b.hash))
  const ta = qa.data?.files,
    tb = qb.data?.files
  const paths = [...new Set([...(ta ?? []), ...(tb ?? [])].map((f) => f.path))]
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4">
        <Radar
          label={`v${b.n} against v${a.n}`}
          axes={AXES.map((x) => ({ id: x.id, label: x.label, score: b.axes[x.id] ?? 0, why: x.means }))}
          after={scores(a)}
          afterLabel={`in v${a.n}`}
          size={176}
        />
        <p className="text-meta text-fg-3">
          v{b.n} filled · v{a.n} dashed
          <br />
          {b.overall} against {a.overall} · {b.tokens} against {a.tokens} tokens
        </p>
      </div>
      {!ta || !tb ? (
        qa.error || qb.error ? (
          <p className="text-small text-fg-3">The text of one of these versions was not kept.</p>
        ) : (
          <SkeletonRows rows={4} size="sm" />
        )
      ) : (
        paths.map((p) => (
          <WholeFile
            key={p}
            f={{
              path: p,
              before: ta.find((f) => f.path === p)?.text ?? '',
              after: tb.find((f) => f.path === p)?.text ?? '',
            }}
            labels={[`v${a.n}`, `v${b.n}`]}
          />
        ))
      )}
    </div>
  )
}
