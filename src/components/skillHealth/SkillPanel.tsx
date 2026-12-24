// One skill, opened in place under its row: its six scores as a radar (and where the pending change would take them),
// what the checks found (rule, lines, why it costs), then the change Concierge prepared, reviewed edit by edit, and
// what to do with it: a commit or a PR for a skill we own, a local patch, a fork or a word to the author for one we
// don't. Its versions, and any two compared, are one switch away.
import { useState } from 'react'
import { Check, ExternalLink, GitPullRequest, Sparkles, Undo2, X } from 'lucide-react'
import { Button, Why } from '../../design/Button.tsx'
import { Confirm } from '../../design/Confirm.tsx'
import { Dot } from '../../design/Dot.tsx'
import { Segmented } from '../../design/Segmented.tsx'
import { Slot, slotState } from '../../design/Slot.tsx'
import { Cluster } from '../../design/layout/Cluster.tsx'
import { Stack } from '../../design/layout/Stack.tsx'
import { Tip } from '../../design/Tip.tsx'
import { useApi } from '../../query.ts'
import type { HealthDetail, HealthView } from '../../../server/skillHealthRun.ts'
import { useNow } from '../../lib.ts'
import { AXES } from '../../../server/skillScore.ts'
import { kTok, useHealthAct } from './SkillHealth.tsx'
import { Radar } from './Radar.tsx'
import { DiffReview } from './DiffReview.tsx'
import { Versions } from './Versions.tsx'
import { Summary } from './Cost.tsx'

const SEV = { high: 'fail', medium: 'wait', low: 'idle' } as const

export function SkillPanel({ skillKey, owned }: { skillKey: string; owned: boolean }) {
  const path = `/skills/health/skill?key=${encodeURIComponent(skillKey)}`
  const q = useApi<HealthDetail>(path)
  const [tab, setTab] = useState<'change' | 'versions'>()
  const d = q.data
  const p = d?.proposal
  const reviewable = !!p && p.status === 'pending' && !p.stale && p.hunks.some((h) => h.tag !== 'keep')
  const shown = tab ?? (reviewable ? 'change' : 'versions')
  return (
    <div className="space-y-3 bg-surface-2 px-pane-pad py-3">
      <Scores d={d} />
      {/* (only the state shown takes room: what the skill has to show, only its read knows) */}
      <Slot hold={false} state={slotState(q)} rows={3} size="sm">
        {d && <Body d={d} owned={owned} skillKey={skillKey} reviewable={reviewable} shown={shown} setTab={setTab} />}
      </Slot>
    </div>
  )
}

/** A change waiting on the skill that can be reviewed: pending, and made against the text as it is now. */
export const reviewing = (d?: Pick<HealthDetail, 'proposal'>) =>
  d?.proposal?.status === 'pending' && !d.proposal.stale ? d.proposal : undefined

/** The key of the one radar while a change is reviewed: the filled shape is the skill now, the outline is it with the change. */
export function ScoresKey({ d }: { d?: HealthDetail }) {
  if (!reviewing(d)?.after) return null
  return (
    <span className="flex items-center gap-3 text-meta text-fg-3">
      <span className="inline-flex items-center gap-1.5">
        <span className="sk-key" data-k="to" />
        Now
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="sk-key" data-k="from" />
        With the change
      </span>
    </span>
  )
}

/** How far the change moves a score, coloured by whether that is better; nothing when it stays. */
function Move({ n }: { n: number }) {
  if (!n) return null
  return (
    <span className={n > 0 ? 'font-medium text-ok-text' : 'text-fail-text'}>
      {n > 0 ? '+' : '−'}
      {Math.abs(n)}
    </span>
  )
}

/**
 * The skill's ONE radar and its six axes beside it, each with its reason. While a change is reviewed the same radar says
 * both: the filled shape is the skill now, the outline is it with the change; every line reads now → with the change and
 * how far that moves it (what a load weighs with the change is in Usage, what it saves in the Change: said once).
 * The block is one height loading and loaded, reviewed or not: nothing under it moves.
 */
