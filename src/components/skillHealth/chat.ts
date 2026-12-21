// The chat box on the Skills pages (next/dock/verbs.ts): it is the way into a change across skills (server/skillChange.ts), so
// the pages need no button or field of their own for it. On the Overview or a list, words draft a change; on a skill, a change
// from that skill; on a change, they are the note for its redraft. `/change <words>` drafts one from any page. The sources are
// the server's to pick from the words (pickSources). What the box says and the decision (chat.test.ts); the write is
// Change.tsx's (sendChange).
import type { Submit } from '../../next/dock/hooks.ts'
import type { Subject, Suggest, Verbs } from '../../next/dock/verbs.ts'

/** What the Skills view has open, or selected: a source (its name in the list, clicked) scopes a draft to that source. */
export type Here = {
  skill?: string
  change?: { id: string; status: string; title?: string }
  source?: { key: string; name: string }
}
export type Ask =
  | { kind: 'draft'; instruction: string; focus?: string; sources?: string[] }
  | { kind: 'redraft'; id: string; note: string }
  | { kind: 'sync'; source: string }

/** "sync it now", "check for updates": the source's sync (the Check for updates action), not a change */
const SYNC = /^(sync|resync|fetch|update|check for updates)(\s+(it|now|the source))*[.!]?$/i

const SAY_CHANGE = 'Say the change after it, for example “/change move everything about crit into its own skill”'
/** `/change <words>`, on any page: a draft (from the skill open on Skills), or why not. Not the command: undefined. */
export function commandAsk(text: string, here?: Here): Ask | { error: string } | undefined {
  const m = /^\/change(?:\s+([\s\S]*))?$/i.exec(text.trim())
  if (!m) return undefined
  const w = (m[1] ?? '').trim()
  return w ? { kind: 'draft', instruction: w, ...(here?.skill && { focus: here.skill }) } : { error: SAY_CHANGE }
}

/** Plain words on a Skills page: a redraft's note on a change, else a draft (from the skill open). */
export function wordsAsk(text: string, here?: Here): Ask | { error: string } | undefined {
  const t = text.trim()
  if (!t || t.startsWith('/')) return undefined
  const c = here?.change
  if (c && c.status !== 'committed') {
    if (c.status === 'drafting') return { error: 'It is drafting: say the note when the draft is in' }
    return { kind: 'redraft', id: c.id, note: t }
  }
  if (here?.source) {
    if (SYNC.test(t)) return { kind: 'sync', source: here.source.key }
    return { kind: 'draft', instruction: t, sources: [here.source.key] }
  }
  return { kind: 'draft', instruction: t, ...(here?.skill && { focus: here.skill }) }
}

/** Esc on the Skills page (outside the box and fields): narrow, a skill open goes back to the list; wide, a skill or source selected
 *  is dropped (the chat box then talks to Skills in general); else nothing is Esc's here. */
export const escapeOf = (s: { beside: boolean; pane: 'list' | 'detail'; skill?: string; source?: unknown }) =>
  !s.beside && s.pane === 'detail' ? 'list' : s.beside && (s.skill || s.source) ? 'clear' : undefined

/** What the box talks to on Skills, as a click set it: a change open, a skill open, a source selected; none is Skills in general. */
export const subjectOf = (here?: Here): Subject | undefined =>
  here?.change
    ? { kind: 'change', id: here.change.id, label: `Change: ${here.change.title ?? 'drafting'}` }
    : here?.skill
      ? { kind: 'skill', id: here.skill, label: here.skill }
      : here?.source
        ? { kind: 'source', id: here.source.key, label: here.source.name }
        : undefined

export const placeholderOf = (here?: Here) =>
  here?.change?.status === 'drafting'
    ? 'Drafting: a note for the redraft once it is in'
    : here?.change && here.change.status !== 'committed'
      ? 'A note for the redraft: “keep the examples in review-pr”'
      : here?.skill
        ? `Change ${here.skill} and the skills around it: “move its crit part into its own skill”`
        : here?.source
          ? `Change ${here.source.name}: “move everything about crit into its own skill”`
          : 'Change your skills: “move everything about crit into its own skill”'

