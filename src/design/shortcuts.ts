// Every shortcut of the app, said once. A control's `keys`, the ? sheet, the badges while ⌘ / Ctrl is held and the kit all
// read `K` from here, so none can name a key that moved; shortcuts.test.ts fails on a key string in src/ that is not here,
// on two shortcuts that can be live together on one key, and on a combination the browser or the system owns.
//
// The rule: ONE VERB PER KEY. j / k move, [ / ] go to the sibling, g x goes to a place, Esc steps out, Enter opens or
// sends, / finds. A key may be used again in a narrower context only as the same verb on that context's thing ("[" is the
// pane beside on an item, the day beside in Standup). Contexts nest, and the innermost wins:
//
//   everywhere ⊃ list ⊃ item ⊃ board        chat (typing in the chat box) and dialog (a dialog, a sheet, a menu is open)
//                                            stand beside them: a letter there is text, or the dialog's
//
// `page` narrows a context to one page (Standup, Agents, …): two pages are never on screen together. `typing: true` means
// it also answers while a field has the focus (a combination, never a bare letter).
//
// Adding one: a line in DEFS, the handler where the key acts, `keys={K.id}` on its control. The test says what collides.
// Pure: no DOM, no React.
import { parseAlternatives, parseKeys } from './keys.ts'

export type Where = 'everywhere' | 'list' | 'item' | 'board' | 'chat' | 'dialog'
export type Verb =
  | 'move' // to the next / previous of the things here
  | 'sibling' // to the one beside (a pane, a day)
  | 'go' // to a named place
  | 'out' // step out, close, let go
  | 'open' // open or press the thing you are on
  | 'send'
  | 'find'
  | 'write'
  | 'menu'
  | 'toggle'
  | 'stop'
  | 'drop'
  | 'copy'
  | 'help'
  | 'new'
  | 'undo'
  | 'play'
  | 'pin'
  | 'fit'
  | 'zoom' // the map nearer or farther
  | 'pan' // the map under the field
  | 'lens'
  | 'reorder'
  | 'text' // a character with a meaning in the text being typed

export type Shortcut = {
  /** as Kbd reads it: "g 1" one after the other, "mod+k" together, "j / k" alternatives */
  keys: string
  /** what it does, in few words */
  does: string
  verb: Verb
  where: Where
  /** only on this page of the context */
  page?: string
  /** also while typing in a field */
  typing?: boolean
}

/** What contains what: the innermost context wins. */
export const PARENT: Record<Where, Where | undefined> = {
  everywhere: undefined,
  list: 'everywhere',
  item: 'list',
  board: 'item',
  chat: 'everywhere',
  dialog: 'everywhere',
}

const d = (
  keys: string,
  does: string,
  verb: Verb,
  where: Where,
  more: Pick<Shortcut, 'page' | 'typing'> = {},
): Shortcut => ({ keys, does, verb, where, ...more })
const TYPING = { typing: true }

