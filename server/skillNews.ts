// What the Inbox's Skills section lists beside the plans that are ready: a skill held before any run uses it, until you
// allow it, and what Concierge changed in your choice of skills by itself (a skill you picked is gone, a source can't be
// reached), until you have read it.
import { randomUUID } from 'node:crypto'
import { stale } from './live.ts'
import { save, state } from './store.ts'
import { healthStore, type Held } from './skillHealthStore.ts'

export type SkillNote = { id: string; at: string; title: string; text: string }
export type SkillNews = SkillNote & { skill?: string } // skill: held, opened to decide; else it is read and gone

const KEEP = 5
/** Said until it is read; the same words are one. */
export function skillNote(title: string, text: string) {
  const had = state.skillNotes ?? []
  if (had.some((n) => n.text === text)) return
  state.skillNotes = [{ id: randomUUID(), at: new Date().toISOString(), title, text }, ...had].slice(0, KEEP)
  save('skillNotes')
  stale('/skills/ready')
}
export function readSkillNote(id: string) {
  state.skillNotes = state.skillNotes?.filter((n) => n.id !== id)
  save('skillNotes')
}
export const skillNews = (held: Record<string, Held> = healthStore().held): SkillNews[] => [
  ...Object.values(held).map((h) => ({
    id: `held:${h.name}`,
    at: h.at,
    title: `${h.name} is held: no run uses it until you allow it`,
    text: h.why.join('; '),
    skill: h.name,
  })),
  ...(state.skillNotes ?? []),
]
