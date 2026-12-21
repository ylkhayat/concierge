// The Agents view as one connected graph, pure (graph.test.ts): the machines and their worktrees on the left, the agent in
// each worktree beside it, and everything that agent started fanning out to the right. In: the rows (agentRows.ts), the
// worktrees, the machines and the pane's size. Out: every node with its box, every wire with its path, and the density
// that makes all of it fit, so the page never scrolls. Order is stable (machine name, slot number, start time): a
// refetch with the same topology gives the same boxes, to the pixel.
import { heldBy, type AgentRow, type Held, type Host, type Run, type Watch } from './agentRows.ts'

/** What a run started, as /running gives it (newer servers): its background tasks, a helper's own under it (parent = its task). */
export type Kid = {
  id: string
  kind: 'shell' | 'agent' | 'detached'
  cmd: string
  at: string
  endedAt?: string
  parent?: string
  task?: string
}
export type Density = 'comfortable' | 'compact' | 'dots'
export type KidKind = 'agent' | 'shell' | 'detached' | 'job' | 'watch' | 'more'
export type KidNode = {
  kind: KidKind
  label: string
  live: boolean
  failed?: boolean
  ended?: boolean
  run: string
  task?: Kid
  watch?: Watch
  more?: number
  depth: number
}
export type MachineInfo = { name: string; up: boolean; here: boolean; jobs: boolean; inUse: number; total: number }
export type NodeKind = 'machine' | 'slot' | 'free' | 'agent' | 'side' | 'kid' | 'queue' | 'nowt' | 'finished'
export type GNode = {
  id: string
  kind: NodeKind
  x: number
  y: number
  w: number
  h: number
  col: number // 0: machines and worktrees, 1: agents, 2+: what they started, by depth
  machine?: MachineInfo
  slot?: Held
  heat?: number // a worktree: how recently it was used, 0.2 (long ago) to 1 (held)
  row?: AgentRow
  kid?: KidNode
  count?: number
  rows?: AgentRow[] // "N free", "+N finished"
  text: string // what the filter matches
}
export type EdgeKind = 'hold' | 'kid' | 'side' | 'queue' | 'contain'
export type GEdge = {
  id: string
  from: string
  to: string
  kind: EdgeKind
  d: string
  live: boolean
  fail: boolean
  quiet: boolean
}
export type Graph = {
  nodes: GNode[]
  edges: GEdge[]
  density: Density
  strip: boolean
  w: number
  h: number
  used: number
  byId: Map<string, GNode>
  agentsX: number
  /** the graph's own left offset: it is centred in a pane wider than it needs */
  ox: number
  agentsW: number
  bottom: number
  /** the height of a machine's heading (its name and how many of its worktrees are in use) */
  headH: number
  /** nothing at work: the machines are cards side by side and the empty state stands above them, here */
  idle?: boolean
  empty?: { x: number; y: number; w: number; h: number }
}

type Spec = {
  agentH: number
  sideH: number
  kidH: number
  slotH: number
  headH: number
  gap: number
  kidGap: number
  mW: [number, number]
  aW: [number, number]
  kW: [number, number]
  g1: number
  g2: number
  g3: number
  pad: number
  mGap: number
  indent: number
  inner: number
  maxKids: number
}
export const SPEC: Record<Density, Spec> = {
  comfortable: {
    agentH: 46,
    sideH: 42,
    kidH: 24,
    slotH: 28,
    headH: 40,
    gap: 8,
    kidGap: 4,
    mW: [168, 260],
    aW: [240, 520],
    kW: [160, 320],
    g1: 52,
    g2: 40,
    g3: 28,
    pad: 16,
    mGap: 12,
    indent: 20,
    inner: 8,
    maxKids: 6,
  },
  compact: {
    agentH: 30,
    sideH: 26,
    kidH: 24,
    slotH: 24,
    headH: 36,
    gap: 6,
    kidGap: 4,
    mW: [136, 240],
    aW: [180, 420],
    kW: [120, 260],
    g1: 36,
    g2: 28,
    g3: 20,
    pad: 12,
    mGap: 10,
    indent: 16,
    inner: 8,
    maxKids: 5,
  },
  dots: {
    agentH: 22,
    sideH: 20,
    kidH: 20,
    slotH: 20,
    headH: 28,
    gap: 4,
    kidGap: 3,
    mW: [124, 200],
    aW: [84, 300],
    kW: [22, 180],
    g1: 32,
    g2: 24,
    g3: 16,
    pad: 12,
    mGap: 6,
    indent: 10,
    inner: 6,
    maxKids: 4,
  },
}
/** Under this width (the view's own box, by default the canvas's) the machines are a strip along the top and the graph is agents → what they started. */
export const STRIP_UNDER = 760
/** Nothing at work: each machine a card, side by side, under the empty state (its height: Empty with an icon and one action). */
export const IDLE = {
  cardW: [208, 264] as [number, number],
  headH: 40,
  slotH: 28,
  inner: 8,
  gap: 16,
  pad: 16,
  empty: 148,
  slots: 6,
}
export const KID_FADE_MS = 60_000 // an ended command stays, dimmed, this long