const DEFS = {
  // ── everywhere ────────────────────────────────────────────────────────────────────────────────────────────────────
  palette: d('mod+k', 'Jump anywhere, run a command', 'find', 'everywhere', TYPING),
  help: d('?', 'These shortcuts', 'help', 'everywhere'),
  goInbox: d('g i', 'Inbox', 'go', 'everywhere'),
  goWork: d('g w', 'Work', 'go', 'everywhere'),
  goReview: d('g r', 'Work, the pull requests', 'go', 'everywhere'),
  goShip: d('g e', 'Work, the tickets', 'go', 'everywhere'),
  goAgents: d('g u', 'Agents', 'go', 'everywhere'),
  goStandup: d('g s', 'Standup', 'go', 'everywhere'),
  goSkills: d('g k', 'Skills', 'go', 'everywhere'),
  goCodebase: d('g c', 'Codebase map', 'go', 'everywhere'),
  goPlans: d('g p', 'Plans', 'go', 'everywhere'),
  goDesign: d('g m', 'Design, the map', 'go', 'everywhere'),
  goTokens: d('g t', 'Design, the tokens', 'go', 'everywhere'),
  goAlerts: d('g a', 'Alerts', 'go', 'everywhere'),
  goSettings: d('g ,', 'Settings', 'go', 'everywhere'),
  goRepoAll: d('g 0', 'Every repository', 'go', 'everywhere'),
  goRepo: d('g 1 / g 2 / g 3 / g 4 / g 5 / g 6 / g 7 / g 8 / g 9', 'The first … ninth repository', 'go', 'everywhere'),
  // between agents (the line at the foot of the list says where the keys went): from anywhere, a field included
  agentNext: d('alt+down', 'The next agent', 'move', 'everywhere', TYPING),
  agentPrev: d('alt+up', 'The previous agent', 'move', 'everywhere', TYPING),
  agentAsksNext: d('alt+shift+down', 'The next agent waiting on you', 'move', 'everywhere', TYPING),
  agentAsksPrev: d('alt+shift+up', 'The previous agent waiting on you', 'move', 'everywhere', TYPING),
  agentSwitch: d('alt+a', 'Look over the agents, from any page', 'open', 'everywhere', TYPING),

  // ── a list (the inbox, Work, and the pages that are a list) ───────────────────────────────────────────────────────
  listMove: d('j / k', 'Walk the list', 'move', 'list'),
  listMoveArrows: d('down / up', 'Walk the list', 'move', 'list'),
  listOpen: d('enter', 'Open the row you are on', 'open', 'list'),
  listFilter: d('/', 'Filter the list', 'find', 'list'),
  listOut: d('esc', 'Back to the list, clear the filter', 'out', 'list'),
  // the Inbox: the row you are on, without opening it (Enter presses its button there)
  inboxOpen: d('o', 'Open the row you are on', 'open', 'list', { page: 'inbox' }),
  inboxAside: d('e', 'Set it aside', 'drop', 'list', { page: 'inbox' }),
  inboxSnooze: d('h', 'Snooze it', 'drop', 'list', { page: 'inbox' }),
  inboxUndo: d('z', 'Bring back the last one put away', 'undo', 'list', { page: 'inbox' }),
  // Standup
  dayPrev: d('[', 'The day before', 'sibling', 'list', { page: 'standup' }),
  dayNext: d(']', 'The day after', 'sibling', 'list', { page: 'standup' }),
  dayToday: d('t', 'Today', 'go', 'list', { page: 'standup' }),
  standupCols: d('h / l', 'The column beside', 'move', 'list', { page: 'standup' }),
  standupColArrows: d('left / right', 'The column beside', 'move', 'list', { page: 'standup' }),
  standupCol: d('1 / 2 / 3', 'A column', 'go', 'list', { page: 'standup' }),
  standupPin: d('space', 'Pin a row', 'pin', 'list', { page: 'standup' }),
  standupCopy: d('c', 'Copy the standup', 'copy', 'list', { page: 'standup' }),
  standupSummary: d('s', 'The summary', 'open', 'list', { page: 'standup' }),
  // Agents
  agentsGraph: d('left / right / up / down', 'Move along the graph', 'move', 'list', { page: 'agents' }),
  agentsCrit: d('o', 'Open its pull request or ticket', 'open', 'list', { page: 'agents' }),
  agentsStop: d('x', 'Stop the selection (twice)', 'stop', 'list', { page: 'agents' }),
  // Plans
  planNew: d('n', 'New plan', 'new', 'list', { page: 'plans' }),
  planIdea: d('i', 'New idea', 'new', 'list', { page: 'plans' }),
  planUndo: d('mod+z', 'Undo a change', 'undo', 'list', { page: 'plans' }),
  planRedo: d('shift+mod+z', 'Redo a change', 'undo', 'list', { page: 'plans' }),
  // the alerts' list
  alertDone: d('e', 'Mark the alert done', 'drop', 'list', { page: 'alerts' }),

  // ── an open item (a pull request, a ticket, a stack) ──────────────────────────────────────────────────────────────
  paneActivity: d('1', 'Activity', 'go', 'item'),
  paneBoard: d('2', 'Board', 'go', 'item'),
  panePrev: d('[', 'The page before', 'sibling', 'item'),
  paneNext: d(']', 'The page after', 'sibling', 'item'),
  paneArrows: d('left / right', 'The page beside: Activity, then each page of the Board', 'sibling', 'item'),
  paneStack: d('s', 'The stack (again: close it)', 'open', 'item'),
  paneCheck: d('k', 'The findings to check', 'open', 'item', { page: 'pr' }),
  itemCrit: d('o', 'Open crit', 'open', 'item', { page: 'pr' }),
  itemResume: d('r', 'Resume the session in a terminal', 'open', 'item', { page: 'pr' }),
  itemGithub: d('g h', 'Open on GitHub', 'go', 'item', { page: 'pr' }),
  itemWrite: d('c', 'Write in the box', 'write', 'item'),
  itemMenu: d('.', 'The more menu', 'menu', 'item'),
  itemPrimary: d('enter', 'Press the main button', 'open', 'item'),
  itemPublish: d('p', 'Agents may publish, on or off', 'toggle', 'item'),
  itemFocus: d('z', 'Give the pane the room, or give it back', 'toggle', 'item'),
  itemOut: d('esc', 'Close the sheet, back to the list', 'out', 'item'),
  checkDrop: d('x', 'Drop or keep the finding', 'drop', 'item', { page: 'pr' }),
  checkMove: d('down / up', 'Walk the findings', 'move', 'item', { page: 'pr' }),

  // ── the Board of an item ──────────────────────────────────────────────────────────────────────────────────────────
  // ← and → on the Board, the first that applies: a tour's steps, the boxes once one is picked, the page beside
  boardStep: d(
    'right / left',
    'A tour’s steps; else the boxes, once one is picked; else the page beside',
    'move',
    'board',
  ),
  boardBoxes: d('down / up', 'From box to box', 'move', 'board'),
  boardStepLetters: d('l / h', 'The answer, step by step', 'move', 'board'),
  boardEnds: d('home / end', 'The first and the last step', 'move', 'board'),
  boardPlay: d('space', 'Play one case through it', 'play', 'board'),
  boardDiff: d('d', 'Open the diff', 'open', 'board'),
  boardFocus: d('f', 'Focus the box', 'fit', 'board'),
  boardFit: d('0', 'Fit the whole board', 'fit', 'board'),
  boardLens: d('b / t', 'Business or technical', 'lens', 'board'),
  boardOut: d('esc', 'Step out', 'out', 'board'),
  boardZoomIn: d('+ / =', 'Zoom in', 'zoom', 'board'),
  boardZoomOut: d('-', 'Zoom out', 'zoom', 'board'),
  boardPan: d('shift+left / shift+right / shift+up / shift+down', 'Move the map', 'pan', 'board'),

  // ── typing in the chat box ────────────────────────────────────────────────────────────────────────────────────────
  chatSend: d('enter', 'Send', 'send', 'chat', TYPING),
  chatLine: d('shift+enter', 'A new line', 'text', 'chat', TYPING),
  chatSlash: d('/', 'Actions and places', 'text', 'chat', TYPING),
  chatLink: d('@', 'Link a ticket or PR', 'text', 'chat', TYPING),
  chatAsk: d('?', 'Ask the assistant', 'text', 'chat', TYPING),
  chatAgentNext: d('tab', 'The next agent', 'move', 'chat', TYPING),
  chatAgentPrev: d('shift+tab', 'The previous agent', 'move', 'chat', TYPING),
  chatOut: d('esc', 'Back to the front desk, then leave the box', 'out', 'chat', TYPING),

  // ── a dialog, a sheet, a menu ─────────────────────────────────────────────────────────────────────────────────────
  dialogOut: d('esc', 'Close', 'out', 'dialog', TYPING),
  dialogMove: d('up / down', 'Move', 'move', 'dialog', TYPING),
  dialogOpen: d('enter', 'Open', 'open', 'dialog', TYPING),
  dialogFilter: d('/', 'Filter', 'find', 'dialog', { page: 'settings' }),
  accountOrder: d('alt+up / alt+down', 'Move an account in the fallback order', 'reorder', 'dialog', {
    page: 'settings',
  }),
  tourStep: d('left / right', 'Back and next in a tour', 'move', 'dialog', { page: 'tour' }),
} satisfies Record<string, Shortcut>

