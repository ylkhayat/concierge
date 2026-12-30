// A change across skills: the owner types one instruction ("move everything about crit into a new skill `crit`; the
// others point to it") and picks the sources; one agent at the deep tier drafts it in scratch clones of those sources
// (never Concierge's live clones, never the owner's), may create skills, edit many, move scripts and delete files. The
// diff of each scratch clone, grouped by skill, is the draft; the checks (skillChangeCheck.ts) run before the owner sees
// it. The owner takes or skips each edit and each whole skill, redrafts with a note (the drafts are kept), and lands it
// as one commit or PR per source repository through the publish gate. A change goes stale when one of its skills
// changes upstream. Kept in the skill health store (`changes`), apart from the per-skill proposals.
import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative } from 'node:path'
import { config, saveConfig } from './config.ts'
import { FEATURES } from './features.ts'
import { STATE_DIR } from './paths.ts'
import { withGrant } from './publish.ts'
import { CONTRACTS } from './skillContracts.ts'
import { checkSkill, hashOf, loadTokens, type SkillFile } from './skillHealth.ts'
import { carried, claim, fateNow, type Probe } from './skillLanding.ts'
import { editDir } from './skillHealthRun.ts'
import { healthStore, saveHealth, type Place, type Store } from './skillHealthStore.ts'
import { scoreSkill } from './skillScore.ts'
import { allowNewSkills, commitFiles, defaultBranch, editClone, tryRun } from './skillCommit.ts'
import {
  canFix,
  checksOf,
  droppedBy,
  fixRef,
  groupBySkill,
  hunksFor,
  pickSwitch,
  isText,
  messageOf,
  outsideOf,
  passagesOf,
  rowsOf,
  staleSkills,
  takenFiles,
  takenText,
  takesAny,
  type Change,
  type ChangeFile,
  type ChangeSkill,
  type CheckCtx,
  type Draft,
  type RefAt,
} from './skillChangeCheck.ts'
import { copiedIn, GUIDES_NOTE, hasCopies, saysGenerated } from './skillCopied.ts'
import { onText } from './chunks.ts'

const CHANGES_DIR = join(STATE_DIR, 'skill-changes')
const DEEP = 'planner' // the deep tier, by its provider-neutral word (skillAnalyse.ts DEEP)
const ghRepo = (url: string) =>
  url
    .match(/github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/)
    ?.slice(1)
    .join('/')
const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  )
const git = async (dir: string, args: string[], timeout = 60_000) => {
  const r = await tryRun('git', ['-C', dir, ...args], { timeout })
  if (!r.ok) throw new Error(`git ${args[0]}: ${(r.stderr || r.stdout).trim().split('\n').pop()}`)
  return r.stdout
}

/** The skills a source keeps for itself: `acme-*` ones where a source is called acme-skills (a company's, beside your own). */
export const keptApart = (s: Pick<Store, 'places' | 'skills'>) =>
  s.places.flatMap((p) => {
    const prefix = p.kind === 'source' && /([a-z0-9]+-)skills(?:\.git)?\/?$/i.exec(p.url ?? '')?.[1].toLowerCase()
    return prefix && Object.values(s.skills).some((k) => k.name.toLowerCase().startsWith(prefix))
      ? [{ prefix, label: p.label }]
      : []
  })
/** The owner's stance, as the agent's short system prompt. */
export const STANCE = (kept: { prefix: string; label: string }[] = []) =>
  [
    'You change agent skills as the owner asks.',
    'Models are smart: one clear new skill, short pointers in the others, delete rather than restate, never add rules except a contract Concierge reads.',
    'Skills are provider-neutral: never write them for one agent tool.',
    ...kept.map((k) => `${k.prefix}* skills belong only in ${k.label}.`),
  ].join('\n')

/** The agent that drafts: edits the folders under `cwd`, ends with a JSON line. Swapped in tests (a scripted edit). */
export type DraftAgent = (p: {
  cwd: string
  prompt: string
  system: string
  budgetUsd: number
  model?: string // a provider-neutral tier word; none: the deep tier
}) => Promise<{ costUsd: number; text: string }>
const realAgent: DraftAgent = async (p) => {
  const [{ providerFor, spawnAgent }, { reach }, { addSpend }] = await Promise.all([
    import('./providers.ts'),
    import('./launch.ts'),
    import('./store.ts'),
  ])
  const provider = providerFor('review')
  const out = await new Promise<string>((ok, fail) => {
    const child = spawnAgent(
      provider,
      [
        '-p',
        p.prompt,
        '--output-format',
        'json',
        '--append-system-prompt',
        p.system,
        ...reach({
          purpose: 'chore',
          provider,
          allowed: [
            'Read',
            'Edit',
            'Write',
            'Grep',
            'Glob',
            'Bash(git mv:*)',
            'Bash(git rm:*)',
            'Bash(git status:*)',
            'Bash(git diff:*)',
            'Bash(mkdir:*)',
            'Bash(mv:*)',
            'Bash(rm:*)',
            'Bash(ls:*)',
          ],
        }),
        '--model',
        p.model ?? DEEP,
        '--max-budget-usd',
        String(p.budgetUsd),
      ],
      { cwd: p.cwd, purpose: 'chore', publish: false },
    )
    let o = '',
      e = ''
    onText(child.stdout, (c) => {
      o += c
    })
    onText(child.stderr, (c) => {
      e = (e + c).slice(-600)
    })
    child.on('error', fail)
    child.on('close', (code) => (o.trim() ? ok(o) : fail(new Error(e.trim() || `the agent stopped (${code})`))))
  })
  const m = JSON.parse(out.trim().split('\n').pop()!) as {
    result?: string
    total_cost_usd?: number
    is_error?: boolean
  }
  addSpend(m.total_cost_usd ?? 0, provider)
  if (m.is_error && !m.result) throw new Error('The agent gave no answer')
  return { costUsd: m.total_cost_usd ?? 0, text: m.result ?? '' }
}
let agent: DraftAgent = realAgent
/** Draft with another agent (tests); none: the real one again. */
export const useDraftAgent = (a?: DraftAgent) => {
  agent = a ?? realAgent
}
let onChange: () => void = () => {}
export const whenChangesChange = (f: () => void) => {
  onChange = f
}

/** The budget: scaled with the skills it is likely to touch (named in the instruction, the focus), at least $2, at most $8. */
export function budgetOf(instruction: string, names: string[], focus?: string) {
  const env = Number(process.env.CONCIERGE_SKILL_CHANGE_BUDGET)
  if (env) return env
  const named = names.filter((n) => n === focus || new RegExp(`\\b${n.replace(/-/g, '\\-')}\\b`).test(instruction))
  return Math.min(8, Math.max(2, 1 + new Set(named).size * 0.75))
}

