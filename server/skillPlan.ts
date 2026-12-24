// What to change in a skill, as a plan: Analyse's levers, the open findings and the weakest axes of the score, and what
// a run pays that the skill's text does not decide (Concierge's own start prompt and side checks), each one step of one
// line with its figure and the axis it raises. Steps with edits are taken or skipped in place (their hunks are the
// proposal's); a step about Concierge's own cost points at the setting that moves it, with the measured spend, never a
// made-up saving. What lifts the overall leads (LIFT points or more), then saving a month × confidence. Pure: no I/O
// (the page reads its types).
import { savingOf, stepsOf, type CostProfile, type Saving } from './skillCost.ts'
import { RULES, tokensOf, type Finding, type Hunk, type SkillDoc } from './skillHealth.ts'
import {
  AXES,
  filesAfter,
  leanFor,
  overallOf,
  REF_WEIGHT,
  scoreAfter,
  scoreSkill,
  weightOf,
  type AxisId,
  type SkillScore,
} from './skillScore.ts'
import type { Lever, ModelOut } from './skillAnalyse.ts'

export type PlanStep = {
  id: string
  kind: 'edit' | 'finding' | 'axis' | 'pointer'
  title: string
  where?: string // file:line, a finding's
  wheres?: string[] // a step merged from the same fix in several places: every one of them
  axis?: AxisId // the axis it raises most (estimated by the score's own functions)
  lift?: number // points it adds to the overall, taken alone (the score re-read with it in)
  gain?: number // points it adds to that axis
  raises?: { axis: AxisId; gain: number }[] // the weak axes it raises, weakest first
  saving?: Saving // edit and finding: what it saves a month
  spent?: { monthlyUsd: number; perRunUsd: number; share: number } // pointer: what that part costs now (measured)
  confidence: number
  hunks: string[] // the proposal's hunks it takes or skips
  why?: string
  risk?: string
  go?: { page: 'connections' | 'spend'; label: string } // pointer: the setting that moves it
  none?: string // finding: why no edit fixes it (the model's one line)
  // pointer: what Concierge took out of the kind's start prompt by itself (runTrim.ts), exactly, so Undo puts it back
  applied?: { kind: string; servers: string[]; skills: string[]; words: string; at: string; undone?: string }
}
export type Plan = {
  monthlyUsd: number // what the steps with edits are expected to save a month (estimates marked on each step)
  weakest: AxisId[]
  ownShare: number // of a run's cost, what is Concierge's own
  steps: PlanStep[]
  // the overall now, with the plan's edits (re-scored), and with every step taken (its findings without an edit gone too)
  projection?: { now: number; edits: number; all: number; tokens: [number, number]; clears: number }
  plateau?: Plateau
  moves?: Move[] // what edits to the text cannot do, when the plateau is the skill's own limit
}
/** What still caps the skill once the whole plan is in: its weakest axis, its number and why. */
export type Plateau = {
  overall: number
  axis: AxisId
  score: number
  why: string
  limit?: string // the model's one line
  split?: { overall: number; runs: number } // the split move's estimate, and the runs it is read from (0: from the text)
}
/** A move beyond editing the text: a split (a change across skills), Concierge's own cost (a step), or the model's. */
export type Move = {
  id: string
  kind: 'split' | 'own' | 'model'
  title: string
  axis?: AxisId
  gain?: number // an estimate (the split's: the score's own rules on the text moved; the model's: its judgement, capped)
  instruction?: string // a change across skills, prefilled: the owner confirms before it starts
  step?: string // own: the plan step it is
  parts?: SplitPart[]
  saving?: { perRunTokens: number; perRunUsd: number; monthlyUsd: number }
  spentMonthlyUsd?: number // own: what Concierge's start prompt costs a month (measured)
  basis: 'runs' | 'text' | 'model' | 'measured'
}
export type SplitPart = {
  title: string
  lines?: [number, number]
  tokens: number
  used?: number // runs that used it, of `of` read
  of?: number
  to: 'reference' | 'skill'
  when: string // the condition its pointer names
}

