// Intent and Understanding, opened: a short guided story, not a dashboard. Three questions, numbered, read in order,
// each with one plain answer; what supports an answer stays quiet under it, and anything more is behind one "More".
//   Intent:        1 What was wrong   2 What they decided   3 What is still open
//   Understanding: 1 What changes for people   2 How it works   3 What to check before you approve
// One source: the card, as the server gives it (`brief.view`, server/card.ts), whoever wrote it. The PR's explanation
// (Explain: slower, written once per PR, only when you ask) fills the "More"s and the exact lines to check.
// Each fact has one home, so the story leaves out what lives elsewhere: where the card stands is on its tile, the
// agent's questions are in the Next card, a question you asked and its answer are in the chat. The review's findings
// are here (what to check), before anything the card says about it: a card can be from before the last push, a
// finding is as it stands.
// One way to respond: any line takes a remark, on the line (Remarks.tsx). No ticks, no Copy, no hover-only "Ask".
import { ChevronRight, ExternalLink, Sparkles } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { cardOf, type Intent, type Understanding } from '../../server/card.ts'
import type { CardView } from '../../server/discussions.ts'
import type { Overlay } from '../../server/explain.ts'
import { DIMS, type Dim } from '../../server/levels.ts'
import { api, enc } from '../lib.ts'
import { keepSame, useApi } from '../query.ts'
import { Md } from '../components/Md.tsx'
import type { Discussions } from './Discussion.tsx'
import { findingWhere, type Finding } from './Overview.tsx'
import { Noted, Remarks } from './Remarks.tsx'
import { Glossary, Termed } from './Termed.tsx'
import { Spinner } from '../design/Spinner.tsx'

type Explained = { overlay?: Overlay; stale?: boolean; task?: { state: string } }
/** What the page already knows is open, passed down (never read twice): the PR's threads waiting on you and where to
 *  answer them. (`asks`, the agent's questions, is no longer shown here: the Next card is their home.) */
export type CardFacts = { awaiting?: number; url?: string; asks?: string[] }

// --- the explanation, when there is a PR ----------------------------------------------------------------------------
type Deep = {
  o?: Overlay
  loading: boolean
  running: boolean
  stale?: boolean
  writeIt: () => void
  repo: string
  prId: string
}
function useDeep(prId: string | undefined, path?: string): Deep | undefined {
  const q = useApi<Explained>(prId ? (path ?? `/prs/${enc(prId)}/explain`) : undefined, {
    staleTime: 60_000,
    placeholderData: prId ? keepSame(`/prs/${enc(prId)}/explain`) : undefined,
  })
  const [asked, setAsked] = useState(false)
  if (!prId || q.isError) return undefined
  return {
    o: q.data?.overlay?.levels ? q.data.overlay : undefined,
    loading: q.isLoading,
    stale: q.data?.stale,
    repo: prId.split('#')[0],
    prId,
    running: asked || q.data?.task?.state === 'running' || q.data?.task?.state === 'queued',
    writeIt: () => {
      setAsked(true)
      api(`/prs/${enc(prId)}/explain`, {}).then(
        () => void q.refetch(),
        () => setAsked(false),
      )
    },
  }
}

// --- the pieces ---------------------------------------------------------------------------------------------------

