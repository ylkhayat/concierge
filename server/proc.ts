// Every child process Concierge starts for its work, in one place (execa underneath). Three shapes:
//   capture   run to completion: a timeout, captured output, the shape of `promisify(execFile)` (so callers don't change)
//   startChild  a long-running child (an agent CLI) as a normal ChildProcess: its streams, its events, `kill`
//   killTree  end a child and everything it started
// All of them end the child with the server (execa `cleanup`), take its whole process group down with it
// (`killDescendants`: the MCP servers an agent starts are its children, not ours) and escalate SIGTERM to SIGKILL
// (`forceKillAfterDelay`). None of that helps when the server itself is SIGKILLed, so every long-running child is also
// written to a registry file in the state folder, and the next start sweeps what a dead server left (sweepStale).
import type { ChildProcess } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { execa, execaSync } from 'execa'
import { STATE_DIR } from './paths.ts'

const FORCE_KILL_MS = 5000

type CaptureOpts = {
  cwd?: string
  env?: NodeJS.ProcessEnv
  timeout?: number
  maxBuffer?: number
  killSignal?: NodeJS.Signals
}
export type Captured = { stdout: string; stderr: string }

/**
 * Run to completion; the same promise as `promisify(execFile)`: `{ stdout, stderr }` when it exits 0, otherwise an error
 * with `code` (the exit code, or 'ENOENT'…), `killed`, `signal`, `stdout` and `stderr`, its message "Command failed: …"
 * and then the stderr (callers read it for what git said).
 */
export async function capture(file: string, args: readonly string[] = [], o: CaptureOpts = {}): Promise<Captured> {
  const r = await execa(file, [...args], {
    cwd: o.cwd,
    env: o.env ?? process.env,
    extendEnv: false,
    timeout: o.timeout,
    maxBuffer: o.maxBuffer ?? 1024 * 1024, // execFile's default; execa's is 100 MB
    killSignal: o.killSignal,
    reject: false,
    stripFinalNewline: false,
    cleanup: true,
    killDescendants: true,
    forceKillAfterDelay: FORCE_KILL_MS,
  })
  const stdout = String(r.stdout ?? ''),
    stderr = String(r.stderr ?? '')
  if (!r.failed) return { stdout, stderr }
  const sys = typeof r.code === 'string' ? r.code : undefined // a failure to start: ENOENT, EACCES
  const cmd = [file, ...args].join(' ')
  const e = Object.assign(new Error(sys ? `spawn ${file} ${sys}` : `Command failed: ${cmd}\n${stderr}`), {
    code: sys ?? r.exitCode,
    killed: !!(r.timedOut || r.isTerminated || r.isMaxBuffer) && r.signal !== undefined,
    signal: r.signal,
    cmd,
    stdout,
    stderr,
  })
  throw e
}

type StartOpts = {
  cwd?: string
  env?: NodeJS.ProcessEnv
  stdio?: ['pipe' | 'ignore', 'pipe' | 'ignore', 'pipe' | 'ignore']
  signal?: AbortSignal // as spawn's: ends the child and emits an AbortError on it
  track?: boolean // in the registry (default) so a restart can sweep it
}

/**
 * A long-running child, returned as a plain ChildProcess (stdout/stderr/stdin as streams, 'error', 'exit', 'close',
 * `kill`): execa's subprocess with its promise ignored and its output not buffered. It leads its own process group,
 * which ends with it (an agent's MCP servers reparent to the server otherwise and pile up).
 */