/** What Concierge picks by skill name: each feature's skill and the slash commands it runs. */
export function picksNow(): CheckCtx['picks'] {
  const out: CheckCtx['picks'] = Object.entries(FEATURES).map(([k, f]) => ({
    where: f.label,
    skill: config.skills?.[k as keyof typeof FEATURES]?.trim() || f.skill,
    feature: k,
  }))
  const cmd = (where: string, t?: string) => {
    for (const m of (t ?? '').matchAll(/(?:^|\s)\/([a-z][\w-]*)/g)) out.push({ where, skill: m[1] })
  }
  cmd('Review command', config.agent?.review?.command)
  cmd('Revise command', config.agent?.revise?.command)
  cmd('Stack command', config.agent?.stack)
  cmd('Exec command', config.exec?.command)
  return out
}
/** The skill files Concierge names itself (the AI marker's badge table lives in review-pr's script: agentName.ts). */
export const CONCIERGE_PATHS = ['review-pr/scripts/agent.py']

// --- scratch clones ------------------------------------------------------------------------------------------------

type Scratch = { place: Place; dir: string; skills: string; rel: string; base: string }
const rootOf = (p: Place) => (basename(p.dir) === 'skills' ? dirname(p.dir) : p.dir)
/**
 * Where a draft starts: the source's main as GitHub has it now, from the writable clone that Open PR also fetches and
 * compares against, so the draft's "before" is the text Open PR finds. (From Concierge's read clone, synced every 10
 * minutes, a draft could start from an older main than Open PR sees: every Open PR then refused, and Redraft, starting
 * from that same older text, refused again.) Offline, or a source with no URL: the read clone's HEAD.
 */
async function startOf(p: Place): Promise<{ root: string; base: string }> {
  const read = rootOf(p)
  if (p.url)
    try {
      const dir = editDir(p.url)
      const had = await tryRun('git', ['-C', dir, 'remote', 'get-url', 'origin'], { timeout: 5000 })
      // only a fetch when the clone is there: it moves no files, so a write running on that clone is not disturbed
      if (had.ok && had.stdout.trim() === p.url) await git(dir, ['fetch', '-q', 'origin'], 120_000)
      else await editClone(p.url, dir)
      const branch = await defaultBranch(dir)
      return { root: dir, base: (await git(dir, ['rev-parse', `origin/${branch}^{commit}`])).trim() }
    } catch (e) {
      console.log(`skills: ${p.label}: drafting from the last sync (${(e as Error).message.split('\n')[0]})`)
    }
  return { root: read, base: (await git(read, ['rev-parse', 'HEAD'])).trim() }
}
/** A scratch clone of a source at where a draft starts (startOf), sharing its objects, never its tree. */
async function scratchOf(p: Place, at: string): Promise<Scratch> {
  const { root, base } = await startOf(p)
  await rm(at, { recursive: true, force: true })
  await mkdir(dirname(at), { recursive: true })
  const r = await tryRun('git', ['clone', '-q', '--shared', '--no-checkout', root, at], { timeout: 120_000 })
  if (!r.ok) throw new Error(`scratch clone of ${p.label}: ${r.stderr.trim().split('\n').pop()}`)
  await git(at, ['checkout', '-q', '--detach', base])
  const rel = relative(rootOf(p), p.dir)
  return { place: p, dir: at, skills: join(at, rel), rel, base }
}
const show = (dir: string, base: string, path: string) =>
  tryRun('git', ['-C', dir, 'show', `${base}:${path}`], { timeout: 20_000 }).then((r) => (r.ok ? r.stdout : undefined))
/** The guides each skill of a scratch clone copies from other repositories, and the skills a tool generates. */
async function elsewhereIn(sc: Scratch) {
  const tree = await lsTree(sc)
  const by = new Map<string, string[]>()
  for (const p of tree) {
    const at = p.indexOf('/')
    if (at > 0) by.set(p.slice(0, at), [...(by.get(p.slice(0, at)) ?? []), p.slice(at + 1)])
  }
  const generated: string[] = []
  const guides: string[] = []
  for (const [skill, paths] of by) {
    if (paths.includes('SKILL.md') && saysGenerated(await show(sc.dir, sc.base, join(sc.rel, skill, 'SKILL.md'))))
      generated.push(skill)
    if (hasCopies(paths.map((path) => ({ path })))) guides.push(skill)
  }
  /** Whether a draft may not touch this path: a skill deleted whole takes its copied guides with it. */
  const kept = (path: string, there: (path: string) => boolean) => {
    const skill = path.slice(0, path.indexOf('/'))
    if (generated.includes(skill)) return true
    return there(`${skill}/SKILL.md`) && copiedIn(by.get(skill) ?? [])(path.slice(skill.length + 1))
  }
  return { generated, guides, kept }
}
/** What the draft did to one scratch clone: every changed file (inside its skills folder), both sides. What is written
 *  elsewhere is put back as it was, and named in `back`. */
async function diffOf(sc: Scratch, back: string[]): Promise<ChangeFile[]> {
  // a new skill in a source whose .gitignore lists the skills it ships: named there first, or git leaves it out
  const hidden = (
    await tryRun(
      'git',
      ['-C', sc.dir, 'ls-files', '--others', '--ignored', '--exclude-standard', '--', sc.rel || '.'],
      {
        timeout: 20_000,
      },
    )
  ).stdout
    .split('\n')
    .filter(Boolean)
  await allowNewSkills(sc.dir, hidden)
  await git(sc.dir, ['add', '-A'])
  const spec = sc.rel ? ['--', sc.rel] : []
  const list = (await git(sc.dir, ['diff', '--cached', '--name-status', '--no-renames', sc.base, ...spec]))
    .split('\n')
    .filter(Boolean)
  const out: ChangeFile[] = []
  const odd: string[] = []
  const { kept } = await elsewhereIn(sc)
  for (const l of list) {
    const [st, path] = l.split('\t')
    const inside = sc.rel ? relative(sc.rel, path) : path
    if (kept(inside, (p) => existsSync(join(sc.skills, p)))) {
      if (st === 'A') await git(sc.dir, ['rm', '-q', '-f', '--', path])
      else await git(sc.dir, ['checkout', '-q', sc.base, '--', path])
      back.push(inside)
      continue
    }
    // every file the draft touches is part of it, whatever its name (a script with no extension, a stylesheet): left
    // out, a moved skill reached its pull request without it. Read as text; one that is not text can't be carried
    const before = st === 'A' ? undefined : await show(sc.dir, sc.base, path)
    const after = st === 'D' ? undefined : await readFile(join(sc.dir, path), 'utf8')
    if ((st !== 'A' && !textual(before)) || (st !== 'D' && !textual(after))) {
      if (inside.includes('/')) odd.push(inside) // (a file at the folder's top is no skill's: groupBySkill)
      continue
    }
    out.push({ path: inside, ...(st !== 'A' && { before }), ...(st !== 'D' && { after }) })
  }
  if (odd.length)
    throw new Error(
      `${odd.join(', ')} ${odd.length > 1 ? 'are' : 'is'} not text: a change can't move, change or delete ${odd.length > 1 ? 'them' : 'it'} yet. Redraft with a note to leave ${odd.length > 1 ? 'them' : 'it'}.`,
    )
  return out
}
/** A file's content read as text: there (git could show it, under its megabyte), with no byte that is not text. */
const textual = (t: string | undefined) => t !== undefined && !/[\u0000\ufffd]/.test(t)
const lsTree = async (sc: Scratch) =>
  (await git(sc.dir, ['ls-tree', '-r', '--name-only', sc.base, ...(sc.rel ? ['--', sc.rel] : [])]))
    .split('\n')
    .filter(Boolean)
    .map((p) => (sc.rel ? relative(sc.rel, p) : p))
