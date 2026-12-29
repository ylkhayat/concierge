// The cases `pnpm verify:sweep` replays on every run, before what it draws (sizes.mjs). Its sizes are drawn at random, so
// a fault one run found is not looked for by the next: a fault found is kept here, whether its fix is in yet or not.
// To add one, copy the line the failure printed, without `pnpm verify:sweep`: <state> <sizes> <level> <theme>. The sizes
// are WIDTHxHEIGHT@ZOOM, several when the window took them one after another (the order can be part of the fault).
// A case stays for as long as its state exists: matrix.test.ts fails on one that names a state that is gone.
import { LEVELS, STATES, THEMES } from './matrix.mjs'

export const CASES = [
  'place.plans-plan-p1-mock-planning.agents 1247x947@1 basic dark',
  'place.plans-plan-p1-mock-planning 1156x900@1 advanced light',
  'place.plans-plan-p1-mock-planning 1200x900@1 advanced dark',
  // (a pane 560 to 620 wide, where the bar's strip ran under its end chip)
  'place.plans-plan-p1-mock-planning 1216x900@1,1245x900@1,1275x900@1,1276x900@1 advanced dark',
  'place.plans-plan-p1-mock-planning 1216x900@1,1245x900@1,1275x900@1,1276x900@1 basic light',
  'pressed.agents-graph-open 1440x608@1,703x600@1.05 advanced dark',
  'place.codebase-lens-graph 1699x1115@1,700x602@1.1 advanced dark',
  'pr.ticket.on-board.lane.focus-off 1545x1321@1.25 basic light',
  'place.skills-skill-review-pr 1440x606@1,700x1577@1.25 advanced dark',
  'place.codebase.agents 1100x1528@1,700x1190@1.25 advanced light',
  // (a picture's page in a low window, where its card's press area lay under the picture)
  'pr.board.picture.lane.focus-on 1699x1595@1.05,700x755@1.2 basic dark',
  'ticket.board.picture.lane.focus-on 1363x601@1 advanced dark',
  'pressed.phone-to-held 1697x677@1,820x1597@1.25 basic light',
  'place.work-pane-board-replay-job-3Aacme-2Fapp-23104-3A1-0-acme-app-23104.agents 1418x969@1,949x947@1 advanced dark',
  'ticket.ticket.on-activity.focus-off 1573x1328@1,895x1573@1,1709x753@1,3777x603@1.15 basic dark',
  'ticket.activity.focus-off 1573x1328@1,895x1573@1,1709x753@1,3777x603@1.15 basic dark',
  // (the open lane over the end of the Domain page, which could not be scrolled clear of it)
  'pr.board.domain.lane.focus-on 1819x791@1,3599x1472@1.25 advanced light',
  // (words that wait lay on the last of a graph in a low, narrow window: the code graph's nodes, an agent's rows)
  'place.codebase-lens-graph-waits-Skip-20the-20slow-20browser-20run-20for-20now 1699x1115@1,700x602@1.1 advanced dark',
  'pressed.agents-graph-held 1440x608@1,703x600@1.05 advanced dark',
  // (a map scaled down to fit: the tour's bubble took the field's pixels for its room and lay on the review card beside it)
  'place.work-pane-board-replay-job-3Aacme-2Fapp-23104-3A1-0-acme-app-23104 1159x726@1 basic light',
  // (a notice in Settings lay on the last rows of its list of pages, which does not scroll in a window it fits)
  'pressed.inbox-setup-join-open 1699x603@1 basic light',
  // (a notice in Settings lay on the last rows of its list of pages, which does not scroll in a window it fits)
  'pressed.inbox-setup-join-open 1699x603@1 basic light',
]

const oneOf = (what, all, name) => {
  if (!all.includes(name)) throw new Error(`no ${what} named ${name}: ${all.join(', ')}`)
  return name
}

/** What a case's words say to show. It throws on a word that says nothing, by name. */
export function caseOf([name, sizes, level = 'advanced', theme = 'dark']) {
  const state = STATES.find((s) => s.name === name)
  if (!state) throw new Error(`no state named ${name}: the names are those of dev/preview/matrix.mjs STATES`)
  return {
    state,
    sizes: sizes.split(',').map((one) => {
      const m = one.match(/^(\d+)x(\d+)(?:@([\d.]+))?$/)
      if (!m)
        throw new Error(
          `${one} is no size: WIDTHxHEIGHT@ZOOM, as in 3440x1000@1; several, in the order the window took them: 1440x900@1,3440x1000@1`,
        )
      return { w: +m[1], h: +m[2], z: +(m[3] ?? 1) }
    }),
    level: oneOf('level', LEVELS, level),
    theme: oneOf('theme', THEMES, theme),
  }
}
