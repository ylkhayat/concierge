// An agent over ACP (the Agent Client Protocol): the agent CLI started in its ACP mode (`copilot --acp --stdio`,
// `gemini --acp`), spoken to as JSON-RPC over its stdio, and its `session/update`s read back as Claude Code's stream
// lines: the same lines providers.ts `translated()` hands on for the CLI path, so the runner, the feed, the ledger and
// the cost stay as they are. The only way Gemini and Copilot run; a setup failure ends the run with an error result.
//
// - Permissions: nobody is there to click, so `session/request_permission` is answered here by `decide` from what the
//   run is told today (read-only or not, may it publish, the folders it may write in). Anything not allowed is rejected
//   (reject_once, so the agent goes on and says so); "allow always" is never chosen.
// - Resume: `session/load` (Copilot and Gemini advertise it, not `session/resume`); the history it replays is dropped.
// - Cost: tokens only (the prompt response's `usage`, or `_meta.quota`); the dollars are the caller's `price` of them.
import { PassThrough, Readable, Writable } from 'node:stream'
import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { isAbsolute, relative, resolve } from 'node:path'
import { client, methods, ndJsonStream, RequestError } from '@agentclientprotocol/sdk'
import type { AgentProcess, ProviderId, Usage } from './providers.ts'
import { launch } from './sandbox.ts'

// --- the permission policy ---------------------------------------------------------------------------------------

export type Policy = {
  readOnly: boolean // a run that may only read
  publish: boolean // whether it may publish (publish.ts); off: `deny` is held to
  roots: string[] // the folders it may write in: its own, and the ones it was given (--add-dir)
  deny: string[] // what a run that may not publish is refused, as Claude Code names them (launch.ts offDeny)
  allow: string[] // other tools (a connector's) a run may use, by a word of their title: none unless the run names them
}

type ToolCallLike = {
  toolCallId?: string
  title?: string | null
  kind?: string | null
  rawInput?: unknown
  locations?: { path?: string }[] | null
  content?: { type?: string; path?: string }[] | null
}
export type Decision = { allow: boolean; why: string }

/** `Bash(git push:*)` as a test on a shell command: the prefix, anywhere a command may start, or a glob over the line. */
function bashRule(rule: string): ((command: string) => boolean) | undefined {
  const m = rule.match(/^Bash\((.*)\)$/s)
  if (!m) return undefined
  const body = m[1]
  const esc = (s: string) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
  if (body.endsWith(':*') && !body.slice(0, -2).includes('*')) {
    const re = new RegExp(`(^|[\\s;&|(\`"'])${esc(body.slice(0, -2)).replace(/\s+/g, '\\s+')}(?![\\w-])`)
    return (c) => re.test(c)
  }
  const re = new RegExp(body.split('*').map(esc).join('.*'), 's')
  return (c) => re.test(c)
}

const commandOf = (tc: ToolCallLike): string => {
  const i = tc.rawInput as Record<string, unknown> | undefined
  const c = i && typeof i === 'object' ? (i.command ?? i.cmd ?? i.script) : undefined
  return typeof c === 'string' ? c : Array.isArray(c) ? c.join(' ') : (tc.title ?? '')
}

const pathsOf = (tc: ToolCallLike): string[] => [
  ...(tc.locations ?? []).map((l) => l.path).filter((p): p is string => !!p),
  ...(tc.content ?? []).filter((c) => c.type === 'diff' && c.path).map((c) => c.path!),
]

const inside = (roots: string[], p: string) =>
  isAbsolute(p) &&
  roots.some((r) => {
    const rel = relative(resolve(r), resolve(p))
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
  })

