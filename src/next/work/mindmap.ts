// The Board as a map of the work's terms (Board.tsx through PrPage.tsx / TicketPage.tsx): ONE recursive box, the Term,
// the same at every depth. Each answers Given → Does → Gives, and opening it shows its parts, each the same three things
// one level finer. The whole work is one Term: given the problem, it does the chosen approach and gives the outcome, so
// the Problem, Solution and Outcome regions are depth 1 of the same recursion. The lens only chooses how the Solution's
// parts are cut: Technical (input → steps → output: steps, then the file each one proves itself in) or Business
// (contexts, their entities and the rules about them, the user's journey, the events). Built only from what the page
// already has: the Intent and Understanding cards, the Domain when it was written, the checks. Pure, tested
// (mindmap.test.ts). Review concerns pin to the most specific Term that owns them (`attach`), and roll up.
import type { Intent, Understanding } from '../../../server/card.ts'
import type { Domain } from '../../../server/domain.ts'
import { gistOf, roundsOf, severityOf } from './brief.ts'
import { settled, type Concern } from './feedback.ts'
import type { Tone, WNode } from './whiteboard.ts'
import { ROLES, ROLE_WORD, type Role } from './stackRoles.ts'

export type Lens = 'business' | 'technical'
export type TermKind =
  | 'work'
  | 'problem'
  | 'actor'
  | 'context'
  | 'entity'
  | 'rule'
  | 'step'
  | 'event'
  | 'check'
  | 'file'
  | 'outcome'
  | 'way'
  | 'pr'
  | 'missing'
export type Term = {
  key: string // its path: 'solution/process/2'
  term: string // 2–4 words, a noun phrase
  kind: TermKind // only picks the icon
  change?: 'new' | 'changed' | 'removed' | 'same'
  given?: string
  does?: string
  gives?: string // one line each
  parts: Term[] // the same shape again: how `does` breaks down
  links: { to: string; label?: string }[] // to sibling or cousin keys (default between parts: in order)
  proof?: { file: string; lines?: string; excerpt?: string }[] // where the recursion ends
  proved?: Proved // the check that backs its claim, and whether it passed
  tone?: Tone
  act?: { label: string; go: () => void } // a missing part's way to make it (the same action its own sheet has)
  flow?: 'row' | 'chain' // its parts in sequence: side by side with arrows (row), or one under the other with arrows (chain); else a list
}

