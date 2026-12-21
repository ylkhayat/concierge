// Where a skill's tokens really go, read from its runs' logs (the agent's stream, as every provider's is written:
// providers.ts translates Codex's into the same shape). The SKILL.md is a small part of what a skill costs: every call
// the agent makes reads its whole context again, so what a step makes the agent pull in (a diff, a log, a file read
// twice) is paid again on every call after it. Here each call's cost is split over what its context holds, so a run's
// cost reads as "the skill text $x, step 3's tool output $y, helpers $z". Pure: skillAnalyse.ts reads the logs.

export type Step = { n: number; title: string; start: number; end: number; keys: string[]; tokens?: number }
export type ItemKind = 'skill' | 'reference' | 'tool' | 'message' | 'hook'
export type Item = {
  kind: ItemKind
  tool?: string
  label: string
  tokens: number
  costUsd: number // what carrying it cost (every call after it read it again), plus writing it and its helper
  step?: number
  repeat?: boolean // the same file read again in this run
  test?: boolean // a test, typecheck or lint command
  helper?: boolean // a helper agent it started
}
export type RunCost = {
  id: string
  at: string
  to: string // how it ended
  costUsd: number
  measured: boolean // the log had per-call usage; else only its cost is known
  model?: string
  calls: number
  rounds: number // turns it was woken for (each ends with a result)
  tokens: number // every token it was billed for (input, cache written and read, output)
  baseUsd: number // the context it started with that is not the skill: Concierge's prompt, tools, the repo's own rules
  baseTokens: number // how big that is, at its first call
  coldUsd: number // its first call writing the cache instead of reading it: what a prefix shared with earlier runs would save
  coldTokens: number // the tokens that first call wrote (its context not shared with an earlier run)
  writingUsd: number // what it wrote that is no tool call (its answers, its thinking)
  helpersUsd: number // helper agents (models other than the main one)
  sideUsd: number // other models no helper call explains (an end-of-turn check, a permission check run on a small model)
  items: Item[]
}

const PER_M: [RegExp, number][] = [
  [/opus|fable/i, 5],
  [/sonnet/i, 3],
  [/haiku/i, 1],
  [/mini|flash|small/i, 0.3],
]
// price of a token kind, as a share of an input token's: the ratios every provider with a prompt cache roughly keeps
const CR = 0.1,
  OUT = 5
const TEST =
  /\b(vitest|jest|pytest|mocha|tsc\b|typecheck|eslint|lint\b|(pnpm|npm|yarn|bun|nx|go|cargo)\s+(run\s+)?test)/i
const words = (s: string) => s.toLowerCase().match(/[a-z][\w.-]{4,}/g) ?? []

