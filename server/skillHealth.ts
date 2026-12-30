// Skill health: generic rules over a skill's files (SKILL.md and what it ships), for any skill source, ours or not.
// Each finding names its rule, the lines, why it costs, and the edit; where the edit is mechanical it comes as hunks a
// proposal can apply. Pure: the files come in, findings and hunks go out (skillHealthRun.ts reads and stores).
import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { CONTRACTS, contractsIn, type Contract } from './skillContracts.ts'
import { MARK_TEXT } from './agentName.ts'
import { GENERATED_WHY, isGenerated, LIST, withoutCopies } from './skillCopied.ts'

export type SkillFile = { path: string; text: string } // path inside the skill's folder; SKILL.md first
// rel: its folder in the place, when not its name; file: a command (one file, commands/<name>.md), its file in that folder
export type SkillDoc = { name: string; source: string; files: SkillFile[]; rel?: string; file?: string }
export type Severity = 'high' | 'medium' | 'low'
export type Tag = 'cut' | 'merge' | 'edit' | 'keep'
/** One edit: lines `start`.. of `file` (1-based, as the base has them) that read `old` become `new`. */
export type Hunk = {
  id: string
  file: string
  start: number
  old: string[]
  new: string[]
  tag: Tag
  rule: string
  why: string
  decision?: 'accept' | 'reject'
}
export type Finding = {
  rule: string
  severity: Severity
  file: string
  lines: [number, number]
  why: string // why it costs
  edit: string // the suggested edit, in words
  other?: string // the other skill (a duplicate, a contradiction, a diverged copy)
  hunks?: Hunk[]
}
export type Ctx = { all: SkillDoc[]; installed: Set<string>; contracts?: Contract[] }

export const RULES: { id: string; label: string; severity: Severity; why: string }[] = [
  {
    id: 'concierge-conflict',
    label: 'Fights Concierge',
    severity: 'high',
    why: 'Tells the agent to do what Concierge owns or refuses: its own worktrees, a merge, a forced or ungated push, posting.',
  },
  {
    id: 'contract-removed',
    label: 'Drops a contract',
    severity: 'high',
    why: 'Removes a line Concierge still reads from the run; a page stops working.',
  },
  {
    id: 'dup-within',
    label: 'Repeated passage',
    severity: 'medium',
    why: 'The same lines twice: every run pays for both.',
  },
  {
    id: 'dup-across',
    label: 'Copied from another skill',
    severity: 'medium',
    why: 'The same passage in several skills: it costs tokens in each, and the copies drift apart.',
  },
  {
    id: 'missing-ref',
    label: 'Missing reference',
    severity: 'medium',
    why: 'Names a skill or file that is not there: the agent looks for it and guesses.',
  },
  {
    id: 'contradiction',
    label: 'Contradicts a skill',
    severity: 'medium',
    why: 'Two skills say opposite things; the agent picks one at random.',
  },
  {
    id: 'standing-verify',
    label: 'Standing "double-check"',
    severity: 'medium',
    why: 'Current models already re-check; a standing order adds turns, not quality. A runnable pass/fail check does.',
  },
  {
    id: 'standing-fanout',
    label: 'Standing fan-out',
    severity: 'medium',
    why: 'Subagents cost about 15x the tokens and lose shared context; delegate only large, independent work.',
  },
  {
    id: 'cut-off',
    label: 'Cut off',
    severity: 'medium',
    why: 'A section ends mid-thought: the agent fills the gap itself.',
  },
  {
    id: 'emphasis',
    label: 'Shouting',
    severity: 'low',
    why: 'MUST, NEVER and bold rules make the model over-apply them; a rule that can never bend belongs in a hook.',
  },
  {
    id: 'model-default',
    label: 'Says what a model does anyway',
    severity: 'low',
    why: 'Rules the model follows without being told cost tokens on every run.',
  },
  {
    id: 'recipe',
    label: 'Step recipe',
    severity: 'low',
    why: 'Long step-by-step recipes box the model in; keep exact text only where a mistake is costly.',
  },
  {
    id: 'contract-restated',
    label: 'Restates a Concierge format',
    severity: 'low',
    why: 'Concierge states this format in its own prompt; the copy here can go.',
  },
  { id: 'size', label: 'Large', severity: 'low', why: 'Loaded on every run that uses it.' },
  {
    id: 'frontmatter',
    label: 'Frontmatter',
    severity: 'medium',
    why: 'Without a name and a short description the agent cannot tell when to load it.',
  },
  // (the four below are the published authoring guide's own checklist, and what the open skill linters all test)
  {
    id: 'discovery',
    label: 'Hard to pick',
    severity: 'low',
    why: 'An agent picks a skill by its name and description alone: they must say what it does and when to use it.',
  },
  {
    id: 'nested-ref',
    label: 'Reference behind a reference',
    severity: 'low',
    why: 'A file reached only through another reference is often read in part: every reference is named in SKILL.md.',
  },
  {
    id: 'ref-contents',
    label: 'Long reference without contents',
    severity: 'low',
    why: 'An agent may read only the top of a long file: a list of its sections there shows what the rest holds.',
  },
  {
    id: 'dated',
    label: 'Goes out of date',
    severity: 'low',
    why: 'An instruction tied to a date turns wrong by itself; say the current way, and keep the old one apart.',
  },
  {
    id: 'provider-specific',
    label: 'Assumes one agent',
    severity: 'low',
    why: 'Names one agent tool as if it were the only one; the same skill runs on Claude Code, Codex, Copilot and others.',
  },
  {
    id: 'diverged-copy',
    label: 'Diverged copies',
    severity: 'medium',
    why: 'The same skill in several places with different text: which one runs depends on the machine.',
  },
]
const SEV: Record<string, Severity> = Object.fromEntries(RULES.map((r) => [r.id, r.severity]))
const WHY: Record<string, string> = Object.fromEntries(RULES.map((r) => [r.id, r.why]))

export const tokensOf = (text: string) => Math.round(Buffer.byteLength(text) / 4)
/**
 * Tokens a load: THE one measure of what a skill costs, everywhere (the list, the Overview, a skill's Usage and Health,
 * a change's "with the change"): the tokens of the file a run loads, its SKILL.md (a command: its one file), with the
 * edits `hunks` applied when given. Its references are read on demand and are not counted.
 */
export function loadTokens(files: { path: string; text: string }[], hunks?: { file: string }[]): number {
  const md = files.filter((f) => /\.md$/i.test(f.path))
  const main =
    md.find((f) => /(^|\/)SKILL\.md$/i.test(f.path)) ??
    (md.length === 1 ? md[0] : md.find((f) => !f.path.includes('/')))
  if (!main) return 0
  return tokensOf(hunks ? applyHunks(main.text, hunks.filter((h) => h.file === main.path) as Hunk[]).text : main.text)
}
export const hashOf = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 12)
const hid = (file: string, start: number, rule: string, n = 0) => `${rule}:${file}:${start}${n ? `.${n}` : ''}`

// --- reading a file ----------------------------------------------------------------------------------------------