// shouting a skill change may not add: the plan never offers an edit that brings more of it
const SHOUT = /\b(MUST NOT|MUST|NEVER|ALWAYS|CRITICAL|IMPORTANT|REQUIRED|DO NOT|SHALL)\b/g
const shouts = (lines: string[]) => lines.join('\n').match(SHOUT)?.length ?? 0
/** An edit that adds MUST, NEVER and the like (more of them after than before). */
export const addsShout = (h: Pick<Hunk, 'old' | 'new'>) => shouts(h.new) > shouts(h.old)

/** The weakest axes, lowest first: under 70, at most two. */
export const weakestOf = (score?: SkillScore): AxisId[] =>
  [...(score?.axes ?? [])]
    .filter((a) => a.score < 70)
    .sort((a, b) => a.score - b.score)
    .slice(0, 2)
    .map((a) => a.id)

// a weak axis no edit raises: the move that raises it, in the owner's stance (remove more than add, plain words)
const MOVE: Record<AxisId, string> = {
  lean: 'Cut what a capable model does anyway; move detail read only sometimes into a reference',
  room: 'Say the outcome; drop the recipes and standing orders',
  calm: 'Say each rule plainly, with its why',
  focus: 'Keep one job; move the rare branches into a reference',
  sound: 'Finish what is cut off or missing',
  fit: 'Leave worktrees, merges and pushes to Concierge',
}
const OWN: Record<string, { title: string; go: PlanStep['go'] }> = {
  base: {
    title: 'Start prompt: list only what this kind of run uses',
    go: { page: 'connections', label: 'Per kind of run' },
  },
  side: {
    title: "Side checks: Concierge's own, not the skill's",
    go: { page: 'spend', label: 'Spend' },
  },
}
/** A step that adds this many points to the overall by itself leads the plan, before any saving. */
export const LIFT = 3
const OWN_PARTS = new Set(['base', 'side', 'messages'])
const SURE: Record<Finding['severity'], number> = { high: 0.9, medium: 0.7, low: 0.5 }

const overlaps = (h: Hunk, f: Pick<Finding, 'file' | 'lines'>) =>
  h.file === f.file && f.lines[0] <= h.start + Math.max(1, h.old.length) - 1 && h.start <= f.lines[1]

/** The axis a change raises most (a weak one first), and by how much, from the score before and after. */
function aimOf(before: SkillScore | undefined, after: SkillScore, weakest: AxisId[]) {
  if (!before) return {}
  const deltas = after.axes.map((a) => ({
    id: a.id,
    d: a.score - (before.axes.find((b) => b.id === a.id)?.score ?? 0),
  }))
  const up = deltas.filter((x) => x.d > 0)
  // the weakest axis it raises first (what Balance asks for), else the one it raises most
  const weak = up.filter((x) => weakest.includes(x.id)).sort((a, b) => weakest.indexOf(a.id) - weakest.indexOf(b.id))
  // (a weak axis it barely moves does not hide the one it lifts: the one it lifts most then)
  const most = [...up].sort((a, b) => b.d - a.d)[0]
  const best = weak[0] && weak[0].d * 2 >= (most?.d ?? 0) ? weak[0] : most
  const lift = after.overall - before.overall
  return {
    ...(best && {
      axis: best.id,
      gain: best.d,
      ...(weak.length && { raises: weak.map((x) => ({ axis: x.id, gain: x.d })) }),
    }),
    ...(lift > 0 && { lift }),
  }
}

