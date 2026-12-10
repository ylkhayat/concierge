// Intent and Understanding, opened: a short guided story, not a dashboard. Three questions, numbered, read in order,
// each with one plain answer; what supports an answer stays quiet under it, and anything more is behind one "More".
//   Intent:        1 What was wrong   2 What they decided   3 What is still open
//   Understanding: 1 What changes for people   2 How it works   3 What to check before you approve
// The card (written in seconds, the same words as its tile) gives the answers; the PR's explanation (Explain: slower,
// written once per PR, only when you ask) fills the "More"s and the exact lines to check.
// A card an agent wrote (Brief.card) carries its own points, examples and lines, so it asks for no Explain run; and
// what is open or to check is listed from facts (the review's findings, threads waiting on you, the offer's questions)
// before anything a card says about it: a card can be from before the last push, a finding is as it stands.
import { Check, ChevronRight, Copy, ExternalLink, LoaderCircle, Send, Sparkles } from 'lucide-react'
import type { IntentCard, Point, UnderstandingCard } from '../../server/next.ts'
import { findingWhere, type Finding } from './Overview.tsx'
import { useEffect, useState, type ReactNode } from 'react'
import type { Brief, Topic } from '../../server/discussions.ts'
import type { Overlay } from '../../server/explain.ts'
import { DIMS, type Dim } from '../../server/levels.ts'
import { api, enc } from '../lib.ts'
import { keepSame, useApi } from '../query.ts'
import { Md } from '../components/Md.tsx'
import { Glossary, Termed } from './Termed.tsx'
import { Noted, Remarks } from './Remarks.tsx'

type Explained = { overlay?: Overlay; stale?: boolean; task?: { state: string } }
type Msg = { who: string; text: string; at: string }
type Toast = (m: string, tone?: 'ok' | 'error') => void
/** What the page already knows is open, passed down (never read twice): the PR's threads waiting on you and where to
 *  answer them, and the questions the current offer asks (the /next answer's decide steps). */
export type CardFacts = { awaiting?: number; url?: string; asks?: string[] }

// --- ticked checks: this browser only ---------------------------------------------------------------------------
const read = (k: string): string[] | undefined => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : undefined } catch { return undefined } }
const write = (k: string, v: string[]) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* not kept */ } }
function useTicks(key: string) {
  const [on, setOn] = useState(() => new Set(read(key) ?? []))
  useEffect(() => setOn(new Set(read(key) ?? [])), [key])
  const flip = (x: string) => setOn((s) => { const n = new Set(s); if (!n.delete(x)) n.add(x); write(key, [...n]); return n })
  return { on, flip }
}

// --- the explanation, when there is a PR ----------------------------------------------------------------------------
type Deep = { o?: Overlay; loading: boolean; running: boolean; stale?: boolean; writeIt: () => void; repo: string; prId: string }
function useDeep(prId: string | undefined, path?: string): Deep | undefined {
  const q = useApi<Explained>(prId ? path ?? `/prs/${enc(prId)}/explain` : undefined, { staleTime: 60_000, placeholderData: prId ? keepSame(`/prs/${enc(prId)}/explain`) : undefined })
  const [asked, setAsked] = useState(false)
  if (!prId || q.isError) return undefined
  return {
    o: q.data?.overlay?.levels ? q.data.overlay : undefined, loading: q.isLoading, stale: q.data?.stale, repo: prId.split('#')[0], prId,
    running: asked || q.data?.task?.state === 'running' || q.data?.task?.state === 'queued',
    writeIt: () => { setAsked(true); api(`/prs/${enc(prId)}/explain`, {}).then(() => void q.refetch(), () => setAsked(false)) },
  }
}
/** Where the explanation would be: being written, or one quiet offer to write it (it costs, so only when asked). */
function DeepMissing({ deep, what }: { deep: Deep; what: string }) {
  if (deep.loading) return <span className="block h-3 w-2/3 animate-pulse rounded bg-fill-strong" />
  if (deep.running) return <p className="inline-flex items-center gap-1.5 text-small text-fg-3"><LoaderCircle className="size-3.5 animate-spin" />Being written: it shows here when ready</p>
  return (
    <button onClick={deep.writeIt} title="Explain reads the whole change once for this PR: a few minutes, and it costs more than this card"
            className="inline-flex items-center gap-1.5 text-small font-medium text-accent-text hover:underline"><Sparkles className="size-3.5" />{what}</button>
  )
}

// --- the pieces ---------------------------------------------------------------------------------------------------

