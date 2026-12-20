# Audit: the work pages (PR, ticket, stack)

Evidence: `dev/overhaul/v3/shots/workpage/` (sweep `work,frame` at 2560/1920/1440/1100/820 dark, 1440 light, plus `x-*.png` single shots: more menu, stack page, stack Tickets pane, Advanced, Board slide at 2560). All coordinates below are CSS px read from those images. Console was clean on every capture.

## 1. Verdict

1. The page has no shared edges: the header starts at one x, the transcript 32px further in, the chat box 62px further out, and panes each pick their own left edge. This is the main reason it reads as unfinished.
2. Wide screens are wasted: at 2560 the Activity slide is a 720px text column between two empty bands of about 460px each, and Check, Stack, Description and Ticket panes are a 760px strip in 2050px of nothing.
3. Three header rows (124px) hold very little, and the meta row floats mid-page behind a stray divider; the tab strip is a segmented control with reserved-dot gaps that make its spacing look random.
4. Status is repeated two to four times per page (chip, sentence, meta text, peek facts, a card in the Ticket pane, the dock label), against the "one place" rule.
5. The parts themselves (transcript, Board, vitals rail, Check rows) are sound. The work is a layout frame with real panes, one edge system, one tab component and one pane template, not a redraw of each part.

## 2. The target

### 2.1 One frame for PR, ticket and stack (replaces the centred-gap maths in `work.css` lines 58 to 66)

Edges, said once as custom properties on `.work`:

- `--work-pad`: 24px (16px under 700). Every row and every pane starts at this x and ends at this x from the right. No `--gap` centring formula.
- `--col`: 720px, the reading column (about 72ch at 14px). Used by the transcript, Description, Ticket and the chat box.
- `--rail`: the context rail at the right: 320px (wide), 352px (ultra), 0 below 1100.
- `--lane`: the conversation lane beside the Board: 384px (wide and ultra), sheet below 1100.

Header, two bars, same height on every page and every state:

```
bar 1  48px  [<] app#107  fix(billing): paused seat before it…        [Run revise] [...]
bar 2  40px  Activity  Board 1  Explain  Check 4  Stack      (.) CI red  test (unit), lint fail · 5 threads
---------------------------------------------------------------- hairline, full width
```

- Bar 1: back (only when the list is not beside the page), crumb (mono 12, `--fg-3`), title (16px/600, one line always, ellipsis, full name in the tip), then the primary slot (fixed 156px, height 28) and the more menu at the right edge. Nothing else.
- Bar 2: the tabs at the left (underline tabs, see 4.1). The status sits at the right end of the same bar: chip (22px high) then the sentence (13px, one line, max 56ch, ellipsis, tip holds the whole). The chip and sentence end at the same right edge as the more button above them, so status and the one action read as one cluster.
- Under 1100 container width the status takes its own 32px row between bar 1 and the tabs (chip left, sentence fills). That is the only height change, and it is per arrangement, not per content.
- The quiet meta (author, files, +/-, Linear state, repo, run time) leaves the header. It goes to the top of the context rail as a "Details" block (see 2.2). Under 1100, where there is no rail, it is in the more menu's "Details" item as today.
- The ledger button ("3 of 7", Advanced, while running) sits in bar 2 directly left of the chip.

Total chrome: 88px at wide and ultra (124px today), 120px at mid.

### 2.2 PR and ticket page, Activity tab

Narrow (<700): one column, pad 16. Tabs are icon + label for the slide tabs, the rest behind a "More" tab menu. No rail, no peek strip.

```
| bar 1                         |
| status row                    |
| tabs                          |
| transcript (full width)       |
| dock                          |
```

Mid (700 to 1099): one column, pad 24, transcript column `min(100%, 720px)` LEFT aligned at `--work-pad`. No 44px icon rail (remove `.work-rail`: the Board tab already says the same with its mark).

```
| bar 1                                        |
| chip  sentence                               |
| tabs                                         |
| transcript 720 max, left edge = header edge  |
| dock, same left edge and width as transcript |
```

Wide (1100 to 1699): two panes. Transcript pane is flexible with the 720px column centred in it; the context rail is 320px.

```
| bar 1                                               [primary][...] |
| tabs                                         chip  sentence        |
|--------------------------------------------------+-----------------|
|            transcript column 720, centred        | DETAILS         |
|            in the pane                           | author  files   |
|                                                  | branch  ticket  |
|                                                  |-----------------|
|                                                  | BOARD (peek)    |
|                                                  | intent/underst. |
|            dock 720, centred on the same axis    | IN ONE MINUTE   |
```