export function planOf(o: {
  doc: SkillDoc
  findings: Finding[]
  score?: SkillScore
  hunks: Hunk[] // the proposal's, guarded
  levers: Lever[]
  profile?: CostProfile
  apply: (text: string, hs: Hunk[]) => string
  fixes?: Record<number, { hunks: string[]; none?: string }> // by the finding's index: the model's edit for one the rules had none for
  out?: Pick<ModelOut, 'limit' | 'splits' | 'moves' | 'reach'> // the model's plateau line, splits and moves
}): Plan {
  const weakest = weakestOf(o.score)
  const main = (o.doc.files.find((f) => /(^|\/)SKILL\.md$/i.test(f.path)) ?? o.doc.files[0])?.path
  const live = new Map(o.hunks.filter((h) => h.tag !== 'keep' && !addsShout(h)).map((h) => [h.id, h]))
  const taken = (ids: string[]) =>
    ids.flatMap((id) => (live.has(id) ? [{ ...live.get(id)!, decision: undefined as Hunk['decision'] }] : []))
  const cutOf = (hs: Hunk[]) =>
    hs.filter((h) => h.file === main).reduce((a, h) => a + tokensOf(h.old.join('\n')) - tokensOf(h.new.join('\n')), 0)
  const after = (hs: Hunk[]) => scoreAfter(o.doc, o.findings, hs, o.apply)

  // Analyse's levers: their edits, what they save, the axis they raise and the findings they close
  const closed = new Set<Finding>()
  type Built = PlanStep & { _f?: Finding[]; _h?: Hunk[] }
  const edits: Built[] = o.levers.map((l) => {
    const hs = taken(l.hunks)
    for (const f of o.findings) if (hs.some((h) => overlaps(h, f))) closed.add(f)
    return {
      _f: o.findings.filter((f) => hs.some((h) => overlaps(h, f))),
      _h: hs,
      id: l.id,
      kind: 'edit',
      title: l.title,
      ...(hs.length ? aimOf(o.score, after(hs), weakest) : {}),
      saving: l.saving,
      confidence: l.confidence,
      hunks: hs.map((h) => h.id),
      why: l.why,
      risk: l.risk,
    }
  })
  // every open finding no lever closes: its own edit (the rules' hunks), or its words when it has none
  const found: Built[] = o.findings
    .filter((f) => !closed.has(f))
    .map((f, i) => {
      const fix = o.fixes?.[o.findings.indexOf(f)]
      const own = taken((f.hunks ?? []).map((h) => h.id))
      const hs = own.length ? own : taken(fix?.hunks ?? [])
      const est = hs.length
        ? after(hs)
        : scoreSkill(
            o.doc,
            o.findings.filter((x) => x !== f),
          )
      const label = RULES.find((r) => r.id === f.rule)?.label ?? f.rule
      return {
        _f: [f],
        _h: hs,
        id: `finding:${i + 1}`,
        kind: 'finding',
        title: f.edit,
        where: `${f.file}:${f.lines[0] === f.lines[1] ? f.lines[0] : f.lines.join('-')}`,
        ...aimOf(o.score, est, weakest),
        ...(o.profile && hs.length && { saving: savingOf(o.profile, cutOf(hs)) }),
        confidence: SURE[f.severity] ?? 0.5,
        hunks: hs.map((h) => h.id),
        why: `${label}: ${f.why}`,
        ...(!hs.length && { none: fix?.none?.trim() || 'The analysis wrote no edit for it' }),
      }
    })
  // the same fix in several places, or the same edit twice: one step, every place listed, its gain re-scored on them all
  const merged = mergeSteps([...edits, ...found], (st, fs, hs) =>
    hs.length
      ? aimOf(o.score, after(hs), weakest)
      : aimOf(
          o.score,
          scoreSkill(
            o.doc,
            o.findings.filter((x) => !fs.includes(x)),
          ),
          weakest,
        ),
  )
  // saving a month × confidence; ties (nothing measurable): the one that raises a weak axis most first
  const value = (s: PlanStep) => (s.saving?.monthlyUsd ?? 0) * s.confidence
  const weak = (s: PlanStep) => (s.axis && weakest.includes(s.axis) ? (s.gain ?? 0) : 0)
  // what lifts the overall goes first, most first (LIFT points or more: under it a step is a saving, ranked by its
  // money): the overall is held down by its weakest axis, so a plan led by cents of wording hid the one step that
  // moves the number
  const lift = (s: PlanStep) => ((s.lift ?? 0) >= LIFT ? s.lift! : 0)
  const steps = merged.sort((a, b) => lift(b) - lift(a) || value(b) - value(a) || weak(b) - weak(a))
  // a weak axis nothing above raises: the move that would
  for (const a of weakest)
    if (!steps.some((s) => s.raises?.some((r) => r.axis === a)))
      steps.push({ id: `axis:${a}`, kind: 'axis', title: MOVE[a], axis: a, confidence: 0.5, hunks: [] })

  // what a run pays that the skill does not decide: a pointer to the setting that moves it, with what it costs now
  const p = o.profile
  const total = p?.parts.reduce((t, x) => t + x.share, 0) || 1
  const ownShare = p ? p.parts.filter((x) => OWN_PARTS.has(x.id)).reduce((t, x) => t + x.share, 0) / total : 0
  const pointers: PlanStep[] = (p?.parts ?? [])
    .filter((x) => OWN[x.id] && x.usd > 0 && x.share / total >= 0.05)
    .sort((a, b) => b.usd - a.usd)
    .map((x) => ({
      id: `own:${x.id}`,
      kind: 'pointer',
      title: OWN[x.id].title,
      spent: { monthlyUsd: x.usd * p!.perMonth.runs, perRunUsd: x.usd, share: x.share / total },
      confidence: 1,
      hunks: [],
      why: x.label,
      go: OWN[x.id].go,
    }))

  // the projection: every edit of the plan re-scored; every step taken also clears the findings no edit closes
  const allLive = [...live.values()]
  const byEdits = after(allLive)
  // (a finding no edit can fix, as the model said, stays: it is part of what caps the skill)
  const noEdit = new Set(
    found.filter((s) => !s.hunks.length && !o.fixes?.[o.findings.indexOf(s._f![0])]?.none).flatMap((s) => s._f ?? []),
  )
  const allScore = scoreAfter(
    o.doc,
    o.findings.filter((f) => !noEdit.has(f)),
    allLive,
    o.apply,
  )
  const filesNow = filesAfter(o.doc.files, allLive, o.apply)
  const projection = o.score && {
    now: o.score.overall,
    edits: byEdits.overall,
    all: Math.max(allScore.overall, byEdits.overall),
    tokens: [weightOf(o.doc.files).mainTok, weightOf(filesNow).mainTok] as [number, number],
    clears: o.findings.filter((f) => closed.has(f) || allLive.some((h) => overlaps(h, f))).length,
  }
  const cap = [...allScore.axes].sort((a, b) => a.score - b.score)[0]
  const plateau: Plateau | undefined =
    projection && cap
      ? {
          overall: projection.all,
          axis: cap.id,
          score: cap.score,
          why: cap.why,
          ...(o.out?.limit && { limit: o.out.limit.slice(0, 160) }),
        }
      : undefined
  const moves = plateau ? movesOf(o, { allScore, filesNow, plateau, pointers, ownShare }) : []
  return {
    monthlyUsd: steps.reduce((t, s) => t + (s.saving?.monthlyUsd ?? 0), 0),
    weakest,
    ownShare,
    // most of the cost Concierge's own: say that first; else after what the skill's text can do
    steps: ownShare >= 0.5 ? [...pointers, ...steps] : [...steps, ...pointers],
    ...(projection && { projection }),
    ...(plateau && { plateau }),
    ...(moves.length && { moves }),
  }
}

