// Where the new shell is, read from the address. Today's addresses keep working (/review#owner/repo#12, /ship#AC-1,
// /standup, /design/tokens, …) and the new ones are added (/inbox, /work, /codebase). Pure, so it is tested on its own
// (route.test.ts); NextApp.tsx keeps the state and writes the history.
import { bandOf, type Band } from '../../design/bands.ts'
import { designViewOf, type DesignView } from '../../modes.ts'

/** The places of the new shell: the rail's destinations and what "More" holds. */
export type Dest = 'inbox' | 'work' | 'agents' | 'standup' | 'skills' | 'plans' | 'design' | 'codebase'
/** What Work lists: pull requests or tickets. */
export type Kind = 'pr' | 'ticket'
export type Route = {
  dest: Dest
  selected?: string // the open item, as the old shell names it in the hash (a PR, a ticket, stack:…, repo:… in Design); in Codebase, the repository
  kind?: Kind // what the address says Work lists (/review, /ship); none under /work and /inbox, where the open item says it
  design: DesignView
}

export const PATHS: Record<Dest, string> = {
  inbox: '/inbox',
  work: '/work',
  agents: '/running',
  standup: '/standup',
  skills: '/skills',
  plans: '/plans',
  design: '/design',
  codebase: '/codebase',
}
const designPath = (v: DesignView) => (v === 'map' ? '/design' : `/design/${v}`)

/** The address of a place: its path and, with something open, the hash the old shell would write. */
export function pathOf(dest: Dest, selected?: string, design: DesignView = 'map'): string {
  return (dest === 'design' ? designPath(design) : PATHS[dest]) + (selected ? `#${encodeURIComponent(selected)}` : '')
}

const first = (path: string) => path.split('/')[1] ?? ''
const decoded = (hash: string) => {
  try {
    return decodeURIComponent(hash.replace(/^#/, ''))
  } catch {
    return hash.replace(/^#/, '')
  }
}

/** The place an address names. An address of the old shell opens where its content lives now. */
export function routeOf(pathname: string, hash: string): Route {
  const sel = decoded(hash) || undefined,
    seg = first(pathname),
    design = designViewOf(pathname)
  // the codebase map was a selection of Review ("codebase:owner/repo"); here it is a place of its own
  if (sel?.startsWith('codebase:'))
    return { dest: 'codebase', selected: sel.slice('codebase:'.length) || undefined, design }
  switch (seg) {
    case 'codebase':
      return { dest: 'codebase', selected: sel, design }
    case 'work':
      return { dest: 'work', selected: sel, design }
    case 'review':
    case 'read':
    case 'focus':
    case 'desk':
      return { dest: 'work', selected: sel, kind: 'pr', design }
    case 'ship':
    case 'exec':
      return { dest: 'work', selected: sel, kind: 'ticket', design }
    case 'running':
      return { dest: 'agents', selected: sel, design }
    case 'standup':
      return { dest: 'standup', selected: sel, design }
    case 'skills':
      return { dest: 'skills', design }
    case 'plans':
      return { dest: 'plans', design }
    case 'design':
      return { dest: 'design', selected: sel, design }
    default:
      return { dest: 'inbox', selected: sel, design } // "/" and /inbox, and anything unknown: home
  }
}

/** Whether an id reads as a pull request's (owner/repo#12, stack:owner/repo#12) or a ticket's (AC-1, stack:ticket:AC-1),
 *  for the moment before the lists are in and can say. */
export const kindOfId = (id: string): Kind =>
  id.startsWith('stack:ticket:') || id.startsWith('ticket:') ? 'ticket' : /.+\/.+#\d+$/.test(id) ? 'pr' : 'ticket'

/** The arrangement that fits a width (the app root's own, not the screen's), as the design's four bands
 *  (design/bands.ts): narrow, one pane over a bar along the bottom; mid, the rail and one pane; wide, the rail, the
 *  list and the open item; ultra, a labelled sidebar in the rail's place and a wider list. */
export type Arrangement = Band
export const arrangementOf = (width: number): Arrangement => bandOf(width)
