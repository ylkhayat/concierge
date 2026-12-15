// The desk: your work as units you take one at a time — a stack of PRs (bottom to top), a ticket with its PRs, or a
// single PR — instead of one list sorted by status, where a stack's PRs sit in different groups. Pure, so it is
// tested on its own (desk.test.ts); the list's own rules (what waits on you, a ticket's bucket) come in as `rules`.
import type { PrView, TicketView } from '../server/index.ts'

export type Unit = {
  key: string // stack:<repo>#<bottom>, ticket:<id>, pr:<id>
  kind: 'stack' | 'ticket' | 'pr'
  title: string
  members: PrView[] // the PRs you work through, bottom to top
  ticket?: TicketView
  needs: number // members (and the ticket) waiting on you
  working: number // agents at work on it
  fresh: PrView[] // members no agent has looked at yet: queued on the desk, bottom up
  firstAt: string // since when it waits: its oldest member
}
export type Rules = { waiting: (p: PrView) => boolean; ticketGroup: (t: TicketView) => string }

const busy = (p: PrView) => p.status === 'preparing' || p.status === 'queued' || p.status === 'posting'
const pos = (p: PrView) => (p.stack ? p.stack.findIndex((s) => s.number === p.number) : 0)
const ASKS = ['needs-you', 'tend', 'failed'] // (ExecList's WAITS)

/** Your open work as units, the one to do first first: waiting on you, then agents at work, then not started. */
export function units(prs: PrView[], tickets: TicketView[], rules: Rules): Unit[] {
  const open = prs.filter((p) => !p.closed)
  const byId = new Map(open.map((p) => [p.id, p]))
  const stackOf = (p: PrView) => (p.stack ? `${p.repo}#${p.stack[0].number}` : undefined)
  const claimed = new Set<string>() // PRs a ticket unit holds
  const out: Unit[] = []
  const unit = (key: string, kind: Unit['kind'], title: string, members: PrView[], ticket?: TicketView): Unit => {
    // each after what it is built on (PRs built on the same one are a tree, not a line)
    const at = new Map(treeOf(members).map((x, i) => [`${x.repo}#${x.number}`, i]))
    members = [...members].sort(
      (a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0) || pos(a) - pos(b) || a.number - b.number,
    )
    const tAsks = ticket && ASKS.includes(rules.ticketGroup(ticket)) ? 1 : 0
    return {
      key,
      kind,
      title,
      members,
      ticket,
      needs: members.filter(rules.waiting).length + tAsks,
      working: members.filter(busy).length + (ticket?.busy ? 1 : 0),
      fresh: members.filter((p) => p.flow.next === 'run' && !p.job && !p.missing.length),
      firstAt:
        [...members.map((p) => p.firstSeenAt), ticket?.updatedAt].filter((x): x is string => !!x).sort()[0] ?? '',
    }
  }
  // a ticket and its PRs (whole stacks: a stack belongs with the ticket that holds any of it)
  for (const t of tickets) {
    const mine = t.prs.map((x) => byId.get(`${x.repo}#${x.number}`)).filter((p): p is PrView => !!p)
    const stacks = new Set(mine.map(stackOf).filter(Boolean))
    const members = open.filter((p) => mine.includes(p) || (stackOf(p) && stacks.has(stackOf(p))))
    if (!members.length && !t.busy && !ASKS.includes(rules.ticketGroup(t))) continue
    members.forEach((p) => claimed.add(p.id))
    out.push(unit(`ticket:${t.id}`, 'ticket', `${t.id} ${t.title}`, members, t))
  }
  const stacks = new Map<string, PrView[]>()
  for (const p of open) {
    if (claimed.has(p.id)) continue
    const k = stackOf(p)
    if (k) stacks.set(k, [...(stacks.get(k) ?? []), p])
    else out.push(unit(`pr:${p.id}`, 'pr', p.title, [p]))
  }
  for (const [k, members] of stacks) {
    const bottom = [...members].sort((a, b) => pos(a) - pos(b))[0]
    out.push(unit(`stack:${k}`, 'stack', bottom.stack![0].title, members))
  }
  const rank = (u: Unit) => (u.needs ? 0 : u.working ? 1 : u.fresh.length ? 2 : 3)
  return out.sort((a, b) => rank(a) - rank(b) || a.firstAt.localeCompare(b.firstAt))
}

/** Nothing left to do on it: nothing waits on you, no agent works on it, nothing new to start. */
export const finished = (u: Unit) => !u.needs && !u.working && !u.fresh.length

/** Where to stand in a unit: the lowest PR waiting on you, else the ticket asking, else the lowest one at work. */
export function current(u: Unit, rules: Rules): string {
  const first = (f: (p: PrView) => boolean) => u.members.find(f)?.id
  const tAsks = u.ticket && ASKS.includes(rules.ticketGroup(u.ticket))
  return (
    first(rules.waiting) ??
    (tAsks ? u.ticket!.id : undefined) ??
    first(busy) ??
    (u.ticket?.busy ? u.ticket.id : undefined) ??
    first((p) => u.fresh.includes(p)) ??
    u.members[0]?.id ??
    u.ticket!.id
  )
}

