// Intent and Understanding, opened: one page, read top to bottom, nothing clipped. The card (written in seconds, the
// same words as its tile) leads; the PR's explanation (Explain: slower, written once per PR, only when you ask) adds
// the detail under it. A line you want more of opens where it is. What is new since you last looked is marked, and
// Intent's checks tick off as you go (both kept in this browser only).
import { Check, ChevronRight, CircleDashed, Copy, ExternalLink, LoaderCircle, Send, Sparkles, X } from 'lucide-react'
import { useMemo, useEffect, useState, type ReactNode } from 'react'
import type { Brief, Topic } from '../../server/discussions.ts'
import type { Overlay } from '../../server/explain.ts'
import { DIMS, type Dim, type LevelNode } from '../../server/levels.ts'
import { api, enc } from '../lib.ts'
import { keepSame, useApi } from '../query.ts'
import { Md } from '../components/Md.tsx'
import { ago } from '../time.ts'
import { Glossary, said, Termed } from './Termed.tsx'

type Explained = { overlay?: Overlay; stale?: boolean; task?: { state: string } }
type Msg = { who: string; text: string; at: string }
type Toast = (m: string, tone?: 'ok' | 'error') => void

// --- what this browser has already seen, and ticked -------------------------------------------------------------
const read = (k: string): string[] | undefined => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : undefined } catch { return undefined } }
const write = (k: string, v: string[]) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* not kept */ } }
/** Which lines are new since this page was last open here: none the first time (everything would be). */
function useSeen(key: string, lines: string[]) {
  const before = useMemo(() => { const v = read(key); return v ? new Set(v) : undefined }, [key])
  const all = lines.join('\n')
  // looked at for a moment: seen
  useEffect(() => { if (!lines.length) return; const t = setTimeout(() => write(key, lines.slice(0, 300)), 1500); return () => clearTimeout(t) }, [key, all]) // eslint-disable-line react-hooks/exhaustive-deps
  const isNew = (x?: string) => !!x && !!before && !before.has(x)
  return { isNew, back: !!before, count: before ? lines.filter((x) => !before.has(x)).length : 0 }
}
function useTicks(key: string) {
  const [on, setOn] = useState(() => new Set(read(key) ?? []))
  useEffect(() => setOn(new Set(read(key) ?? [])), [key])
  const flip = (x: string) => setOn((s) => { const n = new Set(s); if (!n.delete(x)) n.add(x); write(key, [...n]); return n })
  return { on, flip }
}
const New = ({ on }: { on: boolean }) => on ? <span className="ml-1.5 inline-block size-1.5 shrink-0 translate-y-[-1px] rounded-full bg-[var(--lane)] align-middle" title="New since you last looked"><span className="sr-only">new</span></span> : null

