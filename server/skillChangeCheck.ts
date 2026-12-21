// A change across skills (skillChange.ts runs it): one instruction, drafted by an agent in scratch clones of the skill
// sources, may create skills, edit many, move scripts and delete files. This file is its pure part: the worktree's diff
// grouped by skill (new skills first), each file as hunks to take or skip, and the checks the owner sees before any of
// it: every contract still produced (kept, moved into a skill the same runs load, stated by Concierge, or lost), nothing
// lost (every removed passage found again, or marked dropped), and every reference resolving (skill pointers, paths to
// moved scripts, Concierge's own picks and paths). No I/O.
import { posix } from 'node:path'
import { CONTRACTS } from './skillContracts.ts'
import { applyHunks, contractsOf, diffHunks, hashOf, loadTokens, skillRefs, type Hunk } from './skillHealth.ts'

/** One file of a skill: its text before and after the draft (undefined: absent on that side). */
export type ChangeFile = { path: string; before?: string; after?: string }
export type SkillKind = 'new' | 'changed' | 'removed'
export type ChangeSkill = {
  name: string
  source: string // the place key of its source
  kind: SkillKind
  files: ChangeFile[] // paths inside the skill's folder
  hunks: Hunk[]
  skip?: boolean // the whole skill left out of the change
  skillHash?: string // the skill as the checks read it when drafted: the change goes stale when it moves on
  splitFrom?: string[] // new: the skills its text came from
  splitTo?: string[] // changed or removed: the new skills it gave text to
  tokens: { before: number; after: number }
  score?: { before?: number; after?: number }
  perRun?: { before: number; after: number; runs: number } // estimated $ a run, from the cost profile
}
export type Passage = {
  id: string // the hash of its normalised text
  skill: string
  source: string
  file: string
  line: number
  text: string
  to?: string // the skill it is found in now
  dropped?: 'agent' | 'owner' // removed on purpose
}
export type ContractRow = {
  skill: string
  id: string
  label: string
  state: 'kept' | 'moved' | 'stated' | 'lost'
  to?: string
}
export type RefKind = 'skill' | 'path' | 'moved' | 'pick' | 'concierge'
export type RefRow = {
  skill: string
  file: string
  line: number
  ref: string
  kind: RefKind
  ok: boolean
  fix?: string
}
export type Checks = { contracts: ContractRow[]; passages: Passage[]; refs: RefRow[] }
/** What the checks need beyond the change itself, read once when the draft is made. */
export type CheckCtx = {
  trees: Record<string, string[]> // each source's files before (paths inside its skills folder)
  // passages found in files the change doesn't touch; refs there; and those files' text (`<source>|<skill>/<path>`), so a
  // reference fix can bring one into the change
  outside: { passages: Record<string, string>; refs: RefRow[]; texts?: Record<string, string> }
  known: string[] // skill and command names reachable outside these sources
  picks: { where: string; skill: string; feature?: string }[] // what Concierge picks: feature skills (`feature`: its key), slash commands
  paths: string[] // skill files Concierge names itself (`<skill>/scripts/…`)
  coLoaded?: Record<string, string[]> // skills the runs of a skill also load (cost profile)
}
export type Draft = {
  n: number
  at: string
  note?: string // the owner's note it was redrafted with
  title?: string
  summary?: string
  costUsd: number
  budgetUsd: number
  base: Record<string, string> // source → the commit drafted against
  skills: ChangeSkill[]
  ctx: CheckCtx
  checks: Checks
  dropped: string[] // passage ids marked dropped (the agent's and the owner's)
}
export type ChangeStatus = 'drafting' | 'ready' | 'failed' | 'committed' | 'discarded'
export type ChangeCommit = { sha: string; branch: string; base: string; pr?: string; repo?: string; files: string[] }
export type Change = {
  id: string
  title: string
  instruction: string
  focus?: string // the skill it was started from
  sources: string[] // place keys
  drafts: Draft[] // oldest first; the last is shown
  status: ChangeStatus
  since?: string // drafting since
  error?: string
  // its skills moved on upstream since the draft; `conflict`: carrying the draft onto them (skillChange.ts carryChanges)
  // could not be done without a model: Redraft
  stale?: { at: string; skills: string[]; conflict?: boolean }
  carried?: { at: string; skills: string[] } // carried onto its skills as they moved on, no model (said on its page)
  commits?: Record<string, ChangeCommit> // by source
  // features to switch to a removed skill's replacement once it lands (by feature key: the skill), the owner's click on the
  // pick's fix; applied when the replacement is there (skillChange.ts applySwitches)
  switches?: Record<string, string>
  // what became of each source's PR (skillLanding.ts): on main (however it got there), or dropped; and, by skill key, the
  // version that carries it when its text does
  settled?: Record<string, 'landed' | 'dropped'>
  reopened?: boolean // its PR closed, drafted again from the instruction (skillChange.ts redraft): not from the last draft
  made?: Record<string, string>
  at: string
}

