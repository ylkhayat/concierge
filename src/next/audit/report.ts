// What a look at the page becomes before it leaves the page: the faults of src/design/audit/predicates.ts as
// selectors and boxes, and where the app was as the app's own words. Nothing of the page's content is read here: no
// text node, no title, no address beyond its first segment, no id. The server refuses anything else again
// (shared/uiFaults.ts). Pure (the DOM is asked through the few fields named below), so it is tested without one.
import { SELECTOR, WORD, stateLine, type UiFaultReportBody, type UiStateBody } from '../../../shared/uiFaults.ts'
import { kindOfId, routeOf } from '../shell/route.ts'

/** What is asked of an element: its tag, its classes and its parent. */
export type ElLike = {
  tagName: string
  getAttribute(name: string): string | null
  parentElement: ElLike | null
}
/** A fault as the predicates give it (predicates.ts `Fault`, without the line for a console). */
export type FaultLike = { rule: string; parts: ElLike[]; px?: number }
/** An element's box (x, y, width, height): asked by the predicates' module, the one place that measures. */
export type BoxOf = (el: ElLike) => readonly [number, number, number, number]

// a class the design names a part with (work-lane, pattern-area, shell-list): lower-case words joined by dashes. A
// utility with a value or a variant in it (w-[380px], @mid:flex, w-1/2) is not a name and is passed over
const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const UTIL =
  /^(?:flex|grid|block|inline|hidden|contents|relative|absolute|fixed|sticky|static|truncate|group|peer|isolate|sr-only|antialiased|italic|underline|uppercase|capitalize)$|^(?:min|max|w|h|p[xytrbl]?|m[xytrbl]?|gap|text|bg|font|items|justify|self|place|content|order|grow|shrink|basis|flex|grid|col|row|inset|top|left|right|bottom|z|overflow|rounded|border|ring|shadow|opacity|leading|tracking|whitespace|break|line|space|size|aspect|cursor|select|pointer|transition|duration|ease|animate|scroll|snap|touch|will|fill|stroke|object|list|table|float|clear|box|outline|divide|from|via|to|tabular|origin|scale|rotate|translate|decoration|align|hyphens|wrap)-/
const one = (el: ElLike): string => {
  const tag = el.tagName.toLowerCase().replace(/[^a-z0-9-]/g, '') || 'x'
  const named = String(el.getAttribute('class') ?? '')
    .split(/\s+/)
    .find((c) => c.length <= 40 && NAME.test(c) && !UTIL.test(c))
  return named ? `${tag}.${named}` : tag
}
/** An element as code names it: its tag and the first class that is a part's name, under the nearest named ancestors
 *  (up to three). Never an id, an attribute's value or a word of the page. */
export function selectorOf(el: ElLike): string {
  const chain = [one(el)]
  for (let p = el.parentElement; p && chain.length < 4; p = p.parentElement) {
    const s = one(p)
    if (s.includes('.')) chain.unshift(s)
  }
  const sel = chain.join(' > ')
  return SELECTOR.test(sel) ? sel : SELECTOR.test(chain[chain.length - 1]) ? chain[chain.length - 1] : 'x'
}

const word = (s: string | null | undefined) => (s && WORD.test(s) ? s : s ? 'x' : '')
/** The kind of thing an address has open, never the thing: pr, ticket, stack, repo. */
export const openOf = (dest: string, selected?: string): string =>
  !selected
    ? ''
    : dest === 'codebase' || selected.startsWith('repo:')
      ? 'repo'
      : selected.startsWith('stack:')
        ? 'stack'
        : dest === 'inbox' || dest === 'work'
          ? kindOfId(selected)
          : 'item'

/** What the state is read from: the address, and a few attributes the app puts on its own parts. */
export type Probe = {
  pathname: string
  hash: string
  /** The value of an attribute of the first element a selector finds: undefined with no such element, '' for a bare one. */
  attr(selector: string, name: string): string | undefined
  /** Whether a selector finds something that is seen. */
  has(selector: string): boolean
}
/** Where the app is, in the app's own words (data-work is never read: it holds the item's name). */
export function stateOf(p: Probe): UiStateBody {
  const r = routeOf(p.pathname, p.hash)
  return {
    route: word(r.dest),
    view: r.dest === 'design' ? word(r.design) : '',
    open: word(openOf(r.dest, r.selected)),
    slide: word(p.attr('.work', 'data-slide')),
    pane: word(p.attr('.work', 'data-pane')),
    layer: p.has('dialog[open]') ? 'dialog' : p.has('[popover]:popover-open') ? 'popover' : '',
    arr: word(p.attr('.shell', 'data-arr')),
    level: word(p.attr('html', 'data-level')),
    theme: p.has('html.dark') ? 'dark' : 'light',
    focus: p.attr('.shell', 'data-focus') !== undefined,
    chat: p.attr('.work', 'data-chat') !== undefined,
    aside: p.has('.work-aside'),
  }
}

export type Size = { win: [number, number]; zoom: number; dpr: number }
/** One look is one state at one size: the key it is remembered and de-duplicated by. */
export const lookKey = (state: UiStateBody, s: Size) => `${stateLine(state)} @${s.win[0]}x${s.win[1]} z${s.zoom}`

const n = (x: number) => Math.round(x)
/** The report of one look, or none when nothing is wrong. */
export function reportOf(
  faults: FaultLike[],
  state: UiStateBody,
  size: Size,
  ms: number,
  build: string,
  boxOf: BoxOf,
): UiFaultReportBody | undefined {
  if (!faults.length) return undefined
  return {
    v: 1,
    build: /^[a-z0-9-]{0,24}$/.test(build) ? build : '',
    state,
    win: [n(size.win[0]), n(size.win[1])],
    zoom: size.zoom,
    dpr: Math.round(size.dpr * 100) / 100,
    ms: Math.round(ms * 10) / 10,
    faults: faults.slice(0, 12).map((f) => ({
      rule: /^[a-z]{1,16}$/.test(f.rule) ? f.rule : 'x',
      ...(f.px !== undefined && Number.isFinite(f.px) && { px: n(f.px) }),
      parts: f.parts.slice(0, 4).map((el) => {
        const b = boxOf(el)
        return { sel: selectorOf(el), box: [n(b[0]), n(b[1]), n(b[2]), n(b[3])] as [number, number, number, number] }
      }),
    })),
  }
}

/** What was looked at already in this tab: a state at a size is looked at once, and its report sent once. */
export function memory(max = 400) {
  const seen = new Set<string>()
  return {
    has: (key: string) => seen.has(key),
    add(key: string) {
      if (seen.size >= max) seen.delete(seen.values().next().value as string)
      seen.add(key)
    },
    get size() {
      return seen.size
    },
  }
}
