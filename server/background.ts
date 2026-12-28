// What an agent started to run on its own while it went on: a shell with run_in_background, a background subagent,
// or a command detached by hand (nohup, setsid, a trailing &). The feed shows only the launch, so each is kept here
// per run key (a PR's id, exec:<run>): what it runs, where its output goes, whether it is still going, and it can be
// stopped. Read from the agent's own stream (watch) and from the process table when you look (view).
import { open, readlink, stat } from 'node:fs/promises'
import { capture } from './proc.ts'
import { save, state } from './store.ts'
import { brief } from './brief.ts'

export type BgTask = {
  id: string // the tool call that started it
  kind: 'shell' | 'agent' | 'detached'
  cmd: string // the command (a subagent: its description)
  at: string
  shell?: string // Claude's id for a background shell, from the tool's answer
  output?: string // where its output is written
  checkedAt?: string // the agent read its output since
  stoppedAt?: string // stopped, by the agent or by you
  endedAt?: string // no process of it left
  parent?: string // started by a subagent (its Claude task id): drawn under it, not counted as the run's own
  task?: string // a subagent: Claude's id for it (a resume starts it again under a new tool call, the same id)
  summary?: string // a subagent: what Claude said when it ended
  quietAt?: string // said on its run's feed: it printed nothing for a while
  told?: string // its end was told to the agent that started it (a PR's run waiting for its results)
  refused?: boolean // a subagent Claude wouldn't start (its limit of running ones): it waits for a slot
}

const list = (key: string): BgTask[] => ((state.background ??= {})[key] ??= [])
// subagent launches not yet answered, by tool call: one Claude refuses is kept as waiting for a slot
const asked = new Map<string, string>()
const short = (s: unknown, n = 400) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n)
// a command that leaves something running after it returns: nohup, setsid, disown, or a lone & (not && or 2>&1)
const DETACHED = /\bnohup\b|\bsetsid\b|\bdisown\b|(?<![&>|0-9])&(?![&>])\s*(?:$|;|\n|\))/

// what each helper (a subagent) does, as its own messages come through the run's stream (they carry the tool call that
// started it): the dashboard's live view of it. ponytail: in memory, the newest 300 lines per helper; a restart starts
// them empty (the helper's own transcript still has it all)
export type HelperLine = { at: string; kind: 'text' | 'tool' | 'out' | 'error'; text: string }
const said = new Map<string, HelperLine[]>()
const hk = (key: string, id: string) => `${key}|${id}`
function hear(key: string, m: any) {
  const id = m.parent_tool_use_id
  if (!id || (m.type !== 'assistant' && m.type !== 'user')) return
  const at = new Date().toISOString(),
    out: HelperLine[] = []
  for (const c of m.message?.content ?? []) {
    if (c.type === 'text' && String(c.text ?? '').trim()) out.push({ at, kind: 'text', text: short(c.text, 600) })
    else if (c.type === 'tool_use') {
      const i = c.input ?? {}
      out.push({
        at,
        kind: 'tool',
        text: `${c.name} ${short(i.command ?? i.description ?? i.file_path ?? i.pattern ?? i.url ?? JSON.stringify(i), 300)}`,
      })
    } else if (c.type === 'tool_result') {
      const text =
        typeof c.content === 'string' ? c.content : (c.content ?? []).map((x: any) => x.text ?? '').join('\n')
      if (text.trim())
        out.push({
          at,
          kind: c.is_error ? 'error' : 'out',
          text: String(text).trim().split('\n').slice(-6).join('\n').slice(0, 600),
        })
    }
  }
  if (!out.length) return
  const l = said.get(hk(key, id)) ?? []
  l.push(...out)
  said.set(hk(key, id), l.slice(-300))
}
/** The run's helpers for the live view: each subagent it started, what it does, and its newest line. */
export function helperList(key: string) {
  return (state.background?.[key] ?? [])
    .filter((t) => t.kind === 'agent' && !t.parent && !t.refused)
    .map((t) => {
      const l = said.get(hk(key, t.id))
      return {
        id: t.id,
        what: t.cmd,
        at: t.at,
        endedAt: t.endedAt ?? t.stoppedAt,
        state: t.endedAt || t.stoppedAt ? ('done' as const) : ('working' as const),
        last: l?.at(-1),
        lines: l?.length ?? 0,
        summary: t.summary,
      }
    })
}
export const helperLines = (key: string, id: string): HelperLine[] => said.get(hk(key, id)) ?? []

