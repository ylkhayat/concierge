// The Analyse pass, made to save what a skill really costs: its runs' logs say where the money goes (skillCost.ts), the
// deep model (the planner's tier of the account: Opus on Claude) reads that with the skill and proposes the few changes
// that save the most, each priced from the runs, with its risk, ranked by saving × confidence. Its budget follows what
// is at stake. The stance: the models are capable; the best change usually deletes text, never adds rules.
import type { CostProfile, Effect, Saving } from './skillCost.ts'
import {
  budgetFor,
  costProfile,
  effectsOf,
  profileText,
  rank,
  runCost,
  savingOf,
  stepsOf,
  totalsOf,
  type RunCost,
  type Totals,
} from './skillCost.ts'
import { tokensOf as tokensOfText, type Finding, type Hunk, type SkillFile } from './skillHealth.ts'
import { GUIDES_NOTE, isGenerated, LIST, withoutCopies } from './skillCopied.ts'
import { AXES, type SkillScore } from './skillScore.ts'

/** The deep tier, by its provider-neutral word: each account turns it into its strongest planning model. */
export const DEEP = 'planner'

export type Lever = {
  id: string
  title: string
  part: string // the profile part it acts on
  why: string
  risk: string // what outcome could suffer
  confidence: number // 0..1, the model's
  script?: string // work a script would do instead (what it runs, what it hands back)
  hunks: string[] // ids of its hunks in the proposal
  saving: Saving
}
export type Analysis = {
  tier: 'deep'
  budgetUsd: number
  costUsd: number
  savingMonthlyUsd: number // all levers, as ranked
  runs: number // runs read
  passes?: number // the model's passes: a second when the first left steps without an edit
}

// --- reading the runs ----------------------------------------------------------------------------------------------

const ENDED = new Set(['done', 'failed', 'cancelled', 'interrupted'])
const TIME = /"(?:timestamp|at)":"([^"]+)"/
const cache = new Map<string, { at: number; value: CostProfile | undefined }>()

/** The runs that used a skill in the last `days` (every one), and the newest few read from their logs. */
export async function profileFor(
  name: string,
  files: SkillFile[],
  days = 30,
  sample = 30,
): Promise<CostProfile | undefined> {
  const key = `${name}|${days}|${files.map((f) => f.text.length).join(',')}`
  const c = cache.get(key)
  if (c && Date.now() - c.at < 10 * 60_000) return c.value
  const [{ runs }, { withSkills }, { sharedLog }, { readLines }] = await Promise.all([
    import('./lifecycle.ts'),
    import('./skills.ts'),
    import('./run/base.ts'),
    import('./perMachine.ts'),
  ])
  const all = (
    await withSkills((await runs(days)).filter((r) => (r.entity === 'job' || r.entity === 'exec') && ENDED.has(r.to)))
  ).filter((r) => r.skills?.includes(name))
  if (!all.length) {
    cache.set(key, { at: Date.now(), value: undefined })
    return undefined
  }
  const main = files.find((f) => /(^|\/)SKILL\.md$/i.test(f.path)) ?? files[0]
  const steps = main ? stepsOf(main.text) : []
  const skillTokens = main ? tokensOfText(main.text) : 0
  const read = all.filter((r) => r.startedAt).slice(0, sample)
  const byLog = new Map<string, typeof read>()
  for (const r of read) {
    const k = r.entity === 'exec' ? `exec:${r.run}` : r.id
    byLog.set(k, [...(byLog.get(k) ?? []), r])
  }
  const costs: RunCost[] = []
  const logs = new Map<string, { l: string; t: string }[]>()
  for (const k of byLog.keys())
    logs.set(
      k,
      (await readLines(sharedLog(k)).catch(() => '')).split('\n').map((l) => ({ l, t: TIME.exec(l)?.[1] ?? '' })),
    )
  // every session's results, from every log read: a ticket's runs continue one session, each run in a log of its own
  const results = new Map<string, { t: string; totals: Totals }[]>()
  for (const lines of logs.values())
    for (const x of lines) {
      if (!x.l.includes('"type":"result"')) continue
      try {
        const m = JSON.parse(x.l)
        if (m.type === 'result' && m.session_id && !m.provider)
          results.set(m.session_id, [...(results.get(m.session_id) ?? []), { t: x.t, totals: totalsOf(m) }])
      } catch {
        /* a cut line */
      }
    }
  for (const [k, rs] of byLog) {
    const timed = logs.get(k)!
    for (const r of rs) {
      const mine = timed.filter((x) => x.t >= r.startedAt! && x.t <= r.at).map((x) => x.l)
      const before = (sid: string) =>
        (results.get(sid) ?? [])
          .filter((x) => x.t < r.startedAt!)
          .sort((a, b) => a.t.localeCompare(b.t))
          .at(-1)?.totals
      costs.push(
        runCost(
          mine,
          { id: `${k}|${r.run}`, at: r.at, to: r.to, costUsd: r.costUsd, before },
          { name, tokens: skillTokens, steps },
        ),
      )
    }
  }
  const co: Record<string, number> = {}
  for (const r of all) for (const s of r.skills ?? []) if (s !== name) co[s] = (co[s] ?? 0) + 1
  const judged = all.filter((r) => r.to !== 'cancelled')
  const value = costProfile(costs, {
    days,
    all: {
      runs: all.length,
      usd: all.reduce((a, r) => a + (r.costUsd ?? 0), 0),
      done: judged.filter((r) => r.to === 'done').length,
      judged: judged.length,
    },
    skillTokens,
    steps,
    coLoaded: co,
    name,
  })
  cache.set(key, { at: Date.now(), value })
  return value
}