const repoName = (x: Held) => x.repo.split('/').pop() ?? x.repo
export const slotName = (x: Held) =>
  `${x.adhoc ? (x.path.split('/').pop() ?? x.path) : `pool ${x.slot}`} · ${repoName(x)}`
/** A command as a short label: no nohup, no redirections, no trailing &. */
export const shortCmd = (cmd: string) =>
  cmd
    .replace(/^\s*(nohup|setsid)\s+/, '')
    .replace(/\s*(\d?>>?|&>)\s*\S+/g, '')
    .replace(/\s*2>&1/g, '')
    .replace(/\s*&\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()

/** What a run started, as a tree: its background tasks (a helper's own under it), its jobs and its watches. Ended ones stay
 *  a minute; a server without `kids` gives its counts instead (helpers, commands). */
export type KidTree = KidNode & { id: string; kids: KidTree[] }
export function kidsOf(run: Run & { kids?: Kid[] }, now: number): KidTree[] {
  const fresh = (k: Kid) => !k.endedAt || now - Date.parse(k.endedAt) < KID_FADE_MS
  const out: KidTree[] = []
  if (run.kids) {
    const all = run.kids.filter(fresh).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)),
      tasks = new Set(all.map((k) => k.task).filter(Boolean))
    const node = (k: Kid, depth: number, seen: Set<string>): KidTree => {
      seen.add(k.id)
      const kids =
        k.task && depth < 4
          ? all.filter((c) => c.parent === k.task && !seen.has(c.id)).map((c) => node(c, depth + 1, seen))
          : []
      return {
        id: `${run.key}|${k.id}`,
        kind: k.kind,
        label: k.kind === 'agent' ? k.cmd.replace(/\s+/g, ' ').trim() : shortCmd(k.cmd),
        live: !k.endedAt,
        ended: !!k.endedAt,
        run: run.key,
        task: k,
        depth,
        kids,
      }
    }
    const seen = new Set<string>()
    for (const k of all.filter((x) => !x.parent || !tasks.has(x.parent))) out.push(node(k, 0, seen))
  } else {
    for (let i = 0; i < (run.helpers ?? 0); i++)
      out.push({
        id: `${run.key}|helper${i}`,
        kind: 'agent',
        label: 'helper',
        live: true,
        run: run.key,
        depth: 0,
        kids: [],
      })
    const cmds = Math.max(0, run.tasks - (run.helpers ?? 0))
    if (cmds)
      out.push({
        id: `${run.key}|cmds`,
        kind: 'shell',
        label: `${cmds} command${cmds === 1 ? '' : 's'}`,
        live: true,
        run: run.key,
        depth: 0,
        kids: [],
      })
  }
  for (const w of run.watches ?? []) {
    const id = `${run.key}|w:${w.id ?? `${w.check}:${w.then}`}`
    out.push(
      w.run
        ? {
            id,
            kind: 'job',
            label: shortCmd(w.run),
            live: !w.error && Date.parse(w.until) > now,
            failed: !!w.error,
            run: run.key,
            watch: w,
            depth: 0,
            kids: [],
          }
        : {
            id,
            kind: 'watch',
            label: `then ${w.then}`,
            live: Date.parse(w.until) > now,
            run: run.key,
            watch: w,
            depth: 0,
            kids: [],
          },
    )
  }
  return out
}

/** A command that left the data (stopped, or no longer listed) stays a minute, ended, where it was. `prev`: each run's
 *  kids as drawn last time. Returns the runs with them, and what to pass as `prev` next time. */
export function holdKids<T extends Run & { kids?: Kid[] }>(
  runs: T[],
  prev: Map<string, Kid[]>,
  now: number,
): { runs: T[]; kept: Map<string, Kid[]> } {
  const kept = new Map<string, Kid[]>()
  const out = runs.map((r) => {
    if (!r.kids) return r
    const here = new Set(r.kids.map((k) => k.id))
    const gone = (prev.get(r.key) ?? [])
      .filter((k) => !here.has(k.id))
      .map((k) => (k.endedAt ? k : { ...k, endedAt: new Date(now).toISOString() }))
      .filter((k) => now - Date.parse(k.endedAt!) < KID_FADE_MS)
    const kids = [...r.kids, ...gone]
    kept.set(r.key, kids)
    return gone.length ? { ...r, kids } : r
  })
  return { runs: out, kept }
}

