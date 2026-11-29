// Intent and Understanding, opened: a short guided story, not a dashboard. Three questions, numbered, read in order,
// each with one plain answer; what supports an answer stays quiet under it, and anything more is behind one "More".
//   Intent:        1 What was wrong   2 What they decided   3 What is still open
//   Understanding: 1 What changes for people   2 How it works   3 What to check before you approve
// The card (written in seconds, the same words as its tile) gives the answers; the PR's explanation (Explain: slower,
// written once per PR, only when you ask) fills the "More"s and the exact lines to check.
import { Check, ChevronRight, Copy, ExternalLink, LoaderCircle, Send, Sparkles } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import type { Brief, Topic } from '../../server/discussions.ts'
import type { Overlay } from '../../server/explain.ts'
import { DIMS, type Dim } from '../../server/levels.ts'
import { api, enc } from '../lib.ts'
import { keepSame, useApi } from '../query.ts'
import { Md } from '../components/Md.tsx'
import { Glossary, Termed } from './Termed.tsx'

type Explained = { overlay?: Overlay; stale?: boolean; task?: { state: string } }
type Msg = { who: string; text: string; at: string }
type Toast = (m: string, tone?: 'ok' | 'error') => void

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
const Answer = ({ children }: { children: ReactNode }) => <p className="text-body leading-relaxed text-fg-1">{children}</p>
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

function IntentStory({ b, deep, onSteer, toast }: { b?: Brief; deep?: Deep; onSteer?: (text: string) => Promise<unknown>; toast: Toast }) {
  const f = b?.diagram?.kind === 'fork' ? b.diagram : undefined
  const lv = deep?.o?.levels
  const context = lv?.nodes.filter((n) => n.level === 1) ?? [], problems = lv?.nodes.filter((n) => n.level === 2) ?? []
  const problem = f?.problem || words(part(b, 'problem'))
  const open = f?.open ?? (words(part(b, 'open'))?.toLowerCase().startsWith('none') ? [] : [words(part(b, 'open'))].filter(Boolean) as string[])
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
        {f ? <>
          <Answer><span className="font-semibold">{f.chosen.label}.</span> {f.chosen.why}</Answer>
          {!!f.setAside.length && <div className="space-y-1">{f.setAside.map((x) => <Aside key={x.label} label={`Not ${x.label.charAt(0).toLowerCase()}${x.label.slice(1)}:`}>{x.why}</Aside>)}</div>}
        </> : <Answer>{words(part(b, 'decision')) ?? 'Not said yet.'}</Answer>}
        {within && <Aside label="Within:">{within}</Aside>}
      </Chapter>
      <Chapter n={3} title={open.length ? 'What is still open' : 'Anything still open?'} last>
        {open.length ? (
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
        ) : <Answer>No: every decision it needs is made.</Answer>}
      </Chapter>
    </ol>
  )
}

// --- Understanding --------------------------------------------------------------------------------------------------

function UnderstandingStory({ b, deep }: { b?: Brief; deep?: Deep }) {
  const p = b?.diagram?.kind === 'path' ? b.diagram : undefined
  const lv = deep?.o?.levels, r = lv?.review
  const changes = lv?.nodes.filter((n) => n.level === 3) ?? []
  const ticks = useTicks(`card-checks:${deep?.prId ?? ''}`)
  const href = (path: string, lines?: string) => { const [a, z] = (lines ?? '').split(/[-–]/).map((x) => Number(x.trim())); return `https://github.com/${deep!.repo}/blob/${deep!.o!.headSha}/${path}${a ? `#L${a}${z ? `-L${z}` : ''}` : ''}` }
  const check = words(part(b, 'check this')), edges = words(part(b, 'edges'))
  const done = r ? r.assumptions.filter((x) => ticks.on.has(x.text)).length : 0
  return (
    <ol>
      <Chapter n={1} title="What changes for people">
        {p ? <>
          <Answer>{p.after}</Answer>
          {p.before && <Aside label="Before:">{p.before}</Aside>}
        </> : <Answer>{words(part(b, 'before → after', 'before -> after')) ?? 'Not said yet.'}</Answer>}
      </Chapter>
      <Chapter n={2} title="How it works">
        {p?.steps.length ? (
          <ol className="space-y-1.5">
            {p.steps.map((s, i) => (
              <li key={i} title={s.file || undefined} className="text-body leading-relaxed text-fg-1">
                <span className="mr-1.5 tabular-nums text-fg-4">{i + 1}.</span><span className="font-medium">{s.label}.</span> <span className="text-fg-2">{s.detail}</span>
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
        ) : <DeepMissing deep={deep} what="Every change, with an example" />)}
      </Chapter>
      <Chapter n={3} title="What to check before you approve" last>
        {r?.assumptions.length ? (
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
        ) : <>
          <Answer>{check ?? 'Not said yet.'}</Answer>
          {deep && <DeepMissing deep={deep} what="The exact lines to check" />}
        </>}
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

export function CardPage({ topic, b, prId, explainPath, messages, question, onSteer, toast }: {
  topic: Topic; target: string; b?: Brief; prId?: string; explainPath?: string; messages: Msg[]; question: string
  onSteer?: (text: string) => Promise<unknown>; toast: Toast
}) {
  const deep = useDeep(prId, explainPath)
  if (!b) return <p className="text-small text-fg-3">{question}</p>
  return (
    <Glossary.Provider value={deep?.o?.levels?.glossary ?? []}>
      <div className="max-w-[680px] space-y-6">
        <LastAnswer messages={messages} since={b.at} />
        {topic === 'intent' ? <IntentStory b={b} deep={deep} onSteer={onSteer} toast={toast} /> : <UnderstandingStory b={b} deep={deep} />}
        {deep?.stale && deep.o && <p className="text-micro text-fg-4">The detail was written for an earlier push.</p>}
      </div>
    </Glossary.Provider>
  )
}