/** A claim's check: what was run, whether it passed, what it showed. */
export type Proved = { run: string; result: 'pass' | 'fail'; evidence?: string }
/** An Understanding point's `proof`, read for what it is (server/card.ts adds the field): a run and a pass or fail, else none. */
export function provedOf(p: unknown): Proved | undefined {
  const x = (p as { proof?: { run?: unknown; result?: unknown; evidence?: unknown } } | undefined)?.proof
  const run = typeof x?.run === 'string' ? line(x.run) : undefined
  if (!run || (x!.result !== 'pass' && x!.result !== 'fail')) return undefined
  const evidence = typeof x!.evidence === 'string' ? line(x!.evidence) : undefined
  return { run, result: x!.result, ...(evidence && { evidence }) }
}
const T = (key: string, term: string, kind: TermKind, o: Partial<Term> = {}): Term => ({
  key,
  term,
  kind,
  parts: [],
  links: [],
  ...o,
})
const line = (s?: string) =>
  s
    ?.replace(/[*_`>#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim() || undefined
/** A sentence as a term: its first clause, at most four words, never ending on a little word. */
export function termOf(s: string | undefined, most = 4): string {
  // (a quoted "x / y" keeps its first choice, quoted: "A 'can't prepare / nothing to add' answer" is "A 'can't prepare' answer")
  const q = (line(s) ?? '').replace(/(^|\s)(['"‘“])(.+?)\s*\/\s*.+?(['"’”])(?=[\s.,;:!?]|$)/g, '$1$2$3$4')
  const c = q.split(/[.:;,?!(]|\s[-–—/]\s/)[0].trim()
  // whole words only: no lone slash or dash, none ending on one
  const w = c
    .split(/\s+/)
    .map((x) => x.replace(/[/\\]+$/, ''))
    .filter((x) => x && !/^[^\p{L}\p{N}]+$/u.test(x))
    .slice(0, most)
  while (
    w.length > 1 &&
    /^(on|in|at|for|to|of|with|and|or|but|by|from|the|a|an|is|are|was|were|its|their|this|that|when|it|so|not)$/i.test(
      w.at(-1)!,
    )
  )
    w.pop()
  // a quote opened and not closed in what is kept: closed on its last word
  const open = (x: string) => /(^|\s)['"‘“]\S/.test(` ${x}`)
  const t = w.join(' ')
  const i = w.findIndex((x) => /^['"‘“]/.test(x))
  if (
    i >= 0 &&
    open(t) &&
    !w.slice(i).some((x, j) => (j > 0 || x.length > 1) && /\S['"’”]$/.test(x) && !/'[a-z]$/i.test(x))
  )
    w[w.length - 1] = w[w.length - 1].replace(/[,;:]$/, '') + w[i][0]
  return w.join(' ')
}
export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32) || 'x'
const CHANGE = { added: 'new', changed: 'changed', removed: 'removed', same: 'same' } as const

export type MapInput = {
  lens: Lens
  title: string // the PR's (or the ticket's) title: the root's term when there is no approach
  intent?: Intent
  understanding?: Understanding
  domain?: Domain | null
  ticket?: { id: string; title: string }
  checks?: { name: string; tone: Tone }[]
  ci?: Tone
  forward?: { title: string; recommended?: boolean; steps: string[] }[] // the ways forward the agent offers (its next moves)
  forwardPanel?: boolean // the ways show in the Next panel (Next.tsx): here one closed box that points there, not each way again
  stack?: { number: number; title: string; here: boolean; role?: Role }[] // the PRs it is stacked with, bottom to top (with roles: a whole stack's page, grouped by what each does for the work)
  writing?: boolean // the cards are being written now
  write?: { business?: { label: string; go: () => void }; technical?: { label: string; go: () => void } } // what makes a missing lens
}

/** The work as one Term, cut by `lens`. Anything missing leaves its part out (or one quiet "not written yet" part). */
export function mapOf(x: MapInput): Term {
  const i = x.intent,
    u = x.understanding,
    d = x.domain ?? undefined
  // --- Problem: the root's Given, opened
  const problem = T('problem', 'Problem', 'problem', {
    given: x.ticket ? `${x.ticket.id} ${x.ticket.title}` : undefined,
    does: line(i?.problem),
    gives: line(i?.within),
    parts: [
      ...(i?.problem
        ? [
            T('problem/statement', termOf(i.problem) || 'The problem', 'problem', {
              does: line(i.problem),
              given: x.ticket ? x.ticket.title : undefined,
            }),
          ]
        : []),
      // the way chosen over the ones set aside, then what to watch and what is still open: three boxes at rest
      ...(i?.chosen
        ? [
            T('problem/ways', `Chosen over ${(i.setAside ?? []).length}`, 'way', {
              does: line(i.chosen.label),
              gives: line(i.chosen.why),
              parts: [
                T('problem/ways/chosen', termOf(i.chosen.label, 5) || 'Chosen', 'way', {
                  does: line(i.chosen.label),
                  gives: line(i.chosen.why),
                  change: 'new',
                }),
                ...(i.setAside ?? []).slice(0, 5).map((s, k) =>
                  T(`problem/aside/${k}`, termOf(s.label) || 'Set aside', 'way', {
                    does: line(s.label),
                    gives: line(s.why),
                    change: 'removed',
                  }),
                ),
              ],
            }),
          ]
        : []),
      ...(i?.watch?.length || i?.open?.length
        ? [
            T('problem/watch', 'To watch', 'rule', {
              tone: 'wait',
              parts: [
                ...(i?.watch ?? [])
                  .slice(0, 6)
                  .map((w, k) =>
                    T(`problem/watch/${k}`, termOf(w) || 'Watch', 'rule', { does: line(w), tone: 'wait' }),
                  ),
                ...(i?.open ?? [])
                  .slice(0, 6)
                  .map((q, k) =>
                    T(`problem/open/${k}`, termOf(q) || 'Open question', 'rule', { does: line(q), tone: 'wait' }),
                  ),
              ],
            }),
          ]
        : []),
    ],
  })
  // --- Solution: the root's Does, opened; its parts by lens
  const sol = x.lens === 'technical' ? technical(u, x) : business(d, x)
  const solution = T('solution', 'Solution', 'pr', {
    given: line(i?.problem),
    does: line(i?.chosen?.label),
    gives: line(i?.chosen?.why),
    parts: sol,
    ...(x.lens === 'technical' && sol.length > 1 && { flow: 'row' as const }),
  })
  // --- Outcome: the root's Gives, opened
  const better = line(d?.outcome) ?? line(u?.changed)
  const outcome = T('outcome', 'Outcome', 'outcome', {
    does: better,
    gives: line(u?.check),
    parts: [
      ...(better ? [T('outcome/better', termOf(better) || 'What gets better', 'outcome', { does: better })] : []),
      ...(u?.check
        ? [T('outcome/notice', termOf(u.check) || 'How you notice', 'check', { does: line(u.check), tone: x.ci })]
        : []),
      // the ways forward from here: each a box, its steps inside it
      ...(x.forward?.length
        ? [
            T('outcome/next', `${x.forward.length} way${x.forward.length === 1 ? '' : 's'} forward`, 'way', {
              ...(x.forwardPanel
                ? { does: 'In the Next panel, under the map' }
                : {
                    parts: x.forward.slice(0, 4).map((f, k) =>
                      T(`outcome/next/${k}`, termOf(f.title, 5) || `Way ${k + 1}`, 'way', {
                        does: line(f.title),
                        ...(f.recommended && { change: 'new' as const, tone: 'ok' as const }),
                        flow: 'chain',
                        parts: f.steps
                          .slice(0, 6)
                          .map((st, j) =>
                            T(`outcome/next/${k}/${j}`, termOf(st) || `Step ${j + 1}`, 'step', { does: line(st) }),
                          ),
                      }),
                    ),
                  }),
            }),
          ]
        : []),
    ],
  })
  // the root: the approach as its Intent names it, else the title without its prefix; whole, never cut mid-phrase
  const name = line(i?.chosen?.label) ?? (line(x.title.replace(/^\w+(\([^)]*\))?!?:\s*/, '')) || 'This work')
  return T(
    'work',
    name.replace(/^./, (c) => c.toUpperCase()),
    'work',
    {
      given: problem.does,
      does: solution.does,
      gives: outcome.does,
      parts: [
        problem,
        solution,
        outcome,
        ...(x.stack && x.stack.length > 1
          ? [
              T(
                'stack',
                `Stack of ${x.stack.length}`,
                'pr',
                x.stack.some((s) => s.role)
                  ? {
                      flow: 'row',
                      parts: ROLES.flatMap((r) => {
                        const of = x.stack!.filter((s) => s.role === r)
                        return of.length
                          ? [
                              T(`stack/${r}`, ROLE_WORD[r], 'pr', {
                                does: of.map((s) => `#${s.number} ${line(s.title)}`).join('; '),
                              }),
                            ]
                          : []
                      }),
                    }
                  : {
                      flow: 'chain',
                      parts: x.stack.map((s) =>
                        T(
                          `stack/${s.number}`,
                          `#${s.number} ${termOf(s.title.replace(/^\w+(\([^)]*\))?!?:\s*/, ''), 5)}`,
                          'pr',
                          { does: line(s.title), ...(s.here && { change: 'changed' as const }) },
                        ),
                      ),
                    },
              ),
            ]
          : []),
      ],
      flow: 'row',
      links: [{ to: 'solution' }, { to: 'outcome' }],
    },
  )
}