Ultra (>=1700): three panes. The transcript becomes a fixed 768px pane at the left (column 720 + 24 pad each side), the live Board takes the flexible middle, the context rail is 352px. This is the Board tab's arrangement with a wider conversation; `x-pr-107-board-2560.png` shows it already works and fills the screen.

```
| bar 1                                                                [primary][...] |
| tabs                                                          chip  sentence        |
|---------------------------+--------------------------------------+------------------|
| transcript 768 pane       | Board (live, dotted ground)          | DETAILS          |
| column 720                |                                      | Intent           |
|                           |                                      | Understanding    |
| dock 720 under this pane  | board lane, --dock-w                 | In one minute    |
```

At ultra the Activity and Board tabs differ only in the conversation's width (768 full transcript vs 384 lane). Switching is a cross-fade of the conversation pane, no track travel.

What is removed or merged on this tab:
- `.work-meta` in the header: moved to the rail's Details block.
- Peek facts that repeat the header ("CI red: test (unit), lint", "dev2 asked for changes", "Its run failed"): removed from the rail; the rail keeps only what the header does not say (target branch, threads count, risk).
- The 44px `.work-rail` strip at 820 to 1099.
- The "BOARD" uppercase label over the peek stays, as the rail's second block heading.

### 2.3 Board and Explain tabs (frame only; the board itself is another audit)

- Mid: Board full width; conversation as the existing sheet; vitals as the existing rail button.
- Wide: `lane 384 | board 1fr | vitals 320`.
- Ultra: `lane 384 | board 1fr | vitals 352`.
- The board lane and the dock share `--dock-w` and one centre axis (today 905 to 1785 vs 903 to 1741 at 2560).

### 2.4 Panes (Check, Stack, Description, Ticket, Domain)

One template, `WorkPane`: a 40px pane head is NOT added (the tab names it). Body starts 16px under the hairline at `--work-pad`. Two kinds:

List panes (Check, Stack): a table that uses the width, plus a detail pane at wide and ultra.

```
mid:    | rows, full width, details open in place under the row      |
wide:   | rows  minmax(480px, 1fr)        | detail 480px             |
ultra:  | rows  720px                     | detail 1fr (max 960)     | rail 352 (Details)
```

- Check rows, 36px: chevron (mid only), severity as a 6px dot + word in a fixed 64px cell (no filled pill), title (14px, flex), place (mono 12, right aligned, fixed 160px cell), locate button, Drop/Keep (ghost, 56px cell). At wide+ a row selects (fill only) and its words, file place and "Show on the Board" open in the detail pane; j/k move, x drops. Group heads "Check first" and "The rest 2" as 28px micro labels on the same left edge as the row text.
- Stack rows, 36px, flat (no card, no "Bottom"/"Top" labels inside a box): position, state dot, `#103` mono, title (flex), state words, threads count, CI icon, open arrow. A 12px "bottom" micro label sits right of row 1's number and "top" on the last; the current row is a fill. Detail pane at wide+: that PR's sentence, its primary action, its open threads.

Reading panes (Description, Ticket): the 720px column, left aligned at `--work-pad` on mid, centred in the transcript pane's position at wide (same x as the transcript column, so switching tabs moves no text edge), with the context rail kept at the right (Details). Empty: the kit's `Empty`, one line + one action ("No description" + "Open on GitHub"), left aligned on the column.

Domain: full width of the stage with `--work-pad` on both sides (today it starts 4px left of the header). Its boxes follow the card rule: one quiet surface per area, no dashed coloured outlines, no filled coloured box inside an outlined box; change kind (added/changed) as a small dot or badge.

### 2.5 Stack page

Same frame. Differences:

