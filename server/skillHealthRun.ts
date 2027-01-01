// Skill health, run: reads every place a skill comes from (each skill source, your ~/.claude/skills, the plugins you
// installed), checks each skill with the rules (skillHealth.ts), keeps the findings per source commit, and keeps one
// proposal per skill pending until you approve it on the page. Approved: a commit on a branch of a source we own
// (skillCommit.ts), or a local override for one we don't (skillOverride.ts). Runs after every fetch, and on demand.
import { lstat, readdir, readFile, readlink, rename, stat, mkdir } from 'node:fs/promises'
import { commandFiles } from './commandFiles.ts'
import { config, saveConfig } from './config.ts'
import { homedir } from 'node:os'
import { basename, dirname, join, relative } from 'node:path'
import { CLAUDE_HOME, CONCIERGE_SKILLS, refreshSkills } from './agentHome.ts'
import { STATE_DIR } from './paths.ts'
import { skillSources, sourceSlug, sourceSyncs, localCheckouts, shadowedBy } from './setup.ts'
import { CONTRACTS } from './skillContracts.ts'
import {
  applyHunks,
  checkSkill,
  contractCheck,
  contractsOf,
  diffHunks,
  divergedCopies,
  guardHunks,
  hashOf,
  hunkDiff,
  proposalOf,
  RULES,
  loadTokens,
  type Copy,
  type Finding,
  type Hunk,
  type SkillDoc,
  type SkillFile,
} from './skillHealth.ts'
import { scoreAfter, scoreSkill } from './skillScore.ts'
import { blobsIn, isStale, noteProposal, recordVersion, type Version } from './skillVersions.ts'
import {
  HEALTH_DIR,
  healthStore,
  pruneBlobs,
  readBlob,
  saveBlob,
  saveHealth,
  type Place,
  type Proposal,
  type SkillHealth,
  type Store,
  yours,
  NOT_YOURS,
} from './skillHealthStore.ts'
import { applySkillLayers, patched, removedSkills } from './skillOverride.ts'
import { withGrant } from './publish.ts'
import { canPush, commitFiles, editClone, revertCommit, tryRun } from './skillCommit.ts'
import { applySwitches, carryChanges, changeFor, changeProposals, settleChanges, staleChanges } from './skillChange.ts'
import { settleProposal, type Probe } from './skillLanding.ts'
import { GENERATED_WHY, isGenerated } from './skillGenerated.ts'
import { noteOf } from './skillChangeCheck.ts'
import { settleOwnCopies } from './skillCopies.ts'
import { mayPublish as mayPublishTested } from './skillEval.ts'

const SOURCES_DIR = join(STATE_DIR, 'skill-sources')
const EDITS_DIR = join(STATE_DIR, 'skill-edits')
const MY_SKILLS = join(homedir(), '.claude', 'skills')
/** The writable clone of a source we own, where approved changes are committed. */
export const editDir = (url: string) => join(EDITS_DIR, sourceSlug(url))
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

/** A source as you named it ("Personal", "Work"), else its repository (owner/name). */
export const sourceName = (url: string) =>
  config.sourceNames?.[url]?.trim() ||
  url
    .replace(/^https?:\/\/(www\.)?github\.com\//, '')
    .replace(/^git@github\.com:/, '')
    .replace(/\.git$/, '')
const sameRepo = (a: string, b: string) => {
  const r = (u: string) => (u.match(/github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/)?.[1] ?? u).toLowerCase()
  return r(a) === r(b)
}
/**
 * Where a skill of yours (~/.claude/skills/<name>, a command file) really lives: a link into a checkout, or a file a
 * checkout tracks, is that checkout's repository (`home`, its link); neither is local, for Move into… to offer a source.
 */
export async function homeOf(at: string): Promise<{ local?: true; home?: string }> {
  const { realpath } = await import('node:fs/promises')
  const real = await realpath(at).catch(() => at)
  const dir = (await stat(real).catch(() => undefined))?.isDirectory() ? real : dirname(real)
  const tracked = await tryRun('git', ['-C', dir, 'ls-files', '--error-unmatch', '--', real], { timeout: 5000 })
  if (!tracked.ok) return (await lstat(at).catch(() => undefined))?.isSymbolicLink() ? {} : { local: true }
  const url = await tryRun('git', ['-C', dir, 'remote', 'get-url', 'origin'], { timeout: 5000 })
  return url.ok && url.stdout.trim() ? { home: url.stdout.trim() } : {}
}

// --- where skills come from --------------------------------------------------------------------------------------

/** Can Concierge push to this source? GitHub's word on our permission, else a dry-run push from the writable clone. */
export async function ownedOf(url: string, s: Store = healthStore()): Promise<boolean> {
  const hit = s.owned[url]
  if (hit && Date.now() - hit.at < 24 * 3600_000) return hit.owned
  let owned = false
  const repo = ghRepo(url)
  const gh = repo
    ? await tryRun('gh', ['api', `repos/${repo}`, '--jq', '.permissions.push'], { timeout: 20_000 })
    : undefined
  if (gh?.ok) owned = gh.stdout.trim() === 'true'
  else if (gh && hit) owned = hit.owned
  else if (await exists(join(editDir(url), '.git'))) owned = await canPush(editDir(url))
  // GitHub didn't answer: as it last said, and asked again in an hour
  s.owned[url] = { owned, at: Date.now() - (gh && !gh.ok ? 23 * 3600_000 : 0) }
  return owned
}

/** Whether a source is someone else's, so its new versions wait (skillWait.ts): one you can't push to. */
export async function outsideOf(url: string, dir: string): Promise<boolean> {
  if (ghRepo(url)) return !(await ownedOf(url))
  // not on GitHub: asked of the clone, once a day (a folder on this machine is yours)
  if (/^(\/|\.|~|file:)/.test(url)) return false
  const hit = pushable.get(url)
  if (hit && Date.now() - hit.at < 24 * 3600_000) return !hit.ok
  const ok = await canPush(dir)
  pushable.set(url, { ok, at: Date.now() })
  return !ok
}
const pushable = new Map<string, { ok: boolean; at: number }>()

const skillsIn = async (root: string) => ((await exists(join(root, 'skills'))) ? join(root, 'skills') : root)
const gitHead = (dir: string) =>
  tryRun('git', ['-C', dir, 'rev-parse', 'HEAD'], { timeout: 5000 }).then((r) => (r.ok ? r.stdout.trim() : ''))

/** The places a skill comes from, each with what it is at now. */
export async function places(s: Store = healthStore()): Promise<Place[]> {
  const out: Place[] = []
  for (const url of skillSources()) {
    const owned = await ownedOf(url, s)
    // read from Concierge's clone of the source, fetched every 10 minutes: what main has. Never from the writable clone
    // (skill-edits): it is fetched only when something is written, so a draft based on it started from an older main
    const root = join(SOURCES_DIR, sourceSlug(url))
    if (!(await exists(root))) continue
    out.push({
      key: sourceSlug(url),
      kind: 'source',
      label: sourceName(url),
      url,
      dir: await skillsIn(root),
      commit: (await gitHead(root)) || 'unknown',
      owned,
    })
  }
  if (await exists(MY_SKILLS)) {
    const names = (await readdir(MY_SKILLS).catch(() => [] as string[])).filter((n) => !n.startsWith('.'))
    const marks = await Promise.all(
      names.map(
        async (n) => `${n}:${(await stat(join(MY_SKILLS, n, 'SKILL.md')).catch(() => undefined))?.mtimeMs ?? 0}`,
      ),
    )
    out.push({
      key: 'mine',
      kind: 'mine',
      label: '~/.claude/skills',
      dir: MY_SKILLS,
      commit: hashOf(marks.join()),
      owned: false,
    })
  }
  const installed = await readFile(join(CLAUDE_HOME, 'plugins', 'installed_plugins.json'), 'utf8').then(
    (t) =>
      Object.entries(
        (JSON.parse(t) as { plugins?: Record<string, { installPath?: string; version?: string }[]> }).plugins ?? {},
      ),
    () => [] as [string, { installPath?: string; version?: string }[]][],
  )
  for (const [name, v] of installed) {
    const dir = v[0]?.installPath && join(v[0].installPath, 'skills')
    if (!dir || !(await exists(dir))) continue
    out.push({
      key: `plugin:${name}`,
      kind: 'plugin',
      label: name,
      dir,
      commit: v[0].version ?? basename(v[0].installPath!),
      owned: false,
    })
  }
  return out
}

const TEXT = /\.(md|py|sh|ts|js|mjs|json|txt|ya?ml|toml)$/i
/** A skill's text files (SKILL.md first), two folders deep at most. */
export async function readSkill(dir: string): Promise<SkillFile[]> {
  const out: SkillFile[] = []
  const walk = async (d: string, depth: number) => {
    for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue
      const at = join(d, e.name)
      const st = await stat(at).catch(() => undefined)
      if (st?.isDirectory() && depth < 2) await walk(at, depth + 1)
      else if (st?.isFile() && TEXT.test(e.name) && st.size < 300_000)
        out.push({ path: relative(dir, at), text: await readFile(at, 'utf8').catch(() => '') })
    }
  }
  await walk(dir, 0)
  return out.sort((a, b) => (a.path === 'SKILL.md' ? -1 : b.path === 'SKILL.md' ? 1 : a.path.localeCompare(b.path)))
}
async function docsOf(p: Place): Promise<SkillDoc[]> {
  const names = (await readdir(p.dir).catch(() => [] as string[])).filter((n) => !n.startsWith('.')).sort()
  const docs = await Promise.all(
    names.map(async (name) => {
      const dir = join(p.dir, name)
      if (await exists(join(dir, 'SKILL.md')))
        return [{ name, source: p.key, files: await readSkill(dir) } satisfies SkillDoc]
      // a folder of skills (a plugin's skills/<group>/<name>): one level down
      const inner = (await readdir(dir).catch(() => [] as string[])).filter((n) => !n.startsWith('.')).sort()
      return (
        await Promise.all(
          inner.map(async (n) =>
            (await exists(join(dir, n, 'SKILL.md')))
              ? [
                  {
                    name: n,
                    source: p.key,
                    rel: `${name}/${n}`,
                    files: await readSkill(join(dir, n)),
                  } satisfies SkillDoc,
                ]
              : [],
          ),
        )
      ).flat()
    }),
  )
  // a skill source's commands (commands/<name>.md, one file each) and its organization's skills (org-skills/<name>): checked
  // and proposed like its skills, under the same source; a name its skills/ has already is that skill
  const extra: SkillDoc[] = []
  // (yours too: ~/.claude/commands beside ~/.claude/skills)
  if (p.kind !== 'plugin') {
    const root = basename(p.dir) === 'skills' ? dirname(p.dir) : p.dir
    const have = new Set(docs.flat().map((d) => d.name))
    const org = join(root, 'org-skills')
    for (const n of (await readdir(org).catch(() => [] as string[])).filter((n) => !n.startsWith('.')).sort())
      if (!have.has(n) && (await exists(join(org, n, 'SKILL.md')))) {
        have.add(n)
        extra.push({ name: n, source: p.key, rel: relative(p.dir, join(org, n)), files: await readSkill(join(org, n)) })
      }
    const cmds = join(root, 'commands')
    for (const f of (await readdir(cmds).catch(() => [] as string[]))
      .filter((f) => f.endsWith('.md') && !f.startsWith('.'))
      .sort()) {
      const name = f.slice(0, -3)
      if (have.has(name)) continue
      have.add(name)
      extra.push({ name, source: p.key, rel: relative(p.dir, cmds), file: f, files: await commandFiles(cmds, f) })
    }
  }
  return [...docs.flat(), ...extra]
}
/** A checked skill's folder (a command's: its commands folder). */
const dirOf = (p: Place, sk: { name: string; rel?: string }) => join(p.dir, sk.rel ?? sk.name)
/** A checked skill's files, as they are now (a command: its file and the ones it names beside it). */
const readOf = (p: Place, sk: { name: string; rel?: string; file?: string }) =>
  sk.file ? commandFiles(dirOf(p, sk), sk.file) : readSkill(dirOf(p, sk))