/** One step of the story: its number on the guide line, the question, then its answer. */
function Chapter({ n, title, last, children }: { n: number; title: string; last?: boolean; children: ReactNode }) {
  return (
    <li className="relative flex gap-3.5">
      {!last && <span aria-hidden className="absolute bottom-1 left-[11.5px] top-8 w-px bg-line-strong" />}
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_oklch,var(--lane)_20%,transparent)] text-meta font-semibold tabular-nums text-fg-1">{n}</span>
      <div className={`min-w-0 flex-1 ${last ? '' : 'pb-7'}`}>
        <h3 className="text-body font-semibold leading-6 text-fg-1">{title}</h3>
        <div className="mt-1.5 space-y-2.5">{children}</div>
      </div>
    </li>
  )
}
/** The answer itself: the one line to read. */
const Answer = ({ children }: { children: ReactNode }) => <Noted><p className="text-body leading-relaxed text-fg-1">{children}</p></Noted>
/** What supports it: quieter, under it. */
const Aside = ({ label, children }: { label?: string; children: ReactNode }) => <p className="text-small leading-snug text-fg-3">{label && <span className="text-fg-2">{label} </span>}{children}</p>
/** Anything more: one click, opened in place. */
function More({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="inline-flex items-center gap-1 text-small text-fg-3 hover:text-fg-1">
        <ChevronRight className={`size-3.5 transition-transform duration-150 ${open ? 'rotate-90' : ''}`} />{open ? 'Less' : label}
      </button>
      {open && <div className="mt-2 space-y-3 border-l-2 border-line pl-3.5">{children}</div>}
    </div>
  )
}

/** A card's bold-labelled parts ("**Problem** …"). */
const partsOf = (long: string) => [...long.matchAll(/(?:^|\n)\s*(?:[-*]\s*)?\*\*([^*\n]+?)\*\*:?\s*([\s\S]*?)(?=\n\s*(?:[-*]\s*)?\*\*[^*\n]+\*\*|$)/g)]
  .map((m) => ({ label: m[1].replace(/:$/, '').trim().toLowerCase(), text: m[2].trim() })).filter((p) => p.text && p.text !== '…' && p.label !== 'asked')
