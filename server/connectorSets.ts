// Each kind of agent run (a ticket's run, a stack's pass, a review, a revise, a reply…) gets, per repository, a fixed set
// of connectors; everything outside it is absent from the run: no tool names, no instructions, no plugin start-up hook.
// Every connection used to be on for every run, and turning one off only refused its tools by name: its server still
// started, and its instructions still went into every call (a ticket's run carried ~34k tokens before its first word).
//
//   the set       inferred from what the runs used (their logs: which connector's tools each run called, per kind and
//                 repository, the last 45 days), plus what was asked for and missing lately. Advanced can set its own
//                 (config connections.sets); Basic keeps the inferred one
//   at launch     Claude Code: every other connector there is as `deniedMcpServers` (--settings), so it never starts,
//                 whatever brings it (your config, a plugin, a claude.ai login, the repository's .mcp.json); claude.ai's
//                 connectors off whole when none is in; a plugin whose servers are all out (and whose skills the kind
//                 never loads) off for the run, its hooks with it. Codex: the others' `enabled=false`. Copilot:
//                 `--disable-mcp-server`. Only the run's own flags: your own folders and claude.ai settings are never written
//   the valve     a run that calls a tool of a connector outside its set, searches for one, or says it lacks one is
//                 recorded ("review asked for Sentry 3 times this week"); the run goes on (the CLI answers "no such
//                 tool"); a connector asked for often enough joins the inferred set, and one click adds it to yours
//
// No data yet (a new install, a kind with few runs): no set, every connection in, as before.
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { createInterface } from 'node:readline'
import { STATE_DIR } from './paths.ts'
import { config, LOG_DIR, save, state } from './store.ts'

export const RUN_KINDS = ['exec', 'stack', 'review', 'revise', 'reply', 'publish', 'visuals'] as const
export type RunKind = (typeof RUN_KINDS)[number]
export const KIND_LABEL: Record<RunKind, string> = {
  exec: 'Ticket runs',
  stack: 'Stack passes',
  review: 'Reviews',
  revise: 'Revisions',
  reply: 'Replies',
  publish: 'Publishing',
  visuals: 'Visuals',
}
/** A PR job's kind (orchestrator.ts JobKind) as a run kind. */
export const kindOfJob = (job: string): RunKind =>
  job === 'review' || job === 'revise' || job === 'reply' ? job : 'publish'
// the section line a PR's log starts each run with (orchestrator.ts LABEL) → its kind
const SECTION: Record<string, RunKind> = {
  Review: 'review',
  Revise: 'revise',
  'Your reply': 'reply',
  'Posting review to GitHub': 'publish',
  'Approving on GitHub': 'publish',
  'Pushing fixes and posting replies': 'publish',
}

/** A connector's tools as Claude Code names them: "claude.ai Bliro Dev" → mcp__claude_ai_Bliro_Dev (launch.ts toolsOf). */
export const prefixOf = (name: string) => `mcp__${name.replace(/[^A-Za-z0-9_-]/g, '_')}`
/**
 * The service behind a connector, the same whichever way it comes: "claude.ai Linear", "plugin:linear:linear" and
 * "linear-key" are all Linear. A set holds one connector per service (two would load the same tools twice).
 */
export const serviceOf = (name: string) =>
  name
    .replace(/^claude\.ai /, '')
    .replace(/^plugin:[^:]+:/, '')
    .replace(/-(key|token|login)$/, '')
    .trim()
    .toLowerCase()
/** The service's name to show: Linear, Sentry, MongoDB_Atlas__Production_. */
export const serviceLabel = (name: string) =>
  name
    .replace(/^claude\.ai /, '')
    .replace(/^plugin:[^:]+:/, '')
    .replace(/-(key|token|login)$/, '')
    .replace(/^./, (c) => c.toUpperCase())

/** What one run had and used, read from its log. */
export type RunUse = {
  kind: RunKind
  repo: string // owner/name, or '' when the log doesn't say
  at: string
  servers: string[] // the connectors it started with (its init line)
  tools: Record<string, number> // per connector: how many of its tool names it carried
  used: Record<string, number> // per connector: its tool calls
  skills: string[] // the skills it loaded
  missing: string[] // tools it called that weren't there (mcp__… names)
}

/** The repository a run worked in, from its folder: a clone (owner__name), a checkout or a worktree of one. */
export function repoOfCwd(cwd: string, repos: Record<string, string>): string {
  const seg = cwd.split('/').filter(Boolean)
  let best: { at: number; repo: string } | undefined
  for (const [full, path] of Object.entries(repos)) {
    const [o, n] = full.split('/')
    for (const name of [`${o}__${n}`, basename(path)]) {
      const at = seg.indexOf(name)
      if (at >= 0 && (!best || at < best.at)) best = { at, repo: full }
    }
  }
  return best?.repo ?? ''
}
/** The repository of a PR's log file (bliroio_bliro_6151.windows.jsonl → bliroio/bliro). */
export function repoOfLog(file: string, repos: Record<string, string>): string {
  const f = basename(file)
  return Object.keys(repos).find((r) => f.startsWith(`${r.replace('/', '_')}_`)) ?? ''
}

