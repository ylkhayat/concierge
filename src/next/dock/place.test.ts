import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { BANDS, RAIL_W, SHELL_WIDE } from '../../design/bands.ts'
import { DOCK_GUTTER, DOCK_GUTTER_NARROW, DOCK_ROOM, DOCK_W, standOf } from './place.ts'

const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8')
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')
const tokens = read('../../design/tokens.css'),
  shell = bare(read('../shell/shell.css')),
  dock = bare(read('./dock.css'))
const px = (name: string) => Number(tokens.match(new RegExp(`${name}:\\s*([\\d.]+)px`))?.[1])
const rule = (css: string, sel: string) =>
  css.match(new RegExp(`(?:^|})\\s*${sel.replace(/[.[\]'=*+>:(),-]/g, '\\$&')}\\s*\\{([^}]*)\\}`))?.[1] ?? ''

test('the box has ONE place in a window: the same with a list beside the row as with none', () => {
  // 1440 wide, a 56px rail, the 360px list column: the box is centred in what is right of the list on every page
  assert.deepEqual(standOf(1440 - 56, 360), { x: 360 + 112, w: 800 }) // (on screen: 56 + 360 + 112 = 528)
  // a window with no list column: centred in the row, less its gutters
  assert.deepEqual(standOf(764), { x: 24, w: 716 })
  assert.deepEqual(standOf(300, 360), { x: 360, w: 0 })
  // a room under 700 (1100 wide: 1044 less the 360px list): a narrow page's gutter, 16
  assert.deepEqual(standOf(1044, 360), { x: 376, w: 652 })
  assert.deepEqual(standOf(699), { x: 16, w: 667 })
  assert.deepEqual(standOf(700), { x: 24, w: 652 })
})

test('the place per window width, from the tokens: what `pnpm verify:ui` finds on every screen', () => {
  const rail = px('--rail-w'),
    side = px('--side-w'),
    list = px('--list-w'),
    listUltra = px('--list-w-ultra')
  const at = (w: number) => {
    const r = w >= BANDS.ultra ? side : rail,
      l = w >= BANDS.ultra ? listUltra : w >= BANDS.wide ? list : 0
    return r + standOf(w - r, l).x
  }
  assert.deepEqual([2560, 1920, 1440, 1280, 1100, 1024, 820].map(at), [1206, 886, 528, 448, 432, 140, 80])
  assert.equal(standOf(820 - rail).w, 716)
})

test('the numbers here are the tokens', () => {
  assert.equal(DOCK_W, px('--dock-w'))
  assert.equal(RAIL_W, px('--rail-w'))
  assert.equal(SHELL_WIDE, px('--container-wide') - px('--rail-w'))
  assert.equal(DOCK_GUTTER, px('--s-6'))
  assert.equal(DOCK_GUTTER_NARROW, px('--s-4'))
  assert.equal(DOCK_ROOM, px('--s-6'))
  assert.match(rule(shell, '.shell'), /--dock-room:\s*var\(--s-6\)/)
})