/** The steps of a skill: its headings and its top-level numbered items, each with the words that name what it does. */
export function stepsOf(text: string): Step[] {
  const lines = text.split('\n')
  const heads: { n: number; title: string; at: number }[] = []
  let fence = false
  lines.forEach((l, i) => {
    if (/^\s*```/.test(l)) fence = !fence
    if (fence) return
    const m = /^(#{2,3})\s+(.+)|^(\d+)[.)]\s+(.+)/.exec(l)
    if (m) heads.push({ n: heads.length + 1, title: (m[2] ?? m[4]).replace(/[*`]/g, '').slice(0, 80), at: i })
  })
  const raw = heads.map((h, k) => {
    const end = (heads[k + 1]?.at ?? lines.length) - 1
    const body = lines.slice(h.at, end + 1).join('\n')
    const code = [...body.matchAll(/`([^`\n]{3,60})`/g)].map((m) => m[1].toLowerCase())
    return { n: h.n, title: h.title, start: h.at + 1, end: end + 1, code, ws: new Set(words(body)), tokens: tok(body) }
  })
  // a word names a step when few steps use it
  const df = new Map<string, number>()
  for (const s of raw) for (const w of s.ws) df.set(w, (df.get(w) ?? 0) + 1)
  return raw.map((s) => ({
    n: s.n,
    title: s.title,
    start: s.start,
    end: s.end,
    keys: [...new Set([...s.code, ...[...s.ws].filter((w) => (df.get(w) ?? 0) <= Math.max(1, raw.length / 6))])],
    tokens: s.tokens,
  }))
}

/** The step a call belongs to: the one whose words it uses most (its command, its file, what the agent just said). */
export function stepOf(steps: Step[], text: string): number | undefined {
  const t = text.toLowerCase()
  const said = /\bstep\s+(\d+)\b/.exec(t)
  if (said && steps.some((s) => s.n === Number(said[1]))) return Number(said[1])
  let best: number | undefined,
    score = 0
  for (const s of steps) {
    const n = s.keys.reduce((a, k) => a + (t.includes(k) ? (k.includes(' ') || /[^\w]/.test(k) ? 2 : 1) : 0), 0)
    if (n > score) ((score = n), (best = s.n))
  }
  return score >= 2 ? best : undefined
}

const textOf = (c: unknown): string =>
  typeof c === 'string'
    ? c
    : Array.isArray(c)
      ? c.map((x: any) => (x?.type === 'image' ? 'x'.repeat(6000) : (x?.text ?? ''))).join('\n')
      : ''
const tok = (s: string) => Math.ceil(s.length / 4)

type Spent = { cost: number; in: number; cw: number; cr: number; out: number }
/** What a result line says was spent: in all, and by model. */
export type Totals = { cost: number; models: Record<string, Spent> }
export function totalsOf(m: any): Totals {
  const models: Record<string, Spent> = {}
  for (const [model, u] of Object.entries<any>(m?.modelUsage ?? {}))
    models[model] = {
      cost: u.costUSD ?? 0,
      in: u.inputTokens ?? 0,
      cw: u.cacheCreationInputTokens ?? 0,
      cr: u.cacheReadInputTokens ?? 0,
      out: u.outputTokens ?? 0,
    }
  return { cost: typeof m?.total_cost_usd === 'number' ? m.total_cost_usd : 0, models }
}

/**
 * One run's cost, split. `lines`: its stream lines (JSON), in time order. `skill`: its name and the tokens of its SKILL.md
 * (a run started by the skill's command has it in its first prompt: then it is there from the first call).
 */
export function runCost(
  lines: string[],
  run: {
    id: string
    at: string
    to: string
    costUsd?: number
    // a session's last result before this run (Claude Code's result is the session's running total, a resumed one's too)
    before?: (session: string) => Totals | undefined
  },
  skill: { name: string; tokens: number; steps?: Step[] },
): RunCost {
  type Call = { model: string; in: number; cw: number; cw1h: number; cr: number; out: number; uses: string[] }
  const calls: Call[] = [],
    byMsg = new Map<string, Call>()
  const items: (Item & { from: number; gone?: number; use?: string })[] = []
  const uses = new Map<string, { name: string; label: string; call: number; step?: number }>()
  const helperTokens = new Map<string, number>()
  const usage: Record<string, Spent> = {}
  const seenRead = new Set<string>()
  let rounds = 0,
    said = '',
    resultCost = 0,
    tests = 0
  const lastOf = new Map<string, any>()
  const add = (t: Totals, less?: Totals, k = 1) => {
    resultCost += Math.max(0, (t.cost - (less?.cost ?? 0)) * k)
    for (const [model, u] of Object.entries(t.models)) {
      const b = less?.models[model],
        x = (usage[model] ??= { cost: 0, in: 0, cw: 0, cr: 0, out: 0 })
      for (const f of ['cost', 'in', 'cw', 'cr', 'out'] as const) x[f] += Math.max(0, (u[f] - (b?.[f] ?? 0)) * k)
    }
  }
  for (const l of lines) {
    let m: any
    try {
      m = JSON.parse(l)
    } catch {
      continue
    }
    if (m.type === 'assistant' && !m.parent_tool_use_id && m.message) {
      const id = m.message.id ?? `${calls.length}`
      let c = byMsg.get(id)
      if (!c) {
        const u = m.message.usage ?? {}
        c = {
          model: m.message.model ?? '',
          in: u.input_tokens ?? 0,
          cw: u.cache_creation_input_tokens ?? 0,
          cw1h: u.cache_creation?.ephemeral_1h_input_tokens ?? 0,
          cr: u.cache_read_input_tokens ?? 0,
          out: u.output_tokens ?? 0,
          uses: [],
        }
        byMsg.set(id, c)
        calls.push(c)
      }
      for (const b of m.message.content ?? []) {
        if (b.type === 'text' && b.text) said = b.text.slice(0, 400)
        if (b.type !== 'tool_use') continue
        const inp = b.input ?? {}
        const label = String(
          inp.command ?? inp.file_path ?? inp.pattern ?? inp.description ?? inp.skill ?? JSON.stringify(inp),
        ).slice(0, 300)
        const name = String(b.name).replace(/^mcp__\w+?__/, '')
        const step = skill.steps?.length ? stepOf(skill.steps, `${label}\n${said}`) : undefined
        uses.set(b.id, { name, label, call: calls.length - 1, step })
        c.uses.push(b.id)
      }
    } else if (m.type === 'user' && !m.parent_tool_use_id && m.message) {
      const content = m.message.content
      for (const b of Array.isArray(content) ? content : [{ type: 'text', text: content }]) {
        if (b.type === 'tool_result') {
          const u = uses.get(b.tool_use_id)
          const tokens = tok(textOf(b.content))
          const path = u?.name === 'Read' ? u.label : ''
          const test = u?.name === 'Bash' && TEST.test(u.label)
          if (test) tests++
          const own = u?.name === 'Skill' && u.label.replace(/^\//, '').split(/\s/)[0] === skill.name
          items.push({
            kind: own ? 'skill' : path && path.includes(`/${skill.name}/`) ? 'reference' : 'tool',
            tool: u?.name,
            label: u?.label ?? '',
            tokens,
            costUsd: 0,
            step: u?.step,
            from: calls.length,
            use: b.tool_use_id,
            ...(path && seenRead.has(path) && { repeat: true }),
            ...(test && tests > 1 && { test: true }),
            ...((u?.name === 'Agent' || u?.name === 'Task') && { helper: true }),
          })
          if (path) seenRead.add(path)
        } else if (b.type === 'text' && b.text) {
          const t: string = b.text
          const load = /^Base directory for this skill: .*?\/([^/\s]+)\s/.exec(t)
          if (load && load[1] !== skill.name) continue // another skill: its own profile counts it
          items.push({
            kind: load ? 'skill' : /^Stop hook feedback/.test(t) ? 'hook' : 'message',
            label: load ? skill.name : t.slice(0, 120),
            tokens: tok(t),
            costUsd: 0,
            from: calls.length,
          })
        }
      }
    } else if (m.type === 'system' && m.subtype === 'task_progress' && m.tool_use_id && m.usage?.total_tokens) {
      helperTokens.set(m.tool_use_id, Math.max(helperTokens.get(m.tool_use_id) ?? 0, m.usage.total_tokens))
    } else if (m.type === 'result') {
      rounds++
      // a translated tool's result (Codex: m.provider) is its own turn's; Claude Code's is the session's total so far
      if (m.provider) add(totalsOf(m))
      else lastOf.set(String(m.session_id ?? ''), m)
    }
  }
  // each session's last total, less what it had before this run: its earlier runs' result, else (an earlier result not
  // read) the share of the total this run was billed. Summing totals counted a resumed session's whole past every run
  // (no figure either: the main model's share its own calls are, by their tokens; the other models' part of the total
  // can't be told from their past, a model the session ran on before, so it is left out)
  const most = new Map<string, number>()
  for (const c of calls) most.set(c.model, (most.get(c.model) ?? 0) + 1)
  const main = [...most].sort((a, b) => b[1] - a[1])[0]?.[0]
  const own = calls.filter((c) => c.model === main).reduce((a, c) => a + c.in + c.cw + c.cr + c.out, 0)
  for (const [sid, m] of lastOf) {
    const t = totalsOf(m),
      b = run.before?.(sid),
      u = main ? t.models[main] : undefined,
      all = u ? u.in + u.cw + u.cr + u.out : 0
    if (b) add(t, b)
    else if (run.costUsd !== undefined) add(t, undefined, t.cost > run.costUsd * 1.02 ? run.costUsd / t.cost : 1)
    else if (u) add({ cost: u.cost, models: { [main!]: u } }, undefined, all > own ? own / all : 1)
    else add(t)
  }
  const costUsd = run.costUsd ?? resultCost
  const measured = calls.some((c) => c.in + c.cw + c.cr > 0)
  const base: RunCost = {
    id: run.id,
    at: run.at,
    to: run.to,
    costUsd,
    measured,
    calls: calls.length,
    rounds,
    tokens: 0,
    baseUsd: 0,
    baseTokens: 0,
    coldUsd: 0,
    coldTokens: 0,
    writingUsd: 0,
    helpersUsd: 0,
    sideUsd: 0,
    items: [],
  }
  if (!measured) return base

  // the main model: the one most calls ran on. Its price of an input token: from what its calls were billed, else a table
  const count = new Map<string, number>()
  for (const c of calls) count.set(c.model, (count.get(c.model) ?? 0) + 1)
  const model = [...count].sort((a, b) => b[1] - a[1])[0][0]
  const mine = calls.filter((c) => c.model === model)
  const cwAll = mine.reduce((a, c) => a + c.cw, 0),
    cw1h = mine.reduce((a, c) => a + c.cw1h, 0)
  const CW = cwAll ? (2 * cw1h + 1.25 * (cwAll - cw1h)) / cwAll : 1.25
  const mu = usage[model]
  const units = (u: { in: number; cw: number; cr: number; out: number }) => u.in + CW * u.cw + CR * u.cr + OUT * u.out
  const pIn = mu?.cost && units(mu) ? mu.cost / units(mu) : (PER_M.find(([r]) => r.test(model))?.[1] ?? 3) / 1e6
  const helpersUsd = Object.entries(usage)
    .filter(([k]) => k !== model)
    .reduce((a, [, u]) => a + u.cost, 0)

  // the skill a command started with is in its first prompt: there from the first call (as much of it as fits)
  if (!items.some((i) => i.kind === 'skill') && skill.tokens && calls[0])
    items.unshift({
      kind: 'skill',
      label: skill.name,
      tokens: Math.min(skill.tokens, calls[0].in + calls[0].cw + calls[0].cr),
      costUsd: 0,
      from: 0,
    })

  // each call's context, split over what it holds; a context that shrank by half was compacted: what came before is gone
  let prev = 0,
    baseTokens = 0,
    baseUsd = 0,
    writingUsd = 0
  calls.forEach((c, i) => {
    const size = c.in + c.cw + c.cr
    if (prev > 20_000 && size < 0.6 * prev)
      for (const it of items) if (it.from < i && it.gone === undefined) it.gone = i
    prev = size
    const p = c.model === model ? pIn : (PER_M.find(([r]) => r.test(c.model))?.[1] ?? 3) / 1e6
    const ctxUsd = p * (c.in + CW * c.cw + CR * c.cr)
    const live = items.filter((it) => it.from <= i && (it.gone === undefined || it.gone > i))
    const known = live.reduce((a, it) => a + it.tokens, 0)
    const k = known > size ? size / known : 1
    for (const it of live) it.costUsd += size ? (ctxUsd * it.tokens * k) / size : 0
    baseUsd += size ? (ctxUsd * Math.max(0, size - known)) / size : 0
    if (!i) baseTokens = Math.max(0, size - known)
    // what it wrote: to the tool calls it made, else to its answers
    const outUsd = p * OUT * c.out
    const made = items.filter((it) => it.use && c.uses.includes(it.use))
    if (made.length) for (const it of made) it.costUsd += outUsd / made.length
    else writingUsd += outUsd
  })
  // helpers: what the other models cost, shared by the helper calls by the tokens each used
  const hs = items.filter((it) => it.helper)
  const hTotal = hs.reduce((a, it) => a + (helperTokens.get(it.use!) ?? 1), 0)
  // the main model's modelled cost, scaled to what the run was billed less its helpers (the log can miss a part of a run)
  const modelled = baseUsd + writingUsd + items.reduce((a, it) => a + it.costUsd, 0)
  const scale = modelled && costUsd ? Math.max(0, costUsd - helpersUsd) / modelled : 1
  for (const it of items) it.costUsd *= scale
  for (const it of hs) it.costUsd += (helpersUsd * (helperTokens.get(it.use!) ?? 1)) / hTotal
  return {
    ...base,
    model,
    tokens: calls.reduce((a, c) => a + c.in + c.cw + c.cr + c.out, 0),
    baseUsd: baseUsd * scale,
    baseTokens,
    coldUsd: calls[0] ? pIn * (CW - CR) * calls[0].cw * scale : 0,
    coldTokens: calls[0]?.cw ?? 0,
    writingUsd: writingUsd * scale,
    helpersUsd,
    sideUsd: hs.length ? 0 : helpersUsd,
    items: items.map(({ from: _f, gone: _g, use: _u, ...it }) => it),
  }
}

// --- a skill's cost profile, from many runs --------------------------------------------------------------------

export type Part = { id: string; label: string; usd: number; tokens: number; share: number }
export type Signal = {
  id:
    | 'repeat-read'
    | 'test-rerun'
    | 'long-output'
    | 'helpers'
    | 'same-commands'
    | 'stop-turns'
    | 'failures'
    | 'cold-start'
  label: string
  usd: number // a run, on average
  runs: number // share of runs it shows in (0..1)
  examples: string[]
}
export type CostProfile = {
  runs: number // runs read from their logs
  measured: number // of them, with per-call usage
  days: number
  perMonth: { runs: number; usd: number } // every run that used it, not just those read
  perRun: { usd: number; read: number; tokens: number; calls: number; rounds: number } // read: the runs read, on average
  finished: number // share of runs (not stopped by you) that finished
  skillTokens: number
  skillUsdPerToken: number // what one token of SKILL.md costs a run, carried through its calls (measured)
  parts: Part[] // largest first, a run on average
  signals: Signal[]
  coLoaded: { name: string; share: number }[] // other skills in the same runs
  // how the runs used the skill: each section (a step) and reference, the share of the runs read that acted on it
  usage?: Usage[]
  help?: number // share of the runs read where the owner had to step in (a message of theirs mid-run)
}
export type Usage = {
  kind: 'section' | 'reference'
  title: string // a section's heading, a reference's path
  lines?: [number, number] // a section's lines in SKILL.md
  tokens: number // what it weighs (a section: its text; a reference: as read)
  runs: number // share of the runs read that used it (0..1)
  used: number // how many of them
  of: number // the runs read
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const cmdKey = (s: string) =>
  s
    .replace(/^(timeout\s+\d+\s+|cd\s+\S+\s*&&\s*)+/, '')
    .split(/\s+/)
    .slice(0, 3)
    .join(' ')
    .replace(/\d+/g, 'N')

/** One profile from the runs read, and the counts of all its runs in the window. */
export function costProfile(
  list: RunCost[],
  o: {
    days: number
    all: { runs: number; usd: number; done: number; judged: number }
    skillTokens: number
    steps?: Step[]
    coLoaded?: Record<string, number>
    name?: string // the skill's: a reference's path is said from its folder
  },
): CostProfile {
  const m = list.filter((r) => r.measured)
  const n = m.length || 1
  const sum = (f: (r: RunCost) => number) => m.reduce((a, r) => a + f(r), 0) / n
  const of = (r: RunCost, f: (i: Item) => boolean) => r.items.filter(f).reduce((a, i) => a + i.costUsd, 0)
  const tokOf = (r: RunCost, f: (i: Item) => boolean) => r.items.filter(f).reduce((a, i) => a + i.tokens, 0)
  const perRunUsd = o.all.runs ? o.all.usd / o.all.runs : mean(list.map((r) => r.costUsd))
  const skillUsd = sum((r) => of(r, (i) => i.kind === 'skill'))
  const readUsd = sum((r) => r.costUsd) // the runs read: their parts are shares of their cost
  const parts: Part[] = [
    { id: 'skill', label: 'The skill text, read again on every call', usd: skillUsd, tokens: o.skillTokens },
    {
      id: 'references',
      label: 'Its references the agent read',
      usd: sum((r) => of(r, (i) => i.kind === 'reference')),
      tokens: sum((r) => tokOf(r, (i) => i.kind === 'reference')),
    },
    {
      id: 'base',
      label: "The prompt it starts with (Concierge's, the tools, the repo's rules)",
      usd: sum((r) => r.baseUsd),
      tokens: sum((r) => r.baseTokens),
    },
    { id: 'writing', label: 'What the agent wrote and thought', usd: sum((r) => r.writingUsd), tokens: 0 },
    {
      id: 'side',
      label: 'Other models with no helper call behind them (end-of-turn and permission checks)',
      usd: sum((r) => r.sideUsd),
      tokens: 0,
    },
    {
      id: 'messages',
      label: 'Your messages and the end-of-turn checks',
      usd: sum((r) => of(r, (i) => i.kind === 'message' || i.kind === 'hook')),
      tokens: 0,
    },
    ...(o.steps ?? []).map((s) => ({
      id: `step:${s.n}`,
      label: `Step "${s.title}" (lines ${s.start}-${s.end}): what its tool calls brought in`,
      usd: sum((r) => of(r, (i) => i.kind === 'tool' && i.step === s.n)),
      tokens: sum((r) => tokOf(r, (i) => i.kind === 'tool' && i.step === s.n)),
    })),
    {
      id: 'tools',
      label: 'Tool calls no step names',
      usd: sum((r) => of(r, (i) => i.kind === 'tool' && i.step === undefined)),
      tokens: sum((r) => tokOf(r, (i) => i.kind === 'tool' && i.step === undefined)),
    },
  ]
    .map((p) => ({ ...p, share: readUsd ? p.usd / readUsd : 0 }))
    .filter((p) => p.usd > 0.0005)
    .sort((a, b) => b.usd - a.usd)

  const sig = (id: Signal['id'], label: string, f: (i: Item) => boolean): Signal => ({
    id,
    label,
    usd: sum((r) => of(r, f)),
    runs: m.filter((r) => r.items.some(f)).length / n,
    examples: [...new Set(m.flatMap((r) => r.items.filter(f).map((i) => i.label.slice(0, 120))))].slice(0, 4),
  })
  // the same commands, run in most runs: work a script could do and hand back in a line
  const inRuns = new Map<string, Set<string>>()
  const usdOf = new Map<string, number>()
  for (const r of m)
    for (const i of r.items)
      if (i.tool === 'Bash') {
        const k = cmdKey(i.label)
        inRuns.set(k, (inRuns.get(k) ?? new Set()).add(r.id))
        usdOf.set(k, (usdOf.get(k) ?? 0) + i.costUsd)
      }
  const same = [...inRuns]
    .filter(([, rs]) => rs.size >= Math.max(3, 0.5 * n))
    .sort((a, b) => (usdOf.get(b[0]) ?? 0) - (usdOf.get(a[0]) ?? 0))
    .slice(0, 4)
  const failed = list.filter((r) => r.to !== 'done' && r.to !== 'cancelled')
  const signals: Signal[] = [
    sig('repeat-read', 'Files read again in the same run', (i) => !!i.repeat),
    sig('test-rerun', 'Tests, typecheck or lint run more than once', (i) => !!i.test),
    sig(
      'long-output',
      'Tool outputs over 4k tokens, carried by every call after them',
      (i) => i.kind === 'tool' && i.tokens > 4000,
    ),
    {
      id: 'cold-start' as const,
      label: `Its first call writes ~${Math.round(sum((r) => r.coldTokens) / 1000)}k tokens to the cache that no earlier run's prefix shares; a prefix that stays the same across runs is read at a tenth of the price`,
      usd: sum((r) => r.coldUsd),
      runs: m.filter((r) => r.coldTokens > 20_000).length / n,
      examples: [],
    },
    sig('helpers', 'Helper agents it started', (i) => !!i.helper),
    sig('stop-turns', 'Turns spent on the end-of-turn check', (i) => i.kind === 'hook'),
    {
      id: 'same-commands' as const,
      label: 'The same commands in most runs (a script could run them and hand back a line)',
      usd: same.reduce((a, [k]) => a + (usdOf.get(k) ?? 0), 0) / n,
      runs: same.length ? Math.max(...same.map(([, rs]) => rs.size)) / n : 0,
      examples: same.map(([k]) => k),
    },
    {
      id: 'failures' as const,
      label: 'Runs that failed: their whole cost bought nothing',
      usd: list.length ? failed.reduce((a, r) => a + r.costUsd, 0) / list.length : 0,
      runs: list.length ? failed.length / list.length : 0,
      examples: [],
    },
  ]
    .filter((s) => s.usd > 0.001)
    .sort((a, b) => b.usd - a.usd)
  // what the runs used: a section when a tool call of theirs belongs to it, a reference when they read it
  const usage: Usage[] = m.length
    ? [
        ...(o.steps ?? []).map((s) => {
          const used = m.filter((r) => r.items.some((i) => i.step === s.n)).length
          return {
            kind: 'section' as const,
            title: s.title,
            lines: [s.start, s.end] as [number, number],
            tokens: s.tokens ?? 0,
            runs: used / m.length,
            used,
            of: m.length,
          }
        }),
        ...[...new Set(m.flatMap((r) => r.items.filter((i) => i.kind === 'reference').map((i) => i.label)))].map(
          (path) => {
            const rs = m.filter((r) => r.items.some((i) => i.kind === 'reference' && i.label === path))
            return {
              kind: 'reference' as const,
              title: o.name && path.includes(`/${o.name}/`) ? path.split(`/${o.name}/`).pop()! : path,
              tokens: Math.round(mean(rs.map((r) => tokOf(r, (i) => i.kind === 'reference' && i.label === path)))),
              runs: rs.length / m.length,
              used: rs.length,
              of: m.length,
            }
          },
        ),
      ]
    : []
  // (its first message is the task: a second is the owner stepping in)
  const help = m.length ? m.filter((r) => r.items.filter((i) => i.kind === 'message').length > 1).length / m.length : 0
  return {
    runs: list.length,
    measured: m.length,
    days: o.days,
    perMonth: { runs: (o.all.runs * 30) / o.days, usd: (o.all.usd * 30) / o.days },
    perRun: {
      usd: perRunUsd,
      read: readUsd,
      tokens: sum((r) => r.tokens),
      calls: sum((r) => r.calls),
      rounds: sum((r) => r.rounds),
    },
    finished: o.all.judged ? o.all.done / o.all.judged : 1,
    skillTokens: o.skillTokens,
    skillUsdPerToken: o.skillTokens ? skillUsd / o.skillTokens : 0,
    parts,
    signals,
    coLoaded: Object.entries(o.coLoaded ?? {})
      .map(([name, k]) => ({ name, share: o.all.runs ? k / o.all.runs : 0 }))
      .filter((x) => x.share >= 0.2)
      .sort((a, b) => b.share - a.share)
      .slice(0, 5),
    ...(usage.length && { usage }),
    ...(m.length && { help }),
  }
}

