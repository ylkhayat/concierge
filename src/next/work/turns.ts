// Your turns on a review thread (server/threads.ts): the page that owns the pull request says where its
// thread routes are; the Board's own controls make the writes. A turn is held until the turns are sent to the agent together.
import { createContext } from 'react'

export type Turns = {
  held: number // how many turns wait, on every thread of the pull request
  at: string // where its thread routes are: /prs/<id>/threads
}
export const TurnsCtx = createContext<Turns | undefined>(undefined)
/** The agent's conclusion in the page's words. */
export const CONCLUDED: Record<string, string> = {
  fixed: 'Fixed',
  answered: 'Answered',
  'wont-fix': "Won't fix",
  'needs-you': 'Needs you',
  open: 'Still open',
}
