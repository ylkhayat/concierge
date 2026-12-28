// Every key the app answers to is said once, in src/design/shortcuts.ts (the registry: its test fails on a collision, on a
// key the browser owns, and on a key written in src/ that is not there). This file is what Settings → About lists, built
// from it, and the older names (`KEYS`) the pages already use.
import { go, K, row } from './design/shortcuts.ts'
import type { View } from './views.ts'

export const shortcuts = (views: View[], codebase: boolean): [string, string][] => {
  const places = views.filter((v) => v.chord)
  return [
    row('palette'),
    row('help'),
    ...places.map((v) => [go(v.chord!), v.label] as [string, string]),
    ...(codebase ? [row('goCodebase')] : []),
    row('itemGithub', 'Open the PR on GitHub'),
    row('agentNext', 'The next and the previous agent, from anywhere'),
    row('agentAsksNext', 'The next agent that waits on you (with ↑: the previous)'),
    row('listMove', 'Next and previous in the list (Review, Ship)'),
    row('listFilter'),
    row('listOut', 'Clear the filter, close'),
    row('tourStep'),
    row('itemCrit', 'Open crit, the line-by-line review'),
    row('itemResume', 'Resume the agent’s session in your terminal'),
    row('chatSend', 'Send to the agent (Shift+↵: a new line)'),
    row('accountOrder', 'Move an account in the fallback order (Settings)'),
    // the work page's own keys (src/next/work/WorkLayout.tsx), only where they work
    [
      `${K.paneActivity} / ${K.paneBoard}, ${K.paneArrows}, ${K.panePrev} / ${K.paneNext}`,
      'The activity or the picture of a PR or ticket',
    ],
    row('paneStack', 'The stack of a PR (again: close it)'),
    row('itemOut', 'Close the sheet over a PR or ticket'),
    row('itemWrite', 'Write in the box of a PR or ticket'),
    row('itemMenu', 'Open the “…” menu of a PR or ticket'),
    row('itemPrimary', 'With nothing focused: press the main button of a PR or ticket'),
    row('itemPublish', 'Agents may publish, on or off (on asks first: p again)'),
    [
      `${K.boardStep}, ${K.boardStepLetters}`,
      'The Board’s answer, step by step (Home / End: first and last; Esc leaves it)',
    ],
    row('boardPlay', 'In the picture of a PR: play one case through it (← / → step it, Esc rests it)'),
    [`${K.listMove}, ${K.listOpen}`, 'Walk the rows of Agents, Skills, Plans, Design and Codebase, and open one'],
    row('standupPin', 'In Standup: pick the ticket under the pointer; Esc lets go'),
  ]
}

/** The keys controls say about themselves (Tip `keys`, Menu `keys`, the badges while ⌘ / Ctrl is held): the registry's, under
 *  the names the pages already use. */
export const KEYS = {
  go,
  palette: K.palette,
  help: K.help,
  filter: K.listFilter,
  close: K.itemOut,
  open: K.listOpen,
  activity: K.paneActivity,
  picture: K.paneBoard,
  stack: K.paneStack,
  crit: K.itemCrit,
  resume: K.itemResume,
  github: K.itemGithub,
  compose: K.itemWrite,
  menu: K.itemMenu,
  prev: K.dayPrev,
  next: K.dayNext,
  today: K.dayToday,
  copy: K.standupCopy,
  summary: K.standupSummary,
  stop: K.agentsStop,
  publish: K.itemPublish,
} as const