const TOOL_USE = /"type":"tool_use","id":"[^"]*","name":"([^"]+)"(?:,"input":(\{[^}]*\}))?/g
const NO_TOOL = /No such tool available: (mcp__[A-Za-z0-9_-]+)/g
/**
 * The runs in one log, read line by line. `fileKind`: what the whole file is (a ticket's or a stack's log); a PR's log
 * says each run's kind on its section line. Only lines that matter are parsed (the logs are large).
 */
export function usesOf(
  lines: Iterable<string>,
  o: {
    fileKind?: RunKind
    repo?: string
    repos: Record<string, string>
    listed?: Map<string, string> // filled: every skill a run's listing had (its init line) → when last
    descs?: Map<string, number> // filled: each skill's listing entry, in characters (a commands_changed line)
  },
): RunUse[] {
  const out: (RunUse & { by: [string, string][] })[] = []
  let kind: RunKind | undefined = o.fileKind,
    cur: (RunUse & { by: [string, string][] }) | undefined,
    picked: string[] = [] // the skills a small model picked for the next run (its plan): it loads them first
  const serverOf = (tool: string) => cur?.by.find(([p]) => tool.startsWith(`${p}__`))?.[1]
  const load = (sk: string) => {
    if (cur && sk && !cur.skills.includes(sk)) cur.skills.push(sk)
  }
  for (const l of lines) {
    if (l.includes('"plan":{"skills"')) {
      try {
        const a = (JSON.parse(l) as { activity?: { plan?: { skills?: { name?: string }[] } } }).activity
        picked = (a?.plan?.skills ?? []).map((x) => x.name ?? '').filter(Boolean)
      } catch {
        /* not one */
      }
      continue
    }
    if (l.includes('"subtype":"commands_changed"')) {
      try {
        for (const c of (JSON.parse(l) as { commands?: { name: string; description?: string }[] }).commands ?? [])
          o.descs?.set(c.name, c.name.length + 4 + Math.min(1536, c.description?.length ?? 0))
      } catch {
        /* cut */
      }
      continue
    }
    if (l.includes('"review-deck"') && l.includes('"section"')) {
      const s = /"section":"([^"]*)"/.exec(l)?.[1]
      if (s && SECTION[s]) kind = SECTION[s]
      continue
    }
    if (l.includes('"subtype":"init"')) {
      let m: {
        cwd?: string
        timestamp?: string
        mcp_servers?: { name: string }[]
        tools?: string[]
        skills?: string[]
      }
      try {
        m = JSON.parse(l)
      } catch {
        continue
      }
      if (!kind) continue
      const servers = (m.mcp_servers ?? []).map((s) => s.name)
      const by = servers.map((s) => [prefixOf(s), s] as [string, string]).sort((a, b) => b[0].length - a[0].length)
      const tools: Record<string, number> = {}
      for (const t of m.tools ?? [])
        if (t.startsWith('mcp__')) {
          const s = by.find(([p]) => t.startsWith(`${p}__`))?.[1]
          if (s) tools[s] = (tools[s] ?? 0) + 1
        }
      cur = {
        kind,
        repo: (m.cwd && repoOfCwd(m.cwd, o.repos)) || o.repo || '',
        at: m.timestamp ?? '',
        servers,
        tools,
        used: {},
        skills: [],
        missing: [],
        by,
      }
      out.push(cur)
      for (const sk of m.skills ?? [])
        if ((o.listed?.get(sk) ?? '') < (m.timestamp ?? '')) o.listed?.set(sk, m.timestamp ?? '')
        else if (!o.listed?.has(sk)) o.listed?.set(sk, '')
      for (const sk of picked) load(sk)
      picked = []
      continue
    }
    if (!cur) continue
    if (l.includes('command-name'))
      for (const [, sk] of l.matchAll(/<command-name>\/?([\w:.-]+)<\/command-name>/g)) load(sk)
    if (l.includes('"tool_use"'))
      for (const [, name, input] of l.matchAll(TOOL_USE)) {
        if (name.startsWith('mcp__')) {
          const s = serverOf(name)
          if (s) cur.used[s] = (cur.used[s] ?? 0) + 1
          else if (!cur.missing.includes(name)) cur.missing.push(name)
        } else if (name === 'Skill' && input) {
          load(/"skill":"([^"]+)"/.exec(input)?.[1] ?? '')
        }
      }
    if (l.includes('No such tool available'))
      for (const [, t] of l.matchAll(NO_TOOL)) if (!cur.missing.includes(t)) cur.missing.push(t)
  }
  return out.map(({ by: _, ...u }) => u)
}