const part = (b: Brief | undefined, ...names: string[]) => b ? partsOf(b.long).find((p) => names.includes(p.label))?.text : undefined
const words = (x?: string) => x?.replace(/\*\*|`/g, '')

const DIM: Record<Dim, string> = { behaviour: 'What people notice', data: 'What is stored', contract: 'Between parts', logic: 'Rules', wiring: 'Setup', security: 'Access and secrets', safety: 'Tests' }

// --- Intent -----------------------------------------------------------------------------------------------------------

function IntentStory({ b, deep, facts, onSteer, toast }: { b?: Brief; deep?: Deep; facts?: CardFacts; onSteer?: (text: string) => Promise<unknown>; toast: Toast }) {
  const f = b?.diagram?.kind === 'fork' ? b.diagram : undefined
  const c = b?.card && 'problem' in b.card ? b.card as IntentCard : undefined // an agent's card: read as it wrote it
  const lv = deep?.o?.levels
  const context = lv?.nodes.filter((n) => n.level === 1) ?? [], problems = lv?.nodes.filter((n) => n.level === 2) ?? []
  const problem = c?.problem || f?.problem || words(part(b, 'problem'))
  const chosen = c ? (c.chosen.label ? c.chosen : undefined) : f?.chosen, setAside = c?.setAside ?? f?.setAside ?? []
  // open, from facts first: threads waiting on you, what the offer asks; then what the card watches (an older card: its own list)
  const waiting = facts?.awaiting ?? 0, asks = facts?.asks ?? []
  const open = c ? [] : f?.open ?? (words(part(b, 'open'))?.toLowerCase().startsWith('none') ? [] : [words(part(b, 'open'))].filter(Boolean) as string[])
  const nothing = !waiting && !asks.length && !(c ? c.watch.length : open.length)
  const within = words(part(b, 'constraints'))
  const copy = (x: string) => navigator.clipboard.writeText(x).then(() => toast('Copied: paste it to the author'), (e: Error) => toast(e.message, 'error'))
  const ask = (x: string) => onSteer?.(`An open decision on this work: ${x}\nDecide it if the code and the ticket settle it, and say which way and why; if they don't, say what you need to decide it.`).then(() => toast('Sent to the agent'), (e: Error) => toast(e.message, 'error'))
  return (
    <ol>
      <Chapter n={1} title="What was wrong">
        <Answer>{problem ?? 'Not said yet.'}</Answer>
        {deep && (lv ? (!!(context.length || problems.length) && (
          <More label="Background">
            {context.map((n) => <Aside key={n.id} label={`${n.title}:`}><Termed text={n.after} /></Aside>)}
            {problems.map((n) => (
              <div key={n.id} className="space-y-1">
                {n.before && <Aside label="Before:"><Termed text={n.before} /></Aside>}
                {n.why && <Aside label="Why it matters:"><Termed text={n.why} /></Aside>}
                {n.story && <Aside label="For example:"><Termed text={n.story} /></Aside>}
              </div>
            ))}
          </More>
        )) : <DeepMissing deep={deep} what="Background for someone new to this" />)}
      </Chapter>
      <Chapter n={2} title="What they decided">
        {chosen ? <>
          <Answer><span className="font-semibold">{chosen.label}.</span> {chosen.why}</Answer>
          {!!setAside.length && <div className="space-y-1">{setAside.map((x) => <Aside key={x.label} label={`Not ${x.label.charAt(0).toLowerCase()}${x.label.slice(1)}:`}>{x.why}</Aside>)}</div>}
        </> : <Answer>{words(part(b, 'decision')) ?? 'Not said yet.'}</Answer>}
        {within && <Aside label="Within:">{within}</Aside>}
        {!!c?.sources.length && <Aside label="From:">{c.sources.join(' · ')}</Aside>}
      </Chapter>
      <Chapter n={3} title={nothing && !c ? 'Anything still open?' : 'What is still open'} last>
        {waiting > 0 && <Answer>{waiting} review thread{waiting === 1 ? '' : 's'} waiting on you.{facts?.url && <> <a href={facts.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-small text-fg-3 hover:text-accent-text">On GitHub<ExternalLink className="size-3" /></a></>}</Answer>}
        {asks.map((x) => <div key={x}><Answer>{x}</Answer><Aside>The agent asks: answer it in the Next card.</Aside></div>)}
        {c?.watch.map((x) => <div key={x}><Answer>{x}</Answer><Aside>To watch once it lands.</Aside></div>)}
        {open.length > 0 && (
          <ul className="space-y-2">
            {open.map((x) => (
              <li key={x} className="group/o flex items-start gap-3">
                <span className="min-w-0 flex-1"><Answer>{x}</Answer></span>
                <span className="mt-1 flex shrink-0 gap-3 text-small [@media(hover:hover)]:invisible [@media(hover:hover)]:group-focus-within/o:visible [@media(hover:hover)]:group-hover/o:visible">
                  <button onClick={() => void copy(x)} className="inline-flex items-center gap-1 text-fg-3 hover:text-fg-1"><Copy className="size-3.5" />Copy</button>
                  {onSteer && <button onClick={() => void ask(x)} title="Sends it to this PR's agent, which starts a run" className="inline-flex items-center gap-1 text-fg-3 hover:text-fg-1"><Send className="size-3.5" />Ask the agent</button>}
                </span>
              </li>
            ))}
          </ul>
        )}
        {nothing && <Answer>{c ? 'Nothing open.' : 'No: every decision it needs is made.'}</Answer>}
      </Chapter>
    </ol>
  )
}

// --- Understanding --------------------------------------------------------------------------------------------------

/** One point of an agent's card: the sentence; under it, quiet, its example and where to look (on GitHub, at the head it was written for). */
function PointRow({ p, href }: { p: Point; href: (path: string, lines?: string) => string | undefined }) {
  const at = p.file && `${p.file.split('/').pop()}${p.lines ? ` ${p.lines}` : ''}`, to = p.file ? href(p.file, p.lines) : undefined
  return (
    <div className="space-y-1">
      <Answer>{p.text}</Answer>
      {p.example && <Aside label="For example:">{p.example}</Aside>}
      {at && (to ? <a href={to} target="_blank" rel="noreferrer" title={p.file} className="inline-flex items-center gap-1 text-small text-fg-3 hover:text-accent-text">{at}<ExternalLink className="size-3" /></a> : <Aside>{at}</Aside>)}
    </div>
  )
}

function UnderstandingStory({ b, deep, facts, prId }: { b?: Brief; deep?: Deep; facts?: CardFacts; prId?: string }) {
  const p = b?.diagram?.kind === 'path' ? b.diagram : undefined
  const c = b?.card && 'points' in b.card ? b.card as UnderstandingCard : undefined // an agent's card: its points, examples and lines
  // the review's findings, as the Overview lists them (the same read): what to check is these, in their own words
  const found = (useApi<{ findings: Finding[] }>(facts && prId ? `/prs/${enc(prId)}/findings` : undefined).data?.findings ?? []).filter((x) => !x.dropped)
  // a card's lines are the head's it was written for (its version starts with it, on a PR)
  const repo = prId?.split('#')[0], cardSha = /^[0-9a-f]{7,40}$/.exec(b?.version.split(':')[0] ?? '')?.[0]
  const at = (sha?: string) => (path: string, lines?: string) => { const [a, z] = (lines ?? '').split(/[-–]/).map((x) => Number(x.trim())); return repo && sha ? `https://github.com/${repo}/blob/${sha}/${path}${a ? `#L${a}${z ? `-L${z}` : ''}` : ''}` : undefined }
  const lv = deep?.o?.levels, r = lv?.review
  const changes = lv?.nodes.filter((n) => n.level === 3) ?? []
  const ticks = useTicks(`card-checks:${deep?.prId ?? ''}`)
  const href = at(deep?.o?.headSha), hrefCard = at(cardSha ?? deep?.o?.headSha)
  const check = words(part(b, 'check this')), edges = c ? undefined : words(part(b, 'edges'))
  // a finding's place: its row in the Overview when that is on screen, else the file on GitHub
  const toFinding = (f: Finding) => (e: React.MouseEvent) => { const el = document.getElementById(`finding-${f.id}`); if (el) { e.preventDefault(); el.scrollIntoView({ behavior: 'smooth', block: 'center' }) } }
  const done = r ? r.assumptions.filter((x) => ticks.on.has(x.text)).length : 0
  return (
    <ol>
      <Chapter n={1} title="What changes for people">
        {c ? <>
          <PointRow p={c.points[0]} href={hrefCard} />
          {c.changed && <Aside label="Since you last looked:">{c.changed}</Aside>}
        </> : p ? <>
          <Answer>{p.after}</Answer>
          {p.before && <Aside label="Before:">{p.before}</Aside>}
        </> : <Answer>{words(part(b, 'before → after', 'before -> after')) ?? 'Not said yet.'}</Answer>}
      </Chapter>
      <Chapter n={2} title="How it works">
        {c ? (c.points.length > 1
          ? <ol className="space-y-3">{c.points.slice(1).map((x, i) => <li key={i}><PointRow p={x} href={hrefCard} /></li>)}</ol>
          : <Aside>The one point above is all of it.</Aside>
        ) : p?.steps.length ? (
          <ol className="space-y-1.5">
            {p.steps.map((s, i) => (
              <li key={i} title={s.file || undefined} className="text-body leading-relaxed text-fg-1">
                <Noted><span className="mr-1.5 tabular-nums text-fg-4">{i + 1}.</span><span className="font-medium">{s.label}.</span> <span className="text-fg-2">{s.detail}</span></Noted>
              </li>
            ))}
          </ol>
        ) : <Answer>{words(part(b, 'the path')) ?? 'Not said yet.'}</Answer>}
        {deep && (lv ? !!changes.length && (
          <More label={`Every change (${changes.length})`}>
            {DIMS.map((d) => [d, changes.filter((n) => n.dim === d)] as const).filter(([, ns]) => ns.length).map(([d, ns]) => (
              <div key={d} className="space-y-1.5">
                <p className="text-small font-medium text-fg-2">{DIM[d]}</p>
                {ns.map((n) => (
                  <div key={n.id}>
                    <p className="text-small leading-snug text-fg-1"><Termed text={n.after} /></p>
                    {n.story && <p className="text-small leading-snug text-fg-3">For example: <Termed text={n.story} /></p>}
                  </div>
                ))}
              </div>
            ))}
          </More>
        ) : !c && <DeepMissing deep={deep} what="Every change, with an example" />)}
      </Chapter>
      <Chapter n={3} title="What to check before you approve" last>
        {found.length ? (
          <ul className="space-y-3">
            {found.map((f) => (
              <li key={f.id} className="space-y-0.5">
                <a href={f.path ? hrefCard(f.path, f.line ? `${f.line}${f.end && f.end !== f.line ? `-${f.end}` : ''}` : undefined) : undefined} onClick={toFinding(f)} target="_blank" rel="noreferrer" title={f.path}
                   className="inline-flex max-w-full items-center gap-1 font-mono text-meta text-fg-3 hover:text-accent-text"><span className="truncate">{findingWhere(f)}</span><ExternalLink className="size-3 shrink-0" /></a>
                <div className="text-body leading-relaxed text-fg-1"><Md text={f.body} /></div>
              </li>
            ))}
          </ul>
        ) : r?.assumptions.length ? (
          <>
            <ul className="space-y-2">
              {r.assumptions.map((x) => {
                const on = ticks.on.has(x.text)
                return (
                  <li key={x.id} className="flex items-start gap-2.5">
                    <button role="checkbox" aria-checked={on} onClick={() => ticks.flip(x.text)} aria-label={on ? 'Checked' : 'Mark as checked'}
                            className={`mt-1 flex size-4 shrink-0 items-center justify-center rounded-chip ring-1 transition-colors ${on ? 'bg-[var(--lane)] ring-[var(--lane)]' : 'ring-line-strong hover:bg-hover'}`}>{on && <Check className="size-3 text-bg-app" strokeWidth={3} />}</button>
                    <span className={`min-w-0 flex-1 ${on ? 'opacity-55' : ''}`}>
                      <span className="block text-body leading-relaxed text-fg-1"><Termed text={x.text} /></span>
                      <a href={href(x.path, x.lines)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-small text-fg-3 hover:text-accent-text">
                        <Termed text={x.look} /><span className="text-fg-4">· {x.path.split('/').pop()}{x.lines ? ` ${x.lines}` : ''}</span><ExternalLink className="size-3" /></a>
                    </span>
                  </li>
                )
              })}
            </ul>
            <Aside>{done} of {r.assumptions.length} checked</Aside>
            {r.risks.map((x, i) => <Aside key={i} label={`${x.level[0].toUpperCase()}${x.level.slice(1)} risk:`}><Termed text={x.text} /></Aside>)}
          </>
        ) : c ? (!c.edges.length && <Answer>Nothing is listed to check.</Answer>) : <>
          <Answer>{check ?? 'Not said yet.'}</Answer>
          {deep && <DeepMissing deep={deep} what="The exact lines to check" />}
        </>}
        {c?.edges.map((x) => <Aside key={x} label="Not covered:">{x}</Aside>)}
        {edges && <Aside label="Not covered:">{edges}</Aside>}
      </Chapter>
    </ol>
  )
}

// --- the page -----------------------------------------------------------------------------------------------------------

/** Your last question since the card was written, and its answer: what you came back for, so it comes first. */
function LastAnswer({ messages, since }: { messages: Msg[]; since?: string }) {
  const after = messages.filter((m) => !since || m.at > since)
  const q = [...after].reverse().find((m) => m.who === 'you'), a = q ? after.find((m) => m.who === 'agent' && m.at >= q.at) : [...after].reverse().find((m) => m.who === 'agent')
  if (!q && !a) return null
  return (
    <div className="rounded-card bg-fill px-3.5 py-2.5">
      {q && <p className="text-small text-fg-3">You asked: <span className="text-fg-2">{q.text}</span></p>}
      {a ? <Md text={a.text} className="mt-1 text-body leading-relaxed text-fg-1 [&>*:first-child]:!mt-0" /> : <p className="mt-1 text-small text-fg-4">Answering…</p>}
    </div>
  )
}

export function CardPage({ topic, target, onRemarks, b, prId, explainPath, messages, question, onSteer, toast, facts }: {
  topic: Topic; target: string; b?: Brief; prId?: string; explainPath?: string; messages: Msg[]; question: string; facts?: CardFacts
  onSteer?: (text: string) => Promise<unknown>; toast: Toast
  onRemarks?: (text: string) => Promise<unknown> // your remarks on the card's lines, sent together to the work's agent
}) {
  const deep = useDeep(prId, explainPath)
  if (!b) return <p className="text-small text-fg-3">{question}</p>
  return (
    <Glossary.Provider value={deep?.o?.levels?.glossary ?? []}>
      <div className="max-w-[712px] space-y-6 pr-8">
        <Remarks id={`${target}:${topic}`} card={topic === 'intent' ? 'Intent' : 'Understanding'} onSend={onRemarks} toast={toast}>
        <LastAnswer messages={messages} since={b.at} />
        {topic === 'intent' ? <IntentStory b={b} deep={deep} facts={facts} onSteer={onSteer} toast={toast} /> : <UnderstandingStory b={b} deep={deep} facts={facts} prId={prId} />}
        {deep?.stale && deep.o && <p className="text-micro text-fg-4">The detail was written for an earlier push.</p>}
        </Remarks>
      </div>
    </Glossary.Provider>
  )
}