// --- the model's part ----------------------------------------------------------------------------------------------

const EDIT = {
  type: 'object',
  properties: {
    file: { type: 'string' },
    start: { type: 'number' },
    end: { type: 'number' },
    tag: { type: 'string', enum: ['cut', 'merge', 'edit', 'keep'] },
    replacement: { type: 'string' },
  },
  required: ['file', 'start', 'end', 'tag', 'replacement'],
}
export const ANALYSE_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    proposals: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          part: { type: 'string' },
          share: { type: 'number' },
          confidence: { type: 'number' },
          why: { type: 'string' },
          risk: { type: 'string' },
          script: { type: 'string' },
          edits: { type: 'array', items: EDIT },
        },
        required: ['title', 'part', 'share', 'confidence', 'why', 'risk', 'edits'],
      },
    },
    // a finding the rules have no edit for: the model's edit for it, or the one line why none fixes it
    fixes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          finding: { type: 'number' },
          edits: { type: 'array', items: EDIT },
          none: { type: 'string' },
        },
        required: ['finding'],
      },
    },
    reach: { type: 'number' }, // the overall score all the edits together reach, the model's estimate
    limit: { type: 'string' }, // one line: what still caps the skill once every edit is in
    // sections the runs rarely use: each moved out of the core, with the condition its pointer names
    splits: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          section: { type: 'string' },
          to: { type: 'string', enum: ['reference', 'skill'] },
          when: { type: 'string' },
        },
        required: ['section', 'to', 'when'],
      },
    },
    // what edits to this text cannot do: a split, dropping what Concierge does, its own cost
    moves: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          axis: { type: 'string', enum: ['lean', 'room', 'calm', 'focus', 'sound', 'fit'] },
          gain: { type: 'number' },
          instruction: { type: 'string' },
        },
        required: ['title', 'axis', 'gain', 'instruction'],
      },
    },
  },
  required: ['summary', 'proposals'],
}
export type Edit = { file: string; start: number; end: number; tag: Hunk['tag']; replacement: string }
export type ModelOut = {
  summary: string
  proposals: {
    title: string
    part: string
    share: number
    confidence: number
    why: string
    risk: string
    script?: string
    edits: Edit[]
  }[]
  fixes?: Fix[]
  reach?: number
  limit?: string
  splits?: Split[]
  moves?: Move[]
}
export type Split = { section: string; to: 'reference' | 'skill'; when: string }
export type Move = { title: string; axis: string; gain: number; instruction: string }
/** A finding's edit, by its number in the prompt (#1…), or why none fixes it. */
export type Fix = { finding: number; edits?: Edit[]; none?: string }