/** At most `max` of a level, the rest as one "+N" (live ones first, then by start). */
function capped(list: KidTree[], max: number, key: string): KidTree[] {
  const kept = list.map((k) => ({ ...k, kids: capped(k.kids, max, k.id) }))
  if (kept.length <= max) return kept
  const shown = kept.slice(0, max - 1)
  return [
    ...shown,
    {
      id: `${key}|more`,
      kind: 'more',
      label: `+${kept.length - shown.length}`,
      live: false,
      run: kept[0].run,
      more: kept.length - shown.length,
      depth: kept[0].depth,
      kids: [],
    },
  ]
}
const depthOf = (list: KidTree[]): number => list.reduce((m, k) => Math.max(m, 1 + depthOf(k.kids)), 0)

// a wire from a right edge to a left edge, along a trunk at `tx`, with rounded elbows; always the same commands, so a
// path that changes glides (CSS `d` transitions between paths of one shape)
const R = 8
const r1 = (n: number) => Math.round(n * 10) / 10
export function wire(x1: number, y1: number, x2: number, y2: number, tx: number): string {
  const dy = y2 - y1,
    s = Math.sign(dy) || 1,
    r = Math.min(R, Math.abs(dy) / 2, Math.abs(tx - x1), Math.abs(x2 - tx))
  return `M ${r1(x1)} ${r1(y1)} H ${r1(tx - r)} Q ${r1(tx)} ${r1(y1)} ${r1(tx)} ${r1(y1 + s * r)} V ${r1(y2 - s * r)} Q ${r1(tx)} ${r1(y2)} ${r1(tx + r)} ${r1(y2)} H ${r1(x2)}`
}
/** Down from a parent's foot, then right into a side quest. */
export function drop(x1: number, y1: number, x2: number, y2: number): string {
  const r = Math.min(R, Math.abs(y2 - y1) / 2, Math.abs(x2 - x1))
  return `M ${r1(x1)} ${r1(y1)} V ${r1(y2 - r)} Q ${r1(x1)} ${r1(y2)} ${r1(x1 + r)} ${r1(y2)} H ${r1(x2)}`
}

export type Input = {
  rows: AgentRow[]
  slots: Held[]
  hosts: Host[]
  jobsOn?: string
  now: number
  w: number
  h: number
  force?: Density
  strip?: boolean
}
type Plan = { density: Density; collapseFinished: boolean; collapseFree: boolean }
const PLANS: Plan[] = [
  { density: 'comfortable', collapseFinished: false, collapseFree: false },
  { density: 'comfortable', collapseFinished: true, collapseFree: false },
  { density: 'comfortable', collapseFinished: true, collapseFree: true },
  { density: 'compact', collapseFinished: true, collapseFree: true },
  { density: 'dots', collapseFinished: true, collapseFree: true },
]

/** The graph for the pane: the first plan (densest last) whose boxes all fit the size. */
export function layout(input: Input): Graph {
  const strip = input.strip ?? input.w < STRIP_UNDER
  const plans = input.force ? PLANS.filter((p) => p.density === input.force) : PLANS
  let g: Graph | undefined
  for (const p of plans) {
    g = place(input, p, strip, SPEC[p.density].maxKids)
    if (g.used <= input.h && fitsWide(g, input.w)) return g
  }
  // the densest still too tall: fewer of what each agent started (one, then "+N")
  for (const max of [3, 2]) {
    g = place(input, plans.at(-1)!, strip, max)
    if (g.used <= input.h) return g
  }
  return g!
}
const fitsWide = (g: Graph, w: number) => g.nodes.every((n) => n.x + n.w <= w + 0.5)

/** The machines, a block each: the hosts and every machine a worktree names, by name. */
export function machineList(slots: Held[], hosts: Host[], jobsOn: string | undefined): MachineInfo[] {
  const names = [...new Set([...hosts.map((h) => h.name), ...slots.map((x) => x.machine)])].sort((a, b) =>
    a.localeCompare(b),
  )
  return names.map((name) => {
    const host = hosts.find((h) => h.name === name),
      mine = slots.filter((x) => x.machine === name)
    return {
      name,
      up: host ? host.up : true,
      here: !!host?.here,
      jobs: jobsOn === name,
      inUse: mine.filter((x) => x.busy).length,
      total: mine.length,
    }
  })
}
const slotOrder = (a: Held, b: Held) =>
  Number(!!a.adhoc) - Number(!!b.adhoc) ||
  a.repo.localeCompare(b.repo) ||
  a.slot - b.slot ||
  a.path.localeCompare(b.path)
