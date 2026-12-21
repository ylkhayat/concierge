// What a page registers with the dock (store.ts) and what the shell tells it. Types only.
import type { ReactNode } from 'react'
import type { Mode, ModeId } from '../work/chatModes.ts'
import type { Reg } from './store.ts'

/** The panes a page offers, for `/board`, "show me the check tab" and next/previous: the page does the switching. */
export type PageNav = {
  panes: { id: ModeId | string; label: string }[] // in the order of its tabs
  mode?: string // the one shown now
  go: (id: string) => void
}

/** A page's say in the dock. `box` is the page's composer element (NextSteps with its props): the dock draws it, so the
 *  one instance (and its textarea) stays whichever page is bound; what is per target in it lives in the store's slices. */
export type DockCtx = Reg & {
  mode: Mode
  label?: string // the page's name for the mode (its tab's)
  subject?: string // what the box talks to, as the chip names it ("Plan: Q1 onboarding"); none: from the key (subject.ts)
  clear?: () => void // a selection inside the page (a box of a plan): the chip's General drops it
  basic: boolean
  ask?: { q: string; on: boolean; set: (on: boolean) => void }
  stop?: ReactNode
  held?: string
  box: ReactNode
  place: string // the slide and pane: a change of tab refocuses the box
  nav?: PageNav
  /** the "agent watch" (a later stage fills it): a quiet strip of live lines left of the box, only while the agent works where you
   *  are not looking. Drawn in the dock row's reserved left slot (.dock-watch), never moving the box. */
  watch?: ReactNode
}

/** What the shell can go to (the dock reads it for slash navigation and the router's whitelist). */
export type ShellNav = {
  dest: string
  prs: { id: string; title?: string }[]
  tickets: { id: string; title?: string }[]
  dests: { id: string; label: string }[]
  settings: { id: string; label: string }[]
  hasList: boolean // an item is open and the list can be gone back to
  openPr?: string
  openTicket?: string
  goPr: (id: string) => void
  goTicket: (id: string) => void
  goDest: (id: string, arg?: string) => void
  openSettings: (page?: string) => void
  toList: () => void
  /** the way back to where you are now, made before a move */
  here: () => () => void
}
