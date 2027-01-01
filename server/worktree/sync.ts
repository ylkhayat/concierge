// concierge-wt sync and submit (pool.ts hands both to this file): how a worktree keeps up with its branch, and how its
// work reaches Publish. Run as a command, on whichever machine the worktree is on.
//
//   sync     onto its branch as GitHub has it now: its own commits and its open changes come along, nobody else's do.
//            Its own are the ones since where it was taken (the lease), less what GitHub has already. A conflict stops it
//            (exit 3), and the same command goes on once the files are settled. What it was before is written down first
//            (STATE), so --undo is exact and no stop can lose anything
//   submit   sync, then its commits are marked for Publish. Each worktree taken has a mark of its own: a second fix for
//            the same PR, from another worktree or later, stands beside the first one and never takes its place
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { SUBMITTED } from '../side.ts'
import { around, forget, keysOf, leftover, recall, remember, stagesOf, type Stages } from './settled.ts'

type Stopped = { path: string; was: string; sides: string[]; key?: string } // a file in conflict: its content when it stopped (a hash), and each side's
type State = {
  ref: string
  tip: string
  pid: number // who is at it
  before: string // HEAD as it was
  work: string // and with its open changes as a commit
  on?: string // the branch it is on
  index: string // and what was staged
  open?: true // its open changes are its last commit for now
  stopped: Stopped[] // none while it goes on by itself: found that way later, it was cut off
  at?: string // the commit it stopped at
  around?: string // and all else as it was then
  met?: true // it stopped at least once
  learned: string[] // settled here: forgotten again by --undo
}
const OPEN = 'concierge-wt: changes not committed yet'

class Stop extends Error {
  readonly code: number
  constructor(code: number, message: string) {
    super(message)
    this.code = code
  }
}
const say = (s: string) => process.stdout.write(`${s}\n`),
  warn = (s: string) => process.stderr.write(`${s}\n`)