test('the stylesheet is the rule: the shell is a grid with a list column, the box is centred in its dock area', () => {
  // the columns: rail | list | main, from the tokens by the arrangement
  const grid = rule(shell, '.shell')
  assert.match(grid, /display:\s*grid/)
  assert.match(
    grid.replace(/\s+/g, ' '),
    /grid-template-columns: \[rail-start\] var\(--shell-rail\) \[rail-end list-start\] var\(--shell-list\) \[list-end main-start\] minmax\(0, 1fr\) \[main-end\]/,
  )
  assert.match(grid, /--shell-rail:\s*var\(--rail-w\)/)
  assert.match(grid, /--shell-list:\s*0px/) // (mid: no list column)
  assert.match(rule(shell, ".shell[data-arr='wide']"), /--shell-list:\s*var\(--list-w\)/)
  const ultra = rule(shell, ".shell[data-arr='ultra']")
  assert.match(ultra, /--shell-rail:\s*var\(--side-w\)/)
  assert.match(ultra, /--shell-list:\s*var\(--list-w-ultra\)/)
  // the row spans list and dock and takes their columns; the box's column is the second (the dock area)
  assert.match(rule(shell, '.shell-body > .dock-row'), /grid-area:\s*2 \/ list-start \/ 3 \/ main-end/)
  assert.match(rule(dock, '.dock-row'), /grid-template-columns:\s*subgrid/)
  const pane = rule(dock, '.dock-pane')
  assert.match(pane, /grid-column:\s*2/)
  // (16 in a room under 700, else 24: the frame's own rule for --page-pad)
  assert.match(pane, /--dock-gutter:\s*clamp\(var\(--s-4\), \(100% - 699\.98px\) \* 9999, var\(--s-6\)\)/)
  assert.match(read('../../design/frame.css'), /@container stage \(max-width: 699\.98px\) \{[^}]*--page-pad: 16px/)
  assert.match(pane, /--dock-box:\s*min\(100% - 2 \* var\(--dock-gutter\), var\(--dock-w\)\)/)
  assert.match(pane, /width:\s*var\(--dock-box\)/)
  assert.match(pane, /margin-inline:\s*auto/)
})

test('a list with a pane: only its list column is wider, so by the same rule the box stands under the pane', () => {
  for (const arr of ['wide', 'ultra']) {
    const at = shell.indexOf(`.shell[data-arr='${arr}']:has(.shell-body[data-beside]) {`)
    assert.ok(at >= 0, `${arr}: the pattern is no longer where this test reads it`)
    const said = shell.slice(shell.indexOf('{', at) + 1, shell.indexOf('}', at)).trim()
    assert.match(said, /^--shell-list: [^;]+;$/) // (the column and nothing else: no area and no edge of the box's own)
  }
  // (by the page, never by what it lists: a list that is read, full or empty has the box at one place)
  assert.doesNotMatch(shell, /\.shell\[[^{]*\.pv[^{]*\{\s*--shell-list/)
  // 1440 wide: a list of 747 beside a pane of 637, and the box is in the pane, a narrow room's gutter off each side
  assert.deepEqual(standOf(1384, 747), { x: 763, w: 605 })
})

test('a list a page draws itself runs to the foot of the window, beside the box, as the shell’s own does', () => {
  // (it ended where the chat box starts: rows cut in half over an empty band)
  const own = rule(shell, '.own-list > .shell-list')
  assert.match(own, /grid-area:\s*1 \/ 1 \/ 3 \/ 2/) // both rows: beside the page, and beside the box
  assert.match(own, /padding-bottom:\s*var\(--desk-room\)/) // less the agents' line at its foot
  assert.match(rule(shell, '.own-list > .shell-list + *'), /grid-area:\s*1 \/ 2 \/ 2 \/ 3/) // the page: over the box
  // a page with room for its list beside it hands it to that column: none has a width of its own for it
  for (const f of ['../../components/SkillsWorkspace.tsx', '../../designmode/Nav.tsx', '../NextApp.tsx'])
    assert.match(read(f), /beside \? 'own-list'/, f)
  // Plans' list is narrower, in a box that measures itself: it reaches down by the box's row
  assert.match(bare(read('../../plans/planboard.css')), /\.plan-listcol \{\s*height: calc\(100% \+ var\(--dock-h\)\)/)
})

test('nothing places the box by script: no stage marker in a page, no placement variable in a stylesheet', () => {
  assert.doesNotMatch(dock + shell, /--dock-(?:x|bx|bw|pane|lead|aside|peek-x)\b/)
  assert.doesNotMatch(dock + shell, /data-(?:shelf|free|aside|lead|peek|snap|placed|strip)\b/)
  assert.doesNotMatch(read('./ChatDock.tsx'), /getBoundingClientRect|data-dock-stage/)
})