/** The profile in a few lines, for the analysing model and the report. */
export function profileText(p: CostProfile): string {
  const $ = (n: number) => `$${n < 0.1 ? n.toFixed(3) : n.toFixed(2)}`
  const pct = (n: number) => `${Math.round(n * 100)}%`
  return [
    `${Math.round(p.perMonth.runs)} runs a month, ${$(p.perMonth.usd)} a month, ${$(p.perRun.usd)} a run; ${pct(p.finished)} finish. The ${p.measured} newest runs read from their logs: ${$(p.perRun.read)} a run, ${Math.round(p.perRun.calls)} model calls and ${p.perRun.rounds.toFixed(1)} rounds.`,
    `One token of the skill text costs ${$(p.skillUsdPerToken * 1000)} a run per thousand (it is read again on every call).`,
    "Where a run's cost goes:",
    ...p.parts
      .slice(0, 12)
      .map(
        (x) =>
          `- ${x.id}: ${$(x.usd)} (${pct(x.share)}) ${x.label}${x.tokens ? `, ~${Math.round(x.tokens)} tokens` : ''}`,
      ),
    ...(p.signals.length ? ['What the runs show:'] : []),
    ...p.signals.map(
      (s) =>
        `- ${s.id}: ${$(s.usd)} a run, in ${pct(s.runs)} of runs. ${s.label}${s.examples.length ? `: ${s.examples.join(' | ')}` : ''}`,
    ),
    ...(p.coLoaded.length
      ? [`Loaded in the same runs: ${p.coLoaded.map((c) => `${c.name} (${pct(c.share)})`).join(', ')}`]
      : []),
    ...(p.usage?.length
      ? [
          `What the ${p.usage[0].of} runs read used (a section: a tool call of theirs belongs to it; guidance with no tool call shows as unused):`,
          ...p.usage.map(
            (u) =>
              `- ${u.kind} "${u.title}"${u.lines ? ` (lines ${u.lines.join('-')})` : ''}, ~${u.tokens} tokens: ${u.used} of ${u.of} runs`,
          ),
        ]
      : []),
    ...(p.help ? [`The owner stepped in mid-run in ${pct(p.help)} of them.`] : []),
  ].join('\n')
}