/**
 * Lay a draft's taken files over a fresh scratch clone (a redraft starts from the draft as it stands). The clone is main
 * as it is now, which may have moved since the draft: a file main changed too gets the draft's edits merged into main's
 * text, never the draft's whole text over it (that put back what main had replaced, and the pull request undid it). One
 * that can't be merged (the same lines, a file one side deleted or both created) stays as main has it: returned, for the
 * agent to make the change in again.
 */
async function layOver(sc: Scratch, skills: ChangeSkill[]): Promise<string[]> {
  const left: string[] = []
  for (const sk of skills.filter((s) => s.source === sc.place.key))
    for (const f of sk.files) {
      const at = join(sc.skills, sk.name, f.path)
      const took = takenText(sk, f)
      if (took === f.before) continue // nothing of it is taken: as main has it
      const now = await readFile(at, 'utf8').catch(() => undefined)
      let text = took
      if (now !== f.before && now !== took) {
        const merged =
          took === undefined || now === undefined || f.before === undefined
            ? undefined
            : await merge3(f.before, took, now)
        if (merged === undefined) {
          left.push(relative(dirname(sc.skills), at))
          continue
        }
        text = merged
      }
      if (text === undefined) await rm(at, { force: true })
      else {
        await mkdir(dirname(at), { recursive: true })
        await writeFile(at, text)
      }
    }
  return left
}

/**
 * A clashing draft laid onto the source's main as it is now, with no model: each file three-way merged (what the draft
 * started from, the draft, main). A file that merges cleanly is written merged; one that clashes is written with git's
 * conflict markers (<<<<<<< draft / >>>>>>> main) for the agent to settle. Returns the clashing files' paths.
 */
async function rebaseOnto(sc: Scratch, skills: ChangeSkill[]): Promise<string[]> {
  const clashes: string[] = []
  for (const sk of skills.filter((s) => s.source === sc.place.key))
    for (const f of sk.files) {
      const at = join(sc.skills, sk.name, f.path)
      const now = await readFile(at, 'utf8').catch(() => undefined)
      let text: string | undefined
      if (f.after === undefined)
        text = undefined // the draft removes it
      else if (now === undefined || now === f.before || now === f.after) text = f.after
      // a file the draft creates that main has created since, with other text: a clash like any other, both texts marked
      // for the agent to settle (the draft's text alone replaced the skill main had just got)
      else if (f.before === undefined) text = await marked('', f.after, now)
      else text = (await merge3(f.before, f.after, now)) ?? (await marked(f.before, f.after, now))
      if (text === undefined) await rm(at, { force: true })
      else {
        await mkdir(dirname(at), { recursive: true })
        await writeFile(at, text)
        if (text.includes('<<<<<<< draft')) clashes.push(relative(dirname(sc.skills), at))
      }
    }
  return clashes
}
/** The two sides of a clash, marked the way git marks them. */
async function marked(base: string, ours: string, theirs: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'concierge-merge-'))
  try {
    const [o, b, t] = ['ours', 'base', 'theirs'].map((n) => join(dir, n))
    await Promise.all([writeFile(o, ours), writeFile(b, base), writeFile(t, theirs)])
    const r = await tryRun('git', ['merge-file', '-p', '-L', 'draft', '-L', 'before', '-L', 'main', o, b, t], {
      timeout: 20_000,
    })
    return r.stdout
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}
/** The prompt that settles a rebased draft's clashes: only those lines, nothing else. */
export function settlePrompt(instruction: string, clashes: string[]) {
  return [
    `An earlier draft of this change (${instruction.trim()}) was laid onto the newer main of its skills. Where both changed the same lines, git left conflict markers: <<<<<<< draft (the draft's lines), ||||||| before, >>>>>>> main (main's newer lines).`,
    `Settle each conflict in these files, keeping main's newer text with the draft's change on top of it:\n${clashes.map((c) => `- ${c}`).join('\n')}`,
    'Leave no markers. Change nothing else, in these files or any other. Do not commit or push.',
    'End with one line of JSON: {"summary": "<one sentence on what you settled>"}',
  ].join('\n\n')
}

// --- drafting --------------------------------------------------------------------------------------------------------

const drafting = new Set<string>()
const kTok = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))
/** The prompt: the instruction, the folders, each skill with its size, the contracts, a note on a redraft. */
export function promptOf(p: {
  instruction: string
  focus?: string
  note?: string
  redraft?: boolean
  left?: string[] // a redraft: the draft's files main changed in the same lines since, as main has them now
  sources: { folder: string; label: string; skills: string; list: { name: string; tokens: number }[] }[]
  generated?: string[] // skills a tool publishes whole
  guides?: string[] // skills that keep guides copied from other repositories
}) {
  const contracts = CONTRACTS.map(
    (c) =>
      `- ${c.label}: ${c.format}${c.skillOwned ? ' (a skill whose script writes it must keep it, or point to the skill that now does)' : ' (Concierge states it itself: a copy may go)'}`,
  ).join('\n')
  return [
    `The owner asks: ${p.instruction.trim()}`,
    p.focus ? `Start from the skill ${p.focus}.` : '',
    p.redraft
      ? `The folders hold the last draft. The owner's note on it: ${p.note?.trim() || '(none: draft it again)'}`
      : '',
    p.left?.length
      ? `Main changed these files since the last draft in a way its edits could not follow, so they are as main has them now, without the draft's edits. Make the owner's change in them again where it still applies:\n${p.left.map((x) => `- ${x}`).join('\n')}`
      : '',
    `Each folder here is a git checkout of one skill source:\n${p.sources.map((s) => `- ${s.folder}/ (${s.label}; skills in ${s.folder}/${s.skills || '.'})`).join('\n')}`,
    `The skills (tokens a load):\n${p.sources.map((s) => `${s.label}: ${s.list.map((x) => `${x.name} ${kTok(x.tokens)}`).join(', ')}`).join('\n')}`,
    `The formats Concierge reads from runs:\n${contracts}`,
    p.generated?.length
      ? `Leave ${p.generated.join(', ')} as it is: a tool generates it and publishes it whole, so an edit is lost.`
      : '',
    ...(p.guides ?? []).map((g) => `${g}: ${GUIDES_NOTE}`),
    'Edit the files in place. A new skill is a folder with SKILL.md (frontmatter name and description). Move scripts and references with git mv, and update every path to them. Delete what goes. Do not commit or push, and touch nothing outside these folders.',
    'End with one line of JSON: {"title": "<3 to 6 words>", "summary": "<one or two sentences>", "dropped": ["<the first words of each passage you removed on purpose without moving it>"]}',
  ]
    .filter(Boolean)
    .join('\n\n')
}
/** The agent's last JSON object, if it wrote one. */
export function answerOf(text: string): { title?: string; summary?: string; dropped?: string[] } {
  for (const l of text.trim().split('\n').reverse()) {
    const m = l.trim().match(/\{.*\}/)
    if (!m) continue
    try {
      const o = JSON.parse(m[0])
      if (o && typeof o === 'object') return o
    } catch {
      /* not this line */
    }
  }
  return { summary: text.trim().slice(0, 300) || undefined }
}