/** Every skill of a place, read whole: the set review reads them together (skillSetRun.ts). */
export async function setDocs(place: string, s: Store = healthStore()): Promise<SkillDoc[]> {
  const p = s.places.find((x) => x.key === place)
  if (!p) return []
  const out: SkillDoc[] = []
  // what the set could change: not a generated skill
  for (const sk of Object.values(s.skills).filter((k) => k.place === place && !k.generated))
    out.push({ name: sk.name, source: place, files: await readOf(p, sk).catch(() => []) })
  return out.filter((d) => d.files.length).sort((a, b) => a.name.localeCompare(b.name))
}

// --- the check -----------------------------------------------------------------------------------------------------

let running: Promise<void> | undefined
const analysing = new Map<string, string | undefined>() // key → its error once failed
const analysedSince = new Map<string, string>() // key → when its analysis started (the page shows the time it takes)
let lastError: string | undefined
/** The last Check for updates: when it ran, whether it runs now, and what it changed (one line per skill). */
export type UpdateRun = { at: string; running?: boolean; changes: string[]; error?: string }
let updateRun: UpdateRun | undefined
/** What changed between two readings of the versions: "review-pr: v3 → v4", "new-skill: new", "old-skill: removed". */
export function versionChanges(
  before: Record<string, { name: string; n?: number }>,
  after: Record<string, { name: string; n?: number }>,
): string[] {
  const out: string[] = []
  for (const [k, a] of Object.entries(after)) {
    const b = before[k]
    if (!b) out.push(`${a.name}: new`)
    else if (a.n !== b.n) out.push(`${a.name}: v${b.n ?? '?'} → v${a.n ?? '?'}`)
  }
  for (const [k, b] of Object.entries(before)) if (!after[k]) out.push(`${b.name}: removed upstream`)
  return out.sort()
}
const versionsNow = (s: Store) =>
  Object.fromEntries(Object.values(s.skills).map((k) => [k.key, { name: k.name, n: s.versions[k.key]?.at(-1)?.n }]))
/** Check for updates: the sources fetched now (setup.ts, the ten-minute path), checked, and what changed kept. */
export async function checkForUpdates(fetchNow: () => Promise<void>, s: Store = healthStore()) {
  if (updateRun?.running) return updateRun
  const before = versionsNow(s)
  updateRun = { at: new Date().toISOString(), running: true, changes: [] }
  onChange()
  try {
    await fetchNow()
    await checkAll(true)
    updateRun = { at: new Date().toISOString(), changes: versionChanges(before, versionsNow(s)) }
  } catch (e) {
    updateRun = { at: new Date().toISOString(), changes: [], error: (e as Error).message }
  }
  onChange()
  return updateRun
}
let onChange: () => void = () => {}
/** Told when the findings or proposals change (the server sends the page its view again). */
export const whenHealthChanges = (f: () => void) => {
  onChange = f
}

/** Your ~/.claude copies of the owned sources' skills, settled (skillCopies.ts); true when an entry changed. */
const settleCopiesNow = (ps: Place[], s: Store) =>
  settleOwnCopies(ps, s, { read: readSkill, prState: (url) => probe.pr(url) }).catch((e: Error) => {
    console.warn('skill copies:', e.message)
    return false
  })

/** Check every place (skipped where its commit and the set around it are as last checked, unless `force`). */
export function checkAll(force = false): Promise<void> {
  running ??= runCheck(force)
    .then(
      () => {
        lastError = undefined
        for (const f of afterCheck) f()
      },
      (e: Error) => {
        lastError = e.message
        console.warn('skill health:', e.message)
      },
    )
    .finally(() => {
      running = undefined
      onChange()
    })
  return running
}

const READING = 'commands with their references, generated ones apart, those of others for safety only' // changed when a check reads skills differently: every one read again
async function runCheck(force: boolean, s: Store = healthStore()) {
  let ps = await places(s)
  // your copies of an owned source's skills settled first (skillCopies.ts): what is read below is what then runs
  if (await settleCopiesNow(ps, s)) ps = await places(s)
  const docs = new Map(await Promise.all(ps.map(async (p) => [p.key, await docsOf(p)] as const)))
  const ctxKey = hashOf([READING, ...ps.map((p) => `${p.key}@${p.commit}`)].join())
  const agents = ps.filter((p) => p.kind !== 'plugin').flatMap((p) => docs.get(p.key) ?? [])
  // what a skill may name: every skill read, and the commands of your ~/.claude and of the plugins
  const commands = await Promise.all(
    [
      join(homedir(), '.claude', 'commands'),
      ...ps.filter((p) => p.kind === 'plugin').map((p) => join(dirname(p.dir), 'commands')),
    ].map((d) =>
      readdir(d).then(
        (fs) => fs.filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)),
        () => [] as string[],
      ),
    ),
  )
  const installed = new Set([...[...docs.values()].flat().map((d) => d.name), ...commands.flat()])
  const skills: Record<string, SkillHealth> = {}
  for (const p of ps) {
    const ck = `${p.key}@${p.commit}`
    const hit = s.cache[ck]
    if (
      !force &&
      hit &&
      Object.values(hit).every((x) => (x as SkillHealth & { ctx?: string }).ctx === ctxKey && (x.score || !yours(p)))
    ) {
      Object.assign(skills, hit)
      continue
    }
    const mine = docs.get(p.key) ?? []
    const all = p.kind === 'plugin' ? [...agents, ...mine] : agents
    const out: Record<string, SkillHealth> = {}
    for (const d of mine) {
      const key = `${p.key}/${d.name}`
      const findings = checkSkill(d, { all, installed, contracts: CONTRACTS }).filter(
        (f) => yours(p) || RISKY.has(f.rule),
      )
      const prev = s.skills[key]
      const hash = skillHashOf(d.files)
      if (prev && prev.hash !== hash) findings.unshift(...contractCheck(prev.contracts, d))
      const where = p.kind === 'mine' ? await homeOf(join(dirOf(p, d), d.file ?? '')) : {}
      out[key] = Object.assign(
        {
          key,
          name: d.name,
          place: p.key,
          ...where,
          hash,
          tokens: loadTokens(d.files),
          files: d.files.map((f) => f.path),
          ...(isGenerated(d.files) && { generated: true }),
          ...(d.rel && { rel: d.rel }),
          ...(d.file && { file: d.file }),
          findings,
          contracts: contractsOf(d),
        },
        { ctx: ctxKey },
      )
    }
    s.cache[ck] = out
    Object.assign(skills, out)
  }
  s.places = ps
  carryHistory(s.skills, skills, s)
  s.skills = skills
  await copiesOf(ps, docs, s)
  await settleAll(ps, docs, s) // committed changes: on main by now (however they got there), dropped, or still coming
  versionAll(ps, docs, s)
  proposeAll(ps, docs, s)
  staleChanges(s) // a change across skills whose skills moved on upstream: stale (skillChange.ts)
  await carryChanges(s) // …and carried onto them when the draft merges cleanly; on a conflict the owner redrafts
  applySwitches(s) // a landed change's feature switches, once the replacement skill is there
  holdNew(ps, s)
  s.at = new Date().toISOString()
  saveHealth()
}

