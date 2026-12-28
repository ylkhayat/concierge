// Where the chat box stands: in the shell's own `dock` area, by the stylesheet alone (shell/shell.css is the grid,
// dock.css `.dock-pane` the rule). No page marks a stage, no script measures one: the shell's grid has a list column
// from wide whether or not the page on screen fills it, and the box is centred in the room right of it. So it is at
// one place per window width on every page, and a change to a page cannot move it. The shell has one other pattern, a
// list with a pane (shell.css): its list column is wider, and by the same rule the box is centred under the pane.
//
// This file is the rule as arithmetic, for whoever needs the number (a test, a preview script, a page that lines
// something up with the box in a canvas): `standOf`. place.test.ts holds the stylesheet and the tokens to it.
// What the dock still reads from the page is only what its own content decides (ChatDock.tsx): how far a tall draft
// has grown the box (--dock-grow), how tall a card open over it is (--dock-over), the on-screen keyboard (--dock-lift).

import { BANDS } from '../../design/bands.ts'

/** The box's measure (--dock-w) and the gutter each side of it (a page's own --page-pad: --s-6, and --s-4 in a room
 *  under the `mid` band), in px: the tokens' own numbers (place.test.ts). */
export const DOCK_W = 800
export const DOCK_GUTTER = 24
export const DOCK_GUTTER_NARROW = 16
/** What a page keeps free at the end of its scroll, above the chat box's row (the page ends where that row starts). In a
 *  stylesheet this is var(--dock-room), which the shell owns (shell.css). */
export const DOCK_ROOM = 24

/**
 * THE BOX'S ONE PLACE. `rowW` is the room right of the rail (the shell's `list` and `main` columns together), `lead`
 * the list column's width (0 where the window is too narrow for one). The box is centred in what is left, a gutter
 * off each side (a page's: 16 in a room under 700, else 24), at most `dockW` wide. Pages put what is read with the box
 * (the conversation, a reading pane) on the same centre. Moving between pages moves nothing down here.
 */
export function standOf(rowW: number, lead = 0, pad?: number, dockW = DOCK_W): { x: number; w: number } {
  const room = Math.max(0, rowW - lead)
  const gutter = pad ?? (room < BANDS.mid ? DOCK_GUTTER_NARROW : DOCK_GUTTER)
  const w = Math.round(Math.max(0, Math.min(room - 2 * gutter, dockW)))
  return { x: Math.round(lead + (room - w) / 2), w }
}
