// A change across skills (server/skillChange.ts), on one page: the instruction, the draft's progress in place, then each
// skill on one line with what the checks say (contracts, passages not found again, references, tokens, score and the cost a
// run, before → after), the passages and references to look at, and each skill's diff (new skills first) in the same review
// as a skill's own change, take or skip per edit and per skill. A change is started, and redrafted with a note, from the chat
// box (chat.ts): this page has no field for either. Commit or Open PR lands it, one per source repository.
import { Swap } from '../../design/Swap.tsx'
import type { ReactNode } from 'react'
import {
  ArrowRight,
  Check,
  FilePen,
  FilePlus2,
  FileX2,
  GitBranch,
  GitPullRequest,
  Link2,
  Link2Off,
  RotateCcw,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { Button, Why } from '../../design/Button.tsx'
import { Confirm } from '../../design/Confirm.tsx'
import { Dot } from '../../design/Dot.tsx'
import { Segmented } from '../../design/Segmented.tsx'
import { SkeletonRows } from '../../design/Skeleton.tsx'
import { Tip } from '../../design/Tip.tsx'
import { PageHead } from '../../next/kit/PageHead.tsx'
import { SectionLabel } from '../../next/kit/Row.tsx'
import { useAct } from '../../act.ts'
import { api, useNow } from '../../lib.ts'
import { refresh, useApi } from '../../query.ts'
import type { ChangeDetail, ChangesView } from '../../../server/skillChange.ts'
import { DiffReview, type Decision } from './DiffReview.tsx'
import { kTok } from './SkillHealth.tsx'
import type { Send } from './chat.ts'

export type ChangesRead = { changes: ChangesView; sources: { key: string; label: string; owned: boolean }[] }
export const useChanges = () => useApi<ChangesRead>('/skills/changes')

/** A write's answer: its result, or its error thrown (the control shows it); the change and the skills read again. */
const said = (r: { error?: string; result?: unknown }) => {
  if (r?.error) throw new Error(r.error)
  refresh('/skills/change')
  refresh('/skills/health')
  return r?.result
}
function useChangeAct(path: string, body: object, onDone?: (v: unknown) => void) {
  return useAct(() => api(`/skills/change/${path}`, body).then(said), { onDone })
}

/** The write of the chat box (chat.ts): a draft or a redraft, through useAct (one at a time). Its answer: the change (a draft's
 *  id); a failure is said through `say` and answers nothing. */
export function useSendChange(say: (m: string, tone?: 'move' | 'hint') => void): Send {
  const act = useAct(
    (a: Parameters<Send>[0]) =>
      api(a.kind === 'draft' ? '/skills/change/draft' : '/skills/change/redraft', bodyOf(a)).then((r) => {
        refresh('/skills/changes')
        return said(r) as { id?: string } | null
      }),
    { onError: (e) => say(e.message, 'hint') },
  )
  return async (a) => (await act.run(a)) ?? {}
}
const bodyOf = (a: Parameters<Send>[0]) =>
  a.kind === 'draft'
    ? { instruction: a.instruction, ...(a.focus && { focus: a.focus }), ...(a.sources && { sources: a.sources }) }
    : { id: a.id, note: a.note }

const KIND = {
  new: { icon: FilePlus2, label: 'New' },
  changed: { icon: FilePen, label: 'Changed' },
  removed: { icon: FileX2, label: 'Removed' },
} as const

/** The page: one change. */
export function ChangePage({ id, lead, onPick }: { id: string; lead?: ReactNode; onPick: (skill: string) => void }) {
  const q = useApi<ChangeDetail>(`/skills/change?id=${encodeURIComponent(id)}`)
  const c = q.data
  const drafting = c?.status === 'drafting'
  return (
    <div className="flex h-full min-h-0 flex-col" data-skill-page="">
      <div className="sk-head flex-none">
        <PageHead
          fit
          lead={lead}
          name={<h1 className="truncate text-title font-semibold text-fg-1">{c ? c.title : 'Change across skills'}</h1>}
          sub={c ? <Sub c={c} /> : undefined}
          tools={c && !drafting ? <Discard id={c.id} status={c.status} /> : undefined}
        />
      </div>
      <div className="stage dock-clear min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
        <div data-dock-stage="" className="sk-page px-pane-pad pb-6">
          {!c ? <SkeletonRows rows={6} size="sm" /> : <Body c={c} onPick={onPick} />}
        </div>
      </div>
    </div>
  )
}

function Sub({ c }: { c: ChangeDetail }) {
  const n = c.skills.length
  return (
    <span className="nums">
      {Object.values(c.sourceLabels).join(', ')}
      {n ? ` · ${n} skill${n === 1 ? '' : 's'}` : ''}
      {c.costUsd ? ` · $${c.costUsd.toFixed(2)}` : ''}
      {c.drafts.length > 1 ? ` · draft ${c.drafts.at(-1)!.n}` : ''}
    </span>
  )
}

/** The draft running: the time so far (from the server: a reload shows it as it is). On the Instruction's label row, so a
 *  (re)draft starting or ending moves nothing under it. */
function Drafting({ since }: { since?: string }) {
  const now = useNow(1000)
  const s = since ? Math.max(0, Math.round((now - Date.parse(since)) / 1000)) : 0
  return (
    <span className="flex items-center gap-1.5 font-normal text-fg-2" role="status" title="Usually a few minutes">
      <Dot tone="run" live />
      Drafting
      <span className="nums text-fg-3">
        {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
      </span>
    </span>
  )
}

type D = NonNullable<ChangeDetail['draft']>
function Body({ c, onPick }: { c: ChangeDetail; onPick: (skill: string) => void }) {
  const d = c.draft
  return (
    <div className="sk-change">
      <div className="sk-change-rail">
        <section className="card space-y-1.5">
          <SectionLabel end={c.status === 'drafting' ? <Drafting since={c.since} /> : undefined}>
            Instruction
          </SectionLabel>
          <p className="text-small text-fg-1 whitespace-pre-wrap">{c.instruction}</p>
          {d?.summary && <p className="text-small text-fg-3">{d.summary}</p>}
          {c.stale && (
            <p className="flex h-ctl-sm items-center gap-2 text-small text-fg-2">
              <Dot tone="wait" />
              Stale: {c.stale.skills.join(', ')} changed upstream; a note in the chat redrafts it
            </p>
          )}
          <Why>{c.error}</Why>
        </section>
        {d ? (
          <>
            <Checks c={c} d={d} onPick={onPick} />
            <Lost c={c} d={d} />
            <Refs c={c} d={d} />
            <Land c={c} d={d} />
            <Drafts c={c} />
          </>
        ) : (
          c.status === 'drafting' && <SkeletonRows rows={4} size="sm" />
        )}
      </div>
      <div className="sk-change-main">
        {d ? (
          d.skills.map((sk) => <SkillDiff key={sk.key} c={c} sk={sk} />)
        ) : c.status === 'drafting' ? (
          <SkeletonRows rows={10} size="sm" />
        ) : null}
      </div>
    </div>
  )
}

const ICON = 'size-3.5 shrink-0'
/** One line per skill: its kind, name, what the change does to it, and each check's word. */
function Checks({ c, d, onPick }: { c: ChangeDetail; d: D; onPick: (skill: string) => void }) {
  return (
    <section className="card">
      <SectionLabel count={d.rows.length}>Checks</SectionLabel>
      <ul>
        {d.rows.map((r) => {
          const K = KIND[r.kind]
          const contract =
            r.contracts === 'lost' ? (
              <ShieldAlert className={`${ICON} text-fail-text`} aria-label="A contract is lost" />
            ) : (
              <ShieldCheck
                className={`${ICON} ${r.contracts === 'moved' ? 'text-accent-text' : 'text-ok-text'}`}
                aria-label={r.contracts === 'moved' ? 'Contracts moved, still produced' : 'Contracts kept'}
              />
            )
          return (
            <li
              key={`${r.source}/${r.name}`}
              className={`sk-check grid h-row-sm items-center gap-2 text-small ${r.skip ? 'text-fg-4' : ''}`}
            >
              <Tip text={K.label}>
                <K.icon className={`${ICON} text-fg-3`} aria-label={K.label} />
              </Tip>
              <Button
                variant="bare"
                onClick={() => (r.kind === 'new' ? undefined : onPick(r.name))}
                className={`truncate text-left font-mono ${r.skip ? 'line-through' : 'text-fg-1'}`}
                {...{ title: r.note }}
              >
                {r.name}
              </Button>
              <span className="min-w-0 truncate text-meta text-fg-3">{r.note}</span>
              <Tip
                text={
                  r.contracts === 'lost'
                    ? 'A contract is lost'
                    : r.contracts === 'moved'
                      ? 'Contracts moved'
                      : 'Contracts kept'
                }
              >
                {contract}
              </Tip>
              <Tip
                text={r.lost ? `${r.lost} removed passage${r.lost === 1 ? '' : 's'} not found again` : 'Nothing lost'}
              >
                <span className={`nums inline-flex items-center gap-0.5 ${r.lost ? 'text-wait-text' : 'text-fg-4'}`}>
                  <ScrollText className={ICON} aria-hidden />
                  {r.lost || ''}
                </span>
              </Tip>
              <Tip text={r.broken ? `${r.broken} reference${r.broken === 1 ? '' : 's'} broken` : 'References resolve'}>
                <span className={`nums inline-flex items-center gap-0.5 ${r.broken ? 'text-fail-text' : 'text-fg-4'}`}>
                  {r.broken ? <Link2Off className={ICON} aria-hidden /> : <Link2 className={ICON} aria-hidden />}
                  {r.broken || ''}
                </span>
              </Tip>
              <Tip text="Tokens a load, before → after">
                <span className="nums text-right text-meta text-fg-2">
                  {r.kind === 'new' ? '' : `${kTok(r.tokens.before)}→`}
                  {r.kind === 'removed' ? '0' : kTok(r.tokens.after)}
                </span>
              </Tip>
              <Tip
                text={`Health score${r.perRun ? ` · $${r.perRun.before.toFixed(2)} → $${r.perRun.after.toFixed(2)} a run` : ''}`}
              >
                <span className="nums text-right text-meta text-fg-2">
                  {r.score?.before !== undefined && r.kind !== 'new' ? `${r.score.before}→` : ''}
                  {r.score?.after ?? '–'}
                </span>
              </Tip>
            </li>
          )
        })}
      </ul>
      <p className="nums pt-1 text-meta text-fg-3">
        Draft ${d.costUsd.toFixed(2)} of ${d.budgetUsd.toFixed(2)}
      </p>
    </section>
  )
}

/** Removed passages found nowhere: each marked dropped on purpose, or left for a redraft. */
function Lost({ c, d }: { c: ChangeDetail; d: D }) {
  const lost = d.checks.passages.filter((p) => !p.to)
  if (!lost.length) return null
  return (
    <section className="card">
      <SectionLabel count={lost.filter((p) => !p.dropped).length}>Not found again</SectionLabel>
      <ul className="space-y-1">
        {lost.map((p) => (
          <LostRow key={p.id} id={c.id} p={p} />
        ))}
      </ul>
    </section>
  )
}
function LostRow({ id, p }: { id: string; p: D['checks']['passages'][number] }) {
  const mark = useChangeAct('dropped', { id, passage: p.id, dropped: !p.dropped })
  return (
    <li className="flex h-row-sm items-center gap-2 text-small">
      <Dot tone={p.dropped ? 'idle' : 'wait'} />
      <span className="nums shrink-0 font-mono text-meta text-fg-3">
        {p.skill}/{p.file}:{p.line}
      </span>
      <Tip focusable text={p.text} className="min-w-0 flex-1">
        <span className={`block truncate ${p.dropped ? 'text-fg-4 line-through' : 'text-fg-2'}`}>{p.text}</span>
      </Tip>
      <Button variant="ghost" size="sm" act={mark} icon={p.dropped ? RotateCcw : Trash2}>
        <Swap on={p.dropped} alt="Keep">
          Dropped
        </Swap>
      </Button>
    </li>
  )
}

/** References to look at: broken ones with their fix, Concierge's picks first. A fix that applies in place is a click. */
function Refs({ c, d }: { c: ChangeDetail; d: D }) {
  const bad = d.checks.refs.filter((r) => !r.ok).sort((a, b) => Number(b.kind === 'pick') - Number(a.kind === 'pick'))
  const lost = d.checks.contracts.filter((x) => x.state === 'lost')
  if (!bad.length && !lost.length) return null
  return (
    <section className="card">
      <SectionLabel count={bad.length + lost.length}>To fix</SectionLabel>
      <ul className="space-y-0.5">
        {lost.map((x) => (
          <li key={`${x.skill}:${x.id}`} className="flex h-row-sm items-center gap-2 text-small">
            <ShieldAlert className={`${ICON} text-fail-text`} aria-hidden />
            <span className="font-mono text-meta text-fg-3">{x.skill}</span>
            <span className="min-w-0 truncate text-fg-2">{x.label} lost</span>
          </li>
        ))}
        {bad.map((r, i) => (
          <li key={i} className="flex h-row-sm items-center gap-2 text-small">
            <Link2Off className={`${ICON} text-fail-text`} aria-hidden />
            <span className="nums shrink-0 font-mono text-meta text-fg-3">
              {r.file ? `${r.skill}/${r.file}:${r.line}` : r.kind === 'pick' ? 'picked' : 'Concierge'}
            </span>
            <span className="min-w-0 truncate font-mono text-meta text-fg-2">{r.ref}</span>
            {r.fix &&
              ('canFix' in r && r.canFix && c.status === 'ready' ? (
                <FixRef id={c.id} r={r} />
              ) : (
                <span className="ml-auto inline-flex min-w-0 shrink items-center gap-1 text-meta text-fg-3">
                  <ArrowRight className="size-3 shrink-0" aria-hidden />
                  <span className="truncate font-mono">{r.fix}</span>
                </span>
              ))}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** A broken reference's fix, applied to the draft in its place (the line rewritten, the checks again); a feature's pick of a
 *  removed skill: switched to the replacement when the change lands (a click again: not switched). */
function FixRef({ id, r }: { id: string; r: D['checks']['refs'][number] }) {
  const fix = useChangeAct('fix', { id, skill: r.skill, file: r.file, line: r.line, ref: r.ref })
  const on = 'switching' in r && r.switching
  return (
    <Button
      variant="bare"
      act={fix}
      icon={on ? Check : ArrowRight}
      iconClass="size-3"
      tip={r.kind !== 'pick' ? 'Apply it' : on ? 'Switches when it lands' : 'Switch to it when it lands'}
      className={`ml-auto inline-flex min-w-0 shrink items-center gap-1 text-meta hover:text-fg-1 ${on ? 'text-ok-text' : 'text-fg-3'}`}
    >
      <span className="truncate font-mono">{r.fix}</span>
    </Button>
  )
}

/** Land it: one commit or PR per source repository; after, where each went. */
function Land({ c, d }: { c: ChangeDetail; d: D }) {
  const push = useChangeAct('land', { id: c.id, how: 'push', confirm: true })
  const pr = useChangeAct('land', { id: c.id, how: 'pr', confirm: true })
  const taken = d.rows.filter((r) => r.taken > 0).length
  const repos = new Set(d.rows.filter((r) => r.taken > 0).map((r) => r.source)).size
  if (c.status === 'committed')
    return (
      <section className="card space-y-1">
        <SectionLabel>Landed</SectionLabel>
        {Object.entries(c.commits ?? {}).map(([src, k]) => (
          <p key={src} className="flex h-ctl-sm items-center gap-2 text-small text-fg-2">
            <Check className={`${ICON} text-ok-text`} aria-hidden />
            {c.sourceLabels[src] ?? src}
            {k.pr ? (
              <a className="text-accent-text" href={k.pr} target="_blank" rel="noreferrer">
                {k.pr.replace(/^.*\/pull\//, 'PR #')}
              </a>
            ) : (
              <span className="font-mono text-meta">{k.branch}</span>
            )}
            <span className="text-fg-3">· not on main yet</span>
          </p>
        ))}
      </section>
    )
  const blocked = c.status !== 'ready' || !!c.stale || !taken
  const n = `${repos} repo${repos === 1 ? '' : 's'}`
  // the features switched to a removed skill's replacement (its pick's fix, clicked): made once the replacement is there
  const sw = d.checks.refs
    .filter((r) => 'switching' in r && r.switching)
    .map((r) => `${r.ref.split(':')[0]} → ${r.fix}`)
  const then = sw.length ? `; then ${sw.join(', ')}` : ''
  return (
    <section className="card">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="nums text-small text-fg-2">
          {taken} skill{taken === 1 ? '' : 's'} · {n}
        </span>
        <span className="ml-auto flex gap-1">
          <Confirm
            variant="outline"
            size="sm"
            icon={GitBranch}
            confirm="Push?"
            detail={`One commit per repository, on a branch of its own: ${n}${then}`}
            disabled={blocked}
            onConfirm={() => void push.run()}
          >
            Commit
          </Confirm>
          <Confirm
            variant="primary"
            size="sm"
            icon={GitPullRequest}
            confirm="Open PR?"
            detail={`One pull request per repository: ${n}${then}`}
            disabled={blocked}
            onConfirm={() => void pr.run()}
          >
            Open PR
          </Confirm>
        </span>
      </div>
      <Why>{push.error ?? pr.error}</Why>
    </section>
  )
}

/** The drafts made so far, oldest first: a new one lands below and moves none of them (the newest, marked, is shown). */
function Drafts({ c }: { c: ChangeDetail }) {
  if (c.drafts.length < 2) return null
  return (
    <section className="card">
      <SectionLabel count={c.drafts.length}>Drafts</SectionLabel>
      <ul>
        {c.drafts.map((x, i) => (
          <li key={x.n} className="flex h-row-sm items-center gap-2 text-small">
            <Dot tone={i === c.drafts.length - 1 ? 'accent' : 'idle'} />
            <span className="nums w-6 shrink-0 text-fg-2">{x.n}</span>
            <span className="min-w-0 flex-1 truncate text-fg-3">{x.note ?? 'from the instruction'}</span>
            <span className="nums shrink-0 text-meta text-fg-3">
              {x.skills} skills · ${x.costUsd.toFixed(2)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** One skill of the change: its line (take or skip it whole), then its diff, edit by edit. */
function SkillDiff({ c, sk }: { c: ChangeDetail; sk: D['skills'][number] }) {
  const whole = useAct((take: boolean) => api('/skills/change/skill', { id: c.id, skill: sk.key, take }).then(said))
  const hunk = useAct((ids: string[], decision: Decision) =>
    api('/skills/change/hunk', { id: c.id, skill: sk.key, ids, decision }).then(said),
  )
  const K = KIND[sk.kind]
  const open = c.status === 'ready'
  const live = sk.hunks.filter((h) => h.tag !== 'keep')
  return (
    <section className="card space-y-2" aria-label={sk.name}>
      <div className="flex h-ctl-md items-center gap-2">
        <K.icon className={`${ICON} text-fg-3`} aria-hidden />
        <span className="font-mono text-small font-semibold text-fg-1">{sk.name}</span>
        <span className="min-w-0 truncate text-meta text-fg-3">
          {K.label}
          {sk.splitFrom?.length ? ` · from ${sk.splitFrom.join(', ')}` : ''}
          {sk.splitTo?.length ? ` · to ${sk.splitTo.join(', ')}` : ''}
          {` · ${sk.files.length} file${sk.files.length === 1 ? '' : 's'}`}
        </span>
        <span className="ml-auto">
          <Segmented<'take' | 'skip'>
            size="sm"
            label={`${sk.name}, whole`}
            value={sk.skip ? 'skip' : 'take'}
            onChange={(v) => open && void whole.run(v === 'take')}
            options={[
              { id: 'take', label: 'Take' },
              { id: 'skip', label: 'Skip' },
            ]}
          />
        </span>
      </div>
      {!sk.skip && live.length > 0 && (
        <DiffReview
          key={`${sk.key}:${c.drafts.at(-1)?.n}`}
          d={{
            key: sk.key,
            files: sk.files,
            findings: [],
            score: undefined,
            proposal: { hunks: sk.hunks, tokensBefore: sk.tokens.before, tokensAfter: sk.tokens.after },
          }}
          post={hunk.run}
        />
      )}
      <Why>{whole.error}</Why>
    </section>
  )
}

function Discard({ id, status }: { id: string; status: string }) {
  const go = useChangeAct('discard', { id })
  if (status === 'committed') return null
  return (
    <Confirm variant="ghost" size="sm" icon={Trash2} confirm="Discard?" onConfirm={() => void go.run()}>
      Discard
    </Confirm>
  )
}

/** The open changes, one line each, under the list's Overview row. */
export function ChangeRows({ current, onOpen }: { current?: string; onOpen: (id: string) => void }) {
  const q = useChanges()
  // the newest few; a landed one stays until its skills read what it made (the server leaves it out then)
  const open = (q.data?.changes ?? []).slice(0, 4)
  return (
    <>
      {open.map((c) => (
        <Button
          key={c.id}
          variant="ghost"
          onClick={() => onOpen(c.id)}
          aria-current={current === c.id}
          className={`flex w-full !justify-between gap-2 rounded-none !px-5 py-2 text-left ${current === c.id ? 'sel-row' : ''}`}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Dot
              tone={
                c.status === 'drafting'
                  ? 'run'
                  : c.stale
                    ? 'wait'
                    : c.status === 'failed'
                      ? 'fail'
                      : c.status === 'committed'
                        ? 'ok'
                        : 'accent'
              }
              live={c.status === 'drafting'}
            />
            <span className="truncate text-small font-medium text-fg-1">{c.title}</span>
          </span>
          <span className="nums shrink-0 text-meta text-fg-3">
            <Swap on={c.status === 'drafting'} alt="drafting">
              {c.skills.length} skills
            </Swap>
          </span>
        </Button>
      ))}
    </>
  )
}
