// One skill, opened in place under its row: what the checks found (rule, lines, why it costs), then the change Concierge
// prepared, hunk by hunk, each kept or skipped, and what to do with it: a commit or a PR for a skill we own, a local
// patch, a fork or a word to the author for one we don't.
import { ExternalLink, GitBranch, GitPullRequest, Sparkles, Undo2, X } from 'lucide-react'
import { Button, Why } from '../../design/Button.tsx'
import { Confirm } from '../../design/Confirm.tsx'
import { Dot } from '../../design/Dot.tsx'
import { Segmented } from '../../design/Segmented.tsx'
import { SkeletonRows } from '../../design/Skeleton.tsx'
import { Tip } from '../../design/Tip.tsx'
import { useAct } from '../../act.ts'
import { refresh, useApi } from '../../query.ts'
import { api } from '../../lib.ts'
import type { HealthDetail } from '../../../server/skillHealthRun.ts'
import type { Hunk } from '../../../server/skillHealth.ts'
import { kTok, useHealthAct } from './SkillHealth.tsx'

const SEV = { high: 'fail', medium: 'wait', low: 'idle' } as const
const TAG = { cut: 'Cut', merge: 'Merge', edit: 'Edit', keep: 'Kept' } as const

export function SkillPanel({ skillKey, owned }: { skillKey: string; owned: boolean }) {
  const path = `/skills/health/skill?key=${encodeURIComponent(skillKey)}`
  const q = useApi<HealthDetail>(path)
  const d = q.data
  if (!d) return <SkeletonRows rows={3} size="sm" />
  const p = d.proposal
  return (
    <div className="space-y-3 bg-surface-2 px-pane-pad py-3">
      {d.held && (
        <p className="text-small text-fail-text">Held: no run uses it until you allow it. {d.held.why.join('; ')}.</p>
      )}
      <ul className="space-y-1">
        {d.findings.map((f, i) => (
          <li key={i} className="flex items-baseline gap-2 text-small">
            <Dot tone={SEV[f.severity]} />
            <Tip text={f.ruleWhy}>
              <span className="shrink-0 font-medium text-fg-1">{f.rule}</span>
            </Tip>
            <span className="nums shrink-0 font-mono text-meta text-fg-3">
              {f.file}:{f.lines[0] === f.lines[1] ? f.lines[0] : f.lines.join('-')}
            </span>
            <span className="min-w-0 text-fg-2">
              {f.why} <span className="text-fg-3">{f.edit}</span>
            </span>
          </li>
        ))}
        {!d.findings.length && <li className="text-small text-fg-3">Nothing found.</li>}
      </ul>
      {d.copies && <Copies name={d.name} copies={d.copies} />}
      <Proposal d={d} owned={owned} />
      {p && p.status === 'pending' && p.hunks.length > 0 && (
        <div className="space-y-2">
          {p.hunks.map((h) => (
            <HunkView key={h.id} h={h} skillKey={skillKey} />
          ))}
        </div>
      )}
    </div>
  )
}

function Proposal({ d, owned }: { d: HealthDetail; owned: boolean }) {
  const p = d.proposal
  const key = d.key
  const analyse = useHealthAct('analyse', { key })
  const push = useHealthAct('approve', { key, how: 'push', confirm: true })
  const pr = useHealthAct('approve', { key, how: 'pr', confirm: true })
  const patch = useHealthAct('approve', { key, how: 'override' })
  const skip = useHealthAct('reject', { key })
  const fork = useHealthAct('fork', { key, how: 'pr', confirm: true })
  const unpatch = useHealthAct('unpatch', { name: d.name })
  const live = p?.hunks.filter((h) => h.tag !== 'keep') ?? []
  const taken = live.filter((h) => h.decision !== 'reject').length
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {p && (
          <span className="nums text-small text-fg-2">
            {p.origin === 'model' ? 'Analysed' : p.origin === 'copies' ? 'Newest copy' : 'Rules'} · {taken} of{' '}
            {live.length} edits · {kTok(p.tokensBefore)} → {kTok(p.tokensAfter)} tokens
            {p.costUsd ? ` · $${p.costUsd.toFixed(2)}` : ''}
            {p.origin === 'rules' && p.tokensBefore > 3000 && p.tokensBefore - p.tokensAfter < p.tokensBefore / 10
              ? ' · rules alone barely slim it: Analyse for the real cuts'
              : ''}
          </span>
        )}
        <span className="ml-auto flex flex-wrap items-center gap-1">
          {(!p || p.status === 'pending') && (
            <Button variant="ghost" size="sm" icon={Sparkles} act={analyse} tip="A model reads it and proposes cuts">
              Analyse
            </Button>
          )}
          {p?.status === 'pending' && taken > 0 && owned && (
            <>
              <Confirm
                variant="outline"
                size="sm"
                icon={GitBranch}
                confirm="Push?"
                detail="One commit on a branch of its own, pushed"
                onConfirm={() => void push.run()}
              >
                Commit
              </Confirm>
              <Confirm
                variant="outline"
                size="sm"
                icon={GitPullRequest}
                confirm="Open PR?"
                detail="One commit, pushed and opened as a pull request"
                onConfirm={() => void pr.run()}
              >
                Open PR
              </Confirm>
            </>
          )}
          {p?.status === 'pending' && taken > 0 && !owned && !d.shadowed && (
            <Button variant="outline" size="sm" act={patch} tip="Applied whenever Concierge loads it; removable">
              Patch locally
            </Button>
          )}
          {!owned && (
            <Confirm
              variant="ghost"
              size="sm"
              confirm="Open PR?"
              detail="Copied into a source of yours, as a pull request"
              onConfirm={() => void fork.run()}
            >
              Fork into ours
            </Confirm>
          )}
          {!owned && d.findings.length > 0 && <Tell skillKey={key} />}
          {p?.status === 'pending' && <Button variant="ghost" size="sm" icon={X} act={skip} label="Skip this change" />}
        </span>
      </div>
      {!owned && d.shadowed && (
        <p className="max-w-col-w text-small text-fg-3">
          Shadowed: {d.shadowed} is read first, so a local patch changes nothing that runs. Relink or tidy it, or fork
          this skill into one of yours.
        </p>
      )}
      {p?.summary && <p className="max-w-col-w text-small text-fg-2">{p.summary}</p>}
      {p?.status === 'committed' && p.commit && <Committed skillKey={key} c={p.commit} />}
      {d.patched && (
        <div className="flex items-center gap-2 text-small text-fg-2">
          <Dot tone={d.patched.stale ? 'wait' : 'ok'} />
          Patched locally{d.patched.stale ? ': the skill changed since, some edits no longer apply' : ''}
          <Button variant="ghost" size="sm" act={unpatch}>
            Remove patch
          </Button>
        </div>
      )}
      <Why>{p?.error ?? analyse.error ?? push.error ?? pr.error ?? patch.error ?? fork.error ?? unpatch.error}</Why>
    </div>
  )
}