export const ANALYSE_SYSTEM = `You make an agent skill as good and cheap as it can get, in one pass, without hurting what its runs achieve. Models are capable: a skill is a short guide, not a rule book.
Reason over the runs first: the sections they used and never touched, where the money went, where the owner stepped in. Making the agent read every file, rerun the suite or print long output costs far more than words.
Write the complete plan, not a sample: every open finding and weak score gets its edit. The best change deletes: rules a model follows anyway, recipes, MUST/NEVER, double-checks, what Concierge does. Delete it; never swap it for a more elaborate instruction. Never add rules, checklists, guards or steps (except a contract Concierge reads, or a gotcha the runs show).
Detail few runs need goes to a new references/<name>.md (an edit of that file, start 1, end 0, replacement its text), leaving one SKILL.md line whose wording says when to read it. List those sections in splits (to: reference, or skill for a job of its own; when: that condition).
Name capabilities, not one provider's tools. Commands every run repeats may become a script (script: what it runs, the line it returns).
Each proposal: part (cost part id), share (of it removed, 0-1, honest), confidence (0-1), risk, edits as 1-based inclusive line ranges tagged cut, merge (copy to pointer), edit (shorter) or keep; replacement is the new text. Keep every contract "the skill must keep". One proposal per change, no edit twice.
fixes: for each finding marked "needs an edit", its smallest edit; none: one line when no edit fixes it. A file that is not markdown is a script the skill runs, shown because a finding is in it: edit it only in fixes, the fewest lines that settle the finding, and keep what it prints and returns. The findings behind the weakest score come first: a plan that leaves them open raises nothing. Never take away what stops a script when something is wrong (an exit, a raise), and never cut a fenced example unless you move it whole to a reference: such edits are dropped.
reach: the overall (0-100) your edits reach. limit: one line on what caps it then. moves: up to three things edits cannot do (a split into skills, a job Concierge owns, a cost not the skill's), each with axis, honest gain, instruction. Never invent facts.`

export function analysePrompt(
  sk: { name: string; label: string; tokens: number; guides?: boolean }, // guides: some of it is copied from elsewhere, not shown
  files: SkillFile[],
  profile: CostProfile | undefined,
  contracts: string,
  findings: string,
  balance = '',
  left = '', // a second pass: what the first left without an edit
  wish = '', // the owner's own words, from the chat box: only this is done
) {
  const numbered = files
    .map(
      (f) =>
        `=== ${f.path}\n${f.text
          .split('\n')
          .map((l, i) => `${i + 1}| ${l}`)
          .join('\n')}`,
    )
    .join('\n\n')
    .slice(0, 150_000)
  return `The skill "${sk.name}" (${sk.label}, about ${sk.tokens} tokens in its SKILL.md):\n\n${numbered}\n\n${sk.guides ? `${GUIDES_NOTE}\n\n` : ''}Where its runs' cost goes:\n${profile ? profileText(profile) : '(no run used it yet: only its text can be judged; part is "skill")'}\n\nThe formats Concierge reads from a run:\n${contracts}\n\nWhat the rules found:\n${findings || '(nothing)'}\n\n${balance ? `${balance}\n\n` : ''}${left ? `${left}\n\n` : ''}${wish ? `This time the owner asks for one thing. Do it, whole, and nothing else: no other proposals, no fixes, splits or moves.\n<request>\n${wish.replace(/[<>]/g, '')}\n</request>` : 'Propose the changes.'}`
}

/** A file of a skill that is not its text (a script) is read whole by the analysis up to this size; larger, it is left out. */
export const SCRIPT_MAX = 40_000
/**
 * The files the analysis reads and may edit: the skill's text (its markdown), and every other file a finding is in.
 * A finding in a script the analysis never saw could get no edit, so the axis it holds down (Fit, mostly) stayed where
 * it was on every pass, and the plan was left with edits to the words that raise nothing.
 */
export function analysisFiles<F extends { path: string; text: string }>(
  read: F[],
  findings: Pick<Finding, 'file'>[],
): F[] {
  if (isGenerated(read)) return []
  const named = new Set(findings.map((f) => f.file))
  return withoutCopies(read).filter(
    (f) =>
      f.path === LIST || // (which guides a skill copies is its own to change)
      /\.md$/i.test(f.path) ||
      // (a file with a NUL is not text; one too long to read whole is left to the owner)
      (named.has(f.path) && f.text.length <= SCRIPT_MAX && !f.text.includes('\0')),
  )
}

