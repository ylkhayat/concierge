// What Concierge owes an agent, kept until a session takes it. A wake (a watch that held, a job's result, a go's
// results) was a call that either reached the run or was gone: when the run had no session any more, or its ticket was
// busy for a moment, the text was lost. A watch's result sat undelivered for six and a half hours that way, until a
// restart happened to read the watch again. So every wake is written here first (state.outbox, saved with the rest)
// and removed only when it reached a session or started a run; what is left is tried again. Pure over the record.
import { createHash } from 'node:crypto'

export type Owed = { id: string; key: string; text: string; at: string }
export type Outbox = Record<string, Owed>

const KEEP = 86_400_000 // a day: what nobody took by then is about a state of things long gone
const idOf = (key: string, text: string) => createHash('sha256').update(`${key}\n${text}`).digest('hex').slice(0, 16)
const sweep = (box: Outbox, now: number) => {
  for (const [id, o] of Object.entries(box)) if (now - Date.parse(o.at) > KEEP) delete box[id]
}

/** Owe `key` this text: its id. The same text to the same key is owed once (it keeps its first time). */
export function add(box: Outbox, key: string, text: string, at = new Date().toISOString()): string {
  sweep(box, Date.parse(at))
  const id = idOf(key, text)
  box[id] ??= { id, key, text, at }
  return id
}
/** What is still owed (to `key`, or to anyone), oldest first; entries a day old are dropped. */
export function due(box: Outbox, key?: string, now = Date.now()): Owed[] {
  sweep(box, now)
  return Object.values(box)
    .filter((o) => key === undefined || o.key === key)
    .sort((a, b) => a.at.localeCompare(b.at))
}
/** A session took it (or a run started with it): no longer owed. */
export function taken(box: Outbox, id: string): boolean {
  const had = id in box
  delete box[id]
  return had
}
