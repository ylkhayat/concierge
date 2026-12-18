// Slash navigation in the dock: `/board /explain /check /stack /domain /activity /pr <n> /ticket <id> /work /inbox /agents
// /plans /standup /skills /codebase <repo> /settings <search>`. Pure: the text parsed against what the page and the shell offer,
// and the list of suggestions the menu shows as you type `/`. The dock does the going (the shell's own handlers); the pane
// names are the page's own (only the panes it offers are listed), PRs and tickets are the ones that exist.
import type { PageNav, ShellNav } from './context.ts'
import type { RouteCtx, Target } from './route.ts'

export type NavAction =
  | { kind: 'pane'; id: string }
  | { kind: 'pr'; id: string }
  | { kind: 'ticket'; id: string }
  | { kind: 'dest'; id: string; arg?: string }
  | { kind: 'settings'; page?: string }
  | { kind: 'list' }

/** `cmd`: what is typed for it, exactly as parseNav reads it. `fill`: it needs an argument, so picking it writes the
 *  command in the box for you to finish instead of going somewhere else. */
export type NavItem = {
  id: string
  label: string
  hint?: string
  group: string
  action: NavAction
  cmd?: string
  fill?: string
}
export type NavCtx = { page?: PageNav; shell: ShellNav; find?: (q: string) => { page: string; say: string }[] }

const word = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9#/. -]+/g, '')
    .trim()
const MAX = 6