/** One step of the story: its number on the guide line, the question, then its answer. */
function Chapter({ n, title, last, children }: { n: number; title: string; last?: boolean; children: ReactNode }) {
  return (
    <li className="relative flex gap-3.5">
      {!last && <span aria-hidden className="absolute bottom-1 left-[11.5px] top-8 w-px bg-line-strong" />}
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_oklch,var(--lane)_20%,transparent)] text-meta font-semibold tabular-nums text-fg-1">
        {n}
      </span>
      <div className={`min-w-0 flex-1 ${last ? '' : 'pb-7'}`}>
        <h3 className="text-body font-semibold leading-6 text-fg-1">{title}</h3>
        <div className="mt-1.5 space-y-2.5">{children}</div>
      </div>
    </li>
  )
}
/** The answer itself: the one line to read. It takes a remark. */
const Answer = ({ id, children }: { id: string; children: ReactNode }) => (
  <Noted id={id}>
    <p className="text-body leading-relaxed text-fg-1">{children}</p>
  </Noted>
)
/** A line with nothing to remark on: a fact from elsewhere, or that nothing was said. */
const Plain = ({ children }: { children: ReactNode }) => (
  <p className="text-body leading-relaxed text-fg-1">{children}</p>
)
/** What supports it: quieter, under it. With an id it takes a remark too. */
function Aside({ id, label, children }: { id?: string; label?: string; children: ReactNode }) {
  const line = (
    <p className="text-small leading-snug text-fg-3">
      {label && <span className="text-fg-2">{label} </span>}
      {children}
    </p>
  )
  return id ? <Noted id={id}>{line}</Noted> : line
}
/** The one line under an answer where anything more is: a place that is always there and always one line high, so what
 *  it holds (a skeleton, an offer, "More") can change without moving what is under it. */
const Slot = ({ children }: { children?: ReactNode }) => <div className="flex h-5 items-center">{children}</div>
/** Anything more: one click, opened in place. */
function More({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <Slot>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="inline-flex items-center gap-1 text-small text-fg-3 hover:text-fg-1"
        >
          <ChevronRight className={`size-3.5 transition-transform duration-150 ${open ? 'rotate-90' : ''}`} />
          {open ? 'Less' : label}
        </button>
      </Slot>
      {open && <div className="mt-2 space-y-3 border-l-2 border-line pl-3.5">{children}</div>}
    </div>
  )
}
/** Where the explanation's part would be: loading, being written, or one quiet offer to write it (it costs, so only when asked). */
function DeepMissing({ deep, what }: { deep: Deep; what: string }) {
  return (
    <Slot>
      {deep.loading ? (
        <span className="block h-3 w-2/3 animate-pulse rounded-chip bg-fill-strong" />
      ) : deep.running ? (
        <span className="inline-flex items-center gap-1.5 text-small text-fg-3">
          <Spinner size="sm" />
          Being written: it shows here when ready
        </span>
      ) : (
        <button
          onClick={deep.writeIt}
          title="Explain reads the whole change once for this PR: a few minutes, and it costs more than this card"
          className="inline-flex items-center gap-1.5 text-small font-medium text-accent-text hover:underline"
        >
          <Sparkles className="size-3.5" />
          {what} · Explain writes it, and costs
        </button>
      )}
    </Slot>
  )
}
/** The "More" of a chapter, from the explanation: there once it is read, offered until it is written. `has`: it has something for this chapter. */
function Extra({
  deep,
  has,
  label,
  offer,
  children,
}: {
  deep?: Deep
  has: boolean
  label: string
  offer: string
  children: ReactNode
}) {
  if (!deep) return null
  if (!deep.o?.levels) return <DeepMissing deep={deep} what={offer} />
  return has ? (
    <More label={label}>{children}</More>
  ) : (
    <Slot>
      <span className="text-small text-fg-4">The explanation has nothing more here.</span>
    </Slot>
  )
}

const DIM: Record<Dim, string> = {
  behaviour: 'What people notice',
  data: 'What is stored',
  contract: 'Between parts',
  logic: 'Rules',
  wiring: 'Setup',
  security: 'Access and secrets',
  safety: 'Tests',
}
const none = 'Not said.'

// --- Intent -----------------------------------------------------------------------------------------------------------