// --- the diff, grouped by skill -----------------------------------------------------------------------------------

const TEXT = /\.(md|py|sh|ts|js|mjs|json|txt|ya?ml|toml)$/i
const MAIN = 'SKILL.md'
/** A file's hunks: a new file one addition, a deleted file one cut, a changed one per changed region. */
export function hunksFor(f: ChangeFile): Hunk[] {
  if (f.before === undefined && f.after !== undefined)
    return [
      {
        id: `change:${f.path}:new`,
        file: f.path,
        start: 1,
        old: [],
        new: f.after.replace(/\n$/, '').split('\n'),
        tag: 'edit',
        rule: 'change',
        why: 'New file',
      },
    ]
  if (f.after === undefined && f.before !== undefined)
    return [
      {
        id: `change:${f.path}:gone`,
        file: f.path,
        start: 1,
        old: f.before.replace(/\n$/, '').split('\n'),
        new: [],
        tag: 'cut',
        rule: 'change',
        why: 'Deleted',
      },
    ]
  if (f.before === f.after) return []
  return diffHunks(f.path, f.before ?? '', f.after ?? '', 'change', 'Changed')
}

/**
 * The draft's files of one source (paths inside its skills folder, both sides), grouped by skill: the first folder is
 * its name. A file at the folder's top is no skill's and is left out. New skills first, then changed, then removed.
 */
export function groupBySkill(source: string, files: ChangeFile[]): ChangeSkill[] {
  const by = new Map<string, ChangeFile[]>()
  for (const f of files) {
    const at = f.path.indexOf('/')
    if (at <= 0 || f.before === f.after) continue
    const name = f.path.slice(0, at)
    by.set(name, [...(by.get(name) ?? []), { ...f, path: f.path.slice(at + 1) }])
  }
  const order = { new: 0, changed: 1, removed: 2 }
  return [...by]
    .map(([name, fs]) => {
      const main = fs.find((f) => f.path === MAIN)
      const kind: SkillKind =
        main && main.before === undefined ? 'new' : main && main.after === undefined ? 'removed' : 'changed'
      const sorted = fs.sort((a, b) => (a.path === MAIN ? -1 : b.path === MAIN ? 1 : a.path.localeCompare(b.path)))
      return {
        name,
        source,
        kind,
        files: sorted,
        hunks: sorted.flatMap(hunksFor),
        tokens: { before: tokensOn(sorted, 'before'), after: tokensOn(sorted, 'after') },
      } satisfies ChangeSkill
    })
    .sort((a, b) => order[a.kind] - order[b.kind] || a.name.localeCompare(b.name))
}
const tokensOn = (fs: ChangeFile[], side: 'before' | 'after') =>
  loadTokens(fs.flatMap((f) => (f[side] !== undefined ? [{ path: f.path, text: f[side]! }] : [])))

