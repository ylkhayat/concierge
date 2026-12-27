// The proof of a change across skills: generated sequences of what the owner and the world can do, played against the
// real code (skillChange.ts and what it calls) on temp git repositories, with every rule of skillChange.rules.ts asked
// after every step. Only two things are stood in for: the agent that drafts (a scripted edit of the scratch clone) and
// gh (the one seam a pull request is opened and asked about through). A failure is shrunk by fast-check to its shortest
// sequence and printed with the command that plays it again; each one found is kept below as a named regression.
//
//   pnpm prove skill-change --runs 300      a long run (PROVE_STATS=1: what it reached; PROVE_MAX: steps a sequence)
//   a failure prints the line that plays it again
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFile, execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import fc from 'fast-check'
import { STATE_DIR } from './paths.ts'
import { usePrOpener } from './skillCommit.ts'
import { editDir, readSkill, skillHashOf } from './skillHealthRun.ts'
import { resetHealth, type SkillHealth, type Store } from './skillHealthStore.ts'
import type { PrState, Probe } from './skillLanding.ts'
import {
  carryChanges,
  decideEdits,
  decideSkill,
  discard,
  land,
  redraft,
  settleChanges,
  staleChanges,
  startChange,
  useDraftAgent,
  type DraftAgent,
} from './skillChange.ts'
import { takenText, type Draft } from './skillChangeCheck.ts'
import * as R from './skillChange.rules.ts'
import {
  stateOf,
  waysOn,
  type Action,
  type Ask,
  type Look,
  type State,
  type Step,
  type Verdict,
} from './skillChange.rules.ts'

// --- the machine: no git identity but the one a run configures, no system config ---------------------------------------