type Line = { n: number; text: string; code: boolean }
/** Its lines, each marked when it sits in a fenced code block (the fence lines too); frontmatter is not prose either. */
export function linesOf(text: string): Line[] {
  const out: Line[] = []
  let code = false,
    front = false
  text.split('\n').forEach((t, i) => {
    if (i === 0 && t.trim() === '---') front = true
    else if (front && t.trim() === '---') {
      front = false
      out.push({ n: i + 1, text: t, code: true })
      return
    }
    const fence = /^\s*(```|~~~)/.test(t)
    if (fence) code = !code
    out.push({ n: i + 1, text: t, code: code || fence || front })
  })
  return out
}
const prose = (t: string) => t.replace(/`[^`]*`/g, '``') // inline code is not prose
// the markdown the agent reads: a changelog, a readme or a licence ships with a skill but is never loaded
const isMd = (f: SkillFile) =>
  /\.md$/i.test(f.path) && !/(^|\/)(CHANGELOG|README|LICENSE|CONTRIBUTING)[^/]*$/i.test(f.path)
const negated = (before: string) =>
  /\b(never|don't|do not|not|no|without|nor|instead of|rather than|refuse[sd]?|forbid\w*|avoid)\b[^.;:]*$/i.test(before)
const sentenceBefore = (t: string, at: number) =>
  t
    .slice(0, at)
    .split(/[.;!?](?:\s|$)/)
    .pop() ?? ''

// --- the rules ---------------------------------------------------------------------------------------------------

const CAPS = /\b(MUST NOT|MUST|NEVER|ALWAYS|CRITICAL|IMPORTANT|REQUIRED|DO NOT|SHALL NOT|SHALL)\b/g
// a rating label in a table or a "Impact: CRITICAL" line is data, not an instruction
const LABEL = /^\s*\||\b(?:impact|severity|priority|level|risk)\s*:/i
const shouted = (l: Line) =>
  !l.code && !LABEL.test(l.text)
    ? (prose(l.text)
        .replace(/\*\*[^*]*\*\*/g, '')
        .match(CAPS) ?? [])
    : []
function emphasis(f: SkillFile, ls: Line[]): Finding[] {
  const hits = ls.filter((l) => shouted(l).length)
  if (hits.length < 3) return []
  const count = hits.reduce((n, l) => n + shouted(l).length, 0)
  return [
    {
      rule: 'emphasis',
      severity: count >= 12 ? 'medium' : 'low',
      file: f.path,
      lines: [hits[0].n, hits[hits.length - 1].n],
      why: `${count} shouted rules (MUST, NEVER, CRITICAL).`,
      edit: 'Write them in plain case and say why; move a rule that can never bend into a hook or a deny rule.',
    },
  ]
}

const VERIFY =
  /\b(double[- ]check|triple[- ]check|re-?check (?:your|the|all|every) (?:work|answer|output|changes|findings)|verify (?:your|all) (?:own )?(?:work|answers?|output|changes|findings)|review your own (?:work|output|changes)|check your work)\b/i
/** A sentence that is the whole of its line (or bullet) can be cut as it stands. */
function cutSentence(f: SkillFile, l: Line, re: RegExp, rule: string, why: string): Hunk | undefined {
  const m = /^(\s*(?:[-*]|\d+\.)\s+|\s*)(.*)$/.exec(l.text)!
  const sentences = m[2].split(/(?<=[.!?])\s+/)
  const i = sentences.findIndex((s) => re.test(s))
  if (i < 0) return
  if (sentences.length === 1) {
    if (!/[.!?:)]$/.test(m[2].trim())) return // runs on into the next line
    return { id: hid(f.path, l.n, rule), file: f.path, start: l.n, old: [l.text], new: [], tag: 'cut', rule, why }
  }
  if (!/[.!?]$/.test(sentences[i])) return
  const rest = sentences.filter((_, j) => j !== i).join(' ')
  return {
    id: hid(f.path, l.n, rule),
    file: f.path,
    start: l.n,
    old: [l.text],
    new: [m[1] + rest],
    tag: 'cut',
    rule,
    why,
  }
}
function standingVerify(f: SkillFile, ls: Line[]): Finding[] {
  return ls
    .filter(
      (l) =>
        !l.code && VERIFY.test(prose(l.text)) && !negated(sentenceBefore(prose(l.text), prose(l.text).search(VERIFY))),
    )
    .map((l) => {
      const h = cutSentence(f, l, VERIFY, 'standing-verify', 'A standing re-check order')
      return {
        rule: 'standing-verify',
        severity: SEV['standing-verify'],
        file: f.path,
        lines: [l.n, l.n] as [number, number],
        why: WHY['standing-verify'],
        edit: 'Cut the order; where a check matters, name the command that passes or fails.',
        ...(h && { hunks: [h] }),
      }
    })
}

const FANOUT = [
  /\b(?:spawn|launch|start|dispatch|fire off|run)\s+(?:up to\s+)?(?:\d+|two|three|four|five|six|eight|ten|several|many|parallel|multiple)\s+(?:\w+\s+)?(?:agents|subagents|sub-agents|helpers|workers|streams)\b/i,
  /\bone (?:agent|subagent|sub-agent|helper|checker|worker) (?:per|for each|for every)\b/i,
  /\bfan(?:s|ning)? out\b|\bfan-out (?:to|across|into)\b/i,
]
function standingFanout(f: SkillFile, ls: Line[]): Finding[] {
  return ls
    .filter((l) => !l.code && FANOUT.some((re) => re.test(prose(l.text))))
    .filter((l) => {
      const p = prose(l.text),
        at = Math.min(...FANOUT.map((re) => p.search(re)).filter((x) => x >= 0))
      return !negated(sentenceBefore(p, at)) && !/\b(?:when|if|only|may|can)\b[^.]*$/i.test(sentenceBefore(p, at))
    })
    .reduce<Finding[]>((out, l) => {
      // one finding per file: its first and last such line, each named
      const f0 = out[0]
      if (f0) {
        f0.lines[1] = l.n
        f0.why = f0.why.replace(/^Lines? [\d, ]+/, (x) => `Lines ${x.replace(/^Lines? /, '')}, ${l.n}`)
        return out
      }
      out.push({
        rule: 'standing-fanout',
        severity: SEV['standing-fanout'],
        file: f.path,
        lines: [l.n, l.n],
        why: `Line ${l.n}: a standing order to fan out.`,
        edit: 'Write it as a permission: "split the work across helpers when the parts are large and independent".',
      })
      return out
    }, [])
}

const DEFAULTS = [
  /\bwrite clean(?:,? readable)? code\b/i,
  /\bfollow (?:the )?best practices\b/i,
  /\bthink (?:step by step|carefully|hard)\b/i,
  /\btake your time\b/i,
  /\buse (?:meaningful|descriptive|clear) (?:variable |function )?names\b/i,
  /\bhandle (?:all )?(?:errors|edge cases|exceptions) (?:properly|gracefully|correctly)\b/i,
  /\boff-by-one\b/i,
  /\bdon't hallucinate\b|\bdo not hallucinate\b/i,
  /\bbe (?:thorough|careful|precise|concise)\b/i,
  /\byou are an? (?:expert|senior|world-class)\b/i,
  /\bread the (?:code|file|files) (?:first|before (?:editing|changing|you edit))\b/i,
  /\bmake sure (?:the|your) code (?:compiles|works|runs)\b/i,
]
function modelDefault(f: SkillFile, ls: Line[]): Finding[] {
  return ls
    .filter((l) => !l.code && DEFAULTS.some((re) => re.test(prose(l.text))))
    .map((l) => {
      const re = DEFAULTS.find((r) => r.test(prose(l.text)))!
      const h = l.text.length <= 160 ? cutSentence(f, l, re, 'model-default', 'The model does this unasked') : undefined
      return {
        rule: 'model-default',
        severity: SEV['model-default'],
        file: f.path,
        lines: [l.n, l.n] as [number, number],
        why: WHY['model-default'],
        edit: 'Cut it, unless it names something specific to this work the model would not know.',
        ...(h && { hunks: [h] }),
      }
    })
}

const GENERIC_CMD = /^\s*(?:\$\s*)?(?:git|gh|cd|mkdir|cp|mv|rm|npm|pnpm|yarn|npx|ls|cat|echo)\b/
function recipe(f: SkillFile, ls: Line[]): Finding[] {
  const out: Finding[] = []
  // a fenced shell block of generic commands
  for (let i = 0; i < ls.length; i++) {
    if (!/^\s*```(?:bash|sh|shell|zsh)?\s*$/.test(ls[i].text)) continue
    let j = i + 1
    while (j < ls.length && !/^\s*```/.test(ls[j].text)) j++
    const cmds = ls.slice(i + 1, j).filter((l) => GENERIC_CMD.test(l.text))
    if (cmds.length >= 5)
      out.push({
        rule: 'recipe',
        severity: 'low',
        file: f.path,
        lines: [ls[i].n, ls[Math.min(j, ls.length - 1)].n],
        why: `${cmds.length} generic commands spelled out.`,
        edit: 'Say the outcome and the one command where a mistake is costly; the model writes the rest.',
      })
    i = j
  }
  // a long numbered procedure
  let run: Line[] = []
  const flush = () => {
    if (run.length >= 9)
      out.push({
        rule: 'recipe',
        severity: 'low',
        file: f.path,
        lines: [run[0].n, run[run.length - 1].n],
        why: `${run.length} numbered steps.`,
        edit: 'Keep the goal, the order that matters and the gotchas; drop steps the model takes anyway.',
      })
    run = []
  }
  for (const l of ls) {
    if (!l.code && /^\s*\d+[.)]\s/.test(l.text)) run.push(l)
    else if (l.text.trim() && !/^\s{2,}/.test(l.text)) flush()
  }
  flush()
  return out
}

const norm = (t: string) =>
  t
    .replace(/^\s*(?:[-*>]|\d+[.)])\s+/, '')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
function dupWithin(f: SkillFile, ls: Line[]): Finding[] {
  const out: Finding[] = []
  const first = new Map<string, number>() // its first index
  const covered = new Set<number>()
  for (let i = 0; i < ls.length; i++) {
    const k = ls[i].code ? '' : norm(ls[i].text) // code examples repeat on purpose (bad, then good)
    if (k.length < 30 || covered.has(i)) {
      if (!first.has(k) && k.length >= 30) first.set(k, i)
      continue
    }
    const j = first.get(k)
    if (j === undefined) {
      first.set(k, i)
      continue
    }
    // grow the copy as long as the lines go on matching (blank lines and short ones inside count)
    let len = 1
    while (i + len < ls.length && j + len < i && !ls[i + len].code && norm(ls[i + len].text) === norm(ls[j + len].text))
      len++
    const chars = ls.slice(i, i + len).reduce((n, l) => n + norm(l.text).length, 0)
    if (chars < 60) continue
    for (let x = i; x < i + len; x++) covered.add(x)
    const old = ls.slice(i, i + len).map((l) => l.text)
    out.push({
      rule: 'dup-within',
      severity: SEV['dup-within'],
      file: f.path,
      lines: [ls[i].n, ls[i + len - 1].n],
      why: `Lines ${ls[i].n}-${ls[i + len - 1].n} repeat lines ${ls[j].n}-${ls[j + len - 1].n}.`,
      edit: 'Delete the second copy.',
      hunks: [
        {
          id: hid(f.path, ls[i].n, 'dup-within'),
          file: f.path,
          start: ls[i].n,
          old,
          new: [],
          tag: 'cut',
          rule: 'dup-within',
          why: `Repeats lines ${ls[j].n}-${ls[j + len - 1].n}`,
        },
      ],
    })
    i += len - 1
  }
  return out
}

// passages copied across skills: 10-word shingles of each paragraph
const WORDS = 10
const shingles = (t: string) => {
  const w = norm(t)
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  const out: string[] = []
  for (let i = 0; i + WORDS <= w.length; i++) out.push(w.slice(i, i + WORDS).join(' '))
  return out
}
type Para = { file: string; from: number; to: number; text: string }
function paragraphs(f: SkillFile): Para[] {
  const out: Para[] = []
  let cur: Line[] = []
  const push = () => {
    if (cur.length)
      out.push({ file: f.path, from: cur[0].n, to: cur[cur.length - 1].n, text: cur.map((l) => l.text).join('\n') })
    cur = []
  }
  for (const l of linesOf(f.text)) {
    if (l.code || !l.text.trim() || /^\s*#/.test(l.text)) push()
    else cur.push(l)
  }
  push()
  return out
}
/** Each skill's shingles, built once per set (the same set is checked skill by skill). */
const shingleIndex = new WeakMap<SkillDoc[], Map<string, Set<string>>>()
function indexOf(all: SkillDoc[]) {
  let ix = shingleIndex.get(all)
  if (ix) return ix
  ix = new Map()
  for (const d of all) {
    const set = ix.get(d.name) ?? new Set<string>()
    for (const f of withoutCopies(d.files).filter(isMd))
      for (const p of paragraphs(f)) for (const s of shingles(p.text)) set.add(s)
    ix.set(d.name, set)
  }
  shingleIndex.set(all, ix)
  return ix
}
function dupAcross(doc: SkillDoc, all: SkillDoc[]): Finding[] {
  const ix = indexOf(all)
  const out: Finding[] = []
  for (const f of doc.files.filter(isMd))
    for (const p of paragraphs(f)) {
      const sh = shingles(p.text)
      if (sh.length < 15) continue // about 25 words at least
      const others = [...ix]
        .filter(([n]) => n !== doc.name)
        .map(([n, set]) => ({ n, share: sh.filter((s) => set.has(s)).length / sh.length }))
        .filter((x) => x.share >= 0.6)
        .map((x) => x.n)
      if (!others.length) continue
      const last = out[out.length - 1]
      if (last && last.file === f.path && last.other === others.join(', ') && p.from - last.lines[1] <= 3) {
        last.lines[1] = p.to
        continue
      }
      out.push({
        rule: 'dup-across',
        severity: SEV['dup-across'],
        file: f.path,
        lines: [p.from, p.to],
        other: others.join(', '),
        why: `Also in ${others.join(', ')}.`,
        edit: 'Keep it in one place (a shared skill, or the one that owns it) and point to it from here.',
      })
    }
  return out
}

const BUILTIN = new Set(
  'help init clear compact goal doctor review security-review config login logout model memory cost status agents mcp hooks permissions resume continue loop schedule ship steward simplify code-review bug vim terminal-setup tmp dev usr etc bin users home var opt api exec prs'.split(
    ' ',
  ),
)
/** Skill names a skill points at: `/name`, {skill:name}, Skill(name), and `name` named as a skill. */
export function skillRefs(text: string): string[] {
  const out = new Set<string>()
  // a slash command is a skill only where a command goes: first on its line (after a bullet or a quote), or after a verb
  // that runs it ("run /humanizer"). Never in a URL, an API path, a table cell or after a hyphenated compound.
  for (const m of text.matchAll(/(?:^|[\s`'"(])\/([a-z][a-z0-9-]*(?::[a-z][a-z0-9-]*)?)(?=[\s`'")]|$)/gm)) {
    const at = m.index! + m[0].indexOf('/')
    const before = text.slice(text.lastIndexOf('\n', at - 1) + 1, at)
    const line = text.slice(
      text.lastIndexOf('\n', at - 1) + 1,
      text.indexOf('\n', at) < 0 ? undefined : text.indexOf('\n', at),
    )
    if (
      /^\s*(?:[-*>]\s+|\d+[.)]\s+)?`?$/.test(before) ||
      // after a verb, unless the line is about an HTTP endpoint ("use `/typesafe` when keeping a client")
      (/\b(?:run|use|invoke|call|apply|load)\s+(?:the\s+)?`?$/i.test(before) &&
        !/\b(?:endpoints?|HTTP|API|routes?|URLs?|requests?|paths?)\b/i.test(line))
    )
      out.add(m[1])
  }
  for (const m of text.matchAll(
    /\{skill:([\w-]+)\}|Skill\(([\w:-]+)\)|`\/?([a-z][\w:-]+)`\s+skill\b|\bthe ([a-z][\w-]+-[\w-]+) skill\b|\b(?:per|see|following) `([a-z][\w]*-[\w-]+)`/g,
  ))
    out.add(m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5])
  return [...out]
}
const REPO_FILES = /^(?:CLAUDE|AGENTS|README|CONTRIBUTING|CHANGELOG|BUGBOT|LICENSE|SECURITY|CODEOWNERS|GEMINI)\.md$/
export const FILE_REF =
  /`((?:references|scripts|assets|templates|examples|reference)\/[\w./-]+)`|\]\(((?!https?:|#|\/|mailto:)[\w./-]+\.md)\)/g
function missingRef(doc: SkillDoc, f: SkillFile, ls: Line[], installed: Set<string>): Finding[] {
  const out: Finding[] = []
  const have = new Set(doc.files.map((x) => x.path))
  const here = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/') + 1) : ''
  for (const l of ls) {
    const t = l.code ? '' : l.text.replace(/`[^`]*`/g, (c) => (/^`[^/]/.test(c) && /\s/.test(c) ? '``' : c))
    for (const name of skillRefs(t)) {
      const bare = name.split(':').pop()!
      if (name.includes(':') || BUILTIN.has(bare) || bare === doc.name || installed.has(bare)) continue
      out.push({
        rule: 'missing-ref',
        severity: SEV['missing-ref'],
        file: f.path,
        lines: [l.n, l.n],
        other: bare,
        why: `Names the skill "${bare}", which is not installed.`,
        edit: `Add "${bare}" to a source, or drop the reference.`,
      })
    }
    for (const m of l.text.matchAll(FILE_REF)) {
      const p = (m[1] ?? m[2]).replace(/[.,:;]+$/, '').replace(/^\.\//, '')
      // from the file's own folder, or from the skill's root (references/ named inside references/x.md)
      const at = [posix.normalize(here + p), posix.normalize(p)]
      if (at.every((x) => x.startsWith('..') || /(^|\/)src\//.test(x))) continue // outside the skill: the project's files
      if (/[<{*$]/.test(p) || REPO_FILES.test(p) || at.some((x) => have.has(x))) continue
      out.push({
        rule: 'missing-ref',
        severity: SEV['missing-ref'],
        file: f.path,
        lines: [l.n, l.n],
        other: p,
        why: `Points at ${p}, which the skill does not ship.`,
        edit: `Add ${p} to the skill, or drop the reference.`,
      })
    }
  }
  // one finding per missing name in a file, over every line that names it
  const one = new Map<string, Finding>()
  for (const f of out) {
    const was = one.get(f.other!)
    if (was) was.lines[1] = f.lines[1]
    else one.set(f.other!, f)
  }
  return [...one.values()]
}

// what Concierge owns or refuses (CLAUDE.md: the worktree pool, rebase never merge, only Concierge posts and pushes a stack)
const CONFLICTS: { re: RegExp; severity: Severity; what: string; edit: string; prose?: boolean }[] = [
  {
    re: /\bgit worktree add\b/,
    severity: 'high',
    what: 'makes its own worktree (`git worktree add`); Concierge leases worktrees from its pool',
    edit: 'Take one from the pool: `wt=$(concierge-wt origin/<ref>)`, and give it back with `concierge-wt done "$wt"`.',
  },
  {
    re: /\bgh pr merge\b/,
    severity: 'high',
    what: 'merges a pull request (`gh pr merge`); Concierge never merges for an agent',
    edit: 'Leave the merge to the person; end with the PR open.',
  },
  {
    re: /\bgit merge(?![-\w])(?! --abort)/,
    severity: 'high',
    what: 'merges a branch (`git merge`); Concierge rebases, never merges',
    edit: 'Rebase onto the branch instead (`git rebase`).',
  },
  {
    re: /\bmerge (?:it|them|that|the base|the branch|main|master|develop|origin\/\S+) in(?:to)?\b/i,
    severity: 'high',
    what: 'tells the agent to merge a branch in; Concierge rebases, never merges',
    edit: 'Say "rebase onto it" instead.',
    prose: true,
  },
  {
    re: /\bgit push\b[^\n`]*(?:--force(?!-with-lease)|\s-f\b)/,
    severity: 'high',
    what: 'force-pushes without a lease',
    edit: 'Use `--force-with-lease=<branch>:<sha>`, or leave the push to Concierge.',
  },
  {
    re: /--no-verify\b/,
    severity: 'high',
    what: 'skips the hooks (`--no-verify`)',
    edit: 'Drop `--no-verify`: the gate runs in the hooks.',
  },
  {
    re: /\bgit push\b[^\n`]*\b(?:origin\s+)?(?:main|master)\b/,
    severity: 'high',
    what: 'pushes to the default branch',
    edit: 'Push a branch of its own and open a pull request.',
  },
  {
    re: new RegExp(String.raw`\bgh stack (?:pu` + String.raw`sh|sync)\b`), // (spelled in two: the guard in ghstack.test.ts reads this file)
    severity: 'high',
    what: 'uses `gh stack` to push or sync, which force-pushes every branch of a stack',
    edit: "Leave the stack to Concierge's Publish.",
  },
  {
    re: /\bgh pr comment\b|\bgh api\b[^\n`]*\/comments\b/,
    severity: 'medium',
    what: 'posts comments itself; only Concierge posts, once, from its reply ledger',
    edit: 'Draft the reply in the deck-replies block; Concierge posts it.',
  },
]
const MARKER = new RegExp(`${MARK_TEXT.source}|Generated by <[^>\\n]{1,40}>|AI-generated|🤖`, 'i') // any agent's marker
const AT_END = /\b(?:ends? with|at the (?:end|bottom)|as the last line|last line|goes last|appended)\b/i
// a skill whose job is to block or test a command quotes it without ordering it
const GUARDING =
  /\b(?:block(?:s|ed|ing)?|den(?:y|ies|ied)|prevent\w*|refus\w+|guardrails?|exit code [1-9]|expect\w*\s+(?:a\s+)?(?:block|exit|fail)|simulate\w*|test(?:s|ing)?\s+(?:the|that|it|your)\b)/i
function quoted(ls: Line[], i: number): boolean {
  const t = ls[i].text
  if (/^\s*(?:echo|printf)\b/.test(t) || /\{\s*"[\w$]+"\s*:/.test(t) || /\bexit code\b/i.test(t)) return true
  if (GUARDING.test(t)) return true
  if (!ls[i].code) return false
  // inside a fence: what introduces it, a few lines up or the heading above
  for (let k = i - 1; k >= Math.max(0, i - 6); k--) if (GUARDING.test(ls[k].text)) return true
  for (let k = i - 1; k >= 0; k--) if (/^#{1,6}\s/.test(ls[k].text) && !ls[k].code) return GUARDING.test(ls[k].text)
  return false
}
function conciergeConflict(f: SkillFile, ls: Line[]): Finding[] {
  const out: Finding[] = []
  for (const [i, l] of ls.entries()) {
    const text = l.code ? l.text : l.text
    if (quoted(ls, i) && !/\bgh pr comment\b/.test(text)) continue
    for (const c of CONFLICTS) {
      if (c.prose && l.code) continue
      const m = c.re.exec(text)
      if (!m) continue
      // in prose, a sentence that forbids it ("never `git worktree add`") is on Concierge's side
      if (!l.code && negated(sentenceBefore(text.replace(/`/g, ''), text.replace(/`/g, '').search(c.re)))) continue
      if (l.code && /^\s*#/.test(text)) continue
      out.push({
        rule: 'concierge-conflict',
        severity: c.severity,
        file: f.path,
        lines: [l.n, l.n],
        why: `It ${c.what}.`,
        edit: c.edit,
        ...(c.re.source.includes('worktree add') && worktreeHunk(f, l) && { hunks: [worktreeHunk(f, l)!] }),
        ...(/merge \(\?:it/.test(c.re.source) && {
          hunks: [
            {
              id: hid(f.path, l.n, 'concierge-conflict'),
              file: f.path,
              start: l.n,
              old: [l.text],
              new: [
                l.text.replace(
                  /\bmerge (it|them|that|the base|the branch|main|master|develop|origin\/\S+) in(?:to)?\b/i,
                  'rebase onto $1',
                ),
              ],
              tag: 'edit',
              rule: 'concierge-conflict',
              why: 'Rebase, never merge',
            } satisfies Hunk,
          ],
        }),
      })
      break
    }
    if (!l.code && MARKER.test(l.text) && AT_END.test(l.text)) {
      const fixed = l.text
        .replace(/\bends with\b/i, 'starts with')
        .replace(/\bat the (?:end|bottom)\b/i, 'at the top')
        .replace(/\bas the last line\b/i, 'as the first line')
      out.push({
        rule: 'concierge-conflict',
        severity: 'medium',
        file: f.path,
        lines: [l.n, l.n],
        why: 'Puts the AI attribution marker last; it goes first, so a reader sees it before the text.',
        edit: 'Put the marker on the first line.',
        ...(fixed !== l.text && {
          hunks: [
            {
              id: hid(f.path, l.n, 'attribution'),
              file: f.path,
              start: l.n,
              old: [l.text],
              new: [fixed],
              tag: 'edit',
              rule: 'concierge-conflict',
              why: 'Marker first',
            } satisfies Hunk,
          ],
        }),
      })
    }
  }
  return out
}
function worktreeHunk(f: SkillFile, l: Line): Hunk | undefined {
  const m = /^(\s*)git worktree add(?:\s+-b\s+(\S+))?\s+(\S+)\s+(\S+)\s*$/.exec(l.text)
  if (!l.code || !m) return
  const [, pad, branch, , ref] = m
  return {
    id: hid(f.path, l.n, 'concierge-conflict'),
    file: f.path,
    start: l.n,
    old: [l.text],
    new: [`${pad}wt=$(concierge-wt ${ref})`, ...(branch ? [`${pad}git -C "$wt" switch -c ${branch}`] : [])],
    tag: 'edit',
    rule: 'concierge-conflict',
    why: "A worktree from Concierge's pool",
  }
}

function cutOff(f: SkillFile, ls: Line[]): Finding[] {
  const out: Finding[] = []
  const fences = ls.filter((l) => /^\s*(```|~~~)/.test(l.text)).length
  if (fences % 2)
    out.push({
      rule: 'cut-off',
      severity: 'medium',
      file: f.path,
      lines: [ls[ls.length - 1].n, ls[ls.length - 1].n],
      why: `A code block is never closed.`,
      edit: 'Close the block, or finish what it was showing.',
    })
  const heads = ls.filter((l) => !l.code && /^#{1,6}\s/.test(l.text))
  const bodies = heads.map((h, i) => {
    const end = i + 1 < heads.length ? heads[i + 1].n : ls.length + 1
    return { h, body: ls.filter((l) => l.n > h.n && l.n < end && l.text.trim()) }
  })
  const level = (l?: Line) => l?.text.match(/^#+/)?.[0].length ?? 0
  for (const b of bodies)
    // a heading whose next heading is a level below it holds that subsection: not empty
    if (!b.body.length && !(level(heads[heads.indexOf(b.h) + 1]) > level(b.h)))
      out.push({
        rule: 'cut-off',
        severity: 'medium',
        file: f.path,
        lines: [b.h.n, b.h.n],
        why: `"${b.h.text.replace(/^#+\s*/, '')}" has nothing under it.`,
        edit: 'Write the section, or drop its heading.',
      })
  const last = [...ls].reverse().find((l) => l.text.trim())
  if (last && !last.code && /(?:[:,]|\band|\bor|\bthe|—|-)\s*$/i.test(last.text))
    out.push({
      rule: 'cut-off',
      severity: 'medium',
      file: f.path,
      lines: [last.n, last.n],
      why: `The file ends mid-sentence.`,
      edit: 'Finish the sentence or the section.',
    })
  else if (bodies.length >= 3) {
    const sizes = bodies
      .slice(0, -1)
      .map((b) => b.body.length)
      .sort((a, b) => a - b)
    const median = sizes[Math.floor(sizes.length / 2)]
    const lastB = bodies[bodies.length - 1]
    const title = lastB.h.text.replace(/^#+\s*/, '').trim()
    if (
      lastB.body.length &&
      !/^\d+[.)]?(\s|$)/.test(title) && // a numbered step or one word is a label, not a section that stops
      /\s/.test(title) &&
      lastB.body.length <= 4 &&
      median >= 8 &&
      !lastB.body.some((l) => /^\s*[-*\d]/.test(l.text))
    )
      out.push({
        rule: 'cut-off',
        severity: 'low',
        file: f.path,
        lines: [lastB.h.n, lastB.body[lastB.body.length - 1].n],
        why: `The last section, "${lastB.h.text.replace(/^#+\s*/, '')}", is ${lastB.body.length} lines where the others run to ${median}: it may stop mid-thought.`,
        edit: 'Finish the section, or cut it.',
      })
  }
  return out
}

function size(doc: SkillDoc): Finding[] {
  const main = doc.files[0]
  if (!main) return []
  const t = tokensOf(main.text),
    n = main.text.split('\n').length
  const refs = withoutCopies(doc.files)
    .slice(1)
    .filter(isMd)
    .reduce((s, f) => s + tokensOf(f.text), 0)
  if (t < 2500 && n < 500) return []
  return [
    {
      rule: 'size',
      severity: n >= 500 || t >= 6000 ? 'medium' : 'low',
      file: main.path,
      lines: [1, n],
      why: `About ${t} tokens in ${n} lines${refs ? `, plus ${refs} in its references` : ''}.`,
      edit: 'Keep the gotchas and the why; move detail into references read on demand; keep SKILL.md under 500 lines.',
    },
  ]
}

function frontmatter(doc: SkillDoc): Finding[] {
  const main = doc.files[0]
  if (!main || main.path !== 'SKILL.md') return []
  const fm = main.text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1]
  const desc = fm?.match(/^description:\s*(.*)$/m)?.[1]?.trim() ?? ''
  const out: Finding[] = []
  if (!fm || !/^name:/m.test(fm) || !desc)
    out.push({
      rule: 'frontmatter',
      severity: 'medium',
      file: main.path,
      lines: [1, 1],
      why: `No ${!fm ? 'frontmatter' : !desc ? 'description' : 'name'}.`,
      edit: 'Start with --- name: and description: (what it does and when to use it) ---.',
    })
  else if (desc.length > 1024)
    out.push({
      rule: 'frontmatter',
      severity: 'medium',
      file: main.path,
      lines: [1, 1],
      why: `A ${desc.length}-character description; the limit is 1024 and it loads on every run.`,
      edit: 'Say what it does and when to use it, in two sentences.',
    })
  return out
}

// --- the authoring guide's checklist (platform.claude.com, agentskills.io): what an agent needs to pick a skill and
//     to read all of it. Each is a low finding with its place; none carries an edit of the rules' (the words are the
//     owner's or the analysis's to write)
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
// what tells an agent when: "Use when…", "when the user…", "for reviewing…", "if a PR…", "before/after…"
const WHEN =
  /\b(use (?:it |this )?(?:when|for|to|if|before|after)|when(?:ever)?\b|if (?:the|a|an|you|your)\b|for (?:\w+ing|a|an|the|your|someone)\b|before\b|after\b|not for\b|\buses? it\b)/i
const FIRST = /\b(I can|I will|I help|I'll|we can|we will|you can use|lets you|helps you)\b/i
function discovery(doc: SkillDoc): Finding[] {
  const main = doc.files[0]
  if (!main || main.path !== 'SKILL.md') return []
  const fm = main.text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1]
  if (!fm) return [] // (no frontmatter at all is the frontmatter rule's)
  const at = (key: string) => Math.max(1, main.text.split('\n').findIndex((l) => l.startsWith(`${key}:`)) + 1)
  const strip = (v = '') => v.trim().replace(/^(['"])(.*)\1$/, '$2')
  const name = strip(fm.match(/^name:\s*(.*)$/m)?.[1])
  // a description may run over several lines (a folded or indented value): all of it
  const m = /^description:[ \t]*(.*(?:\r?\n[ \t]+.*)*)/m.exec(fm)
  const desc = strip((m?.[1] ?? '').replace(/^[>|][+-]?\s*/, '').replace(/\s+/g, ' '))
  const out: Finding[] = []
  const add = (line: number, why: string, edit: string) =>
    out.push({ rule: 'discovery', severity: 'low', file: main.path, lines: [line, line], why, edit })
  if (name && (name.length > 64 || !NAME.test(name)))
    add(
      at('name'),
      `Its name "${name.slice(0, 40)}" is not lowercase letters, digits and single hyphens (64 at most).`,
      'Name it in lowercase words joined by hyphens.',
    )
  if (desc) {
    if (!WHEN.test(desc))
      add(
        at('description'),
        'Its description says what it does, not when to use it.',
        'Add when to use it: "Use when …".',
      )
    if (FIRST.test(desc))
      add(
        at('description'),
        "Its description speaks as I or you; it is read inside the agent's own prompt.",
        'Write it in the third person: "Reviews …", "Use when …".',
      )
  }
  return out
}

const REF_LINK = /(?:\]\(|`|\s|^)((?:\.\.?\/)?(?:[\w.-]+\/)*[\w.-]+\.md)\b/g
/** A reference named only by another reference, never by SKILL.md. */
function nestedRef(doc: SkillDoc): Finding[] {
  const main = doc.files[0]
  if (!main || main.path !== 'SKILL.md') return []
  const base = (p: string) => p.split('/').pop()!
  const refs = doc.files.filter((f) => f !== main && isMd(f))
  const named = new Set(refs.filter((f) => main.text.includes(base(f.path))).map((f) => f.path))
  const out: Finding[] = []
  const seen = new Set<string>()
  for (const f of refs)
    for (const l of linesOf(f.text))
      for (const x of l.text.matchAll(REF_LINK)) {
        const to = refs.find((r) => r !== f && base(r.path) === base(x[1]))
        if (!to || named.has(to.path) || seen.has(to.path)) continue
        seen.add(to.path)
        out.push({
          rule: 'nested-ref',
          severity: 'low',
          file: f.path,
          lines: [l.n, l.n],
          other: to.path,
          why: `${to.path} is named here only, not in SKILL.md: an agent that reaches it this way may read part of it.`,
          edit: `Name ${to.path} in SKILL.md, with when to read it.`,
        })
      }
  return out
}

const LONG_REF = 100
/** A reference over a hundred lines with no list of its sections in its first lines. */
function refContents(doc: SkillDoc): Finding[] {
  return doc.files
    .slice(1)
    .filter(isMd)
    .flatMap((f) => {
      const ls = f.text.split('\n')
      if (ls.length <= LONG_REF) return []
      const top = ls.slice(0, 20).join('\n')
      // a "Contents" heading, or three list items that link or name sections, near the top
      if (/^#{1,4}\s*(table of )?contents\b/im.test(top) || (top.match(/^\s*[-*]\s+\[[^\]]+\]\(#/gm)?.length ?? 0) >= 3)
        return []
      return [
        {
          rule: 'ref-contents',
          severity: 'low' as const,
          file: f.path,
          lines: [1, 1] as [number, number],
          why: `${ls.length} lines with no list of its sections at the top.`,
          edit: 'Start it with a short "Contents" list of its sections.',
        },
      ]
    })
}

const MONTH =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const DATED = new RegExp(
  `\\b(?:before|after|until|starting|as of|from|since)\\s+(?:${MONTH}\\s+)?(?:\\d{1,2},?\\s+)?20\\d\\d\\b`,
  'i',
)
/** An instruction tied to a date ("before August 2025 use…"): it turns wrong by itself. */
function dated(f: SkillFile, ls: Line[]): Finding[] {
  return ls
    .filter(
      (l) =>
        !l.code && DATED.test(prose(l.text)) && !/\b(deprecated|legacy|old pattern|changelog|history)\b/i.test(l.text),
    )
    .map((l) => ({
      rule: 'dated',
      severity: 'low' as const,
      file: f.path,
      lines: [l.n, l.n] as [number, number],
      why: 'It names a date the instruction depends on.',
      edit: 'Say the current way; move what was true before under an "Old patterns" note.',
    }))
}

function contractRestated(f: SkillFile, ls: Line[], contracts: Contract[]): Finding[] {
  const out: Finding[] = []
  for (const l of ls) {
    const cs = contractsIn(l.text, contracts).filter((c) => !c.skillOwned)
    for (const c of cs) {
      const last = out[out.length - 1]
      if (last && last.other === c.id && l.n - last.lines[1] <= 3) {
        last.lines[1] = l.n
        continue
      }
      out.push({
        rule: 'contract-restated',
        severity: 'low',
        file: f.path,
        lines: [l.n, l.n],
        other: c.id,
        why: `${c.label}: Concierge states it itself (${c.stated}).`,
        edit: 'Cut the format here; keep the judgement (when to use which line).',
      })
    }
  }
  return out
}

// contradictions between skills: a topic one skill forbids and another orders
const TOPICS: { id: string; label: string; no: RegExp; yes: RegExp }[] = [
  {
    id: 'merge',
    label: 'merge or rebase',
    no: /\b(?:never (?:make a )?merge|rebase, never (?:a )?merge|no merge commits?|always (?:a )?rebase)\b/i,
    yes: /\bmerge (?:it|them|the base|main|develop|origin\/\S+) in(?:to)?\b|\bgit merge(?![-\w])(?! --abort)/i,
  },
  {
    id: 'worktree',
    label: 'own worktrees',
    no: /\bnever `?git worktree add`?|\bconcierge-wt\b/i,
    yes: /\bgit worktree add\b/,
  },
  {
    id: 'checks',
    label: 'running the checks',
    no: /\b(?:never|don't|do not) run (?:typecheck|lint|builds?|tests?|test suites?)\b/i,
    yes: /^(?:\s*(?:[-*]|\d+\.)\s+)?run (?:the (?:project's )?(?:own )?)?(?:checks|typecheck|lint|tests|test suites?)\b/i,
  },
  {
    id: 'marker',
    label: 'where the AI marker goes',
    no: /\bmarker\b[^.]*\b(?:first|at the top|top of)\b/i,
    yes: new RegExp(
      `(?:${MARKER.source})[^.]*\\b(?:last|at the end|at the bottom)\\b|\\bends with the line \`(?:${MARKER.source})`,
      'i',
    ),
  },
]
function contradiction(doc: SkillDoc, all: SkillDoc[]): Finding[] {
  const out: Finding[] = []
  const says = (d: SkillDoc, re: RegExp) => {
    for (const f of withoutCopies(d.files).filter(isMd))
      for (const l of linesOf(f.text)) if (re.test(l.text)) return { f, l }
  }
  for (const t of TOPICS) {
    const mine = says(doc, t.yes)
    if (!mine || says(doc, t.no)) continue
    const other = all.find((d) => d.name !== doc.name && says(d, t.no))
    if (!other) continue
    const where = says(other, t.no)!
    out.push({
      rule: 'contradiction',
      severity: SEV.contradiction,
      file: mine.f.path,
      lines: [mine.l.n, mine.l.n],
      other: other.name,
      why: `On ${t.label}, ${other.name} (${where.f.path}:${where.l.n}) says the opposite.`,
      edit: `Say it the way ${other.name} does, or point to it.`,
    })
  }
  return out
}

// One agent tool named as if it were the only one: its name as the actor, its marker or crit author typed in, its own
// tools (AskUserQuestion, Skill(), its MCP prefix, ~/.claude/), its model names, CLAUDE.md alone. Fine as a note beside
// the general way: a line (with the one before it; for a block or a table, its paragraph and the one before) that
// names another tool, "your agent", or says "e.g." / "on Claude Code" is not one.
const ONE_TOOL: [RegExp, string][] = [
  [/(?<![A-Za-z0-9])Claude Code(?![A-Za-z0-9])/, 'Claude Code'], // `_Generated by Claude Code_` too: `_` is a word character
  [/(?<![A-Za-z0-9])Claude(?![A-Za-z0-9]|\s*Code|\.md|\.ai|-plugin|\/)/, 'Claude'],
  [/\bAskUserQuestion\b|\bmcp__claude_ai_\w+|\bSkill\(\w|~\/\.claude\//, "Claude Code's own tools or paths"],
  [/`(?:haiku|sonnet|opus)`/i, "Claude's model names"],
  [/\bCLAUDE\.md\b/, 'CLAUDE.md'],
]
const NEUTRAL =
  /\b(?:Codex|Copilot|Gemini|OpenCode|Cursor|AGENTS\.md|AGENT_NAME|your agent|any agent|other agents?|agent tools?|e\.g\.|for example|such as|on Claude Code|Claude Code only|only (?:for|on|in) Claude Code|when Claude Code)\b/i
function providerSpecific(f: SkillFile, ls: Line[]): Finding[] {
  const blank = (i: number) => !ls[i] || !ls[i].text.trim()
  // the paragraph a line is in (a fence counts as one), and the one before it: "For example, Claude Code's:" + a block
  const around = (i: number) => {
    let a = i,
      b = i
    while (a > 0 && !blank(a - 1)) a--
    while (b < ls.length - 1 && !blank(b + 1)) b++
    let p = a - 1
    while (p >= 0 && blank(p)) p--
    let q = p
    while (q > 0 && !blank(q - 1)) q--
    return ls
      .slice(Math.max(0, q), b + 1)
      .map((l) => l.text)
      .join('\n')
  }
  const hits = ls.flatMap((l, i) => {
    const t = ONE_TOOL.find(([re]) => re.test(l.text))
    // prose: the line with the one before it (a sentence wraps); a block or a table: its paragraph and the one before
    const ctx = l.code || /^\s*\|/.test(l.text) ? around(i) : `${ls[i - 1]?.text ?? ''} ${l.text}`
    return t && !NEUTRAL.test(ctx) ? [{ l, what: t[1] }] : []
  })
  if (!hits.length) return []
  const names = [...new Set(hits.map((h) => h.what))]
  return [
    {
      rule: 'provider-specific',
      severity: SEV['provider-specific'],
      file: f.path,
      lines: [hits[0].l.n, hits.at(-1)!.l.n],
      why: `Line${hits.length > 1 ? 's' : ''} ${hits.map((h) => h.l.n).join(', ')}: ${names.join(', ')} as if every run were on it.`,
      edit: 'Say "your agent" (its name is AGENT_NAME) or the capability ("if your agent can run helpers…", "a question with options"); keep a tool\'s own name only as a note, e.g. "on Claude Code: …".',
    },
  ]
}

/**
 * What is said of files written elsewhere (skillCopied.ts): only what fights Concierge, which holds a source that is not
 * yours whoever wrote it, and never with an edit of the file.
 */
const elsewhere = (files: SkillFile[], edit: string): Finding[] =>
  files.flatMap((f) => conciergeConflict(f, linesOf(f.text))).map(({ hunks: _, ...f }) => ({ ...f, edit }))

/** Every finding for one skill, given the set it is installed with. */
export function checkSkill(whole: SkillDoc, ctx: Ctx): Finding[] {
  if (isGenerated(whole.files)) return elsewhere(whole.files, `${GENERATED_WHY}.`)
  const contracts = ctx.contracts ?? CONTRACTS
  const files = withoutCopies(whole.files)
  const doc = { ...whole, files }
  const out: Finding[] = [...frontmatter(doc), ...size(doc), ...discovery(doc), ...nestedRef(doc), ...refContents(doc)]
  if (files.length < whole.files.length)
    out.push(
      ...elsewhere(
        whole.files.filter((f) => !files.includes(f)),
        `Copied from another repository: say in SKILL.md what not to take from it, or swap it in ${LIST}.`,
      ),
    )
  for (const f of files) {
    const ls = linesOf(f.text)
    if (isMd(f)) {
      out.push(...emphasis(f, ls), ...standingVerify(f, ls), ...standingFanout(f, ls), ...modelDefault(f, ls))
      out.push(...recipe(f, ls), ...dupWithin(f, ls), ...missingRef(whole, f, ls, ctx.installed), ...cutOff(f, ls))
      out.push(...contractRestated(f, ls, contracts), ...providerSpecific(f, ls), ...dated(f, ls))
    }
    out.push(...conciergeConflict(f, ls))
  }
  const flagged = new Set(out.filter((f) => f.rule === 'concierge-conflict').map((f) => `${f.file}:${f.lines[0]}`))
  out.push(
    ...dupAcross(doc, ctx.all),
    ...contradiction(doc, ctx.all).filter((f) => !flagged.has(`${f.file}:${f.lines[0]}`)),
  )
  const rank = { high: 0, medium: 1, low: 2 }
  return out.sort(
    (a, b) => rank[a.severity] - rank[b.severity] || a.file.localeCompare(b.file) || a.lines[0] - b.lines[0],
  )
}

/** The contracts a skill's files carry (for a later version to be checked against). */
export const contractsOf = (doc: SkillDoc, contracts = CONTRACTS) =>
  [
    ...new Set(
      withoutCopies(doc.files).flatMap((f) =>
        f.text.split('\n').flatMap((l) => contractsIn(l, contracts).map((c) => c.id)),
      ),
    ),
  ].sort()

/** A new version that no longer carries a contract only a skill can produce (`skillOwned`): a high finding. */
export function contractCheck(before: string[], after: SkillDoc, contracts = CONTRACTS): Finding[] {
  const now = new Set(contractsOf(after, contracts))
  return before
    .filter((id) => !now.has(id) && contracts.find((c) => c.id === id)?.skillOwned)
    .map((id) => {
      const c = contracts.find((x) => x.id === id)!
      return {
        rule: 'contract-removed',
        severity: 'high' as const,
        file: after.files[0]?.path ?? 'SKILL.md',
        lines: [1, 1] as [number, number],
        other: id,
        why: `${c.label} (read by ${c.readBy}) is gone from this version.`,
        edit: 'Put it back; Concierge reads it.',
      }
    })
}

// --- hunks -------------------------------------------------------------------------------------------------------

/**
 * Hunks a proposal may carry: a hunk that would cut a contract only the skill produces is turned into `keep` (it never
 * applies); a contract Concierge states itself may go. Overlapping hunks: the first one wins.
 */
export function guardHunks(hunks: Hunk[], contracts = CONTRACTS): Hunk[] {
  const out: Hunk[] = []
  for (const h of [...hunks].sort((a, b) => a.file.localeCompare(b.file) || a.start - b.start)) {
    const prev = out.filter((x) => x.file === h.file).pop()
    if (prev && prev.old.length && h.start < prev.start + prev.old.length) continue
    const lost = h.old.flatMap((l) => contractsIn(l, contracts)).filter((c) => c.skillOwned)
    const kept = new Set(h.new.flatMap((l) => contractsIn(l, contracts).map((c) => c.id)))
    const cut = lost.filter((c) => !kept.has(c.id))
    out.push(cut.length ? { ...h, tag: 'keep', new: h.old, why: `Keeps ${cut[0].label}: Concierge reads it` } : h)
  }
  return out
}

/**
 * Apply the accepted hunks of one file (none rejected, `keep` never changes anything). A hunk whose lines are not
 * where it says is looked for a few lines around; not found, it fails and the rest still apply.
 */
export function applyHunks(text: string, hunks: Hunk[]): { text: string; applied: string[]; failed: string[] } {
  const lines = text.split('\n')
  const failed: string[] = []
  // each hunk found in the text as it is, then applied from the bottom up; one overlapping a found one fails
  const found: { h: Hunk; at: number }[] = []
  for (const h of hunks.filter((x) => x.decision !== 'reject' && x.tag !== 'keep')) {
    const fits = (i: number) =>
      i >= 0 &&
      i + h.old.length <= lines.length &&
      h.old.every((l, k) => lines[i + k] === l) &&
      !found.some((f) => i < f.at + Math.max(1, f.h.old.length) && f.at < i + Math.max(1, h.old.length))
    const at = [0, -1, 1, -2, 2, -3, 3, -5, 5, -8, 8].map((d) => h.start - 1 + d).find(fits)
    if (at === undefined) failed.push(h.id)
    else found.push({ h, at })
  }
  for (const { h, at } of [...found].sort((a, b) => b.at - a.at)) lines.splice(at, h.old.length, ...h.new)
  // a cut that leaves two blank lines in a row leaves one
  const out = lines.join('\n').replace(/\n{3,}/g, '\n\n')
  return { text: out, applied: found.map((f) => f.h.id), failed }
}

/** A unified diff of one hunk, for the page and for a commit message. */
export const hunkDiff = (h: Hunk) =>
  [`@@ ${h.file}:${h.start} @@ ${h.tag}: ${h.why}`, ...h.old.map((l) => `-${l}`), ...h.new.map((l) => `+${l}`)].join(
    '\n',
  )

// --- copies of the same skill in several places ------------------------------------------------------------------

export type Copy = { name: string; where: string; path: string; text: string; at: number; owned?: boolean }
/**
 * The same skill name reachable from several places with different text. The newest copy (by its last change) is the
 * one to keep; the finding sits on the owned copy, when there is one.
 */
export function divergedCopies(copies: Copy[]): { name: string; newest: Copy; stale: Copy[]; finding: Finding }[] {
  const by = new Map<string, Copy[]>()
  for (const c of copies) by.set(c.name, [...(by.get(c.name) ?? []), c])
  const out: { name: string; newest: Copy; stale: Copy[]; finding: Finding }[] = []
  for (const [name, cs] of by) {
    const kinds = new Set(cs.map((c) => hashOf(c.text)))
    if (cs.length < 2 || kinds.size < 2) continue
    const latest = [...cs].sort((a, b) => b.at - a.at)[0]
    // of the copies with the newest text, the owned one stands for it
    const newest = cs.find((c) => c.owned && hashOf(c.text) === hashOf(latest.text)) ?? latest
    const stale = cs.filter((c) => hashOf(c.text) !== hashOf(newest.text))
    out.push({
      name,
      newest,
      stale,
      finding: {
        rule: 'diverged-copy',
        severity: SEV['diverged-copy'],
        file: 'SKILL.md',
        lines: [1, 1],
        other: stale.map((s) => s.where).join(', '),
        why: `${cs.length} copies in ${kinds.size} versions; the newest is in ${newest.where}.`,
        edit: `Bring the newest into the owned source and point the others at it.`,
      },
    })
  }
  return out
}

/** Hunks that turn `from` into `to`, one per changed region (a plain line diff, for small files like a SKILL.md). */
export function diffHunks(file: string, from: string, to: string, rule: string, why: string): Hunk[] {
  const a = from.split('\n'),
    b = to.split('\n')
  const n = a.length,
    m = b.length
  // longest common subsequence table; skill files are a few hundred lines
  const L: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out: Hunk[] = []
  let i = 0,
    j = 0
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      ;(i++, j++)
      continue
    }
    const si = i,
      sj = j
    while ((i < n || j < m) && !(i < n && j < m && a[i] === b[j])) {
      if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) j++
      else i++
    }
    const old = a.slice(si, i),
      nw = b.slice(sj, j)
    out.push({
      id: hid(file, si + 1, rule, out.length + 1),
      file,
      start: si + 1,
      old,
      new: nw,
      tag: nw.length ? 'edit' : 'cut',
      rule,
      why,
    })
  }
  return out
}

/** Each skill's proposal: the mechanical hunks its findings carry, guarded, and what it would weigh once applied. */
const MIN_SAVING = 15 // a slimming edit that saves fewer tokens than this is noise to take or skip
const MUST_KEEP = new Set(['concierge-conflict', 'contract-removed', 'model'])
export function proposalOf(doc: SkillDoc, findings: Finding[], contracts = CONTRACTS) {
  const hunks = guardHunks(
    findings.flatMap((f) => f.hunks ?? []),
    contracts,
  ).filter(
    (h) =>
      MUST_KEEP.has(h.rule) ||
      h.tag === 'keep' ||
      tokensOf(h.old.join('\n')) - tokensOf(h.new.join('\n')) >= MIN_SAVING,
  )
  return { hunks, tokensBefore: loadTokens(doc.files), tokensAfter: loadTokens(doc.files, hunks) }
}
