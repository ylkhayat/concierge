// Design's list and its frame: the PRs, maps and tickets on the left, the open one beside it.
import { ArrowLeft, Component, SwatchBook, ExternalLink, Images, LayoutTemplate, Palette, Tag } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Activity } from '../../server/runner.ts'
import type { DesignView } from '../modes.ts'
import { useApi } from '../query.ts'
import { inSettings } from '../copy.ts'
import { designNow } from '../lib.ts'
import { BackLead, BESIDE, LIST_W, PageHead, useBoxWidth, useRowKeys } from '../next/kit/PageHead.tsx'
import { Button } from '../design/Button.tsx'
import { Dot } from '../design/Dot.tsx'
import { Empty as KitEmpty } from '../design/Empty.tsx'
import { Spinner } from '../design/Spinner.tsx'
import {
  baselineKey,
  busy,
  NavLoading,
  shotUrl,
  standing,
  TONE,
  type Toast,
  type ListPr,
  type List,
} from './common.tsx'
import { Baseline } from './Maps.tsx'
import { VisualsView } from './Review.tsx'
import { Aspect } from './Tokens.tsx'

export function DesignWorkspace({
  view = 'map',
  selected,
  onSelect,
  feedOf,
  focus,
  ticketRepo,
  toast,
}: {
  view?: DesignView
  selected?: string
  onSelect: (id?: string) => void
  feedOf: (item: string) => Activity[]
  focus?: string
  ticketRepo: (id: string) => string | undefined
  toast: Toast
}) {
  const list = useApi<List>('/visuals') // the server says it stale when a capture starts, ends or a PR changes (routes/design.ts), so nothing asks on a timer
  const mine = (repo?: string) => !focus || repo === focus
  const prs = (list.data?.prs ?? []).filter((p) => mine(p.repo)),
    repos = (list.data?.repos ?? []).filter((r) => mine(r.repo))
  // a ticket is the workspace's when its PRs are, or the board puts it there
  const tickets = (list.data?.tickets ?? []).filter(
    (t) => !focus || t.prs.some((id) => prs.some((p) => p.id === id)) || ticketRepo(t.id) === focus,
  )
  // what is open: the item picked, while it is in this workspace; else its first PR, then its first blueprint (another
  // workspace's item, kept from before a switch, is never drawn)
  const listed = (id: string) =>
    prs.some((p) => p.id === id) ||
    repos.some((r) => baselineKey(r.repo) === id) ||
    tickets.some((t) => `ticket:${t.id}` === id)
  // the Components and Tokens views are a project's (a repository's): the one the item open is in, else the first
  const aspect = view !== 'map'
  const repoOf = (id?: string) =>
    id?.startsWith('repo:')
      ? id.slice(5)
      : id?.startsWith('ticket:')
        ? ticketRepo(id.slice(7))
        : prs.find((p) => p.id === id)?.repo
  const own = repoOf(selected)
  const current = !list.data
    ? selected
    : aspect
      ? own && repos.some((r) => r.repo === own)
        ? baselineKey(own)
        : repos[0] && baselineKey(repos[0].repo)
      : selected && listed(selected)
        ? selected
        : (prs[0]?.id ?? (repos[0] && baselineKey(repos[0].repo)))
  // and it is the selection: its feed is read, and the place Design keeps is it
  useEffect(() => {
    if (list.data && current !== selected) onSelect(current)
  }, [list.data, current, selected]) // eslint-disable-line react-hooks/exhaustive-deps
  const ticket = current?.startsWith('ticket:') ? tickets.find((t) => `ticket:${t.id}` === current) : undefined
  const feed = current ? feedOf(current) : []
  // a phone: the list is a screen of its own (the full width), opened from the bar over the item; picking one closes it
  const [listing, setListing] = useState(false)
  const pickItem = (id: string) => {
    onSelect(id)
    setListing(false)
  }
  // a blueprint wants the width (its list of components and its board): below a laptop's (a tablet) the list folds into the bar, as on a phone
  const nx = designNow() === 'next'
  const root = useRef<HTMLDivElement>(null)
  const width = useBoxWidth(root, nx)
  const beside = nx && width >= BESIDE // the new design: the list stands beside the item from the view's own 1020px
  // the new design: the inbox's section label and its flat rows (the same inset, a wash for the open one)
  const lbl = (old: string) =>
    nx ? 'label mt-1 flex h-8 items-center px-5 text-fg-4' : `label px-2.5 ${old} text-fg-4`
  const rowCls = (on: boolean, old: string, block?: boolean) =>
    nx
      ? `${block ? 'block' : 'flex gap-2'} px-5 py-2 text-left ${on ? 'bg-accent-soft/50' : 'hover:bg-hover'}`
      : `${old} ${on ? 'sel-row' : 'hover:bg-hover'}`
  useRowKeys(root, nx && !beside && !listing && current ? () => setListing(true) : undefined, nx)
  const roomy = !aspect && !!current?.startsWith('repo:')
  const name = current?.startsWith('repo:')
    ? `${current.slice(5).split('/')[1]} · ${aspect ? view : 'map'}`
    : ticket
      ? ticket.title
      : prs.find((p) => p.id === current)?.title
  return (
    <div ref={root} className="flex h-full min-h-0">
      <nav
        aria-label="Design"
        style={beside ? LIST_W : undefined}
        className={
          nx
            ? `${beside ? 'flex' : listing ? 'flex w-full' : 'hidden'} shrink-0 flex-col border-r border-line`
            : `${listing ? 'flex w-full' : 'hidden'} shrink-0 flex-col gap-1 overflow-y-auto border-r border-line p-2 ${roomy ? 'xl:flex xl:w-60' : 'lg:flex lg:w-60'}`
        }
      >
        {nx && (
          <PageHead
            name="Design"
            sub={
              list.data
                ? `${prs.length} pull request${prs.length === 1 ? '' : 's'} · ${repos.length} map${repos.length === 1 ? '' : 's'}`
                : undefined
            }
            help={{
              what: 'What each pull request looks like before and after, captured from its Storybook or the running app, and the map of each product.',
              keys: [
                ['j / k', 'walk the list'],
                ['Esc', 'back to the list'],
                ['Marks', 'in a capture point at what changed'],
              ],
            }}
          />
        )}
        <div className={nx ? 'flex min-h-0 flex-1 flex-col overflow-y-auto pb-3' : 'contents'}>
          {aspect ? (
            <>
              <p className={lbl('pb-1 pt-2')}>Projects</p>
              {!list.data && <NavLoading rows={2} tall={false} />}
              {list.data && !repos.length && (
                <p className="px-2.5 text-meta text-fg-3">
                  None yet. Turn visuals on for a repository in {inSettings('repos')}.
                </p>
              )}
              {repos.map((r) => (
                <Button
                  variant="bare"
                  key={r.repo}
                  data-nav
                  onClick={() => pickItem(baselineKey(r.repo))}
                  className={rowCls(current === baselineKey(r.repo), 'flex gap-2 rounded-ctl px-2 py-1.5 text-left')}
                >
                  <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-ctl bg-fill ring-1 ring-line">
                    {view === 'tokens' ? (
                      <SwatchBook className="size-4 text-fg-3" />
                    ) : (
                      <Component className="size-4 text-fg-3" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-small font-medium text-fg-1">{r.repo.split('/')[1]}</span>
                    <span className="block truncate text-micro text-fg-3">{r.repo.split('/')[0]}</span>
                  </span>
                </Button>
              ))}
            </>
          ) : (
            <>
              <p className={lbl('pb-1 pt-2')}>Pull requests</p>
              {!list.data && <NavLoading rows={3} />}
              {list.data && !prs.length && (
                <p className="px-2.5 text-meta text-fg-3">
                  None yet. Turn visuals on for a repository in {inSettings('repos')}, or for one PR from its page.
                </p>
              )}
              {prs.map((p) => {
                const s = standing(p, p.latest?.sha)
                return (
                  <Button
                    variant="bare"
                    key={p.id}
                    data-nav
                    onClick={() => pickItem(p.id)}
                    className={rowCls(current === p.id, 'flex gap-2 rounded-ctl px-2 py-1.5 text-left')}
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-ctl bg-fill ring-1 ring-line">
                      {p.latest?.thumb ? (
                        <img
                          src={shotUrl(p.id, p.latest.sha, p.latest.thumb)}
                          alt=""
                          loading="lazy"
                          className="size-full object-cover object-top"
                        />
                      ) : (
                        <Images className="size-4 text-fg-4" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 text-small font-medium text-fg-1">
                        {busy(p.task) && <Spinner size="xs" className="text-run-text" />}
                        <span className="truncate">{p.title}</span>
                        {designNow() === 'next' && s.tone === 'ok' && (
                          <Dot tone="ok" label={s.text} className="shrink-0" />
                        )}
                      </span>
                      <span className="block truncate text-micro text-fg-3">
                        {p.repo.split('/')[1]}#{p.number}
                      </span>
                      {/* the new design says "captured" once, in the page's heading: here a green dot */}
                      {(designNow() !== 'next' || s.tone !== 'ok') && (
                        <span className={`block truncate text-micro ${TONE[s.tone]}`}>{s.text}</span>
                      )}
                    </span>
                  </Button>
                )
              })}
              {repos.length > 0 && <p className={lbl('pb-1 pt-3')}>Maps</p>}
              {repos.map((r) => (
                <Button
                  variant="bare"
                  key={r.repo}
                  data-nav
                  onClick={() => pickItem(baselineKey(r.repo))}
                  className={rowCls(current === baselineKey(r.repo), 'flex gap-2 rounded-ctl px-2 py-1.5 text-left')}
                >
                  <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-ctl bg-fill ring-1 ring-line">
                    {r.baseline?.thumb ? (
                      <img
                        src={shotUrl(baselineKey(r.repo), r.baseline.sha, r.baseline.thumb)}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover object-top"
                      />
                    ) : (
                      <LayoutTemplate className="size-4 text-fg-4" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1 text-small font-medium text-fg-1">
                      {busy(r.task) && <Spinner size="xs" className="text-run-text" />}
                      <span className="truncate">{r.repo.split('/')[1]}</span>
                    </span>
                    <span className={`block truncate text-micro ${r.baseline ? 'text-fg-3' : 'text-wait-text'}`}>
                      {r.baseline?.screens
                        ? `${r.baseline.screens} screens in ${r.baseline.domains} domains`
                        : busy(r.task)
                          ? r.baseline
                            ? 'Making its blueprint…'
                            : 'Setting its Storybook up…'
                          : r.baseline
                            ? 'Stories, no blueprint yet'
                            : 'No Storybook yet'}
                    </span>
                  </span>
                </Button>
              ))}
              {tickets.length > 0 && <p className={lbl('pb-1 pt-3')}>Tickets</p>}
              {tickets.map((t) => (
                <Button
                  variant="bare"
                  key={t.id}
                  data-nav
                  onClick={() => pickItem(`ticket:${t.id}`)}
                  className={rowCls(current === `ticket:${t.id}`, 'rounded-ctl px-2.5 py-1.5 text-left', true)}
                >
                  <span className="block truncate text-small text-fg-1">{t.title}</span>
                  <span className="block truncate text-micro text-fg-3">
                    {t.id}
                    {t.prs.length ? ` · ${t.prs.length} PR${t.prs.length === 1 ? '' : 's'}` : ' · no PR yet'}
                  </span>
                </Button>
              ))}
            </>
          )}
        </div>
      </nav>
      <BackLead.Provider
        value={
          nx && !beside && current ? (
            <Button variant="ghost" size="sm" icon={ArrowLeft} label="All designs" onClick={() => setListing(true)} />
          ) : undefined
        }
      >
        <div
          className={`min-w-0 flex-1 flex-col ${nx ? (beside || !listing ? 'flex' : 'hidden') : listing ? (roomy ? 'hidden xl:flex' : 'hidden lg:flex') : 'flex'}`}
        >
          {current && (
            <Button
              variant="bare"
              onClick={() => setListing(true)}
              className={`flex min-h-11 shrink-0 items-center gap-2 border-b border-line px-3 text-left text-small text-fg-2 ${nx ? 'hidden' : roomy ? 'xl:hidden' : 'lg:hidden'}`}
            >
              <ArrowLeft className="size-4 shrink-0 text-fg-3" />
              <span className="shrink-0 font-medium text-fg-1">All designs</span>
              {!nx && <span className="min-w-0 flex-1 truncate text-fg-3">{name}</span>}
            </Button>
          )}
          <div className="min-h-0 flex-1">
            {aspect ? (
              current ? (
                <Aspect key={`${view}:${current}`} view={view} repo={current.slice(5)} feed={feed} toast={toast} />
              ) : (
                <Empty />
              )
            ) : current?.startsWith('repo:') ? (
              <Baseline key={current} repo={current.slice(5)} feed={feed} toast={toast} />
            ) : ticket ? (
              <TicketVisuals t={ticket} prs={prs} onSelect={onSelect} />
            ) : current && !current.startsWith('ticket:') ? (
              <VisualsView key={current} id={current} feed={feed} toast={toast} />
            ) : (
              <Empty />
            )}
          </div>
        </div>
      </BackLead.Provider>
    </div>
  )
}

export const Empty = () => (
  <KitEmpty
    className="h-full p-8"
    icon={Palette}
    title="What your pull requests look like, before and after"
    action={
      designNow() === 'next' ? (
        <Button
          variant="quiet"
          onClick={() => dispatchEvent(new CustomEvent('concierge:settings', { detail: 'repos' }))}
        >
          Turn visuals on
        </Button>
      ) : undefined
    }
    hint={
      <>
        Turn visuals on for a repository ({inSettings('repos')}), and each PR that changes what people see gets its
        screens captured: from its Storybook stories, else from the running app.
      </>
    }
  />
)

/** A design ticket: what it is, and the screens of the PRs that ship it. */
export function TicketVisuals({
  t,
  prs,
  onSelect,
}: {
  t: List['tickets'][number]
  prs: ListPr[]
  onSelect: (id: string) => void
}) {
  const its = prs.filter((p) => t.prs.includes(p.id))
  return (
    <div className="mx-auto max-w-3xl space-y-3 p-4">
      <header className="card px-4 py-3.5">
        <p className="text-meta text-fg-3">{t.id}</p>
        <h2 className="text-title font-semibold text-fg-1">{t.title}</h2>
        <p className="mt-1 flex flex-wrap items-center gap-1.5">
          {t.labels.map((l) => (
            <span
              key={l}
              className="inline-flex items-center gap-1 rounded-full bg-fill px-2 py-px text-micro text-fg-2"
            >
              <Tag className="size-3" />
              {l}
            </span>
          ))}
          <a
            href={t.url}
            target="_blank"
            rel="noreferrer"
            className="ml-auto inline-flex items-center gap-1 text-meta text-accent-text hover:underline"
          >
            Open the ticket
            <ExternalLink className="size-3" />
          </a>
        </p>
      </header>
      {!its.length && (
        <p className="card px-4 py-3 text-small text-fg-3">
          No pull request ships it yet: its screens show here once one does.
        </p>
      )}
      {its.map((p) => (
        <Button
          variant="bare"
          key={p.id}
          onClick={() => onSelect(p.id)}
          className="card flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-hover"
        >
          <span className="flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded-ctl bg-fill ring-1 ring-line">
            {p.latest?.thumb ? (
              <img
                src={shotUrl(p.id, p.latest.sha, p.latest.thumb)}
                alt=""
                loading="lazy"
                className="size-full object-cover object-top"
              />
            ) : (
              <Images className="size-4 text-fg-4" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-small font-medium text-fg-1">{p.title}</span>
            <span className="block text-meta text-fg-3">
              {p.repo}#{p.number}
              {p.latest ? ` · ${p.latest.count} screens` : ''}
            </span>
          </span>
        </Button>
      ))}
    </div>
  )
}