for (const k of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL'])
  delete process.env[k]
const GITCONFIG = join(mkdtempSync(join(tmpdir(), 'prove-git-')), 'config')
Object.assign(process.env, {
  GIT_CONFIG_GLOBAL: GITCONFIG,
  GIT_CONFIG_NOSYSTEM: '1',
  CONCIERGE_SKILL_CHANGE_BUDGET: '2',
})
/** Who commits on this machine: somebody, or nobody (git then refuses a commit that names no one itself). */
const machine = (identity: boolean) =>
  writeFileSync(
    GITCONFIG,
    identity ? '[user]\n\tname = Owner\n\temail = owner@example.invalid\n' : '[user]\n\tuseConfigOnly = true\n',
  )
// the world commits as itself, whatever the machine has
const WHO = ['-c', 'user.name=World', '-c', 'user.email=world@example.invalid']
const raw = (cwd: string, ...args: string[]) =>
  execFileSync('git', [...WHO, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const sh = (cwd: string, ...args: string[]) => raw(cwd, ...args).trim()
const quiet = (cwd: string, ...args: string[]) => {
  try {
    return raw(cwd, ...args)
  } catch {
    return undefined
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// --- the skills: text in regions far enough apart that two edits of different regions merge -------------------------------

const SKILLS = ['alpha', 'beta', 'gamma']
const FRESH = ['delta', 'epsilon']
const REGIONS = ['top', 'mid', 'end'] as const
type Region = (typeof REGIONS)[number]
const AT: Record<Region, RegExp> = {
  top: /^description: .*$/m,
  mid: /^The mid rule .*$/m,
  end: /^The end rule .*$/m,
}
const lineOf = (skill: string, region: Region, who: string) =>
  region === 'top'
    ? `description: What ${skill} is for, as ${who} put it.`
    : `The ${region} rule of ${skill}, as ${who} wrote it for every run.`
const fill = (i: number) =>
  [1, 2, 3].map((j) => `Filler paragraph ${i}, line ${j}: steady text that no step ever changes.`).join('\n')
const skillMd = (name: string, who: string) =>
  `---\nname: ${name}\n${lineOf(name, 'top', who)}\n---\n# ${name}\n\n${fill(1)}\n\n${lineOf(name, 'mid', who)}\n\n${fill(2)}\n\n${lineOf(name, 'end', who)}\n\n${fill(3)}\n`

/** One thing an agent, or somebody upstream, does to the skills folder. Skipped when it does not apply there. */
type Op =
  | { op: 'edit'; skill: string; region: Region }
  | { op: 'script'; skill: string } // its scripts/tool.py written (new or changed)
  | { op: 'create'; name: string }
  | { op: 'delete'; skill: string }
  | { op: 'rename'; skill: string; name: string; mv: boolean } // git mv, or a plain move of the folder
  | { op: 'any' } // an edit of the first skill there is (a new one when there is none): always applies
  | { op: 'readme' } // upstream only: a file no skill has
const say = (o: Op) =>
  o.op === 'edit'
    ? `edit ${o.skill}:${o.region}`
    : o.op === 'rename'
      ? `${o.mv ? 'git mv' : 'mv'} ${o.skill} ${o.name}`
      : `${o.op}${'skill' in o ? ` ${o.skill}` : 'name' in o ? ` ${o.name}` : ''}`
function apply(repo: string, o: Op, who: string) {
  const skills = join(repo, 'skills')
  const put = (p: string, t: string) => {
    mkdirSync(dirname(join(skills, p)), { recursive: true })
    writeFileSync(join(skills, p), t)
  }
  const has = (name: string) => existsSync(join(skills, name, 'SKILL.md'))
  switch (o.op) {
    case 'edit':
      if (has(o.skill))
        put(
          `${o.skill}/SKILL.md`,
          readFileSync(join(skills, o.skill, 'SKILL.md'), 'utf8').replace(AT[o.region], lineOf(o.skill, o.region, who)),
        )
      return
    case 'script':
      if (has(o.skill)) put(`${o.skill}/scripts/tool.py`, `print("tool, by ${who}")\n`)
      return
    case 'create':
      if (existsSync(join(skills, o.name))) return
      put(`${o.name}/SKILL.md`, skillMd(o.name, who))
      put(`${o.name}/scripts/tool.py`, `print("tool, by ${who}")\n`)
      return
    case 'delete':
      rmSync(join(skills, o.skill), { recursive: true, force: true })
      return
    case 'rename':
      if (!has(o.skill) || existsSync(join(skills, o.name))) return
      if (!o.mv || quiet(repo, 'mv', `skills/${o.skill}`, `skills/${o.name}`) === undefined)
        renameSync(join(skills, o.skill), join(skills, o.name))
      return
    case 'any': {
      const first = readdirSync(skills).sort().find(has)
      return apply(repo, first ? { op: 'edit', skill: first, region: 'end' } : { op: 'create', name: 'omega' }, who)
    }
    case 'readme':
      writeFileSync(join(repo, 'README.md'), `Skills, as ${who} describes them.\n`)
  }
}
/** Every file under a folder (not .git), by path: its bytes. */
function filesIn(dir: string, at = ''): Map<string, string> {
  const out = new Map<string, string>()
  for (const e of existsSync(join(dir, at)) ? readdirSync(join(dir, at), { withFileTypes: true }) : []) {
    if (e.name === '.git') continue
    const p = at ? `${at}/${e.name}` : e.name
    if (e.isDirectory()) for (const [k, v] of filesIn(dir, p)) out.set(k, v)
    else out.set(p, readFileSync(join(dir, p)).toString('base64'))
  }
  return out
}
const differing = (a: Map<string, string>, b: Map<string, string>) =>
  [...new Set([...a.keys(), ...b.keys()])].filter((p) => a.get(p) !== b.get(p) && p.includes('/')).sort()

// --- the world: a source repository, Concierge's clones of it, GitHub's pull requests --------------------------------------

type Cfg = { allowlist: boolean; identity: boolean }
type Pr = { url: string; branch: string; state: PrState }
const ALLOW = (names: string[]) =>
  `/*\n!/.gitignore\n!/README.md\n!/skills/\n/skills/*\n${names.map((n) => `!/skills/${n}/\n`).join('')}`
const asked = (dir: string, ...args: string[]) =>
  new Promise<string | undefined>((ok) =>
    execFile('git', ['-C', dir, ...args], { maxBuffer: 1 << 24 }, (e, out, err) => {
      if (e && process.env.PROVE_DEBUG) console.log('git', dir, args.join(' '), '→', err.trim())
      ok(e ? undefined : out)
    }),
  )

class World {
  root = mkdtempSync(join(tmpdir(), 'prove-skill-change-'))
  bare = join(this.root, 'skills.git')
  other = join(this.root, 'upstream') // where the world's own commits are made
  read = join(this.root, 'concierge-read') // Concierge's clone of the source: depth 1, fetched and reset
  edit = editDir(this.bare)
  s: Store
  id?: string
  prs: Pr[] = []
  asks: Ask[] = [] // the models asked since the last redraft began
  script: Op[] = [] // what the agent does when asked to draft
  touched: string[] = [] // what its scratch clone differed from its start in, when it ended
  again: string[] = [] // what it changed itself that time
  settled = new Set<string>() // the lines it chose when asked to settle a clash
  /** A line the agent wrote, drafting or settling. */
  wroteIt = (line: string) => /\bdraft \d+/.test(line) || this.settled.has(line)
  mainWas = ''
  said?: string // what the last click was refused with
  ghDown = false
  k = 0
  readonly cfg: Cfg
  constructor(cfg: Cfg) {
    this.cfg = cfg
    machine(cfg.identity)
    sh(this.root, 'init', '-q', '--bare', '-b', 'main', this.bare)
    sh(this.root, 'clone', '-q', this.bare, this.other)
    for (const n of SKILLS) apply(this.other, { op: 'create', name: n }, 'the seed')
    // a script with no extension and a picture: skills ship more than markdown
    writeFileSync(join(this.other, 'skills', 'alpha', 'scripts', 'run'), '#!/bin/sh\necho "run, by the seed"\n')
    mkdirSync(join(this.other, 'skills', 'gamma', 'assets'))
    writeFileSync(
      join(this.other, 'skills', 'gamma', 'assets', 'logo.png'),
      Buffer.from([137, 80, 78, 71, 0, 255, 1, 2]),
    )
    if (cfg.allowlist) writeFileSync(join(this.other, '.gitignore'), ALLOW(SKILLS))
    this.push('seed')
    sh(this.root, 'clone', '-q', '--depth', '1', `file://${this.bare}`, this.read)
    sh(this.read, 'remote', 'set-url', 'origin', this.bare)
    this.s = {
      places: [
        {
          key: 'src',
          kind: 'source',
          label: 'Personal',
          url: this.bare,
          dir: join(this.read, 'skills'),
          commit: sh(this.read, 'rev-parse', 'HEAD'),
          owned: true,
        },
      ],
      skills: {},
      cache: {},
      proposals: {},
      superseded: {},
      overrides: {},
      held: {},
      allowed: {},
      copies: [],
      owned: {},
      versions: {},
      gone: {},
      changes: {},
      copySettle: {},
    }
    resetHealth(this.s)
    useDraftAgent(this.agent)
    usePrOpener(async (args) => {
      if (this.ghDown) return { ok: false, stdout: '', stderr: 'pull request create failed: GitHub is down' }
      const branch = args[args.indexOf('--head') + 1]
      const url = `https://github.com/o/skills/pull/${this.prs.length + 1}`
      this.prs.push({ url, branch, state: 'OPEN' })
      return { ok: true, stdout: `${url}\n`, stderr: '' }
    })
  }
  dispose() {
    useDraftAgent()
    usePrOpener()
    resetHealth()
    rmSync(this.root, { recursive: true, force: true })
    rmSync(this.edit, { recursive: true, force: true })
  }
  get change() {
    return this.id ? this.s.changes[this.id] : undefined
  }
  state(): State | 'none' {
    return this.change ? stateOf(this.change) : 'none'
  }
  get look(): Look {
    return {
      git: asked,
      exists: async (p) => existsSync(p),
      origin: this.bare,
      edit: this.edit,
      read: this.read,
      scratch: join(STATE_DIR, 'skill-changes', this.id ?? 'none'),
      rel: 'skills',
    }
  }

  // --- the agent, scripted: a draft is its script played on the scratch clone; a clash is settled the draft's way
  agent: DraftAgent = async (p) => {
    const repo = join(p.cwd, 'src')
    const before = filesIn(join(repo, 'skills'))
    if (/conflict markers/.test(p.prompt)) {
      this.asks.push('settle')
      for (const m of p.prompt.matchAll(/^- (.+)$/gm)) {
        const f = join(p.cwd, m[1])
        writeFileSync(
          f,
          readFileSync(f, 'utf8').replace(
            /<<<<<<< draft\n([\s\S]*?)(?:\|{7} before\n[\s\S]*?)?=======\n[\s\S]*?>>>>>>> main\n/g,
            (_all, mine: string) => {
              for (const l of mine.split('\n')) this.settled.add(l)
              return mine
            },
          ),
        )
      }
    } else {
      this.asks.push('draft')
      for (const o of this.script) apply(repo, o, `draft ${++this.k}`)
    }
    const after = filesIn(join(repo, 'skills'))
    this.again = differing(before, after)
    const start = new Map<string, string>()
    for (const p of sh(repo, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'skills').split('\n').filter(Boolean))
      start.set(
        p.slice('skills/'.length),
        execFileSync('git', ['-C', repo, 'cat-file', 'blob', `HEAD:${p}`]).toString('base64'),
      )
    this.touched = differing(start, after)
    return { costUsd: 0.2, text: 'Done.\n{"title": "A change", "summary": "As planned.", "dropped": []}' }
  }

  // --- upstream
  private push(msg: string) {
    sh(this.other, 'add', '-A')
    if (!sh(this.other, 'status', '--porcelain')) return
    sh(this.other, 'commit', '-q', '-m', msg)
    sh(this.other, 'push', '-q', 'origin', 'HEAD:main')
    this.mainWas = sh(this.other, 'rev-parse', 'HEAD')
  }
  private fresh() {
    sh(this.other, 'fetch', '-q', '--prune', 'origin')
    sh(this.other, 'checkout', '-q', '-f', '-B', 'main', 'origin/main')
    sh(this.other, 'clean', '-ffdxq')
  }
  upstream(o: Op) {
    this.fresh()
    apply(this.other, o, `upstream ${++this.k}`)
    if (this.cfg.allowlist) {
      // whoever adds a skill upstream names it in the list, as the repository asks
      const at = join(this.other, '.gitignore')
      const have = readFileSync(at, 'utf8')
      const dirs = readdirSync(join(this.other, 'skills')).filter((n) => !have.includes(`!/skills/${n}/\n`))
      if (dirs.length) writeFileSync(at, have + dirs.map((n) => `!/skills/${n}/\n`).join(''))
    }
    this.push(`upstream: ${say(o)}`)
  }
  /** GitHub merges a pull request (a merge commit, or a squash: other shas); false when it conflicts with main. */
  merge(pr: Pr, squash: boolean, gone: boolean) {
    this.fresh()
    try {
      if (squash) {
        sh(this.other, 'merge', '-q', '--squash', `origin/${pr.branch}`)
        sh(this.other, 'commit', '-q', '-m', `squashed: ${pr.branch}`)
      } else sh(this.other, 'merge', '-q', '--no-ff', '--no-edit', `origin/${pr.branch}`)
    } catch {
      this.fresh()
      return false
    }
    sh(this.other, 'push', '-q', 'origin', 'HEAD:main')
    this.mainWas = sh(this.other, 'rev-parse', 'HEAD')
    pr.state = 'MERGED'
    if (gone) sh(this.other, 'push', '-q', 'origin', '--delete', pr.branch)
    return true
  }
  close(pr: Pr, gone: boolean) {
    pr.state = 'CLOSED'
    if (gone) sh(this.other, 'push', '-q', 'origin', '--delete', pr.branch)
  }
  housekeeping() {
    for (const dir of [this.read, this.edit].filter((d) => existsSync(d))) {
      sh(dir, 'reflog', 'expire', '--expire=now', '--all')
      sh(dir, 'gc', '-q', '--prune=now')
    }
  }

  // --- what Concierge does by itself: the fetch every ten minutes and the check after it (skillHealthRun.ts runCheck)
  probe: Probe = {
    pr: async (url) => this.prs.find((p) => p.url === url)?.state,
    branch: async (url, branch) => sh(this.root, 'ls-remote', '--heads', url, branch).length > 0,
    ancestor: async (_url, c) => {
      if (!existsSync(join(this.edit, '.git'))) return undefined
      quiet(this.edit, 'fetch', '-q', 'origin', c.base)
      try {
        sh(this.edit, 'merge-base', '--is-ancestor', c.sha, `origin/${c.base}`)
        return true
      } catch (e) {
        return String((e as { stderr?: string }).stderr ?? '').trim() ? undefined : false
      }
    },
  }
  async check() {
    sh(this.read, 'fetch', '-q', '--depth', '1', 'origin', 'HEAD')
    sh(this.read, 'reset', '-q', '--hard', 'FETCH_HEAD')
    const dir = join(this.read, 'skills')
    const docs = new Map<string, { hash: string; files: { path: string; text: string }[] }>()
    const skills: Record<string, SkillHealth> = {}
    for (const name of existsSync(dir) ? readdirSync(dir).sort() : []) {
      if (!existsSync(join(dir, name, 'SKILL.md'))) continue
      const files = await readSkill(join(dir, name))
      const key = `src/${name}`
      docs.set(key, { hash: skillHashOf(files), files })
      skills[key] = {
        key,
        name,
        place: 'src',
        hash: skillHashOf(files),
        tokens: 100,
        files: files.map((f) => f.path),
        findings: [],
        contracts: [],
      }
    }
    this.s.skills = skills
    await settleChanges(
      (key) => docs.get(key),
      () => this.bare,
      () => this.probe,
      this.s,
    )
    staleChanges(this.s)
    await carryChanges(this.s)
  }

  // --- the owner's clicks
  async click(f: () => unknown) {
    this.said = undefined
    try {
      await f()
    } catch (e) {
      this.said = (e as Error).message
    }
    for (let i = 0; i < 6000 && this.change?.status === 'drafting'; i++) await sleep(5)
  }
  async way(did: Action) {
    const c = this.change!
    if (did === 'check') return this.check()
    if (did === 'open-pr') return land(c.id, this.s)
    if (did === 'discard') return discard(c.id, this.s)
    if (did === 'take')
      for (const sk of c.drafts.at(-1)!.skills) {
        const key = `${sk.source}/${sk.name}`
        decideSkill(c.id, key, true, this.s)
        decideEdits(
          c.id,
          key,
          sk.hunks.map((h) => h.id),
          'accept',
          this.s,
        )
      }
    if (did === 'redraft') {
      this.script = [{ op: 'any' }]
      redraft(c.id, undefined, this.s)
    }
  }

  // --- what the fixture knows that the code does not: whether main really clashes with the draft as taken
  private onMain = (path: string) => quiet(this.root, '--git-dir', this.bare, 'show', `refs/heads/main:skills/${path}`)
  clashes() {
    const part = (t: string, r: Region) => t.match(AT[r])?.[0]
    for (const sk of this.change?.drafts.at(-1)?.skills ?? [])
      for (const f of sk.files) {
        const mine = takenText(sk, f)
        const now = this.onMain(`${sk.name}/${f.path}`)
        if (mine === f.before || now === f.before || now === mine) continue
        if (mine === undefined || now === undefined || f.before === undefined || f.path !== 'SKILL.md') return true
        if (REGIONS.some((r) => part(mine, r) !== part(f.before!, r) && part(now, r) !== part(f.before!, r)))
          return true
      }
    return false
  }
  /** The draft's files main has other text in than the draft started from. */
  moved(d: Draft) {
    return d.skills.flatMap((sk) =>
      sk.files.filter((f) => this.onMain(`${sk.name}/${f.path}`) !== f.before).map((f) => `${sk.name}/${f.path}`),
    )
  }

  /** Every rule that holds at any moment. */
  async always() {
    const c = this.change
    if (c) {
      await hold(R.oneKnownState, c)
      await hold(R.everyStateHasAWayOn, c)
      await hold(R.clashIsReal, this.look, c, this.said)
      await hold(R.saidInOwnerWords, c.error)
    }
    await hold(R.saidInOwnerWords, this.said)
    await hold(R.nothingUnreadable, this.look, this.s, c)
    await hold(R.mainMovesOnlyByMerge, this.look, this.mainWas)
    await hold(R.everyCommitHasAnIdentity, this.look)
    await hold(
      R.noBranchWithoutPr,
      this.look,
      this.prs.map((p) => p.branch),
    )
  }
}

type Rule<A extends unknown[]> = ((...a: A) => Verdict | Promise<Verdict>) & { says: string }
const NAMES = new Map<unknown, string>(Object.entries(R).map(([k, v]) => [v, k]))
async function hold<A extends unknown[]>(rule: Rule<A>, ...a: A) {
  const why = await rule(...a)
  if (why) throw new Error(`${NAMES.get(rule)} is broken: ${why}\n    the rule: ${rule.says}`)
}

/** The way on, clicked through with the world held still (theWayOnWorks). */
async function pushThrough(w: World) {
  if (!w.change) return
  const trail: Step[] = []
  for (let i = 0; i < 8; i++) {
    const state = stateOf(w.change)
    const ways = waysOn(w.change)
    if (typeof ways === 'string') break
    w.asks = []
    await w.click(() => w.way(ways[0]))
    // (a redraft says what went wrong on the change, not to the click)
    const said = w.said ?? (ways[0] === 'redraft' ? w.change.error : undefined)
    trail.push({ state, did: ways[0], said })
    await w.always()
  }
  trail.push({ state: stateOf(w.change) })
  await hold(R.theWayOnWorks, trail)
}

// --- what can happen: the owner's clicks and the world's moves -------------------------------------------------------------

type Model = { state: State | 'none'; open: boolean }
type Cmd = fc.AsyncCommand<Model, World>
const DRAFTED: (State | 'none')[] = ['ready', 'nothing-taken', 'moved', 'clash']
// what a run reached (PROVE_STATS=1 prints it): a proof that never gets to a clash or a closed pull request proves little
const reached = new Map<string, number>()
const count = (k: string) => reached.set(k, (reached.get(k) ?? 0) + 1)
const after = async (m: Model, w: World) => {
  await w.always()
  m.state = w.state()
  count(`state ${m.state}`)
  if (w.said) count(`said ${w.said.replace(/^.* (changed|still|is not text)/, '… $1').slice(0, 60)}`)
  m.open = w.prs.some((p) => p.state === 'OPEN')
}
/** A draft just made, against what the agent did. */
async function drafted(w: World, d: Draft) {
  await hold(R.draftNeverUndoesUpstream, d, w.wroteIt)
  if (w.asks.length) await hold(R.draftIsTheAgentsWork, d, 'src', w.touched)
}

class Start implements Cmd {
  readonly plan: Op[]
  constructor(plan: Op[]) {
    this.plan = plan
  }
  check = (m: Model) => ['none', 'landed', 'discarded'].includes(m.state)
  async run(m: Model, w: World) {
    w.asks = []
    w.script = this.plan
    await w.click(() => {
      w.id = startChange({ instruction: 'Change the skills as planned', sources: ['src'] }, w.s).id
    })
    const d = w.change?.drafts.at(-1)
    if (d) await drafted(w, d)
    await after(m, w)
  }
  toString = () => `Start(${this.plan.map(say).join('; ')})`
}
class Redraft implements Cmd {
  readonly note: boolean
  readonly plan: Op[]
  constructor(note: boolean, plan: Op[]) {
    this.note = note
    this.plan = plan
  }
  check = (m: Model) => ['failed', 'closed', ...DRAFTED].includes(m.state)
  async run(m: Model, w: World) {
    const c = w.change!
    const was = c.drafts.at(-1) && structuredClone(c.drafts.at(-1)!)
    const how = !was
      ? 'afresh'
      : c.stale?.conflict && !this.note
        ? 'onto-main'
        : !c.stale && stateOf(c) !== 'closed'
          ? 'on-the-draft'
          : 'afresh'
    const clashes = w.clashes()
    const moved = was ? w.moved(was) : []
    count(`redraft ${how}${moved.length ? ', main moved' : ''}${clashes ? ', a real clash' : ''}`)
    w.asks = []
    w.again = []
    w.script = this.plan
    await w.click(() => redraft(c.id, this.note ? 'Again, with this in mind.' : undefined, w.s))
    const now = c.drafts.at(-1)
    if (was && now && now.n !== was.n) {
      await drafted(w, now)
      if (how === 'on-the-draft') await hold(R.redraftKeepsWhatWasTaken, was, now, w.again, moved)
      if (how === 'onto-main') {
        await hold(R.clashRedraftKeepsDecisions, was, now)
        await hold(R.aClashRedraftAsksOnlyToSettle, w.asks, clashes)
      }
    }
    await after(m, w)
  }
  toString = () => `Redraft(${this.note ? 'with a note' : 'no note'}: ${this.plan.map(say).join('; ')})`
}
class Decide implements Cmd {
  readonly i: number
  readonly take: boolean
  constructor(i: number, take: boolean) {
    this.i = i
    this.take = take
  }
  check = (m: Model) => DRAFTED.includes(m.state)
  async run(m: Model, w: World) {
    const all = w.change!.drafts.at(-1)!.skills.flatMap((sk) => sk.hunks.map((h) => ({ sk, h })))
    const at = all[this.i % (all.length || 1)]
    if (at)
      await w.click(() =>
        decideEdits(w.id!, `${at.sk.source}/${at.sk.name}`, [at.h.id], this.take ? 'accept' : 'reject', w.s),
      )
    await after(m, w)
  }
  toString = () => `${this.take ? 'Take' : 'Skip'}(edit ${this.i})`
}
class DecideSkill implements Cmd {
  readonly i: number
  readonly take: boolean
  constructor(i: number, take: boolean) {
    this.i = i
    this.take = take
  }
  check = (m: Model) => DRAFTED.includes(m.state)
  async run(m: Model, w: World) {
    const all = w.change!.drafts.at(-1)!.skills
    const sk = all[this.i % (all.length || 1)]
    if (sk) await w.click(() => decideSkill(w.id!, `${sk.source}/${sk.name}`, this.take, w.s))
    await after(m, w)
  }
  toString = () => `${this.take ? 'Take' : 'Skip'}(skill ${this.i})`
}
class OpenPr implements Cmd {
  readonly ghDown: boolean
  constructor(ghDown = false) {
    this.ghDown = ghDown
  }
  check = (m: Model) => DRAFTED.includes(m.state)
  async run(m: Model, w: World) {
    const clashes = w.clashes()
    w.ghDown = this.ghDown
    await w.click(() => land(w.id!, w.s))
    w.ghDown = false
    if (w.said) await hold(R.onlyARealClashStops, w.said, clashes)
    else await hold(R.prIsTheDraft, w.look, w.change!, 'src', w.mainWas)
    await after(m, w)
  }
  toString = () => `OpenPr(${this.ghDown ? 'gh is down' : ''})`
}
class Discard implements Cmd {
  check = (m: Model) => !['none', 'discarded'].includes(m.state)
  async run(m: Model, w: World) {
    await w.click(() => discard(w.id!, w.s))
    await after(m, w)
  }
  toString = () => 'Discard()'
}
class PushThrough implements Cmd {
  check = (m: Model) => m.state !== 'none'
  async run(m: Model, w: World) {
    await pushThrough(w)
    await after(m, w)
  }
  toString = () => 'PushThrough()'
}
class Upstream implements Cmd {
  readonly o: Op
  constructor(o: Op) {
    this.o = o
  }
  check = () => true
  async run(m: Model, w: World) {
    w.upstream(this.o)
    await after(m, w)
  }
  toString = () => `Upstream(${say(this.o)})`
}
/** Upstream moves in a skill the draft holds: one of its regions, its script, the whole skill; one it creates, created. */
class UpstreamNear implements Cmd {
  readonly i: number
  readonly what: Region | 'script' | 'delete'
  constructor(i: number, what: Region | 'script' | 'delete') {
    this.i = i
    this.what = what
  }
  check = (m: Model) => DRAFTED.includes(m.state)
  async run(m: Model, w: World) {
    const all = w.change!.drafts.at(-1)!.skills
    const sk = all[this.i % (all.length || 1)]
    if (sk)
      w.upstream(
        sk.kind === 'new' && !sk.files.some((f) => f.before !== undefined)
          ? { op: 'create', name: sk.name }
          : this.what === 'script' || this.what === 'delete'
            ? { op: this.what, skill: sk.name }
            : { op: 'edit', skill: sk.name, region: this.what },
      )
    await after(m, w)
  }
  toString = () => `UpstreamNear(skill ${this.i}: ${this.what})`
}
class Check implements Cmd {
  check = () => true
  async run(m: Model, w: World) {
    w.said = undefined
    await w.check()
    await after(m, w)
  }
  toString = () => 'Check()'
}
class Merge implements Cmd {
  readonly squash: boolean
  readonly gone: boolean
  constructor(squash: boolean, gone: boolean) {
    this.squash = squash
    this.gone = gone
  }
  check = (m: Model) => m.open
  async run(m: Model, w: World) {
    w.merge(
      w.prs.find((p) => p.state === 'OPEN')!,
      this.squash,
      this.gone,
    )
    await after(m, w)
  }
  toString = () => `Merge(${this.squash ? 'squash' : 'merge commit'}${this.gone ? ' + branch deleted' : ''})`
}
class Close implements Cmd {
  readonly gone: boolean
  constructor(gone: boolean) {
    this.gone = gone
  }
  check = (m: Model) => m.open
  async run(m: Model, w: World) {
    w.close(
      w.prs.find((p) => p.state === 'OPEN')!,
      this.gone,
    )
    await after(m, w)
  }
  toString = () => `Close(${this.gone ? 'branch deleted' : ''})`
}
class Housekeeping implements Cmd {
  check = () => true
  async run(m: Model, w: World) {
    w.housekeeping()
    await after(m, w)
  }
  toString = () => 'Housekeeping()'
}

const mostlyThere = fc.oneof(
  { weight: 5, arbitrary: fc.constantFrom(...SKILLS) },
  { weight: 1, arbitrary: fc.constantFrom(...FRESH) },
)
const region = fc.constantFrom(...REGIONS)
const op: fc.Arbitrary<Op> = fc.oneof(
  { weight: 5, arbitrary: fc.record({ op: fc.constant('edit' as const), skill: mostlyThere, region }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant('script' as const), skill: mostlyThere }) },
  { weight: 2, arbitrary: fc.record({ op: fc.constant('create' as const), name: fc.constantFrom(...FRESH) }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant('delete' as const), skill: fc.constantFrom(...SKILLS) }) },
  {
    weight: 1,
    arbitrary: fc.record({
      op: fc.constant('rename' as const),
      skill: fc.constantFrom(...SKILLS),
      name: fc.constantFrom(...FRESH),
      mv: fc.boolean(),
    }),
  },
)
const plan = fc.array(op, { minLength: 1, maxLength: 3 })
const sometimes = fc.integer({ min: 0, max: 5 }).map((n) => n === 0)
const elsewhere = fc.oneof({ weight: 9, arbitrary: op }, { weight: 1, arbitrary: fc.constant<Op>({ op: 'readme' }) })
// each with how often it is tried: the moves that meet a draft (upstream in its own skills, a redraft, Open PR) most
const COMMANDS: fc.Arbitrary<Cmd>[] = (
  [
    [3, plan.map((p) => new Start(p))],
    [4, fc.tuple(fc.boolean(), plan).map(([note, p]) => new Redraft(note, p))],
    [2, fc.tuple(fc.nat(11), fc.boolean()).map(([i, take]) => new Decide(i, take))],
    [1, fc.tuple(fc.nat(3), fc.boolean()).map(([i, take]) => new DecideSkill(i, take))],
    [4, sometimes.map((down) => new OpenPr(down))],
    [1, fc.constant(new Discard())],
    [1, fc.constant(new PushThrough())],
    [2, elsewhere.map((o) => new Upstream(o))],
    [
      4,
      fc
        .tuple(
          fc.nat(3),
          fc.oneof({ weight: 6, arbitrary: region }, fc.constantFrom('script' as const, 'delete' as const)),
        )
        .map(([i, what]) => new UpstreamNear(i, what)),
    ],
    [3, fc.constant(new Check())],
    [2, fc.tuple(fc.boolean(), fc.boolean()).map(([squash, gone]) => new Merge(squash, gone))],
    [2, fc.boolean().map((gone) => new Close(gone))],
    [1, fc.constant(new Housekeeping())],
  ] as [number, fc.Arbitrary<Cmd>][]
).flatMap(([n, a]) => Array<fc.Arbitrary<Cmd>>(n).fill(a))

/** One sequence, played: every rule after every step, then the way on to its end. */
async function play(cfg: Cfg, run: (w: World, m: Model) => Promise<void>) {
  const w = new World(cfg)
  try {
    const m: Model = { state: 'none', open: false }
    await w.check()
    await run(w, m)
    await pushThrough(w)
  } finally {
    w.dispose()
  }
}
const PLAIN: Cfg = { allowlist: false, identity: true }
/** A sequence found once, kept: each step must apply where it stands. */
const regression = (name: string, cfg: Cfg, steps: Cmd[]) =>
  test(name, () =>
    play(cfg, async (w, m) => {
      for (const s of steps) {
        assert.ok(s.check(m), `${s} does not apply in ${m.state}`)
        await s.run(m, w)
      }
    }),
  )

// --- the proof ---------------------------------------------------------------------------------------------------------

const num = (k: string, d: number) => Number(process.env[k]) || d
test(`a change across skills: generated sequences keep every rule`, async () => {
  let last: Promise<void> | undefined
  const out = await fc.check(
    fc.asyncProperty(
      fc.record({ allowlist: fc.boolean(), identity: fc.boolean() }),
      plan,
      fc.commands(COMMANDS, { maxCommands: num('PROVE_MAX', 12), size: 'max', replayPath: process.env.PROVE_REPLAY }),
      // (every sequence begins with a change started: what comes before one is only upstream moving)
      (cfg, first, cmds) =>
        (last = play(cfg, async (w, m) => {
          await new Start(first).run(m, w)
          await fc.asyncModelRun(() => ({ model: m, real: w }), cmds)
        })),
    ),
    {
      numRuns: num('PROVE_RUNS', 10),
      seed: num('PROVE_SEED', 20261223),
      ...(process.env.PROVE_PATH && { path: process.env.PROVE_PATH }),
      // the suite gives it a fixed time; a long run (pnpm prove sets PROVE_RUNS) has none
      ...(!process.env.PROVE_RUNS && { interruptAfterTimeLimit: 40_000, markInterruptAsFailure: false }),
    },
  )
  // at the time limit fast-check answers while its sequence still plays: left alone, its end took the stand-in for gh from
  // the test after this one, which then opened its pull request with the real gh
  await last?.catch(() => {})
  console.log(
    `skill-change: ${out.numRuns} sequences, seed ${out.seed}${out.interrupted ? ' (stopped at the time limit)' : ''}`,
  )
  if (process.env.PROVE_STATS)
    console.log(
      [...reached]
        .sort()
        .map(([k, n]) => `  ${String(n).padStart(5)}  ${k}`)
        .join('\n'),
    )
  if (!out.failed) return
  const [cfg, first, cmds] = out.counterexample!
  const replay = /replayPath="([^"]*)"/.exec(String(cmds))?.[1]
  assert.fail(
    `${String(out.errorInstance instanceof Error ? out.errorInstance.message : out.errorInstance)}\n\n` +
      `after ${JSON.stringify(cfg)}:\n  ${new Start(first)}\n  ${String(cmds)
        .replace(/ \/\*replayPath.*$/, '')
        .split(',')
        .join('\n  ')}\n\n` +
      `Replay: PROVE_SEED=${out.seed} PROVE_PATH="${out.counterexamplePath}"${replay ? ` PROVE_REPLAY="${replay}"` : ''} PROVE_MAX=${num('PROVE_MAX', 12)} pnpm prove skill-change --runs 1\n`,
  )
})

// --- found by the proof, fixed, kept ---------------------------------------------------------------------------------------

const NOBODY: Cfg = { allowlist: false, identity: false }
const edit = (skill: string, region: Region): Op => ({ op: 'edit', skill, region })

regression('the scratch clones are gone before a draft reads as ready (a Redraft clicked then lost its own)', PLAIN, [
  new Start([edit('alpha', 'top')]),
])
regression('a moved skill takes its script with no extension into the pull request', PLAIN, [
  new Start([{ op: 'rename', skill: 'alpha', name: 'delta', mv: true }]),
  new OpenPr(),
])
regression('a change that moves a picture is refused in words, and Redraft still reaches a pull request', PLAIN, [
  new Start([{ op: 'rename', skill: 'gamma', name: 'delta', mv: false }]),
])
regression("Open PR on a machine with no git identity commits as Concierge, not with git's refusal", NOBODY, [
  new Start([edit('alpha', 'top')]),
  new OpenPr(),
])
regression("a redraft after main moved merges into main's newer text: it does not put the older text back", PLAIN, [
  new Start([edit('alpha', 'end')]),
  new Upstream(edit('alpha', 'top')),
  new Redraft(false, [edit('beta', 'mid')]),
  new OpenPr(),
])
regression("a redraft on a draft that creates a skill main has created since leaves main's skill as it is", NOBODY, [
  new Start([edit('alpha', 'top')]),
  new Redraft(false, [{ op: 'create', name: 'epsilon' }, edit('alpha', 'top')]),
  new Upstream({ op: 'rename', skill: 'alpha', name: 'epsilon', mv: true }),
  new Redraft(false, [{ op: 'rename', skill: 'alpha', name: 'delta', mv: true }]),
])
regression("a draft's new skill that main has created since is a clash to settle, not main's skill replaced", PLAIN, [
  new Start([{ op: 'rename', skill: 'alpha', name: 'delta', mv: true }]),
  new UpstreamNear(0, 'top'),
  new Check(),
  new Redraft(false, [{ op: 'script', skill: 'alpha' }]),
])
regression('the same draft opened again within the minute gets a branch of its own, not a refused push', PLAIN, [
  new Start([edit('alpha', 'top')]),
  new OpenPr(),
  new Close(false),
  new Check(),
  new Redraft(false, [{ op: 'rename', skill: 'gamma', name: 'delta', mv: true }]),
  new OpenPr(),
])