/**
 * A skill that moved (to another source, or its source renamed: its key's place changed) is the same skill: its history
 * and its proposal follow it to the new key, once, when the old key is gone and exactly one new key has its name. Two
 * sources that both have it keep two histories; nothing moves back and forth.
 */
export function carryHistory(
  before: Record<string, { name: string }>,
  after: Record<string, { name: string }>,
  s: Pick<Store, 'versions' | 'proposals' | 'gone'>,
) {
  const lost = Object.keys(before).filter((k) => !after[k])
  const fresh = Object.keys(after).filter((k) => !before[k] && !s.versions[k])
  for (const old of lost) {
    const name = before[old].name
    const to = fresh.filter((k) => after[k].name === name)
    if (to.length !== 1 || lost.filter((k) => before[k].name === name).length !== 1) continue
    const k = to[0]
    if (s.versions[old]) s.versions[k] = s.versions[old]
    delete s.versions[old]
    delete s.gone[old]
    const p = s.proposals[old]
    if (p) {
      delete s.proposals[old]
      if (p.status === 'pending') s.proposals[k] = { ...p, key: k, place: k.split('/')[0] }
    }
  }
}

/** A skill's hash, as a check takes it: every file it ships, path and text. */
export const skillHashOf = (files: SkillFile[]) => hashOf(files.map((f) => `${f.path}\n${f.text}`).join('\n'))
const applyText = (t: string, hs: Hunk[]) => applyHunks(t, hs).text
/** What a version keeps of its text: what an agent reads (markdown and scripts), for a later diff. */
const blobOf = (files: SkillFile[]) => files.filter((f) => /\.(md|py|sh|ts|js|mjs)$/i.test(f.path))

/**
 * Every skill scored (its findings are complete now, diverged copies included), and its history moved on: the same
 * text refreshes its version, new text is a new one, kept with its text. Histories of skills that are gone go too.
 */
function versionAll(ps: Place[], docs: Map<string, SkillDoc[]>, s: Store) {
  const at = new Date().toISOString()
  for (const p of ps)
    for (const d of docs.get(p.key) ?? []) {
      const key = `${p.key}/${d.name}`
      const sk = s.skills[key]
      if (!sk) continue
      if (yours(p)) sk.score = scoreSkill(d, sk.findings)
      if (d.file && d.files.length > 1) rereadCommand(key, sk, d, s)
      // a landed change across skills names the version it made, as an approved proposal does
      const mine = [
        ...Object.values(s.proposals).filter((x) => x.key === key),
        ...(changeProposals(key, s) as unknown as Proposal[]),
      ]
      const r = recordVersion(
        s.versions[key],
        { hash: sk.hash, commit: p.commit, tokens: sk.tokens, score: sk.score, at },
        mine,
      )
      s.versions[key] = yours(p) ? r.list : r.list.map((v) => ({ ...v, overall: undefined, axes: {} }))
      if (r.changed) saveBlob(sk.hash, blobOf(d.files))
    }
  // a skill gone from every source keeps its history, said as removed upstream, for 90 days
  const now = Date.now()
  for (const k of Object.keys(s.versions))
    if (!s.skills[k] && !s.gone[k]) s.gone[k] = { name: k.slice(k.indexOf('/') + 1), place: k.split('/')[0], at }
  for (const [k, g] of Object.entries(s.gone))
    if (s.skills[k] || now - Date.parse(g.at) > 90 * 864e5) {
      delete s.gone[k]
      if (!s.skills[k]) delete s.versions[k]
    }
  pruneBlobs(blobsIn(s.versions))
}
/** A proposal's event in its skill's history, as it stands now. */
const note = (p: Proposal, s: Store) => {
  if (s.versions[p.key]) s.versions[p.key] = noteProposal(s.versions[p.key], p)
}
/**
 * A command checked before its references were read with it: the same text under its new hash, not a new version, and
 * its pending proposal goes on, scored again without the findings that only said those files were missing.
 */
function rereadCommand(key: string, sk: SkillHealth, d: SkillDoc, s: Store) {
  const alone = skillHashOf(d.files.slice(0, 1))
  const last = s.versions[key]?.at(-1)
  if (last?.hash !== alone) return
  last.hash = sk.hash
  saveBlob(sk.hash, blobOf(d.files))
  const p = s.proposals[key]
  if (p?.skillHash !== alone) return
  p.skillHash = sk.hash
  if (p.status !== 'pending') return
  p.after = afterOf(d, p, s)
  const plan = p.plan
  if (!plan) return
  const open = new Set(sk.findings.map((f) => f.edit))
  plan.steps = plan.steps.filter((x) => x.kind !== 'finding' || x.hunks.length || open.has(x.title))
  if (plan.projection) {
    const all = Math.max(plan.projection.all, p.after.overall)
    plan.projection = { ...plan.projection, now: sk.score!.overall, edits: p.after.overall, all }
    if (plan.plateau) plan.plateau.overall = all
  }
}

/** The score once a proposal's taken edits are in. */
const afterOf = (d: SkillDoc, p: Pick<Proposal, 'hunks'>, s: Store) =>
  scoreAfter(d, s.skills[`${d.source}/${d.name}`]?.findings ?? [], p.hunks, applyText)

/** For every skill with mechanical hunks: its pending proposal (kept as it is while the skill is the same). */
function proposeAll(ps: Place[], docs: Map<string, SkillDoc[]>, s: Store) {
  // what the checks proposed for a skill that isn't yours goes (an analysis was paid for: it stays, in case GitHub only
  // said for a while that a source of yours isn't)
  for (const [k, pr] of Object.entries(s.proposals))
    if (pr.status === 'pending' && pr.origin !== 'model' && ps.some((p) => p.key === pr.place && !yours(p)))
      delete s.proposals[k]
  for (const p of ps) {
    if (p.kind === 'mine' || !yours(p)) continue
    for (const d of docs.get(p.key) ?? []) {
      const key = `${p.key}/${d.name}`
      const sk = s.skills[key]
      const was = s.proposals[key]
      const base = Object.fromEntries(d.files.map((f) => [f.path, hashOf(f.text)]))
      // made against text the skill no longer has: stale, said on the version it was made for, and made again below
      if (was && !was.stale && isStale(was, sk.hash, base)) {
        was.stale = { at: new Date().toISOString(), was: was.skillHash ?? '' }
        note(was, s)
      }
      const same = was && !was.stale && Object.entries(was.base).every(([f, h]) => base[f] === h)
      if (same && was.origin !== 'rules') continue // a model's or a copy's proposal stays until the skill changes
      if (was && ['committed', 'reverted'].includes(was.status) && same) continue
      if (was?.status === 'overridden') continue // the override is re-applied on the skill as it is (skillOverride.ts)
      const prop = proposalOf(d, sk.findings)
      const live = prop.hunks.filter((h) => h.tag !== 'keep')
      if (!live.length) {
        if (was && was.status === 'pending' && was.origin === 'rules') delete s.proposals[key]
        continue
      }
      if (same && was) {
        // the same skill: decisions made on its hunks stay
        const said = new Map(was.hunks.map((h) => [h.id, h.decision]))
        was.hunks = prop.hunks.map((h) => ({ ...h, ...(said.get(h.id) && { decision: said.get(h.id) }) }))
        was.tokensAfter = prop.tokensAfter
        was.skillHash ??= sk.hash
        was.after = afterOf(d, was, s)
        continue
      }
      supersede(key, s)
      s.proposals[key] = {
        key,
        name: d.name,
        place: p.key,
        owned: p.owned,
        base: Object.fromEntries([...new Set(prop.hunks.map((h) => h.file))].map((f) => [f, base[f]])),
        hunks: prop.hunks,
        origin: 'rules',
        status: 'pending',
        tokensBefore: prop.tokensBefore,
        tokensAfter: prop.tokensAfter,
        skillHash: sk.hash,
        at: new Date().toISOString(),
      }
      s.proposals[key].after = afterOf(d, s.proposals[key], s)
    }
  }
  // every proposal on its version: a copy's (made before the scores) gets its hash and its score after here
  for (const pr of Object.values(s.proposals)) {
    const sk = s.skills[pr.key]
    const d = (docs.get(pr.place) ?? []).find((x) => x.name === pr.name)
    if (sk && d && pr.status === 'pending' && !pr.stale) {
      pr.skillHash ??= sk.hash
      pr.after ??= afterOf(d, pr, s)
    }
    note(pr, s)
  }
  // a proposal for a skill that is gone goes too, unless it was committed (its record stays)
  for (const [k, pr] of Object.entries(s.proposals)) if (!s.skills[k] && pr.status === 'pending') delete s.proposals[k]
}

// --- copies of one skill in several places -------------------------------------------------------------------------

/** How your copy of a skill was settled (skillCopies.ts), by its name. */
export const settledCopy = (name: string, s: Store = healthStore()) =>
  Object.values(s.copySettle).find((c) => c.name === name)

