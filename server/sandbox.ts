// Agent sandboxing, stage 1 (docs/sandbox.md): an egress allowlist and write confinement for the agent CLIs, with
// Anthropic's sandbox-runtime (bubblewrap on Linux). OPT-IN and OFF by default: config `sandbox: 'off' | 'log' | 'on'`
// (CONCIERGE_SANDBOX overrides it). Off, `launch` IS `startChild`: the same argv, env and signals, nothing else runs.
//
//   on   the agent starts inside the sandbox: only the hosts in HOSTS (+ config `sandboxHosts`) are reachable through
//        sandbox-runtime's proxy, only the run's folders, the agent's own home and /tmp are writable, secrets.json and the
//        Docker socket are unreadable.
//   log  sandbox-runtime cannot only watch: a proxy either lets a host through or it doesn't. So 'log' is "every host
//        allowed through the proxy, and each one logged", the filesystem left open. Writes are NOT logged (sandbox-runtime
//        reports denied writes only; a log mode that denied nothing would see none). Use it to learn each CLI's hosts,
//        then add what is missing to `sandboxHosts` and switch to 'on'.
//
// A sandbox that cannot start never stops a run: the run goes on unsandboxed and its stderr says so.
// Stage 2 (masking secrets) is not here.
import { EventEmitter } from 'node:events'
import { appendFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { PassThrough } from 'node:stream'
import { randomBytes } from 'node:crypto'
import type { ChildProcess } from 'node:child_process'
import { config } from './store.ts'
import { CONFIG_DIR, STATE_DIR, setting } from './paths.ts'
import { capture, startChild } from './proc.ts'

export type SandboxMode = 'off' | 'log' | 'on'
export const SANDBOX_MODES: SandboxMode[] = ['off', 'log', 'on']

/** The mode: CONCIERGE_SANDBOX when it is one of the three, else config `sandbox`, else off. */
export function sandboxMode(): SandboxMode {
  const e = setting('SANDBOX')
  if (e && (SANDBOX_MODES as string[]).includes(e)) return e as SandboxMode
  const c = config.sandbox
  return c === 'on' || c === 'log' ? c : 'off'
}
export const sandboxOn = () => sandboxMode() !== 'off'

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
/** Never readable by an agent: Concierge's secrets and the Docker socket (it is never writable or connectable either). */
export const deniedReads = () => [...new Set([join(CONFIG_DIR, 'secrets.json'), ...DOCKER_SOCKETS])]

/** The agent's own folder(s) it keeps its login and sessions in, by CLI (the env says where an account's is). */
export function agentHomes(kind: string, env: NodeJS.ProcessEnv): string[] {
  const home = env.HOME ?? homedir()
  const own: Record<string, string[]> = {
    claude: [env.CLAUDE_CONFIG_DIR ?? join(home, '.claude'), join(home, '.claude.json')],
    llama: [env.CLAUDE_CONFIG_DIR ?? join(home, '.claude'), join(home, '.claude.json')],
    openai: [env.CODEX_HOME ?? join(home, '.codex')],
    gemini: [join(env.GEMINI_CLI_HOME ?? home, '.gemini')],
    copilot: [join(home, '.copilot')],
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
  load: async (): Promise<Manager> =>
    (await import('@anthropic-ai/sandbox-runtime')).SandboxManager as unknown as Manager,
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
  if (!sandboxOn()) return Promise.resolve(false)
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
/** Quote one word for sh. */
export const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
const MAX_COMMAND = 100_000 // one -c argument may be 128 KB on Linux, and the sandbox wraps the command in more of it

/**
 * `startChild`, through the sandbox when it is on. Off: exactly `startChild(file, args, o)`. On or log: a ChildProcess that
 * starts once the wrapped argv is ready (wrapping is async, spawning is not), its streams, events and `kill` those of the
 * real child. `kind` is the CLI's kind (providers.ts kindOf).
 */
export function launch(kind: string, file: string, args: readonly string[], o: LaunchOpts = {}): ChildProcess {
  if (!sandboxOn()) return deps.startChild(file, args, o)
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
    if (real) return real.kill(sig)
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
      if (!(await initSandbox())) note(`not running: ${failure ?? 'it could not start'}. This run is NOT sandboxed.`)
      else {
        const env = o.env ?? process.env
        const git = o.cwd ? await gitFolder(o.cwd) : undefined
        const on = mode() === 'on'
        const command = [file, ...args].map(shq).join(' ')
        if (command.length > MAX_COMMAND)
          throw new Error(`the command is ${command.length} characters, too long to wrap`)
        id = randomBytes(16).toString('base64url')
        let extra: string[] = []
        if (kind === 'llama') extra = ollamaHost(env)
        if (on) manager!.registerCommandNetworkLists(id, { allowedDomains: allowedHosts(kind, extra) })
        const w = await manager!.wrapWithSandboxArgv(
          command,
          undefined,
          {
            // log mode: the filesystem stays open (see the top of this file); on: confined
            filesystem: on
              ? {
                  denyRead: deniedReads(),
                  allowWrite: writablePaths(kind, args, o.cwd, env, git),
                  denyWrite: DOCKER_SOCKETS,
                }
              : { denyRead: [], allowWrite: [], denyWrite: [], disabled: true },
          },
          undefined,
          o.cwd,
          { commandId: id },
        )
        start = { file: w.argv[0], args: w.argv.slice(1), env: o.env } // the env is the run's own: sandbox-runtime bakes its proxy variables into the command
        note(
          mode() === 'log'
            ? 'log mode: every host allowed and logged, files not confined.'
            : "on: egress limited to the host list, writes to the run's folders.",
        )
      }
    } catch (e) {
      if (id) manager?.unregisterCommandNetworkLists(id)
      id = undefined
      note(`could not wrap the command (${(e as Error).message}). This run is NOT sandboxed.`)
      start = { file, args, env: o.env }
    }
    real = deps.startChild(start.file, start.args, { ...o, env: start.env })
    if (killed !== null) real.kill(killed as NodeJS.Signals)
    real.stdout?.pipe(out)
    real.stderr?.pipe(err, { end: false })
    inn?.pipe(real.stdin!)
    real.on('error', (e) => shim.emit('error', e))
    real.on('exit', (c, s) => shim.emit('exit', c, s))
    real.once('close', (c, s) => {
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
}