export type SetServer = { name: string; service: string; runs: number; named?: boolean; asked?: boolean }
export type Inferred = {
  runs: number
  servers: SetServer[] // in the set: one per service
  skills: string[] // the skills its runs loaded (a plugin with one of them stays on)
  used?: string[] // every service its runs called at least once (the set keeps only those used often enough)
  had?: string[] // every connector its runs started with
}
export type Inference = {
  at: string
  days: number
  runs: number
  sets: Partial<Record<RunKind, Record<string, Inferred>>> // repo ('*': every repository) → its set
  seen: string[] // every connector some run started with: one never seen is newer than the logs, and stays in
  tools: Record<string, number> // per connector: the most tool names it brought to a run
  listed?: string[] // every skill some run's listing had (skillSets.ts: one never listed is newer than the logs, and stays)
  listedNow?: string[] // those listed in the last 3 days: what a run carries today, what dropping saves
  skillChars?: Record<string, number> // each skill's entry in the listing, in characters, as last seen
}
/** How much of a kind's runs must have used a connector for it to be in: a small share, and more than once. */
export const MIN_SHARE = 0.01,
  MIN_RUNS = 2,
  MIN_KIND_RUNS = 20 // fewer runs than this of a kind (and repository): too little to go on, every connection stays in

/** The sets, from the runs read. Pure. `asked`: services runs asked for lately, per kind and repo (each counts as a use). */
export function inferSets(
  uses: RunUse[],
  o: {
    days: number
    now?: number
    asked?: { kind: RunKind; repo: string; service: string }[]
    named?: Record<string, string[]> // skill → the services its text names (its runs need them, used yet or not)
    listed?: Map<string, string>
    skillChars?: Record<string, number>
  } = { days: 45 },
): Inference {
  const now = o.now ?? Date.now(),
    since = new Date(now - o.days * 86400_000).toISOString()
  const recent = uses.filter((u) => !u.at || u.at >= since)
  const groups = new Map<string, RunUse[]>()
  for (const u of recent)
    for (const repo of [u.repo, '*'])
      if (repo) groups.set(`${u.kind}|${repo}`, [...(groups.get(`${u.kind}|${repo}`) ?? []), u])
  const sets: Inference['sets'] = {}
  for (const [k, list] of groups) {
    const [kind, repo] = k.split('|') as [RunKind, string]
    // per service: the runs that used it (any of its connectors), and each connector's own count
    const runsOf = new Map<string, number>(),
      byName = new Map<string, Map<string, number>>()
    for (const u of list) {
      const svcs = new Set<string>()
      for (const s of Object.keys(u.used)) {
        const svc = serviceOf(s)
        svcs.add(svc)
        const m = byName.get(svc) ?? new Map<string, number>()
        m.set(s, (m.get(s) ?? 0) + 1)
        byName.set(svc, m)
      }
      for (const svc of svcs) runsOf.set(svc, (runsOf.get(svc) ?? 0) + 1)
    }
    // asked for often lately (the valve): in, used yet or not
    const asked = new Set(
      (o.asked ?? []).filter((a) => a.kind === kind && (repo === '*' || a.repo === repo)).map((a) => a.service),
    )
    for (const a of asked) runsOf.set(a, runsOf.get(a) ?? 0)
    // one connector per service: the one its runs used most (asked for and never used: the one they had most often)
    const best = new Map<string, SetServer>()
    for (const [service, runs] of runsOf) {
      const name = [...(byName.get(service) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? mostSeen(list, service)
      if (name) best.set(service, { name, service, runs, ...(asked.has(service) && { asked: true }) })
    }
    const need = Math.max(MIN_RUNS, Math.ceil(list.length * MIN_SHARE))
    const skills = [...new Set(list.flatMap((u) => u.skills))].sort()
    // what a skill its runs load names by name is in, however rarely its tools were called
    const named = new Set(skills.flatMap((k) => o.named?.[k] ?? []))
    for (const service of named) {
      const b = best.get(service),
        name = b?.name ?? mostSeen(list, service)
      if (name) best.set(service, { ...b, name, service, runs: b?.runs ?? 0, named: true })
    }
    ;(sets[kind] ??= {})[repo] = {
      runs: list.length,
      servers: [...best.values()].filter((s) => s.runs >= need || s.named || s.asked).sort((a, b) => b.runs - a.runs),
      skills,
      used: [...runsOf]
        .filter(([, n]) => n > 0)
        .map(([svc]) => svc)
        .sort(),
      had: [...new Set(list.flatMap((u) => u.servers))].sort(),
    }
  }
  const tools: Record<string, number> = {}
  for (const u of recent) for (const [s, n] of Object.entries(u.tools)) tools[s] = Math.max(tools[s] ?? 0, n)
  return {
    at: new Date(now).toISOString(),
    days: o.days,
    runs: recent.length,
    sets,
    seen: [...new Set(recent.flatMap((u) => u.servers))].sort(),
    tools,
    ...(o.listed && {
      listed: [...o.listed.keys()].sort(),
      listedNow: [...o.listed]
        .filter(([, at]) => at >= new Date(now - 3 * 86400_000).toISOString())
        .map(([k]) => k)
        .sort(),
    }),
    ...(o.skillChars && { skillChars: o.skillChars }),
  }
}
const mostSeen = (list: RunUse[], service: string) => {
  const c = new Map<string, number>()
  for (const u of list) for (const s of u.servers) if (serviceOf(s) === service) c.set(s, (c.get(s) ?? 0) + 1)
  return [...c].sort((a, b) => b[1] - a[1])[0]?.[0]
}

// --- the set a run gets --------------------------------------------------------------------------------------------

let inferred: Inference | undefined
const FILE = join(STATE_DIR, 'connector-sets.json')
try {
  inferred = JSON.parse(readFileSync(FILE, 'utf8')) as Inference
} catch {
  /* none yet: the first scan writes it */
}
/** For tests: the inference to read. */
export const setInference = (i: Inference | undefined) => {
  inferred = i
}
export const inference = () => inferred

export type RunSet = { servers: string[]; by: 'you' | 'inferred'; runs?: number }
/** A kind's set in a repository: yours (Advanced) or the inferred one; none when there is too little to go on. */
export function setOf(kind: RunKind, repo?: string): RunSet | undefined {
  const mine = config.connections?.sets?.[kind]
  const own = (repo && mine?.[repo]) || mine?.['*']
  if (own) return { servers: own, by: 'you' }
  const inf = (repo && inferred?.sets[kind]?.[repo]) || undefined
  const pick = inf && inf.runs >= MIN_KIND_RUNS ? inf : inferred?.sets[kind]?.['*']
  if (!pick || pick.runs < MIN_KIND_RUNS) return undefined
  return { servers: pick.servers.map((s) => s.name), by: 'inferred', runs: pick.runs }
}

/**
 * The connectors a run of this kind may start, by name; undefined: no set, every one. `known`: the connectors there are
 * now (the account's list, the bank). A service in the set whose own connector isn't there (another account, another
 * machine) is stood in for by the same service's; a connector no run ever started with is newer than the logs and is in.
 */
export function allowedFor(kind: RunKind, repo: string | undefined, known: string[]): string[] | undefined {
  const s = setOf(kind, repo)
  const cut = trimmedOut(kind, repo)
  if (!s) return cut.length ? known.filter((k) => !cut.includes(k)).sort() : undefined
  const out = new Set(s.servers)
  for (const svc of new Set(s.servers.map(serviceOf)))
    if (!s.servers.some((n) => serviceOf(n) === svc && known.includes(n)))
      for (const k of known) if (serviceOf(k) === svc) out.add(k)
  const seen = new Set(inferred?.seen ?? [])
  if (seen.size) for (const k of known) if (!seen.has(k)) out.add(k)
  return [...out].filter((k) => !cut.includes(k)).sort()
}
/**
 * The connectors Analyse took out of a kind's runs (config connections.trims, runTrim.ts), less any whose service the
 * kind asked for 3+ times this week: the valve brings one back without a click.
 */
export function trimmedOut(kind: RunKind, repo?: string): string[] {
  const cut = config.connections?.trims?.[kind]?.servers ?? []
  if (!cut.length) return []
  const back = new Set(
    repeated(
      asksSince(7).filter((a) => a.kind === kind && (!repo || a.repo === repo)),
      3,
    ).map((a) => a.service),
  )
  return cut.filter((n) => !back.has(serviceOf(n)))
}

// --- plugins: one whose connectors are all out of a set is off for the run, its start-up hooks with it --------------

type Plugin = { id: string; name: string; servers: string[]; skills: string[] }
let plugins: { at: number; home: string; list: Plugin[] } | undefined
/** The plugins enabled in a Claude home that bring connectors, each with its connectors' names. */
export function pluginsIn(home: string): Plugin[] {
  if (plugins && plugins.home === home && Date.now() - plugins.at < 10 * 60_000) return plugins.list
  const list: Plugin[] = []
  try {
    const on =
      (JSON.parse(readFileSync(join(home, 'settings.json'), 'utf8')) as { enabledPlugins?: Record<string, boolean> })
        .enabledPlugins ?? {}
    const installed =
      (
        JSON.parse(readFileSync(join(home, 'plugins', 'installed_plugins.json'), 'utf8')) as {
          plugins?: Record<string, { installPath?: string }[]>
        }
      ).plugins ?? {}
    for (const [id, v] of Object.entries(installed)) {
      if (!on[id]) continue
      const name = id.slice(0, id.lastIndexOf('@') > 0 ? id.lastIndexOf('@') : undefined),
        dir = v[0]?.installPath
      if (!dir) continue
      const servers = new Set<string>()
      for (const f of [join(dir, '.mcp.json'), join(dir, '.claude-plugin', 'plugin.json')]) {
        try {
          const j = JSON.parse(readFileSync(f, 'utf8')) as { mcpServers?: unknown }
          const m = f.endsWith('.mcp.json') ? ((j.mcpServers ?? j) as object) : j.mcpServers
          if (m && typeof m === 'object') for (const s of Object.keys(m)) servers.add(`plugin:${name}:${s}`)
        } catch {
          /* none */
        }
      }
      // its skills and commands, as the listing names them (plugin:skill)
      const ls = (d: string) => {
        try {
          return readdirSync(d).filter((n) => !n.startsWith('.'))
        } catch {
          return []
        }
      }
      const skills = [
        ...ls(join(dir, 'skills')).filter((n) => existsSync(join(dir, 'skills', n, 'SKILL.md'))),
        ...ls(join(dir, 'commands'))
          .filter((n) => n.endsWith('.md'))
          .map((n) => n.slice(0, -3)),
      ].map((n) => `${name}:${n}`)
      if (servers.size || skills.length) list.push({ id, name, servers: [...servers], skills })
    }
  } catch {
    /* no plugins */
  }
  plugins = { at: Date.now(), home, list }
  return list
}
/**
 * The plugins to turn off for a run: every connector of theirs out of its set, and none of their skills kept (loaded by
 * the kind's runs, or always kept: skillSets.ts). The only way Claude Code drops a marketplace plugin's skills from
 * the listing (skillOverrides doesn't reach them). `allowed` undefined: no connector set, so only a plugin with no
 * connectors may go; `skills` undefined: no skill set, so only one with connectors (as before).
 */
export function pluginsOut(list: Plugin[], allowed: string[] | undefined, skills: string[] | undefined): string[] {
  const kept = (k: string, p: Plugin) => k.startsWith(`${p.name}:`) || p.skills.includes(`${p.name}:${k}`)
  return list
    .filter((p) =>
      p.servers.length
        ? !!allowed && !p.servers.some((s) => allowed.includes(s)) && !(skills ?? []).some((k) => kept(k, p))
        : !!skills && !skills.some((k) => kept(k, p)),
    )
    .map((p) => p.id)
}
export const skillsOf = (kind: RunKind, repo?: string) =>
  ((repo && inferred?.sets[kind]?.[repo]) || inferred?.sets[kind]?.['*'])?.skills ?? []

/**
 * The run's settings that make out mean absent, for Claude Code's --settings (one JSON; spawnAgent merges it with the
 * run's other settings): each connector there is (`known`) outside `allowed` denied by name, and those `denied` (a
 * connection turned off for agents). A denied server never starts. By denial, not `allowedMcpServers`: Claude Code's
 * allowlist doesn't match names such as "claude.ai Linear" (measured: it kept them all out), its denylist does. A
 * connector no run ever had isn't known here, so it stays in, as allowedFor wants.
 */
export function mcpSettings(o: {
  allowed?: string[]
  known?: string[]
  denied?: string[]
  pluginsOff?: string[]
  skillsOff?: string[] // hidden from the listing (skillSets.ts); still runs when a prompt types it as /name
}): string | undefined {
  const s: Record<string, unknown> = {}
  const deny = new Set(o.denied ?? [])
  if (o.allowed) {
    for (const k of o.known ?? []) if (!o.allowed.includes(k)) deny.add(k)
    if (!o.allowed.some((n) => n.startsWith('claude.ai '))) s.disableClaudeAiConnectors = true
  }
  if (deny.size) s.deniedMcpServers = [...deny].sort().map((serverName) => ({ serverName }))
  if (o.pluginsOff?.length) s.enabledPlugins = Object.fromEntries(o.pluginsOff.map((p) => [p, false]))
  if (o.skillsOff?.length)
    s.skillOverrides = Object.fromEntries([...o.skillsOff].sort().map((k) => [k, 'user-invocable-only']))
  return Object.keys(s).length ? JSON.stringify(s) : undefined
}
/** Every connector a run may meet: the account's and the bank's now, and every one the runs' logs show. */
export const everyKnown = (now: string[]) => [...new Set([...now, ...(inferred?.seen ?? [])])]

/**
 * The set, for the tools that aren't Claude Code (Codex, Copilot): an internal flag beside Claude Code's, read and
 * removed before any CLI sees it (providers.ts). `allow`: only these; `deny`: never these.
 */
export const SET_FLAG = '--concierge-connectors'
export type McpRule = { allow?: string[]; deny?: string[]; skillsOff?: string[] } // skillsOff: skillSets.ts
export const setFlag = (r: McpRule) => [SET_FLAG, JSON.stringify(r)]
/** The rule in a run's flags, and the flags without it. */
export function takeRule(args: string[]): { args: string[]; rule?: McpRule } {
  const at = args.indexOf(SET_FLAG)
  if (at < 0) return { args }
  let rule: McpRule | undefined
  try {
    rule = JSON.parse(args[at + 1]) as McpRule
  } catch {
    rule = undefined
  }
  return { args: [...args.slice(0, at), ...args.slice(at + 2)], rule }
}
/**
 * The names among these that the rule keeps out. Codex and Copilot name a server as you named it there ("linear"), so
 * it is matched by service too: out when its service is denied and none of the set's connectors is of that service.
 */
export function outOfSet(names: string[], rule?: McpRule): string[] {
  if (!rule) return []
  const key = (n: string) => n.replace(/[^A-Za-z0-9_-]/g, '_').toLowerCase()
  const allowKeys = rule.allow && new Set(rule.allow.map(key)),
    allowSvc = rule.allow && new Set(rule.allow.map(serviceOf)),
    deny = new Set((rule.deny ?? []).map(key))
  return names.filter(
    (n) =>
      deny.has(key(n)) ||
      (allowKeys !== undefined && !allowKeys.has(key(n)) && !allowSvc!.has(serviceOf(n.replace(/_/g, ' ')))),
  )
}
/** The connectors in Codex's config ([mcp_servers.<name>]), read only. */
export function codexServers(home: string): string[] {
  try {
    const t = readFileSync(join(home, 'config.toml'), 'utf8')
    return [...new Set([...t.matchAll(/^\[mcp_servers\.("?)([^\]."]+)\1\]/gm)].map((m) => m[2]))]
  } catch {
    return []
  }
}
/** The connectors in Copilot's config (mcp-config.json), read only. */
export function copilotServers(home: string): string[] {
  try {
    return Object.keys(
      (JSON.parse(readFileSync(join(home, 'mcp-config.json'), 'utf8')) as { mcpServers?: object }).mcpServers ?? {},
    )
  } catch {
    return []
  }
}

// --- reading the logs: in the background, each file again only when it changed -------------------------------------

const DAYS = 45
const perFile = new Map<
  string,
  { sig: string; uses: RunUse[]; listed: Map<string, string>; descs: Map<string, number> }
>()
let scanning: Promise<Inference> | undefined
/** Read the runs' logs and infer the sets again (at start, then every few hours). `execKind`: a ticket log's kind. */
export function scanLogs(execKind: (run: string) => RunKind | undefined, dir = LOG_DIR): Promise<Inference> {
  scanning ??= (async () => {
    const since = Date.now() - DAYS * 86400_000,
      repos = config.repos ?? {}
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
      const p = join(dir, f)
      let st
      try {
        st = statSync(p)
      } catch {
        continue
      }
      if (st.mtimeMs < since) {
        perFile.delete(p)
        continue
      }
      const sig = `${st.size}|${st.mtimeMs}`
      if (perFile.get(p)?.sig === sig) continue
      const exec = /^exec:([^.]+)/.exec(f)?.[1]
      const fileKind = exec ? (execKind(exec) ?? 'exec') : f.startsWith('visuals:') ? 'visuals' : undefined
      const wanted: string[] = []
      const rl = createInterface({ input: createReadStream(p, 'utf8'), crlfDelay: Infinity })
      for await (const l of rl)
        if (
          l.includes('"subtype":"init"') ||
          l.includes('"section"') ||
          l.includes('mcp__') ||
          l.includes('"Skill"') ||
          l.includes('"plan":{"skills"') ||
          l.includes('command-name') ||
          l.includes('"subtype":"commands_changed"')
        )
          wanted.push(l)
      const listed = new Map<string, string>(),
        descs = new Map<string, number>()
      perFile.set(p, {
        sig,
        uses: usesOf(wanted, { fileKind, repo: repoOfLog(f, repos), repos, listed, descs }),
        listed,
        descs,
      })
    }
    const asked = asksSince(7).map((a) => ({ kind: a.kind, repo: a.repo, service: a.service }))
    const all = [...perFile.values()].flatMap((x) => x.uses)
    const services = [...new Set(all.flatMap((u) => u.servers).map(serviceOf))]
    const named: Record<string, string[]> = {}
    for (const k of new Set(all.flatMap((u) => u.skills))) named[k] = servicesNamed(skillText(k), services)
    const listed = new Map<string, string>(),
      skillChars: Record<string, number> = {}
    for (const x of perFile.values()) for (const [k, at] of x.listed) if ((listed.get(k) ?? '') <= at) listed.set(k, at)
    for (const x of perFile.values()) for (const [k, n] of x.descs) skillChars[k] = n
    inferred = inferSets(all, { days: DAYS, asked: repeated(asked, 3), named, listed, skillChars })
    await writeFile(FILE, JSON.stringify(inferred)).catch(() => {})
    return inferred
  })().finally(() => {
    scanning = undefined
  })
  return scanning
}
/** The services a skill's text names as tools it uses ("the Linear MCP's tools", mcp__claude_ai_Linear__…). Pure. */
export function servicesNamed(text: string, services: string[]): string[] {
  return services.filter((svc) => {
    const w = svc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return (
      svc.length >= 4 &&
      new RegExp(
        `\\b${w}\\b[^\\n]{0,40}\\b(mcp|tools?|connector)\\b|mcp__[a-z0-9_]*${svc.replace(/[^a-z0-9_]/gi, '_')}`,
        'i',
      ).test(text)
    )
  })
}
// a skill's text, wherever the agents find it (read only): Concierge's folders of links, then yours
function skillText(name: string): string {
  const n = name.includes(':') ? name.slice(name.indexOf(':') + 1) : name,
    home = join(process.env.HOME ?? '', '.claude')
  for (const f of [
    join(STATE_DIR, 'claude-skills', n, 'SKILL.md'),
    join(STATE_DIR, 'agent-skills', n, 'SKILL.md'),
    join(home, 'skills', n, 'SKILL.md'),
    join(home, 'commands', `${n}.md`),
  ])
    try {
      return readFileSync(f, 'utf8')
    } catch {
      /* not there */
    }
  return ''
}
// asked for at least `n` times (per kind, repo and service): counts as a use
export const repeated = <T extends { kind: string; repo: string; service: string }>(xs: T[], n: number) => {
  const c = new Map<string, { x: T; n: number }>()
  for (const x of xs) {
    const k = `${x.kind}|${x.repo}|${x.service}`
    c.set(k, { x, n: (c.get(k)?.n ?? 0) + 1 })
  }
  return [...c.values()].filter((v) => v.n >= n).map((v) => v.x)
}