export function startChild(file: string, args: readonly string[], o: StartOpts = {}): ChildProcess {
  const [i = 'pipe', out = 'pipe', err = 'pipe'] = o.stdio ?? []
  const sub = execa(file, [...args], {
    cwd: o.cwd,
    env: o.env ?? process.env,
    extendEnv: false,
    stdin: i,
    stdout: out,
    stderr: err,
    buffer: false,
    reject: false,
    cleanup: true,
    killDescendants: true,
    forceKillAfterDelay: FORCE_KILL_MS,
    windowsHide: true,
  })
  // execa's subprocess is a wrapper (a promise with the child's streams); the ChildProcess itself, with `kill` made
  // execa's (the group, then SIGKILL after a delay)
  const child = (sub as unknown as { nodeChildProcess: ChildProcess }).nodeChildProcess
  // the caller works on the events; a failure is its 'error' / 'close'. Node says some failed starts itself (ENOENT) and
  // throws the others (E2BIG, ENOMEM): execa then hands back a child that never says anything, so they are said here
  let told = false
  child.once('error', () => (told = true))
  sub.then(
    (r) => {
      if (child.pid || told) return
      setImmediate(() => {
        child.emit('error', Object.assign(new Error(`spawn ${file} ${r.code ?? 'failed'}`), { code: r.code }))
        child.emit('close', null, null)
      })
    },
    () => {},
  )
  let killing = false
  child.kill = (sig?: NodeJS.Signals | number) => {
    if (killing) return false // execa's own fallback to the direct child comes back here
    killing = true
    try {
      return sub.kill(sig as NodeJS.Signals)
    } finally {
      killing = false
    }
  }
  if (o.signal) {
    const abort = () => {
      child.kill()
      // spawn's own behaviour with a signal: an 'error' that says so
      child.emit(
        'error',
        Object.assign(new Error('The operation was aborted', { cause: o.signal!.reason }), {
          name: 'AbortError',
          code: 'ABORT_ERR',
        }),
      )
    }
    if (o.signal.aborted) setImmediate(abort)
    else {
      o.signal.addEventListener('abort', abort, { once: true })
      child.once('close', () => o.signal!.removeEventListener('abort', abort))
    }
  }
  child.on('exit', () => {
    // what it left running in its group (an MCP server) goes with it; a group that is gone is nothing to say
    if (child.pid) signalGroup(child.pid, 'SIGTERM')
  })
  if (o.track !== false) track(child)
  return child
}

/** End a child and all it started: SIGTERM to its group, SIGKILL after `graceMs` if anything is left. */
export async function killTree(pid: number | undefined, graceMs = 3000): Promise<void> {
  if (!pid) return
  if (!signalGroup(pid, 'SIGTERM') && !signalPid(pid, 'SIGTERM')) return
  const end = Date.now() + graceMs
  while (Date.now() < end) {
    if (!groupAlive(pid) && !pidAlive(pid)) return
    await new Promise((r) => setTimeout(r, 50))
  }
  if (!signalGroup(pid, 'SIGKILL')) signalPid(pid, 'SIGKILL')
}

function signalGroup(pid: number, sig: NodeJS.Signals): boolean {
  try {
    process.kill(-pid, sig)
    return true
  } catch {
    return false
  }
}
function signalPid(pid: number, sig: NodeJS.Signals): boolean {
  try {
    process.kill(pid, sig)
    return true
  } catch {
    return false
  }
}
const groupAlive = (pid: number) => signalGroupProbe(-pid)
const pidAlive = (pid: number) => signalGroupProbe(pid)
function signalGroupProbe(target: number): boolean {
  try {
    process.kill(target, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM' // there, and not ours to signal
  }
}

// --- what a process is, so a recorded pid is only trusted while it is still the same process

export type Info = { start: string; cmd: string }
/** When a process started and its command line; undefined when it is gone (a zombie counts as gone). */
export function procInfo(pid: number): Info | undefined {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
    const f = stat.slice(stat.lastIndexOf(')') + 2).split(' ') // from field 3 (state) on
    if (f[0] === 'Z' || f[0] === 'X') return undefined
    const cmd = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').join(' ').trim()
    return { start: f[19], cmd }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT' && !psFallback()) return undefined
  }
  try {
    const r = execaSync('ps', ['-o', 'stat=,lstart=,command=', '-p', String(pid)], {
      env: { ...process.env, LC_ALL: 'C' },
      extendEnv: false,
      reject: false,
      timeout: 5000,
    })
    const m = /^\s*(\S+)\s+(\w{3} \w{3}\s+\d+ [\d:]{8} \d{4})\s+(.*)$/.exec(String(r.stdout).split('\n')[0])
    if (!m || m[1].startsWith('Z')) return undefined
    return { start: m[2], cmd: m[3].trim() }
  } catch {
    return undefined
  }
}
// no /proc at all (macOS): ps. A missing /proc/<pid> on a system that has /proc means the process is gone.
let hasProc: boolean | undefined
function psFallback() {
  return !(hasProc ??= (() => {
    try {
      readFileSync('/proc/self/stat')
      return true
    } catch {
      return false
    }
  })())
}