/** Score, tokens and the estimated cost a run, before and after, for each skill. */
async function numbersOf(skills: ChangeSkill[], s: Store, installed: Set<string>) {
  const { profileFor } = await import('./skillAnalyse.ts')
  const score = (sk: ChangeSkill, files: SkillFile[]) => {
    if (!files.some((f) => f.path === 'SKILL.md')) return undefined
    const doc = { name: sk.name, source: sk.source, files }
    return scoreSkill(doc, checkSkill(doc, { all: [doc], installed, contracts: CONTRACTS })).overall
  }
  const co: Record<string, string[]> = {}
  for (const sk of skills) {
    const before = sk.files.flatMap((f) => (f.before === undefined ? [] : [{ path: f.path, text: f.before }]))
    const after = takenFiles(sk)
    sk.tokens = { before: loadTokens(before), after: loadTokens(after) }
    sk.score = {
      before: s.skills[`${sk.source}/${sk.name}`]?.score?.overall ?? score(sk, before),
      after: sk.kind === 'removed' ? undefined : score(sk, after),
    }
    const p = before.length ? await profileFor(sk.name, before).catch(() => undefined) : undefined
    if (p && p.runs) {
      sk.perRun = {
        before: p.perRun.usd,
        after: Math.max(0, p.perRun.usd + (sk.tokens.after - sk.tokens.before) * p.skillUsdPerToken),
        runs: p.perMonth.runs,
      }
      co[sk.name] = p.coLoaded.filter((c) => c.share >= 0.3).map((c) => c.name)
    }
  }
  return co
}

/** The sources a change asked for in words (the chat box) touches, when it names none: the focus skill's, those of the
 *  skills and sources the words name, else agent-skills (or the first source you own). Only the sources you own. */
export function pickSources(instruction: string, focus: string | undefined, s: Store = healthStore()): string[] {
  const owned = s.places.filter((p) => p.kind === 'source' && p.owned)
  const mine = new Set(owned.map((p) => p.key))
  const words = instruction.toLowerCase()
  const names = (n: string) =>
    new RegExp(`(^|[^\\w-])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w-])`).test(words)
  const picked = new Set<string>()
  for (const sk of Object.values(s.skills))
    if (mine.has(sk.place) && (sk.name === focus || names(sk.name.toLowerCase()))) picked.add(sk.place)
  for (const p of owned) if (names(p.key.toLowerCase()) || names(p.label.toLowerCase())) picked.add(p.key)
  if (picked.size) return [...picked]
  const first = owned.find((p) => /agent-skills/.test(p.key)) ?? owned[0]
  return first ? [first.key] : []
}

/** Start a change: its record now, the draft in the background (the page reads `drafting`, since when). */
export function startChange(
  b: { instruction: string; sources?: string[]; focus?: string },
  s: Store = healthStore(),
): Change {
  const instruction = b.instruction?.trim()
  if (!instruction) throw new Error('Say what to change')
  const asked = b.sources?.length ? b.sources : pickSources(instruction, b.focus, s)
  const sources = [...new Set(asked)].filter((k) => s.places.some((p) => p.key === k && p.kind === 'source'))
  if (!sources.length) throw new Error('Pick a source to change')
  const id = randomUUID().slice(0, 8)
  const c: Change = {
    id,
    title: instruction.split(/[.;\n]/)[0].slice(0, 60),
    instruction,
    ...(b.focus && { focus: b.focus }),
    sources,
    drafts: [],
    status: 'drafting',
    since: new Date().toISOString(),
    at: new Date().toISOString(),
  }
  s.changes[id] = c
  saveHealth()
  void draft(id, undefined, s).catch(() => {})
  onChange()
  return c
}
/** Redraft: the agent again, on the draft as it stands (stale: from the sources as they are now), with the owner's note. */
export function redraft(id: string, note: string | undefined, s: Store = healthStore()) {
  const c = need(id, s)
  if (c.status === 'drafting') throw new Error('It is drafting already')
  if (c.status === 'committed') {
    // its pull requests were all closed unmerged: it opens again, drafted afresh from the instruction on main as it is
    const srcs = Object.keys(c.commits ?? {})
    if (!srcs.length || !srcs.every((k) => c.settled?.[k] === 'dropped'))
      throw new Error('It landed already: start a new change')
    c.commits = undefined
    c.settled = undefined
    c.made = undefined
    c.stale = undefined
    c.reopened = true
  }
  c.status = 'drafting'
  c.since = new Date().toISOString()
  c.error = undefined
  saveHealth()
  void draft(id, note, s).catch(() => {})
  onChange()
  return c
}