// --- the valve: a run that wanted a connector outside its set -------------------------------------------------------

export type Ask = {
  at: string
  kind: RunKind
  repo: string
  service: string
  name?: string
  how: 'tool' | 'search' | 'said'
}
export const asksSince = (days: number) => {
  const since = new Date(Date.now() - days * 86400_000).toISOString()
  return (state.connectorAsks ?? []).filter((a) => a.at >= since)
}
export function noteAsk(a: Omit<Ask, 'at'>) {
  const since = new Date(Date.now() - 30 * 86400_000).toISOString()
  const kept = (state.connectorAsks ?? []).filter((x) => x.at >= since)
  state.connectorAsks = [...kept, { ...a, at: new Date().toISOString() }].slice(-500)
  save()
}

const SAID = (svc: string) =>
  new RegExp(
    `\\b${svc}\\b[^.\\n]{0,60}\\b(not available|unavailable|isn't available|is not connected|isn't connected|not connected|no access)\\b|\\b(no|without|lack|missing|don't have)\\b[^.\\n]{0,30}\\b${svc}\\b[^.\\n]{0,20}\\b(tools?|mcp|connector|access)\\b`,
    'i',
  )
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/**
 * A watcher for one run's stream: each connector outside its set that it called, searched for or said it lacked, noted
 * once. `known`: the connectors there are (their services are what it can ask for). Returns the services it noted.
 */
