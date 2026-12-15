// Every key the app answers to, said once: the ? sheet and Settings → About both list these, so neither can name a key
// that is gone or miss one that is there. The handlers live where the keys act (App.tsx, StackNav.tsx, Tour.tsx, the
// composer); a key added there is added here.
import type { View } from './views.ts'

const nextDesign = () => {
  try {
    return localStorage.getItem('design') === 'next'
  } catch {
    return false
  }
}

export const shortcuts = (views: View[], codebase: boolean): [string, string][] => {
  const go = views.filter((v) => v.chord)
  return [
    ['⌘K', 'Jump anywhere, run a command'],
    ['?', 'These shortcuts'],
    ...go.map((v) => [`g ${v.chord}`, v.label] as [string, string]),
    ...(codebase ? [['g c', 'Codebase map'] as [string, string]] : []),
    ['g h', 'Open the PR on GitHub'],
    ['j / k', 'Next and previous in the list (Review, Ship)'],
    ['/', 'Filter the list'],
    ['Esc', 'Clear the filter, close'],
    ...(nextDesign() ? [] : [['[ / ]', 'Down and up the stack'] as [string, string]]),
    ['← / →', 'Back and next in a tour'],
    ['o', 'Open crit, the line-by-line review'],
    ['r', 'Resume the agent’s session in your terminal'],
    ['↵', 'Send to the agent (Shift+↵: a new line)'],
    ['Alt ↑ / ↓', 'Move an account in the fallback order (Settings)'],
    // the work page's own keys (src/next/work/WorkLayout.tsx), only where they work
    ...(nextDesign()
      ? ([
          ['1 / 2, ← / →, [ / ]', 'The activity or the picture of a PR or ticket'],
          ['e', 'Explain a PR (again: close it)'],
          ['s', 'The stack of a PR (again: close it)'],
          ['Esc', 'Close the sheet over a PR or ticket'],
          ['c', 'Write in the box of a PR or ticket'],
          ['.', 'Open the “…” menu of a PR or ticket'],
          ['Enter', 'With nothing focused: press the main button of a PR or ticket'],
          ['p', 'Publishing on or read-only (on asks first: p again)'],
          ['→ / ←, l / h', 'The Board’s answer, step by step (Home / End: first and last; Esc leaves it)'],
          ['Space', 'In the picture of a PR: play one case through it (← / → step it, Esc rests it)'],
        ] as [string, string][])
      : []),
    ...(nextDesign()
      ? [
          ['j / k, ↵', 'Walk the rows of Agents, Skills, Plans, Design and Codebase, and open one'] as [string, string],
          ['Space', 'In Standup: pick the ticket under the pointer; Esc lets go'] as [string, string],
        ]
      : []),
  ]
}

/** The keys controls say about themselves (Tip `keys`, Menu `keys`, the badges while ⌘ / Ctrl is held), as strings Kbd reads
 *  ("g 1" one after the other, "mod+k" together, "a / b" alternatives). One place, so a tooltip never names a key that moved. */
export const KEYS = {
  go: (chord: string) => `g ${chord}`,
  palette: 'mod+k',
  help: '?',
  filter: '/',
  close: 'Esc',
  open: 'Enter',
  activity: '1',
  picture: '2',
  explain: 'e',
  stack: 's',
  crit: 'o',
  resume: 'r',
  github: 'g h',
  compose: 'c',
  menu: '.',
  prev: '[',
  next: ']',
  today: 't',
  copy: 'c',
  summary: 's',
  stop: 'x',
  publish: 'p',
} as const
