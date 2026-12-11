// Design's list and its frame: the PRs, maps and tickets on the left, the open one beside it.
import { ArrowLeft, Component, SwatchBook, ExternalLink, Images, LayoutTemplate, Palette, Tag } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Activity } from '../../server/runner.ts'
import type { DesignView } from '../modes.ts'
import { useApi } from '../query.ts'
import { bare } from '../board.ts'
import { Skeleton } from '../components/Connections.tsx'
import { inSettings } from '../copy.ts'
import { Button } from '../design/Button.tsx'
import { Spinner } from '../design/Spinner.tsx'
import { baselineKey, busy, shotUrl, standing, TONE, type Toast, type ListPr, type List } from './common.tsx'
import { blueprint, wait } from './Board.tsx'
import { Baseline } from './Maps.tsx'
import { VisualsView } from './Review.tsx'
import { Aspect } from './Tokens.tsx'

export function DesignWorkspace({ view = 'map', selected, onSelect, feedOf, focus, ticketRepo, toast }: {
  view?: DesignView; selected?: string; onSelect: (id?: string) => void; feedOf: (item: string) => Activity[]; focus?: string; ticketRepo: (id: string) => string | undefined; toast: Toast
}) {
  const list = useApi<List>('/visuals', { refetchInterval: 30_000 })
  const mine = (repo?: string) => !focus || repo === focus
  const prs = (list.data?.prs ?? []).filter((p) => mine(p.repo)), repos = (list.data?.repos ?? []).filter((r) => mine(r.repo))
  // a ticket is the workspace's when its PRs are, or the board puts it there
  const tickets = (list.data?.tickets ?? []).filter((t) => !focus || t.prs.some((id) => prs.some((p) => p.id === id)) || ticketRepo(t.id) === focus)
  // what is open: the item picked, while it is in this workspace; else its first PR, then its first blueprint (another
  // workspace's item, kept from before a switch, is never drawn)
  const listed = (id: string) => prs.some((p) => p.id === id) || repos.some((r) => baselineKey(r.repo) === id) || tickets.some((t) => `ticket:${t.id}` === id)
  // the Components and Tokens views are a project's (a repository's): the one the item open is in, else the first
  const aspect = view !== 'map'
  const repoOf = (id?: string) => id?.startsWith('repo:') ? id.slice(5) : id?.startsWith('ticket:') ? ticketRepo(id.slice(7)) : prs.find((p) => p.id === id)?.repo
  const own = repoOf(selected)
  const current = !list.data ? selected
    : aspect ? (own && repos.some((r) => r.repo === own) ? baselineKey(own) : repos[0] && baselineKey(repos[0].repo))
    : selected && listed(selected) ? selected : prs[0]?.id ?? (repos[0] && baselineKey(repos[0].repo))
  // and it is the selection: its feed is read, and the place Design keeps is it
  useEffect(() => { if (list.data && current !== selected) onSelect(current) }, [list.data, current, selected]) // eslint-disable-line react-hooks/exhaustive-deps
  const ticket = current?.startsWith('ticket:') ? tickets.find((t) => `ticket:${t.id}` === current) : undefined
  const feed = current ? feedOf(current) : []
  // a phone: the list is a screen of its own (the full width), opened from the bar over the item; picking one closes it
  const [listing, setListing] = useState(false)
  const pickItem = (id: string) => { onSelect(id); setListing(false) }
  // a blueprint wants the width (its list of components and its board): below a laptop's (a tablet) the list folds into the bar, as on a phone
  const roomy = !aspect && !!current?.startsWith('repo:')
  const name = current?.startsWith('repo:') ? `${current.slice(5).split("/")[1]} · map` : ticket ? ticket.title : prs.find((p) => p.id === current)?.title
  return (
    <div className="flex h-full min-h-0">
      <nav aria-label="Design" className={`${listing ? 'flex w-full' : 'hidden'} shrink-0 flex-col gap-1 overflow-y-auto border-r border-line p-2 ${roomy ? 'xl:flex xl:w-60' : 'md:flex md:w-60'}`}>
        {aspect ? <>
          <p className="label px-2.5 pb-1 pt-2 text-fg-4">Projects</p>
          {!list.data && <Skeleton rows={2} />}
          {list.data && !repos.length && <p className="px-2.5 text-meta text-fg-3">None yet. Turn visuals on for a repository in {inSettings('repos')}.</p>}
          {repos.map((r) => (
            <Button variant="bare" key={r.repo} onClick={() => pickItem(baselineKey(r.repo))} className={`flex gap-2 rounded-ctl px-2 py-1.5 text-left ${current === baselineKey(r.repo) ? 'sel-row' : 'hover:bg-hover'}`}>
              <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-ctl bg-fill ring-1 ring-line">
                {view === 'tokens' ? <SwatchBook className="size-4 text-fg-3" /> : <Component className="size-4 text-fg-3" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-small font-medium text-fg-1">{r.repo.split('/')[1]}</span>
                <span className="block truncate text-micro text-fg-3">{r.repo.split('/')[0]}</span>
              </span>
            </Button>
          ))}
        </> : <>
        <p className="label px-2.5 pb-1 pt-2 text-fg-4">Pull requests</p>
        {!list.data && <Skeleton rows={3} />}
        {list.data && !prs.length && <p className="px-2.5 text-meta text-fg-3">None yet. Turn visuals on for a repository in {inSettings('repos')}, or for one PR from its page.</p>}
        {prs.map((p) => {
          const s = standing(p, p.latest?.sha)
          return (
            <Button variant="bare" key={p.id} onClick={() => pickItem(p.id)} className={`flex gap-2 rounded-ctl px-2 py-1.5 text-left ${current === p.id ? 'sel-row' : 'hover:bg-hover'}`}>
              <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-ctl bg-fill ring-1 ring-line">
                {p.latest?.thumb ? <img src={shotUrl(p.id, p.latest.sha, p.latest.thumb)} alt="" loading="lazy" className="size-full object-cover object-top" /> : <Images className="size-4 text-fg-4" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 text-small font-medium text-fg-1">{busy(p.task) && <Spinner size="xs" className="text-run-text" />}<span className="truncate">{p.title}</span></span>
                <span className="block truncate text-micro text-fg-3">{p.repo.split('/')[1]}#{p.number}</span>
                <span className={`block truncate text-micro ${TONE[s.tone]}`}>{s.text}</span>
              </span>
            </Button>
          )
        })}
        {repos.length > 0 && <p className="label px-2.5 pb-1 pt-3 text-fg-4">Maps</p>}
        {repos.map((r) => (
          <Button variant="bare" key={r.repo} onClick={() => pickItem(baselineKey(r.repo))} className={`flex gap-2 rounded-ctl px-2 py-1.5 text-left ${current === baselineKey(r.repo) ? 'sel-row' : 'hover:bg-hover'}`}>
            <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-ctl bg-fill ring-1 ring-line">
              {r.baseline?.thumb ? <img src={shotUrl(baselineKey(r.repo), r.baseline.sha, r.baseline.thumb)} alt="" loading="lazy" className="size-full object-cover object-top" /> : <LayoutTemplate className="size-4 text-fg-4" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1 text-small font-medium text-fg-1">{busy(r.task) && <Spinner size="xs" className="text-run-text" />}<span className="truncate">{r.repo.split('/')[1]}</span></span>
              <span className={`block truncate text-micro ${r.baseline ? 'text-fg-3' : 'text-wait-text'}`}>{r.baseline?.screens ? `${r.baseline.screens} screens in ${r.baseline.domains} domains` : busy(r.task) ? (r.baseline ? 'Making its blueprint…' : 'Setting its Storybook up…') : r.baseline ? 'Stories, no blueprint yet' : 'No Storybook yet'}</span>
            </span>
          </Button>
        ))}
        {tickets.length > 0 && <p className="label px-2.5 pb-1 pt-3 text-fg-4">Tickets</p>}
        {tickets.map((t) => (
          <Button variant="bare" key={t.id} onClick={() => pickItem(`ticket:${t.id}`)} className={`rounded-ctl px-2.5 py-1.5 text-left ${current === `ticket:${t.id}` ? 'sel-row' : 'hover:bg-hover'}`}>
            <span className="block truncate text-small text-fg-1">{t.title}</span>
            <span className="block truncate text-micro text-fg-3">{t.id}{t.prs.length ? ` · ${t.prs.length} PR${t.prs.length === 1 ? '' : 's'}` : ' · no PR yet'}</span>
          </Button>
        ))}
        </>}
      </nav>
      <div className={`min-w-0 flex-1 flex-col ${listing ? (roomy ? 'hidden xl:flex' : 'hidden md:flex') : 'flex'}`}>
        {current && (
          <Button variant="bare" onClick={() => setListing(true)} className={`flex min-h-11 shrink-0 items-center gap-2 border-b border-line px-3 text-left text-small text-fg-2 ${roomy ? 'xl:hidden' : 'md:hidden'}`}>
            <ArrowLeft className="size-4 shrink-0 text-fg-3" /><span className="shrink-0 font-medium text-fg-1">All designs</span><span className="min-w-0 flex-1 truncate text-fg-3">{name}</span>
          </Button>
        )}
        <div className="min-h-0 flex-1">
        {aspect ? (current ? <Aspect key={`${view}:${current}`} view={view} repo={current.slice(5)} feed={feed} toast={toast} /> : <Empty />)
          : current?.startsWith('repo:') ? <Baseline key={current} repo={current.slice(5)} feed={feed} toast={toast} />
          : ticket ? <TicketVisuals t={ticket} prs={prs} onSelect={onSelect} />
          : current && !current.startsWith('ticket:') ? <VisualsView key={current} id={current} feed={feed} toast={toast} />
          : <Empty />}
        </div>
      </div>
    </div>
  )
}

export function Empty() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
      <Palette className="size-6 text-accent-text" />
      <p className="text-body font-medium text-fg-1">What your pull requests look like, before and after</p>
      <p className="max-w-md text-small text-fg-3">Turn visuals on for a repository ({inSettings('repos')}), and each PR that changes what people see gets its screens captured: from its Storybook stories, else from the running app.</p>
    </div>
  )
}

/** A design ticket: what it is, and the screens of the PRs that ship it. */
export function TicketVisuals({ t, prs, onSelect }: { t: List['tickets'][number]; prs: ListPr[]; onSelect: (id: string) => void }) {
  const its = prs.filter((p) => t.prs.includes(p.id))
  return (
    <div className="mx-auto max-w-3xl space-y-3 p-4">
      <header className="card px-4 py-3.5">
        <p className="text-meta text-fg-3">{t.id}</p>
        <h2 className="text-title font-semibold text-fg-1">{t.title}</h2>
        <p className="mt-1 flex flex-wrap items-center gap-1.5">{t.labels.map((l) => <span key={l} className="inline-flex items-center gap-1 rounded-full bg-fill px-2 py-px text-micro text-fg-2"><Tag className="size-3" />{l}</span>)}
          <a href={t.url} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-meta text-accent-text hover:underline">Open the ticket<ExternalLink className="size-3" /></a></p>
      </header>
      {!its.length && <p className="card px-4 py-3 text-small text-fg-3">No pull request ships it yet: its screens show here once one does.</p>}
      {its.map((p) => (
        <Button variant="bare" key={p.id} onClick={() => onSelect(p.id)} className="card flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-hover">
          <span className="flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded-ctl bg-fill ring-1 ring-line">
            {p.latest?.thumb ? <img src={shotUrl(p.id, p.latest.sha, p.latest.thumb)} alt="" loading="lazy" className="size-full object-cover object-top" /> : <Images className="size-4 text-fg-4" />}
          </span>
          <span className="min-w-0 flex-1"><span className="block truncate text-small font-medium text-fg-1">{p.title}</span><span className="block text-meta text-fg-3">{p.repo}#{p.number}{p.latest ? ` · ${p.latest.count} screens` : ''}</span></span>
        </Button>
      ))}
    </div>
  )
}