/** One line of an agent's stream: note what it starts in the background, the answers that say where, and stops. */
export function watch(key: string, m: any) {
  let changed = false
  hear(key, m)
  if (m.type === 'assistant')
    for (const c of m.message?.content ?? []) {
      if (c.type !== 'tool_use') continue
      const i = c.input ?? {}
      const add = (kind: BgTask['kind'], cmd: string) => {
        list(key).push({ id: c.id, kind, cmd: short(cmd), at: new Date().toISOString() })
        changed = true
      }
      if (c.name === 'Bash' && i.run_in_background) add('shell', i.command)
      else if (c.name === 'Bash' && typeof i.command === 'string' && DETACHED.test(i.command))
        add('detached', i.command)
      else if ((c.name === 'Agent' || c.name === 'Task') && i.run_in_background) add('agent', i.description || i.prompt)
      else if (c.name === 'Agent' || c.name === 'Task')
        asked.set(c.id, short(i.description || i.prompt)) // backgrounded or not: task_started says
      else if (/^(BashOutput|TaskOutput)$/.test(c.name)) {
        const t = list(key).find(
          (x) => x.shell && (x.shell === i.bash_id || x.shell === i.task_id || x.shell === i.shell_id),
        )
        if (t) {
          t.checkedAt = new Date().toISOString()
          changed = true
        }
      } else if (/^(KillShell|KillBash|TaskStop)$/.test(c.name)) {
        const t = list(key).find(
          (x) => x.shell && (x.shell === i.shell_id || x.shell === i.bash_id || x.shell === i.task_id),
        )
        if (t) {
          t.stoppedAt = new Date().toISOString()
          changed = true
        }
      }
    }
  if (m.type === 'user')
    for (const c of m.message?.content ?? []) {
      if (c.type !== 'tool_result') continue
      const text =
        typeof c.content === 'string' ? c.content : (c.content ?? []).map((x: any) => x.text ?? '').join('\n')
      const launch = asked.get(c.tool_use_id)
      if (launch !== undefined) {
        asked.delete(c.tool_use_id)
        if (c.is_error && /subagent limit|concurrent/i.test(text) && !list(key).some((x) => x.id === c.tool_use_id)) {
          const now = new Date().toISOString()
          list(key).push({ id: c.tool_use_id, kind: 'agent', cmd: launch, at: now, stoppedAt: now, refused: true })
          changed = true
        }
      }
      const t = list(key).find((x) => x.id === c.tool_use_id)
      if (!t) continue
      t.shell ??= text.match(/\bID:?\s*([\w-]{4,})/)?.[1]
      t.output ??= text.match(/(?:written to|output (?:file|is in))[:\s]+(\S+)/i)?.[1]?.replace(/[.,;)]+$/, '')
      changed = true
    }
  // Claude says when a background task of its own ends (or is stopped): no need to wait for someone to look
  // a subagent Claude ran in the background by itself (no run_in_background asked): its own start says so. The ones a
  // subagent starts are its business, not the run's
  // what a subagent itself runs (its commands, its own subagents), under it: the circuit draws them as its branches. Only
  // the latest few per subagent are kept, and finished ones go after a few minutes: a busy agent runs hundreds
  // and the run's own commands (not backgrounded: those are its background tasks above), under parent 'run': the
  // circuit's root node, so the agent itself is seen working when no helper is out
  const parent = m.owned_by_subagent
    ? m.parent_task_id
    : m.task_type !== 'local_agent' && !m.is_backgrounded
      ? 'run'
      : undefined
  if (m.type === 'system' && m.subtype === 'task_started' && parent) {
    const l = list(key),
      now = Date.now()
    const kids = l.filter((x) => x.parent === parent)
    const drop = new Set(
      kids.filter((x, i) => (x.endedAt && now - Date.parse(x.endedAt) > 180_000) || i < kids.length - 5),
    )
    state.background![key] = [
      ...l.filter((x) => !drop.has(x)),
      {
        id: m.tool_use_id ?? m.task_id,
        kind: m.task_type === 'local_agent' ? 'agent' : 'shell',
        cmd: short(m.description, 160),
        at: new Date(now).toISOString(),
        task: m.task_id,
        parent,
      },
    ]
    changed = true
  }
  if (
    m.type === 'system' &&
    m.subtype === 'task_started' &&
    m.task_type === 'local_agent' &&
    !m.owned_by_subagent &&
    !list(key).some((x) => x.id === m.tool_use_id)
  ) {
    list(key).push({
      id: m.tool_use_id,
      kind: 'agent',
      cmd: short(m.description),
      at: new Date().toISOString(),
      task: m.task_id,
    })
    asked.delete(m.tool_use_id)
    changed = true
  }
  if (m.type === 'system' && m.subtype === 'task_notification') {
    // a subagent that ended its turn but still waits on its own background work reports later: it is still on it
    const later = /has not reported yet/i.test(String(m.summary ?? ''))
    const t = later
      ? undefined
      : list(key).findLast((x) => x.id === m.tool_use_id || (!!m.task_id && x.task === m.task_id))
    if (t && !t.endedAt && !t.stoppedAt) {
      t[m.status === 'stopped' ? 'stoppedAt' : 'endedAt'] = new Date().toISOString()
      if (m.summary) t.summary = short(m.summary, 200)
      changed = true
    }
  }
  // a detached command's own redirect is where its output goes
  for (const t of list(key))
    if (t.kind === 'detached' && !t.output) {
      const r = t.cmd.match(/>>?\s*(\/\S+)/)?.[1]
      if (r) {
        t.output = r
        changed = true
      }
    }
  if (changed) save(`background/${key}`)
}

