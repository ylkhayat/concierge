# Audit: shell, Inbox, Work list, home pane, palette, shortcut sheet

Area: `src/next/NextApp.tsx`, `src/next/shell/**`, `src/next/inbox/**`, `src/components/Palette.tsx`, the rows the lists share.
Evidence: `dev/overhaul/v3/shots/shell/` (sweep files `inbox-*`, `inbox-item-*`, `work-*`; extra single shots `x-*` default mock, `y-*` mock with alerts + degraded status, `z-*` empty and slow mock). Every claim below names its file.
Capture notes: the very first load of a cold vite gave blank frames (a capture artefact, re-shot). Shots taken with `shot.mjs` have a 913px tall viewport, the sweep's are 1000px. `SHOT_LS level=advanced` did not switch the level (the server's value wins), so Advanced-only controls (Select, the Agents link) are judged from code, not from a picture.

## 1. Verdict

1. The structure is right (rail, list, open item, one chat box) but it does not read as one product: three stacked control rows above the Work list, two glyphs per row gutter, rows of two heights, and five different left edges on one screen.
2. Wide screens are not used: at 2560 the Inbox is a 400px list beside ~2000px of empty stage holding one small bordered card, and `main.tsx` answers width with page zoom (1.05 at 2560, up to 1.4) instead of a fourth arrangement.
3. Status is said three times on the same screen (list foot "4 agents at work", the mono run lines under the list, the rail's always-on Update/Updating slot), and the empty state is two cards saying the same thing side by side.
4. Several things are plainly broken: the You menu is clipped by the viewport, the status tip runs two sentences together, the selected row has a coloured outline (a hard rule), the shortcut sheet is the palette with its search box still on top, a 700 to 767px window gets the phone app.
5. The bones for a Linear-grade shell exist (kit Menu/Tip/Tabs, held lists, container-based arrangement). What is missing is a strict frame: fixed pane widths, one header height, one row height, one axis for the pane content and the chat box, and an `ultra` arrangement.

## 2. The target

Shared frame tokens (new, see section 5): `--rail-w: 56px`, `--side-w: 232px`, `--list-w: 360px` (wide) / `420px` (ultra) / `320px` when the stage is under 1240, `--head-h: 48px`, `--row-h: 52px` (two-line list row) / `36px` (one-line row), `--dock-w` as today.
Arrangements by the root's own width (`arrangementOf` in `src/next/shell/route.ts` gains `ultra`): narrow <700, mid 700 to 1099, wide 1100 to 1699, ultra >=1700.

### 2.1 Shell

```
narrow (<700)                 mid (700-1099)                 wide (1100-1699)
+--------------------+        +--+----------------------+    +--+----------+---------------------+
| head 48            |        |R | head 48              |    |R | list 360 | detail (flex)       |
| one pane           |        |56| one pane: list OR    |    |56| head 48  | head 48             |
| (list OR item)     |        |  | item (back = list    |    |  | rows     | content column      |
|                    |        |  | name in the header)  |    |  |          |                     |
| chat box           |        |  | chat box, centred    |    |  |          | chat box, centred on|
+--------------------+        |  | max --dock-w         |    |  | foot 36  | the detail pane     |
| Inbox | Work | More|        +--+----------------------+    +--+----------+---------------------+
+--------------------+

ultra (>=1700)
+------------------+--------------+------------------------------------------------------------+
| sidebar 232      | list 420     | detail (flex): content column (max 800) + its context pane  |
|  Inbox       10  | head 48      | head 48                                                     |
|  Work            | rows 52      |                                                             |
|    Pull requests |              |                                                             |
|    Tickets       |              |                                                             |
|  Plans           |              |                                                             |
|  Standup         |              |                                                             |
|  (Agents, Skills,|              |                                                             |
|   Codebase: Adv.)|              |                                                             |
|  ..spacer..      |              |                                                             |
|  Alerts       8  |              | chat box: centred on the detail pane, same axis as the      |
|  [status slot]   | foot 36      | content column                                              |
|  You             |              |                                                             |
+------------------+--------------+------------------------------------------------------------+
```

- Rail (mid, wide): 56px, icon only, 36px square targets on an 8px inset, the kit Tip says the name and the key chips. With a coarse pointer keep the name under the icon (64px wide, 48px tall items). Selected item: a fill (`--color-hover` strength), no card lift, no shadow.
- Sidebar (ultra): 232px, rows 28px tall, icon 16 + label 13px, count right-aligned in tabular numbers, the shortcut shown as key chips on hover. Work's two kinds are sub-rows, so the "Pull requests | Tickets" switch above the list is removed at ultra. Everything "More" holds is listed inline; no More menu at ultra.
- More: when it would hold one or two items (Basic holds only Standup, `x-menu-more-1440.png`) the items go on the rail themselves; the menu exists only from three items up.
- Status slot: a reserved, EMPTY 36px place while nothing is wrong (no "Update" button, no spinner label). A trouble shows its icon in its tone with the tip; "a newer version is out" is a small accent dot on the You avatar and the first row of the You menu ("Update Concierge"); only an update under way shows the spinner in the slot.
- You menu: one overlay, never taller than the viewport minus 16px, flips/shifts to stay inside. Contents regrouped to 7 rows: name header, "Work as" (a 3-way segmented row: Developer / Product / Design), "Theme" (3-way segmented: Light / Dark / System), "Level" (2-way segmented: Basic / Advanced), separator, Settings (key chip `g ,`), Update Concierge (only when there is one), Back to the old design.
- Bottom bar (narrow): unchanged in structure, 56px, the same Tip-less labelled items; selected item is a fill only.
- The band under the stage is removed. The chat box sits INSIDE the pane it speaks about (the detail pane when the list is beside, the single pane otherwise), centred on that pane's content axis. The list column runs to the bottom of the window. The mono run lines under the list (`.dock-watch`) leave the shell at every width: "agents at work" is said once, in the list's 36px foot (Tip or popover on it lists the runs).
- No page zoom from width: `fit()` in `src/main.tsx` keeps only the explicit `ui-scale` setting. Width is answered by the ultra arrangement.

### 2.2 Inbox

```
list column (wide 360 / ultra 420)            row, 52px fixed
+------------------------------------+        +---------------------------------------------+
| Inbox                 [2 new] [x repo]| 48   | (dot) Title on one line, truncated      20m |
| NEEDS YOU 10          (sticky, 28) |        |       (kind 12px) app#102  Asked you a ques.|
| row 52                             |        +---------------------------------------------+
| row 52                             |         16px gutter: ONE glyph, the status dot (8px in
| ...                                |         a 16px box) centred on the title's line.
| TO REVIEW 1                        |         Kind icon (12px, fg-4) moves to the meta line
| UP NEXT                            |         before the ref. Age right-aligned on line 1.
+------------------------------------+
| (bot) 4 agents at work           > | 36
+------------------------------------+
```

- Row: fixed 52px (title `truncate`, one line; meta line: kind icon, ref in mono 11px, why, truncated). No two-line titles, so every row and every skeleton row is the same height. Padding 8px 12px, 2px between rows, radius control.
- Selected row: accent wash only (`color-mix(accent 12%, surface-1)`), no inset ring, no shadow.
- Section heading: 28px, sticky at the top of the scroll region, 11px label + count; 8px above from the second on.
- LevelIntro leaves the list flow. It is shown once as the kit's toast-style note anchored above the chat box (or as the first row of the home pane), so dismissing it moves no row.
- mid (700 to 1099), list alone: the list is a centred column, max 880px, with ONE-LINE 36px rows in columns: `dot 16 | kind 16 | ref 72 mono | title flex | why max 280, fg-3, right | age 40`. No stretched two-line rows with the age 600px from the title.
- narrow: 52px two-line rows, full width, 16px side padding.

### 2.3 Home pane (nothing open, wide and ultra)

```
+-------------------- detail pane ----------------------+
|                                                       |
|        (centred block, max 560, no card, no border,   |
|         vertically centred in the room above the box) |
|        START HERE                                     |
|        chore(billing): it changes the proration ...   |   title 18, 2 lines max
|        app#102 . Asked you a question                 |
|        [Open  (Enter)]                                |   one primary, key chip inside
|        ---- hairline ----                             |
|        Up next                                        |
|        (dot) AC-200 read the diff and checked     30m |   3 one-line 36px rows, the next three
|        (dot) AC-205 path the agent read ...       30m |
|        (dot) AC-210 changes the proration ...     30m |
|                                                       |
|        [ chat box, same centre axis, --dock-w ]       |
+-------------------------------------------------------+
```

- Removed: the bordered card, the sentence "then 3 more questions, 1 failed run, 5 PRs with feedback..." (it repeats the section counts), "0 shipped today" (show "N shipped today" only when N > 0).
- Work's home is the same block with the first row of the list as "Start here" for Work's first section; the heading "Pick one to open / 4 under "Needs you"" goes. Under it one line of key chips: `J` `K` move, `Enter` open, `/` filter.
- Empty: ONE message for the page. The list column says nothing but its heading and a 36px quiet line ("Nothing needs you"); the pane holds the single calm block (check icon, "You are caught up", one action "See all work"). No card in the list column.

### 2.4 Work list

```
wide (list 360)                                ultra (list 420; kinds live in the sidebar)
+------------------------------------+         +------------------------------------------+
| Work            [PRs | Tickets]    | 48      | Pull requests     [To review | Mine]     | 48
| [search Filter      ] [To review v]| 40      | [search Filter                        ]  | 40
| NEEDS YOU 4                        | 28      | NEEDS YOU 4                              |
| row 52 ...                         |         | row 52 ...                               |
| v Stack of 3              (layers) | 32      | v Stack of 3                             |
| | row 52   1/3                     |         | | row 52                                 |
| | row 52   2/3                     |         | | row 52                                 |
+------------------------------------+         +------------------------------------------+
```

- Two rows of chrome, not three: the kind switch moves into the 48px header at the right (segmented, size 28, icon + short label "PRs" / "Tickets"); the toolbar row holds the filter (28px, ghost: fill only, no shadow, no ring until focus, key chip `/` at its right while empty) and the scope as a 28px segmented control ("To review | Mine") of the SAME size and style as the kind switch. For tickets the count ("12 tickets") sits beside the title in fg-3; the scope's place stays reserved.
- Rows: the Inbox's row, identical. Stack: a 32px group line ("Stack of 3", chevron) then its rows indented under a 1px rail on the left (`border-left` in `--line`, 12px in), not a padded box; the `1/3` chip stays on the meta line. Opened stack: the group line takes the selected wash.
- Advanced "Select": a 28px ghost icon button at the end of the toolbar row; the running bar at the foot stays, 48px, one primary.
- mid: one-line 36px rows in columns as the Inbox at mid, with a `stack` column (32px) before the why. narrow: 52px rows.

### 2.5 Command palette and shortcut sheet

- Palette: 640px wide at every arrangement (720 at ultra), top at 12vh, material `--overlay` + `--e3`, backdrop a 40% dim with NO blur. Input row 48px, placeholder "Search or run a command". Groups with 28px headings (Go to, Pull requests, Tickets, Commands). Row 36px: the destination's OWN icon (not a bolt on every row), label, hint in fg-3, and the shortcut as key chips at the right (`G` `I` for Inbox, and so on). Selected row: a fill only. A 32px foot: `Up/Down` move, `Enter` open, `?` shortcuts, as key chips.
- Shortcut sheet: its own kit Dialog (not the palette): title "Keyboard shortcuts", no search box, groups (Go to / Lists / The open item / Chat box), two columns from 900px of window width, one column below, row 28px with the label left and chips right. Only the keys that work on the current place; no scroll at 900px height.

### 2.6 Alerts lane

- Anchored to the bell, bottom-aligned with it and growing upward, 400px wide (not 512), height by content with `max-height: min(576px, 100% - 32px)` and a minimum of 160px for the empty state (today the empty lane is 576px of nothing, `x-alerts-1440.png`).
- Tabs renamed "Unread | All" (today "Needs you 8" beside an Inbox whose section is "Needs you 10", `y-alerts-1440.png`).
- Rows 32px on ONE column grid: `tone icon 16 | source icon 16 | source 96 | words flex | ref 64 mono | age 32`; children of a group indent the first two columns only, so the words column stays on one edge.

## 3. Ranked fix list (most visible first)

1. **Wide screens are an empty stage with one small card.** `x-inbox-2560.png`, `work-2560-dark.png`, `work-1920-dark.png`: list 400px, then ~2000px holding a 540px bordered card at the top. Cause: `Home` (`src/next/inbox/Home.tsx`, `pt-24`, `.card h-72 max-w-lg`), `WorkHome` (`src/next/shell/Work.tsx`), no `ultra` in `arrangementOf` (`src/next/shell/route.ts`), `columnStyle` `clamp(320px, 28%, 400px)` in `NextApp.tsx`. Fix: add `ultra` (>=1700) with the 232px sidebar and a 420px list; rebuild the home pane as 2.3 (no card, centred block with "Up next" rows, on the chat box's axis).

2. **Width is answered with page zoom.** Measured `document.documentElement.style.zoom = 1.05` at 2560 (rail 84px instead of 80 in every 2560 shot); 1.4 from 3360. Cause: `fit()` in `src/main.tsx`. Fix: keep only the explicit `ui-scale` choice; `auto` means 1. Needs the lead's yes: it also touches the old design.

3. **A full-width band under the stage, and the chat box on its own axis.** `inbox-1440-dark.png`, `inbox-item-1440-dark.png`: the box spans x 360 to 1160 (centre 760, the stage's), the home card is centred at 950 (the detail pane's), the open item's header starts at 485 and its text at 497; the box also runs under the list column (list ends at 460). Cause: `ChatDock` mounted after the stage in `NextApp.tsx` (sibling of the list+detail flex row), centred on the whole stage. Fix: mount the dock's slot inside the pane it serves (detail pane when `beside`, else the single pane); `width: min(var(--dock-w), 100% - 48px)`, centred; the list column runs to the window's bottom. The page content column and the box share one centre line.

4. **Status said three times.** `inbox-1440-dark.png`: list foot "4 agents at work", directly under it the mono lines "PR 6001 reading the diff 1:14:01 ...", and the rail's "Updating" spinner in run-blue. At 1100 and 820 the mono lines vanish (`inbox-1100-dark.png`), so the same state is shown differently by width. Cause: `Inbox.tsx` foot `Line`, `AgentWatch` (`src/next/dock/AgentWatch.tsx`, `.dock-watch*` in `src/next/work/work.css:1805`), `TroubleButton` (`src/next/shell/Status.tsx`). Fix: keep the list foot only (36px, Tip lists the runs); remove the watch strip from list pages; the status slot is empty when idle (2.1).

5. **The selected row wears a coloured outline and a shadow.** `inbox-item-1440-dark.png`, `y-work-pr107-2560.png` (violet ring around the open row). Cause: `.sel-row` in `src/index.css:502` (`inset 0 0 0 1px color-mix(accent 40%)` + `--e1`). Fix: wash only, `background: color-mix(in oklab, var(--sel-tint, var(--accent)) 12%, var(--surface-1))`, no box-shadow. Same for the rail's `.sel` (`src/index.css:493`): fill, no `--e1`.

6. **Rows have two heights, two stacked glyphs, and wrap.** `work-1440-dark.png`, `inbox-1100-dark.png`: 60px and 80px rows mixed; the kind icon sits over a status dot that floats between the two text lines; at 1100 most titles wrap and the why is cut ("Its run failed while runnin..."). Cause: `Row` in `src/next/inbox/Rows.tsx` (`line-clamp-2`, the `flex-col` gutter with `Kind` then the dot, `py-2.5`). Fix: the 52px row of 2.2 (title `truncate`, one glyph in the gutter, kind icon on the meta line). `REAL` becomes the same height, so the skeleton and the rows match exactly.

7. **Three stacked control rows over the Work list; two segmented switches of different size.** `work-1440-dark.png`: title (56) + full-width tabs (44) + filter and "To review | Mine" (48) = 148px before the first row; the big switch above a small one reads as nested tabs; the filter has its own shadow and ring. Cause: `Work.tsx` (`header h-14`, `Tabs full`), `WorkList.tsx` toolbar (`h-12`, `Filter` with `shadow-sm ring-1`, `Tabs size="sm"` in a `w-32` box). Fix: 2.4, two rows (48 + 40), both switches 28px and one style, ghost filter.

8. **The You menu is cut off by the viewport.** `x-menu-you-1440.png` (913px tall): the last row "Back to the old design" is clipped at the bottom edge and the menu covers the chat box. Cause: 13 rows in `youItems` (`NextApp.tsx`) and no max-height/collision handling in `src/design/Menu.tsx` / `src/design/pop.ts`. Fix: `max-height: calc(100dvh / var(--z,1) - 16px)` with scroll inside the menu, shift into the viewport; regroup to 7 rows with segmented rows (2.1).

9. **A list stretched across the window at mid.** `work-820-dark.png`, `inbox-820-dark.png`: two-line rows 700px wide with the age at the far right, a long title wrapping to a second full line. Cause: the same `Row` drawn at any width; `column` is `flex-1` when not `beside`. Fix: in the list's own container query (>= 640px of list width) draw the one-line 36px columns row (2.2); cap the list at 880px, centred.

10. **The empty state is two cards saying the same thing.** `z-inbox-empty-1440.png` ("Nothing needs you" card in the list + "You are caught up" card in the pane), `z-work-empty-1440.png` ("Nothing to review" + "Nothing to open / The list beside this is empty"). Cause: `CaughtUp`/`Calm` in `Inbox.tsx`, `empty` in `WorkList.tsx`, `Home`'s else branch, `WorkHome`. Fix: 2.3, one message per page; when `beside`, the list shows a quiet 36px line and the pane the single calm block with the one action. `Calm` loses its border (`rounded-card border border-line bg-surface-1`).

11. **The shortcut sheet is the palette with its search box.** `x-shortcuts-1440.png`: the input still reads "Jump to a PR or ticket, or run a command... (? for shortcuts)" over a list of keys, one narrow column, cut at the bottom (scrolls), with rows that do not apply here ("Move an account in the fallback order (Settings)"). Cause: `sheet` state inside `src/components/Palette.tsx`; `shortcuts()` in `NextApp.tsx:764`. Fix: its own Dialog as 2.5, grouped, two columns, filtered to the place.

12. **The palette: one icon for everything, no keys, an outlined row, the whole app blurred.** `x-palette-1440.png`, `x-palette-2560.png`: a bolt on all eight rows, no shortcut chips although every "Go to" has one, the selected row has a 1px ring, `backdrop-blur` over the app. Cause: `Palette.tsx` (`icon: Zap` for every command, `.palette` class line 151 `backdrop:backdrop-blur-[2px]`). Fix: 2.5; commands carry `icon` and `keys` from the places (`paletteViews`, `moreItems` already hold both).

13. **The status tip runs two sentences together.** `y-work-budget-hover-1440.png`: "Today's budget is nearly spent A newer version is out". Cause: `tip={all.map((x) => x.says).join('\n')}` in `Status.tsx`, and `.tip-text` (`src/design/Tip.tsx:146`) does not keep line breaks. Fix: `white-space: pre-line` on `.tip-text`, or pass an array and let Tip draw one line each. Also the label "Budget" is coloured text: keep the icon in the tone, the label in fg-2.

14. **A permanent Update control, "Updating" forever in the default mock.** Every default shot (`inbox-1440-dark.png`): a spinner with a run-blue label in the rail. Cause: `TroubleButton`'s first branch renders Update/Latest/Updating whenever there is no trouble. Fix: 2.1 (empty reserved slot when idle; the update lives on You). Check the mock's default `/update` answer too: it reports busy without `MOCK_UPDATE`.

15. **The level note sits in the list and pushes it down.** `inbox-1440-dark.png` (first heading at y 169) against `y-alerts-1440.png` (y 71): dismissing it moves every row up 98px; it is a tinted card with an outlined button inside, and three lines tall at 1100 (`inbox-1100-dark.png`). Cause: `<LevelIntro />` between the header and the scroll region in `Inbox.tsx`. Fix: out of the flow (2.2).

16. **A 700 to 767px window gets the phone app.** `x-work-760.png`: old-style Tickets screen with a five-tab bar, not the new shell; the `mid` arrangement never happens under 768. Cause: `PHONE = '(max-width: 767px), ...'` in `src/main.tsx`. Fix (needs the lead: the phone app must not change): with `design = next`, the phone app only for `(max-width: 699px)` or a coarse pointer.

17. **Alerts lane: ragged columns, duplicate wording, 576px of nothing when empty.** `y-alerts-1440.png`: sources start at x 144 (top level) and 164 (children), words at 228 and 248; tab "Needs you 8" under an Inbox "Needs you 10"; `x-alerts-1440.png`: an empty 512 x 576 box saying "Nothing yet"; it opens from y 200, far from the bell at y 748. Cause: `src/next/shell/Alerts.tsx:427` (`h-144 w-128`), `alertRows.ts` row layout. Fix: 2.6.

18. **A menu for one item.** `x-menu-more-1440.png`: More opens a single row, "Standup". Cause: `moreItems` in Basic. Fix: promote to the rail under three items.

19. **Boot is a logo on an empty page, then the whole shell appears.** `z-inbox-loading-1440.png` (first capture, before config answered). Cause: `Boot` in `NextApp.tsx`. Fix: Boot draws the shell's skeleton at its final geometry (rail, list column with skeleton rows, the box's place), so nothing moves when the data lands.

20. **Header heights and edges differ per pane.** `inbox-item-1440-dark.png`: list header 56px with the title at x 100; the open item's title row at a different baseline (y 31 against 28), its tabs row ends at 125 while the list's first heading starts at 169. Fix: `--head-h: 48px` for every pane header; pane padding 16px; the first content row of every pane starts on the same line.

21. **Haze and grain on the frame.** Every dark shot: a violet glow in the top-left over the rail and list, plus `.grain` noise; hairlines read uneven against it. Fix: flat `--bg-app` for the stage, the rail one step darker, no gradient behind lists (keep the dotted ground for the Board only).

22. **No avatar fallback.** All shots: "You" is a blank grey disc. Cause: `<span className="size-6 rounded-full bg-fill" />` in `NextApp.tsx`. Fix: initials in the kit Avatar.

## 4. Components to extract or unify (kit)

- `AppFrame` (`src/next/kit`): the grid of rail/sidebar, list column, detail, and the dock slot; reads the arrangement once and exposes it by context. Replaces the hand-built flex and `columnStyle` in `NextApp.tsx` (also used by Codebase's repo column and Settings' `--settings-nav`).
- `NavItem` + `Rail` + `Sidebar` + `BottomBar` from one items array (icon, label, keys, count, children): today `item()` in `Rail.tsx` is re-implemented inline for the repo switch, Alerts, Status and You in `NextApp.tsx`.
- `PaneHeader` (48px: title, count, actions slot) for Inbox, Work, Repositories, and the open item's first row; replaces the three `header h-14` copies. `src/next/kit/PageHead.tsx` is the natural home.
- `ListRow` (52px two-line and 36px one-line by container query), `ListSection` (sticky heading + count), `StackGroup`, `ListSkeleton` (same heights): from `src/next/inbox/Rows.tsx` into the kit; Alerts rows, the home pane's "Up next", the palette rows and Agents can share the one-line variant.
- `Segmented` (sizes 24/28, icon + label): one control for the kind switch, To review/Mine, Alerts' tabs, and the You menu's theme/level/role rows (`src/components/Tabs.tsx` moved into `src/design`).
- `FilterInput` (28px ghost, key chip, clear): from `WorkList.tsx`'s local `Filter`; Codebase and Skills filter the same way.
- `EmptyState` (icon, heading, one line, one action; no border): merge `Calm` (`Inbox.tsx`), `src/design/Empty.tsx`, and the inline "No repository to map yet" block in `NextApp.tsx`.
- `HomePane`: one component for Inbox's and Work's (2.3), fed a first row and the next three.
- `ShortcutSheet` (Dialog) and `CommandPalette` split out of `src/components/Palette.tsx`; both read one `keys` registry so the sheet, the palette chips, the Tips and the sidebar hover chips cannot disagree.
- `StatusSlot`: the reserved place; `TroubleButton` keeps only troubles and the busy update.

## 5. Needs from the shared foundation

- Frame tokens: `--rail-w`, `--side-w`, `--list-w` (per arrangement), `--head-h`, `--row-h`, `--row-h-1`, `--pane-pad: 16px`; the arrangement published once as `data-arr` on the root (and `@container` names for the list and detail panes) so CSS can decide without JS.
- `arrangementOf` with four values (`one | two | three | ultra` or the spec's narrow/mid/wide/ultra) and its test.
- Type ramp on the spec's values: today `--text-micro 10.5`, `meta 11.5`, `small 12.5`, `body 13`, `reading 14.5`, `title 18` (`src/design/tokens.css:344`); the spec asks 11 / 12 / 13 / 14 / 16 to 18. A 16px title step is missing (pane headers want 16, not 18).
- Radii: four today (chip 6, ctl 10, card 14, panel 20), the spec asks three; say which three and what `rounded-chip` maps to.
- Control heights 24 / 28 / 32 as tokens and as Button/Segmented/FilterInput sizes; rail and bottom-bar targets as their own tokens (36, 48 for touch).
- Selection and hover recipes: one `sel` (fill), one `sel-row` (wash), one `hov`, no shadows or rings in any of them.
- Menu/pop primitive: viewport collision (flip, shift, max-height with inner scroll), a "segmented row" item type, key chips right-aligned.
- Tip: multi-line text (`pre-line` or an array), one style.
- Overlay recipe for dialogs: dim only, no backdrop blur; `--overlay` + `--e3`; one Dialog used by the palette and the sheet.
- Dock contract: the dock exposes a slot the frame places inside a pane, with `--dock-w` and a published centre axis the pane content aligns to; the watch strip is not part of the shell.
- Decisions for the lead: auto zoom in `src/main.tsx` (fix 2) and the phone gate at 767 (fix 16) both touch code shared with the old design and the phone app.
- Flat stage background (no glow, no grain) as the default surface recipe; the dotted ground stays the Board's.
- Skeleton primitive at real row heights, static; a shell skeleton for Boot.