// what stops a script when something is wrong: taken out, the script carries on with the wrong thing
const STOPS =
  /\b(exit\s+[1-9]\d*|return\s+[1-9]\d*|set\s+-[a-z]*e|raise\b|throw\b|sys\.exit\(|process\.exit\(|die\b|abort\b)/g
const stops = (lines: string[]) => lines.join('\n').match(STOPS)?.length ?? 0
const EXAMPLE_MIN = 4 // lines of a fenced block: under it a cut is a trim, not an example lost
/**
 * What an edit may not take away, whatever it saves (the authoring guide: a script handles its errors and keeps its
 * checks; an example the output depends on stays). An edit that weakens a script's stop (an `exit 1` turned into a
 * message), or cuts a fenced example without moving it to another file of the same change, is kept as it is: tagged
 * `keep` with why, so the page shows it was held back. Pure.
 */
export function holdBack(hunks: Hunk[], files: SkillFile[]): Hunk[] {
  const keep = (h: Hunk, why: string): Hunk => ({ ...h, tag: 'keep', new: h.old, why })
  const moved = (line: string, but: Hunk) =>
    hunks.some(
      (x) => x !== but && x.tag !== 'keep' && x.file !== but.file && x.new.some((l) => l.trim() === line.trim()),
    )
  return hunks.map((h) => {
    if (h.tag === 'keep' || !h.old.length) return h
    if (!/\.md$/i.test(h.file))
      return stops(h.new) < stops(h.old) ? keep(h, 'Keeps the script stopping when something is wrong') : h
    const text = files.find((f) => f.path === h.file)?.text
    if (!text) return h
    // the lines of the edit that sit inside a fenced block (the fences themselves are not the example)
    const code = new Set(
      linesOfCode(text)
        .filter((n) => n >= h.start && n < h.start + h.old.length)
        .map((n) => text.split('\n')[n - 1]?.trim())
        .filter((l) => l && !/^(```|~~~)/.test(l)),
    )
    if (code.size < EXAMPLE_MIN) return h
    const left = [...code].filter((l) => h.new.some((x) => x.trim() === l) || moved(l!, h)).length
    return left * 2 < code.size ? keep(h, 'Keeps the example: output is shaped by seeing one') : h
  })
}
/** The 1-based numbers of the lines inside fenced code blocks. */
function linesOfCode(text: string): number[] {
  const out: number[] = []
  let code = false
  text.split('\n').forEach((t, i) => {
    const fence = /^\s*(```|~~~)/.test(t)
    if (fence) code = !code
    else if (code) out.push(i + 1)
  })
  return out
}

/** The skill's scores, weakest first, for the model to aim at: the axes under 70 with their reasons. */
export function balanceOf(score: SkillScore | undefined, findings: Finding[]) {
  const weak = [...(score?.axes ?? [])].filter((a) => a.score < 70).sort((a, b) => a.score - b.score)
  if (!weak.length) return ''
  const lines = weak.map(
    (a) =>
      `- ${a.label} ${a.score}/100 (${AXES.find((x) => x.id === a.id)?.means}): ${a.why}${
        a.rules.length
          ? `; behind it: ${findings
              .filter((f) => a.rules.includes(f.rule))
              .map((f) => `${f.rule} ${f.file}:${f.lines[0]}`)
              .join(', ')}`
          : ''
      }`,
  )
  return `Its weakest scores, to raise first:\n${lines.join('\n')}`
}

/** The findings for the prompt, numbered (#1…), each without an edit of the rules' marked as needing one. */
export const findingsText = (findings: Finding[]) =>
  findings
    .map(
      (f, i) =>
        `#${i + 1} ${f.rule} ${f.file}:${f.lines.join('-')}: ${f.why}${f.hunks?.length ? '' : ' (needs an edit)'}`,
    )
    .join('\n')

const NEW_REF = /^references\/[\w.-]+\.md$/
/** The model's edits as hunks of the files given; an edit outside a file is dropped. `prefix`: their ids' (fixes: fix:<n>). */
export function hunksOf(edits: Edit[], files: SkillFile[], why: string, prefix = 'model'): Hunk[] {
  const out: Hunk[] = []
  for (const e of edits ?? []) {
    const f = files.find((x) => x.path === e.file)
    // a new reference: its whole text, read on demand
    if (!f && NEW_REF.test(e.file) && e.replacement?.trim()) {
      out.push({
        id: `${prefix}:${e.file}:${e.start}`,
        file: e.file,
        start: 1,
        old: [],
        new: e.replacement.replace(/\n$/, '').split('\n'),
        tag: 'edit',
        rule: 'model',
        why,
      })
      continue
    }
    const lines = f?.text.split('\n')
    if (!f || !lines || e.start < 1 || e.end < e.start || e.end > lines.length) continue
    const old = lines.slice(e.start - 1, e.end)
    out.push({
      id: `${prefix}:${e.file}:${e.start}`,
      file: e.file,
      start: e.start,
      old,
      new: e.tag === 'cut' ? [] : e.tag === 'keep' ? old : e.replacement.replace(/\n$/, '').split('\n'),
      tag: e.tag,
      rule: 'model',
      why,
    })
  }
  return out
}

/**
 * The levers, priced from the profile once the hunks are guarded (a hunk turned into keep saves nothing), ranked by
 * saving × confidence. `hunks`: the proposal's hunks after the guard.
 */
export function leversOf(out: ModelOut, hunks: Hunk[], files: SkillFile[], profile: CostProfile | undefined): Lever[] {
  const main = (files.find((f) => /(^|\/)SKILL\.md$/i.test(f.path)) ?? files[0])?.path
  const byId = new Map(hunks.map((h) => [h.id, h]))
  const flat = profile ?? emptyProfile(files)
  const levers = (out.proposals ?? []).map((p, i) => {
    const ids = (p.edits ?? []).map((e) => `model:${e.file}:${e.start}`).filter((id) => byId.has(id))
    const live = ids.map((id) => byId.get(id)!).filter((h) => h.tag !== 'keep')
    const cut = live
      .filter((h) => h.file === main)
      .reduce((a, h) => a + tokensOfText(h.old.join('\n')) - tokensOfText(h.new.join('\n')), 0)
    const confidence = Math.min(1, Math.max(0, Number(p.confidence) || 0.5))
    return {
      id: `lever:${i + 1}`,
      title: p.title,
      part: p.part,
      why: p.why,
      risk: p.risk,
      confidence,
      ...(p.script && { script: p.script }),
      hunks: ids,
      // what it changes in the agent's behaviour counts only when something changes: an edit that applies, or a script
      saving: savingOf(
        flat,
        cut,
        p.part === 'skill' || !(live.length || p.script) ? undefined : { id: p.part, share: p.share },
      ),
    }
  })
  return rank(levers)
}
const emptyProfile = (files: SkillFile[]): CostProfile => ({
  runs: 0,
  measured: 0,
  days: 30,
  perMonth: { runs: 0, usd: 0 },
  perRun: { usd: 0, read: 0, tokens: 0, calls: 0, rounds: 0 },
  finished: 1,
  skillTokens: tokensOfText(files[0]?.text ?? ''),
  skillUsdPerToken: 0,
  parts: [],
  signals: [],
  coLoaded: [],
})

/**
 * The model's passes over a skill: the profile, the deep model's plan, its hunks. One pass aims at the whole plan; when
 * `left` says it left steps without an edit (or far below what its edits could reach), one more pass on just those,
 * within what the budget has left. `ask` is the gateway's call (ask.ts haiku), passed in so a test can stand in for it.
 */
export async function analyseSkill(
  sk: { name: string; label: string; tokens: number; guides?: boolean },
  files: SkillFile[],
  contracts: string,
  findings: string,
  ask: (
    prompt: string,
    schema: object,
    system: string,
    budget: number,
    model: string,
  ) => Promise<{ out: ModelOut; costUsd: number }>,
  profile?: CostProfile,
  balance = '',
  left?: (out: ModelOut, hunks: Hunk[]) => string, // what the plan leaves without an edit, said for the model ('' none)
  wish = '', // the owner's request: one pass that does only that
) {
  const p = profile ?? (await profileFor(sk.name, files).catch(() => undefined))
  const budgetUsd = Number(process.env.CONCIERGE_SKILL_ANALYSE_BUDGET) || budgetFor(p?.perMonth.usd ?? 0)
  const hunksIn = (o: ModelOut) => (o.proposals ?? []).flatMap((x) => hunksOf(x.edits, files, `${x.title}: ${x.why}`))
  const first = await ask(
    analysePrompt(sk, files, p, contracts, findings, balance, '', wish),
    ANALYSE_SCHEMA,
    ANALYSE_SYSTEM,
    budgetUsd,
    DEEP,
  )
  let out = first.out,
    costUsd = first.costUsd,
    passes = 1
  const rest = wish ? '' : (left?.(out, hunksIn(out)) ?? '')
  const more = budgetUsd - costUsd
  // a second pass only on what is left, and only when the budget still has a fair part of itself
  if (rest && more >= budgetUsd * 0.2) {
    const second = await ask(
      analysePrompt(sk, files, p, contracts, findings, balance, rest),
      ANALYSE_SCHEMA,
      ANALYSE_SYSTEM,
      more,
      DEEP,
    ).catch(() => undefined)
    if (second) {
      out = mergeOut(out, second.out)
      costUsd += second.costUsd
      passes = 2
    }
  }
  const hunks = dedupe(hunksIn(out))
  return { out, hunks, profile: p, budgetUsd, costUsd, passes }
}

/** The second pass's answer joined to the first's: its proposals and fixes added, its reach and moves when it has them. */
export function mergeOut(a: ModelOut, b: ModelOut): ModelOut {
  const fixed = new Set((a.fixes ?? []).filter((f) => f.edits?.length).map((f) => f.finding))
  return {
    ...a,
    proposals: [...(a.proposals ?? []), ...(b.proposals ?? [])],
    fixes: [
      ...(a.fixes ?? []).filter((f) => f.edits?.length || !(b.fixes ?? []).some((x) => x.finding === f.finding)),
      ...(b.fixes ?? []).filter((f) => !fixed.has(f.finding)),
    ],
    reach: Math.max(a.reach ?? 0, b.reach ?? 0) || undefined,
    limit: b.limit || a.limit,
    splits: [
      ...(a.splits ?? []),
      ...(b.splits ?? []).filter((x) => !(a.splits ?? []).some((y) => y.section === x.section)),
    ],
    moves: a.moves?.length ? a.moves : b.moves,
  }
}
/** One hunk per id, and one new file per path (a second would never apply). */
export const dedupe = (hs: Hunk[]) => {
  const seen = new Set<string>()
  return hs.filter((h) => {
    const k = h.old.length ? h.id : `new:${h.file}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/** What a pass left: the findings that need an edit and got neither one nor a why, and how far below its reach it is. */
export function leftOf(out: ModelOut, need: number[], projected?: number) {
  const done = new Set((out.fixes ?? []).filter((f) => f.edits?.length || f.none?.trim()).map((f) => f.finding))
  const open = need.filter((n) => !done.has(n))
  const short = out.reach && projected !== undefined && out.reach - projected >= 10
  return [
    open.length &&
      `The first pass left these findings without an edit or a why: ${open.map((n) => `#${n}`).join(', ')}. Give each its edit in fixes, or the one line why none fixes it.`,
    short &&
      `The first pass's edits project ${projected} overall, below the ${out.reach} it aimed at: write the edits still missing for its weakest axes.`,
  ]
    .filter(Boolean)
    .join('\n')
}

export const analysisOf = (
  levers: Lever[],
  r: { budgetUsd: number; costUsd: number; profile?: CostProfile; passes?: number },
): Analysis => ({
  ...(r.passes && r.passes > 1 && { passes: r.passes }),
  tier: 'deep',
  budgetUsd: r.budgetUsd,
  costUsd: r.costUsd,
  savingMonthlyUsd: levers.reduce((a, l) => a + l.saving.monthlyUsd, 0),
  runs: r.profile?.measured ?? 0,
})

/** The summary the proposal shows: the model's, then the top levers with their saving. */
export function summaryOf(out: ModelOut, levers: Lever[], a: Analysis) {
  const top = levers
    .slice(0, 3)
    .map((l) => `${l.title} (~$${l.saving.monthlyUsd.toFixed(0)}/month, ${l.saving.basis})`)
    .join('; ')
  return `${out.summary}${top ? `\n\nBiggest levers: ${top}.` : ''} Expected ~$${a.savingMonthlyUsd.toFixed(0)}/month for $${a.costUsd.toFixed(2)} of analysis.`
}

// --- after a change lands ----------------------------------------------------------------------------------------

/** Each version of a skill against the one before, from the runs that used it (90 days). */
export async function measuredEffects(
  name: string,
  versions: { n: number; at: string; from: string }[],
): Promise<Effect[]> {
  if (versions.length < 2) return []
  const [{ runs }, { withSkills }] = await Promise.all([import('./lifecycle.ts'), import('./skills.ts')])
  const list = (
    await withSkills((await runs(90)).filter((r) => (r.entity === 'job' || r.entity === 'exec') && ENDED.has(r.to)))
  )
    .filter((r) => r.skills?.includes(name))
    .map((r) => ({ at: r.at, to: r.to, costUsd: r.costUsd ?? 0, turns: r.turns }))
  return effectsOf(versions, list)
}