/**
 * Steps that are the same fix (the same title) or the same edit (the same hunks): one step, its places listed, its hunks
 * joined, its saving summed and its gain re-scored on all of them (`aim`: from the findings and the hunks).
 */
function mergeSteps(
  steps: (PlanStep & { _f?: Finding[]; _h?: Hunk[] })[],
  aim: (s: PlanStep, fs: Finding[], hs: Hunk[]) => Partial<PlanStep>,
): PlanStep[] {
  const keyOf = (s: PlanStep) => (s.hunks.length ? `h:${[...s.hunks].sort().join('|')}` : '') || `t:${norm(s.title)}`
  const groups = new Map<string, (PlanStep & { _f?: Finding[]; _h?: Hunk[] })[]>()
  for (const s of steps) {
    // the same title joins too (one fix in several places), the same hunks with any title
    const k =
      [...groups.keys()].find((g) => g === keyOf(s) || norm(groups.get(g)![0].title) === norm(s.title)) ?? keyOf(s)
    groups.set(k, [...(groups.get(k) ?? []), s])
  }
  return [...groups.values()].map((g) => {
    const { _f, _h, ...first } = g[0]
    if (g.length === 1) return first
    const hunks = [...new Set(g.flatMap((s) => s.hunks))]
    const fs = g.flatMap((s) => s._f ?? [])
    const sum = (f: (x: Saving) => number) => g.reduce((t, s) => t + (s.saving ? f(s.saving) : 0), 0)
    const saved = g.filter((s) => s.saving)
    return {
      ...first,
      axis: undefined,
      gain: undefined,
      raises: undefined,
      ...aim(first, fs, [...new Map(g.flatMap((s) => s._h ?? []).map((h) => [h.id, h])).values()]),
      hunks,
      wheres: [...new Set(g.map((s) => s.where).filter(Boolean) as string[])],
      confidence: Math.max(...g.map((s) => s.confidence)),
      ...(saved.length && {
        saving: {
          ...saved[0].saving!,
          perRunUsd: sum((x) => x.perRunUsd),
          perRunTokens: sum((x) => x.perRunTokens),
          monthlyUsd: sum((x) => x.monthlyUsd),
        },
      }),
      ...(g.every((s) => s.none) && { none: first.none }),
      ...(!g.every((s) => s.none) && { none: undefined }),
    }
  })
}
const norm = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

