// The chat box on the Skills pages (next/dock/verbs.ts). What is asked is the cursor's to answer on the page (next/cursor): only an
// instruction does work here (pick.ts `instructs`, a rule). On a skill it edits that skill, in place: the edits join its Change
// column. It becomes a change of its own (server/skillChange.ts) only when it is about several skills or a whole source; on a
// change, words are the note for its redraft. `/change <words>` drafts one from any page. The sources are
// the server's to pick from the words (pickSources). What the box says and the decision (chat.test.ts); the write is
// Change.tsx's (sendChange).
import { asks, instructs } from '../../next/cursor/pick.ts'
import type { Submit } from '../../next/dock/hooks.ts'
import type { Subject, Suggest, Verbs } from '../../next/dock/verbs.ts'

/** What the Skills view has open, or selected: a source (its name in the list, clicked) scopes a draft to that source. */
export type Here = {
  skill?: string
  change?: { id: string; status: string; title?: string }
  source?: { key: string; name: string }
  others?: boolean // the skill or source is someone else's: asked about, never changed
}
export type Ask =
  | { kind: 'draft'; instruction: string; focus?: string; sources?: string[] }
  | { kind: 'redraft'; id: string; note: string }
  | { kind: 'edit'; skill: string; wish: string }
  | { kind: 'sync'; source: string }

/** "sync it now", "check for updates": the source's sync (the Check for updates action), not a change */
const SYNC = /^(sync|resync|fetch|update|check for updates)(\s+(it|now|the source))*[.!]?$/i

const SAY_OTHERS = 'It is someone else’s: fork it into yours to change it'
const SAY_CHANGE = 'Say the change after it, for example “/change move everything about crit into its own skill”'
/** `/change <words>`, on any page: a draft (from the skill open on Skills), or why not. Not the command: undefined. */
export function commandAsk(text: string, here?: Here): Ask | { error: string } | undefined {
  const m = /^\/change(?:\s+([\s\S]*))?$/i.exec(text.trim())
  if (!m) return undefined
  const w = (m[1] ?? '').trim()
  return w
    ? { kind: 'draft', instruction: w, ...(here?.skill && !here.others && { focus: here.skill }) }
    : { error: SAY_CHANGE }
}

/** Words that reach past the skill open: another skill made or named, several, a source. (`names`: the skills there are.) */
const WIDE =
  /\b(?:(?:its|their|an?) own skill|(?:new|separate|another|other|different|every|each|both|all(?: (?:the|my|our))?) skills?|across|everywhere|skills)\b/i
export const wide = (text: string, skill: string, names: string[] = []) =>
  WIDE.test(text) ||
  names.some(
    (n) =>
      n !== skill &&
      n.length > 2 &&
      new RegExp(`(?<![\\w-])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i').test(text),
  )

/** Plain words on a Skills page: an instruction for the skill open (in place), or across skills (a draft); a redraft's note on a
 *  change; undefined for what is asked, or is no clear instruction: the cursor answers it. */
export function wordsAsk(text: string, here?: Here, names?: string[]): Ask | { error: string } | undefined {
  const t = text.trim()
  if (!t || t.startsWith('/')) return undefined
  const c = here?.change
  if (asks(t)) return undefined
  if (c && c.status !== 'committed') {
    if (c.status === 'drafting') return { error: 'It is drafting: say the note when the draft is in' }
    return { kind: 'redraft', id: c.id, note: t }
  }
  if (here?.source) {
    if (SYNC.test(t)) return { kind: 'sync', source: here.source.key }
    if (!instructs(t)) return undefined
    if (here.others) return { error: SAY_OTHERS }
    return { kind: 'draft', instruction: t, sources: [here.source.key] }
  }
  if (!instructs(t)) return undefined
  if (here?.others) return { error: SAY_OTHERS }
  if (here?.skill && !wide(t, here.skill, names)) return { kind: 'edit', skill: here.skill, wish: t }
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
      : here?.others && (here.skill ?? here.source)
        ? `Ask about ${here.skill ?? here.source!.name}`
        : here?.skill
          ? `Ask about ${here.skill}, or change it: “shorten its first steps”`
          : here?.source
            ? `Ask about ${here.source.name}, or change it: “move everything about crit into its own skill”`
            : 'Ask about your skills, or change them: “move everything about crit into its own skill”'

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
        ...(here.others
          ? []
          : [
              {
                id: 'source-move',
                label: 'Move a skill here',
                hint: `a change, in ${here.source.name} only`,
                fill: `move into ${here.source.name}: `,
              },
            ]),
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
      : here?.skill && here.others
        ? []
        : [
            ...(here?.skill
              ? [
                  {
                    id: 'ask-weak',
                    label: 'What holds it back',
                    hint: 'shown on the page',
                    fill: 'what holds its score back?',
                  },
                  {
                    id: 'ask-cost',
                    label: 'Where its money goes',
                    hint: 'shown on the page',
                    fill: 'where does its money go?',
                  },
                ]
              : []),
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

export type Send = (a: Exclude<Ask, { kind: 'sync' | 'edit' }>) => Promise<{ id?: string }>
type Io = { say: (m: string, tone?: 'move' | 'hint') => void; send: Send; go?: () => void; sync?: Sync; edit?: Edit }
export type Sync = (source: string) => Promise<unknown>
export type Edit = (wish: string) => Promise<unknown>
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
  if (a.kind === 'edit') {
    const edit = io.edit
    return edit
      ? {
          kind: 'consume',
          clear: true,
          run: () => {
            io.say(`Editing ${a.skill}: the edits show under Change`)
            void edit(a.wish).catch((e: Error) => io.say(e.message, 'hint'))
          },
        }
      : { kind: 'consume', clear: false, run: () => io.say('It cannot be edited just now', 'hint') }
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
  more: { sync?: Sync; edit?: Edit; clear?: () => void; names?: string[] } = {},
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
    const a = wordsAsk(text, here, more.names)
    return a && submitOf(a, { say, send, sync: more.sync, edit: more.edit })
  },
})
