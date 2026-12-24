// A source's skills read as one set (skillSetRun.ts runs it). The health check reads each skill alone; this reads how
// they fit: which say the same thing, which always load together, which nothing loads, which an agent cannot tell
// apart by their descriptions. Those are facts, found by rule and for free. A model then proposes a structure from
// them (merge, split, a shared part, retire, rename), each proposal with the words that start it as a change across
// skills (skillChange.ts), where it is drafted, checked and landed as any other. This file is the pure part. No I/O.
//
// What a good set is, from the authoring guide: one job a skill, a description that tells it from its neighbours,
// what several skills need kept once and named by each, references one level deep.
import { tokensOf, type SkillDoc } from './skillHealth.ts'

export type SetSkill = {
  name: string
  description: string
  tokens: number // SKILL.md, a load
  refTokens: number // its references, read on demand
  sections: string[] // its headings, in order
  names: string[] // the other skills of the set it names
  runs: number // the last 30 days
  monthlyUsd: number
  score?: number
}
export type Pair = { a: string; b: string }
export type Facts = {
  overlap: (Pair & { tokens: number })[] // the same passages in both
  together: (Pair & { runs: number; share: number })[] // loaded by the same runs
  alike: (Pair & { share: number })[] // descriptions an agent cannot tell apart
  unused: string[] // nothing loaded them, and no other skill names them
}