// --- what a change saves ---------------------------------------------------------------------------------------

export type Saving = {
  perRunUsd: number
  perRunTokens: number
  monthlyUsd: number
  basis: 'measured' | 'estimated' // measured: cut text priced from the runs; estimated: a share of a part the model judged
  how: string
}
/**
 * What a change saves: the skill text it cuts, at what a token of it costs a run (measured), plus, when it changes what
 * the agent does, the share of the part it acts on (the model's judgement, capped at the part: estimated).
 */
export function savingOf(p: CostProfile, cutTokens: number, part?: { id: string; share: number }): Saving {
  const text = Math.max(0, cutTokens) * p.skillUsdPerToken
  const pt = part && p.parts.find((x) => x.id === part.id)
  const share = Math.min(1, Math.max(0, part?.share ?? 0))
  const behaviour = pt && pt.id !== 'skill' ? pt.usd * share : 0
  const callsAfter = Math.max(1, p.perRun.calls)
  const perRunUsd = text + behaviour
  const how = [
    cutTokens > 0 ? `${cutTokens} tokens cut × $${(p.skillUsdPerToken * 1000).toFixed(3)} a run per thousand` : '',
    behaviour ? `${Math.round(share * 100)}% of ${pt!.id} ($${pt!.usd.toFixed(3)} a run)` : '',
  ]
    .filter(Boolean)
    .join(' + ')
  return {
    perRunUsd,
    perRunTokens: Math.round(
      cutTokens * callsAfter + (pt && pt.usd ? (behaviour / pt.usd) * pt.tokens * callsAfter : 0),
    ),
    monthlyUsd: perRunUsd * p.perMonth.runs,
    basis: behaviour ? 'estimated' : 'measured',
    how: how || 'nothing measurable',
  }
}