/** A new run starts: what ended or was stopped before is history; what still runs stays in view. */
export function newRun(key: string) {
  const l = state.background?.[key]
  // a subagent lives inside its parent's process: a new process (a restart, a pause, a handover) means it is gone,
  // and no task_notification will ever say so. Shells may outlive it (detached), so only agents end here
  // a stack run's finished subagents stay too: what each PR came to stays readable across its restarts
  if (l) {
    state.background![key] = l.filter(
      (t) =>
        (!t.endedAt && !t.stoppedAt && t.kind !== 'agent' && !t.parent) ||
        (key.startsWith('exec:') && t.kind === 'agent' && !!t.endedAt && !t.parent),
    )
    save(`background/${key}`)
  }
}

export type Branch = { what: string; state: 'working' | 'done'; at: string; endedAt?: string; kids: Branch[] }
// a task's branches, as deep as they go: what it runs, and what those run (a subagent's own subagents). A parent no
// longer working means its branches aren't either; a cycle can't happen (ids are Claude's), the depth cap is a guard
const tree = (all: BgTask[], parent: string | undefined, live: boolean, depth = 0): Branch[] =>
  !parent || depth > 4
    ? []
    : all
        .filter((k) => k.parent === parent)
        .map((k) => {
          const working = live && !k.endedAt && !k.stoppedAt
          return {
            what: k.cmd,
            state: working ? ('working' as const) : ('done' as const),
            at: k.at,
            ...((k.endedAt ?? k.stoppedAt) && { endedAt: k.endedAt ?? k.stoppedAt }),
            kids: tree(all, k.task, working, depth + 1),
          }
        })
export type Helper = {
  state: 'working' | 'waiting' | 'done'
  at: string
  endedAt?: string
  what: string
  kids: Branch[]
}
/**
 * What a run's subagents do per PR, read off their descriptions ("CI fix #5866"): the latest one per PR wins. Working
 * (running now), waiting (Claude refused it: too many running, it starts as one ends) or done.
 */