/** When a file last changed: its last commit, or its own time when it has edits not committed (or no git). */
async function changedAt(file: string): Promise<number> {
  const dir = dirname(file)
  const st = await tryRun('git', ['-C', dir, 'status', '--porcelain', '--', basename(file)], { timeout: 5000 })
  if (st.ok && !st.stdout.trim()) {
    const r = await tryRun('git', ['-C', dir, 'log', '-1', '--format=%ct', '--', basename(file)], { timeout: 5000 })
    if (r.ok && r.stdout.trim()) return Number(r.stdout.trim()) * 1000
  }
  return (await stat(file).catch(() => undefined))?.mtimeMs ?? 0
}
/** Other clones on disk of an owned source, and the folders your ~/.claude/skills links point into. */
async function otherClones(ps: Place[]): Promise<{ where: string; dir: string }[]> {
  const out = new Map<string, string>()
  const repos = new Set(ps.flatMap((p) => (p.url ? [ghRepo(p.url)?.toLowerCase()] : [])).filter(Boolean))
  for (const [repo, dirs] of await localCheckouts().catch(() => new Map<string, string[]>()))
    if (repos.has(repo)) for (const d of dirs) out.set(await skillsIn(d), d.replace(homedir(), '~'))
  for (const n of await readdir(MY_SKILLS).catch(() => [] as string[])) {
    const to = await readlink(join(MY_SKILLS, n)).catch(() => '')
    if (to) out.set(dirname(to), dirname(dirname(to)).replace(homedir(), '~'))
  }
  for (const p of ps) out.delete(p.dir)
  return [...out].map(([dir, where]) => ({ where, dir }))
}
async function copiesOf(ps: Place[], docs: Map<string, SkillDoc[]>, s: Store) {
  const list: Copy[] = []
  const seen = new Set<string>()
  const add = async (name: string, where: string, dir: string, owned: boolean) => {
    const file = join(dir, name, 'SKILL.md')
    const real = await import('node:fs/promises').then((f) => f.realpath(file).catch(() => file))
    if (seen.has(real)) return
    seen.add(real)
    const text = await readFile(file, 'utf8').catch(() => undefined)
    if (text !== undefined) list.push({ name, where, path: join(dir, name), text, at: await changedAt(real), owned })
  }
  const names = new Set(
    ps.filter((p) => p.kind !== 'plugin').flatMap((p) => (docs.get(p.key) ?? []).map((d) => d.name)),
  )
  for (const p of ps.filter((x) => x.kind !== 'plugin'))
    for (const d of docs.get(p.key) ?? []) await add(d.name, p.label, p.dir, p.owned)
  // Concierge's own shallow clone of an owned source we read from the writable one
  for (const p of ps.filter((x) => x.owned && x.url)) {
    const shallow = await skillsIn(join(SOURCES_DIR, sourceSlug(p.url!)))
    if (shallow !== p.dir) for (const n of names) await add(n, `Concierge's clone of ${p.label}`, shallow, false)
  }
  for (const c of await otherClones(ps)) for (const n of names) await add(n, c.where, c.dir, false)
  const div = divergedCopies(list)
  // a copy settled on its own takes its "newest copy" proposal with it: the copy is linked now, or its edits are a PR
  for (const [k, pr] of Object.entries(s.proposals)) {
    const c = pr.origin === 'copies' && pr.status === 'pending' ? settledCopy(pr.name, s) : undefined
    if (c && c.fate !== 'blocked') delete s.proposals[k]
  }
  s.copies = div.map((d) => ({
    name: d.name,
    newest: { where: d.newest.where, path: d.newest.path },
    stale: d.stale.map((x) => ({ where: x.where, path: x.path })),
  }))
  for (const d of div) {
    // generated: its newest text is where the tool writes it, and reaches the source from there
    if (ps.some((p) => s.skills[`${p.key}/${d.name}`]?.generated)) continue
    const ownedPlace = ps.find((p) => p.owned && (docs.get(p.key) ?? []).some((x) => x.name === d.name))
    const target = ownedPlace ?? ps.find((p) => yours(p) && (docs.get(p.key) ?? []).some((x) => x.name === d.name))
    // settled on its own (skillCopies.ts: linked, or its edits out as a PR): no finding, nothing waits on you
    const settled = settledCopy(d.name, s)
    if (settled && settled.fate !== 'blocked') continue
    const sk = target && s.skills[`${target.key}/${d.name}`]
    if (sk && !sk.findings.some((f) => f.rule === 'diverged-copy')) sk.findings.push(d.finding)
    // a proposal that brings the newest into the owned source, unless the owned copy is the newest
    if (!ownedPlace || d.newest.path === join(ownedPlace.dir, d.name)) continue
    const key = `${ownedPlace.key}/${d.name}`
    const was = s.proposals[key]
    const from = await readSkill(d.newest.path)
    const to = (docs.get(ownedPlace.key) ?? []).find((x) => x.name === d.name)!
    const base = Object.fromEntries(to.files.map((f) => [f.path, hashOf(f.text)]))
    if (
      was &&
      was.origin === 'copies' &&
      was.from === d.newest.where &&
      Object.entries(was.base).every(([f, h]) => base[f] === h)
    )
      continue
    const hunks: Hunk[] = []
    for (const f of from.filter((x) => /\.(md|py|sh)$/i.test(x.path))) {
      const now = to.files.find((x) => x.path === f.path)?.text ?? ''
      if (now !== f.text) hunks.push(...diffHunks(f.path, now, f.text, 'diverged-copy', `As in ${d.newest.where}`))
    }
    if (!hunks.length) continue
    const after = loadTokens(from)
    s.proposals[key] = {
      key,
      name: d.name,
      place: ownedPlace.key,
      owned: true,
      base: Object.fromEntries([...new Set(hunks.map((h) => h.file))].map((f) => [f, base[f] ?? hashOf('')])),
      hunks,
      origin: 'copies',
      from: d.newest.where,
      status: 'pending',
      tokensBefore: sk?.tokens ?? 0,
      tokensAfter: after,
      summary: `Brings ${d.name} as ${d.newest.where} has it (the newest of ${d.stale.length + 1} copies) into ${ownedPlace.label}.`,
      at: new Date().toISOString(),
    }
  }
}

// --- held at install -----------------------------------------------------------------------------------------------

const RISKY = new Set(['concierge-conflict', 'contract-removed'])
/**
 * A skill of a source we don't own that comes in (a new source, or a fetch that changed it) with a high finding is held:
 * left out of the agents' folder until you allow it or pick the default instead. What the first check finds is only
 * flagged (nothing you already ran is taken away). Plugins can't be held, only flagged.
 */
function holdNew(ps: Place[], s: Store) {
  const first = !s.baselined
  for (const sk of Object.values(s.skills)) {
    const p = ps.find((x) => x.key === sk.place)
    if (!p || p.kind !== 'source' || p.owned) continue
    const high = sk.findings.filter((f) => f.severity === 'high' && RISKY.has(f.rule))
    const ok = s.allowed[`${sk.name}@${sk.hash}`]
    if (!high.length || ok) {
      if (s.held[sk.name]?.place === sk.place && (!high.length || ok)) delete s.held[sk.name]
      continue
    }
    if (first) {
      s.allowed[`${sk.name}@${sk.hash}`] = new Date().toISOString()
      continue
    }
    if (s.held[sk.name]?.hash === sk.hash) continue
    s.held[sk.name] = {
      name: sk.name,
      place: sk.place,
      at: new Date().toISOString(),
      hash: sk.hash,
      why: high.map((f) => f.why.split('. ')[0]),
    }
  }
  s.baselined ??= new Date().toISOString()
}

/** After a fetch (setup.ts sourceClone): check what changed, then lay the removed, held and patched skills over. */
export async function afterFetch() {
  await checkAll().catch(() => {})
  await applySkillLayers().catch((e: Error) => console.warn('skill layers:', e.message))
}

// --- the model pass --------------------------------------------------------------------------------------------------

// what to propose, the prompt and its pricing live in skillAnalyse.ts: here only its seam into the proposals

type AnalyseAsk = (
  prompt: string,
  schema: object,
  system: string,
  budget: number,
  model: string,
) => Promise<{ out: import('./skillAnalyse.ts').ModelOut; costUsd: number }>
let analyseAsk: AnalyseAsk | undefined
/** Tests: the model Analyse asks (unset: the gateway's). */
export const useAnalyseAsk = (f?: AnalyseAsk) => {
  analyseAsk = f
}

/**
 * Whether Analyse may run on a skill: always, on the text it reads now, except while a committed change of it is out
 * as a pull request and not on main yet (a new proposal would be made against the text that PR replaces).
 */
export function canAnalyse(
  p: Proposal | undefined,
  hashNow?: string,
  generated?: boolean,
): { ok: boolean; why?: string } {
  if (generated) return { ok: false, why: GENERATED_WHY }
  if (p?.status === 'committed' && !p.landed && !(p.resultHash && p.resultHash === hashNow))
    return { ok: false, why: 'Its pull request is still open: Analyse again once it lands' }
  return { ok: true }
}
/** The same, for a skill as it is now: only ever one of yours. */
export function mayAnalyse(key: string, s: Store = healthStore()): { ok: boolean; why?: string } {
  const sk = s.skills[key]
  if (sk && !yours(s.places.find((p) => p.key === sk.place))) return { ok: false, why: NOT_YOURS }
  return canAnalyse(s.proposals[key], sk?.hash, sk?.generated)
}
/** The committed change of a skill: its proposal, or the one a newer proposal took the place of. */
export const committedOf = (key: string, s: Store = healthStore()) => {
  const p = s.proposals[key]
  return p && ['committed', 'reverted'].includes(p.status) ? p : s.superseded[key]
}
/** A committed change about to be replaced by a newer proposal: kept aside, still settled and revertable. */
function supersede(key: string, s: Store) {
  const was = s.proposals[key]
  if (was && ['committed', 'reverted'].includes(was.status) && was.commit) s.superseded[key] = was
}

/** Whether an analysis runs now (the page's or Concierge's own): never two at once. */
export const analysingNow = () => [...analysing.values()].some((e) => e === undefined)
/** Told after every check (skillAuto.ts: Analyse on its own). */
const afterCheck: (() => void)[] = []
export const whenChecked = (f: () => void) => {
  afterCheck.push(f)
}

