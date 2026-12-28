// A note on a box of the Board, as a record Concierge owns (state.notes): yours, written on the box you are on and
// held until you send the held ones to the agent together, or the agent's own, written into its closing block (its
// `notes` field). The agent answers a note of yours there too: how it stands and one line. A note stays until you
// remove it. Private to Concierge: nothing here is posted to GitHub or the tracker.
import { randomBytes } from 'node:crypto'
import { closingBlock } from './closingBlock.ts'

export const NOTE_WORDS = ['done', 'answered', 'needs-you'] as const
export type NoteWord = (typeof NOTE_WORDS)[number]
export type Note = {
  id: string
  pr: string
  box: string // the box's key on the map ("solution/process/3")
  title?: string // its name when the note was written: said to the agent, and shown if the box is gone
  by: 'you' | 'agent'
  text: string
  at: string
  sentAt?: string // yours: when it went to the agent (none: held)
  answer?: { state: NoteWord; text?: string; at: string }
}
export type Ledger = Record<string, Note>

const clean = (s: unknown, most: number) => (typeof s === 'string' ? s.trim().slice(0, most) : '')
const newId = () => randomBytes(6).toString('hex')

/** Your note on a box, held. Returns its id, or undefined when there is nothing to say. */
export function addNote(
  ledger: Ledger,
  pr: string,
  box: string,
  title: string | undefined,
  text: string,
  now = new Date(),
) {
  const said = clean(text, 2000),
    at = clean(box, 200)
  if (!said || !at) return undefined
  const id = newId()
  ledger[id] = {
    id,
    pr,
    box: at,
    ...(clean(title, 120) && { title: clean(title, 120) }),
    by: 'you',
    text: said,
    at: now.toISOString(),
  }
  return id
}
/** A note taken off the Board: yours or the agent's, sent or not. */
export function dropNote(ledger: Ledger, pr: string, id: string): string | undefined {
  if (ledger[id]?.pr !== pr) return undefined
  delete ledger[id]
  return id
}
export const heldOf = (ledger: Ledger, pr: string) =>
  Object.values(ledger).filter((n) => n.pr === pr && n.by === 'you' && !n.sentAt)

const where = (n: Pick<Note, 'box' | 'title'>) => `box "${n.box}"${n.title ? ` (${n.title})` : ''}`
/** The held notes of a PR as one message for its agent, each with its id and its box; they are marked sent. `only`: that
 *  one alone goes (an answer you gave to a question of the Board), the others stay held. */
export function sendHeld(
  ledger: Ledger,
  pr: string,
  now = new Date(),
  only?: string,
): { text: string; ids: string[]; count: number } | undefined {
  const held = heldOf(ledger, pr)
    .filter((n) => !only || n.id === only)
    .sort((a, b) => a.at.localeCompare(b.at))
  if (!held.length) return undefined
  const lines = held.map((n) => `- note ${n.id} on ${where(n)}: ${n.text.replace(/\s*\n\s*/g, ' ')}`)
  for (const n of held) n.sentAt = now.toISOString()
  const of = `#${pr.split('#')[1]}`
  if (only)
    return {
      text: `My answer to a question on the Board of ${of}, asked in the words of the business. Take it into account; change code only if it says so. In your closing block's "notes" field say how it stands, by its id.\n\n${lines[0]}`,
      ids: [only],
      count: 1,
    }
  return {
    text: `My notes on the Board of ${of}, all of them together. Each is about one box of the map (a part of this change). Read every one before you act: one can change what is right for another. Do what each asks, or answer it. In your closing block's "notes" field say how each stands, by its id.\n\n${lines.join('\n')}`,
    ids: held.map((n) => n.id),
    count: held.length,
  }
}
/** The words that ask the agent for its own notes on a box. */
export const askFor = (pr: string, box: string, title?: string) =>
  `Write your notes on ${where({ box, title })} of #${pr.split('#')[1]}'s map: what a person working on this part should know that the box does not say (a risk, an assumption you made, something left to check, where it could break). At most four, one or two plain sentences each, concrete. Put them in your closing block's "notes" field, each with "box":"${box}". Change no code for this.`

export type Said = { pr?: number; id?: string; box?: string; text?: string; state?: NoteWord }
/** The `notes` field of a final message's deck-next block: answers to your notes (by id) and notes of its own (by box). */
export function notesIn(message: string): Said[] {
  const list = closingBlock(message)?.fields?.notes
  if (!Array.isArray(list)) return []
  return list.slice(0, 40).flatMap((x): Said[] => {
    const id = clean(x?.id, 40),
      box = clean(x?.box, 200),
      text = clean(x?.text ?? x?.summary, 600),
      state = String(x?.state ?? '')
        .toLowerCase()
        .replace(/[\s_]+/g, '-') as NoteWord,
      pr = Number(x?.pr)
    const said = {
      ...(Number.isInteger(pr) && pr > 0 && { pr }),
      ...(text && { text }),
      ...(NOTE_WORDS.includes(state) && { state }),
    }
    if (id) return said.state ? [{ id, ...said }] : []
    return box && text ? [{ box, ...said }] : []
  })
}
/** Writes what the agent said into the ledger: an answer on a note of yours, or a note of its own on a box (the same
 *  words on the same box are not written twice). `only`: the PR number a single PR's run may speak for. Returns the ids. */
export function applyNotes(
  ledger: Ledger,
  repo: string,
  list: Said[],
  o: { only?: number } = {},
  now = new Date(),
): string[] {
  const ids: string[] = []
  for (const s of list) {
    const n = o.only ?? s.pr
    if (!n || (o.only && s.pr && s.pr !== o.only)) continue
    const pr = `${repo}#${n}`
    if (s.id) {
      const note = ledger[s.id]
      if (!note || note.pr !== pr || note.by !== 'you' || !s.state) continue
      note.answer = { state: s.state, ...(s.text && { text: s.text }), at: now.toISOString() }
      ids.push(note.id)
    } else if (s.box && s.text) {
      if (Object.values(ledger).some((x) => x.pr === pr && x.box === s.box && x.by === 'agent' && x.text === s.text))
        continue
      const id = newId()
      ledger[id] = { id, pr, box: s.box, by: 'agent', text: s.text, at: now.toISOString() }
      ids.push(id)
    }
  }
  return ids
}
export type NoteView = Pick<Note, 'id' | 'box' | 'title' | 'by' | 'text' | 'at' | 'answer'> & { held?: true }
/** What a page reads of a PR's notes, oldest first. */
export function viewOf(ledger: Ledger, pr: string): NoteView[] | undefined {
  const out = Object.values(ledger)
    .filter((n) => n.pr === pr)
    .sort((a, b) => a.at.localeCompare(b.at))
    .map(({ id, box, title, by, text, at, answer, sentAt }) => ({
      id,
      box,
      ...(title && { title }),
      by,
      text,
      at,
      ...(answer && { answer }),
      ...(by === 'you' && !sentAt && { held: true as const }),
    }))
  return out.length ? out : undefined
}
/** What the agent is told about its closing block's `notes` field. */
export const NOTES_NOTE = `notes: notes on boxes of the Board's map. To answer a note the person sent you, name it by its id and say how it stands: [{"id":"a1b2c3d4e5f6","state":"done","text":"Renamed it and updated both callers."}] (state: done, answered or needs-you; text: one or two plain sentences). To leave a note of your own on a box, name the box by the key you were given: [{"box":"solution/process/3","text":"Assumes the seat exists; a deleted seat throws here."}]. Notes stay in Concierge: they are never posted.`
