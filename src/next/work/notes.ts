// Notes on the Board's boxes (server/notes.ts): the page that owns the pull request gives the notes and where their
// routes are; the Board's own controls make the writes. A note of yours is held until the held ones are sent to the
// agent together; the agent answers each, and leaves notes of its own when asked.
import { createContext } from 'react'

export type BoxNote = {
  id: string
  box: string
  title?: string
  by: 'you' | 'agent'
  text: string
  at: string
  held?: true
  answer?: { state: string; text?: string; at: string }
}
export type Notes = {
  list: BoxNote[]
  held: number // yours that wait to be sent, on every box
  at: string // where the routes are: /prs/<id>/notes
  agent: boolean // an agent can be sent them and asked for its own (your own pull request)
}
export const NotesCtx = createContext<Notes | undefined>(undefined)
/** The agent's answer on a note, in the page's words. */
export const NOTE_WORD: Record<string, string> = { done: 'Done', answered: 'Answered', 'needs-you': 'Needs you' }
/** How many notes a box holds, its own and those on the boxes inside it. */
export const notesAt = (list: BoxNote[], key: string) =>
  list.filter((n) => n.box === key || n.box.startsWith(`${key}/`)).length

/** Which boxes' notes are open on the board (several at once), and the way to open or close one: a click on a card opens
 *  its notes, the pin on a box does too. */
export type NotesOpen = { open: ReadonlySet<string>; set: (box: string, on: boolean) => void }
export const NotesOpenCtx = createContext<NotesOpen | undefined>(undefined)