const front = (text: string) => text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? ''
export const descriptionOf = (text: string) =>
  (/^description:[ \t]*(.*(?:\r?\n[ \t]+.*)*)/m.exec(front(text))?.[1] ?? '')
    .replace(/^[>|][+-]?\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
const headings = (text: string) =>
  text
    .split('\n')
    .filter((l) => /^#{1,3}\s/.test(l))
    .map((l) => l.replace(/^#+\s*/, '').trim())
    .slice(0, 14)

// a passage worth counting: a paragraph of some length, compared without its spacing and case
const PASSAGE_MIN = 160
const passages = (d: SkillDoc) =>
  d.files
    .filter((f) => /\.md$/i.test(f.path))
    .flatMap((f) => f.text.replace(/^---\r?\n[\s\S]*?\r?\n---/, '').split(/\n\s*\n/))
    .map((p) => p.trim())
    .filter((p) => p.length >= PASSAGE_MIN && !/^(```|~~~)/.test(p))
const norm = (p: string) => p.toLowerCase().replace(/\s+/g, ' ')

const STOP = new Set(
  'a an the and or of to for in on with when use used using it its is are be this that from as by at into your you how what one each'.split(
    ' ',
  ),
)
const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !STOP.has(w)),
  )
/** How much two descriptions share: the words in both over the words of the shorter (0 to 1). */
export function alikeness(a: string, b: string): number {
  const x = words(a),
    y = words(b)
  if (x.size < 4 || y.size < 4) return 0
  let both = 0
  for (const w of x) if (y.has(w)) both++
  return both / Math.min(x.size, y.size)
}

/** One skill as the set review reads it. */
export function setSkill(
  d: SkillDoc,
  all: string[],
  use: { runs?: number; monthlyUsd?: number; score?: number } = {},
): SetSkill {
  const main = d.files[0]?.text ?? ''
  const text = d.files.map((f) => f.text).join('\n')
  return {
    name: d.name,
    description: descriptionOf(main),
    tokens: tokensOf(main),
    refTokens: d.files.slice(1).reduce((n, f) => n + (/\.md$/i.test(f.path) ? tokensOf(f.text) : 0), 0),
    sections: headings(main),
    names: all.filter((n) => n !== d.name && new RegExp(`(^|[^\\w-])${n.replace(/-/g, '\\-')}([^\\w-]|$)`).test(text)),
    runs: use.runs ?? 0,
    monthlyUsd: Math.round((use.monthlyUsd ?? 0) * 100) / 100,
    ...(use.score != null && { score: use.score }),
  }
}

export const ALIKE = 0.7 // descriptions sharing this much of the shorter one's words
export const TOGETHER = 0.8 // of the runs of the one loaded less
const TOGETHER_MIN = 5 // runs, before "always together" means anything
const OVERLAP_MIN = 120 // tokens two skills share, before it is worth a line
/**
 * What the set says about itself, by rule: `loads` is each run's skills (the last 30 days). Every list is strongest
 * first and short: these are the evidence a proposal stands on, not a report.
 */
export function factsOf(docs: SkillDoc[], skills: SetSkill[], loads: string[][]): Facts {
  const by = new Map(skills.map((s) => [s.name, s]))
  const pairs = <T>(f: (a: SkillDoc, b: SkillDoc) => T | undefined) =>
    docs.flatMap((a, i) => docs.slice(i + 1).flatMap((b) => f(a, b) ?? []))
  const seen = new Map(docs.map((d) => [d.name, new Map(passages(d).map((p) => [norm(p), p]))]))
  const overlap = pairs((a, b) => {
    const pb = seen.get(b.name)!
    const tokens = [...seen.get(a.name)!].reduce((n, [k, p]) => n + (pb.has(k) ? tokensOf(p) : 0), 0)
    return tokens >= OVERLAP_MIN ? { a: a.name, b: b.name, tokens } : undefined
  }).sort((x, y) => y.tokens - x.tokens)
  const count = new Map<string, number>()
  const both = new Map<string, number>()
  for (const l of loads) {
    const set = [...new Set(l)].filter((n) => by.has(n)).sort()
    for (const n of set) count.set(n, (count.get(n) ?? 0) + 1)
    for (let i = 0; i < set.length; i++)
      for (let j = i + 1; j < set.length; j++)
        both.set(`${set[i]}\n${set[j]}`, (both.get(`${set[i]}\n${set[j]}`) ?? 0) + 1)
  }
  const together = [...both]
    .map(([k, runs]) => {
      const [a, b] = k.split('\n')
      return { a, b, runs, share: runs / Math.min(count.get(a)!, count.get(b)!) }
    })
    .filter((p) => p.runs >= TOGETHER_MIN && p.share >= TOGETHER)
    .map((p) => ({ ...p, share: Math.round(p.share * 100) / 100 }))
    .sort((x, y) => y.runs - x.runs)
  const alike = pairs((a, b) => {
    const share = alikeness(by.get(a.name)?.description ?? '', by.get(b.name)?.description ?? '')
    return share >= ALIKE ? { a: a.name, b: b.name, share: Math.round(share * 100) / 100 } : undefined
  }).sort((x, y) => y.share - x.share)
  const named = new Set(skills.flatMap((s) => s.names))
  const unused = skills.filter((s) => !s.runs && !named.has(s.name)).map((s) => s.name)
  return { overlap: overlap.slice(0, 12), together: together.slice(0, 12), alike: alike.slice(0, 8), unused }
}

// --- the model's part -------------------------------------------------------------------------------------------------

export const KINDS = ['merge', 'split', 'share', 'retire', 'rename'] as const
export type SetKind = (typeof KINDS)[number]
export type SetProposal = {
  id: string
  kind: SetKind
  title: string
  skills: string[] // the skills of the set it touches
  why: string
  evidence: string[] // the facts it stands on, in words
  risk: string // what could get worse: the test on past runs is where it shows
  instruction: string // the words that start it as a change across skills
  by?: 'rule' // written by rule from a fact no proposal of the model's took up; none: the model's
}
export const SET_SYSTEM = [
  'You review a set of agent skills as one structure. Each skill is instructions a coding agent loads for one kind of work; its name and description are all the agent sees when it picks one, its SKILL.md loads when it is picked, its references are read on demand.',
  'A good set: one job a skill; descriptions an agent can tell apart; what several skills need written once, in one skill or one reference, and named by the others; nothing loaded that the run does not use.',
  'Propose changes to the structure only: merge skills that do one job or always load together, split a skill that holds two jobs or loads a large part few runs use, share a passage several skills repeat, retire a skill nothing loads or names, rename one whose description collides with another. Not wording edits inside one skill: those are another pass.',
  'Stand each proposal on the facts given (the overlaps, what loads together, the alike descriptions, the unused, the cost) and say which. A proposal no fact supports is left out. Fewer, surer proposals are better: at most six, the most valuable first; none is a fine answer for a set that already fits.',
  'Never propose merging skills that different kinds of run load apart, or retiring one another skill names. A contract line Concierge reads from a run stays where its run loads it.',
  '`instruction` is what a capable agent will be told to do it: name the skills, what moves where, what each keeps, and that nothing else changes. Two to four sentences. `risk` is the one thing that could get worse.',
].join(' ')
export const SET_SCHEMA = {
  type: 'object',
  required: ['proposals', 'verdict'],
  properties: {
    verdict: { type: 'string' },
    proposals: {
      type: 'array',
      items: {
        type: 'object',
        required: ['kind', 'title', 'skills', 'why', 'evidence', 'risk', 'instruction'],
        properties: {
          kind: { type: 'string', enum: [...KINDS] },
          title: { type: 'string' },
          skills: { type: 'array', items: { type: 'string' } },
          why: { type: 'string' },
          evidence: { type: 'array', items: { type: 'string' } },
          risk: { type: 'string' },
          instruction: { type: 'string' },
        },
      },
    },
  },
}
export type SetOut = { verdict?: string; proposals?: Partial<Omit<SetProposal, 'id'>>[] }

const usd = (n: number) => `$${n < 10 ? n.toFixed(2) : Math.round(n)}`
const pct = (n: number) => `${Math.round(n * 100)}%`
/** The facts in words, one a line (the prompt reads them; the page shows the same lines under a proposal). */
export function factLines(f: Facts): string[] {
  return [
    ...f.overlap.map((p) => `${p.a} and ${p.b} share about ${p.tokens} tokens of the same passages`),
    ...f.together.map(
      (p) => `${p.a} and ${p.b} loaded together in ${p.runs} runs (${pct(p.share)} of the rarer one's)`,
    ),
    ...f.alike.map((p) => `${p.a} and ${p.b} have descriptions sharing ${pct(p.share)} of their words`),
    ...(f.unused.length ? [`No run loaded and no skill names: ${f.unused.join(', ')}`] : []),
  ]
}
export function setPrompt(source: string, skills: SetSkill[], f: Facts): string {
  const lines = factLines(f)
  return [
    `The set: ${skills.length} skills of ${source}. Runs and cost are the last 30 days.`,
    ...skills.map((s) =>
      [
        `## ${s.name}${s.score != null ? ` (health ${s.score})` : ''}`,
        `description: ${s.description || '(none)'}`,
        `${s.tokens} tokens a load${s.refTokens ? `, ${s.refTokens} in references` : ''}; ${s.runs} run${s.runs === 1 ? '' : 's'}, ${usd(s.monthlyUsd)} a month`,
        s.sections.length ? `sections: ${s.sections.join(' | ')}` : '',
        s.names.length ? `names: ${s.names.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    ),
    `# The facts\n${lines.length ? lines.map((l) => `- ${l}`).join('\n') : '(none found by rule)'}`,
    'Propose the structure changes this set needs, if any. `verdict`: how well the set fits as it is, in one plain sentence of at most 25 words.',
  ].join('\n\n')
}

const idOf = (p: { kind: string; skills: string[] }) =>
  `${p.kind}:${[...p.skills].sort().join('+')}`.replace(/[^a-z0-9:+-]/gi, '').slice(0, 80)
/**
 * The model's answer as proposals: each names skills of the set (an unknown one is dropped from it, and a proposal left
 * with none goes), a retire never takes a skill another names, a merge needs two, and the same change is offered once.
 */
export function proposalsOf(out: SetOut, skills: SetSkill[]): SetProposal[] {
  const known = new Map(skills.map((s) => [s.name, s]))
  const named = new Set(skills.flatMap((s) => s.names))
  const seen = new Set<string>()
  const list: SetProposal[] = []
  for (const p of out.proposals ?? []) {
    const kind = KINDS.find((k) => k === p.kind)
    const touched = [...new Set((p.skills ?? []).filter((n) => known.has(n)))]
    if (!kind || !touched.length || !p.instruction?.trim() || !p.title?.trim()) continue
    if (kind === 'merge' && touched.length < 2) continue
    if (kind === 'retire' && touched.some((n) => named.has(n) || known.get(n)!.runs > 0)) continue
    const one = {
      kind,
      title: p.title.trim().slice(0, 90),
      skills: touched,
      why: (p.why ?? '').trim().slice(0, 400),
      evidence: (p.evidence ?? [])
        .map((e) => e.trim().slice(0, 200))
        .filter(Boolean)
        .slice(0, 4),
      risk: (p.risk ?? '').trim().slice(0, 240),
      instruction: p.instruction.trim().slice(0, 1200),
    }
    const id = idOf(one)
    if (seen.has(id)) continue
    seen.add(id)
    list.push({ id, ...one })
  }
  return list.slice(0, 6)
}

/** A source's set review, as kept: what was found, what is proposed, for which state of its skills. */
export type SetReview = {
  place: string
  at: string
  hash: string // of the set as it was read: another state of the source is another set
  skills: number
  facts: string[]
  found?: Facts // the same facts as records: the page draws them as rows, each skill a name to open
  verdict: string
  proposals: (SetProposal & { change?: string })[] // change: the change across skills it was started as
  costUsd: number
}

/** A verdict on one or two lines: whole sentences up to `max` characters, never cut inside a word. */
export function verdictOf(text: string | undefined, max = 220): string {
  const t = (text ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max)
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '), cut.lastIndexOf(': '))
  if (end > 60) return `${cut.slice(0, end).replace(/[;:]$/, '')}.`.replace(/\.\.$/, '.')
  return `${cut.slice(0, cut.lastIndexOf(' '))}…`
}

const covers = (ps: SetProposal[], names: string[]) => ps.some((p) => names.every((n) => p.skills.includes(n)))
/**
 * A move for every fact the model's proposals left alone, written by rule: nothing the set shows is only a line to
 * read. The same shape as a proposal, so it starts as a change the same way. After the model's, strongest fact first.
 */
export function ruleMoves(f: Facts, taken: SetProposal[]): SetProposal[] {
  const out: Omit<SetProposal, 'id'>[] = []
  for (const p of f.overlap)
    out.push({
      kind: 'share',
      title: `Keep what ${p.a} and ${p.b} repeat once`,
      skills: [p.a, p.b],
      why: `Both carry about ${p.tokens} tokens of the same passages. A run that loads both reads them twice, and an edit to one copy leaves the other behind.`,
      evidence: [`${p.a} and ${p.b} share about ${p.tokens} tokens of the same passages`],
      risk: 'A run that loads only one of the two must still find the passage.',
      instruction: `Find the passages ${p.a} and ${p.b} both carry word for word (about ${p.tokens} tokens). Keep each once, in the skill it belongs to or in a reference file of that skill, and have the other skill name it where it used it. A run that loads only one of the two must still be told where the passage is. Change nothing else.`,
    })
  for (const p of f.together)
    out.push({
      kind: 'merge',
      title: `Merge ${p.a} and ${p.b}, or say why they are two`,
      skills: [p.a, p.b],
      why: `They loaded together in ${p.runs} runs, ${pct(p.share)} of the rarer one's. Two skills that never load apart cost two picks and two loads for one job.`,
      evidence: [`${p.a} and ${p.b} loaded together in ${p.runs} runs (${pct(p.share)} of the rarer one's)`],
      risk: 'A kind of run that needs only one of them would load the other half too.',
      instruction: `${p.a} and ${p.b} loaded together in ${p.runs} of the last 30 days' runs (${pct(p.share)} of the rarer one's). Read both. If they do one job, merge the rarer into the other: keep every instruction and every contract line, drop what repeats, and leave the old name as a one-line pointer. If they do two jobs, change only their descriptions so each says when it alone is used.`,
    })
  for (const p of f.alike)
    out.push({
      kind: 'rename',
      title: `Tell ${p.a} from ${p.b} by their descriptions`,
      skills: [p.a, p.b],
      why: `Their descriptions share ${pct(p.share)} of their words. An agent picks a skill by its description alone, so it may take either.`,
      evidence: [`${p.a} and ${p.b} have descriptions sharing ${pct(p.share)} of their words`],
      risk: 'A request worded as the old description was may match neither.',
      instruction: `Rewrite the descriptions of ${p.a} and ${p.b} so an agent can tell them apart: each says what it does and when to use it, in the third person, and names the case that belongs to the other. Keep both names and change nothing else.`,
    })
  if (f.unused.length)
    out.push({
      kind: 'retire',
      title:
        f.unused.length === 1
          ? `Retire ${f.unused[0]}, which nothing uses`
          : `Retire ${f.unused.length} skills nothing uses`,
      skills: f.unused,
      why: `No run loaded ${f.unused.length === 1 ? 'it' : 'them'} in 30 days and no other skill names ${f.unused.length === 1 ? 'it' : 'them'}. Each still costs a line of every run's skill list.`,
      evidence: [`No run loaded and no skill names: ${f.unused.join(', ')}`],
      risk: 'A skill you run by hand, or rarely, would be gone. Reject its removal in the change to keep it.',
      instruction: `Remove these skills, each in its own edit so one can be kept: ${f.unused.join(', ')}. No run loaded them in 30 days and no other skill names them. Change nothing else.`,
    })
  const seen = new Set(taken.map((p) => p.id))
  return out
    .filter((m) => !(m.kind === 'retire' ? m.skills.every((n) => covers(taken, [n])) : covers(taken, m.skills)))
    .map((m) => ({ id: `rule-${idOf(m)}`, ...m, by: 'rule' as const }))
    .filter((m) => !seen.has(m.id))
}
