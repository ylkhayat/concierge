// A plan starts from the code: before any ticket, the planner reads the plan's repository and writes where it stands
// for this brief (what is there, what is missing, what is in the way, each with the files it rests on), then offers
// the ways to go, from the shortest to the one that keeps the most control. You choose one; only then are tickets
// drafted, each from a finding. Pure: the shapes, what Concierge accepts, and the words that go in the PRD. How to read
// a codebase is the skill's (features.ts `ground`); this is only the contract.
import type { Op, Plan, PlanNode } from './planOps.ts'

/**
 * One thing the code says about the brief, and how the plan stands to it: it builds on it as it is (`exists`), it goes
 * another way than the code does today (`changes`: said plainly, never hidden among what is kept), it adds what is not
 * there (`missing`), or it must deal with it first (`blocks`). `text`: the code today. `plan`: what this plan does with
 * it. `files`: what it rests on, paths from the repository's root.
 */
export type Finding = {
  id: string
  kind: 'exists' | 'changes' | 'missing' | 'blocks'
  text: string
  plan?: string
  files: string[]
}
/**
 * A way to go: what it does first, what it costs, and what it leaves open or hard to change later. `lean`: how much of
 * it the planner would do now (0 to 100; the ways are not exclusive). `serves`: what else it prepares for (another plan
 * or product going the same way).
 */
export type Direction = {
  id: string
  title: string
  how: string
  cost: string
  leaves: string
  lean?: number
  serves?: string
}
/** A weight as it was said: a number, "40%", or a part of one (0.4). */
const step = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v.replace('%', '')) : Number(v)
  if (v === undefined || v === null || v === '' || !Number.isFinite(n)) return undefined
  return Math.max(0, Math.min(100, n > 0 && n <= 1 ? n * 100 : n))
}
/**
 * Weights as shares of one whole: whole numbers that add to 100 (the largest takes what rounding leaves). The effort
 * now is one thing, split between the directions. All none: all none.
 */
export function shares(weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + Math.max(0, b), 0)
  if (!sum) return weights.map(() => 0)
  const out = weights.map((w) => Math.round((Math.max(0, w) / sum) * 100))
  const top = out.indexOf(Math.max(...out))
  out[top] += 100 - out.reduce((a, b) => a + b, 0)
  return out
}
export type Ground = {
  sha: string // the commit that was read
  at: string
  findings: Finding[]
  directions: Direction[]
  chosen?: string // the direction you picked (with a mix: the one that weighs the most)
  deps?: Record<string, string> // what it rested on when it was written (deps.ts), to say when one of them moved
  mix?: Record<string, number> // how much of each direction is done now (STEPS), when you chose more than one way
  moved?: string[] // files a finding rests on that changed since that commit (plans.ts reads git)
}
const KINDS = ['exists', 'changes', 'missing', 'blocks'] as const
const text = (v: unknown, max: number) =>
  String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