/** One draft of a change: scratch clones, the agent, the diff grouped by skill, the checks. */
export async function draft(id: string, note: string | undefined, s: Store = healthStore()) {
  const c = need(id, s)
  if (drafting.has(id)) return
  drafting.add(id)
  const n = (c.drafts.at(-1)?.n ?? 0) + 1
  const work = join(CHANGES_DIR, id, `d${n}`)
  let made: Draft | undefined
  let failed: Error | undefined
  try {
    const ps = c.sources.map((k) => {
      const p = s.places.find((x) => x.key === k)
      if (!p || p.kind !== 'source') throw new Error(`${k} is no longer a skill source`)
      return p
    })
    const prev = c.drafts.at(-1)
    const fromPrev = !!prev && !c.stale && !c.reopened
    // a clash with main and no new words from the owner: the same draft onto main, only the clashing lines to settle
    const rebase = !!prev && !!c.stale?.conflict && !note?.trim()
    const scs: Scratch[] = []
    const clashes: string[] = []
    const left: string[] = []
    for (const p of ps) {
      const sc = await scratchOf(p, join(work, p.key))
      if (fromPrev) left.push(...(await layOver(sc, prev.skills)).map((x) => join(p.key, x)))
      if (rebase) clashes.push(...(await rebaseOnto(sc, prev.skills)).map((x) => join(p.key, x)))
      scs.push(sc)
    }
    const names = Object.values(s.skills).filter((k) => c.sources.includes(k.place))
    const budgetUsd = budgetOf(
      c.instruction + (note ?? ''),
      names.map((k) => k.name),
      c.focus,
    )
    const kept = keptApart(s)
    const apart = await Promise.all(scs.map(elsewhereIn))
    const back: string[] = [] // what the agent changed that is written elsewhere: put back
    const r = rebase
      ? clashes.length
        ? await agent({
            cwd: work,
            system: STANCE(kept),
            budgetUsd: 1.5,
            model: 'sonnet',
            prompt: settlePrompt(c.instruction, clashes),
          })
        : { costUsd: 0, text: '' }
      : await agent({
          cwd: work,
          system: STANCE(kept),
          budgetUsd,
          prompt: promptOf({
            instruction: c.instruction,
            focus: c.focus,
            note,
            redraft: fromPrev,
            left,
            sources: scs.map((sc) => ({
              folder: sc.place.key,
              label: sc.place.label,
              skills: sc.rel,
              list: names.filter((k) => k.place === sc.place.key).map((k) => ({ name: k.name, tokens: k.tokens })),
            })),
            generated: apart.flatMap((a) => a.generated),
            guides: apart.flatMap((a) => a.guides),
          }),
        })
    for (const x of clashes)
      if ((await readFile(join(work, x), 'utf8').catch(() => '')).includes('<<<<<<< draft'))
        throw new Error(`${x} still has a clash with main: redraft with a note`)
    // the draft: each source's diff against its base, by skill
    const skills: ChangeSkill[] = []
    const trees: Record<string, string[]> = {}
    const texts: Record<string, { path: string; text: string }[]> = {}
    for (const sc of scs) {
      const files = await diffOf(sc, back)
      const mine = groupBySkill(sc.place.key, files)
      for (const sk of mine) sk.skillHash = s.skills[`${sc.place.key}/${sk.name}`]?.hash
      skills.push(...mine)
      trees[sc.place.key] = await lsTree(sc)
      const touched = new Set(files.map((f) => f.path))
      texts[sc.place.key] = []
      for (const p of trees[sc.place.key].filter((x) => !touched.has(x) && isText(x)).slice(0, 2000)) {
        const text = await readFile(join(sc.skills, p), 'utf8').catch(() => undefined)
        if (text !== undefined && text.length < 300_000) texts[sc.place.key].push({ path: p, text })
      }
    }
    if (rebase) {
      // the owner's decisions kept: an edit that is still there keeps its Take/Skip, a skipped skill stays skipped
      const was = new Map(
        prev.skills.flatMap((sk) =>
          sk.hunks.filter((h) => h.decision).map((h) => [`${sk.source}/${sk.name}\n${editKey(h)}`, h.decision]),
        ),
      )
      for (const sk of skills) {
        sk.skip = prev.skills.find((x) => x.source === sk.source && x.name === sk.name)?.skip
        for (const h of sk.hunks) h.decision = was.get(`${sk.source}/${sk.name}\n${editKey(h)}`) ?? h.decision
      }
    }
    if (!skills.length && back.length)
      throw new Error(
        `Only files written elsewhere would change (${back.slice(0, 3).join(', ')}${back.length > 3 ? '…' : ''}): change them at their source`,
      )
    if (!skills.length)
      throw new Error(`The agent changed nothing${r.text ? `: ${answerOf(r.text).summary ?? ''}` : ''}`)
    const installed = new Set([
      ...Object.values(s.skills).map((k) => k.name),
      ...skills.filter((x) => x.kind === 'new').map((x) => x.name),
    ])
    const coLoaded = await numbersOf(skills, s, installed)
    const ctx: CheckCtx = {
      trees,
      outside: outsideOf(skills, texts),
      known: Object.values(s.skills)
        .filter((k) => !c.sources.includes(k.place))
        .map((k) => k.name),
      picks: picksNow(),
      paths: CONCIERGE_PATHS,
      coLoaded,
    }
    // (a rebased draft: the same title, summary and passages dropped on purpose as the draft it carries)
    const gone = rebase ? prev.checks.passages.filter((p) => p.dropped) : []
    const said = rebase
      ? { title: prev.title, summary: prev.summary, dropped: gone.map((p) => p.text) }
      : answerOf(r.text)
    const dropped = droppedBy(passagesOf(skills, ctx.outside.passages), said.dropped ?? [])
    const checks = checksOf(skills, ctx, dropped)
    for (const p of checks.passages)
      if (dropped.includes(p.id) && !p.to) p.dropped = gone.find((g) => g.text === p.text)?.dropped ?? 'agent'
    const d: Draft = {
      n,
      at: new Date().toISOString(),
      ...(note && { note }),
      ...(said.title && { title: String(said.title).slice(0, 60) }),
      ...(said.summary && { summary: String(said.summary).slice(0, 600) }),
      costUsd: r.costUsd,
      budgetUsd: rebase ? 1.5 : budgetUsd,
      base: Object.fromEntries(scs.map((sc) => [sc.place.key, sc.base])),
      skills,
      ctx,
      checks,
      dropped,
    }
    made = d
  } catch (e) {
    failed = e as Error
  }
  // the scratch clones go before the change reads as drafted: a Redraft clicked the moment it does starts its own under
  // the same folder, and a removal still running took that one's files from under it
  await rm(join(CHANGES_DIR, id), { recursive: true, force: true }).catch(() => {})
  if (made) {
    c.drafts = [...c.drafts, made].slice(-8)
    if (n === 1 && made.title) c.title = made.title
    c.status = 'ready'
    c.stale = undefined
    c.reopened = undefined
    c.carried = undefined
    c.error = undefined
  } else {
    c.status = c.drafts.length ? 'ready' : 'failed'
    c.error = failed?.message
  }
  drafting.delete(id)
  c.since = undefined
  saveHealth()
  onChange()
  if (failed) throw failed
}

// --- the owner's decisions -------------------------------------------------------------------------------------------