/** Whether one tool call may run. Fails closed: what isn't named here is refused. */
export function decide(policy: Policy, tc: ToolCallLike): Decision {
  const kind = tc.kind ?? 'other',
    title = tc.title ?? ''
  // a connector's write, by name, for a run that may not publish
  if (!policy.publish) {
    const hay = `${title} ${JSON.stringify(tc.rawInput ?? '')}`.toLowerCase()
    const bad = policy.deny.find((d) => !d.startsWith('Bash(') && hay.includes(d.split('__').at(-1)!.toLowerCase()))
    if (bad && kind !== 'read') return { allow: false, why: `may not publish (${bad})` }
  }
  switch (kind) {
    case 'read':
    case 'search':
    case 'think':
      return { allow: true, why: `${kind}: reading is allowed` }
    case 'fetch':
      return policy.readOnly ? { allow: false, why: 'read-only run: no fetch' } : { allow: true, why: 'fetch' }
    case 'execute': {
      if (policy.readOnly) return { allow: false, why: 'read-only run: no shell' }
      if (!policy.publish) {
        const cmd = commandOf(tc)
        const hit = policy.deny.find((d) => bashRule(d)?.(cmd))
        if (hit) return { allow: false, why: `may not publish (${hit})` }
      }
      return { allow: true, why: 'shell in a run that may write' }
    }
    case 'edit':
    case 'delete':
    case 'move': {
      if (policy.readOnly) return { allow: false, why: 'read-only run: no writes' }
      const ps = pathsOf(tc)
      if (!ps.length) return { allow: false, why: 'a write that names no file' }
      const out = ps.find((p) => !inside(policy.roots, p))
      return out
        ? { allow: false, why: `a write outside the run's folders (${out})` }
        : { allow: true, why: 'write in the run' }
    }
    default: {
      const named = policy.allow.find((a) => a && title.toLowerCase().includes(a.toLowerCase()))
      return named
        ? { allow: true, why: `tool allowed by name (${named})` }
        : { allow: false, why: `not allowed: ${kind} "${title}"` }
    }
  }
}

type Option = { optionId: string; kind: string }
/** The outcome to send: the agent's own "allow once" or "reject once" option, never "always"; cancelled if it has none. */
export function outcomeFor(allow: boolean, options: Option[]) {
  const o = allow
    ? options.find((x) => x.kind === 'allow_once')
    : (options.find((x) => x.kind === 'reject_once') ?? options.find((x) => x.kind === 'reject_always'))
  return o ? { outcome: 'selected' as const, optionId: o.optionId } : { outcome: 'cancelled' as const }
}

// --- ACP's updates as Claude Code's stream lines ---------------------------------------------------------------------

type Update = { sessionUpdate: string; [k: string]: any }
const textOf = (c: any): string => (c?.type === 'text' ? String(c.text ?? '') : '')

/** The tool call as Claude Code names it, so the feed and the refusals read the same as for the CLI path. */
function toolOf(u: Update): [string, object] {
  const i = (u.rawInput && typeof u.rawInput === 'object' ? u.rawInput : {}) as Record<string, any>,
    file = u.locations?.[0]?.path ?? i.path ?? i.file_path ?? i.absolute_path
  switch (u.kind) {
    case 'execute':
      return ['Bash', { command: commandOf(u as ToolCallLike) }]
    case 'read':
      return ['Read', { file_path: file }]
    case 'edit': {
      const d = (u.content ?? []).find((c: any) => c?.type === 'diff')
      return [d && (d.oldText == null || d.oldText === '') ? 'Write' : 'Edit', { file_path: d?.path ?? file }]
    }
    case 'delete':
    case 'move':
      return ['Edit', { file_path: file }]
    case 'search':
      return ['Grep', { pattern: i.pattern ?? i.query ?? u.title }]
    case 'fetch':
      return ['WebFetch', { url: i.url ?? u.title }]
    default:
      return [String(u.title ?? u.kind ?? 'tool'), i]
  }
}

const tokens = (x: any): Usage | undefined => {
  const q = x?._meta?.quota?.token_count ?? x?.usage ?? x
  const n = (...ks: string[]) => ks.map((k) => q?.[k]).find((v) => typeof v === 'number') as number | undefined
  const input = n('inputTokens', 'input_tokens', 'input'),
    output = n('outputTokens', 'output_tokens', 'output')
  if (input === undefined && output === undefined) return undefined
  return {
    input: input ?? 0,
    cached: n('cachedReadTokens', 'cached_read_tokens', 'cachedRead', 'cached_read', 'cached') ?? 0,
    output: (output ?? 0) + (n('thoughtTokens', 'thought_tokens') ?? 0),
  }
}