export function open(path: string) {
  const run = (args: string[], env?: NodeJS.ProcessEnv) => {
    const all = ['-c', 'core.hooksPath=/dev/null', ...args]
    // what moves the worktree says which process it is: it may outlive this one, and nothing is done over it (cutOff)
    const moves = pidFile && ['rebase', 'reset', 'add', 'commit', 'read-tree'].includes(args[0])
    const r = spawnSync(moves ? 'sh' : 'git', moves ? ['-c', 'echo $$ > "$0"; exec git "$@"', pidFile, ...all] : all, {
      cwd: top,
      encoding: 'utf8',
      maxBuffer: 1 << 30,
      env: { ...process.env, GIT_LITERAL_PATHSPECS: '1', GIT_EDITOR: 'true', ...who, ...env },
    })
    return { ok: r.status === 0, out: r.stdout ?? '', err: (r.stderr || r.error?.message || '').trim() }
  }
  let top = path,
    pidFile = ''
  let who: NodeJS.ProcessEnv = {}
  const git = (...args: string[]) => {
    const r = run(args)
    if (!r.ok) throw new Stop(1, `git ${args[0]} failed: ${r.err || r.out}`)
    return r.out.trim()
  }
  const has = (...args: string[]) => run(args).ok
  const found = run(['rev-parse', '--show-toplevel'])
  if (!found.ok) throw new Stop(2, `${path} is no worktree`)
  top = realpathSync(found.out.trim())
  if (!has('config', 'user.email'))
    who = { GIT_COMMITTER_NAME: 'Concierge', GIT_COMMITTER_EMAIL: 'concierge@localhost' }
  const dir = git('rev-parse', '--absolute-git-dir'),
    common = git('rev-parse', '--path-format=absolute', '--git-common-dir')
  pidFile = join(dir, 'concierge-git')
  const at = join(dir, 'concierge-sync.json'),
    mark = join(dir, 'concierge-mark') // the name of this worktree's mark: taken out when it is given back (pool.ts)
  const settling = `refs/concierge/kept/settling-${basename(dirname(top))}-${basename(top)}`
  const state = (): State | undefined => (existsSync(at) ? JSON.parse(readFileSync(at, 'utf8')) : undefined)
  const keep = (s: State) => writeFileSync(at, JSON.stringify({ ...s, pid: process.pid }))
  const midway = () => existsSync(join(dir, 'rebase-merge'))
  const leaseFile = () => {
    const f = join(dirname(top), '.leases', basename(top))
    return existsSync(f) ? f : undefined
  }
  const lease = () => {
    const f = leaseFile()
    if (!f) return undefined
    const [run, ref, from, ...rest] = readFileSync(f, 'utf8').trim().split(' ')
    return { run, ref, from, rest: rest.join(' ') }
  }
  const remote = (ref: string) => has('rev-parse', '-q', '--verify', `refs/remotes/${ref}`)
  const trunk = () => run(['rev-parse', '--abbrev-ref', 'origin/HEAD']).out.trim()
  const read = (f: string) => {
    try {
      return readFileSync(join(top, f))
    } catch {
      return undefined // deleted
    }
  }
  const hash = (b: Buffer | undefined) => (b ? createHash('sha256').update(b).digest('hex') : '')
  const blob = (name: string) => run(['cat-file', 'blob', name]).out
  const stoppedAt = () => run(['rev-parse', '-q', '--verify', 'REBASE_HEAD']).out.trim()
  const unmerged = () => stagesOf(run(['ls-files', '-u', '-z']).out.split('\0'))

  /** The branch this worktree is for: the one it is on, when GitHub has it, else the one it was taken for. */
  function target(): { ref: string; from?: string } {
    const on = run(['symbolic-ref', '-q', '--short', 'HEAD']).out.trim(),
      l = lease()
    if (on && remote(`origin/${on}`)) return { ref: `origin/${on}`, ...(l?.ref === `origin/${on}` && { from: l.from }) }
    if (on && (!l || l.ref === trunk()))
      throw new Stop(
        2,
        `concierge-wt: ${on} isn't on GitHub yet, so there is nothing to keep up with or to hand over: commit on it, its first push makes its PR`,
      )
    if (!l?.ref.startsWith('origin/') || !remote(l.ref))
      throw new Stop(
        2,
        `concierge-wt: this worktree is for no branch on GitHub (${l?.ref || 'none'}): take one with concierge-wt origin/<branch>`,
      )
    return { ref: l.ref, from: l.from }
  }

  /** Its own commits, oldest first: since where it was taken, less what `tip` has already (the same change, landed). */
  function own(ref: string, tip: string, taken?: string): string[] {
    // where it started: the newest head of the branch it is built on. The lease says it; the agent may have moved on to a
    // newer one itself (a reset), which the clone's log of the branch knows
    const fork = run(['merge-base', '--fork-point', `refs/remotes/${ref}`, 'HEAD']).out.trim()
    const older = taken && fork && has('merge-base', '--is-ancestor', taken, fork)
    const from = fork && (!taken || older || !has('merge-base', '--is-ancestor', taken, 'HEAD')) ? fork : taken
    if (!from)
      throw new Stop(
        2,
        `concierge-wt: can't tell which commits here are yours: this isn't built on any head of ${ref} known here. Take a worktree with concierge-wt ${ref} and make the change there`,
      )
    const merges = git('rev-list', '--merges', 'HEAD', `^${from}`, `^${tip}`)
    if (merges)
      throw new Stop(
        2,
        `concierge-wt: there is a merge commit of yours here (${merges.slice(0, 9)}), and a branch only ever gets plain commits: undo the merge (git reset), keep your change, and run this again. Never merge a branch in: this command brings it up to date`,
      )
    const mine = git('rev-list', 'HEAD', `^${from}`).split('\n')
    return git('rev-list', '--reverse', '--topo-order', '--right-only', '--cherry-pick', `${tip}...HEAD`)
      .split('\n')
      .filter((c) => c && mine.includes(c))
  }

  /** Its open changes are open again, when they are still its last commit. */
  const reopen = () => {
    if (run(['log', '-1', '--format=%s']).out.trim() === OPEN) git('reset', '-q', 'HEAD~1')
  }

  /** It can't go on by itself: what it stopped on is written down, and said. */
  function stop(s: State, files: Map<string, Stages>, keys = keysOf(files)): never {
    s.stopped = [...files].map(([path, x]) => ({
      path,
      was: hash(read(path)),
      sides: [x[2], x[3]].filter((b) => b !== undefined),
      key: keys.get(path),
    }))
    s.at = stoppedAt()
    s.around = around(top, [...files.keys()])
    s.met = true
    keep(s)
    const subject = run(['log', '-1', '--format=%s', 'REBASE_HEAD']).out.trim()
    throw new Stop(
      3,
      `concierge-wt: ${s.ref} moved on GitHub, and ${subject === OPEN ? 'what you have not committed yet' : `your change "${subject}"`} conflicts with it in:\n${s.stopped.map((x) => `  ${x.path}`).join('\n')}\n` +
        `Edit them so both sides keep what they were for (git log -p ${s.before.slice(0, 9)}..${s.tip.slice(0, 9)} says what came in), git add or git rm one that is right as it is or should go, then run the same concierge-wt command again. To go back: concierge-wt sync --undo`,
    )
  }

  /** Go on with the rebase until it is through, or stops on something only whoever works here can settle. */
  function carry(s: State, first: string[], env?: NodeJS.ProcessEnv) {
    let r = run(first, env)
    for (let same = 0, was = ''; !r.ok;) {
      if (!midway()) {
        reopen()
        rmSync(at, { force: true })
        throw new Stop(1, `concierge-wt: it could not be brought forward, and is as it was: ${r.err || r.out}`)
      }
      const files = unmerged()
      const keys = keysOf(files)
      for (const path of [...files.keys()]) {
        const known = recall(common, keys.get(path))
        if (!known) continue
        writeFileSync(join(top, path), known)
        git('add', '--', path)
        files.delete(path)
        warn(
          `concierge-wt: ${path} was in this same conflict before, and is settled the same way: read it, and change it if it is wrong`,
        )
      }
      if (files.size) stop(s, files, keys)
      const here = run(['rev-parse', 'HEAD', 'REBASE_HEAD']).out
      same = here === was ? same + 1 : 0
      was = here
      if (same > 2)
        throw new Stop(
          1,
          `concierge-wt: the rebase does not go on: ${r.err || r.out}\nTo go back: concierge-wt sync --undo`,
        )
      r = run(['rebase', '--continue'])
    }
  }

  /** The files it stopped on, settled by whoever works here: said when one isn't, remembered when they are. */
  function settle(s: State) {
    const still = unmerged(),
      before = new Map(s.stopped.map((x) => [x.path, x]))
    // it was taken past that stop with git itself (--continue, --skip): what it is at now is another one
    const went = stoppedAt() !== s.at
    const open = [...still].filter(([path, x]) => {
      const sides = [x[2], x[3]].filter((b) => b !== undefined),
        was = went ? undefined : before.get(path)
      return (
        leftover(read(path)?.toString(), sides.map(blob)) ||
        (was ? hash(read(path)) === was.was : sides.length < 2 || run(['hash-object', '--', path]).out.trim() === x[2])
      )
    })
    if (went && open.length) stop(s, new Map(open))
    const left = went
      ? []
      : s.stopped.filter((x) => !still.has(x.path) && leftover(read(x.path)?.toString(), x.sides.map(blob)))
    const names = [...open.map(([path]) => path), ...left.map((x) => x.path)]
    if (names.length)
      throw new Stop(
        3,
        `concierge-wt: not settled yet (conflict markers, or as it was when it stopped; git add or git rm one that is right as it is):\n${names.map((x) => `  ${x}`).join('\n')}`,
      )
    // the files alone are the whole answer only when nothing else was changed for it
    if (!went && around(top, [...before.keys()]) === s.around)
      for (const x of s.stopped) {
        const now = read(x.path)
        if (!x.key || !now) continue
        remember(common, x.key, now)
        s.learned.push(x.key)
      }
    if (still.size) git('add', '-A', '--', ...still.keys())
    git('add', '-u') // what else was changed to settle them
    // kept until the sync is through: one killed on the way starts again, and a hand's work is not to be done twice
    const as = { GIT_AUTHOR_NAME: 'Concierge', GIT_AUTHOR_EMAIL: 'concierge@localhost' }
    const now = run(
      ['commit-tree', git('write-tree'), '-p', 'HEAD', '-m', 'concierge-wt: settled so far'],
      as,
    ).out.trim()
    if (now) git('update-ref', settling, now)
    s.stopped = []
    keep(s)
  }

  /** Markers in its own work that neither GitHub's version nor its own had: a conflict that went through unsettled. */
  function clean(s: State) {
    if (!s.met) return
    const bad = run(['diff', '--name-only', '-z', s.tip])
      .out.split('\0')
      .filter(
        (f) =>
          f &&
          leftover(
            read(f)?.toString(),
            [s.tip, s.work].map((c) => blob(`${c}:${f}`)),
          ),
      )
    if (!bad.length) return
    s.stopped = bad.map((path) => ({ path, was: '', sides: [] }))
    keep(s)
    throw new Stop(
      3,
      `concierge-wt: conflict markers went into your commits. Settle these, commit, and run the same command again:\n${bad.map((f) => `  ${f}`).join('\n')}`,
    )
  }

  /** Everything as it was before the sync: HEAD, what was open, what was staged. */
  function back(s: State) {
    if (midway() && !has('rebase', '--abort')) {
      // cut off so early or so late that git can't read its own notes
      rmSync(join(dir, 'rebase-merge'), { recursive: true, force: true })
      if (s.on) git('symbolic-ref', 'HEAD', `refs/heads/${s.on}`)
      git('reset', '-q', '--hard', s.work)
    }
    reopen()
    if (run(['rev-parse', 'HEAD']).out.trim() === s.before) git('read-tree', s.index)
    rmSync(at, { force: true })
  }

  /** A sync that was killed: its last git may still be at work, and its lock may be left. */
  function cutOff(s: State) {
    // (a number this old may be another program's by now)
    const alive = (pid: number, file: string) => {
      if (!pid || pid === process.pid || Date.now() - statSync(file).mtimeMs > 30 * 60_000) return false
      try {
        // (ended, and nobody collected it: a container's first process may not)
        if (/\) Z /.test(readFileSync(`/proc/${pid}/stat`, 'utf8'))) return false
      } catch {} // (no /proc here, or it is gone)
      try {
        return process.kill(pid, 0)
      } catch (e) {
        return (e as NodeJS.ErrnoException).code === 'EPERM'
      }
    }
    const busy = new Stop(
      2,
      'concierge-wt: a sync of this worktree is under way: wait for it to end, then run this again',
    )
    if (alive(s.pid, at)) throw busy
    for (let i = 0; existsSync(pidFile) && alive(Number(readFileSync(pidFile, 'utf8')), pidFile); i++) {
      if (i > 60) throw busy
      spawnSync('sleep', ['1'])
    }
    rmSync(join(dir, 'index.lock'), { force: true })
  }

  function finish(s: State) {
    reopen()
    clean(s)
    if (s.met) run(['update-ref', '-d', settling])
    const f = leaseFile(),
      l = lease()
    if (f && l?.ref === s.ref) writeFileSync(f, `${[l.run, l.ref, s.tip, l.rest].join(' ').trim()}\n`)
    rmSync(at, { force: true })
    return { ref: s.ref, tip: s.tip }
  }

  function sync(): { ref: string; tip: string; moved: boolean } {
    const s = state()
    if (midway() && !s)
      throw new Stop(
        2,
        'concierge-wt: a rebase of your own is under way here: finish it, or git rebase --abort, then run this again',
      )
    if (s && !s.stopped.length) cutOff(s)
    if (s && midway()) {
      if (s.stopped.length) {
        settle(s)
        carry(s, ['rebase', '--continue'])
        return { ...finish(s), moved: true }
      }
      // git may have a commit down as done that it never put on: from the start again, not on from there
      back(s)
      if (s.met && has('rev-parse', '-q', '--verify', settling))
        warn(
          `concierge-wt: the sync before this one was cut off, so it starts again; what you had settled is in ${settling} (git show ${settling}:<file>)`,
        )
    } else if (s) {
      // it was finished or given up with git itself, or cut off before or after the rebase
      reopen()
      clean(s)
      rmSync(at, { force: true })
    }
    for (const [f, what] of [
      ['MERGE_HEAD', 'merge'],
      ['CHERRY_PICK_HEAD', 'cherry-pick'],
      ['REVERT_HEAD', 'revert'],
      ['rebase-apply', 'rebase or am'],
    ])
      if (existsSync(join(dir, f)))
        throw new Stop(2, `concierge-wt: a ${what} is under way here: finish it, or abort it, then run this again`)
    const clash = [...unmerged().keys()]
    if (clash.length)
      throw new Stop(
        2,
        `concierge-wt: these are in conflict here already, settle them first:\n${clash.map((f) => `  ${f}`).join('\n')}`,
      )
    const { ref, from } = target(),
      b = ref.slice('origin/'.length)
    let asked = false
    // several at once in one clone get in each other's way for a moment: tried again
    for (let i = 0; i < 4 && !asked; i++) {
      if (i) spawnSync('sleep', [String(0.3 * i)])
      asked = has(
        '-c',
        'http.lowSpeedLimit=1',
        '-c',
        'http.lowSpeedTime=20',
        'fetch',
        '-q',
        '--no-tags',
        'origin',
        `+refs/heads/${b}:refs/remotes/${ref}`,
      )
    }
    if (!asked) warn(`concierge-wt: GitHub could not be asked; this is ${ref} as of the last time`)
    const tip = git('rev-parse', `refs/remotes/${ref}`)
    const mine = own(ref, tip, from)
    const before = git('rev-parse', 'HEAD'),
      on = run(['symbolic-ref', '-q', '--short', 'HEAD']).out.trim()
    const next: State = {
      ref,
      tip,
      pid: process.pid,
      before,
      work: before,
      ...(on && { on }),
      index: git('write-tree'),
      stopped: [],
      learned: [],
    }
    if (has('merge-base', '--is-ancestor', tip, 'HEAD')) return { ...finish(next), moved: false }
    keep(next)
    if (git('status', '--porcelain')) {
      next.open = true
      keep(next)
      git('add', '-A')
      const as = { GIT_AUTHOR_NAME: 'Concierge', GIT_AUTHOR_EMAIL: 'concierge@localhost' }
      const c = run(['commit', '-q', '--no-verify', '-m', OPEN], as)
      if (!c.ok) {
        git('read-tree', next.index)
        rmSync(at, { force: true })
        throw new Stop(1, `concierge-wt: your open changes could not be put aside, nothing was moved: ${c.err}`)
      }
      next.work = git('rev-parse', 'HEAD')
      keep(next)
      mine.push(next.work)
    }
    if (!mine.length) git('reset', '-q', '--hard', tip)
    else {
      // exactly these commits, in this order
      const todo = join(dir, 'concierge-todo')
      writeFileSync(todo, mine.map((c) => `pick ${c}\n`).join(''))
      carry(
        next,
        [
          'rebase',
          '-i',
          '--empty=drop',
          '--no-autosquash',
          '--no-autostash',
          '--no-update-refs',
          '--onto',
          tip,
          'HEAD~0',
        ],
        {
          GIT_SEQUENCE_EDITOR: `cp '${todo.replaceAll("'", `'\\''`)}'`,
        },
      )
    }
    return { ...finish(next), moved: true }
  }

  function undo() {
    const s = state()
    if (!s || !midway()) throw new Stop(2, 'concierge-wt: no sync is under way here')
    back(s)
    for (const k of s.learned) forget(common, k)
  }

  function submit(give: boolean) {
    const uncommitted = () => {
      const l = run(['-c', 'core.quotePath=false', 'status', '--short', '-uno']).out.trimEnd()
      if (l) throw new Stop(2, `concierge-wt: nothing was handed over: commit these first, or put them back:\n${l}`)
    }
    if (!midway() && !state()) uncommitted()
    if (!midway() && target().ref === trunk())
      throw new Stop(
        2,
        `concierge-wt: this is on the default branch, and nothing is handed over to that: take the PR's branch (concierge-wt origin/<branch>), or make a branch here and open its PR`,
      )
    const { ref, tip } = sync()
    uncommitted() // what was open when a sync before this one began is open again now
    const subjects = git('log', '--format=%s', `${tip}..HEAD`).split('\n').filter(Boolean)
    if (subjects.includes(OPEN))
      throw new Stop(
        2,
        `concierge-wt: nothing was handed over: "${OPEN}" is among your commits (a sync ended outside concierge-wt). Take it apart (git reset), commit what belongs in the fix, and run this again`,
      )
    const extra = run(['ls-files', '--others', '--exclude-standard', '-z']).out.split('\0').filter(Boolean)
    if (extra.length)
      warn(
        `concierge-wt: not in your commits, so not handed over:\n${extra
          .slice(0, 5)
          .map((f) => `  ${f}`)
          .join('\n')}${extra.length > 5 ? `\n  and ${extra.length - 5} more` : ''}`,
      )
    const b = ref.slice('origin/'.length)
    if (!subjects.length) say(`nothing to hand over: ${ref} has all of it`)
    else {
      const name = existsSync(mark) ? readFileSync(mark, 'utf8').trim() : `${Date.now()}-${process.pid}`
      writeFileSync(mark, name)
      git('update-ref', `${SUBMITTED}${name}/${b}`, 'HEAD')
      say(
        `submitted for ${b}: ${subjects.length} commit(s), marked for Publish (${git('rev-parse', '--short', 'HEAD')})`,
      )
    }
    const f = leaseFile()
    if (give && f) {
      rmSync(mark, { force: true })
      writeFileSync(f, 'free\n')
    }
  }
  return { sync, undo, submit, ahead: (tip: string) => git('rev-list', '--count', `${tip}..HEAD`) }
}

/** `sync [path] [--undo]` · `submit [path] [--done]`: the exit code. */
export function main(argv: string[]): number {
  const [cmd, ...rest] = argv,
    flags = rest.filter((a) => a.startsWith('-')),
    paths = rest.filter((a) => !a.startsWith('-'))
  try {
    const flag = cmd === 'sync' ? '--undo' : '--done'
    if (paths.length > 1 || flags.some((f) => f !== flag))
      throw new Stop(2, `usage: concierge-wt ${cmd} [${flag}] [path]`)
    const w = open(paths[0] ?? process.cwd())
    if (cmd === 'submit') w.submit(flags.length > 0)
    else if (flags.length) {
      w.undo()
      say('as it was before the sync')
    } else {
      const r = w.sync()
      say(
        r.moved
          ? `moved to ${r.ref} as it is now (${r.tip.slice(0, 9)}), with ${w.ahead(r.tip)} commit(s) of yours on top`
          : `on ${r.ref} as it is now (${r.tip.slice(0, 9)})`,
      )
    }
    return 0
  } catch (e) {
    warn((e as Error).message)
    return e instanceof Stop ? e.code : 1
  }
}
if (import.meta.main) process.exit(main(process.argv.slice(2)))
