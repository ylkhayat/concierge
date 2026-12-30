// How good a skill is for a current model, on six axes, each 0 to 100 with one line of why and the findings behind it.
// Read from the skill's own text and what the rules found (skillHealth.ts). What the axes stand for comes from
// dev/skills/research.md: a skill is a short guide, not a rule book ("Claude is already very smart"), written calmly,
// for one job, complete, and in step with what Concierge owns. Pure: no I/O, no node imports (the page may use it too).
import type { Finding, Hunk, SkillDoc } from './skillHealth.ts'
import { withoutCopies } from './skillCopied.ts'

export type AxisId = 'lean' | 'room' | 'calm' | 'focus' | 'sound' | 'fit'
export type Axis = {
  id: AxisId
  label: string // short, for the chart
  score: number // 0..100
  why: string // one line
  rules: string[] // the finding rules that took points off
}
export type SkillScore = { overall: number; axes: Axis[] }

export const AXES: { id: AxisId; label: string; means: string }[] = [
  { id: 'lean', label: 'Lean', means: 'Few tokens for what it does, nothing said twice' },
  { id: 'room', label: 'Room', means: 'Leaves the model its judgement: no recipes, no standing orders' },
  { id: 'calm', label: 'Calm', means: 'No shouting or overstating: MUST, NEVER, "no exceptions"' },
  { id: 'focus', label: 'Focus', means: 'One job, few branches, sections in proportion' },
  { id: 'sound', label: 'Sound', means: 'Complete: nothing cut off, missing or contradicted' },
  { id: 'fit', label: 'Fit', means: "Keeps to what Concierge owns, and keeps Concierge's contracts" },
]

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)))
const tok = (t: string) => Math.round(new TextEncoder().encode(t).length / 4)
// the markdown the agent loads (references count a tenth: read on demand, so detail disclosed into one is rewarded)
const loads = (p: string) => /\.md$/i.test(p) && !/(^|\/)(CHANGELOG|README|LICENSE|CONTRIBUTING)[^/]*$/i.test(p)
/** Prose lines of a markdown text: outside frontmatter and code fences. */
function proseOf(text: string): string[] {
  const out: string[] = []
  let code = false,
    front = false
  text.split('\n').forEach((l, i) => {
    if (i === 0 && l.trim() === '---') return void (front = true)
    if (front) return void (l.trim() === '---' && (front = false))
    if (/^\s*(```|~~~)/.test(l)) return void (code = !code)
    if (!code) out.push(l.replace(/`[^`]*`/g, '``'))
  })
  return out
}
const n = (fs: Finding[], rule: string, sev?: Finding['severity']) =>
  fs.filter((f) => f.rule === rule && (!sev || f.severity === sev)).length
const span = (f: Finding) => f.lines[1] - f.lines[0] + 1

const SHOUT = /\b(MUST NOT|MUST|NEVER|ALWAYS|CRITICAL|IMPORTANT|REQUIRED|DO NOT|SHALL)\b/g
const BOLD_RULE = /\*\*(?:never|always|must|do not|don't|important|critical|note)\b[^*]*\*\*/gi
const OVERSTATE =
  /\b(?:no exceptions?|under no circumstances|absolutely|at all costs|without exception|non-negotiable|extremely important|it is (?:vital|essential|crucial))\b/gi
const SOFT_ABS = /\b(?:never|always|every time|everything|nothing)\b/gi
const BRANCH = /\b(?:if|unless|otherwise|depending on|in case|except when|whereas)\b/gi

/** The six axes and the overall score of one skill, from its files and its findings. */
/** What a reference weighs against the SKILL.md: it is read only when a run needs it. */
export const REF_WEIGHT = 0.1
/** The tokens a skill weighs: its SKILL.md, and its references at a tenth (guides copied from elsewhere: nothing). */
export function weightOf(files: { path: string; text: string }[]) {
  const md = withoutCopies(files).filter((f) => loads(f.path))
  const main = md.find((f) => f.path === 'SKILL.md') ?? md[0]
  const mainTok = main ? tok(main.text) : 0
  const refTok = md.filter((f) => f !== main).reduce((s, f) => s + tok(f.text), 0)
  return { md, main, mainTok, refTok, weight: mainTok + refTok * REF_WEIGHT }
}
/** Lean for a weight, before what is said twice: about 500 tokens is plenty for one job. */
export const leanFor = (weight: number) => clamp(weight <= 500 ? 100 : 100 - 20 * Math.log2(weight / 500))

export function scoreSkill(doc: SkillDoc, findings: Finding[]): SkillScore {
  const { md, main, mainTok, refTok, weight } = weightOf(doc.files)
  const prose = md.flatMap((f) => proseOf(f.text))
  const proseText = prose.join('\n')
  const per1k = Math.max(weight, 500) / 1000 // a short skill is not punished for one word

  // Lean: tokens against a guide's size (about 500 is plenty for one job), less what is said twice
  const repeated = findings
    .filter((f) => f.rule === 'dup-within' || f.rule === 'dup-across')
    .reduce((s, f) => s + span(f), 0)
  const lines = md.reduce((s, f) => s + f.text.split('\n').length, 0) || 1
  const share = Math.min(1, repeated / lines)
  const lean = clamp((weight <= 500 ? 100 : 100 - 20 * Math.log2(weight / 500)) - 80 * share)
  const leanWhy =
    `${mainTok} tokens a load${refTok ? ` (${refTok} more in references, read on demand: counted at a tenth)` : ''}` +
    (share >= 0.02 ? `; ${Math.round(share * 100)}% said twice` : '')

  // Room: recipes, rules a model follows anyway, standing orders to re-check or fan out, and long numbered procedures
  const steps = prose.filter((l) => /^\s*\d+[.)]\s/.test(l)).length
  const stepCost = Math.min(30, Math.max(0, steps - 6) * 1.2)
  const roomCost =
    9 * n(findings, 'recipe') +
    5 * n(findings, 'model-default') +
    10 * n(findings, 'standing-verify') +
    12 * n(findings, 'standing-fanout') +
    stepCost
  const room = clamp(100 - roomCost)
  const roomParts = [
    n(findings, 'recipe') && `${n(findings, 'recipe')} recipe${n(findings, 'recipe') > 1 ? 's' : ''}`,
    steps > 6 && `${steps} numbered steps`,
    n(findings, 'model-default') && `${n(findings, 'model-default')} rules a model follows anyway`,
    n(findings, 'standing-verify') + n(findings, 'standing-fanout') &&
      `${n(findings, 'standing-verify') + n(findings, 'standing-fanout')} standing orders`,
  ].filter(Boolean)
  const roomWhy = roomParts.length ? `${roomParts.join(', ')}` : 'Says the goal and leaves the how to the model'

  // Calm: shouted words, bold rules and overstatement per thousand tokens; a lowercase never/always counts a little
  const shout = (proseText.replace(/\*\*[^*]*\*\*/g, '').match(SHOUT) ?? []).length
  const bold = (proseText.match(BOLD_RULE) ?? []).length
  const over = (proseText.match(OVERSTATE) ?? []).length
  const soft = (proseText.match(SOFT_ABS) ?? []).length
  const loud = shout + bold + 2 * over + 0.3 * soft
  const calm = clamp(100 - 9 * (loud / per1k))
  const calmWhy =
    shout + bold + over
      ? `${[shout && `${shout} shouted`, bold && `${bold} bold rules`, over && `${over} overstated`].filter(Boolean).join(', ')} in ${Math.round(weight)} tokens`
      : soft > 4
        ? `${soft} absolutes (never, always)`
        : 'Plain, calm instructions'

  // Focus: one job. Many sections, branches and reference files make it a manual; one section holding most of it is lopsided
  const mainProse = main ? proseOf(main.text) : []
  const heads = mainProse.filter((l) => /^#{1,6}\s/.test(l)).length
  const branches = (mainProse.join('\n').match(BRANCH) ?? []).length
  const refs = md.length - 1
  const complexity = heads + branches / 4 + refs * 1.5 + Math.max(0, steps - 6) / 3
  const sections = sectionSizes(main?.text ?? '')
  const total = sections.reduce((a, b) => a + b, 0) || 1
  const lopsided = sections.length >= 4 && Math.max(...sections) / total > 0.5
  const desc = (main?.text.match(/^description:\s*(.*)$/m)?.[1] ?? '').length
  const focus = clamp(100 - 2.2 * Math.max(0, complexity - 8) - (lopsided ? 10 : 0) - (desc > 600 ? 10 : 0))
  const focusWhy =
    complexity <= 8 && !lopsided
      ? 'One job, in proportion'
      : [
          `${heads} sections`,
          `${branches} branches`,
          refs && `${refs} reference file${refs > 1 ? 's' : ''}`,
          lopsided && 'one section holds most of it',
        ]
          .filter(Boolean)
          .join(', ')

  // Sound: what is cut off, missing, contradicted, or has no frontmatter
  const soundCost =
    18 * n(findings, 'cut-off') +
    12 * n(findings, 'missing-ref') +
    15 * n(findings, 'contradiction') +
    25 * n(findings, 'frontmatter') +
    8 * n(findings, 'diverged-copy') +
    // (the authoring checklist: small each, and capped, so form never outweighs what is broken)
    Math.min(
      24,
      8 * n(findings, 'discovery') +
        5 * n(findings, 'nested-ref') +
        3 * n(findings, 'ref-contents') +
        4 * n(findings, 'dated'),
    )
  const sound = clamp(100 - soundCost)
  const soundWhy = soundCost
    ? SOUND_RULES.filter((r) => n(findings, r))
        .map((r) => `${n(findings, r)} ${SOUND_WORD[r]}`)
        .join(', ')
    : 'Complete and consistent'

  // Fit: what Concierge owns or reads
  const fitCost =
    30 * n(findings, 'concierge-conflict', 'high') +
    12 * n(findings, 'concierge-conflict', 'medium') +
    40 * n(findings, 'contract-removed') +
    Math.min(20, 4 * n(findings, 'contract-restated'))
  const fit = clamp(100 - fitCost)
  const conflicts = n(findings, 'concierge-conflict')
  const fitWhy = fitCost
    ? [
        conflicts && `${conflicts} conflict${conflicts > 1 ? 's' : ''} with Concierge`,
        n(findings, 'contract-removed') && 'drops a contract',
        n(findings, 'contract-restated') && `${n(findings, 'contract-restated')} formats Concierge states itself`,
      ]
        .filter(Boolean)
        .join(', ')
    : 'In step with Concierge'

  const by = (rules: string[]) => rules.filter((r) => findings.some((f) => f.rule === r))
  const axes: Axis[] = [
    { id: 'lean', label: 'Lean', score: lean, why: leanWhy, rules: by(['size', 'dup-within', 'dup-across']) },
    {
      id: 'room',
      label: 'Room',
      score: room,
      why: roomWhy,
      rules: by(['recipe', 'model-default', 'standing-verify', 'standing-fanout']),
    },
    { id: 'calm', label: 'Calm', score: calm, why: calmWhy, rules: by(['emphasis']) },
    { id: 'focus', label: 'Focus', score: focus, why: focusWhy, rules: [] },
    {
      id: 'sound',
      label: 'Sound',
      score: sound,
      why: soundWhy,
      rules: by([...SOUND_RULES]),
    },
    {
      id: 'fit',
      label: 'Fit',
      score: fit,
      why: fitWhy,
      rules: by(['concierge-conflict', 'contract-removed', 'contract-restated']),
    },
  ]
  return { overall: overallOf(axes), axes }
}
const SOUND_RULES = [
  'cut-off',
  'missing-ref',
  'contradiction',
  'frontmatter',
  'diverged-copy',
  'discovery',
  'nested-ref',
  'ref-contents',
  'dated',
] as const
const SOUND_WORD = {
  'cut-off': 'cut off',
  'missing-ref': 'missing references',
  contradiction: 'contradictions',
  frontmatter: 'frontmatter problems',
  'diverged-copy': 'diverged copies',
  discovery: 'name or description gaps',
  'nested-ref': 'references behind a reference',
  'ref-contents': 'long references without contents',
  dated: 'dated instructions',
} as const

/** The mean, pulled toward the weakest axis: one bad axis is a bad skill. */
export const overallOf = (axes: { score: number }[]) => {
  if (!axes.length) return 0
  const mean = axes.reduce((s, a) => s + a.score, 0) / axes.length
  return clamp(0.7 * mean + 0.3 * Math.min(...axes.map((a) => a.score)))
}

/** Lines of prose under each heading of a markdown text (the part before the first heading counts as one). */
function sectionSizes(text: string): number[] {
  const out: number[] = [0]
  for (const l of proseOf(text)) {
    if (/^#{1,6}\s/.test(l)) out.push(0)
    else if (l.trim()) out[out.length - 1]++
  }
  return out.filter((x, i) => x || i > 0)
}

/** The files once the hunks are applied; a hunk on a file the skill does not have yet makes it (a new reference). */
export function filesAfter<F extends { path: string; text: string }>(
  files: F[],
  hunks: Hunk[],
  apply: (text: string, hs: Hunk[]) => string,
): { path: string; text: string }[] {
  const taken = hunks.filter((h) => h.decision !== 'reject' && h.tag !== 'keep')
  const made = [...new Set(taken.map((h) => h.file))].filter((p) => !files.some((f) => f.path === p))
  return [
    ...files.map((f) => {
      const hs = taken.filter((h) => h.file === f.path)
      return hs.length ? { ...f, text: apply(f.text, hs) } : f
    }),
    ...made.map((path) => ({
      path,
      text: apply(
        '',
        taken.filter((h) => h.file === path),
      ).replace(/\n+$/, '\n'),
    })),
  ]
}

/**
 * The score once the hunks taken are applied: the files patched, and the findings whose lines a hunk changed gone
 * (a hunk changes exactly what its finding pointed at). A cheap estimate; the next check scores it for real.
 */
export function scoreAfter(
  doc: SkillDoc,
  findings: Finding[],
  hunks: Hunk[],
  apply: (text: string, hs: Hunk[]) => string,
): SkillScore {
  const taken = hunks.filter((h) => h.decision !== 'reject' && h.tag !== 'keep')
  const files = filesAfter(doc.files, taken, apply)
  const touched = (f: Finding) =>
    taken.some(
      (h) =>
        h.file === f.file &&
        (h.rule === f.rule || h.rule === 'model' || h.rule === 'diverged-copy') &&
        f.lines[0] <= h.start + Math.max(1, h.old.length) - 1 &&
        h.start <= f.lines[1],
    )
  const after = tok(doc.files[0]?.text ?? '') !== tok(files[0]?.text ?? '')
  // a size finding goes once the skill falls under its threshold; the rest stay unless a hunk took them
  const left = findings.filter((f) => !touched(f) && !(f.rule === 'size' && after && tok(files[0]?.text ?? '') < 2500))
  return scoreSkill({ ...doc, files: files as SkillDoc['files'] }, left)
}
