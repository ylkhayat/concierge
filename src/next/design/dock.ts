// What Design tells the dock, kept pure (dock.test.ts): the key of what is open in Design (its draft in the one chat box, its
// in-flight send and its words all hang on it), what the words go to, what the empty box says, and the places Design adds to
// `/` navigation. Design's own pages (src/designmode) register the box; this file has no React.
import type { DesignView } from '../../modes.ts'

/** What can be open in Design: a PR's captures, a repository's map, its components, its tokens. */
export type DesignKind = 'pr' | 'map' | 'components' | 'tokens'

/** The dock target of what is open in Design: `design:<what>:<id>` (a PR's id, or the repository). A draft typed on one is not on
 *  another and comes back with it. */
export const designKey = (kind: DesignKind, id: string) => `design:${kind}:${id}`
export const isDesignKey = (key: string) => key.startsWith('design:')
/** The id the dock's registrant has for it (the owner of the box while the page is shown). */
export const designOwner = (kind: DesignKind, id: string) => `design:${kind}:${id}`

/** Where the words go, said in the box (not chosen): the agent that reads the screens and the code. */
export const SENDS_TO = 'The designer'

const EMPTY: Record<DesignKind, string> = {
  pr: 'Say what to capture, a screen, a state, a width…',
  map: 'Ask about the map, or say what to change in how it is drawn…',
  components: 'Ask about a component, or for a change: a new state, a story, a fix…',
  tokens: 'Say what to change: a warmer accent, rounder cards, more contrast in dark…',
}
/** What the empty box says. */
export const placeholderOf = (kind: DesignKind) => EMPTY[kind]

/** The places Design offers `/` and the router: the designer's role only, and the two views that are Advanced's. */
export function designDests(o: { role: string; basic: boolean }): { id: string; label: string }[] {
  if (o.role !== 'design') return []
  return [
    { id: 'design', label: 'Design' },
    ...(o.basic
      ? []
      : [
          { id: 'components', label: 'Components' },
          { id: 'tokens', label: 'Tokens' },
        ]),
  ]
}
/** The view a Design place opens on (`/design` is its map). */
export const DESIGN_DEST_VIEW: Record<string, DesignView> = {
  design: 'map',
  components: 'components',
  tokens: 'tokens',
}
export const designViewOfDest = (id: string): DesignView | undefined => DESIGN_DEST_VIEW[id]
