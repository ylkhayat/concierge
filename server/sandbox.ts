// Agent sandboxing, stage 1 (docs/sandbox.md): an egress allowlist and write confinement for the agent CLIs, with
// Anthropic's sandbox-runtime (bubblewrap on Linux). On by default: every `launch` goes through it, in config `sandbox`
// mode 'log' (the default) or 'enforce'; mode 'off' skips it (no init, no wrapper) and the run's first stderr line says so.
//
//   off      the runs are not sandboxed. Nothing is started, wrapped or logged.
//   log      sandbox-runtime cannot only watch: a proxy either lets a host through or it doesn't. So 'log' is "every host
//            allowed through the proxy, and each one logged", the filesystem left open. Writes are NOT logged
//            (sandbox-runtime reports denied writes only; a log mode that denied nothing would see none). Use it to learn
//            each CLI's hosts, then add what is missing to `sandboxHosts` and switch to 'enforce'.
//   enforce  the agent starts inside the sandbox: only the hosts in HOSTS (+ config `sandboxHosts`) are reachable through
//            sandbox-runtime's proxy, only the run's folders, the agent's own home and /tmp are writable, and Concierge's
//            keys (deniedReads), the other accounts' sign-ins and the Docker socket are unreadable.
//
// A sandbox that cannot start (a failure, not a switch) never stops a run: the run goes on unsandboxed and its stderr says so.
// Stage 2 (masking secrets) is not here.
import { EventEmitter } from 'node:events'
import { appendFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { PassThrough } from 'node:stream'
import { randomBytes } from 'node:crypto'
import type { ChildProcess } from 'node:child_process'
import { readdirSync, readFileSync, realpathSync } from 'node:fs'
import { config } from './store.ts'
import { CONFIG_DIR, STATE_DIR, setting } from './paths.ts'
import { capture, startChild } from './proc.ts'
import { homeRel, SIGN_IN } from './signinRules.ts'

export type SandboxMode = 'off' | 'log' | 'enforce'

/** The mode: config `sandbox` when it is 'off' or 'enforce', else 'log'. */
export const sandboxMode = (): SandboxMode =>
  config.sandbox === 'enforce' ? 'enforce' : config.sandbox === 'off' ? 'off' : 'log'

// --- the policy: one table ---------------------------------------------------------------------------------------
// Derived from the spike (dev/spikes/sandbox) and each CLI's docs; a first answer, not a measured one. Run once in 'log'
// mode and compare. Patterns are sandbox-runtime's: `host` or `*.host`.
const COMMON_HOSTS = [
  'github.com',
  'api.github.com',
  '*.githubusercontent.com', // raw files, release assets, git over https redirects
  'codeload.github.com',
  'registry.npmjs.org',
  '*.npmjs.org',
  'registry.yarnpkg.com',
  'pypi.org',
  'files.pythonhosted.org',
  'crates.io',
  'index.crates.io',
  'static.crates.io',
  'proxy.golang.org',
  'sum.golang.org',
  'rubygems.org',
]
export const HOSTS: Record<string, string[]> = {
  claude: ['api.anthropic.com', 'console.anthropic.com', 'platform.claude.com', 'claude.ai', 'statsig.anthropic.com'],
  openai: ['api.openai.com', 'auth.openai.com', 'chatgpt.com', '*.chatgpt.com'],
  copilot: ['api.githubcopilot.com', '*.githubcopilot.com', 'copilot-proxy.githubusercontent.com'],
  gemini: [
    'generativelanguage.googleapis.com',
    'cloudcode-pa.googleapis.com',
    'oauth2.googleapis.com',
    'www.googleapis.com',
    'accounts.google.com',
  ],
  // its own models and its list of them; a provider's own API host is added in config `sandboxHosts`
  opencode: ['opencode.ai', '*.opencode.ai', 'models.dev', 'openrouter.ai', 'api.openai.com'],
  llama: [], // Claude Code against Ollama: the Ollama host is added from its address (below); a loopback one is refused by the proxy
}
const HOST = /^(\*\.)?[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/i
/** Whether a string is a host entry `sandboxHosts` accepts (config validation uses it). */
export const validHost = (h: unknown): h is string => typeof h === 'string' && h.length <= 253 && HOST.test(h)

/** What a run of this CLI may reach: its own hosts, the common ones, config `sandboxHosts`, and an Ollama host. */
export function allowedHosts(kind: string, extra: string[] = []): string[] {
  return [
    ...new Set([...(HOSTS[kind] ?? []), ...COMMON_HOSTS, ...(config.sandboxHosts ?? []).filter(validHost), ...extra]),
  ]
}

const DOCKER_SOCKETS = ['/var/run/docker.sock', '/run/docker.sock']
// the checkout as the container sees it (docker-compose.yml mounts all of it, only to read who owns it)
const CHECKOUT = '/.checkout'
/**
 * Never readable by an agent: Concierge's keys, this machine's values for the bank, the token the machines share (it
 * starts runs on any of them), the container's own settings, and the Docker socket (never writable or connectable either).
 */
export const deniedReads = () => [
  join(CONFIG_DIR, 'secrets.json'),
  join(CONFIG_DIR, 'mcp.env'),
  join(STATE_DIR, 'worker-token'),
  join(CHECKOUT, '.env'),
  join(CHECKOUT, '.env.fleet'),
  ...DOCKER_SOCKETS,
]
const real = (p: string) => {
  try {
    return realpathSync(p)
  } catch {
    return p // not there: nothing to read
  }
}
/** The sign-in files of the accounts this run is not on: `env` says which folders are its own (its nested tools' too). */
export function othersSignIns(env: NodeJS.ProcessEnv): string[] {
  const at = (kind: keyof typeof SIGN_IN, home: string) => SIGN_IN[kind].files.map((f) => join(home, f))
  // the first account of each kind, where an environment puts it
  const first = (e: NodeJS.ProcessEnv) => {
    const home = e.HOME ?? homedir()
    return [
      ...at('claude', e.CLAUDE_CONFIG_DIR ?? join(home, '.claude')),
      ...at('openai', e.CODEX_HOME ?? join(home, '.codex')),
      ...at('gemini', e.GEMINI_CLI_HOME ?? home),
    ]
  }
  const added = (config.accounts ?? []).flatMap((a) => {
    const rel = homeRel(a.id, a.kind)
    // where this machine keeps it, and where the settings say it is (written by another machine, or set by hand)
    return [...(rel ? [join(CONFIG_DIR, rel)] : []), ...(a.home ? [a.home] : [])].flatMap((h) => at(a.kind, h))
  })
  const own = new Set(first(env).map(real))
  return [...new Set([...first(process.env), ...added])].filter((f) => !own.has(real(f)))
}

/** The agent's own folder(s) it keeps its login and sessions in, by CLI (the env says where an account's is). */
export function agentHomes(kind: string, env: NodeJS.ProcessEnv): string[] {
  const home = env.HOME ?? homedir()
  const own: Record<string, string[]> = {
    claude: [env.CLAUDE_CONFIG_DIR ?? join(home, '.claude'), join(home, '.claude.json')],
    llama: [env.CLAUDE_CONFIG_DIR ?? join(home, '.claude'), join(home, '.claude.json')],
    openai: [env.CODEX_HOME ?? join(home, '.codex')],
    gemini: [join(env.GEMINI_CLI_HOME ?? home, '.gemini')],
    copilot: [join(home, '.copilot')],
    opencode: env.XDG_DATA_HOME ? [join(env.XDG_DATA_HOME, '..')] : [join(home, '.local', 'share', 'opencode')],
  }
  // npm exec (an MCP server) and the tools' caches
  return [...(own[kind] ?? []), join(home, '.npm'), join(home, '.cache')]
}

/** The folders a run may write: its cwd, each --add-dir, the git folder a worktree's commits go to, its agent's home, /tmp. */
export function writablePaths(
  kind: string,
  args: readonly string[],
  cwd: string | undefined,
  env: NodeJS.ProcessEnv,
  git?: string,
): string[] {
  const dirs: string[] = []
  if (cwd) dirs.push(resolve(cwd))
  for (let i = 0; i < args.length - 1; i++) if (args[i] === '--add-dir') dirs.push(resolve(cwd ?? '.', args[i + 1]))
  return [...new Set([...dirs, ...(git ? [git] : []), ...agentHomes(kind, env), '/tmp'])]
}

// --- the manager (sandbox-runtime), loaded only when needed ----------------------------------------------------------
type Manager = {
  initialize(
    cfg: unknown,
    ask?: (p: { host: string; port?: number }) => Promise<boolean | { allow: false; reason: string }>,
  ): Promise<void>
  wrapWithSandboxArgv(
    command: string,
    binShell?: string,
    customConfig?: unknown,
    abort?: AbortSignal,
    cwd?: string,
    options?: { commandId?: string },
  ): Promise<{ argv: string[]; env: NodeJS.ProcessEnv }>
  registerCommandNetworkLists(id: string, lists: { allowedDomains?: string[] }): void
  unregisterCommandNetworkLists(id: string): void
  reset?(): Promise<void>
}
// the seams the tests replace
export const deps = {
  startChild,
  capture,
  signalGroup: (pid: number, sig: NodeJS.Signals) => {
    try {
      process.kill(-pid, sig)
    } catch {
      /* gone already */
    }
  },
  processes: (): Proc[] => readProcs(),
  signal: (pid: number, sig: NodeJS.Signals) => {
    try {
      process.kill(pid, sig)
    } catch {
      /* gone already */
    }
  },
  now: () => Date.now(),
  load: async (): Promise<Manager> => {
    // for tests only (server/test-env.ts sets it): runs start as plain children, as when sandbox-runtime is missing
    if (setting('SANDBOX_RUNTIME') === 'none') throw new Error('sandbox-runtime is switched off for this test run')
    return (await import('@anthropic-ai/sandbox-runtime')).SandboxManager as unknown as Manager
  },
}

let manager: Manager | undefined
let starting: Promise<boolean> | undefined
let failure: string | undefined

const seen = new Map<string, { n: number; allowed: boolean; at: number }>() // host:port, for the run summaries and the log file
const LOG = () => join(STATE_DIR, 'sandbox-hosts.log')
function record(host: string, port: number | undefined, allowed: boolean) {
  const k = `${host}${port ? `:${port}` : ''}`
  const e = seen.get(k)
  seen.set(k, { n: (e?.n ?? 0) + 1, allowed, at: Date.now() })
  if (!e) {
    try {
      mkdirSync(STATE_DIR, { recursive: true })
      appendFileSync(LOG(), `${new Date().toISOString()} ${allowed ? 'allowed' : 'denied'} ${mode()} ${k}\n`)
    } catch {
      /* a log that cannot be written is not worth a run */
    }
  }
}
const mode = sandboxMode

/**
 * Start sandbox-runtime's proxies (once). Resolves true when the sandbox is ready; false, with the reason kept
 * (`sandboxFailure()`), when it cannot be: the package missing, bubblewrap missing, a seccomp profile that forbids
 * namespaces. Never throws: a run goes on without it.
 */
export function initSandbox(): Promise<boolean> {
  if (manager) return Promise.resolve(true)
  starting ??= (async () => {
    try {
      const m = await deps.load()
      await m.initialize(
        {
          // per-run lists are registered per command (registerCommandNetworkLists); none here, so nothing is allowed by default
          network: { allowedDomains: [], deniedDomains: [] },
          filesystem: { denyRead: deniedReads(), allowWrite: ['/tmp'], denyWrite: [] },
          // the spike: bubblewrap under Docker's seccomp needs a custom profile (docker/seccomp-bwrap.json) AND this
          enableWeakerNestedSandbox: true,
        },
        async ({ host, port }) => {
          const log = mode() === 'log'
          record(host, port, log)
          return log
            ? true
            : { allow: false, reason: `${host} is not on the sandbox's host list (config sandboxHosts)` }
        },
      )
      manager = m
      failure = undefined
      startReaper()
      console.log(`sandbox: ${mode()}`)
      return true
    } catch (e) {
      failure = (e as Error).message || String(e)
      console.warn(`sandbox: could not start, runs go on unsandboxed: ${failure}`)
      starting = undefined // a later run may try again (the file may have been fixed)
      return false
    }
  })()
  return starting
}
export const sandboxFailure = () => failure

// --- starting a child ------------------------------------------------------------------------------------------------
export type LaunchOpts = Parameters<typeof startChild>[2]

/**
 * What a tool must not wait on in a run nobody watches: gh's login prompts, its update check and its spinner, git's
 * password prompt. Set only when the run's env does not say otherwise. (These are real, documented variables of gh and
 * git; no per-request timeout exists for either, so none is invented.)
 */
export const QUIET_TOOLS: Record<string, string> = {
  GH_PROMPT_DISABLED: '1',
  GH_NO_UPDATE_NOTIFIER: '1',
  GH_NO_EXTENSION_UPDATE_NOTIFIER: '1',
  GH_SPINNER_DISABLED: '1',
  NO_COLOR: '1',
  GIT_TERMINAL_PROMPT: '0',
}
const quiet = (env: NodeJS.ProcessEnv | undefined): NodeJS.ProcessEnv => {
  const e = { ...(env ?? process.env) }
  for (const [k, v] of Object.entries(QUIET_TOOLS)) e[k] ??= v
  return e
}

// --- ending a run's whole tree ---------------------------------------------------------------------------------------
// A wrapped run is bash > bwrap > (its own pid and session namespace) > the agent, and socat bridges of its own. The
// child leads a process group (proc.ts startChild); the group is signalled when the child exits (a SIGTERM), but
// anything in it that ignores SIGTERM (a pid 1 of a namespace does, from outside) stays. So the group gets a SIGKILL
// after a short grace, whatever the way the run ended, and on server exit.
const GRACE_MS = 3000
const live = new Set<number>() // the pids (= group ids) of runs still going
let exitHook = false
function endGroup(pid: number) {
  deps.signalGroup(pid, 'SIGTERM')
  setTimeout(() => deps.signalGroup(pid, 'SIGKILL'), GRACE_MS).unref()
}
function watchExit() {
  if (exitHook) return
  exitHook = true
  process.on('exit', () => {
    for (const pid of live) deps.signalGroup(pid, 'SIGKILL')
  })
}
/** Quote one word for sh. */
export const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
const MAX_COMMAND = 100_000 // one -c argument may be 128 KB on Linux, and the sandbox wraps the command in more of it

/**
 * `startChild`, through the sandbox: a ChildProcess that starts once the wrapped argv is ready (wrapping is async, spawning is not), its streams, events and `kill` those of the
 * real child. `kind` is the CLI's kind (providers.ts kindOf), or 'job': a command an agent asked Concierge to run because
 * it needs this machine's network, which no sandboxed run has. So a job is confined in 'enforce' only; in 'log', which
 * confines no files and refuses no host, the one thing the sandbox would do is take that network away.
 */
export function launch(kind: string, file: string, args: readonly string[], o: LaunchOpts = {}): ChildProcess {
  const stdio = o.stdio ?? []
  const shim = new EventEmitter() as ChildProcess & { pid?: number }
  const out = new PassThrough(),
    err = new PassThrough(),
    inn = stdio[0] === 'ignore' ? null : new PassThrough()
  Object.assign(shim, {
    stdout: stdio[1] === 'ignore' ? null : out,
    stderr: stdio[2] === 'ignore' ? null : err,
    stdin: inn,
  })
  let real: ChildProcess | undefined,
    killed: NodeJS.Signals | number | undefined | null = null
  shim.kill = (sig?: NodeJS.Signals | number) => {
    if (real) {
      const ok = real.kill(sig)
      if (real.pid && sig !== 0) endGroup(real.pid) // the whole tree, not only the wrapper
      return ok
    }
    killed = sig ?? 'SIGTERM'
    return true
  }
  Object.defineProperty(shim, 'pid', { get: () => real?.pid })
  const note = (s: string) => err.write(`[sandbox] ${s}\n`)
  const since = Date.now()
  void (async () => {
    let id: string | undefined,
      start: { file: string; args: readonly string[]; env?: NodeJS.ProcessEnv } = { file, args, env: o.env }
    try {
      if (mode() === 'off') note('the sandbox is OFF (config sandbox: off). This run is NOT sandboxed.')
      else if (kind === 'job' && mode() === 'log') {
        // started as it is, with this machine's network
      } else if (!(await initSandbox()))
        note(`not running: ${failure ?? 'it could not start'}. This run is NOT sandboxed.`)
      else {
        const env = o.env ?? process.env
        const git = o.cwd ? await gitFolder(o.cwd) : undefined
        const enforce = mode() === 'enforce'
        const command = [file, ...args].map(shq).join(' ')
        if (command.length > MAX_COMMAND)
          throw new Error(`the command is ${command.length} characters, too long to wrap`)
        id = randomBytes(16).toString('base64url')
        let extra: string[] = []
        if (kind === 'llama') extra = ollamaHost(env)
        if (enforce) manager!.registerCommandNetworkLists(id, { allowedDomains: allowedHosts(kind, extra) })
        const w = await manager!.wrapWithSandboxArgv(
          command,
          undefined,
          {
            // log mode: the filesystem stays open (see the top of this file); enforce: confined
            filesystem: enforce
              ? {
                  denyRead: [...deniedReads(), ...othersSignIns(env)],
                  allowWrite: writablePaths(kind, args, o.cwd, env, git),
                  denyWrite: DOCKER_SOCKETS,
                }
              : { denyRead: [], allowWrite: [], denyWrite: [], disabled: true },
          },
          undefined,
          o.cwd,
          { commandId: id },
        )
        start = { file: w.argv[0], args: w.argv.slice(1), env: quiet(o.env) } // the env is the run's own: sandbox-runtime bakes its proxy variables into the command
        note(
          mode() === 'log'
            ? 'log mode: every host allowed and logged, files not confined.'
            : "enforce: egress limited to the host list, writes to the run's folders.",
        )
      }
    } catch (e) {
      if (id) manager?.unregisterCommandNetworkLists(id)
      id = undefined
      note(`could not wrap the command (${(e as Error).message}). This run is NOT sandboxed.`)
      start = { file, args, env: o.env }
    }
    try {
      real = deps.startChild(start.file, start.args, { ...o, env: quiet(start.env) })
    } catch (e) {
      // refused before anything started (an argument with a NUL in it): told as a failed start is, so whoever waits is freed
      if (id) manager?.unregisterCommandNetworkLists(id)
      note(`could not start: ${(e as Error).message}`)
      out.end()
      err.end()
      setImmediate(() => {
        shim.emit('error', e)
        shim.emit('close', null, null)
      })
      return
    }
    const pid = real.pid
    if (pid) {
      live.add(pid)
      watchExit()
    }
    if (killed !== null) shim.kill(killed as NodeJS.Signals)
    real.stdout?.pipe(out)
    real.stderr?.pipe(err, { end: false })
    inn?.pipe(real.stdin!)
    real.on('error', (e) => shim.emit('error', e))
    real.on('exit', (c, s) => shim.emit('exit', c, s))
    real.once('close', (c, s) => {
      if (pid) {
        live.delete(pid)
        endGroup(pid) // what the run left behind: its bridges, an MCP server, a hung tool
      }
      if (id) manager?.unregisterCommandNetworkLists(id)
      if (id) {
        const hosts = [...seen].filter(([, v]) => v.at >= since)
        if (hosts.length)
          note(
            `${mode() === 'log' ? 'hosts contacted' : 'hosts refused'} while this run was going (others' runs included): ${hosts.map(([h, v]) => `${h}${v.allowed ? '' : ' (denied)'}`).join(', ')}`,
          )
      }
      err.end()
      setImmediate(() => shim.emit('close', c, s))
    })
  })()
  return shim
}

/** The host of a llama account's Ollama address, as it can be allowed. */
function ollamaHost(env: NodeJS.ProcessEnv): string[] {
  try {
    const h = new URL(env.ANTHROPIC_BASE_URL ?? '').hostname
    return validHost(h) ? [h] : []
  } catch {
    return []
  }
}

/** The git folder a worktree's commits go to (the main repository's), when cwd is in a repository. */
async function gitFolder(cwd: string): Promise<string | undefined> {
  try {
    const { stdout } = await deps.capture('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      cwd,
      timeout: 5000,
    })
    return stdout.trim() || undefined
  } catch {
    return undefined
  }
}

/** For the tests: forget what was started. */
export function resetSandboxForTest() {
  manager = undefined
  starting = undefined
  failure = undefined
  seen.clear()
  live.clear()
}

// --- the reaper: bridges nobody owns -----------------------------------------------------------------------------------
export type Proc = { pid: number; ppid: number; uid: number; cmd: string; startedMs: number }
/** The processes of this machine, from /proc (Linux); none where there is no /proc. */
function readProcs(): Proc[] {
  const out: Proc[] = []
  let names: string[]
  try {
    names = readdirSync('/proc')
  } catch {
    return out
  }
  let up = 0
  const hz = 100
  try {
    up = Number(readFileSync('/proc/uptime', 'utf8').split(' ')[0])
  } catch {
    return out
  }
  const boot = Date.now() - up * 1000
  for (const n of names) {
    if (!/^\d+$/.test(n)) continue
    try {
      const stat = readFileSync(`/proc/${n}/stat`, 'utf8')
      const f = stat.slice(stat.lastIndexOf(')') + 2).split(' ') // from field 3 (state)
      if (f[0] === 'Z' || f[0] === 'X') continue
      const uid = Number(/^Uid:\s+(\d+)/m.exec(readFileSync(`/proc/${n}/status`, 'utf8'))?.[1])
      const cmd = readFileSync(`/proc/${n}/cmdline`, 'utf8').split('\0').join(' ').trim()
      out.push({ pid: +n, ppid: +f[1], uid, cmd, startedMs: boot + (Number(f[19]) / hz) * 1000 })
    } catch {
      /* gone while we looked */
    }
  }
  return out
}

/**
 * The relay sandbox-runtime starts inside a run's namespace (linux-sandbox-utils.js buildSandboxCommand), exactly:
 * `socat TCP6-LISTEN:<3128|1080>,ipv6only=0,fork,reuseaddr,backlog=4096 UNIX-CONNECT:<its socket>` (or the TCP4 twin
 * where IPv6 fails). Nothing looser: a socat of anyone else's is never matched.
 */
export const BRIDGE =
  /^(?:\S*\/)?socat (?:TCP6-LISTEN:(?:3128|1080),ipv6only=0|TCP4-LISTEN:(?:3128|1080)),fork,reuseaddr,backlog=4096 UNIX-CONNECT:\S*claude-(?:http|socks)-[0-9a-f]+\.sock$/
const BRIDGE_GRACE_MS = 60_000 // a bridge is born with its run; younger than this is never judged

/**
 * Kill the bridges that belong to no run of ours: a socat matching BRIDGE, owned by our uid, older than the grace, with
 * no live run's process among its ancestors. Returns the pids signalled (and logs each). SIGTERM, then SIGKILL after a grace.
 */
export function reapBridges(): number[] {
  const all = deps.processes()
  if (!all.length) return []
  const byPid = new Map(all.map((p) => [p.pid, p]))
  const owned = (p: Proc) => {
    for (let q: Proc | undefined = p, n = 0; q && n < 64; q = byPid.get(q.ppid), n++)
      if (live.has(q.pid) || live.has(q.ppid)) return true
    return false
  }
  const me = process.getuid?.()
  const now = deps.now()
  const reaped: number[] = []
  for (const p of all) {
    if (!BRIDGE.test(p.cmd) || p.uid !== me || now - p.startedMs < BRIDGE_GRACE_MS || owned(p)) continue
    deps.signal(p.pid, 'SIGTERM')
    setTimeout(() => deps.signal(p.pid, 'SIGKILL'), GRACE_MS).unref()
    reaped.push(p.pid)
  }
  if (reaped.length) console.warn(`sandbox: reaped ${reaped.length} orphaned proxy bridge(s): pid ${reaped.join(', ')}`)
  return reaped
}

let reaper: NodeJS.Timeout | undefined
/** Reap now and every minute (once started; the timer does not keep the server alive). */
export function startReaper(every = 60_000) {
  if (reaper) return
  reapBridges()
  reaper = setInterval(reapBridges, every)
  reaper.unref()
}