const need = (id: string, s: Store) => {
  const c = s.changes[id]
  if (!c) throw new Error(`No change ${id}`)
  return c
}
const latest = (c: Change) => {
  const d = c.drafts.at(-1)
  if (!d) throw new Error('Nothing is drafted yet')
  return d
}
/** The checks again, from the skills as decided now. */
function recheck(d: Draft) {
  for (const sk of d.skills)
    sk.tokens = { ...sk.tokens, after: sk.skip ? sk.tokens.before : loadTokens(takenFiles(sk)) }
  d.checks = checksOf(d.skills, d.ctx, d.dropped)
}
const editable = (c: Change) => {
  if (c.status === 'committed') throw new Error('It landed already')
  if (c.status === 'drafting') throw new Error('It is drafting: wait for the draft')
}
/** Take or skip edits of one skill. */
export function decideEdits(
  id: string,
  skill: string,
  ids: string[],
  decision: 'accept' | 'reject',
  s: Store = healthStore(),
) {
  const c = need(id, s)
  editable(c)
  const d = latest(c)
  const sk = d.skills.find((x) => `${x.source}/${x.name}` === skill || x.name === skill)
  if (!sk) throw new Error(`${skill} is not in this change`)
  const set = new Set(ids)
  for (const h of sk.hunks) if (set.has(h.id)) h.decision = decision
  recheck(d)
  saveHealth()
  onChange()
}
/** Take or skip a whole skill. */
export function decideSkill(id: string, skill: string, take: boolean, s: Store = healthStore()) {
  const c = need(id, s)
  editable(c)
  const d = latest(c)
  const sk = d.skills.find((x) => `${x.source}/${x.name}` === skill || x.name === skill)
  if (!sk) throw new Error(`${skill} is not in this change`)
  sk.skip = !take
  if (take && sk.hunks.every((h) => h.decision === 'reject')) for (const h of sk.hunks) delete h.decision
  recheck(d)
  saveHealth()
  onChange()
}
/** Mark a removed passage dropped on purpose (or not). */
export function markDropped(id: string, passage: string, dropped: boolean, s: Store = healthStore()) {
  const c = need(id, s)
  editable(c)
  const d = latest(c)
  d.dropped = dropped ? [...new Set([...d.dropped, passage])] : d.dropped.filter((x) => x !== passage)
  recheck(d)
  saveHealth()
  onChange()
}
/** A broken reference's fix applied in place (skillChangeCheck.ts fixRef): the draft's text for that file, then the checks.
 *  A feature's pick of a removed skill: its switch to the replacement, on (or off again), made when the change lands. */
export function fixReference(id: string, at: RefAt, s: Store = healthStore()) {
  const c = need(id, s)
  editable(c)
  const d = latest(c)
  const sw = !at.file && pickSwitch(d.skills, d.ctx, at)
  if (sw) {
    const { [sw.feature]: was, ...rest } = c.switches ?? {}
    c.switches = was === sw.to ? rest : { ...rest, [sw.feature]: sw.to }
    saveHealth()
    onChange()
    return
  }
  const added = fixRef(d.skills, d.ctx, at)
  if (added) added.skillHash = s.skills[`${added.source}/${added.name}`]?.hash
  recheck(d)
  saveHealth()
  onChange()
}
export function discard(id: string, s: Store = healthStore()) {
  const c = need(id, s)
  const srcs = Object.keys(c.commits ?? {})
  const closed = srcs.length > 0 && srcs.every((k) => c.settled?.[k] === 'dropped')
  if (c.status === 'committed' && !closed) throw new Error('It landed already: revert its PR on GitHub')
  c.status = 'discarded'
  saveHealth()
  onChange()
}

// --- landing ---------------------------------------------------------------------------------------------------------

/**
 * Land a change: per source repository, one commit on a branch of its own with every taken file, opened as a pull
 * request (its only way to main), through the publish gate. A file that changed upstream since the draft is refused.
 * Each touched skill's timeline then shows the version it makes (skillHealthRun.ts healthDetail).
 */
export async function land(id: string, s: Store = healthStore(), clone = editClone, again = false): Promise<Change> {
  const c = need(id, s)
  if (c.status !== 'ready') throw new Error(`This change is ${c.status}`)
  if (c.stale) throw new Error(`${c.stale.skills.join(', ')} changed since: redraft first`)
  const d = latest(c)
  const taken = d.skills.filter(takesAny)
  if (!taken.length) throw new Error('Nothing is taken')
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')
  const commits = { ...c.commits }
  for (const src of [...new Set(taken.map((x) => x.source))]) {
    if (commits[src]) continue // landed before a later source failed: not twice
    const place = s.places.find((p) => p.key === src)
    if (!place?.url || !place.owned) throw new Error(`Concierge can't push to ${place?.label ?? src}`)
    const mine = taken.filter((x) => x.source === src)
    const dir = await clone(place.url, editDir(place.url))
    const rel = (await exists(join(dir, 'skills'))) ? 'skills' : ''
    const files: { path: string; edit: (now: string) => string }[] = []
    const remove: { path: string; check: (now: string) => void }[] = []
    for (const sk of mine)
      for (const f of sk.files) {
        const after = takenText(sk, f)
        if (after === f.before) continue
        const path = join(rel, sk.name, f.path)
        const check = (now: string) => {
          if ((f.before ?? '') !== now) throw new Error(`${sk.name}/${f.path} changed since this was drafted: redraft`)
        }
        if (after === undefined) remove.push({ path, check })
        else
          files.push({
            path,
            edit: (now) => {
              check(now)
              return after
            },
          })
      }
    const msg = messageOf({ title: d.title ?? c.title, instruction: c.instruction }, mine)
    // a branch of its own: the same draft opened again within the minute (its pull request closed, or the one before
    // refused) found the first branch still there, and the push was refused in git's words
    let branch = `concierge/change-${c.id}-d${d.n}-${stamp}`
    const taken_ = (b: string) =>
      tryRun('git', ['-C', dir, 'rev-parse', '-q', '--verify', `refs/remotes/origin/${b}`], { timeout: 5000 })
    for (let i = 2; (await taken_(branch)).ok; i++) branch = `concierge/change-${c.id}-d${d.n}-${stamp}-${i}`
    try {
      const r = await withGrant('a change across skills you approved', () =>
        commitFiles({
          dir,
          files,
          remove,
          message: msg,
          branch,
          title: msg.split('\n')[0],
          body: msg.split('\n').slice(2).join('\n'),
          ghRepo: ghRepo(place.url!),
        }),
      )
      commits[src] = { ...r, repo: ghRepo(place.url) }
    } catch (e) {
      // main moved since the draft (the writable clone is fetched just now): carry the draft onto it with no model and
      // try once more; only a real conflict is left for Redraft
      if (!again && /changed since this was drafted/.test((e as Error).message)) {
        c.commits = commits
        c.stale = { at: new Date().toISOString(), skills: mine.map((x) => x.name) }
        await carryChanges(s, (_p, skill, path) => readFile(join(dir, rel, skill, path), 'utf8').catch(() => undefined))
        if (!c.stale) return land(id, s, clone, true)
        throw new Error(`${c.stale.skills.join(', ')} changed on main in a way the draft can't follow: redraft`)
      }
      c.commits = commits
      c.error = (e as Error).message
      saveHealth()
      onChange()
      throw e
    }
  }
  c.commits = commits
  c.status = 'committed'
  c.error = undefined
  // (the switches the owner asked for: only those the draft still offers, at once when the replacement is there already)
  if (c.switches)
    c.switches = Object.fromEntries(
      Object.entries(c.switches).filter(([f, to]) =>
        d.checks.refs.some((r) => r.kind === 'pick' && r.fix === to && pickSwitch(d.skills, d.ctx, r)?.feature === f),
      ),
    )
  applySwitches(s)
  saveHealth()
  onChange()
  return c
}