const runOrder = (a: AgentRow, b: AgentRow) =>
  (a.run.since ?? '9').localeCompare(b.run.since ?? '9') || a.key.localeCompare(b.key)
const heatOf = (x: Held, now: number) =>
  x.busy
    ? 1
    : !x.since
      ? 0.2
      : Math.max(0.2, (Math.round((1 - (now - Date.parse(x.since)) / (8 * 3600_000)) * 5) / 5) * 0.8)

function place(input: Input, plan: Plan, strip: boolean, maxKids: number): Graph {
  const S = SPEC[plan.density],
    { now, slots } = input
  const nodes: GNode[] = [],
    edges: GEdge[] = []
  const rows = [...input.rows].sort(runOrder)
  const keys = new Set(rows.map((r) => r.key))
  // where each run sits: its worktree (held now, or held when it left the data), else a band under the machines
  const slotOf = new Map<string, Held>()
  const taken = new Set<string>()
  for (const r of rows) {
    const s =
      heldBy(r.run, slots) ?? (r.vanishedAt && r.slotPath ? slots.find((x) => x.path === r.slotPath) : undefined)
    if (s && !taken.has(s.path)) {
      slotOf.set(r.key, s)
      taken.add(s.path)
    }
  }
  const sides = new Map<string, AgentRow[]>()
  const rootOf = (r: AgentRow, n = 0): string =>
    r.parent && keys.has(r.parent) && r.parent !== r.key && n < 5
      ? rootOf(
          rows.find((x) => x.key === r.parent)!,
          n + 1,
        )
      : r.key
  for (const r of rows) {
    const root = rootOf(r)
    if (root !== r.key) sides.set(root, [...(sides.get(root) ?? []), r])
  }
  const tops = rows.filter((r) => rootOf(r) === r.key)
  const finished = (r: AgentRow) => !!r.vanishedAt || r.mark === 'finished'
  const placedAt = new Map<string, Held>() // a top agent placed on its worktree's band
  for (const r of tops) {
    const s = slotOf.get(r.key)
    if (s) placedAt.set(s.path, s)
  }
  const holderOf = new Map<string, AgentRow>()
  for (const r of tops) {
    const s = slotOf.get(r.key)
    if (s) holderOf.set(s.path, r)
  }
  const queued = tops.filter((r) => !slotOf.has(r.key) && r.mark === 'queued' && !r.vanishedAt)
  const loose = tops.filter((r) => !slotOf.has(r.key) && !queued.includes(r) && !finished(r))
  const done = tops.filter((r) => !slotOf.has(r.key) && finished(r))

  const machines = machineList(slots, input.hosts, input.jobsOn)
  if (rows.every(finished)) return placeIdle(input, machines)

  const trees = new Map<string, KidTree[]>()
  for (const r of rows) trees.set(r.key, capped(kidsOf(r.run, now), maxKids, r.key))
  const depth = Math.min(
    3,
    rows.reduce((m, r) => Math.max(m, depthOf(trees.get(r.key)!)), 0),
  )

  // the columns' widths: the most each may take, shrunk together down to their least to fit the width
  const machinesW = strip ? 0 : 1
  const want = (t: number) =>
    S.pad * 2 +
    machinesW * (lerp(S.mW, t) + S.g1) +
    lerp(S.aW, t) +
    (depth ? S.g2 + depth * lerp(S.kW, t) + (depth - 1) * S.g3 : 0)
  let t = 1
  if (want(1) > input.w) t = want(0) >= input.w ? 0 : bisect((x) => want(x) <= input.w)
  const mW = lerp(S.mW, t),
    aW = lerp(S.aW, t),
    kW = lerp(S.kW, t)
  const xM = S.pad,
    xA = S.pad + machinesW * (mW + S.g1),
    xK = (d: number) => xA + aW + S.g2 + d * (kW + S.g3)

  // heights, bottom up
  const kidH = (k: KidTree): number => Math.max(S.kidH, listH(k.kids))
  const listH = (l: KidTree[]): number =>
    l.length ? l.reduce((n, k) => n + kidH(k), 0) + (l.length - 1) * S.kidGap : 0
  const blockH = (r: AgentRow): number => {
    let h = Math.max(S.agentH, listH(trees.get(r.key)!))
    for (const s of sides.get(r.key) ?? []) h += S.gap + Math.max(S.sideH, listH(trees.get(s.key)!))
    return h
  }

  const add = (n: GNode) => {
    nodes.push(n)
    return n
  }
  const edge = (from: GNode, to: GNode, kind: EdgeKind, d: string, o: Partial<GEdge> = {}) =>
    edges.push({
      id: `${from.id}>${to.id}`,
      from: from.id,
      to: to.id,
      kind,
      d,
      live: false,
      fail: false,
      quiet: false,
      ...o,
    })
  const liveRow = (r: AgentRow) => !r.vanishedAt && (r.mark === 'working' || r.mark === 'watching' || r.mark === 'job')
  const textOf = (r: AgentRow) => `${r.ref} ${r.title}`.toLowerCase()

  // what an agent started, at its right, fanned along a trunk
  const placeKids = (parent: GNode, list: KidTree[], top: number, d: number) => {
    let y = top
    for (const k of list) {
      const h = kidH(k)
      if (d >= depth) break
      const n = add({
        id: `k:${k.id}`,
        kind: 'kid',
        x: xK(d),
        y,
        w: kW,
        h: S.kidH,
        col: 2 + d,
        kid: k,
        text: `${k.label}`.toLowerCase(),
      })
      const tx = parent.x + parent.w + (d ? S.g3 : S.g2) / 2
      edge(parent, n, 'kid', wire(parent.x + parent.w, parent.y + parent.h / 2, n.x, n.y + n.h / 2, tx), {
        live: k.live,
        fail: !!k.failed,
        quiet: !!k.ended || k.kind === 'more',
      })
      placeKids(n, k.kids, y, d + 1)
      y += h + S.kidGap
    }
  }
  // an agent, its side quests under it, and what each started
  const placeAgent = (r: AgentRow, y: number): GNode => {
    const a = add({ id: `a:${r.key}`, kind: 'agent', x: xA, y, w: aW, h: S.agentH, col: 1, row: r, text: textOf(r) })
    placeKids(a, trees.get(r.key)!, y, 0)
    let sy = y + Math.max(S.agentH, listH(trees.get(r.key)!))
    for (const s of sides.get(r.key) ?? []) {
      sy += S.gap
      const n = add({
        id: `a:${s.key}`,
        kind: 'side',
        x: xA + S.indent,
        y: sy,
        w: aW - S.indent,
        h: S.sideH,
        col: 1,
        row: s,
        text: textOf(s),
      })
      edge(a, n, 'side', drop(xA + S.indent / 2, y + S.agentH, n.x, n.y + n.h / 2), {
        live: liveRow(s),
        fail: s.mark === 'failed',
      })
      placeKids(n, trees.get(s.key)!, sy, 0)
      sy += Math.max(S.sideH, listH(trees.get(s.key)!))
    }
    return a
  }

  const slotNodes = new Map<string, GNode>()
  let y = S.pad
  if (strip) {
    // a strip along the top: each machine's name, then its worktrees as small squares in a row
    const sq = 12,
      rowH = 28
    for (const m of machines) {
      const mn = add({
        id: `m:${m.name}`,
        kind: 'machine',
        x: S.pad,
        y,
        w: input.w - S.pad * 2,
        h: rowH,
        col: 0,
        machine: m,
        text: m.name.toLowerCase(),
      })
      const mine = slots.filter((x) => x.machine === m.name).sort(slotOrder)
      const room = Math.max(0, Math.floor((mn.w * 0.45) / (sq + 4)))
      mine.slice(0, room).forEach((x, i) => {
        const n = add({
          id: `s:${x.path}`,
          kind: 'slot',
          x: mn.x + mn.w - 10 - (mine.slice(0, room).length - i) * (sq + 4) + 4,
          y: y + (rowH - sq) / 2,
          w: sq,
          h: sq,
          col: 0,
          slot: x,
          heat: heatOf(x, now),
          text: `${slotName(x)} ${m.name}`.toLowerCase(),
        })
        slotNodes.set(x.path, n)
        edge(mn, n, 'contain', '')
      })
      y += rowH + 4
    }
    y += S.gap * 2
    for (const r of [
      ...tops.filter((x) => slotOf.has(x.key)).sort((a, b) => order(a, b, slotOf, machines)),
      ...queued,
      ...loose,
      ...(plan.collapseFinished ? [] : done),
    ]) {
      const a = placeAgent(r, y)
      const s = slotOf.get(r.key)
      if (s && slotNodes.has(s.path)) edge(slotNodes.get(s.path)!, a, 'contain', '')
      y += blockH(r) + S.gap
    }
    if (plan.collapseFinished && done.length) {
      add({
        id: 'finished',
        kind: 'finished',
        x: xA,
        y,
        w: Math.min(aW, 180),
        h: S.slotH,
        col: 1,
        count: done.length,
        rows: done,
        text: `${done.length} finished`,
      })
      y += S.slotH + S.gap
    }
    y -= S.gap
  } else {
    for (const m of machines) {
      const mn = add({
        id: `m:${m.name}`,
        kind: 'machine',
        x: xM,
        y,
        w: mW,
        h: 0,
        col: 0,
        machine: m,
        text: m.name.toLowerCase(),
      })
      y += S.headH
      const mine = slots.filter((x) => x.machine === m.name).sort(slotOrder)
      const free = mine.filter((x) => !x.busy && !placedAt.has(x.path) && !holderOfAny(x, rows, slotOf))
      const fold = plan.collapseFree && free.length > 1
      let folded = false,
        last = 0
      for (const x of mine) {
        if (fold && free.includes(x)) {
          if (folded) continue
          folded = true
          const n = add({
            id: `free:${m.name}`,
            kind: 'free',
            x: xM + S.inner,
            y,
            w: mW - S.inner * 2,
            h: S.slotH,
            col: 0,
            count: free.length,
            machine: m,
            text: `${free.length} free`.toLowerCase(),
          })
          edge(mn, n, 'contain', '')
          y += S.slotH + (last = S.kidGap)
          continue
        }
        const holder = holderOf.get(x.path)
        const bandH = holder ? Math.max(S.slotH, blockH(holder)) : S.slotH
        const sy = holder ? y + Math.max(0, (S.agentH - S.slotH) / 2) : y
        const ay = holder ? y + Math.max(0, (S.slotH - S.agentH) / 2) : y
        const n = add({
          id: `s:${x.path}`,
          kind: 'slot',
          x: xM + S.inner,
          y: sy,
          w: mW - S.inner * 2,
          h: S.slotH,
          col: 0,
          slot: x,
          heat: heatOf(x, now),
          text: `${slotName(x)} ${m.name}`.toLowerCase(),
        })
        slotNodes.set(x.path, n)
        edge(mn, n, 'contain', '')
        if (holder) {
          const a = placeAgent(holder, ay)
          edge(n, a, 'hold', wire(n.x + n.w, n.y + n.h / 2, a.x, a.y + a.h / 2, xM + mW + S.g1 / 2), {
            live: liveRow(holder),
            fail: holder.mark === 'failed',
            quiet: !!holder.vanishedAt,
          })
        }
        y += bandH + (last = holder ? S.gap : S.kidGap)
      }
      mn.h = y - last - mn.y + (mine.length ? S.inner : 2)
      y = mn.y + mn.h + S.mGap
    }
    // a band of its own, under the machines: a stub on the left, its agents beside it
    const band = (id: 'queue' | 'nowt', label: string, list: AgentRow[], tail?: (stub: GNode, y: number) => number) => {
      if (!list.length && !tail) return
      const stub = add({
        id,
        kind: id,
        x: xM,
        y,
        w: mW,
        h: S.slotH,
        col: 0,
        count: list.length,
        text: label.toLowerCase(),
      })
      let by = y
      for (const r of list) {
        const a = placeAgent(r, by)
        edge(stub, a, 'queue', wire(stub.x + stub.w, stub.y + stub.h / 2, a.x, a.y + a.h / 2, xM + mW + S.g1 / 2), {
          quiet: true,
          fail: r.mark === 'failed',
          live: liveRow(r),
        })
        by += blockH(r) + S.gap
      }
      if (tail) by = tail(stub, by)
      y = Math.max(by - S.gap, y + S.slotH) + S.mGap
    }
    if (queued.length) band('queue', 'Queue', queued)
    if (loose.length || done.length)
      band(
        'nowt',
        'No worktree',
        loose,
        done.length
          ? (stub, by) => {
              if (!plan.collapseFinished) {
                for (const r of done) {
                  const a = placeAgent(r, by)
                  edge(
                    stub,
                    a,
                    'queue',
                    wire(stub.x + stub.w, stub.y + stub.h / 2, a.x, a.y + a.h / 2, xM + mW + S.g1 / 2),
                    { quiet: true },
                  )
                  by += blockH(r) + S.gap
                }
                return by
              }
              const f = add({
                id: 'finished',
                kind: 'finished',
                x: xA,
                y: by,
                w: Math.min(aW, 180),
                h: S.slotH,
                col: 1,
                count: done.length,
                rows: done,
                text: `${done.length} finished`,
              })
              edge(
                stub,
                f,
                'queue',
                wire(stub.x + stub.w, stub.y + stub.h / 2, f.x, f.y + f.h / 2, xM + mW + S.g1 / 2),
                { quiet: true },
              )
              return by + S.slotH + S.gap
            }
          : undefined,
      )
    if (y > S.pad) y -= S.mGap
  }
  // a side quest's own worktree, wherever its agent is drawn; a job's worktree to its run
  for (const r of rows) {
    const a = nodes.find((n) => n.id === `a:${r.key}`)
    if (!a) continue
    for (const x of slots.filter((s) => s.run === r.key || slotOf.get(r.key)?.path === s.path)) {
      const sn = slotNodes.get(x.path)
      if (!sn || edges.some((e) => e.from === sn.id && e.to === a.id)) continue
      if (strip) {
        edge(sn, a, 'contain', '')
        continue
      }
      edge(sn, a, 'hold', wire(sn.x + sn.w, sn.y + sn.h / 2, a.x, a.y + a.h / 2, xM + mW + S.g1 * 0.3), {
        live: liveRow(r),
        fail: r.mark === 'failed',
        quiet: true,
      })
    }
  }
  const used = Math.max(y, ...nodes.map((n) => n.y + n.h)) + S.pad
  // what is narrower than its pane is centred in it (the graph never hugs the left edge of a wide screen)
  const right = Math.max(0, ...nodes.map((n) => n.x + n.w)) + S.pad
  const ox = Math.max(0, Math.floor((input.w - right) / 2))
  return {
    ox,
    nodes,
    edges,
    density: plan.density,
    strip,
    w: input.w,
    h: input.h,
    used,
    byId: new Map(nodes.map((n) => [n.id, n])),
    agentsX: xA,
    agentsW: aW,
    bottom: used - S.pad,
    headH: S.headH,
  }
}