/** A path inside the repository, as written: no way out of it, no folder alone. */
export const pathOf = (v: unknown): string | undefined => {
  const p = String(v ?? '')
    .trim()
    .replace(/^\.\//, '')
    .replace(/[:#]L?\d+(-L?\d+)?$/, '') // (a line number after it is fine)
  return p && p.length < 300 && !p.startsWith('/') && !p.split('/').includes('..') && !p.endsWith('/') ? p : undefined
}

/**
 * The files a finding names, read generously: under "files" or the name the planner chose, a list or one string, each
 * an entry or `{path}`; and when it gave none that way, the paths it wrote in its sentence that are in the repository.
 */
function filesOf(f: any, has: (path: string) => boolean): string[] {
  const raw = f?.files ?? f?.file ?? f?.paths ?? f?.path ?? f?.evidence ?? f?.refs ?? f?.where ?? f?.sources
  const list = (Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,\s]+/) : raw ? [raw] : []).map(
    (x: any) => (typeof x === 'string' ? x : (x?.path ?? x?.file ?? '')).replace(/^`|`$/g, ''),
  )
  const named = list.map(pathOf).filter((x: string | undefined): x is string => !!x)
  if (named.length) return named
  const inText = [...String(f?.text ?? '').matchAll(/`([^`\s]+)`|((?:[\w.-]+\/)+[\w.-]+\.\w+)/g)]
    .map((m) => pathOf(m[1] ?? m[2]))
    .filter((x): x is string => !!x && has(x))
  return inText
}

/**
 * The planner's assessment as Concierge keeps it. A finding stays only when at least one file it names is in the
 * repository (`has`): a claim about the code with nothing in the code behind it is refused, with why. At least one
 * finding, or there is no assessment; fewer than two directions and the findings are kept while they are asked again
 * (`prev`: what was kept before, for an answer that sends only the one or the other).
 */
export function groundOf(
  raw: { findings?: unknown; directions?: unknown },
  has: (path: string) => boolean,
  sha: string,
  at: string,
  prev?: Ground,
): { ground?: Ground; refused: string[] } {
  const refused: string[] = [],
    findings: Finding[] = [],
    directions: Direction[] = []
  for (const [i, f] of (Array.isArray(raw.findings) ? raw.findings : []).slice(0, 40).entries()) {
    const id = text(f?.id, 12) || `f${i + 1}`,
      said = text(f?.text, 400),
      named = filesOf(f, has)
    const files = [...new Set<string>(named)].filter(has).slice(0, 8)
    if (!said) refused.push(`finding ${id}: it says nothing`)
    else if (!files.length)
      refused.push(
        `finding ${id}: ${named.length ? `${named.slice(0, 3).join(', ')} ${named.length > 1 ? 'are' : 'is'} not in the repository` : `it names no file${f && typeof f === 'object' ? ` (its fields: ${Object.keys(f).join(', ')})` : ''}`}. Give "files": ["path/from/the/root.ts"], the files it rests on (for something missing: where it would go, or what it would sit beside)`,
      )
    else if (findings.some((x) => x.id === id)) refused.push(`finding ${id}: that id is used twice`)
    else {
      const plan = text(f?.plan ?? f?.then, 300)
      findings.push({ id, kind: KINDS.includes(f?.kind) ? f.kind : 'exists', text: said, ...(plan && { plan }), files })
    }
  }
  for (const [i, d] of (Array.isArray(raw.directions) ? raw.directions : []).slice(0, 4).entries()) {
    // (read generously: a planner that names the fields its own way still gave a direction)
    const o = typeof d === 'string' ? { title: d } : (d ?? {})
    const id = text(o.id, 12) || `d${i + 1}`,
      title = text(o.title ?? o.name ?? o.label, 80),
      how = text(o.how ?? o.summary ?? o.description ?? o.what ?? o.text, 400)
    if (!title) refused.push(`direction ${id}: it needs a "title" (and "how": what is built first)`)
    else if (!directions.some((x) => x.id === id))
      directions.push({
        id,
        title,
        how,
        cost: text(o.cost, 200),
        leaves: text(o.leaves ?? o.risk, 300),
        ...(step(o.lean ?? o.weight) !== undefined && { lean: step(o.lean ?? o.weight) }),
        ...(text(o.serves ?? o.prepares, 240) && { serves: text(o.serves ?? o.prepares, 240) }),
      })
  }
  // only directions sent: the findings already kept stay
  const given = Array.isArray(raw.findings) && raw.findings.length > 0
  if (!given && prev) findings.push(...prev.findings)
  if (!findings.length)
    return {
      refused: [...refused, 'ground: no finding rests on a file of the repository, so there is no assessment yet'],
    }
  // the findings are kept whatever the directions: what was read is never thrown away for the ways to go
  if (directions.length < 2) {
    const keep = prev && prev.directions.length >= 2 && !directions.length ? prev.directions : directions
    return {
      ground: { sha, at, findings, directions: keep },
      refused:
        keep.length >= 2
          ? refused
          : [
              ...refused,
              'ground: the findings are kept. Give at least two directions to choose between (the shortest, and one that keeps more control): send op ground again with only "directions", each {"id","title","how","cost","leaves"}',
            ],
    }
  }
  return { ground: { sha, at, findings, directions }, refused }
}

/**
 * The mix you set, as kept: a step for each direction that exists, at least one of them above none. The one that
 * weighs the most is the chosen direction (the first of them on a tie).
 */
export function mixOf(g: Ground, raw: unknown): { mix: Record<string, number>; chosen: string } | undefined {
  const mix: Record<string, number> = {}
  const each = shares(g.directions.map((d) => step((raw as Record<string, unknown> | undefined)?.[d.id]) ?? 0))
  g.directions.forEach((d, i) => (mix[d.id] = each[i]))
  const top = g.directions.reduce((a, d) => (mix[d.id] > mix[a.id] ? d : a), g.directions[0])
  return top && mix[top.id] > 0 ? { mix, chosen: top.id } : undefined
}
/** The mix in words, largest first: `70% "Shortest", 30% "With seams"` (of the effort now). */
export function mixWords(g: Ground): string {
  const each = shares(g.directions.map((d) => g.mix?.[d.id] ?? (d.id === g.chosen ? 100 : 0)))
  return g.directions
    .map((d, i) => ({ d, v: each[i] }))
    .filter((x) => x.v > 0)
    .sort((a, b) => b.v - a.v)
    .map((x) => `${x.v}% "${x.d.title}"`)
    .join(', ')
}

/** Whether the plan had tickets before it was ever assessed: such a plan goes on as it was (nothing is held back). */
export const plannedBefore = (p: Pick<Plan, 'nodes' | 'ground'>) =>
  !p.ground && p.nodes.some((n) => n.kind === 'ticket')

/** Whether a change puts a new ticket on the map. */
export function addsTicket(p: Pick<Plan, 'nodes'>, o: Op): boolean {
  const there = 'id' in o && p.nodes.some((n) => n.id === o.id)
  return (o.op === 'add' && (o.kind ?? 'ticket') === 'ticket' && !there) || (o.op === 'update' && o.kind === 'ticket')
}
/**
 * Why a change the planner drafts does not go in, as the code and your choice stand (none: it may). Only for a plan
 * whose repository can be read here (`readable`), and that had no tickets before: a ticket waits for the assessment,
 * then for the direction, and names the finding it comes from.
 */
export function held(p: Pick<Plan, 'nodes' | 'ground'>, o: Op, readable: boolean): string | undefined {
  if (!readable || plannedBefore(p)) return undefined
  if (!addsTicket(p, o)) return undefined
  const id = (o as { id: string }).id
  if (!p.ground) return `add ${id}: no ticket before the code is read. Write where it stands first (op ground)`
  if (!p.ground.chosen)
    return `add ${id}: no ticket before a direction is chosen (${p.ground.directions.map((d) => d.title).join(' / ')}). Ask which one (op ask) and wait`
  const from = (o as { from?: unknown }).from
  if (typeof from !== 'string' || !p.ground.findings.some((f) => f.id === from))
    return `add ${id}: say which finding it comes from ("from":"${p.ground.findings[0].id}"…), one of ${p.ground.findings.map((f) => f.id).join(', ')}`
  return undefined
}

/** A ticket's link back to the code, as kept on it. */
export const tiesOf = (o: { from?: unknown; touches?: unknown }, g?: Ground): Pick<PlanNode, 'from' | 'touches'> => ({
  ...(typeof o.from === 'string' && g?.findings.some((f) => f.id === o.from) && { from: o.from }),
  ...(Array.isArray(o.touches) && {
    touches: [...new Set(o.touches.map(pathOf).filter((x): x is string => !!x))].slice(0, 12),
  }),
})

const LABEL = {
  changes: 'The plan changes',
  blocks: 'In the way',
  missing: 'The plan adds',
  exists: 'The plan builds on',
} as const
/** The assessment as the PRD's part "Where the code stands". */
export function groundMd(g: Ground): string {
  const by = (k: Finding['kind']) => g.findings.filter((f) => f.kind === k)
  const part = (k: Finding['kind']) =>
    by(k).length
      ? `**${LABEL[k]}**\n${by(k)
          .map((f) => `- ${f.text}${f.plan ? ` → ${f.plan}` : ''} (${f.files.map((x) => `\`${x}\``).join(', ')})`)
          .join('\n')}`
      : ''
  const dirs = g.directions
    .map(
      (d) =>
        `- ${g.mix ? `**${g.mix[d.id] ?? 0}%: ` : d.id === g.chosen ? '**Chosen: ' : '**'}${d.title}**: ${d.how}${d.cost ? ` Cost: ${d.cost}.` : ''}${d.leaves ? ` Leaves: ${d.leaves}` : ''}${d.serves ? ` Prepares for: ${d.serves}` : ''}`,
    )
    .join('\n')
  return [
    `_Read at commit ${g.sha.slice(0, 9)}._`,
    part('changes'),
    part('blocks'),
    part('missing'),
    part('exists'),
    `**Directions**\n${dirs}`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** What the planner is told of it each turn: the findings by id, the directions, and which one was chosen. */
export function groundNote(g: Ground | undefined, readable: boolean, before: boolean): string {
  if (!readable) return ''
  if (before)
    return 'This plan was drafted before its code was read, so nothing is held back. When you are asked to read the code: read the repository for this brief and write where it stands with one op ground (findings and directions). What is drafted stays; say which drafted tickets no finding supports.'
  if (!g)
    return 'The code has not been read for this plan yet. Before any ticket: read the repository for this brief and write where it stands with one op ground. Tickets you add before that are refused.'
  const list = g.findings
    .map((f) => `- ${f.id} (${f.kind}): ${f.text}${f.plan ? ` → plan: ${f.plan}` : ''} [${f.files.join(', ')}]`)
    .join('\n')
  const dirs = g.directions
    .map(
      (d) =>
        `- ${d.id}: ${d.title}${g.mix ? ` (${g.mix[d.id] ?? 0}% OF THE EFFORT NOW)` : d.id === g.chosen ? ' (CHOSEN)' : ''}`,
    )
    .join('\n')
  const moved = g.moved?.length
    ? `\nSince then these files changed: ${g.moved.join(', ')}. Read them again and write op ground again if a finding no longer holds.`
    : ''
  const mixed = g.mix && Object.values(g.mix).filter((v) => v > 0).length > 1
  const next = mixed
    ? `The directions are mixed, as shares of the effort now: ${mixWords(g)}. Draft tickets in that proportion, each with "from" and "touches": the largest share in full or nearly; a smaller one its increments in the order that delivers most first, as far as its share goes; a small one (under a quarter) only the cheapest increment that prepares for it (a seam, a field, a record), so the rest can follow without rework. Nothing for a direction at 0. Say in each ticket's description which direction it serves.`
    : g.chosen
      ? 'Draft tickets for the chosen direction only, each with "from" (its finding) and "touches" (the files it changes or adds).'
      : 'No direction is chosen yet: ask which one (op ask, the directions as options, your recommendation as pick). Tickets wait for the answer.'
  return `Where the code stands (read at ${g.sha.slice(0, 9)}):\n${list}\nDirections:\n${dirs}${moved}\n${next}`
}

/** The lines of the planner's protocol for all this (plans.ts PROTOCOL): the format Concierge reads back, no method. */
export const GROUND_PROTOCOL = [
  '  ground: {"op":"ground","findings":[{"id":"f1","kind":"exists|changes|missing|blocks","text":"the code today, one sentence, names from the code in `backticks`","plan":"what this plan does with it, one sentence","files":["server/x.ts"]}],"directions":[{"id":"d1","title":"Shortest: …","how":"what is built first and on what","cost":"about how much","leaves":"what stays open or hard to change","lean":75,"serves":"what else it prepares for"},{"id":"d2","title":"With seams: …","how":"…","cost":"…","leaves":"…"}]} where the code stands for this brief, the whole of it each time: every finding rests on files that are in the repository (paths from its root), and there are two or three directions, the shortest first. It goes in the PRD.',
  '    kind is how the plan stands to the code: exists = the plan builds on it as it is; changes = the code goes another way today and the plan changes that (a change of direction: say it, never file it under exists); missing = the brief needs it and it is not there; blocks = it must be dealt with before the rest. Something not found is missing, never exists.',
  '    directions are not exclusive: the effort now is one whole, and the person splits it between them. "lean" is your own split: a share in percent for each, adding to 100, weighing what ships this plan against what prepares the other plans and products you were told of; "serves" names those it prepares for.',
  '  tickets, once a direction is chosen: add "from":"f2" (the finding it comes from) and "touches":["server/x.ts"] (the files it changes or adds) to each add.',
].join('\n')