export function Scores({ d }: { d?: HealthDetail }) {
  const s = d?.score
  const p = reviewing(d)
  const after = p?.after
  const axes = s?.axes.map((a) => ({ ...a, why: `${AXES.find((x) => x.id === a.id)?.means}. ${a.why}` }))
  const line = 'flex h-ctl-sm items-center gap-2 text-small'
  // (where the change takes a score: said only when it moves it, so the eye lands on what the change does)
  const to = (v: number | undefined, same: boolean) =>
    after && (
      <span className="nums w-12 shrink-0 text-fg-1">
        {!same && (
          <>
            <span className="text-fg-4">→</span> {v}
          </>
        )}
      </span>
    )
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Radar
        label={`${d?.name ?? 'Skill'} scores`}
        axes={axes}
        after={after?.axes.map((a) => a.score)}
        afterLabel="with the change"
      />
      <ul className="min-w-64 flex-1 space-y-0.5">
        {AXES.map((x, i) => {
          const a = s?.axes[i],
            t = after?.axes[i]?.score
          return (
            <li
              key={x.id}
              className={line}
              data-place={a && `score:${x.id}`}
              data-place-kind="score"
              data-place-what={
                a &&
                `${x.label} ${a.score}${t !== undefined && t !== a.score ? ` → ${t} with the change` : ''}, ${x.means}: ${a.why}`
              }
            >
              <Tip focusable text={x.means} className="w-12 shrink-0">
                <span className="text-fg-2">{x.label}</span>
              </Tip>
              <span className={`nums w-7 shrink-0 text-right ${after ? 'text-fg-2' : 'text-fg-1'}`}>{a?.score}</span>
              {a && to(t, t === a.score)}
              {a && after && (
                <span className="nums w-9 shrink-0 text-right">
                  <Move n={(t ?? a.score) - a.score} />
                </span>
              )}
              <span className="min-w-0 flex-1 truncate text-fg-3">{a?.why}</span>
            </li>
          )
        })}
        <li className={`${line} font-medium`}>
          <span className="w-12 shrink-0 text-fg-1">Overall</span>
          <span className={`nums w-7 shrink-0 text-right ${after ? 'text-fg-2' : 'text-fg-1'}`}>{s?.overall}</span>
          {s && to(after?.overall, after?.overall === s.overall)}
          {s && after && (
            <span className="nums w-9 shrink-0 text-right">
              <Move n={after.overall - s.overall} />
            </span>
          )}
          <span className="min-w-0 flex-1 truncate font-normal text-fg-3">
            {s ? 'the mean, pulled toward the weakest' : ''}
          </span>
        </li>
      </ul>
    </div>
  )
}

function Body({
  d,
  owned,
  skillKey,
  reviewable,
  shown,
  setTab,
}: {
  d: HealthDetail
  owned: boolean
  skillKey: string
  reviewable: boolean
  shown: 'change' | 'versions'
  setTab: (t: 'change' | 'versions') => void
}) {
  const p = d.proposal
  return (
    <div className="space-y-3">
      {d.held && (
        <p className="text-small text-fail-text">Held: no run uses it until you allow it. {d.held.why.join('; ')}.</p>
      )}
      <Findings d={d} />
      {copiesShown(d) && <Copies name={d.name} copies={d.copies} settle={d.settle} />}
      <Proposal d={d} owned={owned} />
      {p?.stale && <Stale d={d} />}
      <Segmented<'change' | 'versions'>
        size="sm"
        label="Show"
        value={shown}
        onChange={setTab}
        options={[
          { id: 'change', label: 'Change' },
          { id: 'versions', label: `Versions ${d.versions.length}` },
        ]}
      />
      {shown === 'change' ? (
        reviewable ? (
          <DiffReview key={skillKey} d={d} />
        ) : (
          <p className="text-small text-fg-3">Nothing to review.</p>
        )
      ) : (
        <Versions d={d} />
      )}
    </div>
  )
}