export function acpTranslator(p: ProviderId, model: string | undefined, json: boolean) {
  let session: string | undefined,
    text = '',
    last = '',
    error = '',
    broken = false, // the agent or the connection failed: an error whatever it said before
    turns = 0,
    stop: string | undefined
  const usage: Usage = { input: 0, cached: 0, output: 0 }
  const seen = new Set<string>()
  const flush = (): object[] => {
    if (!text) return []
    last = text
    text = ''
    turns++
    return [{ type: 'assistant', message: { content: [{ type: 'text', text: last }] } }]
  }
  const use = (id: string, name: string, input: object) => ({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', id, name, input }] },
  })
  const resultOf = (u: Update) => {
    const parts = (u.content ?? []).map((c: any) =>
      c?.type === 'content' ? textOf(c.content) : c?.type === 'diff' ? `edited ${c.path}` : '',
    )
    const raw = u.rawOutput
    const t =
      parts.filter(Boolean).join('\n') || (raw === undefined ? '' : typeof raw === 'string' ? raw : JSON.stringify(raw))
    return {
      type: 'user',
      message: {
        content: [
          {
            type: 'tool_result',
            tool_use_id: u.toolCallId,
            content: t.slice(0, 4000),
            is_error: u.status === 'failed',
          },
        ],
      },
    }
  }
  const failed = () => broken || (!!error && (!last || stop === 'cancelled'))
  const lines = (m: object[]) => (json ? [] : m.map((x) => JSON.stringify(x)))
  return {
    start(sessionId: string): string[] {
      session = sessionId
      return [JSON.stringify({ type: 'system', subtype: 'init', session_id: sessionId, model, provider: p })]
    },
    /** one `session/update`'s update */
    update(u: Update): string[] {
      switch (u.sessionUpdate) {
        case 'agent_message_chunk':
          text += textOf(u.content)
          return []
        case 'tool_call': {
          const id = String(u.toolCallId),
            out = seen.has(id) ? [] : [...flush(), use(id, ...toolOf(u))]
          seen.add(id)
          if (u.status === 'completed' || u.status === 'failed') out.push(resultOf(u))
          return lines(out)
        }
        case 'tool_call_update':
          if (u.status === 'completed' || u.status === 'failed') {
            const out: object[] = seen.has(String(u.toolCallId))
              ? []
              : [...flush(), use(String(u.toolCallId), ...toolOf(u))]
            seen.add(String(u.toolCallId))
            return lines([...out, resultOf(u)])
          }
          return []
        case 'plan':
          return lines([
            ...flush(),
            use(`plan-${seen.size}-${turns}`, 'TodoWrite', {
              todos: (u.entries ?? []).map((e: any) => ({
                content: e.content,
                status: e.status,
                activeForm: e.content,
              })),
            }),
          ])
        case 'token_usage': // unstable: cumulative tokens, when an agent sends them
        case 'usage_update': {
          const t = tokens(u)
          if (t) Object.assign(usage, t)
          return [] // `used` is the context window's fill, not tokens spent: never read as cost
        }
        default:
          return [] // thoughts, commands, modes, titles: nothing the feed shows
      }
    },
    /** the prompt response: its stop reason, and tokens if it carries them */
    done(r: { stopReason?: string; usage?: unknown; _meta?: unknown }) {
      stop = r.stopReason
      const t = tokens(r)
      if (t) Object.assign(usage, t)
      if (stop === 'refusal') error = 'The agent refused the request'
      else if (stop === 'max_tokens') error = 'The agent ran out of tokens'
      else if (stop === 'cancelled') error = 'Cancelled'
    },
    fail(message: string) {
      error = message
      broken = true
    },
    end(price: (u: Usage) => number): string[] {
      const out = lines(flush())
      const r = {
        type: 'result',
        subtype: failed() ? 'error_during_execution' : 'success',
        is_error: failed(),
        result: broken ? error : last || error,
        num_turns: turns,
        session_id: session,
        provider: p,
        model,
        usage: {
          // (some agents count the cached part in their input and some beside it: never a negative count)
          input_tokens: usage.input >= usage.cached ? usage.input - usage.cached : usage.input,
          cache_read_input_tokens: usage.cached,
          output_tokens: usage.output,
        },
        total_cost_usd: price(usage), // Concierge's own pricing of the tokens (providers.ts costOf); none is invented
        structured_output: undefined as unknown,
      }
      const m = last.match(/\{[\s\S]*\}/)
      try {
        if (m) r.structured_output = JSON.parse(m[0])
      } catch {
        /* a plain answer */
      }
      return [...out, JSON.stringify(r)]
    },
    get failed() {
      return failed()
    },
  }
}

// --- the process -----------------------------------------------------------------------------------------------------