- Crumb: "Stack · app" in the crumb style (mono 12); the count goes into the title's end as a quiet badge "3 PRs".
- Tabs: Activity, Board, Pull requests (the stack table from 2.4, new, default when the stack has no feed yet), Tickets, and in Advanced Circuit and Agreement.
- Rail (wide+): Details (total +/-, base branch, members' authors) then the stack's Intent and Understanding in their peek form. The one-sentence placeholder "The stack's map, its intent and its understanding" is removed.
- A primary action exists when something waits ("Run the stack", "Answer"); the slot is kept empty otherwise (it holds its width).
- Tickets pane: no "Nothing running: safe to act" strip (speak only when something is wrong). Empty state through `Empty`.

## 3. Ranked fixes

1. No shared left edge. `pr-100-2560-dark.png`: header 965, transcript text 997, dock 903, list ends 503. `pr-100-820-dark.png`: header 104, transcript 116. `x-stack-tickets-1440.png`: pane text 477 vs header 485. `ticket-200-ticket-pane-1920-dark.png`: pane 680 vs header 660. Cause: `work.css` `--gap: max(var(--work-pad), calc((100cqw - var(--pp) - var(--col)) / 2))` on `.work-head/.work-switch/.work-stage` (lines 58 to 66), `.work-pane` margin (line 948), the transcript's own inner padding in `src/ui/Thread.tsx`, and the dock centring on the shell's main column (`.work-foot-in`, `.dock-card-in`, lines 1838 and 1962). Fix: the edge tokens of 2.1; delete `--gap`; transcript, panes and dock read `--work-pad` and `--col`.
2. Empty bands at 2560 on Activity (`ticket-200-2560-dark.png`, `pr-100-2560-dark.png`, `x-stack-2560.png`): 460px empty left of the column, 485px between column and peek. Cause: `.work-slide-act` is one column plus `--pa`/`--pp` peeks (`work.css` 24 to 47, 476 to 493), no ultra arrangement; `useFrame` (`WorkLayout.tsx` 74 to 77) knows only narrow/mid/wide at 1500. Fix: the three-pane ultra arrangement of 2.2; thresholds 700/1100/1700 in both `sizeOf` and the container queries.
3. Panes are a 760px strip in an empty stage at 1920 and 2560 (`pr-104-check-2560-dark.png`, `pr-107-stack-1920-dark.png`, `pr-107-description-2560-dark.png`, `ticket-200-ticket-pane-1920-dark.png`). Cause: `.work-pane { max-width: var(--col) }` and `.work-panel` covering the whole stage including the rail (`work.css` 948, 2288). Fix: `WorkPane` template of 2.4 (list + detail, rail kept).
4. Header meta floats mid-row behind a divider (`pr-107-1920-dark.png` at x 1410, `ticket-200-2560-dark.png` at x 1910, `x-stack-1440.png` shows only "+93 −21" after a rule). Cause: `.work-meta { flex: 0 0 40% }` with `border-left` (`work.css` 227 to 238) and `Meta.tsx`. Fix: remove from the header; render the same `MetaItem[]` as a Details block at the top of the rail (label/value rows, 28px), and in the more menu under 1100. `Meta.tsx`'s measuring and "+N" popover can then be deleted.
5. Status said several times. `pr-107-1920-dark.png`: chip "CI red" + sentence "test (unit), lint fail" + meta "dev2 asked for changes" (red text) + rail "dev2 asked for changes" + rail "CI red: test (unit), lint". `ticket-207-1440-dark.png`: chip "Failed" + rail "Its run failed". `ticket-200-ticket-pane-1920-dark.png`: chip "Asks you", a bordered amber card "THE AGENT IS WAITING ON YOU" with the question, and the dock label with the same question; the card also points at a section name that no longer exists ("Answer it under “The agent asks you” on this page"). Cause: `Picture.tsx` line 169 (`work-peek-facts`), the review item in `PrPage.tsx` meta (around line 1006), `src/components/ExecDetail.tsx` lines 709 to 720. Fix: rail facts drop any fact whose tone/word the chip or sentence already carries; the review state in Details is avatars + a neutral word, not red text; the waiting card is not rendered in the next design (the dock holds the question).
6. The tab strip. `pr-107-1920-dark.png`: "Activity␣␣␣␣Board ● 1␣Explain␣␣␣␣Stack␣␣␣␣" uneven gaps from the reserved 24px `.work-dot` on every tab inside a segmented control. `pr-107-stack-820-dark.png` and `pr-104-check-820-dark.png`: the selected pane tab is a wide empty pill with a lone icon. `ticket-200-820-dark.png`: an unlabeled third tab icon. Cause: `work.css` 1226 to 1251 (segmented style), 379 to 389 (`.work-dot` width 1.5rem), 419 to 427 (pane labels hidden under 820 while the dot room stays). Fix: one `Tabs` kit component, underline style: 40px bar, 13px/500 labels, 16px between tabs, icon 14px, 2px accent underline on the selected, count as a 16px-high neutral badge after the label, a state dot overlaid on the icon's top-right corner (absolute, no reserved room). Labels never hide down to 700; overflowing tabs go to a trailing "More" menu tab decided by a ResizeObserver before paint. A segmented control is for 2 to 3 exclusive choices (Before/Now, Business/Technical), not for 5 to 7 destinations.
7. The dock does not sit under the content. `pr-102-1440-dark.png`: box 360 to 1160 runs under the list and stops 20px short of the rail boundary; column is 497 to 1133. `pr-102-1100-dark.png`: box 190 to 990 starts under the list. `x-pr-107-board-2560.png`: lane 905 to 1785 vs box 903 to 1741. Cause: the dock is centred in the shell's main column, not the page's conversation column (`work.css` 1794 to 1838, 1955 to 1968). Fix (foundation, see 5): the work page publishes its conversation column's left and width; the dock aligns to them.
8. Transcript top reads clipped. `pr-102-1440-dark.png`, `ticket-200-820-dark.png`, `pr-111-1100-dark.png`: half a line of text directly under the tab hairline, no breathing room. Cause: `.work-slide-act .work-full::before` is a 12px fade (`work.css` 1193 to 1210) and the scroller has no top padding. Fix: 24px fade and `scroll-padding-top: 16px`; first item has 16px top padding.
9. Title wraps to two lines under 1100 and the row grows to 56px; the crumb then centres against two lines (`pr-111-1100-dark.png`, `pr-104-check-820-dark.png`). Cause: `work.css` 137 to 148. Fix: one line always (16px/600, ellipsis, tip); bar 1 is 48px at every width.
10. Loading is a spinner and a sentence, not a skeleton (`pr-110-1440-dark.png`: "Loading the activity…" in an empty stage while the rail already shows skeleton boxes). Cause: `src/ui/Thread.tsx` 490 to 496, `TicketPage.tsx` 1026. Fix: a static transcript skeleton at real heights (run line 20px, two text lines, gap 24px, five times) from the kit's `Skeleton`, in the same column.
11. Stack page rail is a sentence in an empty 260px column (`x-stack-1440.png`, `x-stack-2560.png`). Cause: `StackLayout.tsx` `picturePeek={<p …>The stack’s map, its intent and its understanding</p>}`. Fix: the rail of 2.5 (Details + the stack's cards through the same peek component the PR page uses in `Picture.tsx`).
12. Stack pane is a card with a filled row inside and "BOTTOM"/"TOP" caps labels (`pr-107-stack-1920-dark.png`, `pr-107-stack-820-dark.png`): box in a box, and the card's left edge (660) sits outside the text edge. Cause: `parts.tsx` `StackList` (lines 194 to 230) and `.work-stack*` (`work.css` 1081 to 1114). Fix: the flat table of 2.4.
13. Check rows: severity as a 64px filled pill, 40px rows, a column of five identical "Drop" words, place text ragged (`pr-104-check-2560-dark.png`, `pr-104-check-820-dark.png`). Cause: `Check.tsx` `Item`. Fix: row spec of 2.4; Drop/Keep visible on row hover/focus and for the selected row (opacity only, the cell keeps its width); dropped rows `--fg-4` without strike-through on the place.
14. Description empty state is centred in the stage while every other pane is left aligned (`pr-107-description-2560-dark.png`, "No description." at x 1338). Cause: `Description` in `parts.tsx` and `ExecDetail.tsx` line 724 (`py-6 text-center`). Fix: `Empty` on the column, one line + "Open on GitHub".
15. The 44px peek rail at 820 and 1100 (`pr-100-820-dark.png`, `pr-102-1100-dark.png`): a board icon, a dot and "2" in a full-height tinted strip that costs width and repeats the Board tab's mark. Cause: `.work-rail` (`work.css` 571 to 590) and `--pp: 2.75rem`. Fix: `--pp: 0` under 1100; delete `.work-rail` and its three JSX copies in `WorkLayout.tsx`.
16. Truncated controls in the rail at 1440: "Not c…", "C…" (`ticket-200-1440-dark.png`, y 648), "Member…" lifeline head (`pr-107-1920-dark.png`), "Decided; 2 questions open …". Cause: the peek renders the full vitals card squeezed into 16.25rem to 20rem. Fix: the rail's peek shows two one-line rows (Intent, Understanding: icon, state word, open count) and the minute; the sequence diagram and its buttons live only on the Board tab's vitals column.
17. More menu rows have uneven heights from wrapped two-line hints (`x-pr-107-more-1440.png`: "Fixes, commits locally and drafts replies; pushes nothing" wraps under an icon that then floats mid-row), and the group "This PR" mixes runs with "Read the description". Cause: `PrPage.tsx` `more` (lines 763 to 940), `Menu.tsx` hint layout. Fix: 32px single-line items, hint as right-side tip or truncated one line under at 44px fixed; groups: Run, Read, Stack, Open, Keep.
18. Chip, tab and control heights are off the scale: chip 22px, primary 30px (`.work-primary` 1.875rem), tab strip 30px, rows 2rem/2.25rem/2.5rem/2.75rem/3.5rem, gaps 0.4375rem, 0.625rem, 1.125rem (`work.css` throughout). Fix: 24/28/32 controls, 4px grid; see 5.
19. Coloured outline on the chat box per mode (orange on Check, green on Description, teal on Stack/Ticket, pink on Domain: `pr-104-check-2560-dark.png`, `pr-107-description-2560-dark.png`, `pr-107-domain-1440-dark.png`) and on the Domain pane's dashed area boxes. Against "no coloured outlines". Owner: the frame audit for the dock; `DomainView` for the areas. Fix: neutral hairline; the mode is the small tinted label chip only.
20. Author avatar shows a broken-image glyph for some authors (`pr-100-2560-dark.png` "dev0", `pr-110-1440-dark.png` "dev4"). Likely the mock's missing image, but the component has no fallback. Fix: initials on `--fill` when the image fails (kit `Avatar`).

## 4. Components to extract or unify into the kit

1. `Tabs` (`src/design/Tabs.tsx`): the underline tab bar of fix 6, with marks, keys in tips, roving focus, overflow menu. Replaces `.work-slides/.work-tab/.work-dot` and the hand-written tablist in `WorkLayout.tsx` 778 to 874; also usable by the shell's list (Pull requests | Tickets is a segmented control and stays one).
2. `PageHeader` (extend `src/next/kit/PageHead.tsx`): bar 1 (back, crumb, title, action slot, more) at 48px. Every page of the app should use it so header height is one value.
3. `StatusLine`: chip + one sentence + tip, the only place a page states its state. Wraps `StateBadge`.
4. `WorkFrame` (grid): named panes `conversation | canvas | context` with the four arrangements; replaces the translate track maths for layout (the track may remain for the mid arrangement's slide travel). Owns `--work-pad`, `--col`, `--rail`, `--lane` and `useFrame` with 700/1100/1700.
5. `ContextRail` with `DetailList` (label/value rows, 28px): replaces `Meta.tsx` and `.work-meta-pop dl`; reused by the ticket, PR and stack pages and by the inbox item.
6. `WorkPane` + `SplitList` (rows + detail pane, j/k selection, in-place open under 1100): Check and Stack use it; the Agents and Skills views probably want the same.
7. `Row` (36px list row: leading icon/dot cell, title, trailing cells with fixed widths, hover-revealed actions): `Check.tsx` `Item`, `StackList`, `.work-check-row`, the shell's work list all draw their own.
8. `SeverityDot` / tone dot: one 6px dot component for `.work-dot > i`, `.work-fact > i`, `.work-peek-state > i`, list dots.
9. `TranscriptSkeleton` and `Empty` used by every pane (`Empty.tsx` exists; Description, Ticket, Tickets pane and Check's "Nothing is left to post." bypass it).
10. `Avatar` / `AvatarStack` with fallback initials.
11. `Pop` exists twice (`WorkLayout.tsx` `Pop`, `src/next/kit/Pop.tsx`): keep the kit's.

## 5. Needs from the shared foundation

- Type ramp tokens on the spec's values: micro 11, meta 12, small 13, body 14, title 16 and 18 (today 10.5 / 11.5 / 12.5 / 13 / 14.5 / 18 in `tokens.css` 344 to 349). The work page needs a 16px title token.
- Control height tokens `--h-sm: 24px`, `--h-md: 28px`, `--h-lg: 32px` and row heights `--row: 36px`, `--bar: 48px`, `--subbar: 40px`; `Button` sizes mapped to them (the header's primary is 30px by a local override).
- Spacing tokens on the 4px grid and a lint/ratchet for rem literals in `work.css` (0.4375rem, 0.625rem, 1.125rem, 0.1875rem occur dozens of times).
- Three radii only (`--radius-chip` 6 is used as a fourth for tabs and chips).
- Layout tokens shared with the shell and dock: `--work-pad`, `--col` (720), `--rail`, `--lane`, and the breakpoints 700/1100/1700 as one exported constant for JS (`useFrame`) and CSS.
- Dock alignment contract: the page publishes the conversation column's rect (for example CSS anchor or two custom properties set on the shell by `useRegisterDock`: `--dock-x`, `--dock-w`), and the dock, the board lane and any card over the dock use them. Today the dock centres on the main column and misses the content at every width.
- Neutral hairline for the dock in every mode; tint only in the mode label.
- One `Tabs`, one `Row`, one `Empty`, one `Skeleton` recipe, one `Avatar` in `src/design`.
- Menu: fixed 32px items, single-line hints, group label style shared with the list's section labels (micro 11, caps, `--fg-4`).
- Hairline token at one contrast (`--line`) used for all pane separators; panes separated by hairlines only, the rail tint (`color-mix(... surface-2 45% ...)`) dropped so the page is one surface.