/** Biggest expected saving first, each weighed by how sure it is. */
export const rank = <T extends { saving: Saving; confidence: number }>(xs: T[]) =>
  [...xs].sort((a, b) => b.saving.monthlyUsd * b.confidence - a.saving.monthlyUsd * a.confidence)

/** What an analysis may spend: about 1% of what the skill costs a month, between $0.5 and $5. */
export const budgetFor = (monthlyUsd: number) => Math.round(Math.min(5, Math.max(0.5, monthlyUsd * 0.01)) * 100) / 100

// --- did a change pay off ----------------------------------------------------------------------------------------

export type RunSample = { at: string; to: string; costUsd: number; turns?: number }
export type Side = { runs: number; usd: number; turns: number; finished: number }
export type Effect = {
  version: number
  from: string // where the version came from (approved, upstream…)
  at: string
  before: Side
  after: Side
  costPct: number // the change in cost a run, in percent
  finishedPts: number // the change in finished rate, in points
  verdict: 'early' | 'better' | 'same' | 'worse'
  text: string
  revert?: boolean // worse, and a change approved here made it: offer the revert
}
const sideOf = (rs: RunSample[]): Side => {
  const judged = rs.filter((r) => r.to !== 'cancelled')
  return {
    runs: rs.length,
    usd: mean(rs.map((r) => r.costUsd)),
    turns: mean(rs.map((r) => r.turns ?? 0)),
    finished: judged.length ? judged.filter((r) => r.to === 'done').length / judged.length : 1,
  }
}
const se = (xs: number[]) => {
  const m = mean(xs)
  return xs.length > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1) / xs.length) : Infinity
}