export function askWatch(
  o: { kind: RunKind; repo?: string; allowed: string[]; known: string[] },
  note: (a: Omit<Ask, 'at'>) => void = noteAsk,
) {
  const inSet = new Set(o.allowed.map(serviceOf))
  const out = [...new Map(o.known.filter((k) => !inSet.has(serviceOf(k))).map((k) => [serviceOf(k), k])).entries()]
  const byPrefix = o.known.map((k) => [prefixOf(k), k] as const).sort((a, b) => b[0].length - a[0].length)
  const noted = new Set<string>()
  const add = (service: string, how: Ask['how'], name?: string) => {
    if (inSet.has(service) || noted.has(service)) return
    noted.add(service)
    note({ kind: o.kind, repo: o.repo ?? '', service, how, ...(name && { name }) })
  }
  const tool = (t: string, how: Ask['how']) => {
    const k = byPrefix.find(([p]) => t.startsWith(`${p}__`))?.[1]
    if (k) return add(serviceOf(k), how, k)
    // a connector this machine doesn't list: its service from the tool's prefix (mcp__claude_ai_Sentry__x → sentry)
    const p = /^mcp__(?:claude_ai_|plugin_[A-Za-z0-9-]+_)?([A-Za-z0-9-]+?)(?:-(?:key|token))?__/.exec(t)?.[1]
    if (p) add(p.toLowerCase(), how)
  }
  const words = (text: string, how: Ask['how']) => {
    for (const [svc, k] of out)
      if (svc.length >= 4 && (how === 'search' ? new RegExp(`\\b${esc(svc)}\\b`, 'i') : SAID(esc(svc))).test(text))
        add(svc, how, k)
  }
  const watch = (m: any) => {
    const content = m?.message?.content
    if (!Array.isArray(content)) return
    for (const c of content) {
      if (c?.type === 'tool_use' && typeof c.name === 'string') {
        if (c.name.startsWith('mcp__') && !o.allowed.some((a) => c.name.startsWith(`${prefixOf(a)}__`)))
          tool(c.name, 'tool')
        else if (c.name === 'ToolSearch' && typeof c.input?.query === 'string') words(c.input.query, 'search')
      } else if (c?.type === 'tool_result') {
        const text = typeof c.content === 'string' ? c.content : JSON.stringify(c.content ?? '')
        for (const [, t] of text.matchAll(NO_TOOL)) tool(t, 'tool')
      } else if (c?.type === 'text' && m.type === 'assistant' && typeof c.text === 'string') words(c.text, 'said')
    }
  }
  return Object.assign(watch, { noted })
}

