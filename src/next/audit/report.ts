// What a look at the page becomes before it leaves the page: the faults of src/design/audit/predicates.ts as
// selectors and one box each, and where the app was as the app's own words. Nothing of the page's content is read
// here: no text, no title, no address beyond its first segment, no id; a fault's line for a person (`say`) is never
// sent. The server refuses anything else again (shared/uiFaults.ts). Pure, so it is tested without a browser.
import { SELECTOR, WORD, stateLine, type UiFaultReportBody, type UiStateBody } from '../../../shared/uiFaults.ts'
import { kindOfId, routeOf } from '../shell/route.ts'

/** A fault as the predicates give it (predicates.ts `Fault`). */
export type FaultLike = { rule: string; say?: string; at: string[]; box: readonly number[] }

// a class the design names a part with (work-lane, pattern-area, shell-list): lower-case words joined by dashes. A
// utility with a value or a variant in it (w-[380px], @mid:flex, w-1/2) is not a name, and neither is anything with a
// capital, a slash or a sign in it: the tag alone is sent
const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const one = (part: string): string | undefined => {
  const m = /^([a-z][a-z0-9-]{0,30})(?:\.([^\s.[\]]+))?(?:\[[^\]]*\])?$/.exec(part.trim())
  if (!m) return undefined
  return m[2] && m[2].length <= 40 && NAME.test(m[2]) ? `${m[1]}.${m[2]}` : m[1]
}
/** A box's path as the predicates name it ("div.work > section.work-lane"), kept only as far as it is code's own
 *  names: tags and part classes, its last four. Anything else in it (an attribute, a value, a word) is dropped; a path
 *  that is nothing like one is 'x'. */
export function selectorOf(path: string): string {
  const parts = path
    .split('>')
    .map(one)
    .filter((p): p is string => !!p)
    .slice(-4)
  const sel = parts.join(' > ')
  return sel && SELECTOR.test(sel) ? sel : 'x'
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
/** One look is one state at one size: the key it is remembered by. */
export const lookKey = (state: UiStateBody, s: Size) => `${stateLine(state)} @${s.win[0]}x${s.win[1]} z${s.zoom}`

const n = (x: unknown) =>
  typeof x === 'number' && Number.isFinite(x) ? Math.max(-100_000, Math.min(100_000, Math.round(x))) : 0
/** The report of one look, or none when nothing is wrong. */
export function reportOf(
  faults: FaultLike[],
  state: UiStateBody,
  size: Size,
  ms: number,
  build: string,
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
      at: f.at.slice(0, 4).map(selectorOf),
      box: [n(f.box[0]), n(f.box[1]), n(f.box[2]), n(f.box[3])] as [number, number, number, number],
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