/** Whether the owner's words can be worked on now: said at once, since the work itself is in the background. */
export function mayWish(key: string, s: Store = healthStore()) {
  if (!s.skills[key]) throw new Error('This skill is not checked yet: Check for updates first')
  if (analysing.has(key) && analysing.get(key) === undefined)
    throw new Error('It is being analysed now: ask again when that is done')
  const may = mayAnalyse(key, s)
  if (!may.ok) throw new Error(may.why)
}

/**
 * A model pass over one skill: edits as hunks, guarded so no contract the skill must produce is cut. `wish`: the owner's own
 * words for this skill (the chat box): only that is done, and it joins the change already waiting instead of replacing it.
 */
export async function analyse(key: string, s: Store = healthStore(), wish = '') {
  if (analysing.has(key) && analysing.get(key) === undefined) return
  const may = mayAnalyse(key, s)
  if (!may.ok) throw new Error(may.why)
  analysing.set(key, undefined)
  analysedSince.set(key, new Date().toISOString())
  onChange()
  try {
    const sk = s.skills[key]
    const p = s.places.find((x) => x.key === sk?.place)
    if (!sk || !p) throw new Error(`No skill ${key}: check again`)
    const read = await readOf(p, sk)
    const A = await import('./skillAnalyse.ts')
    // (the skill's text, and each script a finding is in: an edit can only be written for what is read)
    const files = A.analysisFiles(read, sk.findings)
    const contracts = CONTRACTS.map(
      (c) =>
        `- ${c.label}: ${c.format}${c.skillOwned ? ' (the skill must keep it: its own script writes it)' : ` (Concierge states it in ${c.stated}: a copy here may go)`}`,
    ).join('\n')
    const { haiku } = await import('./ask.ts')
    const findings = A.findingsText(sk.findings)
    // the findings the rules have no edit for: a pass that leaves one without an edit (or a why) gets a second
    const need = sk.findings.flatMap((f, i) => (f.hunks?.length ? [] : [i + 1]))
    const doc0 = { name: sk.name, source: p.key, files: read }
    const r = await A.analyseSkill(
      { name: sk.name, label: p.label, tokens: sk.tokens },
      files,
      contracts,
      findings,
      analyseAsk ?? ((q, sc, sy, b, m) => haiku<import('./skillAnalyse.ts').ModelOut>(q, sc, sy, b, m)),
      undefined,
      A.balanceOf(sk.score, sk.findings),
      (o, hs) => A.leftOf(o, need, scoreAfter(doc0, sk.findings, guardHunks(hs), applyText).overall),
      wish,
    )
    const { out, costUsd } = r
    const hunks: Hunk[] = r.hunks
    if (wish && !hunks.some((h) => h.tag !== 'keep'))
      throw new Error(`No edit does that: ${out.summary ?? wish}`.slice(0, 200))
    const rules = (
      s.proposals[key]?.origin === 'rules'
        ? s.proposals[key].hunks
        : proposalOf({ name: sk.name, source: p.key, files }, sk.findings).hunks
    ).filter((h) => h.tag !== 'keep')
    const { addsShout, planOf } = await import('./skillPlan.ts')
    const meets = (a: Hunk, b: Hunk) =>
      a.file === b.file &&
      b.start < a.start + Math.max(1, a.old.length) &&
      a.start < b.start + Math.max(1, b.old.length)
    // an edit that adds MUST, NEVER and the like is not offered: the models are capable, rules are removed, not added
    const model = hunks.filter((h) => !addsShout(h))
    const kept = rules.filter((r) => !hunks.some((m) => meets(m, r)))
    // a finding the rules had no edit for: the model's own, written in the same pass (one that meets another edit goes)
    const fixed = (out.fixes ?? []).flatMap((fx) => {
      const f = sk.findings[fx.finding - 1]
      if (!f || f.hunks?.length) return []
      return A.hunksOf(fx.edits ?? [], files, f.why, `fix:${fx.finding}`).filter(
        (h) => !addsShout(h) && ![...model, ...kept].some((m) => meets(m, h)),
      )
    })
    // the change waiting on this same text, when the owner asks for one thing more: its edits stay, but for what the new ones meet
    const was = s.proposals[key]
    const joined = wish && was?.status === 'pending' && was.skillHash === sk.hash ? was : undefined
    if (joined) {
      const mine = A.holdBack(guardHunks(A.dedupe(model)), files)
      const all = [...mine, ...joined.hunks.filter((h) => !mine.some((m) => m.id === h.id || meets(m, h)))]
      const live = new Set(all.map((h) => h.id))
      const steps = (joined.plan?.steps ?? [])
        .map((x) => ({
          ...x,
          had: x.hunks.length,
          hunks: x.hunks.filter((id) => live.has(id) && !mine.some((m) => m.id === id)),
        }))
        .filter((x) => !x.had || x.hunks.length)
        .map(({ had: _, ...x }) => x)
      Object.assign(joined, {
        hunks: all,
        origin: 'model',
        tokensAfter: loadTokens(files, all),
        costUsd: (joined.costUsd ?? 0) + costUsd,
        at: new Date().toISOString(),
        ...(joined.plan && {
          plan: {
            ...joined.plan,
            steps: [
              {
                id: `ask:${Date.now().toString(36)}`,
                kind: 'edit' as const,
                title: wish.replace(/\s+/g, ' ').slice(0, 100),
                why: out.summary,
                confidence: 1,
                hunks: mine.map((h) => h.id),
              },
              ...steps,
            ],
          },
        }),
      })
      joined.after = afterOf(doc0, joined, s)
      saveHealth()
      analysing.delete(key)
      return
    }
    // (what no edit may take away: a script's stop, an example: held back, shown as kept)
    const all = A.holdBack(guardHunks(A.dedupe([...model, ...(wish ? [] : kept), ...(wish ? [] : fixed)])), files)
    const fixes = Object.fromEntries(
      (out.fixes ?? []).map((fx) => [
        fx.finding - 1,
        {
          hunks: all.filter((h) => h.id.startsWith(`fix:${fx.finding}:`)).map((h) => h.id),
          ...(fx.none && { none: fx.none.slice(0, 160) }),
        },
      ]),
    )
    const before = loadTokens(files)
    const after = loadTokens(files, all)
    supersede(key, s)
    s.proposals[key] = {
      key,
      name: sk.name,
      place: p.key,
      owned: p.owned,
      base: Object.fromEntries(files.map((f) => [f.path, hashOf(f.text)])),
      hunks: all,
      origin: 'model',
      status: 'pending',
      tokensBefore: before,
      tokensAfter: after,
      summary: out.summary,
      costUsd,
      skillHash: sk.hash,
      at: new Date().toISOString(),
    }
    const levers = A.leversOf(out, all, files, r.profile)
    const analysis = A.analysisOf(levers, r)
    const doc = { name: sk.name, source: p.key, files: read }
    Object.assign(s.proposals[key], {
      summary: A.summaryOf(out, levers, analysis),
      levers,
      analysis,
      plan: planOf({
        doc,
        findings: sk.findings,
        score: sk.score,
        hunks: all,
        levers,
        profile: r.profile,
        apply: applyText,
        fixes,
        out,
      }),
      ...(r.profile && { profile: r.profile }),
      measured: await A.measuredEffects(sk.name, s.versions[key] ?? []).catch(() => []),
    })
    s.proposals[key].after = afterOf(doc, s.proposals[key], s)
    await trimStart(s.proposals[key]).catch((e: Error) => console.warn('skill trim:', e.message))
    note(s.proposals[key], s)
    saveHealth()
    analysing.delete(key)
  } catch (e) {
    analysing.set(key, (e as Error).message)
    throw e
  } finally {
    analysedSince.delete(key)
    onChange()
  }
}

/**
 * The start-prompt step applies itself: what the skill's kind of run carries and never used comes out of it
 * (runTrim.ts), recorded on the step so Undo puts back exactly that. Nothing to take out: the step stays as it was.
 */
export async function trimStart(p: Proposal) {
  const step = p.plan?.steps.find((x) => x.id === 'own:base')
  if (!step) return
  const T = await import('./runTrim.ts')
  const kind = await T.kindOfSkill(p.name)
  const t = kind && T.trimOf(kind)
  if (!t || (!t.servers.length && !t.skills.length)) return
  T.applyTrim(t)
  step.applied = { ...t, words: T.trimWords(t), at: new Date().toISOString() }
}
/** Undo a step that applied itself: what it took out goes back. */
export async function undoStep(key: string, id: string, s: Store = healthStore()) {
  const step = need(key, s).plan?.steps.find((x) => x.id === id)
  if (!step?.applied || step.applied.undone) throw new Error('Nothing to undo there')
  const { undoTrim } = await import('./runTrim.ts')
  undoTrim(step.applied as import('./runTrim.ts').Trim)
  step.applied.undone = new Date().toISOString()
  saveHealth()
  onChange()
}

// --- acting on a proposal ------------------------------------------------------------------------------------------

const need = (key: string, s: Store) => {
  const p = s.proposals[key]
  if (!p) throw new Error(`No proposal for ${key}: check again`)
  return p
}
/** Accept or reject one hunk, or several (Take all, Skip all); unset: accepted when the proposal is approved. */
export function decide(key: string, id: string | string[], decision: 'accept' | 'reject', s: Store = healthStore()) {
  const p = need(key, s)
  const ids = new Set(Array.isArray(id) ? id : [id])
  const hs = p.hunks.filter((x) => ids.has(x.id) && x.tag !== 'keep')
  if (!hs.length) throw new Error('That edit is no longer in the proposal')
  for (const h of hs) h.decision = decision
  const place = s.places.find((x) => x.key === p.place)
  if (place)
    void readOf(place, s.skills[key] ?? p).then((files) => {
      p.after = afterOf({ name: p.name, source: p.place, files }, p, s)
      p.tokensAfter = loadTokens(files, p.hunks)
      note(p, s)
      saveHealth()
      onChange()
    })
  saveHealth()
  onChange()
}

