// What to change in a skill, as a plan: Analyse's levers, the open findings and the weakest axes of the score, and what
// a run pays that the skill's text does not decide (Concierge's own start prompt and side checks), each one step of one
// line with its figure and the axis it raises. Steps with edits are taken or skipped in place (their hunks are the
// proposal's); a step about Concierge's own cost points at the setting that moves it, with the measured spend, never a
// made-up saving. Ranked by saving a month × confidence. Pure: no I/O (the page reads its types).
import { savingOf, type CostProfile, type Saving } from './skillCost.ts'
import { RULES, tokensOf, type Finding, type Hunk, type SkillDoc } from './skillHealth.ts'
import { AXES, scoreAfter, scoreSkill, type AxisId, type SkillScore } from './skillScore.ts'
import type { Lever } from './skillAnalyse.ts'

export type PlanStep = {
  id: string
  kind: 'edit' | 'finding' | 'axis' | 'pointer'
  title: string
  where?: string // file:line, a finding's
  axis?: AxisId // the axis it raises most (estimated by the score's own functions)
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
  const best = weak[0] ?? up.sort((a, b) => b.d - a.d)[0]
  return best
    ? { axis: best.id, gain: best.d, ...(weak.length && { raises: weak.map((x) => ({ axis: x.id, gain: x.d })) }) }
    : {}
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
  const edits: PlanStep[] = o.levers.map((l) => {
    const hs = taken(l.hunks)
    for (const f of o.findings) if (hs.some((h) => overlaps(h, f))) closed.add(f)
    return {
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
  const found: PlanStep[] = o.findings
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
  // saving a month × confidence; ties (nothing measurable): the one that raises a weak axis most first
  const value = (s: PlanStep) => (s.saving?.monthlyUsd ?? 0) * s.confidence
  const weak = (s: PlanStep) => (s.axis && weakest.includes(s.axis) ? (s.gain ?? 0) : 0)
  const steps = [...edits, ...found].sort((a, b) => value(b) - value(a) || weak(b) - weak(a))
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
  return {
    monthlyUsd: steps.reduce((t, s) => t + (s.saving?.monthlyUsd ?? 0), 0),
    weakest,
    ownShare,
    // most of the cost Concierge's own: say that first; else after what the skill's text can do
    steps: ownShare >= 0.5 ? [...pointers, ...steps] : [...steps, ...pointers],
  }
}

/** The axes' words, for a plan's header. */
export const axisLabel = (id: AxisId) => AXES.find((a) => a.id === id)?.label ?? id