/** Runs on a version against the runs on the one before it: cost a run and finished rate, and whether it held. */
export function compareRuns(
  before: RunSample[],
  after: RunSample[],
  v: { n: number; from: string; at: string },
): Effect {
  const b = sideOf(before),
    a = sideOf(after)
  const costPct = b.usd ? ((a.usd - b.usd) / b.usd) * 100 : 0
  const finishedPts = (a.finished - b.finished) * 100
  const t =
    Math.abs(a.usd - b.usd) / Math.sqrt(se(before.map((r) => r.costUsd)) ** 2 + se(after.map((r) => r.costUsd)) ** 2)
  const early = before.length < 5 || after.length < 5
  const verdict: Effect['verdict'] = early
    ? 'early'
    : finishedPts <= -10 || (costPct >= 10 && t >= 2)
      ? 'worse'
      : costPct <= -10 && t >= 2
        ? 'better'
        : 'same'
  const fin =
    Math.abs(finishedPts) < 5
      ? 'finished rate unchanged'
      : `finished rate ${finishedPts > 0 ? 'up' : 'down'} ${Math.abs(Math.round(finishedPts))} points`
  const text = early
    ? `Too early: ${after.length} run${after.length === 1 ? '' : 's'} since v${v.n} (5 needed on each side).`
    : `${verdict === 'same' ? `No clear change in cost (${costPct >= 0 ? '+' : ''}${Math.round(costPct)}%)` : `${costPct < 0 ? 'Saved' : 'Costs'} ${Math.abs(Math.round(costPct))}% ${costPct < 0 ? '' : 'more '}a run`} over ${after.length} runs since v${v.n}; ${fin}.`
  return {
    version: v.n,
    from: v.from,
    at: v.at,
    before: b,
    after: a,
    costPct,
    finishedPts,
    verdict,
    text,
    ...(verdict === 'worse' && v.from === 'approved' && { revert: true }),
  }
}

/** Each version against the one before it, from the runs that used the skill (at most 60 runs a side, nearest first). */
export function effectsOf(versions: { n: number; at: string; from: string }[], list: RunSample[]): Effect[] {
  const out: Effect[] = []
  const ms = (at: string) => Date.parse(at)
  const runs = [...list].sort((a, b) => ms(a.at) - ms(b.at))
  versions.forEach((v, i) => {
    if (!i) return
    const prev = versions[i - 1],
      next = versions[i + 1]
    const before = runs.filter((r) => ms(r.at) >= ms(prev.at) && ms(r.at) < ms(v.at)).slice(-60)
    const after = runs.filter((r) => ms(r.at) >= ms(v.at) && (!next || ms(r.at) < ms(next.at))).slice(0, 60)
    if (!before.length && !after.length) return
    out.push(compareRuns(before, after, v))
  })
  return out
}