const commitMessage = (p: Proposal) => {
  const taken = p.hunks.filter((h) => h.decision !== 'reject' && h.tag !== 'keep')
  const by = new Map<string, number>()
  for (const h of taken) by.set(h.rule, (by.get(h.rule) ?? 0) + 1)
  const label = (r: string) => RULES.find((x) => x.id === r)?.label.toLowerCase() ?? (r === 'model' ? 'model edits' : r)
  const head =
    p.origin === 'copies'
      ? `${p.name}: bring in the newest copy (${p.from})`
      : `${p.name}: ${[...by].map(([r, n]) => `${label(r)} (${n})`).join(', ')}`
  return `${head.slice(0, 100)}\n\n${p.summary ? `${p.summary}\n\n` : ''}About ${p.tokensBefore} tokens before, ${p.tokensAfter} after.\nApproved in Concierge (Skills): ${taken.length} edit${taken.length === 1 ? '' : 's'}.`
}

/** The new text of each file a proposal touches, from its text now; refused when the skill changed since. */
const editsOf = (p: Proposal) =>
  [...new Set(p.hunks.filter((h) => h.decision !== 'reject' && h.tag !== 'keep').map((h) => h.file))].map((file) => ({
    file,
    edit: (now: string) => {
      if (p.base[file] && hashOf(now) !== p.base[file] && !(p.base[file] === hashOf('') && !now))
        throw new Error(`${p.name}/${file} changed since this was proposed: check again`)
      const r = applyHunks(
        now,
        p.hunks.filter((h) => h.file === file),
      )
      if (r.failed.length) throw new Error(`${r.failed.length} edit(s) no longer apply to ${file}: check again`)
      return r.text
    },
  }))

/**
 * Approve a proposal. A source we own: one commit for the skill on a branch of its own, opened as
 * a pull request (`pr`: its only way to main). One we don't: a local override (`override`), applied whenever the skill is loaded.
 */
/**
 * A pending proposal's two versions of its skill: as it reads now (`live`), and with the edits taken in (`made`), whose
 * hash names the version the change makes (`result`). An evaluation replays both (skillEvalRun.ts); approve lands `made`.
 */
export async function versionsOf(key: string, s: Store = healthStore()) {
  const p = need(key, s)
  if (p.status !== 'pending') throw new Error(`This proposal is ${p.status}`)
  if (p.stale) throw new Error(`${p.name} changed since this was proposed: check again`)
  const place = s.places.find((x) => x.key === p.place)
  if (!place) throw new Error(`${p.place} is no longer a skill source`)
  const live = await readOf(place, s.skills[key] ?? p)
  const edits = new Map(editsOf(p).map((e) => [e.file, e.edit]))
  const made = [
    ...live.map((f) => (edits.has(f.path) ? { ...f, text: edits.get(f.path)!(f.text) } : f)),
    ...[...edits].filter(([f]) => !live.some((x) => x.path === f)).map(([path, edit]) => ({ path, text: edit('') })),
  ].sort((a, b) => (a.path === 'SKILL.md' ? -1 : b.path === 'SKILL.md' ? 1 : a.path.localeCompare(b.path)))
  return { name: p.name, p, place, live, made, result: skillHashOf(made) }
}

/** `force`: publish a change its test on past runs found worse (the owner read why and goes on). */
export async function approve(key: string, how: 'pr' | 'override', s: Store = healthStore(), force = false) {
  // the text the skill will read once this lands: names the version it makes when a check sees it
  const { p, place, result } = await versionsOf(key, s)
  p.resultHash = result
  const may = mayPublishTested(p.tested, result)
  if (!may.ok && !force) throw new Error(may.why)
  if (how === 'override') {
    const by = shadowOf(p.name, place)
    if (by)
      throw new Error(
        `A patch would change nothing that runs: ${by} is read first. Tidy that copy (Diverged copies), or fork the skill into one of yours.`,
      )
    s.overrides[p.name] = {
      name: p.name,
      place: p.place,
      dir: dirOf(place, s.skills[key] ?? p),
      ...(s.skills[key]?.file && { file: s.skills[key].file }),
      hunks: p.hunks.filter((h) => h.decision !== 'reject' && h.tag !== 'keep'),
      base: p.base,
      at: new Date().toISOString(),
    }
    p.status = 'overridden'
    note(p, s)
    saveHealth()
    await applySkillLayers()
    await refreshSkills().catch(() => {})
    onChange()
    return p
  }
  if (!place.owned || !place.url)
    throw new Error(`Concierge can't push to ${place.label}: patch it locally, or fork it`)
  const dir = await editClone(place.url, editDir(place.url))
  const prefix = relative(dir, join(await skillsIn(dir), s.skills[key]?.rel ?? p.name))
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')
  try {
    const c = await withGrant('a skill change you approved', () =>
      commitFiles({
        dir,
        files: editsOf(p).map((e) => ({ path: join(prefix, e.file), edit: e.edit })),
        message: commitMessage(p),
        branch: `concierge/skill-${p.name}-${stamp}`,
        title: commitMessage(p).split('\n')[0],
        body: `${commitMessage(p).split('\n').slice(2).join('\n')}\n\n${p.hunks
          .filter((h) => h.decision !== 'reject' && h.tag !== 'keep')
          .map((h) => `- ${h.file}:${h.start} ${h.tag}: ${h.why}`)
          .join('\n')}`,
        ghRepo: ghRepo(place.url!),
      }),
    )
    p.status = 'committed'
    p.commit = { ...c, repo: ghRepo(place.url) }
    p.error = undefined
    p.fixed = fixedBy(s.skills[key]?.findings ?? [], p.hunks)
    note(p, s)
  } catch (e) {
    p.error = (e as Error).message
    saveHealth()
    onChange()
    throw e
  }
  saveHealth()
  onChange()
  return p
}

/** The findings a change fixes: each with edits, every one of them taken (accepted, not a keep). */
export function fixedBy(findings: Finding[], hunks: Hunk[]): NonNullable<Proposal['fixed']> {
  const taken = new Set(hunks.filter((h) => h.decision !== 'reject' && h.tag !== 'keep').map((h) => h.id))
  return findings
    .filter((f) => f.hunks?.length && f.hunks.every((h) => taken.has(h.id)))
    .map((f) => ({ rule: f.rule, file: f.file, lines: f.lines, why: f.why }))
}

// git and gh, asked what became of a committed change (skillLanding.ts): read-only, each commit at most every 15 minutes
const askedAt = new Map<string, number>()
const realProbe: Probe = {
  pr: async (url) => {
    const r = await tryRun('gh', ['pr', 'view', url, '--json', 'state', '-q', '.state'], { timeout: 20_000 })
    const t = r.stdout.trim()
    return r.ok && (t === 'OPEN' || t === 'MERGED' || t === 'CLOSED') ? t : undefined
  },
  branch: async (url, branch) => {
    const r = await tryRun('git', ['ls-remote', '--heads', url, branch], { timeout: 30_000 })
    return r.ok ? r.stdout.trim().length > 0 : undefined
  },
  // in the writable clone (full history) where there is one: main fetched, then asked
  ancestor: async (url, c) => {
    const dir = editDir(url)
    if (!(await exists(join(dir, '.git')))) return undefined
    await tryRun('git', ['-C', dir, 'fetch', '-q', 'origin', c.base], { timeout: 60_000 })
    const r = await tryRun('git', ['-C', dir, 'merge-base', '--is-ancestor', c.sha, `origin/${c.base}`], {
      timeout: 10_000,
    })
    return r.ok ? true : r.stderr.trim() ? undefined : false // (exit 1 and nothing said: not an ancestor)
  },
}
let probe: Probe = realProbe
/** Tests: what git and gh say of committed changes. */
export const useLandingProbe = (p?: Probe) => {
  probe = p ?? realProbe
}
/** The probe, quiet for a commit asked within 15 minutes (its text is still read every check). */
const throttled = (sha: string): Probe => {
  const fresh = Date.now() - (askedAt.get(sha) ?? 0) < 15 * 60_000
  if (!fresh) askedAt.set(sha, Date.now())
  const none = async () => undefined
  return fresh ? { pr: none, branch: none, ancestor: none } : probe
}

/** Every committed change, proposal or change across skills, settled by what happened to it (skillLanding.ts). */
async function settleAll(ps: Place[], docs: Map<string, SkillDoc[]>, s: Store) {
  const filesOf = (key: string) => {
    const [place, ...rest] = key.split('/')
    return docs.get(place)?.find((d) => d.name === rest.join('/'))?.files
  }
  for (const p of [...Object.values(s.proposals), ...Object.values(s.superseded)]) {
    const sk = s.skills[p.key]
    const files = filesOf(p.key)
    if (p.status !== 'committed' || !p.commit || !sk || !files) continue
    const was = p.status
    const url = ps.find((x) => x.key === p.place)?.url
    s.versions[p.key] = await settleProposal(
      p,
      { hash: sk.hash, files },
      s.versions[p.key] ?? [],
      throttled(p.commit.sha),
      url,
    )
    if (p.status !== was) note(p, s) // dropped: said once on the version it was made against
  }
  await settleChanges(
    (key) => {
      const sk = s.skills[key]
      const files = filesOf(key)
      return sk && files ? { hash: sk.hash, files } : undefined
    },
    (src) => ps.find((x) => x.key === src)?.url,
    (sha) => throttled(sha),
    s,
  )
}