export function helpers(key: string) {
  const out = new Map<number, Helper>()
  const all = state.background?.[key] ?? []
  for (const t of all) {
    if (t.kind !== 'agent' || t.parent) continue
    const st: Helper['state'] | undefined = t.refused
      ? 'waiting'
      : !t.endedAt && !t.stoppedAt
        ? 'working'
        : t.endedAt
          ? 'done'
          : undefined
    for (const m of t.cmd.matchAll(/#(\d+)/g))
      if (st)
        out.set(Number(m[1]), {
          state: st,
          at: t.at,
          ...(t.endedAt && { endedAt: t.endedAt }),
          what: t.cmd,
          kids: tree(all, t.task, st === 'working'),
        })
      else out.delete(Number(m[1])) // stopped: nothing on it any more
  }
  return out
}
/** The run's own latest commands: what the agent itself is doing (the circuit's root). */
export const ownBranches = (key: string): Branch[] => tree(state.background?.[key] ?? [], 'run', true)
export const helping = (key: string) =>
  new Set([...helpers(key)].filter(([, h]) => h.state === 'working').map(([n]) => n))

/** Background work you haven't seen end: what the page counts. */
export const openTasks = (key: string) =>
  (state.background?.[key] ?? []).filter((t) => !t.endedAt && !t.stoppedAt && !t.parent).length

type Proc = { pid: number; ppid: number; cpu: number; mb: number; cmd: string }
const run = capture
const ps = async (): Promise<Proc[]> =>
  (await run('ps', ['-axo', 'pid=,ppid=,%cpu=,rss=,command='], { maxBuffer: 16 * 1024 * 1024 })).stdout
    .trim()
    .split('\n')
    .map((l) => {
      const [, pid, ppid, cpu, rss, cmd] = l.match(/^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+(\d+)\s+(.*)$/) ?? []
      return { pid: +pid, ppid: +ppid, cpu: +cpu, mb: Math.round(+rss / 1024), cmd }
    })
    .filter((p) => p.pid)
const below = (root: number, all: Proc[]) => {
  const out = all.filter((p) => p.pid === root)
  for (let i = 0; i < out.length; i++) out.push(...all.filter((p) => p.ppid === out[i].pid))
  return out
}
const norm = (s: string) => s.replace(/\s+/g, ' ').trim()
// the processes that are this task: its command line (a long enough piece of it) in theirs, and what they started
function procsOf(t: BgTask, all: Proc[]): Proc[] {
  if (t.kind === 'agent') return []
  // the command that does the work, not the setup in front of it ("B=…; setsid nohup …"): that is what ps shows
  const words = norm(brief(t.cmd))
  const probe = words.length > 60 ? words.slice(0, 60) : words
  if (probe.length < 6) return []
  // not the agent itself (its prompt can quote the command), unless the task is a nested claude -p (a /revise)
  const nested = /\bclaude\b.*(-p|--print)/
  const hits = all.filter((p) => norm(p.cmd).includes(probe) && (!nested.test(p.cmd) || nested.test(words)))
  return [...new Map(hits.flatMap((h) => below(h.pid, all)).map((p) => [p.pid, p])).values()]
}
async function tail(path?: string, bytes = 3000): Promise<string | undefined> {
  if (!path) return undefined
  try {
    const s = await stat(path),
      f = await open(path, 'r')
    try {
      const len = Math.min(bytes, s.size),
        b = Buffer.alloc(len)
      await f.read(b, 0, len, s.size - len)
      return b.toString('utf8')
    } finally {
      await f.close()
    }
  } catch {
    return undefined
  }
}

/**
 * Is the agent (pid) doing anything besides talking to the model: a process under it other than its connectors (a
 * test run, a build, a shell). None while it says nothing for long means it is waiting on a reply that never comes.
 * A failing ps counts as busy: never restart an agent on a guess.
 */
export async function busyUnder(pid?: number): Promise<boolean> {
  if (!pid) return true
  const all = await ps().catch(() => undefined)
  if (!all) return true
  return below(pid, all).some(
    // (the connectors, and the sandbox's own helpers: its proxy bridges live as long as the run and are not work)
    (p) =>
      p.pid !== pid &&
      !/\bmcp\b|mcp-server|@modelcontextprotocol|npm exec|npx |\bsocat\b.*(claude-(http|socks)|UNIX-CONNECT)/i.test(
        p.cmd,
      ),
  )
}

/**
 * What runs in the background for `key` right now: each task with whether a process of it is left, what it last
 * printed, and whether it outlived the agent; and every other process under the agent (agentPid, when it runs).
 */
export async function view(key: string, agentPid?: number) {
  const list = (state.background?.[key] ?? []).slice(-20)
  const known = list.filter((t) => t.output).length
  const v = await viewOf(list, agentPid) // (it finds where a task prints)
  if (list.filter((t) => t.output).length > known) save(`background/${key}`)
  ended(key, list, v.tasks)
  return v
}
/** A task the view found gone gets its end noted (on the machine that keeps the run's state). */
export function ended(key: string, list: BgTask[], seen: { id: string; alive: boolean; gone: boolean }[]) {
  let changed = false
  for (const s of seen) {
    const t = list.find((x) => x.id === s.id)
    if (t && s.gone && !t.endedAt && !t.stoppedAt) {
      t.endedAt = new Date().toISOString()
      changed = true
    }
  }
  if (changed) save(`background/${key}`)
}
/**
 * The view itself, on the machine where the processes are: here for a local run, or on the worker that hosts a run for
 * another machine (machines.ts asks it with the run's task list).
 */
export async function viewOf(list: BgTask[], agentPid?: number) {
  const all = await ps().catch(() => [] as Proc[])
  const tasks = await Promise.all(
    list.map(async (t) => {
      const procs = procsOf(t, all)
      // where a shell writes, when its launch didn't say (Claude's answer not seen, or worded otherwise): its process's
      // stdout, on Linux. ponytail: running tasks only; one that ended unseen keeps no output
      if (!t.output && t.kind !== 'agent') {
        const mine = procs.length
          ? procs
          : agentPid
            ? below(agentPid, all).filter((p) => p.cmd.includes(t.cmd.slice(0, 40)))
            : []
        for (const p of mine) {
          const f = await readlink(`/proc/${p.pid}/fd/1`).catch(() => '')
          if (f.startsWith('/') && !f.startsWith('/dev/')) {
            t.output = f
            break
          }
        }
      }
      // a shell task's process may not be found by its line (Claude wraps it): its output file still growing says it runs
      const out = t.output
        ? await stat(t.output).then(
            (s) => s.mtimeMs,
            () => 0,
          )
        : 0
      // Claude's stream says when its own background shells and subagents end (task_notification): until then, while the
      // agent runs, they do too, printing or not (a watcher loop prints nothing)
      const alive =
        !t.stoppedAt &&
        (procs.length > 0 || (t.kind !== 'detached' && !!agentPid && (!t.endedAt || Date.now() - out < 30_000)))
      const gone = !alive && procs.length === 0 && (t.kind === 'detached' || !agentPid)
      return {
        ...t,
        alive,
        gone,
        outlived: alive && !agentPid,
        pids: procs.map((p) => p.pid),
        cpu: Math.round(procs.reduce((n, p) => n + p.cpu, 0)),
        mb: procs.reduce((n, p) => n + p.mb, 0),
        tail: await tail(t.output),
      }
    }),
  )
  // under the agent: what is not the agent itself and not one of its connectors (MCP servers it talks to)
  const tree = agentPid
    ? below(agentPid, all).filter(
        (p) => p.pid !== agentPid && !/\bmcp\b|mcp-server|@modelcontextprotocol|npm exec|npx /i.test(p.cmd),
      )
    : []
  return {
    tasks: tasks.reverse(),
    procs: tree.map((p) => ({ pid: p.pid, cmd: short(p.cmd, 200), cpu: Math.round(p.cpu), mb: p.mb })),
  }
}

/** Stop one task (its processes, and what they started), or one process under the agent. Nothing else. */
export async function stop(key: string, which: { task?: string; pid?: number }, agentPid?: number) {
  const t = which.task ? (state.background?.[key] ?? []).find((x) => x.id === which.task) : undefined
  const r = await stopOf(t, which.pid, agentPid)
  if (t) {
    t.stoppedAt = new Date().toISOString()
    save(`background/${key}`)
  }
  return r
}
/** The stop itself, on the machine where the processes are (see viewOf). */
export async function stopOf(t: BgTask | undefined, pid: number | undefined, agentPid?: number) {
  const all = await ps()
  let pids: number[] = []
  if (t) pids = procsOf(t, all).map((p) => p.pid)
  else if (pid && agentPid && below(agentPid, all).some((p) => p.pid === pid && p.pid !== agentPid))
    pids = below(pid, all).map((p) => p.pid)
  if (!t && !pids.length) throw new Error('Not a background process of this run')
  for (const p of pids) {
    try {
      process.kill(p, 'SIGTERM')
    } catch {
      /* gone */
    }
  }
  setTimeout(() => {
    for (const p of pids) {
      try {
        process.kill(p, 'SIGKILL')
      } catch {
        /* gone */
      }
    }
  }, 3000).unref()
  return { stopped: pids.length }
}