/** A file's text once the decisions are in: undefined when it is absent then (a deletion taken, an addition skipped). */
export function takenText(sk: Pick<ChangeSkill, 'hunks' | 'skip'>, f: ChangeFile): string | undefined {
  const hs = sk.hunks.filter((h) => h.file === f.path)
  if (sk.skip || !hs.length) return f.before
  const taken = hs.filter((h) => h.decision !== 'reject')
  if (!taken.length) return f.before
  if (taken.length === hs.length) return f.after
  if (f.before === undefined || f.after === undefined) return f.after // one hunk: taken whole
  return applyHunks(f.before, hs).text
}
/** The skill's files as the change would leave them (absent ones out). */
export const takenFiles = (sk: ChangeSkill) =>
  sk.files.flatMap((f) => {
    const t = takenText(sk, f)
    return t === undefined ? [] : [{ path: f.path, text: t }]
  })
/** Whether anything of this skill is taken. */
export const takesAny = (sk: ChangeSkill) => !sk.skip && sk.hunks.some((h) => h.decision !== 'reject')

// --- nothing lost --------------------------------------------------------------------------------------------------

/** A passage compared as words: case, markdown marks, list markers and spacing ignored. */
export const norm = (t: string) =>
  t
    .toLowerCase()
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, ' ')
    .replace(/[`*_>#|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
const words = (t: string) =>
  new Set(
    norm(t)
      .split(' ')
      .map((w) => w.replace(/^[("']+|[)"'.,;:!?]+$/g, '')) // (a word that ends a sentence is the same word)
      .filter((w) => w.length > 2),
  )
/** How much of `a`'s words `b` has (0..1). */
const overlap = (a: Set<string>, b: Set<string>) => (a.size ? [...a].filter((w) => b.has(w)).length / a.size : 1)
const MIN = 30 // a passage shorter than this (a heading, a line of glue) is not checked
/** A markdown text's passages: blocks between blank lines (a fenced block whole), the frontmatter left out. */
export function passagesIn(text: string): { text: string; line: number }[] {
  const lines = text.split('\n')
  let i = 0
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1)
    if (end > 0) i = end + 1
  }
  const out: { text: string; line: number }[] = []
  let cur: string[] = [],
    start = i,
    fence = false
  const flush = () => {
    const t = cur.join('\n').trim()
    if (t && norm(t).length >= MIN) out.push({ text: t, line: start + 1 })
    cur = []
  }
  for (; i < lines.length; i++) {
    const l = lines[i]
    if (/^\s*```/.test(l)) fence = !fence
    if (!fence && !l.trim()) {
      flush()
      start = i + 1
      continue
    }
    if (!cur.length) start = i
    cur.push(l)
  }
  flush()
  return out
}

/** Files the draft deleted whose same content it added elsewhere: a moved script or reference (skill/path both sides). */
export function movesOf(skills: ChangeSkill[]): { from: string; to: string; source: string }[] {
  const added = new Map<string, string>()
  for (const sk of skills)
    for (const f of sk.files) {
      const now = takenText(sk, f)
      if (f.before === undefined && now !== undefined) added.set(`${sk.source}|${hashOf(now)}`, `${sk.name}/${f.path}`)
    }
  const out: { from: string; to: string; source: string }[] = []
  for (const sk of skills)
    for (const f of sk.files) {
      if (takenText(sk, f) !== undefined || f.before === undefined) continue
      const to = added.get(`${sk.source}|${hashOf(f.before)}`)
      if (to) out.push({ from: `${sk.name}/${f.path}`, to, source: sk.source })
    }
  return out
}

/**
 * Every passage the change removes (from a file it changes or deletes), each found again or not: in a new or changed
 * skill of the change (`to`), in a file it doesn't touch (`ctx.outside`), as a moved file, or marked dropped.
 */