/** Nothing at work: the machines as cards in rows (as many to a row as the width holds, the last row centred), the empty
 *  state above them, the whole block a little above the middle of the pane. A machine shows its first worktrees and "+N". */
function placeIdle(input: Input, machines: MachineInfo[]): Graph {
  const { w, h, now, slots } = input,
    I = IDLE,
    P = I.pad
  const avail = Math.max(0, w - P * 2)
  const cols = Math.max(1, Math.min(machines.length || 1, Math.floor((avail + I.gap) / (I.cardW[0] + I.gap))))
  const cardW = Math.max(120, Math.min(I.cardW[1], Math.floor((avail - (cols - 1) * I.gap) / cols)))
  const gridW = cols * cardW + (cols - 1) * I.gap
  const mineOf = (m: MachineInfo) => slots.filter((x) => x.machine === m.name).sort(slotOrder)
  const shownOf = (n: number) => (n > I.slots ? I.slots : n) // over the cap: the first ones and "+N" in the last row
  const cardH = (m: MachineInfo) => {
    const n = shownOf(mineOf(m).length)
    return I.headH + n * I.slotH + (n ? I.inner : 0)
  }
  const lines: MachineInfo[][] = []
  for (let i = 0; i < machines.length; i += cols) lines.push(machines.slice(i, i + cols))
  const lineH = lines.map((l) => Math.max(...l.map(cardH)))
  const gridH = lineH.reduce((a, b) => a + b, 0) + Math.max(0, lines.length - 1) * I.gap
  const block = I.empty + (machines.length ? I.gap + gridH : 0)
  const top = Math.max(P, Math.floor((h - block) * 0.4))
  const nodes: GNode[] = [],
    edges: GEdge[] = []
  let y = top + I.empty + I.gap
  lines.forEach((line, li) => {
    const shift = ((cols - line.length) * (cardW + I.gap)) / 2
    line.forEach((m, ci) => {
      const x = P + shift + ci * (cardW + I.gap)
      const mn: GNode = {
        id: `m:${m.name}`,
        kind: 'machine',
        x,
        y,
        w: cardW,
        h: cardH(m),
        col: 0,
        machine: m,
        text: m.name.toLowerCase(),
      }
      nodes.push(mn)
      const mine = mineOf(m),
        cut = mine.length > I.slots
      mine.slice(0, cut ? I.slots - 1 : I.slots).forEach((x2, k) => {
        const n: GNode = {
          id: `s:${x2.path}`,
          kind: 'slot',
          x: x + I.inner,
          y: y + I.headH + k * I.slotH,
          w: cardW - I.inner * 2,
          h: I.slotH,
          col: 0,
          slot: x2,
          heat: heatOf(x2, now),
          text: `${slotName(x2)} ${m.name}`.toLowerCase(),
        }
        nodes.push(n)
        edges.push({
          id: `${mn.id}>${n.id}`,
          from: mn.id,
          to: n.id,
          kind: 'contain',
          d: '',
          live: false,
          fail: false,
          quiet: false,
        })
      })
      if (cut) {
        const n: GNode = {
          id: `free:${m.name}`,
          kind: 'free',
          x: x + I.inner,
          y: y + I.headH + (I.slots - 1) * I.slotH,
          w: cardW - I.inner * 2,
          h: I.slotH,
          col: 0,
          count: mine.length - (I.slots - 1),
          machine: m,
          text: `${mine.length - (I.slots - 1)} more`,
        }
        nodes.push(n)
        edges.push({
          id: `${mn.id}>${n.id}`,
          from: mn.id,
          to: n.id,
          kind: 'contain',
          d: '',
          live: false,
          fail: false,
          quiet: false,
        })
      }
    })
    y += lineH[li] + I.gap
  })
  const used = top + block + P
  const right = P + gridW + P
  const ox = Math.max(0, Math.floor((w - right) / 2))
  return {
    ox,
    nodes,
    edges,
    density: 'comfortable',
    strip: false,
    w,
    h,
    used,
    byId: new Map(nodes.map((n) => [n.id, n])),
    agentsX: P,
    agentsW: gridW,
    bottom: used - P,
    headH: I.headH,
    idle: true,
    empty: { x: P, y: top, w: gridW, h: I.empty },
  }
}
const holderOfAny = (x: Held, rows: AgentRow[], slotOf: Map<string, Held>) =>
  rows.some((r) => slotOf.get(r.key)?.path === x.path)
