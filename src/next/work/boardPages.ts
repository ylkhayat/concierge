// The Board's pages, as pure functions (boardPages.test.ts): the map first, then the work in the words of the business
// (Domain), then one page for each picture the agent drew. A page is shown whole and alone, and the one beside it is a
// turn away: ← and →, a swipe, or the control in the Board's head (BoardHead.tsx). The page you are on is in the URL
// (`page`), so a link and a reload open on it.
/** The kinds of page a Board has, in their order. */
export const PAGE_KINDS = ['map', 'domain', 'picture'] as const
export type BoardPage = { id: string; kind: (typeof PAGE_KINDS)[number]; title: string }

export const MAP = 'map'
export const DOMAIN = 'domain'

/** The pages of a Board in their order. `domain`: this work can be read in the words of the business. */
export const pagesOf = (o: {
  map?: string
  domain?: boolean
  pictures?: readonly { key: string; title: string }[]
}): BoardPage[] => [
  { id: MAP, kind: 'map', title: o.map ?? 'Map' },
  ...(o.domain ? [{ id: DOMAIN, kind: 'domain' as const, title: 'Domain' }] : []),
  ...(o.pictures ?? []).map((p) => ({ id: p.key, kind: 'picture' as const, title: p.title })),
]
/** The page to show for the one asked for: a picture that is gone (or not drawn yet) leaves you on the map. */
export const pageAt = (id: string | undefined, pages: readonly BoardPage[]): BoardPage =>
  pages.find((p) => p.id === id) ?? pages[0]
/** The page beside, or none at the ends (the first page's left neighbour is the Activity: WorkLayout.tsx). */
export function pageBeside(id: string | undefined, by: 1 | -1, pages: readonly BoardPage[]): BoardPage | undefined {
  return pages[pages.indexOf(pageAt(id, pages)) + by]
}
/** Which side of the page on screen another one waits on: it slides in from there. */
export function sideOf(id: string, at: string, pages: readonly BoardPage[]): 'before' | 'here' | 'after' {
  const i = pages.findIndex((p) => p.id === id),
    here = pages.findIndex((p) => p.id === at)
  return i < here ? 'before' : i > here ? 'after' : 'here'
}
/** Where the Board opens: the page a link names, else the one this visit left it on, else a role's own (the domain for
 *  Product and Design, the map for a developer). */
export const opensOn = (link: string | undefined, left: string | undefined, domainFirst: boolean): string =>
  link || left || (domainFirst ? DOMAIN : MAP)
/** Whether the page the Board is on was asked for, which is when it may do by itself what costs money (the Domain's record).
 *  `link`: the page turned to or named by the address, `named`: it was so by name, and not on the way of ← →, a swipe or a
 *  tour. With none, it is where the Board opened: the page your role opens on was asked for, the one it was left on not. */
export const isAskedFor = (link: string | undefined, named: boolean, left: string | undefined, domainFirst: boolean) =>
  link ? named : !left && domainFirst
/** Whether the Domain page has its record written by itself: `read`, what is known of it, `asked`, the page is on screen and
 *  was asked for, `sent`, it has done so already. */
export const writesItself = (
  read: { domain: unknown; writing: boolean; failed?: string } | undefined,
  asked: boolean,
  sent: boolean,
) => asked && !sent && !!read && !read.domain && !read.writing && !read.failed

/** The page a link opens: the one it names, or the one an old link's pane became (the domain had a pane of its own, and the
 *  findings of a review, which are under the map). */
export const pageOfLink = (page: string | undefined, pane: string | undefined): string | undefined =>
  page ?? (pane === 'domain' ? DOMAIN : pane === 'check' ? MAP : undefined)
/** What the URL says of a page: nothing where the Board opens on it by itself. */
export const linkOf = (at: string, domainFirst: boolean): string | null =>
  at === (domainFirst ? DOMAIN : MAP) ? null : at

/** What ← and → do with a page of the work on screen, the first that applies (the keys' registry says it in words):
 *  a tour takes them for its steps, a box you picked on the map gives them to the boxes, else they turn the page. */
export const arrowsAre = (o: { touring?: boolean; picked?: boolean }): 'step' | 'box' | 'page' =>
  o.touring ? 'step' : o.picked ? 'box' : 'page'

/** A finger or a trackpad that went sideways: which way the pages go, or none. `least`: how far counts as a swipe. */
export const swipeOf = (dx: number, dy: number, least = 60): 1 | -1 | undefined =>
  Math.abs(dx) > least && Math.abs(dx) > 2 * Math.abs(dy) ? (dx < 0 ? 1 : -1) : undefined

/** Two fingers on a trackpad send many small steps, and go on sending while they glide out: they are added up until they
 *  are a swipe, which turns ONE page (`by`), then nothing more until they have rested (the caller starts anew). */
export type Pull = { x: number; y: number; done?: boolean }
export function pulled(was: Pull, dx: number, dy: number): Pull & { by?: 1 | -1 } {
  if (was.done) return was
  const x = was.x + dx,
    y = was.y + dy,
    by = swipeOf(-x, y) // (a wheel's step to the right shows what is on the right: the next page)
  return by ? { x, y, by, done: true } : { x, y }
}