/** What the checks found: the rule (its why on hover), the lines, why it costs and the edit that fixes it. */
/** The findings' room while the skill is read: a line a finding the list counted, in the findings' own shape. */
export function FindingsRoom({ n }: { n: number }) {
  return (
    <Stack as="ul" gap={1} aria-busy="true" aria-label="Loading">
      {Array.from({ length: n }, (_, i) => (
        <li key={i} className="flex h-ctl-sm items-center gap-2">
          <span className="skel-bar size-2 shrink-0" />
          <span className={`skel-bar ${['w-3/5', 'w-2/5', 'w-1/2'][i % 3]}`} />
        </li>
      ))}
      {/* (none counted: the one line that says so) */}
      {!n && (
        <li className="text-small">
          <span className="skel-bar inline-block w-2/5 align-middle" />
        </li>
      )}
    </Stack>
  )
}

export function Findings({ d }: { d: HealthDetail }) {
  return (
    <Stack as="ul" gap={1}>
      {d.findings.map((f, i) => (
        <li key={i} className="flex h-ctl-sm items-center gap-2 text-small">
          <Dot tone={SEV[f.severity]} />
          <Tip text={f.ruleWhy}>
            <span className="shrink-0 font-medium text-fg-1">{f.rule}</span>
          </Tip>
          <span className="nums shrink-0 font-mono text-meta text-fg-3">
            {f.file}:{f.lines[0] === f.lines[1] ? f.lines[0] : f.lines.join('-')}
          </span>
          <Tip focusable text={`${f.why}\n${f.edit}`} className="min-w-0 flex-1">
            <span className="min-w-0 truncate text-fg-2">{f.why}</span>
          </Tip>
        </li>
      ))}
      {/* what a committed change fixes: on its way (lands with the version it makes), or fixed in the version it made */}
      {(d.coming ?? d.landed)?.fixed.map((f, i) => (
        <li key={`fixed-${i}`} className="flex h-ctl-sm items-center gap-2 text-small text-fg-3">
          <Check className="size-3.5 shrink-0 self-center text-ok-text" aria-label="Fixed" />
          <span className="shrink-0 font-medium line-through">{f.rule}</span>
          <span className="nums shrink-0 font-mono text-meta">
            {f.file}:{f.lines[0] === f.lines[1] ? f.lines[0] : f.lines.join('-')}
          </span>
          <span className="min-w-0 truncate">
            {d.landed ? `fixed in v${d.landed.n}` : `fixed on its branch, lands with v${d.coming!.n}`}
          </span>
        </li>
      ))}
      {!d.findings.length && !(d.coming ?? d.landed)?.fixed.length && (
        <li className="text-small text-fg-3">Nothing found.</li>
      )}
    </Stack>
  )
}

/** A proposal made against an older text: it can't apply; the next check makes it again (Analyse for a model's). */
export function Stale({ d }: { d: HealthDetail }) {
  const p = d.proposal!
  const made = d.versions.find((v) => v.hash === p.skillHash)
  const now = d.versions[d.versions.length - 1]
  return (
    <p className="flex items-center gap-2 text-small text-fg-2">
      <Dot tone="wait" />
      Stale: made against {made ? `v${made.n}` : 'an older text'}; the skill is {now ? `v${now.n}` : 'newer'} now.
      {p.origin === 'model' ? ' Analyse again for a new one.' : ' The next check makes it again.'}
    </p>
  )
}

/** An analysis of this skill, running or failed, as the server knows it (a reload shows it as it is). */
export const useAnalysis = (d: HealthDetail) => useAnalysisOf(d)
function useAnalysisOf(d?: HealthDetail) {
  const hv = useApi<HealthView>('/skills/health')
  if (!d) return { running: false, since: undefined as string | undefined, error: undefined as string | undefined }
  const since = d.analysing?.since ?? hv.data?.analysingSince?.[d.key]
  const running = !!since || !!hv.data?.analysing.includes(d.key)
  return { running, since, error: running ? undefined : (d.analyseError ?? hv.data?.failed?.[d.key]) }
}