/** The PRs whose id, number or title the words match, the open one aside. */
export function findPrs(q: string, prs: ShellNav['prs'], open?: string) {
  const w = q.trim().replace(/^#/, '').toLowerCase()
  if (!w) return prs.filter((p) => p.id !== open).slice(0, MAX)
  const num = (id: string) => id.split('#').pop() ?? id
  const exact = prs.filter((p) => num(p.id) === w || p.id.toLowerCase() === w)
  const part = prs.filter(
    (p) => !exact.includes(p) && `${num(p.id)} ${p.id} ${p.title ?? ''}`.toLowerCase().includes(w),
  )
  return [...exact, ...part].filter((p) => p.id !== open || exact.includes(p)).slice(0, MAX)
}
export function findTickets(q: string, ts: ShellNav['tickets'], open?: string) {
  const w = q.trim().toLowerCase()
  if (!w) return ts.filter((t) => t.id !== open).slice(0, MAX)
  const exact = ts.filter((t) => t.id.toLowerCase() === w)
  const part = ts.filter((t) => !exact.includes(t) && `${t.id} ${t.title ?? ''}`.toLowerCase().includes(w))
  return [...exact, ...part].slice(0, MAX)
}

/** What `/…` can mean here, whole: an action to take, an error to say (a PR that is not there: nothing is sent), or
 *  nothing (not a navigation: the slash menu's own commands, or a message). */
export function parseNav(text: string, nav: NavCtx): { action: NavAction } | { error: string } | undefined {
  const m = /^\/(\S+)(?:\s+(.*))?$/.exec(text.trim())
  if (!m || text.includes('\n')) return undefined
  const head = m[1].toLowerCase(),
    arg = (m[2] ?? '').trim()
  const pane = nav.page?.panes.find((p) => p.id === head)
  if (pane)
    return pane.id === nav.page?.mode
      ? { error: `Already on ${pane.label}` }
      : { action: { kind: 'pane', id: pane.id } }
  if (head === 'pr' || head === 'pull') {
    if (!arg) return undefined
    const hit = findPrs(arg, nav.shell.prs)
    const exact = hit.filter(
      (p) => (p.id.split('#').pop() ?? p.id) === arg.replace(/^#/, '') || p.id.toLowerCase() === arg.toLowerCase(),
    )
    const one = exact.length === 1 ? exact[0] : hit.length === 1 ? hit[0] : undefined
    return one
      ? { action: { kind: 'pr', id: one.id } }
      : { error: hit.length ? `More than one PR matches “${arg}”` : `No PR “${arg}” here` }
  }
  if (head === 'ticket') {
    if (!arg) return undefined
    const hit = findTickets(arg, nav.shell.tickets)
    const one = hit.find((t) => t.id.toLowerCase() === arg.toLowerCase()) ?? (hit.length === 1 ? hit[0] : undefined)
    return one
      ? { action: { kind: 'ticket', id: one.id } }
      : { error: hit.length ? `More than one ticket matches “${arg}”` : `No ticket “${arg}” here` }
  }
  if (head === 'settings') {
    if (!arg) return { action: { kind: 'settings' } }
    const page =
      nav.shell.settings.find((s) => s.id === arg.toLowerCase() || s.label.toLowerCase() === arg.toLowerCase())?.id ??
      nav.find?.(arg)[0]?.page
    return page ? { action: { kind: 'settings', page } } : { error: `Nothing in Settings called “${arg}”` }
  }
  const dest = nav.shell.dests.find((d) => d.id === head || d.label.toLowerCase() === head)
  if (dest) return { action: { kind: 'dest', id: dest.id, ...(arg ? { arg } : {}) } }
  return undefined
}

/** The suggestions under the box while you type `/…`: the page's panes, the places, and the ones its arguments name. */
export function navItems(text: string, nav: NavCtx): NavItem[] {
  const m = /^\/(\S*)(?:\s+(.*))?$/.exec(text)
  if (!m || text.includes('\n')) return []
  const head = m[1].toLowerCase(),
    arg = m[2]
  const out: NavItem[] = []
  if (arg !== undefined && (head === 'pr' || head === 'ticket' || head === 'settings')) {
    if (head === 'pr')
      for (const p of findPrs(arg, nav.shell.prs, nav.shell.openPr))
        out.push({
          id: `go-pr-${p.id}`,
          label: `PR ${p.id.split('#').pop()}`,
          cmd: `/pr ${p.id.split('#').pop()}`,
          hint: [p.id, p.title].filter(Boolean).join(' · '),
          group: 'Go',
          action: { kind: 'pr', id: p.id },
        })
    if (head === 'ticket')
      for (const t of findTickets(arg, nav.shell.tickets, nav.shell.openTicket))
        out.push({
          id: `go-ticket-${t.id}`,
          label: `Ticket ${t.id}`,
          cmd: `/ticket ${t.id}`,
          hint: t.title,
          group: 'Go',
          action: { kind: 'ticket', id: t.id },
        })
    if (head === 'settings') {
      const seen = new Set<string>()
      for (const f of nav.find?.(arg) ?? [])
        if (!seen.has(f.say) && seen.size < MAX) {
          seen.add(f.say)
          out.push({
            id: `go-settings-${f.say}`,
            label: `Settings ${f.say}`,
            cmd: `/settings ${f.say.toLowerCase()}`,
            hint: nav.shell.settings.find((s) => s.id === f.page)?.label,
            group: 'Go',
            action: { kind: 'settings', page: f.page },
          })
        }
    }
    return out
  }
  for (const p of nav.page?.panes ?? [])
    if (p.id !== nav.page?.mode)
      out.push({
        id: `go-pane-${p.id}`,
        label: p.label,
        hint: 'tab of this page',
        group: 'This page',
        cmd: `/${p.id}`,
        action: { kind: 'pane', id: p.id },
      })
  for (const d of nav.shell.dests)
    if (d.id !== nav.shell.dest)
      out.push({
        id: `go-${d.id}`,
        label: d.label,
        group: 'Go to',
        cmd: `/${d.id}`,
        action: { kind: 'dest', id: d.id },
      })
  out.push({
    id: 'go-pr',
    label: 'A pull request',
    hint: 'by number or words of its title',
    group: 'Open',
    cmd: '/pr 104',
    fill: '/pr ',
    action: { kind: 'dest', id: 'work' },
  })
  out.push({
    id: 'go-ticket',
    label: 'A ticket',
    hint: 'by id or words of its title',
    group: 'Open',
    cmd: '/ticket AC-200',
    fill: '/ticket ',
    action: { kind: 'dest', id: 'work' },
  })
  out.push({
    id: 'go-settings',
    label: 'Settings',
    hint: 'or a setting by name',
    group: 'Open',
    cmd: '/settings limits',
    action: { kind: 'settings' },
  })
  return out.filter(
    (i) =>
      !head ||
      word(`${i.cmd ?? ''} ${i.label} ${i.hint ?? ''}`)
        .split(/[\s/]+/)
        .some((w) => w.startsWith(head)),
  )
}

/** The router's whitelist from what the page and the shell offer now. */
export function routeCtxOf(nav: NavCtx, page: string): RouteCtx {
  return {
    page,
    mode: nav.page?.mode,
    panes: nav.page?.panes.map((p) => p.id) ?? [],
    prs: nav.shell.prs.map((p) => p.id),
    tickets: nav.shell.tickets.map((t) => t.id),
    settings: ['index', ...nav.shell.settings.map((s) => s.id)],
    filters: nav.shell.hasList ? ['list'] : [],
    here: { pr: nav.shell.openPr, ticket: nav.shell.openTicket },
  }
}

/** A validated router target as the action the dock performs (a filter other than "back to the list" is not wired yet). */
export function toAction(t: Target): NavAction | undefined {
  switch (t.kind) {
    case 'pane':
    case 'pr':
    case 'ticket':
      return t.id ? { kind: t.kind, id: t.id } : undefined
    case 'settings':
      return { kind: 'settings', page: t.id && t.id !== 'index' ? t.id : undefined }
    case 'filter':
      return t.id === 'list' ? { kind: 'list' } : undefined
  }
}

/** What a move is called in the note ("Moved to Board") and the chip ("Open Board?"). */
export function movedTo(a: NavAction, nav: NavCtx): string {
  switch (a.kind) {
    case 'pane':
      return nav.page?.panes.find((p) => p.id === a.id)?.label ?? a.id.replace(/^./, (c) => c.toUpperCase())
    case 'pr':
      return `PR ${a.id.split('#').pop()}`
    case 'ticket':
      return a.id
    case 'settings':
      return a.page ? `Settings: ${nav.shell.settings.find((s) => s.id === a.page)?.label ?? a.page}` : 'Settings'
    case 'dest':
      return nav.shell.dests.find((d) => d.id === a.id)?.label ?? a.id
    case 'list':
      return 'the list'
  }
}