function Committed({
  skillKey,
  c,
}: {
  skillKey: string
  c: NonNullable<NonNullable<HealthDetail['proposal']>['commit']>
}) {
  const revert = useHealthAct('revert', { key: skillKey })
  const url = c.pr ?? (c.repo ? `https://github.com/${c.repo}/commit/${c.sha}` : undefined)
  return (
    <div className="flex items-center gap-2 text-small text-fg-2">
      <Dot tone="ok" />
      <span className="font-mono">{c.sha.slice(0, 7)}</span> on <span className="font-mono">{c.branch}</span>
      {url && (
        <a className="inline-flex items-center gap-1 text-accent-text" href={url} target="_blank" rel="noreferrer">
          {c.pr ? 'Pull request' : 'Commit'} <ExternalLink className="size-3" />
        </a>
      )}
      <Confirm variant="ghost" size="sm" icon={Undo2} confirm="Revert?" onConfirm={() => void revert.run()}>
        Revert
      </Confirm>
      <Why>{revert.error}</Why>
    </div>
  )
}

function Tell({ skillKey }: { skillKey: string }) {
  const tell = useHealthAct<string>('tell', { key: skillKey, confirm: true }, (url) => {
    if (typeof url === 'string') window.open(url, '_blank', 'noopener')
  })
  return (
    <Confirm
      variant="ghost"
      size="sm"
      confirm="Open issue?"
      detail="A prefilled issue opens on GitHub; you post it"
      onConfirm={() => void tell.run()}
    >
      Tell the author
    </Confirm>
  )
}

function Copies({ name, copies }: { name: string; copies: NonNullable<HealthDetail['copies']> }) {
  const relink = useHealthAct('copies', { name, action: 'relink', confirm: true })
  const tidy = useHealthAct('copies', { name, action: 'tidy', confirm: true })
  return (
    <div className="flex flex-wrap items-center gap-2 text-small text-fg-2">
      <Dot tone="wait" />
      <span>
        Newest in {copies.newest.where}; older in {copies.stale.map((s) => s.where).join(', ')}
      </span>
      <span className="ml-auto flex gap-1">
        <Confirm
          variant="ghost"
          size="sm"
          confirm="Relink?"
          detail={`~/.claude/skills/${name} then points at the source`}
          onConfirm={() => void relink.run()}
        >
          Relink
        </Confirm>
        <Confirm
          variant="ghost"
          size="sm"
          confirm="Move away?"
          detail="Moved into Concierge's state, not deleted"
          onConfirm={() => void tidy.run()}
        >
          Tidy copies
        </Confirm>
      </span>
      <Why>{relink.error ?? tidy.error}</Why>
    </div>
  )
}

function HunkView({ h, skillKey }: { h: Hunk; skillKey: string }) {
  const set = useAct((decision: 'accept' | 'reject') =>
    api('/skills/health/hunk', { key: skillKey, id: h.id, decision }).then((r: { error?: string }) => {
      if (r?.error) throw new Error(r.error)
      refresh('/skills/health')
    }),
  )
  const kept = h.decision !== 'reject'
  return (
    <div className="overflow-hidden rounded-card bg-surface-1">
      <div className="flex h-row-sm items-center gap-2 px-3 text-meta">
        <span className="font-medium text-fg-1">{TAG[h.tag]}</span>
        <span className="nums font-mono text-fg-3">
          {h.file}:{h.start}
        </span>
        <span className="min-w-0 truncate text-fg-2">{h.why}</span>
        {h.tag !== 'keep' && (
          <span className="ml-auto">
            <Segmented<'accept' | 'reject'>
              size="sm"
              label="This edit"
              value={kept ? 'accept' : 'reject'}
              onChange={(v) => void set.run(v)}
              options={[
                { id: 'accept', label: 'Take' },
                { id: 'reject', label: 'Skip' },
              ]}
            />
          </span>
        )}
      </div>
      <pre
        className={`px-3 pb-2 font-mono text-meta leading-5 break-words whitespace-pre-wrap ${kept ? '' : 'opacity-50'}`}
      >
        {h.old.map((l, i) => (
          <div key={`o${i}`} className={h.tag === 'keep' ? 'text-fg-3' : 'text-fail-text'}>
            {h.tag === 'keep' ? '  ' : '- '}
            {l}
          </div>
        ))}
        {h.tag !== 'keep' &&
          h.new.map((l, i) => (
            <div key={`n${i}`} className="text-ok-text">
              + {l}
            </div>
          ))}
      </pre>
    </div>
  )
}