export function passagesOf(
  skills: ChangeSkill[],
  outside: Record<string, string> = {},
  dropped: string[] = [],
): Passage[] {
  const live = skills.filter((s) => takesAny(s))
  const corpus = live
    .filter((s) => s.kind !== 'removed')
    .map((s) => ({
      name: s.name,
      text: norm(
        takenFiles(s)
          .map((f) => f.text)
          .join('\n\n'),
      ),
    }))
  const moved = new Map(movesOf(live).map((m) => [m.from, m.to.split('/')[0]]))
  const drop = new Set(dropped)
  const out: Passage[] = []
  for (const sk of live)
    for (const f of sk.files) {
      if (f.before === undefined) continue
      const now = takenText(sk, f)
      if (now === f.before) continue
      if (!/\.md$/i.test(f.path)) {
        // a script or data file: lost unless the same file came back elsewhere
        if (now !== undefined) continue
        const id = hashOf(`file:${sk.name}/${f.path}`)
        out.push({
          id,
          skill: sk.name,
          source: sk.source,
          file: f.path,
          line: 1,
          text: `${f.path} (the whole file)`,
          to: moved.get(`${sk.name}/${f.path}`),
          ...(drop.has(id) && { dropped: 'owner' as const }),
        })
        continue
      }
      const stays = norm(now ?? '')
      const here = passagesIn(now ?? '').map((x) => words(x.text))
      for (const p of passagesIn(f.before)) {
        const n = norm(p.text)
        if (stays.includes(n)) continue
        // edited in place (most of its words in one passage of the file now): an edit the diff shows, not a removal
        const w = words(p.text)
        if (here.some((x) => overlap(w, x) >= 0.8)) continue
        const id = hashOf(n)
        const to = corpus.find((c) => c.text.includes(n))?.name ?? outside[id]
        out.push({
          id,
          skill: sk.name,
          source: sk.source,
          file: f.path,
          line: p.line,
          text: p.text.slice(0, 400),
          ...(to && { to }),
          ...(!to && drop.has(id) && { dropped: 'owner' as const }),
        })
      }
    }
  return out
}
/** The agent's word on what it dropped on purpose (each the first words of a passage): the ids of those passages. */
export function droppedBy(passages: Passage[], said: string[]): string[] {
  const heads = said.map((s) => norm(s).slice(0, 60)).filter((s) => s.length >= 12)
  return passages.filter((p) => heads.some((h) => norm(p.text).startsWith(h))).map((p) => p.id)
}

/** Which new skills took text from which: from the passages found there and the files moved there. */
export function splitsOf(skills: ChangeSkill[], passages: Passage[]) {
  const fresh = new Set(skills.filter((s) => s.kind === 'new').map((s) => s.name))
  const from = new Map<string, Set<string>>()
  const add = (to: string, src: string) => {
    if (!fresh.has(to) || to === src) return
    from.set(to, new Set([...(from.get(to) ?? []), src]))
  }
  for (const p of passages) if (p.to) add(p.to, p.skill)
  for (const m of movesOf(skills)) add(m.to.split('/')[0], m.from.split('/')[0])
  for (const sk of skills) {
    sk.splitFrom = sk.kind === 'new' ? [...(from.get(sk.name) ?? [])].sort() : undefined
    const to = [...from].filter(([, s]) => s.has(sk.name)).map(([n]) => n)
    sk.splitTo = sk.kind !== 'new' && to.length ? to.sort() : undefined
  }
  return skills
}

// --- contracts -----------------------------------------------------------------------------------------------------

/** Names of new skills a text points at: `crit`, the `crit` skill, /crit. */
const pointsAt = (text: string, names: string[]) =>
  new Set([
    ...skillRefs(text).filter((r) => names.includes(r)),
    ...names.filter((n) => new RegExp('`/?' + n.replace(/[-]/g, '\\-') + '`').test(text)),
  ])

/**
 * Every contract a skill carried before, after the change: still there (kept), in a skill it points at or the same runs
 * load (moved), gone but stated by Concierge itself (stated), or gone (lost: Concierge reads it from that skill's runs).
 */