// --- the registry: one file per server process in <state>/children/<server pid>.json

type Entry = { pid: number; start: string; cmd: string }
type RegFile = { owner: { pid: number; start: string }; children: Entry[] }
export const CHILDREN_DIR = join(STATE_DIR, 'children')

export function createRegistry(dir: string) {
  const mine = new Map<number, Entry>()
  let owner: RegFile['owner'] | undefined
  const file = () => join(dir, `${process.pid}.json`)
  const write = () => {
    try {
      if (!mine.size) return rmSync(file(), { force: true })
      owner ??= { pid: process.pid, start: procInfo(process.pid)?.start ?? 'unknown' }
      mkdirSync(dir, { recursive: true })
      const body: RegFile = { owner, children: [...mine.values()] }
      writeFileSync(file() + '.tmp', JSON.stringify(body))
      renameSync(file() + '.tmp', file())
    } catch {
      /* a registry that can't be written costs the sweep, never the run */
    }
  }
  return {
    add(pid: number) {
      const info = procInfo(pid)
      if (!info) return // it ended already
      mine.set(pid, { pid, ...info })
      write()
    },
    remove(pid: number) {
      if (mine.delete(pid)) write()
    },
    size: () => mine.size,
  }
}
const registry = createRegistry(CHILDREN_DIR)
function track(child: ChildProcess) {
  const pid = child.pid
  if (!pid) return
  registry.add(pid)
  child.once('close', () => registry.remove(pid))
}

/**
 * At server start: the children a server that died without cleaning up left behind. A recorded pid is killed (its
 * process group: SIGTERM, then SIGKILL) only while it is the same process (same start time and command line): a pid
 * that has been reused by anything else is left alone. Files of a server still running (two share a state folder) are
 * not touched. Returns the pids it ended.
 */
export async function sweepStale(dir = CHILDREN_DIR, graceMs = 3000): Promise<number[]> {
  let names: string[]
  try {
    names = readdirSync(dir).filter((n) => n.endsWith('.json'))
  } catch {
    return []
  }
  const killed: number[] = []
  for (const n of names) {
    const path = join(dir, n)
    let f: RegFile
    try {
      f = JSON.parse(readFileSync(path, 'utf8'))
    } catch {
      rmSync(path, { force: true })
      continue
    }
    const o = f.owner && procInfo(f.owner.pid)
    if (o && o.start === f.owner.start) continue // its server is alive: those children are its own
    for (const e of f.children ?? []) if (await reap(e, graceMs)) killed.push(e.pid)
    rmSync(path, { force: true })
  }
  return killed
}

async function reap(e: Entry, graceMs: number): Promise<boolean> {
  if (!Number.isInteger(e.pid) || e.pid <= 1) return false
  const now = procInfo(e.pid)
  // alive but not what was recorded: the pid was reused, and it is not ours to end
  if (now && (now.start !== e.start || now.cmd !== e.cmd)) return false
  // the leader gone and its group still there: only the group we started can have that id (a pid is not handed out
  // while a group of that id exists)
  if (!groupAlive(e.pid) && !now) return false
  await killTree(e.pid, graceMs)
  return true
}