/**
 * A committed change and where it stands: on its branch or PR and not on the source's main yet (`coming`: the version
 * it will make, its estimated scores and what it fixes), or landed (`landed`: the version it made, what it fixed).
 */
export function changeState(sk: SkillHealth, p: Proposal | undefined, versions: Version[]) {
  if (!p || p.status !== 'committed' || !p.commit) return {}
  const fixed = p.fixed ?? []
  const made = p.resultHash ? versions.findLast((v) => v.hash === p.resultHash) : undefined
  // landed: the skill reads now what the change made (said while it is the current version); moved on since: nothing
  if (p.resultHash && sk.hash === p.resultHash)
    return { landed: { n: made?.n ?? versions.at(-1)?.n ?? 1, commit: p.commit, fixed } }
  // on main another way (a merge whose text is not the change's alone, then moved on): nothing is coming
  if (made || p.landed) return {}
  return {
    coming: {
      n: (versions.at(-1)?.n ?? 0) + 1,
      commit: p.commit,
      at: p.at,
      tokens: p.tokensAfter,
      ...(p.after && { overall: p.after.overall, axes: p.after.axes.map((a) => a.score) }),
      fixed,
    },
  }
}

/** The open change across skills a skill is in, as its page and its row say it. */
function changeOf(key: string, s: Store) {
  const hit = changeFor(key, s)
  return hit && { id: hit.c.id, title: hit.c.title, status: hit.c.status, note: noteOf(hit.sk), stale: !!hit.c.stale }
}
/** A committed change across skills, not on main yet: the version it makes, on the skill's timeline, said what it does. */
function comingOfChange(key: string, sk: SkillHealth, s: Store) {
  const hit = changeFor(key, s)
  const commit = hit?.c.commits?.[sk.place]
  if (!hit || hit.c.status !== 'committed' || !commit) return {}
  const versions = s.versions[key] ?? []
  return {
    coming: {
      n: (versions.at(-1)?.n ?? 0) + 1,
      commit,
      at: hit.c.at,
      tokens: hit.sk.tokens.after,
      ...(hit.sk.score?.after !== undefined && { overall: hit.sk.score.after }),
      fixed: [] as NonNullable<Proposal['fixed']>,
      note: noteOf(hit.sk),
    },
  }
}

/** A checkout's repository by the name of the source that is it (yours: "Personal"), else owner/name. */
const homeName = (url: string) => {
  const src = skillSources().find((u) => sameRepo(u, url))
  return src ? sourceName(src) : sourceName(url)
}

/** Name a source ("Personal", "Work"); empty: its repository again. */
export function nameSource(url: string, name: string) {
  if (!skillSources().includes(url)) throw new Error(`${url} is not one of your skill sources`)
  const names = { ...config.sourceNames }
  if (name.trim()) names[url] = name.trim().slice(0, 40)
  else delete names[url]
  saveConfig({ sourceNames: names })
  const s = healthStore()
  for (const p of s.places) if (p.url === url) p.label = sourceName(url)
  onChange()
}

/** The prefix a skill shares with its kind (globex-exec → globex-): where the last of them went is offered first. */
export const prefixOf = (name: string) => name.match(/^[a-z0-9]+-/i)?.[0].toLowerCase()
/** The sources a local skill can move into, the one it (or its prefix) went to last first; none is picked for you. */
export function homesFor(name: string) {
  const last = config.skillHomes?.skills[name] ?? config.skillHomes?.prefixes[prefixOf(name) ?? '']
  const owned = healthStore().places.filter((p) => p.kind === 'source' && p.owned && p.url)
  return owned
    .map((p) => ({ url: p.url!, label: p.label, last: p.url === last }))
    .sort((a, b) => Number(b.last) - Number(a.last) || a.label.localeCompare(b.label))
}

/**
 * Move a local skill (yours, in no repository) into a source you own: its files committed there (a pull request),
 * the pick remembered for it and its prefix. `url` may be a new source: it is added first. Your file is never touched:
 * once the source has it, yours is put aside and linked to it on its own (skillCopies.ts).
 */
export async function moveInto(key: string, url: string, s: Store = healthStore()) {
  const sk = s.skills[key]
  const from = s.places.find((x) => x.key === sk?.place)
  if (!sk || !from) throw new Error(`No skill ${key}: check again`)
  if (!sk.local) throw new Error(`${sk.name} is already in a repository: it moves there, not here`)
  if (!url.trim()) throw new Error('Pick the source to move it into')
  if (!skillSources().includes(url)) saveConfig({ skillSources: [...skillSources(), url] })
  if (!(await ownedOf(url, s))) throw new Error(`Concierge can't push to ${sourceName(url)}`)
  const files = await readOf(from, sk)
  const dir = await editClone(url, editDir(url))
  const prefix = await forkPrefix(dir, sk)
  if (await exists(join(dir, prefix, sk.file ?? 'SKILL.md')))
    throw new Error(`${sourceName(url)} already has ${sk.name}: it would be overwritten`)
  const c = await withGrant('moving a skill of yours into your source', () =>
    commitFiles({
      dir,
      files: files.map((f) => ({ path: join(prefix, f.path), edit: () => f.text })),
      message: `${sk.name}: moved in from this machine`,
      branch: `concierge/move-${sk.name}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
      ghRepo: ghRepo(url),
    }),
  )
  const homes = config.skillHomes ?? { skills: {}, prefixes: {} }
  const p = prefixOf(sk.name)
  saveConfig({
    skillHomes: {
      skills: { ...homes.skills, [sk.name]: url },
      prefixes: p ? { ...homes.prefixes, [p]: url } : homes.prefixes,
    },
  })
  onChange()
  return { ...c, repo: ghRepo(url) }
}

/** Not wanted: the proposal is dropped until the skill changes. */
export function reject(key: string, s: Store = healthStore()) {
  const p = need(key, s)
  p.status = 'rejected'
  note(p, s)
  saveHealth()
  onChange()
}

/** Undo a landed proposal: a revert commit off the source's main, opened as a pull request. */
export async function revert(key: string, s: Store = healthStore()) {
  const p = committedOf(key, s) ?? need(key, s)
  const place = s.places.find((x) => x.key === p.place)
  if (p.status !== 'committed' || !p.commit || !place?.url) throw new Error('Only a committed change can be reverted')
  if (!p.landed) throw new Error('It is not on main yet: close its pull request instead')
  const dir = await editClone(place.url, editDir(place.url))
  p.commit.reverted = await withGrant('reverting a skill change you made', () => revertCommit(dir, p.commit!))
  p.status = 'reverted'
  note(p, s)
  saveHealth()
  onChange()
  return p
}

/** Where a fork lands in a source's clone `dir`: a command in commands/ (its file, <name>.md), a skill in its skills folder. */
export async function forkPrefix(dir: string, sk: { name: string; file?: string }) {
  return sk.file ? 'commands' : relative(dir, join(await skillsIn(dir), sk.name))
}
/** Copy a skill we don't own (with its local patch, if any) into a source we own: a pull request. */
export async function fork(key: string, to?: string, s: Store = healthStore()) {
  const sk = s.skills[key]
  const from = s.places.find((x) => x.key === sk?.place)
  const target = s.places.find((x) => x.owned && x.url && (!to || x.key === to))
  if (!sk || !from) throw new Error(`No skill ${key}: check again`)
  if (!target?.url) throw new Error('No skill source Concierge can push to: add one of yours first')
  const files = await readOf(from, sk)
  const o = s.overrides[sk.name]
  const changed = o ? (await patched(o)).files : new Map<string, string>()
  const dir = await editClone(target.url, editDir(target.url))
  // a command goes to the target's commands/<name>.md, a skill to its skills folder
  const prefix = await forkPrefix(dir, sk)
  if (await exists(join(dir, prefix, sk.file ?? 'SKILL.md')))
    throw new Error(
      `${target.label} already has a ${sk.file ? 'command' : 'skill'} named ${sk.name}: forking would overwrite it`,
    )
  const c = await withGrant('a skill change you approved', () =>
    commitFiles({
      dir,
      files: files.map((f) => ({ path: join(prefix, f.path), edit: () => changed.get(f.path) ?? f.text })),
      message: `${sk.name}: fork from ${from.label}${o ? ', with its local patch' : ''}`,
      branch: `concierge/fork-${sk.name}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
      ghRepo: ghRepo(target.url!),
    }),
  )
  return { ...c, repo: ghRepo(target.url) }
}

/**
 * Diverged copies, past what settles on its own (skillCopies.ts, every check): `settle` runs that now (a copy that could
 * not settle, after you committed what held it), `tidy` moves the stale copies of a skill no source of yours has out of
 * the way into Concierge's state (nothing deleted). Each only after you confirmed on the page.
 */