export function contractRows(skills: ChangeSkill[], coLoaded: Record<string, string[]> = {}): ContractRow[] {
  const live = skills.filter((s) => takesAny(s))
  const after = new Map(
    live
      .filter((s) => s.kind !== 'removed')
      .map((s) => [s.name, new Set(contractsOf({ name: s.name, source: s.source, files: takenFiles(s) }))]),
  )
  const names = [...after.keys()]
  const out: ContractRow[] = []
  for (const sk of live) {
    if (sk.kind === 'new') continue
    const before = contractsOf({
      name: sk.name,
      source: sk.source,
      files: sk.files.flatMap((f) => (f.before === undefined ? [] : [{ path: f.path, text: f.before }])),
    })
    const now = after.get(sk.name) ?? new Set<string>()
    const text = takenFiles(sk)
      .map((f) => f.text)
      .join('\n')
    const pointed = pointsAt(text, names)
    for (const id of before) {
      const c = CONTRACTS.find((x) => x.id === id)!
      if (now.has(id)) {
        out.push({ skill: sk.name, id, label: c.label, state: 'kept' })
        continue
      }
      // where it went: a skill of the change that now carries it, loaded by the same runs
      const to = names.find(
        (n) =>
          n !== sk.name &&
          after.get(n)!.has(id) &&
          (pointed.has(n) || coLoaded[sk.name]?.includes(n) || (sk.kind === 'removed' && sk.splitTo?.includes(n))),
      )
      out.push({
        skill: sk.name,
        id,
        label: c.label,
        state: to ? 'moved' : c.skillOwned ? 'lost' : 'stated',
        ...(to && { to }),
      })
    }
  }
  return out
}

// --- references ----------------------------------------------------------------------------------------------------