// A connection: the agent's process with the ACP handshake started, before any session. Handlers are per lease, so
// the same connection can sit warm (warm.ts) and be given to a run: the notifications and permission questions go to
// whoever holds it now, and to nobody (dropped, or rejected) in between.
type Rpc = ReturnType<ReturnType<typeof client>['connect']>
type PermissionParams = { toolCall: ToolCallLike; options: unknown }
export type Handlers = {
  update(sessionId: string, u: Update): void
  permission(params: PermissionParams): { outcome: ReturnType<typeof outcomeFor> | { outcome: 'cancelled' } }
}
export type ConnSpec = { kind: string; file: string; argv: string[]; cwd: string; env?: NodeJS.ProcessEnv }
export type Init = { agentCapabilities?: { loadSession?: boolean } | null }
export type Conn = {
  child: ChildProcess
  rpc: Rpc
  ready: Promise<Init> // the initialize answer; rejects when the agent dies first
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>
  readonly dead: boolean
  use(h: Handlers | undefined): void // who gets the updates and questions from now on
  stderrTo(dest: Writable | undefined): void // who gets the agent's own stderr (nobody: dropped)
  onError(f: ((e: Error) => void) | undefined): void // a spawn error, otherwise ignored (the connection is dead then)
  close(): void // end it: its stdin closed and the process killed after a moment
}

export function openConn(o: ConnSpec): Conn {
  const child = launch(o.kind, o.file, o.argv, { cwd: o.cwd, env: o.env, stdio: ['pipe', 'pipe', 'pipe'] })
  let handlers: Handlers | undefined,
    errDest: Writable | undefined,
    errFn: ((e: Error) => void) | undefined,
    dead = false
  child.stderr!.on('data', (c) => errDest?.write(c))
  child.stdin!.on('error', () => {})
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((res) =>
    child.once('close', (code, signal) => {
      dead = true
      res({ code, signal })
    }),
  )
  child.on('error', (e) => {
    if (errFn) errFn(e)
    else dead = true
  })
  const rpc = client({ name: 'concierge' })
    .onNotification(methods.client.session.update, ({ params }) => {
      handlers?.update(params.sessionId, params.update as unknown as Update)
    })
    .onRequest(methods.client.session.requestPermission, ({ params }) =>
      handlers ? handlers.permission(params) : { outcome: { outcome: 'cancelled' as const } },
    )
    .connect(
      ndJsonStream(
        Writable.toWeb(child.stdin!) as WritableStream<Uint8Array>,
        Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>,
      ),
    )
  const ready = rpc.agent.request(methods.agent.initialize, {
    protocolVersion: 1,
    clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    clientInfo: { name: 'concierge', version: '1' },
  })
  ready.catch(() => {}) // a connection nobody waits on yet (warm) must not raise an unhandled rejection
  return {
    child,
    rpc,
    ready,
    exited,
    get dead() {
      return dead
    },
    use: (h) => void (handlers = h),
    stderrTo: (d) => void (errDest = d),
    onError: (f) => void (errFn = f),
    close() {
      handlers = undefined
      child.stdin!.end()
      const h = setTimeout(() => child.kill(), 1500)
      h.unref()
      void exited.then(() => {
        clearTimeout(h)
        rpc.close()
      })
    },
  }
}

export type AcpRun = {
  provider: ProviderId
  kind?: string // the CLI's kind (providers.ts kindOf), which picks the sandbox's host list; left out: the provider's id
  file: string // the CLI
  argv: string[] // its ACP mode's arguments
  cwd: string
  env?: NodeJS.ProcessEnv
  prompt: string
  resume?: string // a stored session id: continued with session/load
  model?: string
  json: boolean // the run wants one JSON result, no stream lines
  policy: Policy
  price: (u: Usage) => number
  signal?: AbortSignal
  /** a warm connection (warm.ts) to run on instead of starting the agent: handed back with `release(ok)` after the run */
  warm?: { conn: Conn; release(ok: boolean): void }
}

const GRACE_MS = 3000

/**
 * The agent started in ACP mode and driven through one turn, as an AgentProcess like `spawnAgent`'s: stdout carries
 * Claude Code's stream lines (ending with one `result`), stderr the agent's own plus one line per permission decision,
 * `close` after the last line, `kill` asks the agent to cancel and then ends it. On a warm connection the process is
 * already up and shaken hands with; the session, the prompt and the policy are this run's own, and the connection goes
 * back to the pool only after a clean turn (anything else ends it).
 */
