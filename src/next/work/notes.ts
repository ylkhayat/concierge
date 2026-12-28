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
/** What became of your answer to a question of the Domain page, as its card says it. `agent`: there is one to send it to. */
export function answerStands(n: Pick<BoxNote, 'held' | 'answer'>, agent: boolean): { sent: boolean; words: string } {
  if (!agent) return { sent: false, words: 'Kept as a note' }
  if (n.held) return { sent: false, words: 'Kept as a note, not sent yet' }
  return {
    sent: true,
    words: n.answer
      ? `${NOTE_WORD[n.answer.state] ?? n.answer.state}${n.answer.text ? `: ${n.answer.text}` : ''}`
      : 'Sent to its agent',
  }
}
/** How many notes a box holds, its own and those on the boxes inside it. */
export const notesAt = (list: readonly BoxNote[], key: string) =>
  list.filter((n) => n.box === key || n.box.startsWith(`${key}/`)).length

/** Which boxes' notes are open on the board (several at once), and the way to open or close one: a click on a card opens
 *  its notes, the pin on a box does too. */
export type NotesOpen = { open: ReadonlySet<string>; set: (box: string, on: boolean) => void }
export const NotesOpenCtx = createContext<NotesOpen | undefined>(undefined)

/** The room a card's open notes need inside it, in px: the row to write in with the line under it, and each note by its lines (the list
 *  scrolls inside past the cap, so a long thread never makes a card as tall as the board). */
export const NOTE_ROW = 84,
  NOTES_MOST = 220
export function roomFor(list: readonly BoxNote[], box: string): number {
  const lines = (x: string | undefined, lead: number) => (x ? Math.ceil((x.length + lead) / 38) : 0)
  const here = list.filter((x) => x.box === box)
  const each = here.map((x) => (lines(x.text, 6) + lines(x.answer?.text, 10)) * 18 + 30)
  const more = notesAt(list, box) > here.length ? 22 : 0
  return NOTE_ROW + Math.min(NOTES_MOST, each.reduce((a, b) => a + b, 0) + more)
}