const PATH_REF =
  /`((?:\.\.\/)?(?:[a-z0-9][\w.-]*\/)?(?:scripts|references|assets|templates|examples|reference)\/[\w./-]+)`|\]\(((?!https?:|#|\/|mailto:)[\w./-]+\.md)\)/g
/** Each source's files after the change, from its files before and what the change takes. */
export function treeAfter(source: string, before: string[], skills: ChangeSkill[]): Set<string> {
  const t = new Set(before)
  for (const sk of skills.filter((s) => s.source === source))
    for (const f of sk.files) {
      const p = `${sk.name}/${f.path}`
      if (takenText(sk, f) === undefined) t.delete(p)
      else t.add(p)
    }
  return t
}
const skillNames = (tree: Iterable<string>) =>
  [...tree].filter((p) => /^[^/]+\/SKILL\.md$/.test(p)).map((p) => p.split('/')[0])

/**
 * Every reference the change could break: skills pointed at (by a new or changed line, or to a skill it removes), paths
 * to a skill's files (resolved in the tree after), the old paths of moved files anywhere, and Concierge's own picks and
 * paths. A row is `ok` when it resolves; a broken one names its fix when the change shows it (a moved file's new place,
 * a removed skill's replacement).
 */
export function refRows(skills: ChangeSkill[], ctx: CheckCtx): RefRow[] {
  const live = skills.filter((s) => takesAny(s))
  const out: RefRow[] = []
  const before = new Map(Object.entries(ctx.trees).map(([s, t]) => [s, new Set(t)]))
  const after = new Map([...before].map(([s, t]) => [s, treeAfter(s, [...t], skills)]))
  const known = new Set([...ctx.known, ...[...after.values()].flatMap(skillNames)])
  const fresh = live.filter((s) => s.kind === 'new').map((s) => s.name)
  const removed = live.filter((s) => s.kind === 'removed')
  const moves = movesOf(live)
  const movedTo = new Map(moves.map((m) => [m.from, m.to]))
  for (const sk of live) {
    if (sk.kind === 'removed') continue
    const tb = before.get(sk.source) ?? new Set<string>()
    const ta = after.get(sk.source) ?? new Set<string>()
    for (const f of sk.files) {
      const text = takenText(sk, f)
      if (text === undefined || !/\.md$/i.test(f.path)) continue
      const old = new Set((f.before ?? '').split('\n'))
      text.split('\n').forEach((line, i) => {
        const fresh_ = !old.has(line)
        for (const r of new Set([...skillRefs(line), ...pointsAt(line, fresh)])) {
          const gone = removed.some((x) => x.name === r)
          if (!fresh_ && !gone && known.has(r)) continue
          if (!fresh_ && !gone) continue // an old line's unknown name is the health check's finding, not this change's
          out.push({
            skill: sk.name,
            file: f.path,
            line: i + 1,
            ref: r,
            kind: 'skill',
            ok: known.has(r) && !gone,
            ...(gone && { fix: removed.find((x) => x.name === r)?.splitTo?.join(', ') }),
          })
        }
        for (const m of line.matchAll(PATH_REF)) {
          const ref = m[1] ?? m[2]
          const first = ref.split('/')[0]
          const at = ref.startsWith('../')
            ? posix.normalize(posix.join(sk.name, ref))
            : known.has(first) && !/^(?:scripts|references|assets|templates|examples|reference)$/.test(first)
              ? ref
              : posix.join(sk.name, posix.dirname(f.path), ref)
          if (ta.has(at)) {
            if (fresh_) out.push({ skill: sk.name, file: f.path, line: i + 1, ref, kind: 'path', ok: true })
            continue
          }
          if (!fresh_ && !tb.has(at)) continue // broken before the change: not this change's
          out.push({
            skill: sk.name,
            file: f.path,
            line: i + 1,
            ref,
            kind: movedTo.has(at) ? 'moved' : 'path',
            ok: false,
            ...(movedTo.has(at) && { fix: movedTo.get(at) }),
          })
        }
      })
    }
  }
  // a moved file's old path, named anywhere the change touches (whole: <skill>/scripts/x)
  for (const m of moves)
    for (const sk of live)
      for (const f of sk.files) {
        const text = takenText(sk, f)
        if (text === undefined) continue
        text.split('\n').forEach((line, i) => {
          if (line.includes(m.from) && !out.some((r) => r.skill === sk.name && r.file === f.path && r.line === i + 1))
            out.push({ skill: sk.name, file: f.path, line: i + 1, ref: m.from, kind: 'moved', ok: false, fix: m.to })
        })
      }
  // what Concierge picks or names: a removed skill, a moved or deleted file
  for (const p of ctx.picks) {
    const r = removed.find((x) => x.name === p.skill)
    if (r)
      out.push({
        skill: r.name,
        file: '',
        line: 0,
        ref: `${p.where}: ${p.skill}`,
        kind: 'pick',
        ok: false,
        fix: r.splitTo?.[0] ?? fresh[0],
      })
  }
  for (const path of ctx.paths) {
    const src = [...before].find(([, t]) => t.has(path))?.[0]
    if (!src || after.get(src)!.has(path)) continue
    out.push({
      skill: path.split('/')[0],
      file: '',
      line: 0,
      ref: `Concierge names ${path}`,
      kind: 'concierge',
      ok: false,
      ...(movedTo.has(path) && { fix: movedTo.get(path) }),
    })
  }
  // and the old paths in files the change doesn't touch, found when it was drafted (one the change took in since, by a
  // fix: read above as it is now)
  const held = (r: RefRow) => live.some((sk) => sk.name === r.skill && sk.files.some((f) => f.path === r.file))
  return [
    ...out,
    ...ctx.outside.refs.filter((r) => (r.kind !== 'moved' || moves.some((m) => m.from === r.ref)) && !held(r)),
  ]
}

/** Every check of a draft, from its skills as decided now. */
export function checksOf(skills: ChangeSkill[], ctx: CheckCtx, dropped: string[] = []): Checks {
  const passages = passagesOf(skills, ctx.outside.passages, dropped)
  splitsOf(skills, passages)
  return { passages, contracts: contractRows(skills, ctx.coLoaded), refs: refRows(skills, ctx) }
}

/**
 * What files the change doesn't touch say about it, read once when it is drafted: removed passages found there (by id:
 * the skill it is in), and old paths of moved files they still name.
 */
export function outsideOf(
  skills: ChangeSkill[],
  texts: Record<string, { path: string; text: string }[]>, // each source's other text files (paths inside its skills folder)
): CheckCtx['outside'] {
  const passages: Record<string, string> = {}
  const refs: RefRow[] = []
  const held: Record<string, string> = {}
  const removedNow = passagesOf(skills)
  const moves = movesOf(skills)
  for (const [src, files] of Object.entries(texts)) {
    const corpus = files.map((f) => ({ name: f.path.split('/')[0], path: f.path, text: f.text, n: norm(f.text) }))
    for (const p of removedNow.filter((x) => !x.to && x.source === src)) {
      const hit = corpus.find((c) => c.n.includes(norm(p.text)))
      if (hit) passages[p.id] = hit.name
    }
    for (const m of moves.filter((x) => x.source === src))
      for (const c of corpus)
        c.text.split('\n').forEach((line, i) => {
          if (!line.includes(m.from)) return
          held[`${src}|${c.path}`] = c.text
          refs.push({
            skill: c.name,
            file: c.path.slice(c.name.length + 1),
            line: i + 1,
            ref: m.from,
            kind: 'moved',
            ok: false,
            fix: m.to,
          })
        })
  }
  return { passages, refs, texts: held }
}

// --- a reference fixed in place ------------------------------------------------------------------------------------

export type RefAt = Pick<RefRow, 'skill' | 'file' | 'line' | 'ref'>
const wordRe = (name: string) => new RegExp(`(?<![\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'g')
/**
 * A broken reference the click on its fix can mend: one the checks show now with a single fix (a moved file's new place,
 * a removed skill's one replacement), in a file the change holds or one it read when drafted. Its file's text as the
 * change leaves it, the line rewritten, and where it lives.
 */
function fixPlan(skills: ChangeSkill[], ctx: CheckCtx, at: RefAt) {
  const row = refRows(skills, ctx).find(
    (r) => !r.ok && r.skill === at.skill && r.file === at.file && r.line === at.line && r.ref === at.ref,
  )
  if (!row?.fix || !row.file || row.fix.includes(',') || !['moved', 'path', 'skill'].includes(row.kind)) return
  const sk = skills.find((x) => takesAny(x) && x.name === row.skill && x.files.some((f) => f.path === row.file))
  const f = sk?.files.find((x) => x.path === row.file)
  const key = sk ? undefined : Object.keys(ctx.outside.texts ?? {}).find((k) => k.endsWith(`|${row.skill}/${row.file}`))
  const text = sk && f ? takenText(sk, f) : key ? ctx.outside.texts![key] : undefined
  if (text === undefined) return
  const lines = text.split('\n')
  const line = lines[row.line - 1] ?? ''
  // a skill by its name; a whole path as written; a path inside its own skill, relative to the file, else whole
  const fixed =
    row.kind === 'skill'
      ? line.replace(wordRe(row.ref), row.fix)
      : line.replaceAll(
          row.ref,
          movesOf(skills).some((m) => m.from === row.ref) || !row.fix.startsWith(`${row.skill}/`)
            ? row.fix
            : posix.relative(posix.join(row.skill, posix.dirname(row.file)), row.fix),
        )
  if (fixed === line) return
  lines[row.line - 1] = fixed
  return { row, sk, f, source: key?.split('|')[0], before: text, after: lines.join('\n') }
}
/** A feature's pick of a skill the change removes, with its one replacement: the feature can switch to it when it lands. */
export function pickSwitch(skills: ChangeSkill[], ctx: CheckCtx, at: RefAt) {
  if (at.file || at.line) return
  const row = refRows(skills, ctx).find((r) => r.kind === 'pick' && r.skill === at.skill && r.ref === at.ref)
  const p = ctx.picks.find((x) => x.feature && `${x.where}: ${x.skill}` === at.ref && x.skill === at.skill)
  return row?.fix && !row.fix.includes(',') && p?.feature ? { feature: p.feature, to: row.fix } : undefined
}
/** Whether a reference's fix applies in place (fixRef), or switches a feature when the change lands (pickSwitch). */
export const canFix = (skills: ChangeSkill[], ctx: CheckCtx, at: RefAt) =>
  !!(at.file ? fixPlan(skills, ctx, at) : pickSwitch(skills, ctx, at))
/**
 * Apply a reference's fix in place: the file, as the change leaves it now, with that line rewritten, becomes the change's
 * text for it (its edits made again from it, all taken; the rest as decided). A file the change doesn't touch joins it,
 * under its skill (in the change already, or a new changed one). The skill it joined, when it is new to the change.
 */
export function fixRef(skills: ChangeSkill[], ctx: CheckCtx, at: RefAt): ChangeSkill | undefined {
  const p = fixPlan(skills, ctx, at)
  if (!p) throw new Error('That fix no longer applies: redraft with a note')
  if (p.sk && p.f) {
    const f = p.f
    f.after = p.after
    const sk = p.sk
    sk.hunks = sk.files.flatMap((x) => (x === f ? hunksFor(x) : sk.hunks.filter((h) => h.file === x.path)))
    return
  }
  const there = skills.find((x) => x.name === p.row.skill && x.source === p.source)
  if (there) {
    if (there.skip) throw new Error(`Take ${there.name} first`)
    const f: ChangeFile = { path: p.row.file, before: p.before, after: p.after }
    there.files.push(f)
    there.hunks.push(...hunksFor(f))
    return
  }
  const added = groupBySkill(p.source!, [{ path: `${p.row.skill}/${p.row.file}`, before: p.before, after: p.after }])[0]
  skills.push(added)
  return added
}

// --- what a change is now --------------------------------------------------------------------------------------------

/** The skills an open change holds whose text moved on since it was drafted (or a new skill's name now taken). */
export function staleSkills(c: Change, now: (source: string, name: string) => string | undefined): string[] {
  const d = c.drafts.at(-1)
  if (!d || c.status !== 'ready') return []
  return d.skills
    .filter((s) => (s.kind === 'new' ? now(s.source, s.name) !== undefined : now(s.source, s.name) !== s.skillHash))
    .map((s) => s.name)
}

/** How a skill's timeline names what the change does to it. */
export function noteOf(sk: Pick<ChangeSkill, 'kind' | 'splitFrom' | 'splitTo'>) {
  if (sk.kind === 'new') return sk.splitFrom?.length ? `new, split from ${sk.splitFrom.join(', ')}` : 'new'
  if (sk.kind === 'removed') return sk.splitTo?.length ? `removed, folded into ${sk.splitTo.join(', ')}` : 'removed'
  return sk.splitTo?.length ? `split out to ${sk.splitTo.map((s) => `\`${s}\``).join(', ')}` : 'changed'
}

/** A commit message for one source: the title, then each skill with what happens to it, then the instruction. */
export function messageOf(c: Pick<Change, 'title' | 'instruction'>, skills: ChangeSkill[]) {
  const names = skills.map((s) => s.name)
  return `${`${c.title}: ${names.join(', ')}`.slice(0, 100)}\n\n${skills.map((s) => `- ${s.name}: ${noteOf(s)}`).join('\n')}\n\n${c.instruction.trim()}\n\nDrafted and approved in Concierge (Skills).`
}

/** One line per skill for the page: each check's word on it. */
export function rowsOf(d: Draft) {
  return d.skills.map((s) => {
    const cs = d.checks.contracts.filter((x) => x.skill === s.name)
    const refs = d.checks.refs.filter((x) => x.skill === s.name)
    const lost = d.checks.passages.filter((p) => p.skill === s.name && !p.to && !p.dropped)
    return {
      name: s.name,
      source: s.source,
      kind: s.kind,
      skip: !!s.skip,
      note: noteOf(s),
      contracts: cs.some((x) => x.state === 'lost') ? 'lost' : cs.some((x) => x.state === 'moved') ? 'moved' : 'ok',
      lost: lost.length,
      broken: refs.filter((r) => !r.ok).length,
      tokens: s.tokens,
      score: s.score,
      perRun: s.perRun,
      edits: s.hunks.length,
      taken: s.skip ? 0 : s.hunks.filter((h) => h.decision !== 'reject').length,
    }
  })
}

export const isText = (p: string) => TEXT.test(p)