/** The line an analysis shows while it runs: what, how long it usually takes, and the time so far. */
export function Analysing({ name, since }: { name: string; since?: string }) {
  const now = useNow(1000)
  const s = since ? Math.max(0, Math.round((now - Date.parse(since)) / 1000)) : 0
  return (
    <p className="flex items-center gap-2 text-small text-fg-2" role="status">
      <Dot tone="run" live />
      Analysing {name}… usually ~30s
      <span className="nums text-fg-3">· {s}s</span>
    </p>
  )
}

/**
 * Analyse: offered on the skill as it reads now, whatever became of its last change (held only while that change's pull
 * request is open: said on hover). One width whether it says Analyse or Analysing; before the skill loads, there but off.
 */
export function AnalyseButton({ d }: { d?: HealthDetail }) {
  const analyse = useHealthAct('analyse', { key: d?.key })
  const run = useAnalysisOf(d)
  const may = d?.analyse ?? { ok: !!d }
  return (
    <Button
      variant="ghost"
      size="sm"
      icon={Sparkles}
      act={analyse}
      busy={run.running || analyse.pending}
      busyText="Analysing"
      disabled={!d || !may.ok}
      tip={may.why ?? 'A model reads it as it is now and says what to change'}
      why="none"
    >
      Analyse
    </Button>
  )
}

const TESTED_TONE = { better: 'ok', same: 'ok', worse: 'fail', none: 'idle' } as const
/**
 * A change tried on the skill's own past runs (server/skillEval.ts): each run replayed without the change and with it,
 * judged blind. One line: under way with how far, the verdict with what it cost, or that it is not tested (other edits
 * were taken since, or no test ran yet), with the button that runs it.
 */
function Tested({ d, act }: { d: HealthDetail; act: ReturnType<typeof useHealthAct> }) {
  const t = d.proposal?.tested
  const going = d.testing && !d.testing.error ? d.testing : undefined
  const now = d.testedNow && t ? t : undefined
  const usd = (n: number) => `$${n.toFixed(2)}`
  return (
    <Stack gap={1}>
      <Cluster gap={2}>
        <Dot tone={going ? 'run' : now ? TESTED_TONE[now.verdict] : 'idle'} live={!!going} />
        <span className="min-w-0 text-small text-fg-2">
          {going
            ? going.total
              ? `Testing on past runs · replay ${Math.min(going.done + 1, going.total)} of ${going.total}`
              : 'Testing on past runs · finding runs to replay'
            : now
              ? `${now.why}${now.perRun ? ` · ${usd(now.perRun.before)} → ${usd(now.perRun.after)} a run` : ''}${now.costUsd ? ` · the test cost ${usd(now.costUsd)}` : ''}`
              : t
                ? 'Tested with other edits than the ones taken now'
                : 'Not tested on past runs'}
        </span>
        {!going && (
          <Button
            variant="ghost"
            size="sm"
            act={act}
            tip="Replays up to three of its finished runs twice, without the change and with it"
          >
            {now ? 'Test again' : 'Test'}
          </Button>
        )}
      </Cluster>
      {now?.cases
        .filter((c) => c.verdict === 'worse')
        .map((c) => (
          <p key={c.id} className="max-w-col-w text-small text-fg-3">
            {c.item}: {c.why.replace(/\.$/, '')}.
            {c.after.missing?.length ? ` Missing: ${c.after.missing.join('; ')}.` : ''}
          </p>
        ))}
      {d.testing?.error && <Why>{`The test failed: ${d.testing.error}`}</Why>}
    </Stack>
  )
}

