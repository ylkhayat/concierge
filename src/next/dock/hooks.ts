// What the dock hands the composer inside it (components/NextSteps.tsx): the navigation it can do, and the decision on a submit.
import { createContext, type ReactNode } from 'react'
import type { NavAction, NavCtx } from './nav.ts'
import type { Said } from './subject.ts'
import type { Suggest } from './verbs.ts'

/** What a submit does before the words would go to the agent: nothing (send them), take them as a move (consume), or move and
 *  send (both). `run` makes the move; `offer` shows the one-tap chip after a send. Decided synchronously, on Enter. */
export type Submit =
  | { kind: 'send'; offer?: () => void }
  | { kind: 'consume'; run: () => void; clear: boolean }
  | { kind: 'both'; run: () => void }

export type DockHooks = {
  nav: NavCtx
  go: (a: NavAction) => void
  submit: (text: string, o: { answering: boolean }) => Submit
  /** the box when no page has registered: words are not sent anywhere, only slash moves work */
  local?: string
  /** "Send to: Conductor" (src/next/conductor): whether it is the target, switching it, and what the box says then */
  conductor?: { on: boolean; set: (on: boolean) => void; placeholder: string; draft: string }
  /** rows of the slash list that fill the box: the page's own suggestions (verbs.ts) and the commands of the shell's */
  suggest?: Suggest[]
  /** the agent of this page is at work: what it is doing in plain words and since when (the status slot says it, quietly) */
  working?: { words: string; since?: string }
  /** what the box talks to (subject.ts: only a click sets it), and the way back to the page in general (none: it is) */
  subject?: { said: Said; general?: () => void }
  /** the front desk (desk.ts), on a server that has one: Tab in the text field walks the agents (false: the key is the
   *  browser's), the receipt of the words just routed, and the message held here until the person says where it goes */
  desk?: { tab: (back: boolean) => boolean; receipt?: ReactNode; held?: ReactNode }
}
export const DockHooksContext = createContext<DockHooks | undefined>(undefined)