function IntentStory({ c, deep, facts }: { c: Intent; deep?: Deep; facts?: CardFacts }) {
  const lv = deep?.o?.levels
  const context = lv?.nodes.filter((n) => n.level === 1) ?? [],
    problems = lv?.nodes.filter((n) => n.level === 2) ?? []
  const waiting = facts?.awaiting ?? 0,
    open = c.open ?? []
  return (
    <ol>
      <Chapter n={1} title="What was wrong">
        {c.problem ? <Answer id="problem">{c.problem}</Answer> : <Plain>{none}</Plain>}
        <Extra
          deep={deep}
          has={!!(context.length || problems.length)}
          label="Background"
          offer="Background for someone new to this"
        >
          {context.map((n) => (
            <Aside key={n.id} label={`${n.title}:`}>
              <Termed text={n.after} />
            </Aside>
          ))}
          {problems.map((n) => (
            <div key={n.id} className="space-y-1">
              {n.before && (
                <Aside label="Before:">
                  <Termed text={n.before} />
                </Aside>
              )}
              {n.why && (
                <Aside label="Why it matters:">
                  <Termed text={n.why} />
                </Aside>
              )}
              {n.story && (
                <Aside label="For example:">
                  <Termed text={n.story} />
                </Aside>
              )}
            </div>
          ))}
        </Extra>
      </Chapter>
      <Chapter n={2} title="What they decided">
        {c.chosen.label || c.chosen.why ? (
          <Answer id="chosen">
            {c.chosen.label && <span className="font-semibold">{c.chosen.label}. </span>}
            {c.chosen.why}
          </Answer>
        ) : (
          <Plain>{none}</Plain>
        )}
        {!!c.setAside.length && (
          <div className="space-y-1">
            {c.setAside.map((x, i) => (
              <Aside key={i} id={`aside:${i}`} label={`Not ${x.label.charAt(0).toLowerCase()}${x.label.slice(1)}:`}>
                {x.why}
              </Aside>
            ))}
          </div>
        )}
        {c.within && (
          <Aside id="within" label="Within:">
            {c.within}
          </Aside>
        )}
        {!!c.sources.length && <Aside label="From:">{c.sources.join(' · ')}</Aside>}
      </Chapter>
      <Chapter n={3} title="What is still open" last>
        {waiting > 0 && (
          <Plain>
            {waiting} review thread{waiting === 1 ? '' : 's'} waiting on you.
            {facts?.url && (
              <>
                {' '}
                <a
                  href={facts.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-small text-fg-3 hover:text-accent-text"
                >
                  On GitHub
                  <ExternalLink className="size-3" />
                </a>
              </>
            )}
          </Plain>
        )}
        {open.map((x, i) => (
          <Answer key={i} id={`open:${i}`}>
            {x}
          </Answer>
        ))}
        {c.watch.map((x, i) => (
          <div key={i}>
            <Answer id={`watch:${i}`}>{x}</Answer>
            <Aside>To watch once it lands.</Aside>
          </div>
        ))}
        {!waiting && !open.length && !c.watch.length && <Plain>Nothing: every decision it needs is made.</Plain>}
      </Chapter>
    </ol>
  )
}

// --- Understanding --------------------------------------------------------------------------------------------------

type Href = (path: string, lines?: string) => string | undefined
/** One point of the card: the sentence; under it, quiet, its example and where to look (on GitHub, at the head it was written for). */
function PointRow({ id, p, href }: { id: string; p: Understanding['points'][number]; href: Href }) {
  const at = p.file && `${p.file.split('/').pop()}${p.lines ? ` ${p.lines}` : ''}`,
    to = p.file ? href(p.file, p.lines) : undefined
  return (
    <div className="space-y-1">
      {/* where to look ends the sentence, quietly (it had a line of its own under every point) */}
      <Answer id={id}>
        {p.label && <span className="font-medium">{p.label}. </span>}
        {p.text}
        {at && (
          <>
            {' '}
            {to ? (
              <a
                href={to}
                target="_blank"
                rel="noreferrer"
                title={p.file}
                className="inline-flex items-center gap-1 whitespace-nowrap align-baseline text-small text-fg-3 hover:text-accent-text"
              >
                {at}
                <ExternalLink className="size-3" />
              </a>
            ) : (
              <span title={p.file} className="whitespace-nowrap text-small text-fg-3">
                {at}
              </span>
            )}
          </>
        )}
      </Answer>
      {p.example && <Aside label="For example:">{p.example}</Aside>}
    </div>
  )
}

function UnderstandingStory({
  c,
  version,
  deep,
  facts,
  prId,
}: {
  c: Understanding
  version: string
  deep?: Deep
  facts?: CardFacts
  prId?: string
}) {
  // the review's findings, as the Overview lists them (the same read): what to check is these, in their own words
  const findings = useApi<{ findings: Finding[] }>(facts && prId ? `/prs/${enc(prId)}/findings` : undefined)
  const found = (findings.data?.findings ?? []).filter((x) => !x.dropped)
  // a card's lines are the head's it was written for (its version starts with it, on a PR)
  const repo = prId?.split('#')[0],
    cardSha = /^[0-9a-f]{7,40}$/.exec(version.split(':')[0])?.[0]
  const at =
    (sha?: string): Href =>
    (path, lines) => {
      const [a, z] = (lines ?? '').split(/[-–]/).map((x) => Number(x.trim()))
      return repo && sha
        ? `https://github.com/${repo}/blob/${sha}/${path}${a ? `#L${a}${z ? `-L${z}` : ''}` : ''}`
        : undefined
    }
  const lv = deep?.o?.levels,
    r = lv?.review
  const changes = lv?.nodes.filter((n) => n.level === 3) ?? []
  const href = at(deep?.o?.headSha),
    hrefCard = at(cardSha ?? deep?.o?.headSha)
  // a finding's place: its row in the Overview when that is on screen, else the file on GitHub
  const toFinding = (f: Finding) => (e: React.MouseEvent) => {
    const el = document.getElementById(`finding-${f.id}`)
    if (el) {
      e.preventDefault()
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }
  const [first, ...rest] = c.points
  return (
    <ol>
      <Chapter n={1} title="What changes for people">
        {first?.text ? <PointRow id="point:0" p={first} href={hrefCard} /> : <Plain>{none}</Plain>}
        {c.before && (
          <Aside id="before" label="Before:">
            {c.before}
          </Aside>
        )}
        {c.changed && <Aside label="Since you last looked:">{c.changed}</Aside>}
      </Chapter>
      <Chapter n={2} title="How it works">
        {rest.length ? (
          <ol className="space-y-3">
            {rest.map((x, i) => (
              <li key={i}>
                <PointRow id={`point:${i + 1}`} p={x} href={hrefCard} />
              </li>
            ))}
          </ol>
        ) : (
          <Aside>{first?.text ? 'The one point above is all of it.' : none}</Aside>
        )}
        <Extra
          deep={deep}
          has={!!changes.length}
          label={`Every change (${changes.length})`}
          offer="Every change, with an example"
        >
          {DIMS.map((d) => [d, changes.filter((n) => n.dim === d)] as const)
            .filter(([, ns]) => ns.length)
            .map(([d, ns]) => (
              <div key={d} className="space-y-1.5">
                <p className="text-small font-medium text-fg-2">{DIM[d]}</p>
                {ns.map((n) => (
                  <div key={n.id}>
                    <p className="text-small leading-snug text-fg-1">
                      <Termed text={n.after} />
                    </p>
                    {n.story && (
                      <p className="text-small leading-snug text-fg-3">
                        For example: <Termed text={n.story} />
                      </p>
                    )}
                  </div>
                ))}
              </div>
            ))}
        </Extra>
      </Chapter>
      <Chapter n={3} title="What to check before you approve" last>
        {findings.isLoading ? (
          <div className="space-y-2" aria-hidden>
            <span className="block h-4 w-11/12 animate-pulse rounded-chip bg-fill-strong" />
            <span className="block h-4 w-2/3 animate-pulse rounded-chip bg-fill-strong" />
          </div>
        ) : found.length ? (
          <ul className="space-y-3">
            {found.map((f) => (
              <li key={f.id} className="space-y-0.5">
                <a
                  href={
                    f.path
                      ? hrefCard(
                          f.path,
                          f.line ? `${f.line}${f.end && f.end !== f.line ? `-${f.end}` : ''}` : undefined,
                        )
                      : undefined
                  }
                  onClick={toFinding(f)}
                  target="_blank"
                  rel="noreferrer"
                  title={f.path}
                  className="inline-flex max-w-full items-center gap-1 font-mono text-meta text-fg-3 hover:text-accent-text"
                >
                  <span className="truncate">{findingWhere(f)}</span>
                  <ExternalLink className="size-3 shrink-0" />
                </a>
                <Noted id={`finding:${f.id}`}>
                  <div className="text-body leading-relaxed text-fg-1">
                    <Md text={f.body} />
                  </div>
                </Noted>
              </li>
            ))}
          </ul>
        ) : r?.assumptions.length ? (
          <>
            <ul className="space-y-2.5">
              {r.assumptions.map((x) => (
                <li key={x.id}>
                  <Answer id={`assume:${x.id}`}>
                    <Termed text={x.text} />
                  </Answer>
                  <a
                    href={href(x.path, x.lines)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-small text-fg-3 hover:text-accent-text"
                  >
                    <Termed text={x.look} />
                    <span className="text-fg-4">
                      · {x.path.split('/').pop()}
                      {x.lines ? ` ${x.lines}` : ''}
                    </span>
                    <ExternalLink className="size-3" />
                  </a>
                </li>
              ))}
            </ul>
            {r.risks.map((x, i) => (
              <Aside key={i} label={`${x.level[0].toUpperCase()}${x.level.slice(1)} risk:`}>
                <Termed text={x.text} />
              </Aside>
            ))}
          </>
        ) : (
          <>
            {c.check ? <Answer id="check">{c.check}</Answer> : <Plain>Nothing is listed to check.</Plain>}
            {deep && !lv && <DeepMissing deep={deep} what="The exact lines to check" />}
          </>
        )}
        {c.edges.map((x, i) => (
          <Aside key={i} id={`edge:${i}`} label="Not covered:">
            {x}
          </Aside>
        ))}
      </Chapter>
    </ol>
  )
}

// --- the page -----------------------------------------------------------------------------------------------------------

/** A written card, as one page read top to bottom. */
export function CardPage({
  d,
  prId,
  explainPath,
  facts,
  onChange,
  onRemarks,
}: {
  d: CardView & { brief: NonNullable<CardView['brief']> }
  prId?: string
  explainPath?: string
  facts?: CardFacts
  onChange: (all: Discussions) => void // a remark kept: the cards as they are now
  onRemarks?: (text: string) => Promise<unknown> // your new remarks on the card's lines, sent together to the work's agent
}) {
  const deep = useDeep(prId, explainPath)
  // a server still on the older code (this page can be served by one machine and answered by another) sends no `view`
  const c = d.brief.view ?? cardOf(d.topic, d.brief)
  return (
    <Glossary.Provider value={deep?.o?.levels?.glossary ?? NO_TERMS}>
      <div className="max-w-[712px] space-y-6 pr-8">
        <Remarks target={d.target} topic={d.topic} notes={d.remarks} onChange={onChange} onSend={onRemarks}>
          {'points' in c ? (
            <UnderstandingStory c={c} version={d.brief.version} deep={deep} facts={facts} prId={prId} />
          ) : (
            <IntentStory c={c} deep={deep} facts={facts} />
          )}
          {deep?.stale && deep.o && <p className="text-micro text-fg-4">The detail was written for an earlier push.</p>}
        </Remarks>
      </div>
    </Glossary.Provider>
  )
}
const NO_TERMS: never[] = []