/** `head`: Analyse is in the section's header (AnalyseButton), not on this line. */
export function Proposal({ d, owned, head }: { d: HealthDetail; owned: boolean; head?: boolean }) {
  const p = d.proposal
  const key = d.key
  const analyse = useHealthAct('analyse', { key })
  const run = useAnalysis(d)
  const running = run.running || analyse.pending
  const pr = useHealthAct('approve', { key, how: 'pr', confirm: true })
  const patch = useHealthAct('approve', { key, how: 'override' })
  const skip = useHealthAct('reject', { key })
  const fork = useHealthAct('fork', { key, confirm: true })
  const unpatch = useHealthAct('unpatch', { name: d.name })
  const test = useHealthAct('test', { key })
  const anyway = useHealthAct('approve', { key, how: 'pr', confirm: true, force: true })
  // its test on past runs, when it is for the edits taken now; found worse, publishing asks once more
  const tested = d.testedNow ? p?.tested : undefined
  const worse = tested?.verdict === 'worse'
  const live = p?.hunks.filter((h) => h.tag !== 'keep') ?? []
  const taken = live.filter((h) => h.decision !== 'reject').length
  return (
    <div className="space-y-1.5">
      <Cluster gap={2}>
        {running ? (
          <Analysing name={d.name} since={run.since} />
        ) : // (no change yet: said on the line the analysis takes while it runs, so pressing Analyse moves nothing)
        !p ? (
          head && <span className="text-small text-fg-3">No change proposed. Analyse asks a model for one.</span>
        ) : (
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
          {!head && (d.analyse?.ok ?? (!p || p.status === 'pending')) && (
            <Button
              variant="ghost"
              size="sm"
              icon={Sparkles}
              act={analyse}
              busy={running}
              busyText="Analysing"
              tip="A model reads it and proposes cuts"
            >
              Analyse
            </Button>
          )}
          {p?.status === 'pending' && !p.stale && taken > 0 && owned && (
            <Confirm
              variant="outline"
              size="sm"
              icon={GitPullRequest}
              confirm={worse ? 'Open PR anyway?' : 'Open PR?'}
              detail={worse ? 'Its test on past runs found it worse' : 'One commit, opened as a pull request'}
              onConfirm={() => void (worse ? anyway : pr).run()}
            >
              {worse ? 'Open PR anyway' : 'Open PR'}
            </Confirm>
          )}
          {p?.status === 'pending' && !p.stale && taken > 0 && !owned && !d.shadowed && (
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
      </Cluster>
      {!owned && d.shadowed && (
        <p className="max-w-col-w text-small text-fg-3">
          Shadowed: {d.shadowed} is read first, so a local patch changes nothing that runs. Tidy it, or fork this skill
          into one of yours.
        </p>
      )}
      {p?.status === 'pending' && !p.stale && taken > 0 && <Tested d={d} act={test} />}
      {p?.summary && !p.levers?.length && <Summary text={p.summary} />}
      {p?.status === 'committed' && p.commit && <Committed skillKey={key} c={p.commit} d={d} />}
      {d.patched && (
        <div className="flex items-center gap-2 text-small text-fg-2">
          <Dot tone={d.patched.stale ? 'wait' : 'ok'} />
          Patched locally{d.patched.stale ? ': the skill changed since, some edits no longer apply' : ''}
          <Button variant="ghost" size="sm" act={unpatch}>
            Remove patch
          </Button>
        </div>
      )}
      <Why>
        {p?.error ??
          analyse.error ??
          (run.error && `Analyse failed: ${run.error}`) ??
          pr.error ??
          anyway.error ??
          test.error ??
          patch.error ??
          fork.error ??
          unpatch.error}
      </Why>
    </div>
  )
}

/** A committed change: the version it makes, in its PR and not on main yet, then landed (as that version, or on main
 *  another way: a merge whose text is not the change's alone). Revert, a PR of its own, only once it is on main. */
function Committed({
  skillKey,
  c,
  d,
}: {
  skillKey: string
  c: NonNullable<NonNullable<HealthDetail['proposal']>['commit']>
  d: HealthDetail
}) {
  const revert = useHealthAct('revert', { key: skillKey })
  const url = c.pr ?? (c.repo ? `https://github.com/${c.repo}/commit/${c.sha}` : undefined)
  const fixed = (d.coming ?? d.landed)?.fixed.length ?? 0
  const onMain = !!d.landed || !!d.proposal?.landed
  return (
    <div className="flex items-center gap-2 text-small text-fg-2">
      <Dot tone={onMain ? 'ok' : 'run'} />
      {d.landed ? (
        <span>
          Landed as <span className="nums font-medium text-fg-1">v{d.landed.n}</span>
        </span>
      ) : d.coming ? (
        <span>
          <span className="nums font-medium text-fg-1">v{d.coming.n}</span>{' '}
          {c.pr ? (
            'in its pull request'
          ) : (
            <>
              on <span className="font-mono">{c.branch}</span>
            </>
          )}{' '}
          · not on main yet
        </span>
      ) : onMain ? (
        <span>On main</span>
      ) : (
        <span>
          <span className="font-mono">{c.sha.slice(0, 7)}</span> on <span className="font-mono">{c.branch}</span>
        </span>
      )}
      {fixed > 0 && (
        <span className="text-fg-3">
          · fixes {fixed} finding{fixed === 1 ? '' : 's'}
        </span>
      )}
      {url && (
        <a className="inline-flex items-center gap-1 text-accent-text" href={url} target="_blank" rel="noreferrer">
          {c.pr ? 'Pull request' : 'Commit'} <ExternalLink className="size-3" />
        </a>
      )}
      {onMain && (
        <Confirm
          variant="ghost"
          size="sm"
          icon={Undo2}
          confirm="Revert?"
          detail="A pull request that undoes it"
          onConfirm={() => void revert.run()}
        >
          Revert
        </Confirm>
      )}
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

/**
 * Your ~/.claude copy of the skill, as a status: it settles on its own (skillCopies.ts: linked, put aside and linked,
 * its edits out as a PR first), else why it can't, with Retry. A copy of a skill no source of yours has: where the
 * newest is, and Tidy copies.
 */
export function Copies({
  name,
  copies,
  settle,
}: {
  name: string
  copies?: HealthDetail['copies']
  settle?: HealthDetail['settle']
}) {
  const retry = useHealthAct('copies', { name, action: 'settle', confirm: true })
  const tidy = useHealthAct('copies', { name, action: 'tidy', confirm: true })
  const pr = settle?.pr?.match(/\/pull\/(\d+)/)?.[1]
  return (
    <div className="flex items-center gap-2 text-small text-fg-2">
      <Dot
        tone={!settle ? 'wait' : settle.fate === 'blocked' ? 'fail' : settle.fate === 'pr' ? 'wait' : 'ok'}
        hollow={settle?.fate === 'pr'}
      />
      <span className="min-w-0 flex-1">
        {!settle ? (
          <>
            Newest in {copies?.newest.where}; older in {copies?.stale.map((s) => s.where).join(', ')}
          </>
        ) : settle.fate === 'blocked' ? (
          <>Can't settle: {settle.why}</>
        ) : settle.fate === 'pr' ? (
          <>
            Your copy's edits:{' '}
            <a className="text-accent-text" href={settle.pr} target="_blank" rel="noreferrer">
              {pr ? `PR #${pr}` : 'PR'}
            </a>
            , links when it merges
          </>
        ) : settle.fate === 'aside' ? (
          <>Old copy put aside, linked to {settle.label}</>
        ) : (
          <>Linked to {settle.label}</>
        )}
      </span>
      {settle?.fate === 'blocked' ? (
        <span className="shrink-0">
          <Button variant="ghost" size="sm" act={retry}>
            Retry
          </Button>
        </span>
      ) : (
        !settle && (
          <span className="shrink-0">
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
        )
      )}
      <Why>{tidy.error}</Why>
    </div>
  )
}

/** Whether the skill's page says how your copy stands: diverged copies, or a copy that settled other than plainly linked. */
export const copiesShown = (d: HealthDetail) => !!d.copies || (!!d.settle && d.settle.fate !== 'linked')