export const suggestOf = (here?: Here): Suggest[] =>
  !here?.change && !here?.skill && here?.source
    ? [
        { id: 'source-sync', label: 'Sync it now', hint: 'fetch it and check what changed', fill: 'sync it now' },
        {
          id: 'source-upstream',
          label: 'What changed upstream',
          hint: 'the assistant reads it',
          fill: `? what changed upstream in ${here.source.name}`,
        },
        {
          id: 'source-move',
          label: 'Move a skill here',
          hint: `a change, in ${here.source.name} only`,
          fill: `move into ${here.source.name}: `,
        },
      ]
    : here?.change && here.change.status !== 'committed'
      ? [
          {
            id: 'redraft-keep',
            label: 'Keep a passage',
            hint: 'a note for the redraft',
            fill: 'keep the examples in ',
          },
          { id: 'redraft-leave', label: 'Leave a skill alone', hint: 'a note for the redraft', fill: 'leave out ' },
        ]
      : [
          {
            id: 'change-split',
            label: 'Split out a part',
            hint: 'into a skill of its own',
            fill: here?.skill ? `move the part of ${here.skill} about ` : 'move everything about ',
          },
          { id: 'change-shorten', label: 'Shorten', hint: 'fewer tokens a load', fill: 'shorten ' },
        ]

/** A change to open on Skills once it is drafted: the view takes it when it shows (it may be another page's command). */
let wanted: string | undefined
const subs = new Set<() => void>()
export const opening = {
  want(id: string) {
    wanted = id
    for (const s of subs) s()
  },
  take() {
    const id = wanted
    wanted = undefined
    return id
  },
  subscribe(f: () => void) {
    subs.add(f)
    return () => void subs.delete(f)
  },
}

export type Send = (a: Exclude<Ask, { kind: 'sync' }>) => Promise<{ id?: string }>
type Io = { say: (m: string, tone?: 'move' | 'hint') => void; send: Send; go?: () => void; sync?: Sync }
export type Sync = (source: string) => Promise<unknown>
/** What the box does with an ask: say it, write it, then open the change (on Skills, after `go` when typed elsewhere). */
export function submitOf(a: Ask | { error: string }, io: Io): Submit {
  if ('error' in a) return { kind: 'consume', clear: false, run: () => io.say(a.error, 'hint') }
  if (a.kind === 'sync') {
    const sync = io.sync
    return sync
      ? {
          kind: 'consume',
          clear: true,
          run: () => {
            io.say('Syncing the source: fetched now and checked')
            void sync(a.source).catch((e: Error) => io.say(e.message, 'hint'))
          },
        }
      : { kind: 'consume', clear: false, run: () => io.say('Sync it from Skills', 'hint') }
  }
  const send = io.send
  return {
    kind: 'consume',
    clear: true,
    run: () => {
      io.say(a.kind === 'draft' ? 'Drafting the change across skills' : 'Redrafting with your note')
      void send(a).then(
        (c) => {
          if (a.kind === 'draft' && c.id) {
            io.go?.()
            opening.want(c.id)
          }
        },
        (e: Error) => io.say(e.message, 'hint'),
      )
    },
  }
}

/** The Skills view's verbs for the dock: what is selected (a click: a source, a skill, a change) and what words do with it. */
export const skillsVerbs = (
  here: Here,
  say: Io['say'],
  send: Send,
  more: { sync?: Sync; clear?: () => void } = {},
): Verbs => ({
  dest: 'skills',
  subject: subjectOf(here),
  clear: subjectOf(here) ? more.clear : undefined,
  placeholder: placeholderOf(here),
  suggest: suggestOf(here),
  command: (text) => {
    const a = commandAsk(text, here)
    return a && submitOf(a, { say, send })
  },
  words: (text) => {
    const a = wordsAsk(text, here)
    return a && submitOf(a, { say, send, sync: more.sync })
  },
})