/** Technical: what comes in → the steps (each proved in its file and lines) → what is true after, and its checks. */
function technical(u: Understanding | undefined, x: MapInput): Term[] {
  const checks = (x.checks ?? []).slice(0, 12).map((c) =>
    T(`solution/gives/check/${slug(c.name)}`, c.name, 'check', {
      tone: c.tone,
      does: `${c.name} on the head commit`,
    }),
  )
  const check = T('solution/gives/check', 'Checks', 'check', { tone: x.ci, does: line(u?.check), parts: checks })
  if (!u?.points?.length)
    return [
      // being written (the Board asks for it itself when opened): said on the box, with nothing to press
      x.writing
        ? T('solution/missing', 'Writing the steps', 'missing', { tone: 'run' })
        : T('solution/missing', 'Steps not written', 'missing', {
            does: 'The Understanding says how it works, step by step',
            act: x.write?.technical,
          }),
      ...(checks.length || u?.check ? [T('solution/gives', 'Output', 'outcome', { parts: [check] })] : []),
    ]
  const steps = u.points.slice(0, 12).map((p, k) =>
    T(`solution/process/${k}`, termOf(p.label ?? p.text) || `Step ${k + 1}`, 'step', {
      does: line(p.text),
      gives: line(p.example),
      ...(provedOf(p) && { proved: provedOf(p) }),
      ...(p.file && { proof: [{ file: p.file, ...(p.lines && { lines: p.lines }) }] }),
      // where the recursion ends: the file it is proved in, a part of its own (a concern on that file pins to it)
      parts: p.file
        ? [
            T(`solution/process/${k}/f0`, p.file.split('/').pop()!, 'file', {
              does: p.lines ? `lines ${p.lines}` : undefined,
              proof: [{ file: p.file, ...(p.lines && { lines: p.lines }) }],
            }),
          ]
        : [],
    }),
  )
  // the steps' own connections ("2 → 4": "the price feeds the invoice"), else in order
  const links = (u.edges ?? []).flatMap((e) => {
    const m = /(\d+)\s*(?:→|->)\s*(\d+)(?::\s*(.+))?/.exec(e)
    return m ? [{ from: +m[1] - 1, to: +m[2] - 1, label: line(m[3]) }] : []
  })
  for (const l of links)
    steps[l.from]?.links.push({ to: `solution/process/${l.to}`, ...(l.label && { label: termOf(l.label, 3) }) })
  return [
    T('solution/given', 'Input', 'actor', {
      does: line(u.before) ?? 'What comes in',
      parts: u.before
        ? [T('solution/given/before', termOf(u.before) || 'Before', 'actor', { does: line(u.before) })]
        : [],
    }),
    T('solution/process', 'Process', 'step', {
      does: `${steps.length} step${steps.length === 1 ? '' : 's'}`,
      parts: steps,
      flow: 'chain',
    }),
    T('solution/gives', 'Output', 'outcome', {
      does: line(u.changed),
      parts: [
        ...(u.changed
          ? [T('solution/gives/after', termOf(u.changed) || 'After', 'outcome', { does: line(u.changed) })]
          : []),
        check,
      ],
    }),
  ]
}