const order = (a: AgentRow, b: AgentRow, slotOf: Map<string, Held>, ms: MachineInfo[]) => {
  const sa = slotOf.get(a.key)!,
    sb = slotOf.get(b.key)!
  return (
    ms.findIndex((m) => m.name === sa.machine) - ms.findIndex((m) => m.name === sb.machine) ||
    slotOrder(sa, sb) ||
    runOrder(a, b)
  )
}
const lerp = ([lo, hi]: [number, number], t: number) => Math.round(lo + (hi - lo) * t)
function bisect(ok: (t: number) => boolean) {
  let lo = 0,
    hi = 1
  for (let i = 0; i < 12; i++) {
    const m = (lo + hi) / 2
    if (ok(m)) lo = m
    else hi = m
  }
  return lo
}

/** Everything a node is part of: what it hangs from (its agent, worktree, machine) and everything under it, and the
 *  worktrees those hold. Hovering lights these; the rest dims. */
export function lineage(g: Graph, id: string): Set<string> {
  const out = new Set<string>([id])
  const ins = new Map<string, GEdge[]>(),
    outs = new Map<string, GEdge[]>()
  for (const e of g.edges) {
    ins.set(e.to, [...(ins.get(e.to) ?? []), e])
    outs.set(e.from, [...(outs.get(e.from) ?? []), e])
  }
  const up = (n: string) => {
    for (const e of ins.get(n) ?? [])
      if (!out.has(e.from)) {
        out.add(e.from)
        if (g.byId.get(e.from)?.kind !== 'machine') up(e.from)
      }
  }
  const down = (n: string) => {
    for (const e of outs.get(n) ?? [])
      if (!out.has(e.to)) {
        out.add(e.to)
        down(e.to)
      }
  }
  const node = g.byId.get(id)
  up(id)
  if (node?.kind !== 'machine' && node?.kind !== 'queue' && node?.kind !== 'nowt') down(id)
  else
    for (const e of outs.get(id) ?? []) {
      out.add(e.to)
      if (g.byId.get(e.to)?.kind !== 'machine') for (const f of outs.get(e.to) ?? []) out.add(f.to)
    }
  // what hangs under it also lights where it runs
  for (const n of [...out])
    for (const e of ins.get(n) ?? []) {
      const k = g.byId.get(e.from)?.kind
      if ((k === 'slot' || k === 'machine') && !out.has(e.from)) {
        out.add(e.from)
        for (const f of ins.get(e.from) ?? []) out.add(f.from)
      }
    }
  return out
}