// --- the pieces ---------------------------------------------------------------------------------------------------
const Section = ({ label, aside, children }: { label: string; aside?: ReactNode; children: ReactNode }) => (
  <section className="space-y-1.5">
    <p className="flex items-baseline gap-2"><span className="label text-fg-4">{label}</span>{aside && <span className="text-micro text-fg-4">{aside}</span>}</p>
    {children}
  </section>
)
/** Label at the left, the line beside it: the card's own rows (Before, Now, Problem…). */
const Rows = ({ rows }: { rows: [string, ReactNode, string?][] }) => (
  <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5">
    {rows.map(([k, v, tone]) => <div key={k} className="contents"><dt className="label pt-[3px] text-fg-4">{k}</dt><dd className={`text-small leading-snug ${tone ?? 'text-fg-1'}`}>{v}</dd></div>)}
  </dl>
)
/** A line that opens in place on what is behind it (nothing floats, nothing is cut). */
function Row({ title, line, why, icon, faded, fresh, children }: { title: string; line?: string; why?: string; icon?: ReactNode; faded?: boolean; fresh?: boolean; children?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const body = (
    <>
      <span className="flex min-w-0 items-start gap-2">
        {icon ?? <ChevronRight className={`mt-[3px] size-3.5 shrink-0 text-fg-4 transition-transform duration-150 ${open ? 'rotate-90' : ''} ${children ? '' : 'invisible'}`} />}
        <span className="min-w-0 flex-1">
          <span className={`text-small font-medium ${faded ? 'text-fg-3' : 'text-fg-1'}`}><Termed text={title} /><New on={!!fresh} /></span>
          {line && <span className={`block text-small leading-snug ${faded ? 'text-fg-4' : 'text-fg-2'}`}><Termed text={line} /></span>}
          {why && <span className="block text-meta leading-snug text-fg-3"><Termed text={why} /></span>}
        </span>
      </span>
    </>
  )
  if (!children) return <li className="px-2 py-1.5">{body}</li>
  return (
    <li className="rounded-ctl">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="w-full rounded-ctl px-2 py-1.5 text-left transition-colors hover:bg-hover">{body}</button>
      {open && <div className="space-y-3 pb-2 pl-[30px] pr-2 pt-1">{children}</div>}
    </li>
  )
}

/** A card's bold-labelled parts ("**Problem** …"), in order. */
const partsOf = (long: string) => [...long.matchAll(/(?:^|\n)\s*(?:[-*]\s*)?\*\*([^*\n]+?)\*\*:?\s*([\s\S]*?)(?=\n\s*(?:[-*]\s*)?\*\*[^*\n]+\*\*|$)/g)]
  .map((m) => ({ label: m[1].replace(/:$/, '').trim(), text: m[2].trim() })).filter((p) => p.text && p.label !== 'Asked')
// the parts the card's picture already says (the rest show under it as rows)
const SHOWN: Record<Topic, string[]> = { understanding: ['before → after', 'before -> after', 'the path'], intent: ['problem', 'decision', 'set aside', 'open'] }

// --- the card: written in seconds ------------------------------------------------------------------------------------

function CardLead({ topic, b, isNew, onSteer, toast }: { topic: Topic; b: Brief; isNew: (x?: string) => boolean; onSteer?: (text: string) => Promise<unknown>; toast: Toast }) {
  const d = b.diagram
  const parts = partsOf(b.long)
  const rest = d ? parts.filter((p) => !SHOWN[topic]?.includes(p.label.toLowerCase())) : parts
  return (
    <div className="space-y-4">
      {d?.kind === 'path' && (
        <>
          {(d.before || d.after) && <Rows rows={[['Before', <>{d.before}<New on={isNew(d.before)} /></>, 'text-fg-3'], ['Now', <>{d.after}<New on={isNew(d.after)} /></>]]} />}
          {!!d.steps.length && (
            <Section label="The path">
              <ol className="space-y-2">
                {d.steps.map((s, i) => (
                  <li key={i} className="flex gap-2.5">
                    <span className="mt-px flex size-5 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_oklch,var(--lane)_16%,transparent)] text-micro font-semibold tabular-nums text-fg-1">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="text-small font-medium text-fg-1">{s.label}<New on={isNew(s.label)} /></span>
                      {s.detail && <span className="block text-small leading-snug text-fg-2">{s.detail}</span>}
                      {s.file && <code className="block truncate font-mono text-micro text-fg-4" title={s.file}>{s.file}</code>}
                    </span>
                  </li>
                ))}
              </ol>
            </Section>
          )}
        </>
      )}
      {d?.kind === 'fork' && (
        <div className="space-y-3">
          {d.problem && <Rows rows={[['Problem', <>{d.problem}<New on={isNew(d.problem)} /></>]]} />}
          <ul className="space-y-1.5">
            <li className="flex gap-2.5 rounded-ctl bg-[color-mix(in_oklch,var(--lane)_10%,transparent)] px-2.5 py-2 ring-1 ring-[color-mix(in_oklch,var(--lane)_35%,transparent)]">
              <Check className="mt-[3px] size-3.5 shrink-0 text-[var(--lane)]" />
              <span className="min-w-0 flex-1"><span className="label mr-1.5 text-fg-3">Chosen</span><span className="text-small font-semibold text-fg-1">{d.chosen.label}<New on={isNew(d.chosen.label)} /></span>
                {d.chosen.why && <span className="block text-small leading-snug text-fg-2">{d.chosen.why}</span>}</span>
            </li>
            {d.setAside.map((x) => (
              <li key={x.label} className="flex gap-2.5 px-2.5 py-1">
                <X className="mt-[3px] size-3.5 shrink-0 text-fg-4" />
                <span className="min-w-0 flex-1"><span className="label mr-1.5 text-fg-4">Set aside</span><span className="text-small text-fg-2 line-through decoration-fg-4/50">{x.label}</span><New on={isNew(x.label)} />
                  {x.why && <span className="block text-small leading-snug text-fg-3">{x.why}</span>}</span>
              </li>
            ))}
            {d.open.map((x) => (
              <li key={x} className="group/o flex gap-2.5 px-2.5 py-1">
                <CircleDashed className="mt-[3px] size-3.5 shrink-0 text-wait-text" />
                <span className="min-w-0 flex-1"><span className="label mr-1.5 text-wait-text">Open</span><span className="text-small text-fg-1">{x}</span><New on={isNew(x)} />
                  <span className="mt-1 flex flex-wrap gap-1.5 [@media(hover:hover)]:invisible [@media(hover:hover)]:group-focus-within/o:visible [@media(hover:hover)]:group-hover/o:visible">
                    <button onClick={() => navigator.clipboard.writeText(x).then(() => toast('Copied: paste it to the author'), (e: Error) => toast(e.message, 'error'))} className="inline-flex items-center gap-1 rounded-chip px-1.5 py-0.5 text-micro font-medium text-fg-3 ring-1 ring-line hover:bg-hover hover:text-fg-1"><Copy className="size-3" />Copy for the author</button>
                    {onSteer && <button onClick={() => onSteer(`An open decision on this work: ${x}\nDecide it if the code and the ticket settle it, and say which way and why; if they don't, say what you need to decide it.`).then(() => toast('Sent to the agent'), (e: Error) => toast(e.message, 'error'))}
                                        title="Sends it to this PR's agent, which starts a run" className="inline-flex items-center gap-1 rounded-chip px-1.5 py-0.5 text-micro font-medium text-fg-3 ring-1 ring-line hover:bg-hover hover:text-fg-1"><Send className="size-3" />Ask the agent</button>}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!!rest.length && <Rows rows={rest.map((p) => [p.label, <><Md text={p.text} className="text-small leading-snug [&>*:first-child]:!mt-0 [&_p]:!my-0" /></>])} />}
      {!d && !parts.length && <Md text={b.long} className="text-small leading-relaxed" />}
    </div>
  )
}

// --- the detail: the PR's explanation -------------------------------------------------------------------------

const DIM: Record<Dim, string> = { behaviour: 'Behaviour', data: 'Data', contract: 'Contract', logic: 'Logic', wiring: 'Wiring', security: 'Security', safety: 'Safety net' }
/** A file's line is titled by what it is, never its name: the model's words, else the start of what it does now. */
const titleOf = (n: LevelNode) => n.path && (!n.title || n.title.includes('.') || n.title === n.path.split('/').pop()) ? (said(n.after) ?? '').split(/[.:;,(]/)[0].split(' ').slice(0, 6).join(' ') : n.title

function Change({ n, kids, repo, sha, fresh }: { n: LevelNode; kids: (id: string) => LevelNode[]; repo: string; sha?: string; fresh: boolean }) {
  const how = kids(n.id), files = how.flatMap((h) => (h.path ? [h] : kids(h.id).filter((f) => f.path)))
  const rows: [string, ReactNode, string?][] = ([["Who it's for", n.who], ['When', n.when], ['Before', n.before, 'text-fg-3']] as [string, string | undefined, string?][])
    .filter(([, v]) => v).map(([k, v, t]) => [k, <Termed text={v} />, t])
  const deep = rows.length || n.story || how.some((h) => !h.path) || files.length
  return (
    <Row title={titleOf(n)} line={n.after} why={n.why} fresh={fresh}>
      {deep ? <>
        {!!rows.length && <Rows rows={rows} />}
        {n.story && <div className="rounded-ctl bg-fill px-2.5 py-2"><p className="label text-fg-4">Example</p><p className="mt-0.5 text-small leading-relaxed text-fg-1"><Termed text={n.story} /></p></div>}
        {how.some((h) => !h.path) && <Section label="How it works"><ul className="space-y-1.5">{how.filter((h) => !h.path).map((h) => <li key={h.id}><p className="text-small font-medium text-fg-1"><Termed text={titleOf(h)} /></p>{h.after && <p className="text-small leading-snug text-fg-2"><Termed text={h.after} /></p>}</li>)}</ul></Section>}
        {!!files.length && <Section label="Where it lives"><ul className="space-y-1">{files.map((f) => (
          <li key={f.id}><a href={sha ? `https://github.com/${repo}/blob/${sha}/${f.path}` : undefined} target="_blank" rel="noreferrer" className="group/f block">
            <span className="text-small text-fg-1 group-hover/f:underline">{said(titleOf(f))}</span><span className="block truncate font-mono text-micro text-fg-4" title={f.path}>{f.path}</span></a></li>
        ))}</ul></Section>}
      </> : undefined}
    </Row>
  )
}

function UnderstandingDetail({ o, repo, isNew }: { o: Overlay; repo: string; isNew: (x?: string) => boolean }) {
  const lv = o.levels!
  const kids = (id: string) => lv.nodes.filter((n) => n.parent === id)
  const at = (l: number) => lv.nodes.filter((n) => n.level === l)
  const changes = at(3), byDim = DIMS.map((d) => [d, changes.filter((n) => n.dim === d)] as const)
  const unchanged = byDim.filter(([, ns]) => !ns.length).map(([d]) => DIM[d])
  const one = (n: LevelNode) => <Change key={n.id} n={n} kids={kids} repo={repo} sha={o.headSha} fresh={isNew(n.title)} />
  return (
    <div className="space-y-4">
      {!!at(1).length && <Section label="New to this?"><ul className="-mx-2">{at(1).map(one)}</ul></Section>}
      {!!at(2).length && <Section label="The problem"><ul className="-mx-2">{at(2).map(one)}</ul></Section>}
      <Section label="What changes" aside={unchanged.length ? `Unchanged: ${unchanged.join(' · ')}` : undefined}>
        <div className="space-y-2">
          {byDim.filter(([, ns]) => ns.length).map(([d, ns]) => (
            <div key={d} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3">
              <p className="pt-2 text-meta font-medium text-fg-3">{DIM[d]}</p>
              <ul className="-ml-2">{ns.map(one)}</ul>
            </div>
          ))}
        </div>
      </Section>
    </div>
  )
}

function IntentDetail({ o, repo, isNew, prId }: { o: Overlay; repo: string; isNew: (x?: string) => boolean; prId: string }) {
  const r = o.levels?.review
  const ticks = useTicks(`card-checks:${prId}`)
  const href = (path: string, lines?: string) => { const [a, b] = (lines ?? '').split(/[-–]/).map((x) => Number(x.trim())); return `https://github.com/${repo}/blob/${o.headSha}/${path}${a ? `#L${a}${b ? `-L${b}` : ''}` : ''}` }
  const TONE = { high: 'bg-fail', medium: 'bg-wait', low: 'bg-ok' } as const
  if (!r) return <Section label="Risk"><p className="flex items-start gap-2 text-small text-fg-1"><span className={`mt-1.5 size-1.5 shrink-0 rounded-full ${TONE[o.business.risk as keyof typeof TONE] ?? 'bg-fg-4'}`} /><span><b className="font-medium">{o.business.risk[0].toUpperCase()}{o.business.risk.slice(1)}:</b> {o.business.riskWhy}</span></p></Section>
  const done = r.assumptions.filter((x) => ticks.on.has(x.text)).length
  return (
    <div className="space-y-4">
      {!!r.assumptions.length && (
        <Section label="Check these" aside={`${done} of ${r.assumptions.length} checked`}>
          <ul className="space-y-1">
            {r.assumptions.map((x) => {
              const on = ticks.on.has(x.text)
              return (
                <li key={x.id} className="flex items-start gap-2.5 rounded-ctl px-1 py-1">
                  <button role="checkbox" aria-checked={on} onClick={() => ticks.flip(x.text)} aria-label={on ? 'Checked' : 'Mark as checked'}
                          className={`mt-px flex size-4 shrink-0 items-center justify-center rounded-chip ring-1 transition-colors ${on ? 'bg-[var(--lane)] ring-[var(--lane)]' : 'ring-line-strong hover:bg-hover'}`}>{on && <Check className="size-3 text-bg-app" strokeWidth={3} />}</button>
                  <span className={`min-w-0 flex-1 ${on ? 'opacity-60' : ''}`}>
                    <span className="text-small text-fg-1"><Termed text={x.text} /><New on={isNew(x.text)} /></span>
                    <a href={href(x.path, x.lines)} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-1 text-meta text-fg-3 hover:text-accent-text">
                      <span className="truncate"><Termed text={x.look} /></span><span className="shrink-0 font-mono text-micro text-fg-4">{x.path.split('/').pop()}{x.lines ? `:${x.lines}` : ''}</span><ExternalLink className="size-3 shrink-0" /></a>
                  </span>
                </li>
              )
            })}
          </ul>
        </Section>
      )}
      {!!r.risks.length && (
        <Section label="Risks">
          <ul className="space-y-1">{r.risks.map((x, i) => <li key={i} className="flex items-start gap-2 text-small text-fg-1"><span className={`mt-1.5 size-1.5 shrink-0 rounded-full ${TONE[x.level]}`} /><span><b className="font-medium">{x.level[0].toUpperCase()}{x.level.slice(1)}:</b> <Termed text={x.text} /><New on={isNew(x.text)} /></span></li>)}</ul>
        </Section>
      )}
    </div>
  )
}

/** The explanation's part of the page: the detail when it is there; otherwise a way to have it written (it costs, so only when asked). */
function Detail({ topic, prId, path, isNew, setLines }: { topic: Topic; prId: string; path?: string; isNew: (x?: string) => boolean; setLines: (l: string[]) => void }) {
  const q = useApi<Explained>(path ?? `/prs/${enc(prId)}/explain`, { staleTime: 60_000, placeholderData: keepSame(`/prs/${enc(prId)}/explain`) })
  const [asked, setAsked] = useState(false)
  const o = q.data?.overlay, running = asked || q.data?.task?.state === 'running' || q.data?.task?.state === 'queued'
  const lines = useMemo(() => {
    const lv = o?.levels
    if (!lv) return []
    return topic === 'understanding' ? lv.nodes.filter((n) => n.level <= 3).map((n) => n.title) : [...(lv.review?.assumptions.map((x) => x.text) ?? []), ...(lv.review?.risks.map((x) => x.text) ?? [])]
  }, [o, topic])
  useEffect(() => setLines(lines), [lines.join('\n')]) // eslint-disable-line react-hooks/exhaustive-deps
  if (q.isLoading) return <div className="space-y-2"><span className="block h-3 w-1/3 animate-pulse rounded bg-fill-strong" /><span className="block h-3 w-full animate-pulse rounded bg-fill-strong" /><span className="block h-3 w-4/5 animate-pulse rounded bg-fill-strong" /></div>
  if (q.isError) return null
  const writeIt = () => { setAsked(true); api(`/prs/${enc(prId)}/explain`, {}).then(() => void q.refetch(), () => setAsked(false)) }
  const repo = prId.split('#')[0]
  const has = !!o?.levels && (topic === 'understanding' || !!o.levels.review)
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 border-t border-line pt-3">
        <span className="label text-fg-4">In depth</span>
        {q.data?.stale && <span className="text-micro text-wait-text">written for an earlier push</span>}
        {running && <span className="inline-flex items-center gap-1 text-micro text-fg-3"><LoaderCircle className="size-3 animate-spin" />Being written: it shows here when ready</span>}
      </div>
      {has && o ? (
        <Glossary.Provider value={o.levels?.glossary ?? []}>
          {topic === 'understanding' ? <UnderstandingDetail o={o} repo={repo} isNew={isNew} /> : <IntentDetail o={o} repo={repo} isNew={isNew} prId={prId} />}
        </Glossary.Provider>
      ) : !running && (
        <button onClick={writeIt} title="Explain reads the whole change once for this PR: a few minutes, and it costs more than this card"
                className="flex w-full items-start gap-2.5 rounded-ctl px-2.5 py-2 text-left ring-1 ring-line transition-colors hover:bg-hover">
          <Sparkles className="mt-0.5 size-4 shrink-0 text-accent-text" />
          <span className="min-w-0 flex-1"><span className="text-small font-medium text-fg-1">{o ? 'Add the detail' : 'Go deeper'}</span>
            <span className="block text-meta text-fg-3">{topic === 'understanding' ? 'Context for someone new, every change with an example, and the files it lives in.' : 'The checks that prove it right, each linked to its lines, and its risks.'} Written once for this PR, in a few minutes.</span></span>
        </button>
      )}
    </div>
  )
}

// --- the page ---------------------------------------------------------------------------------------------------------

/** What was asked after the card was written, newest first. */
function Asked({ messages, since }: { messages: Msg[]; since?: string }) {
  const qa: { q?: string; a?: string; at: string }[] = []
  for (const m of messages) {
    if (m.who === 'you') qa.push({ q: m.text, at: m.at })
    else if (qa.at(-1) && !qa.at(-1)!.a) qa.at(-1)!.a = m.text
    else qa.push({ a: m.text, at: m.at })
  }
  const shown = qa.filter((x) => !since || x.at > since).reverse()
  if (!shown.length) return null
  return (
    <Section label="You asked">
      <ul className="space-y-3">
        {shown.map((x) => (
          <li key={x.at} className="space-y-1">
            {x.q && <p className="w-fit max-w-[90%] rounded-card rounded-bl-chip bg-accent-soft px-3 py-1.5 text-small text-fg-1">{x.q}<span className="ml-2 text-micro text-fg-4">{ago(x.at)}</span></p>}
            {x.a ? <Md text={x.a} className="text-small leading-relaxed [&>*:first-child]:!mt-0" /> : <p className="text-small text-fg-4">Answering…</p>}
          </li>
        ))}
      </ul>
    </Section>
  )
}

export function CardPage({ topic, target, b, prId, explainPath, messages, question, onSteer, toast }: {
  topic: Topic; target: string; b?: Brief; prId?: string; explainPath?: string; messages: Msg[]; question: string
  onSteer?: (text: string) => Promise<unknown>; toast: Toast
}) {
  const [deep, setDeep] = useState<string[]>([])
  const d = b?.diagram
  const card = !d ? [] : d.kind === 'path' ? [d.before, d.after, ...d.steps.map((s) => s.label)] : [d.problem, d.chosen.label, ...d.setAside.map((x) => x.label), ...d.open]
  const { isNew, back, count } = useSeen(`card-seen:${target}:${topic}`, [...card, ...deep].filter(Boolean))
  return (
    <div className="space-y-5">
      {/* known at once (this browser was here before), so the line never pops in and moves the page */}
      {back && <p className="flex items-center gap-1.5 text-micro text-fg-3">{count > 0 ? <><span className="size-1.5 rounded-full bg-[var(--lane)]" />{count} new since you last looked</> : 'Nothing new since you last looked'}</p>}
      <Asked messages={messages} since={b?.at} />
      {b ? <CardLead topic={topic} b={b} isNew={isNew} onSteer={onSteer} toast={toast} /> : !prId && <p className="text-small text-fg-3">{question}</p>}
      {prId && <Detail topic={topic} prId={prId} path={explainPath} isNew={isNew} setLines={setDeep} />}
    </div>
  )
}