/**
 * A landed change's feature switches, made once the replacement skill is there (its PR merged and fetched, or it was
 * there already): before, the feature would point at a skill no source has yet. Said in the log; the switch is then done.
 */
export function applySwitches(s: Store = healthStore(), save = saveConfig) {
  const have = new Set(Object.values(s.skills).map((k) => k.name))
  for (const c of Object.values(s.changes)) {
    if (c.status !== 'committed' || !c.switches) continue
    if (Object.values(c.settled ?? {}).includes('dropped')) continue // (its PR closed: nothing to switch to)
    for (const [f, to] of Object.entries(c.switches)) {
      if (!have.has(to)) continue
      save({ skills: { ...config.skills, [f]: to } })
      const { [f]: _, ...rest } = c.switches
      c.switches = rest
      console.log(`skills: ${FEATURES[f as keyof typeof FEATURES]?.label ?? f} now uses ${to} (change ${c.id} landed)`)
    }
  }
}

// --- what the skill health run asks --------------------------------------------------------------------------------

/** After every check: an open change whose skills moved on upstream is stale (the owner redrafts it). */
export function staleChanges(s: Store = healthStore()) {
  let any = false
  for (const c of Object.values(s.changes)) {
    const st = staleSkills(c, (src, name) => s.skills[`${src}/${name}`]?.hash)
    if (st.length && !c.stale) {
      c.stale = { at: new Date().toISOString(), skills: st }
      any = true
    } else if (!st.length && c.stale && !c.stale.conflict) {
      // what made it stale is gone again (a leftover read as the source's, since cleaned): it is current
      c.stale = undefined
      any = true
    }
  }
  return any
}
// --- carrying a stale draft forward ----------------------------------------------------------------------------------