const slug = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 30) || 'detail'
const RARE = 0.25 // a section the runs use in at most this share goes out of the core; the rest stays in it

/**
 * The moves beyond the text, when the plateau is the skill's own limit: the split (from what the runs used, else from
 * the sections' size when Lean caps it), Concierge's start prompt when most of the cost is it, and the model's own.
 */
function movesOf(
  o: Parameters<typeof planOf>[0],
  x: {
    allScore: SkillScore
    filesNow: { path: string; text: string }[]
    plateau: Plateau
    pointers: PlanStep[]
    ownShare: number
  },
): Move[] {
  const out: Move[] = []
  const name = o.doc.name
  const mainNow = x.filesNow[0]?.text ?? ''
  const lean = x.allScore.axes.find((a) => a.id === 'lean')!
  const limited = x.plateau.overall < 85 || x.plateau.score < 70
  const splitsSaid = o.out?.splits ?? []
  const whenOf = (title: string) =>
    splitsSaid.find((sp) => norm(sp.section).includes(norm(title)) || norm(title).includes(norm(sp.section)))
  // a part still in the text once the edits are in (the edits may have cut or disclosed it already)
  const still = (title: string) => mainNow.split('\n').some((l) => /^#{1,6}\s/.test(l) && norm(l).includes(norm(title)))
  const u = o.profile?.usage?.filter((x) => x.kind === 'section') ?? []
  const of = u[0]?.of ?? 0
  let parts: SplitPart[] = []
  let basis: Move['basis'] = 'runs'
  if (of >= 5)
    parts = u
      .filter((s) => s.runs <= RARE && s.tokens >= 150 && still(s.title))
      .sort((a, b) => b.tokens * (1 - b.runs) - a.tokens * (1 - a.runs))
      .slice(0, 4)
      .map((s) => ({
        title: s.title,
        lines: s.lines,
        tokens: s.tokens,
        used: s.used,
        of: s.of,
        to: whenOf(s.title)?.to ?? 'reference',
        when: whenOf(s.title)?.when ?? `only when a run turns to "${s.title}"`,
      }))
  // no runs to read it from: when its size caps it, the biggest sections past the first, until ~40% of it is out
  if (!parts.length && x.plateau.axis === 'lean' && lean.score < 60) {
    basis = 'text'
    const secs = stepsOf(mainNow)
      .filter((s) => (s.tokens ?? 0) >= 150)
      .slice(1)
      .sort((a, b) => (b.tokens ?? 0) - (a.tokens ?? 0))
    const total = tokensOf(mainNow)
    let moved = 0
    for (const s of secs) {
      if (moved >= total * 0.4 || parts.length >= 3) break
      moved += s.tokens ?? 0
      parts.push({
        title: s.title,
        tokens: s.tokens ?? 0,
        to: whenOf(s.title)?.to ?? 'reference',
        when: whenOf(s.title)?.when ?? `only when a run turns to "${s.title}"`,
      })
    }
  }
  if (parts.length && limited) {
    // the score once those parts are out of the core (read on demand, at a tenth): Lean by its own rule
    const w = weightOf(x.filesNow).weight
    const out_ = parts.reduce((t, p) => t + p.tokens, 0)
    const leanAfter = Math.min(100, lean.score + leanFor(Math.max(1, w - out_ * (1 - REF_WEIGHT))) - leanFor(w))
    const axes = x.allScore.axes.map((a) => (a.id === 'lean' ? { ...a, score: leanAfter } : a))
    const overall = overallOf(axes)
    x.plateau.split = { overall, runs: basis === 'runs' ? of : 0 }
    const p = o.profile
    const perRunTokens = Math.round(parts.reduce((t, s) => t + s.tokens * (1 - (s.used ?? 0) / (s.of || 1)), 0))
    const perRunUsd = p ? perRunTokens * p.skillUsdPerToken : 0
    const where = (s: SplitPart) =>
      s.to === 'skill' ? `its own skill ${name}-${slug(s.title)}` : `references/${slug(s.title)}.md`
    out.push({
      id: 'split',
      kind: 'split',
      title: `Split ${name}: keep the core, load ${parts.map((s) => s.title).join(', ')} only when needed`,
      axis: 'lean',
      gain: leanAfter - lean.score,
      parts,
      ...(p && { saving: { perRunTokens, perRunUsd, monthlyUsd: perRunUsd * p.perMonth.runs } }),
      basis,
      instruction: [
        `Split ${name}: keep its core in SKILL.md, loaded on every run.`,
        ...parts.map(
          (s) =>
            `Move "${s.title}"${s.lines ? ` (SKILL.md lines ${s.lines.join('-')})` : ''} into ${where(s)}, read ${s.when}${s.of ? ` (the runs used it in ${s.used} of ${s.of})` : ''}.`,
        ),
        'In the core, leave one line per part whose wording names when to reach for it. Remove, do not add rules.',
      ].join('\n'),
    })
  }
  // most of a run's cost is Concierge's own start prompt: the step that trims it per kind of run
  const own = x.pointers.find((s) => s.id === 'own:base')
  if (own && x.ownShare >= 0.5)
    out.push({
      id: 'own',
      kind: 'own',
      title: "Most of its cost is Concierge's start prompt: trim it per kind of run",
      step: own.id,
      spentMonthlyUsd: own.spent?.monthlyUsd,
      basis: 'measured',
    })
  // the model's own moves: an axis it names, a gain capped at what that axis has left
  if (limited)
    for (const m of o.out?.moves ?? []) {
      const a = x.allScore.axes.find((y) => y.id === m.axis)
      if (!a || !m.instruction?.trim() || addsShout({ old: [], new: [m.instruction] })) continue
      if (/\bsplit\b/i.test(m.title) && out.some((y) => y.kind === 'split')) continue
      out.push({
        id: `model:${out.length}`,
        kind: 'model',
        title: m.title.slice(0, 120),
        axis: a.id,
        gain: Math.max(0, Math.min(Math.round(Number(m.gain) || 0), 100 - a.score)),
        instruction: m.instruction.slice(0, 1200),
        basis: 'model',
      })
    }
  return out.slice(0, 3)
}

/** The axes' words, for a plan's header. */
export const axisLabel = (id: AxisId) => AXES.find((a) => a.id === id)?.label ?? id