export type ShortcutId = keyof typeof DEFS
export const SHORTCUTS = DEFS as Record<ShortcutId, Shortcut>
/** The keys of each shortcut by its id: what a control is given (`keys={K.paneNext}`). */
export const K = Object.fromEntries(Object.entries(DEFS).map(([id, s]) => [id, s.keys])) as Record<ShortcutId, string>
/** "g" then a place's key: the places come from views.ts, so the chord is built, and checked against the registry by the test. */
export const go = (chord: string) => `g ${chord}`

/** One alternative, as the same string however it was written ("Esc", "escape", "⎋"; "⌘K", "mod+k"). */
export const norm = (alt: string): string =>
  parseKeys(alt, true)
    .map((c) => {
      const names = c.map((k) => k.name.toLowerCase())
      const mods = names.filter((n) => MOD.includes(n)).sort()
      return [...mods, ...names.filter((n) => !MOD.includes(n))].join('+')
    })
    .join(' ')
const MOD = ['alt', 'command', 'control', 'shift']
/** Every way to press a shortcut, normalised. */
export const waysOf = (keys: string): string[] => parseAlternatives(keys).map(norm)

const up = (w: Where): Where[] => (PARENT[w] ? [w, ...up(PARENT[w])] : [w])
/** Whether one context is the other or contains it. */
export const nested = (a: Where, b: Where) => up(a).includes(b) || up(b).includes(a)