/** Three texts merged line by line as git does (`git merge-file`): the merged text, or undefined when they conflict. */
export async function merge3(base: string, ours: string, theirs: string): Promise<string | undefined> {
  if (ours === base || theirs === ours) return theirs
  if (theirs === base) return ours
  const dir = await mkdtemp(join(tmpdir(), 'concierge-merge-'))
  try {
    const [o, b, t] = ['ours', 'base', 'theirs'].map((n) => join(dir, n))
    await Promise.all([writeFile(o, ours), writeFile(b, base), writeFile(t, theirs)])
    const r = await tryRun('git', ['merge-file', '-p', '-q', o, b, t], { timeout: 20_000 })
    return r.ok ? r.stdout : undefined
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}
/** One file of the draft onto the source's text now (`now`, undefined: no such file there): what it becomes, or undefined
 *  when the two can't be joined without a model. A file that ends up the same on both sides changes nothing any more. */
async function carryFile(f: ChangeFile, now: string | undefined): Promise<ChangeFile | undefined> {
  if (now === f.before) return f
  if (now === f.after) return { path: f.path, before: now, after: now }
  if (f.before === undefined || f.after === undefined || now === undefined) return undefined
  const after = await merge3(f.before, f.after, now)
  return after === undefined ? undefined : { path: f.path, before: now, after }
}
// an edit is the same edit when it takes out and puts in the same lines in the same file (its id is where it sits)
const editKey = (h: ChangeSkill['hunks'][number]) => `${h.file}\n${h.old.join('\n')}\n\u0000${h.new.join('\n')}`
/** A skill of the draft carried onto its source as it is now: its files merged, every decision kept whose edit is still
 *  there; undefined on a conflict. */
export async function carrySkill(
  sk: ChangeSkill,
  read: (path: string) => Promise<string | undefined>,
): Promise<ChangeSkill | undefined> {
  const files: ChangeFile[] = []
  for (const f of sk.files) {
    const g = await carryFile(f, await read(f.path))
    if (!g) return undefined
    if (g.before !== g.after) files.push(g)
  }
  const was = new Map(sk.hunks.filter((h) => h.decision).map((h) => [editKey(h), h.decision]))
  const hunks = files.flatMap(hunksFor).map((h) => (was.has(editKey(h)) ? { ...h, decision: was.get(editKey(h)) } : h))
  const side = (k: 'before' | 'after') =>
    loadTokens(files.flatMap((f) => (f[k] !== undefined ? [{ path: f.path, text: f[k]! }] : [])))
  return { ...sk, files, hunks, tokens: { before: side('before'), after: side('after') } }
}
const readNow = (p: Place, skill: string, path: string) =>
  readFile(join(p.dir, skill, path), 'utf8').catch(() => undefined)
/**
 * After every check, no model: a stale change whose skills moved on upstream is carried onto them (a three-way merge of
 * each file: what the draft started from, the draft, the source now). Clean: the draft is updated in place, its decisions
 * kept, the checks run again, and it is no longer stale. A conflict: it stays stale (`conflict`), and Redraft is offered.
 */
export async function carryChanges(s: Store = healthStore(), read = readNow) {
  let any = false
  for (const c of Object.values(s.changes)) {
    if (!c.stale || c.stale.conflict || c.status !== 'ready') continue
    const d = c.drafts.at(-1)
    if (!d) continue
    const moved = new Set(c.stale.skills)
    const skills: ChangeSkill[] = []
    const clash: string[] = []
    let clean = true
    for (const sk of d.skills) {
      if (!moved.has(sk.name)) {
        skills.push(sk)
        continue
      }
      const p = s.places.find((x) => x.key === sk.source)
      const got = p && (await carrySkill(sk, (path) => read(p, sk.name, path)))
      if (!got) {
        clean = false
        clash.push(sk.name)
        continue
      }
      skills.push({ ...got, skillHash: s.skills[`${sk.source}/${sk.name}`]?.hash })
    }
    // (the owner may have redrafted or landed it meanwhile)
    if (c.status !== 'ready' || c.drafts.at(-1) !== d || !c.stale) continue
    any = true
    if (!clean) {
      // (only the skills that clash are named: the others carried cleanly)
      c.stale = { ...c.stale, conflict: true, skills: clash }
      continue
    }
    d.skills = skills
    recheck(d)
    c.carried = { at: new Date().toISOString(), skills: c.stale.skills }
    c.stale = undefined
    console.log(`skills: change ${c.id} carried onto the newer ${c.carried.skills.join(', ')}`)
  }
  if (any) {
    saveHealth()
    onChange()
  }
  return any
}

/** The hash a skill reads once a landed change is on its main: its taken files (sorted as a check reads them). */
export const resultHashOf = (sk: ChangeSkill) => {
  const files = takenFiles(sk).sort((a, b) =>
    a.path === 'SKILL.md' ? -1 : b.path === 'SKILL.md' ? 1 : a.path.localeCompare(b.path),
  )
  return hashOf(files.map((f) => `${f.path}\n${f.text}`).join('\n'))
}
/** The open change a skill is part of (the newest), with what it does to it. */
export function changeFor(key: string, s: Store = healthStore()) {
  const [src, ...rest] = key.split('/')
  const name = rest.join('/')
  for (const c of Object.values(s.changes).sort((a, b) => b.at.localeCompare(a.at))) {
    if (c.status === 'discarded' || c.status === 'failed') continue
    const sk = c.drafts.at(-1)?.skills.find((x) => x.source === src && x.name === name && takesAny(x))
    if (!sk) continue
    // landed (its text, or its PR merged however), or dropped: nothing open
    if (c.status === 'committed' && (s.skills[key]?.hash === resultHashOf(sk) || c.settled?.[src])) continue
    return { c, sk }
  }
}
/** Pseudo proposals for the version history: a landed change's version reads as approved, with its commit. */
export function changeProposals(key: string, s: Store = healthStore()) {
  const [src, ...rest] = key.split('/')
  const name = rest.join('/')
  return Object.values(s.changes).flatMap((c) => {
    const sk = c.drafts.at(-1)?.skills.find((x) => x.source === src && x.name === name)
    const commit = c.commits?.[src]
    return sk && commit && c.status === 'committed'
      ? [
          {
            resultHash: c.made?.[key] ?? resultHashOf(sk),
            commit,
            status: 'committed' as const,
            skillHash: sk.skillHash,
          },
        ]
      : []
  })
}

/**
 * Each landed change across skills, per source, settled by what became of its PR (skillLanding.ts): on main when every
 * skill it touched there carries its edits (a removed one: gone), or its PR merged, or its commit is on main; dropped
 * when its PR closed or its branch went while main doesn't carry it. A skill whose text carries it names that version.
 */
export async function settleChanges(
  now: (key: string) => { hash: string; files: { path: string; text: string }[] } | undefined,
  urlOf: (src: string) => string | undefined,
  probeOf: (sha: string) => Probe,
  s: Store = healthStore(),
) {
  for (const c of Object.values(s.changes)) {
    const d = c.drafts.at(-1)
    if (c.status !== 'committed' || !d) continue
    for (const [src, commit] of Object.entries(c.commits ?? {})) {
      if (c.settled?.[src]) continue
      const mine = d.skills.filter((x) => x.source === src && takesAny(x))
      const texts = mine.map((x) => ({ x, key: `${src}/${x.name}`, at: now(`${src}/${x.name}`) }))
      const all = texts.every((t) => (t.x.kind === 'removed' ? !t.at : !!t.at && carriedBy(t.x, t.at.files)))
      const r = await fateNow(commit, mine.length > 0 && all, probeOf(commit.sha), urlOf(src))
      if (r.fate === 'open') continue
      c.settled = { ...c.settled, [src]: r.fate }
      if (r.carried)
        for (const t of texts)
          if (t.at) {
            c.made = { ...c.made, [t.key]: t.at.hash }
            s.versions[t.key] = claim(s.versions[t.key] ?? [], t.at.hash, commit)
          }
    }
  }
}
/** A skill's taken edits in its text now: the hunks the change keeps of it. */
const carriedBy = (sk: ChangeSkill, files: { path: string; text: string }[]) => carried(sk.skip ? [] : sk.hunks, files)

// --- what the page reads ---------------------------------------------------------------------------------------------

const summaryOf = (c: Change) => {
  const d = c.drafts.at(-1)
  return {
    id: c.id,
    title: c.title,
    status: c.status,
    at: c.at,
    since: c.since,
    error: c.error,
    stale: c.stale,
    ...(c.carried && { carried: c.carried }),
    sources: c.sources,
    skills: d?.skills.map((x) => ({ name: x.name, kind: x.kind })) ?? [],
    costUsd: c.drafts.reduce((a, x) => a + x.costUsd, 0),
    ...(c.commits && { commits: c.commits }),
    ...(c.settled && { settled: c.settled }),
  }
}
export function changesView(s: Store = healthStore()) {
  return Object.values(s.changes)
    .filter((c) => c.status !== 'discarded')
    .sort((a, b) => b.at.localeCompare(a.at))
    .map(summaryOf)
}
export type ChangesView = ReturnType<typeof changesView>
/** One change in full: its latest draft (each skill's files before and after the decisions), the rows, the history. */
export function changeDetail(id: string, s: Store = healthStore()) {
  const c = need(id, s)
  const d = c.drafts.at(-1)
  const label = (k: string) => s.places.find((p) => p.key === k)?.label ?? k
  return {
    ...summaryOf(c),
    instruction: c.instruction,
    focus: c.focus,
    sourceLabels: Object.fromEntries(c.sources.map((k) => [k, label(k)])),
    owned: Object.fromEntries(c.sources.map((k) => [k, !!s.places.find((p) => p.key === k)?.owned])),
    drafts: c.drafts.map((x) => ({
      n: x.n,
      at: x.at,
      note: x.note,
      title: x.title,
      summary: x.summary,
      costUsd: x.costUsd,
      skills: x.skills.length,
    })),
    draft: d && {
      n: d.n,
      at: d.at,
      title: d.title,
      summary: d.summary,
      costUsd: d.costUsd,
      budgetUsd: d.budgetUsd,
      rows: rowsOf(d),
      // (each broken reference says whether its fix applies in place: a click on it, fixReference)
      checks: {
        ...d.checks,
        refs: d.checks.refs.map((r) => {
          if (r.ok || !r.fix || !canFix(d.skills, d.ctx, r)) return r
          const sw = r.kind === 'pick' ? pickSwitch(d.skills, d.ctx, r) : undefined
          return { ...r, canFix: true as const, ...(sw && { switching: c.switches?.[sw.feature] === sw.to }) }
        }),
      },
      skills: d.skills.map((sk) => ({
        key: `${sk.source}/${sk.name}`,
        name: sk.name,
        source: sk.source,
        kind: sk.kind,
        skip: !!sk.skip,
        splitFrom: sk.splitFrom,
        splitTo: sk.splitTo,
        tokens: sk.tokens,
        score: sk.score,
        hunks: sk.hunks,
        files: sk.files.map((f) => ({ path: f.path, before: f.before ?? '', after: takenText(sk, f) ?? '' })),
      })),
    },
  }
}
export type ChangeDetail = ReturnType<typeof changeDetail>
/** The sources a change may pick: each skill source the checks read, whether Concierge can land there. */
export const changeSources = (s: Store = healthStore()) =>
  s.places.filter((p) => p.kind === 'source').map((p) => ({ key: p.key, label: p.label, owned: p.owned }))