// --- the page --------------------------------------------------------------------------------------------------------

// what one connector costs a run that carries it: its tool names (deferred: a name each) and its instructions
const NAME_TOKENS = 12,
  INSTRUCTION_TOKENS = 330 // ~6k tokens over 18 servers, as measured on the real runs
export const tokensOfServer = (name: string, tools = inferred?.tools ?? {}) =>
  (tools[name] ?? 2) * NAME_TOKENS + (tools[name] ? INSTRUCTION_TOKENS : 0)

export type SetRow = {
  kind: RunKind
  label: string
  repo: string
  runs: number
  by: 'you' | 'inferred'
  servers: { name: string; service: string; label: string; runs?: number }[]
  saves: number // tokens a run no longer carries, about
  asks: { service: string; label: string; name?: string; count: number }[] // this week
}
/** Every kind's set per repository, with what it saves and what its runs asked for this week. */
export function setsView(known: string[]): { rows: SetRow[]; at?: string; runs: number; days: number } {
  const asks = asksSince(7)
  const rows: SetRow[] = []
  for (const kind of RUN_KINDS) {
    const repos = new Set([
      ...Object.keys(inferred?.sets[kind] ?? {}),
      ...Object.keys(config.connections?.sets?.[kind] ?? {}),
    ])
    for (const repo of [...repos].sort()) {
      if (repo === '*' && repos.size > 1 && !config.connections?.sets?.[kind]?.['*']) continue // shown per repository
      const s = setOf(kind, repo === '*' ? undefined : repo)
      if (!s) continue
      const inf = inferred?.sets[kind]?.[repo]
      const allowed = allowedFor(kind, repo === '*' ? undefined : repo, known) ?? []
      const counted = new Map<string, { service: string; name?: string; count: number }>()
      for (const a of asks)
        if (
          a.kind === kind &&
          (repo === '*' || a.repo === repo) &&
          !s.servers.some((n) => serviceOf(n) === a.service)
        ) {
          const c = counted.get(a.service) ?? { service: a.service, name: a.name, count: 0 }
          c.count++
          c.name ??= a.name
          counted.set(a.service, c)
        }
      rows.push({
        kind,
        label: KIND_LABEL[kind],
        repo,
        runs: inf?.runs ?? 0,
        by: s.by,
        servers: s.servers.map((name) => ({
          name,
          service: serviceOf(name),
          label: serviceLabel(name),
          runs: inf?.servers.find((x) => x.name === name)?.runs,
        })),
        saves: known.filter((k) => !allowed.includes(k)).reduce((t, k) => t + tokensOfServer(k), 0),
        asks: [...counted.values()]
          .sort((a, b) => b.count - a.count)
          .map((a) => ({ ...a, label: serviceLabel(a.name ?? a.service) })),
      })
    }
  }
  return { rows, at: inferred?.at, runs: inferred?.runs ?? 0, days: inferred?.days ?? DAYS }
}

/** A connector added to a kind's set (from what it asked for): the set as it is now, plus that one, becomes yours. */
export function withAdded(kind: RunKind, repo: string, name: string): string[] {
  const now = setOf(kind, repo === '*' ? undefined : repo)?.servers ?? []
  return [...new Set([...now.filter((n) => serviceOf(n) !== serviceOf(name)), name])].sort()
}
/** A ticket log's kind, from the event log: a stack's pass (STACK-…) or a ticket's run. */
async function execKinds(days: number): Promise<(run: string) => RunKind | undefined> {
  const { runs } = await import('./lifecycle.ts')
  const byRun = new Map<string, RunKind>()
  for (const r of await runs(days))
    if (r.entity === 'exec') byRun.set(r.run, r.id.startsWith('STACK-') ? 'stack' : 'exec')
  return (run) => byRun.get(run)
}
/** Read the logs again now (at start, every few hours, and when the page asks while none was read). */
export async function rescan() {
  if (!existsSync(LOG_DIR)) return inferred
  return scanLogs(await execKinds(DAYS))
}