/** Can both answer at one moment? Same or nested contexts, on the same page; and where one is typed text (the chat box),
 *  only what also answers while typing. A dialog covers the page: only its own keys, and those that answer while typing. */
export function liveTogether(a: Shortcut, b: Shortcut): boolean {
  if (a.page !== b.page) {
    if (a.page && b.page) return false
    // a page that is a list of its own (Standup, Agents) holds no item: an item's keys are not live on it
    const paged = a.page ? a : b,
      other = a.page ? b : a
    if (paged.where !== other.where && up(other.where).includes(paged.where)) return false
  }
  const closed = (x: Shortcut, y: Shortcut) => (x.where === 'chat' || x.where === 'dialog') && y.where !== x.where
  if (closed(a, b)) return !!b.typing && b.where === 'everywhere'
  if (closed(b, a)) return !!a.typing && a.where === 'everywhere'
  return nested(a.where, b.where)
}

export type Clash = { a: ShortcutId; b: ShortcutId; way: string; why: 'same context' | 'another verb' }
/** Every pair that shares a way to be pressed and can be live together: in one context and page (always a collision), or
 *  one inside the other (a narrower context, or one page of a context) with two different verbs: the inner would win, and
 *  the key would mean two things. Pure. */
export function clashes(all: Record<string, Shortcut> = SHORTCUTS): Clash[] {
  const out: Clash[] = []
  const ids = Object.keys(all) as ShortcutId[]
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) {
      const a = all[ids[i]],
        b = all[ids[j]]
      if (!liveTogether(a, b)) continue
      const wb = new Set(waysOf(b.keys))
      for (const way of waysOf(a.keys)) {
        if (!wb.has(way)) continue
        if (a.where === b.where && a.page === b.page) out.push({ a: ids[i], b: ids[j], way, why: 'same context' })
        else if (a.verb !== b.verb) out.push({ a: ids[i], b: ids[j], way, why: 'another verb' })
      }
    }
  return out
}

/** The keys that mean two different things somewhere in the app, live together or not (the rule is one verb per key). */
export function verbsOf(all: Record<string, Shortcut> = SHORTCUTS): Map<string, Set<Verb>> {
  const by = new Map<string, Set<Verb>>()
  for (const s of Object.values(all))
    for (const w of waysOf(s.keys)) by.set(w, (by.get(w) ?? new Set<Verb>()).add(s.verb))
  return by
}