/** Business: the bounded contexts it touches, their entities and the rules about each; the journey; the events. */
function business(d: Domain | undefined, x: MapInput): Term[] {
  if (!d)
    return [
      T('solution/missing', 'Domain not written', 'missing', {
        does: 'The domain view names its contexts, entities and rules',
        act: x.write?.business,
      }),
    ]
  const used = new Set<number>()
  const ruleOf = (name: string) =>
    d.rules.flatMap((r, k) =>
      !used.has(k) &&
      new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/s$/, '')}`, 'i').test(r.rule)
        ? (used.add(k), [{ r, k }])
        : [],
    )
  const ctxs = d.contexts
    .filter((c) => c.touched || d.entities.some((e) => e.context === c.name))
    .slice(0, 6)
    .map((c) => {
      const key = `solution/${slug(c.name)}`
      const ents = d.entities
        .filter((e) => e.context === c.name)
        .slice(0, 8)
        .map((e) => {
          const ek = `${key}/${slug(e.name)}`
          return T(ek, termOf(e.name, 3), 'entity', {
            change: CHANGE[e.change],
            does: line(e.meaning),
            parts: ruleOf(e.name)
              .slice(0, 4)
              .map(({ r, k }) =>
                T(`${ek}/rule-${k}`, termOf(r.rule) || 'A rule', 'rule', {
                  change: CHANGE[r.change],
                  does: line(r.rule),
                }),
              ),
          })
        })
      return T(key, termOf(c.name, 3), 'context', {
        does: line(c.meaning),
        parts: ents,
        change: c.touched ? 'changed' : 'same',
      })
    })
  const rest = d.rules.map((r, k) => ({ r, k })).filter(({ k }) => !used.has(k))
  const journey = d.journey.slice(0, 8).map((j, k) =>
    T(`solution/journey/${k}`, termOf(j.step) || `Step ${k + 1}`, 'step', {
      given: line(j.actor),
      does: line(j.step),
      change: CHANGE[j.change],
    }),
  )
  return [
    ...ctxs,
    ...(rest.length
      ? [
          T('solution/rules', 'Rules', 'rule', {
            parts: rest.slice(0, 8).map(({ r, k }) =>
              T(`solution/rules/${k}`, termOf(r.rule) || 'A rule', 'rule', {
                change: CHANGE[r.change],
                does: line(r.rule),
              }),
            ),
          }),
        ]
      : []),
    ...(journey.length
      ? [T('solution/journey', 'Journey', 'actor', { given: line(d.journey[0]?.actor), parts: journey, flow: 'chain' })]
      : []),
    ...(d.events.length
      ? [
          T('solution/events', 'Events', 'event', {
            parts: d.events.slice(0, 6).map((e, k) =>
              T(`solution/events/${k}`, termOf(e.name, 3), 'event', {
                does: line(e.when),
                given: line(e.when),
                gives: line(e.name),
              }),
            ),
          }),
        ]
      : []),
  ]
}

// --- where a review concern belongs -----------------------------------------------------------------------------------

const all = (t: Term): Term[] => [t, ...t.parts.flatMap(all)]
const numsOf = (s?: string) => (s?.match(/\d+/g) ?? []).map(Number)
/** The most specific Term that owns a concern; when unsure, up (never sideways). Technical: the step proved in its file
 *  at its line, else in its file, else the step in its nearest folder, else Process, else the Solution. Business: the
 *  rule, then the entity, then the context its words name, else the Solution. A comment on the PR as a whole: the
 *  Solution; one about the problem or the ticket itself: the Problem. */
export function attach(c: Pick<Concern, 'path' | 'line' | 'said'>, root: Term, lens: Lens): string {
  const terms = all(root),
    has = (k: string) => terms.some((t) => t.key === k)
  if (!c.path)
    return /\b(the (problem|ticket|requirement|issue)|scope|out of scope|acceptance criteria)\b/i.test(c.said) &&
      has('problem')
      ? 'problem'
      : 'solution'
  if (lens === 'technical') {
    const steps = terms.filter((t) => t.kind === 'step' && t.proof?.length)
    const own = (t: Term) => t.parts.find((p) => p.kind === 'file')?.key ?? t.key // the step's file, when it is drawn as its part
    const inFile = steps.filter((t) =>
      t.proof!.some((p) => p.file === c.path || c.path!.endsWith(`/${p.file}`) || p.file.endsWith(`/${c.path}`)),
    )
    const atLine = c.line
      ? inFile.find((t) =>
          t.proof!.some((p) => {
            const [a, b = a] = numsOf(p.lines)
            return a !== undefined && c.line! >= a && c.line! <= b
          }),
        )
      : undefined
    if (atLine ?? inFile[0]) return own((atLine ?? inFile[0])!)
    const dir = (p: string) => p.split('/').slice(0, -1)
    const near = steps
      .map((t) => ({
        t,
        n: Math.max(
          ...t.proof!.map((p) => {
            const a = dir(p.file),
              b = dir(c.path!)
            let n = 0
            while (n < a.length && a[n] === b[n]) n++
            return n
          }),
        ),
      }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n)[0]
    if (near) return near.t.key
    return has('solution/process') ? 'solution/process' : 'solution'
  }
  // business: the words name a rule, an entity, a context (deepest first)
  const named = (t: Term) =>
    t.term.length >= 3 &&
    new RegExp(
      `\\b${t.term
        .split(/\s+/)[0]
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/s$/, '')}`,
      'i',
    ).test(`${c.said} ${c.path}`)
  for (const kind of ['rule', 'entity', 'context'] as const) {
    const hit = terms.find((t) => t.key.startsWith('solution/') && t.kind === kind && named(t))
    if (hit) return hit.key
  }
  return 'solution'
}

// --- what a box says when it is a card (mapLayout.ts, Board.tsx): by kind, from what the Term already holds --------------

const KIND_WORD: Record<TermKind, [string, string]> = {
  work: ['part', 'parts'],
  problem: ['part', 'parts'],
  actor: ['actor', 'actors'],
  context: ['context', 'contexts'],
  entity: ['entity', 'entities'],
  rule: ['rule', 'rules'],
  step: ['step', 'steps'],
  event: ['event', 'events'],
  check: ['check', 'checks'],
  file: ['file', 'files'],
  outcome: ['part', 'parts'],
  way: ['way', 'ways'],
  pr: ['part', 'parts'],
  missing: ['part', 'parts'],
}
const RANK = { new: 0, changed: 1, removed: 2, same: 3 } as const
/** What a card shows of a Term, in one of five shapes: its steps as a short run ("+2" for the rest), what triggers it and
 *  what follows, its most changed parts as chips, or its one sentence. */
export type TileBody = {
  steps?: string[]
  more?: number
  flow?: [string, string]
  chips?: { term: string; change?: Term['change'] }[]
  does?: string
  file?: string
}
export function tileOf(t: Term): TileBody {
  const ps = t.parts.filter((p) => p.kind !== 'missing')
  const file =
    t.proof?.[0] && t.kind !== 'file'
      ? `${t.proof[0].file.split('/').pop()}${t.proof[0].lines ? ` ${t.proof[0].lines}` : ''}`
      : undefined
  if (ps.length && (t.flow === 'chain' || ps.every((p) => p.kind === 'step'))) {
    const n = ps.length,
      shown = n <= 4 ? n : 3
    return { steps: ps.slice(0, shown).map((p) => p.term), ...(n > shown && { more: n - shown }) }
  }
  if (t.kind === 'event' && !ps.length && (t.given || t.gives)) return { flow: [t.given ?? t.term, t.gives ?? t.term] }
  if (ps.length) {
    const top = ps
      .map((p, i) => ({ p, i }))
      .sort((a, b) => RANK[a.p.change ?? 'same'] - RANK[b.p.change ?? 'same'] || a.i - b.i)
      .slice(0, 3)
      .sort((a, b) => a.i - b.i)
    return {
      chips: top.map(({ p }) => ({ term: p.term, change: p.change })),
      ...(ps.length > 3 && { more: ps.length - 3 }),
      ...((t.does ?? t.gives) && { does: t.does ?? t.gives }),
    }
  }
  // (a step that says only what its name says: who does it)
  const says = t.does && !(t.kind === 'step' && t.does.toLowerCase() === t.term.toLowerCase()) ? t.does : undefined
  return { does: says ?? t.gives ?? (t.kind === 'step' && t.given ? `By ${t.given}` : t.given), ...(file && { file }) }
}
/** What a card says more when the board has room for all of it: what it is given and gives (unless that is already its
 *  one sentence), and the files it rests on, to open. */
export function tileMore(t: Term): {
  given?: string
  gives?: string
  chips?: NonNullable<TileBody['chips']>
  refs: { file: string; lines?: string }[]
} {
  const b = tileOf(t)
  if (b.steps || b.flow) return { refs: [] }
  const said = (x?: string) => !x || x === b.does || `By ${x}` === b.does
  const refs = t.kind === 'file' ? [] : (t.proof ?? []).slice(0, 4)
  // (a part that is only one of those files is said once, at the foot, where it opens)
  const names = new Set(refs.map((r) => r.file.split('/').pop()))
  const chips = b.chips?.filter((c) => !names.has(c.term))
  return {
    ...(chips?.length && { chips }),
    ...(!said(t.given) && { given: t.given }),
    ...(!said(t.gives) && { gives: t.gives }),
    refs: refs.map((p) => ({ file: p.file, ...(p.lines && { lines: p.lines }) })),
  }
}
/** What a Term is and holds, when it says nothing itself: "4 rules, 2 changed". */
export function holdsOf(t: Term): string {
  const ps = t.parts.filter((p) => p.kind !== 'missing'),
    [one, many] = KIND_WORD[ps[0]?.kind ?? t.kind]
  if (!ps.length)
    return `${t.kind === 'entity' ? 'An entity' : t.kind === 'outcome' || t.kind === 'work' || t.kind === 'pr' ? 'A part' : `A ${KIND_WORD[t.kind][0]}`}${t.proof?.[0] ? `, in ${t.proof[0].file.split('/').pop()}` : ''}, nothing more written`
  const ch = ps.filter((p) => p.change && p.change !== 'same').length
  return `${ps.length} ${ps.length === 1 ? one : many}${ch ? `, ${ch} changed` : ''}`
}
/** The lens a key can only be drawn under (the Solution's parts are cut by it): Process, Input, Output are Technical's;
 *  the contexts, Rules, Journey and Events are Business's; the rest (the Problem, the Outcome, the root) are in both. */
export function lensOf(key: string): Lens | undefined {
  const [a, b] = key.split('/')
  if (a !== 'solution' || !b || b === 'missing') return undefined
  return b === 'process' || b === 'given' || b === 'gives' ? 'technical' : 'business'
}

/** Keys are paths: an old key (or one the map no longer has) resolves to its longest existing prefix. */
export const ALIAS: Record<string, string> = {
  change: 'solution',
  checks: 'solution/gives/check',
  review: 'work',
  questions: 'problem/open',
  ticket: 'problem',
  agent: 'outcome',
}
export function resolveKey(k: string, keys: Set<string>): string | undefined {
  if (keys.has(k)) return k
  const a = ALIAS[k] ?? (k.startsWith('q:') ? 'problem/open' : undefined)
  let p = a ?? k
  while (p) {
    if (keys.has(p)) return p
    p = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''
  }
  return a ? (keys.has('work') ? 'work' : undefined) : undefined
}

/** Unsettled concerns per Term, rolled up through every ancestor. */
export function rollUp(root: Term, at: Map<string, Concern[]>): Map<string, number> {
  const out = new Map<string, number>()
  const walk = (t: Term): number => {
    const n = (at.get(t.key) ?? []).filter((c) => !settled(c.state)).length + t.parts.reduce((s, p) => s + walk(p), 0)
    out.set(t.key, n)
    return n
  }
  walk(root)
  return out
}

/** The map as the Board's boxes: every Term a node (its parent the path above it), every concern a red card under the
 *  Term it belongs to, with how deep it is said on the card. */
export function mapNodes(root: Term, concerns: Concern[], lens: Lens): { nodes: WNode[]; red: Map<string, number> } {
  const at = new Map<string, Concern[]>()
  for (const c of concerns) {
    const k = attach(c, root, lens)
    at.set(k, [...(at.get(k) ?? []), c])
  }
  const red = rollUp(root, at)
  const nodes: WNode[] = []
  const walk = (t: Term, parent?: string) => {
    nodes.push({
      key: t.key,
      ...(parent && { parent }),
      kind: parent ? 'item' : 'component',
      title: t.term,
      term: t,
      tone: t.tone,
      red: red.get(t.key),
      sub: t.does,
      body:
        [
          t.given && `**Given** ${t.given}`,
          t.does && `**Does** ${t.does}`,
          t.gives && `**Gives** ${t.gives}`,
          ...(t.proof ?? []).map((p) => `**In** \`${p.file}\`${p.lines ? ` lines ${p.lines}` : ''}`),
        ]
          .filter(Boolean)
          .join('\n\n') || undefined,
      ...(t.proof?.[0] && { paths: [t.proof[0].file] }),
      quiet: t.kind === 'missing',
      ...(t.act && { open: { label: t.act.label, go: t.act.go } }),
    })
    for (const p of t.parts) walk(p, t.key)
    for (const c of (at.get(t.key) ?? []).filter((c) => !settled(c.state))) {
      // only what is not on screen already: the file (unless it is the box it hangs on) and the line
      const file = c.path?.split('/').pop()
      nodes.push({
        key: c.key,
        parent: t.key,
        kind: 'thread',
        title: gistOf(c.said) || c.words,
        sev: severityOf(c.said).sev,
        rounds: roundsOf(c.updates),
        sub: [file !== t.term && file, c.line && `L${c.start ? `${c.start}–` : ''}${c.line}`]
          .filter(Boolean)
          .join(' · '),
        state: c.state,
        tone: settled(c.state) ? 'ok' : c.state === 'reopened' ? 'fail' : 'wait',
        said: c.said,
        hunk: c.hunk,
        url: c.url,
        thread: c.thread,
        draft: c.draft,
        turns: c.turns,
        full: c.full,
        gist: c.gist,
        log: c.updates,
        ...(c.by && { who: { login: c.by, avatar: c.avatar } }),
        endorse: c.endorse,
        ...(c.path && { paths: [c.path] }),
      })
    }
  }
  walk(root)
  // the settled threads: one box (opens in place), each neutral inside it
  const done = concerns.filter((c) => settled(c.state))
  if (done.length) {
    nodes.push({
      key: 'settled',
      parent: root.key,
      kind: 'item',
      title: `${done.length} settled`,
      sub: 'Answered, resolved or outdated',
      tone: 'ok',
    })
    for (const c of done)
      nodes.push({
        key: c.key,
        parent: 'settled',
        kind: 'thread',
        title: gistOf(c.said) || c.words,
        sev: severityOf(c.said).sev,
        rounds: roundsOf(c.updates),
        sub: [c.path?.split('/').pop(), c.line && `L${c.line}`].filter(Boolean).join(' · '),
        state: c.state,
        tone: 'ok',
        said: c.said,
        hunk: c.hunk,
        url: c.url,
        thread: c.thread,
        draft: c.draft,
        turns: c.turns,
        full: c.full,
        gist: c.gist,
        log: c.updates,
        ...(c.by && { who: { login: c.by, avatar: c.avatar } }),
        endorse: c.endorse,
        ...(c.path && { paths: [c.path] }),
      })
  }
  return { nodes, red }
}