export async function settleCopies(name: string, action: 'settle' | 'tidy', s: Store = healthStore()) {
  if (action === 'settle') {
    const was = settledCopy(name, s)
    if (was?.fate === 'blocked') was.when = new Date(0).toISOString() // tried now, not within the hour
    await checkAll(true)
    const c = settledCopy(name, s)
    if (!c) throw new Error(`${name} is in no source of yours: nothing to link it to`)
    if (c.fate === 'blocked') throw new Error(`Can't settle: ${c.why}`)
    return c.fate === 'pr' ? `Your copy's edits are ${c.pr}` : `${c.at} is linked to ${c.label}`
  }
  const c = s.copies.find((x) => x.name === name)
  if (!c) throw new Error(`${name} has no diverged copies`)
  const away = join(HEALTH_DIR, 'stale-copies', new Date().toISOString().slice(0, 10))
  const moved: string[] = [],
    kept: string[] = []
  for (const st of c.stale) {
    if (st.path.startsWith(CONCIERGE_SKILLS) || st.path.startsWith(SOURCES_DIR) || st.path.startsWith(EDITS_DIR))
      continue
    // a working copy with uncommitted work next to it is yours to move, not Concierge's
    const dirty = await tryRun('git', ['-C', st.path, 'status', '--porcelain', '--', '.'], { timeout: 15_000 })
    if (dirty.ok && dirty.stdout.trim()) {
      kept.push(st.where)
      continue
    }
    const to = join(away, st.where.replace(/[^\w.-]+/g, '_'), name)
    await mkdir(dirname(to), { recursive: true })
    await rename(st.path, to)
    moved.push(st.where)
  }
  const note = kept.length ? ` Kept ${kept.join(', ')}: uncommitted changes there.` : ''
  return moved.length
    ? `Moved ${name} out of ${moved.join(', ')} into ${away.replace(homedir(), '~')}.${note}`
    : `Nothing to move.${note}`
}

// --- what the page reads -----------------------------------------------------------------------------------------------

/**
 * Where a local patch, a hold or a removal of this skill would change nothing: the agents read another copy first
 * (yours in ~/.claude, or the plugin's own). Undefined when the layer acts.
 */
export function shadowOf(name: string, place?: Place): string | undefined {
  if (!place || place.kind === 'mine') return
  if (place.kind === 'plugin') return `the plugin's own copy of ${name}`
  return shadowedBy(name)?.replace(homedir(), '~')
}
const counts = (fs: Finding[]) => ({
  high: fs.filter((f) => f.severity === 'high').length,
  medium: fs.filter((f) => f.severity === 'medium').length,
  low: fs.filter((f) => f.severity === 'low').length,
})
/** The page's list: every skill with its badge, and what waits on you. */
export function healthView(s: Store = healthStore()) {
  const removed = removedSkills()
  return {
    at: s.at,
    busy: !!running,
    error: lastError,
    analysing: [...analysing].filter(([, e]) => e === undefined).map(([k]) => k),
    analysingSince: Object.fromEntries(analysedSince),
    update: updateRun,
    failed: Object.fromEntries([...analysing].filter(([, e]) => e !== undefined)),
    places: s.places.map((p) => ({
      key: p.key,
      kind: p.kind,
      label: p.label,
      owned: p.owned,
      ...(p.url && { url: p.url, named: !!config.sourceNames?.[p.url]?.trim() }),
      commit: p.commit.slice(0, 7),
      ...(p.url && sourceSyncs()[p.url] && { sync: sourceSyncs()[p.url] }),
    })),
    gone: Object.entries(s.gone).map(([key, g]) => ({ key, ...g })),
    skills: Object.values(s.skills)
      .map((sk) => {
        const p = s.proposals[sk.key]
        const live = p?.hunks.filter((h) => h.tag !== 'keep') ?? []
        return {
          key: sk.key,
          name: sk.name,
          place: sk.place,
          yours: yours(s.places.find((x) => x.key === sk.place)),
          ...(sk.file && { command: true }),
          ...(sk.local && { local: true }),
          // yours, tracked in a checkout: named by the source of that repository when it is one (its name), else the repo
          ...(sk.home && { home: homeName(sk.home) }),
          tokens: sk.tokens,
          counts: counts(sk.findings),
          top: sk.findings[0] && { rule: sk.findings[0].rule, severity: sk.findings[0].severity },
          ...(sk.score && { score: { overall: sk.score.overall, axes: sk.score.axes.map((a) => a.score) } }),
          versions: s.versions[sk.key]?.length ?? 0,
          ...(p && {
            proposal: {
              status: p.status,
              origin: p.origin,
              edits: live.length,
              rejected: live.filter((h) => h.decision === 'reject').length,
              tokensBefore: p.tokensBefore,
              tokensAfter: p.tokensAfter,
              ...(p.after && { overallAfter: p.after.overall }),
              ...(p.stale && { stale: true }),
              ...(p.commit && { commit: p.commit }),
              ...(p.error && { error: p.error }),
              // what the Analyse pass expects it to save (the Overview's Biggest savings), and its best lever
              ...(p.analysis && {
                saving: {
                  monthlyUsd: p.analysis.savingMonthlyUsd,
                  costUsd: p.analysis.costUsd,
                  levers: p.levers?.length ?? 0,
                  ...(p.levers?.[0] && { top: p.levers[0].title }),
                  ...(p.profile && { perMonthUsd: p.profile.perMonth.usd }),
                },
              }),
            },
          }),
          held: s.held[sk.name]?.place === sk.place,
          // part of an open change across skills (skillChange.ts): its title and what it does to this one
          ...(changeOf(sk.key, s) && { change: changeOf(sk.key, s) }),
          patched: s.overrides[sk.name]?.place === sk.place ? { stale: !!s.overrides[sk.name].stale } : undefined,
          shadowed: shadowOf(
            sk.name,
            s.places.find((x) => x.key === sk.place),
          ),
          removed: removed.has(sk.name) && sk.place !== 'mine',
        }
      })
      .sort((a, b) => a.place.localeCompare(b.place) || a.name.localeCompare(b.name)),
    held: Object.values(s.held).map((h) => ({
      ...h,
      shadowed: shadowOf(
        h.name,
        s.places.find((x) => x.key === h.place),
      ),
    })),
    copies: s.copies,
    removed: [...removed],
    rules: RULES,
  }
}
export type HealthView = ReturnType<typeof healthView>

/** One skill in full: its findings with their lines, and its proposal with every hunk. */
export async function healthDetail(key: string, s: Store = healthStore()) {
  const sk = s.skills[key]
  if (!sk) throw new Error(`No skill ${key}`)
  const p = s.proposals[key] as Proposal | undefined // (most skills have none, and the page is told so)
  const place = s.places.find((x) => x.key === sk.place)
  // the files the pending change touches, before and after the edits taken: the diff's context and its whole-file view
  const touched = new Set(p?.status === 'pending' && !p.stale ? p.hunks.map((h) => h.file) : [])
  const read = touched.size && place ? await readOf(place, sk) : []
  // a reference the change makes is a file of its own, from nothing
  const files = [
    ...read.filter((f) => touched.has(f.path)),
    ...[...touched].filter((f) => read.length && !read.some((x) => x.path === f)).map((path) => ({ path, text: '' })),
  ]
  return {
    key,
    name: sk.name,
    place: sk.place,
    owned: !!place?.owned,
    tokens: sk.tokens,
    hash: sk.hash,
    score: sk.score,
    versions: s.versions[key] ?? [],
    files: files.map((f) => ({
      path: f.path,
      before: f.text,
      after: applyText(
        f.text,
        p!.hunks.filter((h) => h.file === f.path),
      ),
    })),
    findings: sk.findings.map(({ hunks, ...f }) => ({
      ...f,
      fixable: !!hunks?.length,
      ruleWhy: RULES.find((r) => r.id === f.rule)?.why ?? '',
    })),
    proposal: p && { ...p, diff: p.hunks.map(hunkDiff) },
    // an analysis running for it now (since when), or the error of the last one: a reload shows either as it is
    analysing:
      analysing.has(key) && analysing.get(key) === undefined
        ? { since: analysedSince.get(key) ?? new Date().toISOString() }
        : undefined,
    analyseError: analysing.get(key),
    // its test on past runs (skillEvalRun.ts): one under way, the last one's error, and whether the verdict kept is
    // for the edits taken now (another choice of edits is untested)
    testing: await import('./skillEvalRun.ts').then((R) => R.evalState(key)),
    testedNow:
      !!p?.tested &&
      p.status === 'pending' &&
      (await versionsOf(key, s).then(
        (v) => v.result === p.tested!.result,
        () => false,
      )),
    ...changeState(sk, committedOf(key, s), s.versions[key] ?? []),
    // Analyse: offered on the text as it reads now, whatever became of the last change (but an open PR's)
    analyse: mayAnalyse(key, s),
    yours: yours(place),
    ...comingOfChange(key, sk, s),
    change: changeOf(key, s),
    held: s.held[sk.name]?.place === sk.place ? s.held[sk.name] : undefined,
    patched: s.overrides[sk.name]?.place === sk.place ? s.overrides[sk.name] : undefined,
    shadowed: shadowOf(
      sk.name,
      s.places.find((x) => x.key === sk.place),
    ),
    copies: s.copies.find((c) => c.name === sk.name),
    // your ~/.claude copy, as it settled on its own (skillCopies.ts)
    settle: settledCopy(sk.name, s),
    // each version against the one before, from the runs as they are now (the proposal's copy when they can't be read)
    measured: await import('./skillAnalyse.ts')
      .then((A) => A.measuredEffects(sk.name, s.versions[key] ?? []))
      .catch(() => p?.measured ?? []),
  }
}
export type HealthDetail = Awaited<ReturnType<typeof healthDetail>>

/** The text of one version of a skill, as a check kept it, with its scores: for a diff between any two versions. */
export function versionOf(key: string, hash: string, s: Store = healthStore()) {
  const v = s.versions[key]?.find((x) => x.hash === hash)
  if (!v) throw new Error('No such version of this skill')
  const files = readBlob(hash)
  if (!files) throw new Error('The text of this version was not kept')
  return { ...v, files }
}
export type VersionText = ReturnType<typeof versionOf>