// What the browser or the system owns: a page either never hears these or must not take them. As documented in
//   Chrome  https://support.google.com/chrome/answer/157179 (Windows & Linux, Mac)   read 2026-12-23
//   Safari  https://support.apple.com/guide/safari/cpsh003/mac                        read 2026-12-23
//   macOS   https://support.apple.com/en-us/102650                                    read 2026-12-23
//   Firefox https://support.mozilla.org/kb/keyboard-shortcuts-perform-firefox-tasks-quickly   NOT read (the page would
//           not load for a script): its lines below are from memory and marked (ff)
// `mod` is ⌘ on a Mac and Ctrl elsewhere; both are refused, on every platform. Not in the list on purpose: mod+k (Chrome on
// Windows searches from the address bar, but hands the key to the page first, and every app of this kind takes it) and
// mod+z (undo is the page's).
export const OWNED: string[] = [
  // tabs and windows: the page never hears these
  ...['t', 'w', 'n', 'shift+n', 'shift+t', 'q', 'm', 'h', 'shift+w'].map((k) => `mod+${k}`),
  ...['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => `mod+${k}`),
  ...['ctrl+tab', 'ctrl+shift+tab', 'ctrl+pageup', 'ctrl+pagedown', 'mod+alt+left', 'mod+alt+right', 'mod+`'],
  ...['mod+shift+[', 'mod+shift+]', 'mod+tab', 'alt+tab', 'mod+space', 'ctrl+space', 'ctrl+up', 'ctrl+down'],
  // history and the address bar
  ...['mod+[', 'mod+]', 'alt+left', 'alt+right', 'mod+left', 'mod+right', 'alt+home', 'mod+l', 'alt+d', 'f6', 'mod+e'],
  // the page as a whole: reload, find, print, save, zoom, source, bookmarks, history, downloads, settings
  ...['r', 'shift+r', 'f', 'g', 'shift+g', 'p', 's', 'o', 'u', 'd', 'j', 'y', ',', '0', '=', '-', 'shift+b'].map(
    (k) => `mod+${k}`,
  ),
  ...['mod+shift+j', 'mod+shift+delete', 'mod+up', 'mod+down', 'mod+alt+up', 'mod+alt+down'],
  ...['f1', 'f3', 'f5', 'f7', 'f11', 'f12', 'alt+f', 'alt+e'],
  // the developer tools
  ...['mod+alt+i', 'mod+shift+i', 'mod+shift+c', 'mod+alt+u', 'mod+alt+j', 'mod+shift+k' /* (ff) */],
  // the clipboard and the text itself
  ...['mod+c', 'mod+v', 'mod+x', 'mod+a'],
]
const OWNED_SET = new Set(OWNED.flatMap((o) => [norm(o), norm(o.replace('mod', 'ctrl'))]))
/** The ways of a shortcut that the browser or the system owns. */
export const owned = (keys: string): string[] =>
  waysOf(keys).filter((w) => w.split(' ').some((step) => OWNED_SET.has(step)))

// ── the ? sheet ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** A row of the sheet: a shortcut's keys and its words. */
export const row = (id: ShortcutId, does?: string): [string, string] => [K[id], does ?? SHORTCUTS[id].does]
/** Every shortcut of a context, for a list that names them all (the kit, Settings → About). */
export const inContext = (where: Where): ShortcutId[] =>
  (Object.keys(SHORTCUTS) as ShortcutId[]).filter((id) => SHORTCUTS[id].where === where)
export const WHERES: [Where, string][] = [
  ['everywhere', 'Everywhere'],
  ['list', 'A list'],
  ['item', 'An open item'],
  ['board', 'The Board'],
  ['chat', 'Typing in the chat box'],
  ['dialog', 'A dialog or a menu'],
]

/** Where the sheet is opened, and what is there to press: the page's name, the places `g` goes to from it, and the item
 *  open on it, a pull request or not, with the shortcuts of an item that have nothing to act on here. */
export type SheetAt = {
  page: string
  places: ReadonlySet<string>
  item?: { pr: boolean; without: ReadonlySet<ShortcutId> }
}
export type SheetGroup = { title: string; rows: [keys: string, label: string][] }
// the keys every list has but for these: the pages that answer them
const LIST_ONLY: Partial<Record<ShortcutId, string[]>> = {
  listMoveArrows: ['inbox', 'work'],
  listFilter: ['work', 'agents', 'codebase'],
  listOut: ['inbox', 'work', 'agents', 'plans', 'skills', 'design', 'codebase'],
}

/** What answers on this page, from the registry and in its order: a shortcut said there is in the sheet with nothing
 *  more to write. Two shortcuts that do the same (the letters and the arrows) are one row. Pure. */
export function sheetOf(at: SheetAt): SheetGroup[] {
  const here = (id: ShortcutId) => {
    const { page } = SHORTCUTS[id]
    if (page && page !== at.page && !(page === 'pr' && at.item?.pr)) return false
    return !at.item?.without.has(id) && (LIST_ONLY[id]?.includes(at.page) ?? true)
  }
  const rows = (ids: ShortcutId[]): SheetGroup['rows'] => {
    const by = new Map<string, string>()
    for (const id of ids.filter(here)) {
      const { does, keys } = SHORTCUTS[id],
        was = by.get(does)
      by.set(does, was ? `${was} / ${keys}` : keys)
    }
    return [...by].map(([does, keys]) => [keys, does])
  }
  const every = inContext('everywhere'),
    isPlace = (id: ShortcutId) => SHORTCUTS[id].verb === 'go'
  // (the repositories by number: the first and the last there is, not nine chips)
  const places = every.filter(isPlace).flatMap((id): SheetGroup['rows'] => {
    const ways = parseAlternatives(K[id]).filter((k) => at.places.has(k.slice(2)))
    return ways.length ? [[[...new Set([ways[0], ways[ways.length - 1]])].join(' / '), SHORTCUTS[id].does]] : []
  })
  return [
    { title: 'Go to', rows: places },
    { title: 'Everywhere', rows: rows(every.filter((id) => !isPlace(id))) },
    { title: 'This page', rows: rows(inContext('list')) },
    ...(at.item
      ? [
          { title: 'Open item', rows: rows(inContext('item')) },
          { title: 'The Board', rows: rows(inContext('board')) },
        ]
      : []),
    { title: 'Chat box', rows: rows(inContext('chat')) },
  ]
}