/**
 * The unit an open PR or ticket belongs to. Stacked tickets share PRs, so one PR can sit in several units: the one you
 * opened (`prefer`, its key) wins while it holds the PR, else the first.
 */
export function unitOf(all: Unit[], id: string, prefer?: string) {
  const holds = (u: Unit) => u.ticket?.id === id || u.members.some((p) => p.id === id)
  return all.find((u) => u.key === prefer && holds(u)) ?? all.find(holds)
}

/** A stack as it is now, found from any of its PRs (so a link to it survives restacking). A PR in no stack is a stack of one. */
export type StackItem = { repo: string; number: number; title?: string; depth: number } // depth: how many PRs it sits on
export type StackView = { key: string; all: StackItem[]; members: PrView[]; tickets: TicketView[]; title?: string } // title: for one with no PR yet

/**
 * Every PR of the tree these PRs belong to, bottom first: each PR's line names what is below and above it, and several
 * PRs can be built on the same one, so the lines are joined into the tree and read depth first (a PR, then everything
 * built on it, the oldest branch first). The order to work in: nothing comes before what it is built on.
 */
export function treeOf(prs: PrView[]): StackItem[] {
  type Ref = NonNullable<PrView['stack']>[number]
  const refs = new Map<number, Ref>()
  for (const p of prs)
    for (const r of p.stack ?? [{ repo: p.repo, number: p.number, title: p.title, head: p.head, base: p.base } as Ref])
      if (!refs.has(r.number)) refs.set(r.number, r)
  const byHead = new Map([...refs.values()].map((r) => [r.head, r]))
  const kids = new Map<number | undefined, Ref[]>()
  for (const r of [...refs.values()].sort((a, b) => a.number - b.number)) {
    const below = byHead.get(r.base)?.number
    kids.set(below, [...(kids.get(below) ?? []), r])
  }
  const out: StackItem[] = [],
    seen = new Set<number>()
  const walk = (r: Ref, depth: number) => {
    if (seen.has(r.number)) return
    seen.add(r.number)
    out.push({ repo: r.repo, number: r.number, title: r.title, depth })
    for (const k of kids.get(r.number) ?? []) walk(k, depth + 1)
  }
  for (const r of kids.get(undefined) ?? []) walk(r, 0)
  for (const r of refs.values()) walk(r, 0) // a circle of branches: still listed
  return out
}
export function stackAt(prs: PrView[], tickets: TicketView[], id: string): StackView | undefined {
  // "ticket:<id>": tickets that ship as one stack, found from any of them, with whatever PRs they have so far
  if (id.startsWith('ticket:')) {
    const t = tickets.find((x) => x.id === id.slice('ticket:'.length))
    if (!t) return undefined
    const mine = (t.stack?.ids ?? [t.id])
      .map((i) => tickets.find((x) => x.id === i))
      .filter((x): x is TicketView => !!x)
    const first = mine
      .flatMap((x) => x.prs)
      .map((x) => prs.find((p) => p.repo === x.repo && p.number === x.number && !p.closed))
      .find(Boolean)
    const s = first && stackAt(prs, tickets, first.id)
    const all = [...new Map([...mine, ...(s?.tickets ?? [])].map((x) => [x.id, x])).values()]
    return {
      key: s?.key ?? `stack:ticket:${mine[0].id}`,
      all: s?.all ?? [],
      members: s?.members ?? [],
      tickets: all,
      title: s ? undefined : mine[0].title,
    }
  }
  const p = prs.find((x) => x.id === id)
  if (!p) return undefined
  // the whole tree it sits in: every open PR with the same bottom (PRs built on the same one are one stack, not several)
  const root = (x: PrView) => x.stack?.[0].number ?? x.number
  const all = treeOf(prs.filter((x) => !x.closed && x.repo === p.repo && root(x) === root(p)))
  const members = all
    .map((s) => prs.find((x) => x.repo === s.repo && x.number === s.number && !x.closed))
    .filter((x): x is PrView => !!x)
  const has = new Set(members.map((m) => `${m.repo}#${m.number}`))
  // its tickets, and the ones those ship with (a ticket of the same run-stack that has no PR yet still belongs)
  const direct = tickets.filter((t) => t.prs.some((x) => has.has(`${x.repo}#${x.number}`)))
  const ids = new Set(direct.flatMap((t) => t.stack?.ids ?? [t.id]))
  return { key: `stack:${members[0]?.id ?? p.id}`, all, members, tickets: tickets.filter((t) => ids.has(t.id)) }
}