export function acpProcess(r: AcpRun): AgentProcess {
  const c = r.warm?.conn ?? openConn({ kind: r.kind ?? r.provider, file: r.file, argv: r.argv, cwd: r.cwd, env: r.env })
  const child = c.child
  const out = new PassThrough(),
    err = new PassThrough()
  c.stderrTo(err)
  const proc = Object.assign(new EventEmitter(), {
    stdout: out,
    stderr: err,
    stdin: null,
    pid: child.pid,
  }) as unknown as AgentProcess
  const t = acpTranslator(r.provider, r.model, r.json)
  const emit = (ls: string[]) => ls.length && out.write(ls.join('\n') + '\n')
  const note = (s: string) => err.write(`[acp] ${s}\n`)
  const exited = c.exited
  c.onError((e) => proc.emit('error', e))

  let sessionId: string | undefined,
    replaying = false,
    ended = false,
    cancelling = false
  c.use({
    update(sid, u) {
      if (replaying || sid !== sessionId) return
      emit(t.update(u))
    },
    permission(params) {
      if (cancelling) return { outcome: { outcome: 'cancelled' as const } }
      const d = decide(r.policy, params.toolCall as ToolCallLike)
      note(
        `permission ${d.allow ? 'allowed' : 'rejected'}: ${params.toolCall.kind ?? 'other'} "${(params.toolCall.title ?? '').slice(0, 120)}" (${d.why})`,
      )
      return { outcome: outcomeFor(d.allow, params.options as Option[]) }
    },
  })
  const conn = c.rpc

  const cancel = () => {
    if (ended || cancelling) return
    cancelling = true
    if (sessionId) void conn.agent.notify(methods.agent.session.cancel, { sessionId }).catch(() => {})
    setTimeout(() => {
      if (!ended || !r.warm) child.kill()
    }, GRACE_MS).unref()
  }
  proc.kill = (() => {
    if (ended) return r.warm ? true : child.kill() // a warm connection is the pool's by now
    cancel()
    if (!sessionId) child.kill()
    return true
  }) as AgentProcess['kill']
  if (r.signal) {
    const abort = () => {
      if (ended) return
      cancel()
      void exited.then(() =>
        proc.emit(
          'error',
          Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' }),
        ),
      )
    }
    if (r.signal.aborted) setImmediate(abort)
    else r.signal.addEventListener('abort', abort, { once: true })
  }

  const turn = async () => {
    const init = await c.ready
    if (r.resume) {
      if (!init.agentCapabilities?.loadSession)
        throw new Error("This agent can't continue an earlier session (no session/load)")
      sessionId = r.resume
      replaying = true // load replays the whole history as updates: none of it is new
      try {
        await conn.agent.request(methods.agent.session.load, {
          sessionId: r.resume,
          cwd: resolve(r.cwd),
          mcpServers: [],
        })
        await new Promise((res) => setImmediate(res))
      } finally {
        replaying = false
      }
    } else {
      sessionId = (await conn.agent.request(methods.agent.session.new, { cwd: resolve(r.cwd), mcpServers: [] }))
        .sessionId
    }
    emit(t.start(sessionId))
    if (cancelling) return t.done({ stopReason: 'cancelled' })
    t.done(
      await conn.agent.request(methods.agent.session.prompt, { sessionId, prompt: [{ type: 'text', text: r.prompt }] }),
    )
  }

  void (async () => {
    // the turn against the agent's death: a crash mid-turn must end the run with an error, not leave it waiting
    const died = exited.then((x) => {
      throw new Error(`The agent exited before it finished (${x.signal ?? `code ${x.code}`})`)
    })
    died.catch(() => {})
    try {
      await Promise.race([turn(), died])
    } catch (e) {
      // a dead agent closes the connection too: say what happened to the process, not that the pipe closed
      const gone =
        e instanceof RequestError
          ? undefined
          : await Promise.race([exited, new Promise<undefined>((res) => setTimeout(res, 500))])
      t.fail(
        gone
          ? `The agent exited before it finished (${gone.signal ?? `code ${gone.code}`})`
          : e instanceof RequestError
            ? `The agent said: ${e.message}`
            : e instanceof Error
              ? e.message
              : String(e),
      )
    }
    ended = true
    emit(t.end(r.price))
    if (r.warm) {
      // nothing of this run stays on the connection; a clean turn lets it serve another (the pool decides how many)
      c.use(undefined)
      c.stderrTo(undefined)
      c.onError(undefined)
      r.warm.release(!t.failed && !cancelling && !c.dead)
      err.end()
      out.end(() => proc.emit('close', t.failed ? 1 : 0, null))
      return
    }
    // let it finish what it writes (its session) before it is ended
    child.stdin!.end()
    const grace = new Promise<undefined>((res) => {
      const h = setTimeout(res, 1500)
      void exited.then(() => clearTimeout(h))
    })
    const done = await Promise.race([exited, grace])
    if (!done) child.kill()
    const x = done ?? (await exited)
    conn.close()
    err.end()
    out.end(() => proc.emit('close', t.failed ? 1 : (x.code ?? 0), x.signal))
  })()
  return proc
}
