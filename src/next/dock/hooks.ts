// What the dock hands the composer inside it (components/NextSteps.tsx): the navigation it can do, and the decision on a submit.
import { createContext, type ReactNode } from 'react'
import type { NavAction, NavCtx } from './nav.ts'
import type { Said } from './subject.ts'
import type { Peek } from './to.ts'
import type { Suggest } from './verbs.ts'

/** What a submit does before the words would go to the agent: nothing (send them), take them as a move (consume), or move and
 *  send (both). `run` makes the move; `offer` shows the one-tap chip after a send. `desk`: they go through the front desk, and
 *  Send answers for it (the words stay in the box until it has them). Decided synchronously, on Enter. */
export type Submit =
  | { kind: 'send'; offer?: () => void }
  | { kind: 'consume'; run: () => void; clear: boolean }
  | { kind: 'both'; run: () => void }
  | { kind: 'desk'; send: () => Promise<unknown> }

export type DockHooks = {
  nav: NavCtx
  go: (a: NavAction) => void
  /** `to`: the journey the person chose for this message */
  submit: (text: string, o: { answering: boolean; to?: string }) => Submit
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
  /** whether the server has one is not known yet: the box keeps the To line's room and says nothing in it */
  reading?: boolean
  desk?: {
    tab: (back: boolean) => boolean
    receipt?: ReactNode
    held?: ReactNode
    /** who the words being typed are for (to.ts), read by the same rules as `submit`; and the open item's own journey */
    peek: (text: string, o: { answering: boolean }) => Peek
    here?: string
    /** words for the open item while its agent is in the middle of a run: they wait there until it stops */
    hold: (text: string) => Promise<unknown>
    /** words wait for the open item's agent now */
    waits: boolean
    /** why the last message, already out of the box, did not go; its words are back in the box */
    failed?: string
    /** the line over the box: the words that wait (ChatFrame.tsx puts it there) */
    over?: ReactNode
  }
}
export const DockHooksContext = createContext<DockHooks | undefined>(undefined)