export type Dir = 'left' | 'right' | 'up' | 'down'
/** The arrows along the graph: left to what it hangs from (its worktree, its parent), right to the first thing it started,
 *  up and down to the one above or below in its column. From nothing: the first agent. */
export function step(g: Graph, id: string | undefined, dir: Dir): string | undefined {
  const usable = g.nodes
  const first = usable.find((n) => n.kind === 'agent' || n.kind === 'side') ?? usable[0]
  const at = id ? g.byId.get(id) : undefined
  if (!at) return first?.id
  if (dir === 'up' || dir === 'down') {
    const col = usable.filter((n) => n.col === at.col).sort((a, b) => a.y - b.y || a.x - b.x)
    const i = col.findIndex((n) => n.id === at.id)
    return (col[i + (dir === 'down' ? 1 : -1)] ?? at).id
  }
  if (dir === 'left') {
    const e = g.edges.find((x) => x.to === at.id && x.kind !== 'contain') ?? g.edges.find((x) => x.to === at.id)
    return e?.from ?? at.id
  }
  const outs = g.edges
    .filter((x) => x.from === at.id)
    .map((x) => g.byId.get(x.to)!)
    .filter(Boolean)
    .sort((a, b) => a.y - b.y || a.x - b.x)
  return (outs.find((n) => n.kind !== 'side') ?? outs[0] ?? at).id
}
