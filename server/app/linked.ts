// --- linked work: a PR and the Linear ticket it ships (named in its title, branch or description) ------------
import { type Ticket } from '../linear.ts'
import { pendingOf } from '../reply.ts'
import { areaOf, suggestPr } from '../links.ts'
import { state, type Pr } from '../store.ts'
import { perPass } from '../onePass.ts'
import { type TicketView, execBoard, prsOf, ticketViews } from './ticketBoard.ts'

export type Linked = {
  kind: 'pr' | 'ticket'
  id: string
  label: string
  title: string
  url?: string
  agent: 'working' | 'asks' | 'idle' | 'none'
  said?: string
  area?: string
  suggest?: string
}
export const firstLine = (t?: string) =>
  t
    ?.replace(/[#*_`>]/g, '')
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean)
    ?.slice(0, 180)
// its own: named in its title or branch, or one its body closes ("Fixes AI-12"). A body that only mentions tickets (a
// release's list, an ADR's references) would tie every one of them, and their PRs, into one Work
export const ticketsOf = (p: Pr): Ticket[] => perPass('ticketsOf', p, () => readTickets(p))
const readTickets = (p: Pr) => {
  const closes = [
    ...(p.body ?? '').matchAll(
      /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|part of|implements?)[:\s]+([A-Za-z]{2,4}-\d{1,6})\b/gi,
    ),
  ].map((m) => m[1])
  const ids = new Set([
    ...(`${p.title} ${p.head}`.toUpperCase().match(/\b[A-Z]{2,4}-\d{1,6}\b/g) ?? []),
    ...closes.map((x) => x.toUpperCase()),
  ])
  return execBoard.tickets.filter((t) => ids.has(t.id))
}
export const ticketLink = (id: string, views: TicketView[]): Linked | undefined => {
  const t = views.find((x) => x.id === id)
  if (!t) return undefined
  const asks = t.agentWaiting || pendingOf(t.run?.next) > 0
  return {
    kind: 'ticket',
    id: t.id,
    label: t.id,
    title: t.title,
    url: t.url,
    agent: t.busy ? 'working' : asks ? 'asks' : t.run ? 'idle' : 'none',
    said: firstLine(t.run?.summary),
  }
}
export const prLink = (p: Pr): Linked => {
  const j = p.job,
    busy = j?.state === 'running' || j?.state === 'queued'
  return {
    kind: 'pr',
    id: p.id,
    label: `#${p.number}`,
    title: p.title,
    url: p.url,
    agent: busy ? 'working' : pendingOf(j?.next) ? 'asks' : j ? 'idle' : 'none',
    said: firstLine(j?.summary),
  }
}
export const linksOfPr = (p: Pr, views = ticketViews()): Linked[] =>
  ticketsOf(p).flatMap((t) => ticketLink(t.id, views) ?? [])
export const linksOfTicket = (t: Ticket, said = ''): Linked[] => {
  const links = prsOf(t).flatMap((x) => {
    const p = state.prs[`${x.repo}#${x.number}`]
    return p && !p.closed ? [{ ...prLink(p), area: areaOf(p.title, p.head), number: p.number }] : []
  })
  const pick = said
    ? suggestPr(
        said,
        links.map((l) => ({ number: l.number, area: l.area })),
      )
    : undefined
  return links
    .map(({ number, ...l }) => (number === pick?.number ? { ...l, suggest: pick.why } : l))
    .sort((a, b) => Number(!!b.suggest) - Number(!!a.suggest))
}
// an agent starting while its counterpart works (or has just left a word) is told, so they don't work over each other
