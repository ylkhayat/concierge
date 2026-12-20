# Audit: Plans (list, plan, new plan, ideas, initiative, plan chat on the dock)

Evidence: 90 captures in `dev/overhaul/v3/shots/plans/` (mock with `MOCK_IDEA=1 MOCK_PLANS=more`, plus `MOCK_PLANS=none` for `empty-*`). Widths are window widths; the page's own box is the window less the 80px rail. All file names below are in that folder.

Capture notes for the lead:
- `plans-2560-dark.png` (the sweep's first capture) is black in both sweep runs: the first navigation of a fresh Chrome needs about 12s on a cold vite. It is a tool artefact, not the app. Use `p1-2560.png`, `p2-2560.png`, `p4-init-2560.png` for 2560.
- Basic vs Advanced: the mock's level overrides `localStorage.level`; I switched it with `POST /config {"level":"advanced"}`. Files with `-adv-` are Advanced.
- Not captured: a tour playing (there is no tour in `src/plans`), the help popover (the click on "About this view" did not open it in `p1-help-1440.png`; not investigated).

## 1. Verdict

1. The concept is sound and the dotted board is the best thing on the page, but it gets the least room: at 1440 it is a 560px column beside a half-empty 480px chat lane, and below a 1400px window it disappears behind a fourth tab.
2. Too much chrome before content: page head + lane tabs + Board/Tickets row + "Part of" row + strip = four to five stacked bars (224px at 820), each with its own hairline, none sharing a baseline across the lane and the pane.
3. Nothing shares an edge with the chat box: the dock is centred on the whole page, the lane, the idea column and the new-plan form each use a different centre, so every screen reads as misaligned.
4. Status is said up to five times while drafting, answers are shown twice, and there are two or three ways to create or send on most screens. The inspector floats over the node it edits.
5. Ultra-wide is a stretched mid layout: 475px cards holding one short line, a 220px map card at each end of a 2000px wire, a 756px idea column beside 1300px of nothing. Three real defects on top (see fixes 5, 12, 13).

## 2. The target

Bands are read from the page box `W` (container query on the Plans root, not the window). These replace `FROM` and `TRACKS` in `src/next/dock/companion.ts`.

| band | W | window | list | lane | board | context |
|---|---|---|---|---|---|---|
| narrow | < 700 | < 780 | own pane | segment | segment (default) | sheet |
| mid | 700 to 1099 | 780 to 1179 | own pane (back arrow) | segment | fills (default) | sheet, 60% height |
| wide | 1100 to 1699 | 1180 to 1779 | 240 | 360 | rest (>= 500) | takes the lane's track |
| ultra | >= 1700 | >= 1780 | 280 | 440 | rest | 340, always there |

Checks: W=1360 (1440 window) gives a 760px board (three columns; today 560, two columns and an orphan). W=1200 (1280 window) gives 600 (two columns; today no board at all). W=2480 gives 280 + 440 + 1420 + 340.

### 2.1 One plan

Chrome is two rows, both shared by the lane and the pane so their hairlines meet:

- Row A, 48px, the page head: back arrow (narrow, mid) · title (inline edit, hugs its text, max 40ch) · status chip directly after the title (dot + short verdict, "6 days over", full sentence in the tip) · spacer · view switch `Board | Tickets` (segmented, 28px) · stage chip `Fit` (28px, opens the popover) · `?` · the one primary (28px) · `...`.
- Row B, 36px: over the lane the tabs `Chat | Questions 2 | Brief` as plain underlined tabs (no pill container); over the pane the strip (what is changing now, or the draft line) with `To be decided 2` at its end. Same height, same hairline y.

Removed or merged: the Board/Tickets row (into row A), the "Part of" row (into the context pane at ultra, into the `...` menu and a small chip at the start of the strip elsewhere), the initiative row (its projects become the board's nodes, its two actions go to the primary slot and the `...` menu), the centre "Drawing the plan..." block, the "EARLIER" divider when there is only one run.

```
ultra (W >= 1700), e.g. 2560
+----+--------- 280 --+------------ 440 ----------+------------------ rest ------------------+---- 340 ----+
|rail| Plans      [+] | Seat pausing  (!) 6 days over          [Board|Tickets] [Fit v] ? [Apply] ...       |  row A 48
|    +----------------+---------------------------+------------------------------------------+-------------+
|    | IDEAS          | Chat  Questions 2  Brief  | * Draft of 3 changes, 1 day earlier  Details  Discard  ?2 | row B 36
|    |  o Let teams.. +---------------------------+------------------------------------------+-------------+
|    | PLANS          | conversation, text <= 64ch| dotted ground                            | Properties  |
|    |  @ Teams mana..| questions as rows         |   [ties] [ goal ] [ties]                 | Part of     |
|    |    Seat pausi..|                           |   [stream][stream][stream][stream]       | Appetite    |
|    |  Acme for De.. |                           |   cards 280 to 360 wide, group centred   | Forecast    |
|    |  Referral pr.. |                           |                                          | Waits on    |
|    +----------------+---------------------------+------------------------------------------+ (a selected |
|    | (quiet slot)   |  [ chat box: left edge = lane text edge, width --dock-w ]            |  ticket or  |
+----+----------------+----------------------------------------------------------------------+  epic here) +

wide (1100 <= W < 1700), e.g. 1440 and 1280
+----+---- 240 ---+------- 360 --------+--------------- rest (>= 500) ---------------+
|rail| Plans  [+] | Seat pausing (!) 6 days over      [Board|Tickets] [Fit v] ? [Apply] ... |
|    +------------+--------------------+---------------------------------------------+
|    | list       | Chat Questions Brief| strip                                  ?2  |
|    |            | lane                | board, 2 to 3 columns                       |
|    |            | (a selected node    |                                             |
|    |            |  opens here, in the |                                             |
|    |            |  lane's track, with |                                             |
|    |            |  a close button)    |                                             |
+----+------------+--------------------+---------------------------------------------+

mid (700 <= W < 1100), e.g. 1100 and 820          narrow (W < 700)
+----+--------------------------------------+     +--------------------------+
|rail| <- Seat pausing (!)   ? [Apply] ...  |     | <- Seat pausing  [Apply] |
|    | [Board | Chat | Questions 2 | Brief] |     | [Board|Chat|Questions 2] |
|    | strip                            ?2  |     | strip                    |
|    | board, full width, 3 columns         |     | streams as one column,   |
|    | (inspector: sheet from the bottom,   |     | the board scrolls        |
|    |  60% height, board still visible)    |     | (inspector: full pane)   |
+----+--------------------------------------+     +--------------------------+
```

Rules for the board (`planBoard.ts`): stream cards 280 to 360 wide, as many columns as fit, the group centred, a short last row left-aligned to the grid (not centred); every card in a row the same height; a card shows up to 6 tickets then `+n more` as a button that opens the stream; when the height is short the ground scrolls vertically (the board is the pane's one scroll region) instead of shrinking every card to `+n more`; the goal card hugs its title (min 320, max 560) and the tied plans sit beside it only when the ground is >= 760 wide, else as one line of chips under it. The dotted ground is always drawn, also while empty or drafting (static skeleton cards at real sizes).

Default segment at mid and narrow: Board; Questions carries its count and is the default only when questions are unanswered.

### 2.2 The list

One-line rows, 32px, grouped under two 24px labels (`IDEAS`, `PLANS`); an initiative is a row with its projects indented 16px under it.

```
| Plans                         [+ v] |   + opens a menu: New plan (N), New idea (I), New initiative
| IDEAS                               |
|  o  Let teams pause a plan    proj. |   meta right-aligned, 12px, muted
| PLANS                               |
|  @  Teams manage their own seats  1 |
|       Seat pausing        3 wk  (o) |   one status ring (draft / published / progress), tip says the words
|  Acme for Desktop: Admini...    (.) |
|  ~  Referral programme              |   spinner replaces the ring while drafting; no "Drafting..." line
```

Removed: the "New idea" row and the "How they are tied" row (the latter becomes a `List | Map` icon switch in the list head, Advanced only), the second line of every row, the two-icon standing (cloud + ring), the purple tint on the selected row (use the neutral `--fill` like the inbox). At mid and narrow the list is its own pane with the same rows at 36px.

### 2.3 Idea view

Same page head as a plan (back arrow inline at mid and narrow, not a second row; `...` holds "Set aside" and "Make it a project of its own"; one primary).

- narrow, mid: one column, `[Chat | Brief]` segments, text capped at 64ch, the column's edges equal to the chat box's edges.
- wide: list 240 | conversation (rest, text 64ch, left-aligned to the chat box's left edge) | brief pane 360.
- ultra: list 280 | conversation 640 | brief pane (rest, max 560, then free ground).

The brief pane is a properties pane, not a card: title "Brief", the size chip, the text, then 32px rows `Relation` (kit Menu: Adds to / Reshapes / Separate), `About` (kit Menu of plans), `Context`. No native `<select>`, no outlined button inside the box.

### 2.4 New plan and new idea

- Page head "New plan" with the segmented `Project | Initiative` in it; no icon tile, no "Pitch a new project" hero, no hairline above the form.
- The form is a column with the chat box's exact edges: name field, appetite chips (one row). The brief is typed in the chat box: remove the grey pseudo-field that says "Write the brief in the box below" and the disabled "Break it down" button (the box's send is the one primary; its placeholder already says what to write).
- "Or plan into a project": wide and ultra, a 340px context pane whose title sits in a 48px head on the page head's baseline; mid and narrow, a second segment `From Linear`.
- New idea: keep the quiet centre block, centred on the chat box's centre; `For` chips on one row.

### 2.5 Initiative

The same plan layout. The board's stream cards are its projects (title, `3/8`, `3 wk`, press opens the project); epics not split yet are dashed cards. "Split into projects (2)" is the page's primary until none is left, then "Put in Linear" takes the slot; the other lives in `...`.

### 2.6 How plans are tied (Advanced)

Page head "How plans are tied". Cards 280px with the full title on up to two lines, columns at most 240px apart, the whole graph centred in the ground. Reached from the list head's switch.

## 3. Ranked fixes

1. **The board is hidden at laptop widths and squeezed at 1440.** `p1-1280.png`, `p1-1100.png`, `p1-820.png` (the page is two questions and a void; the plan is the fourth tab), `p1-1440.png` (560px board, third stream orphaned, goal cut to "Tea..."), against `p1-plantab-1100.png` where the same board at 740px is fine. Cause: `src/next/dock/companion.ts` `FROM = {wide 1700, mid 1320, tabbed 1020}`, `TRACKS` (list 360/320/280, lane 560/480). Fix: the table in section 2; Board is the default segment when not beside; update `dev/preview/plansdock.mjs` `WANT`/`bandFor` and `companion.test.ts`.
2. **Four to five stacked bars.** `p1-plantab-820.png` (head, tabs, Board/Tickets, Part of, strip), `p1-1440.png`. Cause: `src/plans/view.tsx` `planPane` (`planBar` from `bar.tsx:459` `h-11`, `InitiativeLine` `h-11` in `initiative.tsx`, `PaneStrip` `h-9`), plus the lane's `Tabs` in `chat.tsx`. Fix: rows A and B of section 2.1; move the view switch and the stage chip into `PageHead`; delete the `InitiativeLine` row.
3. **Nothing lines up with the chat box.** `p1-2560.png` (box 902 to 1741, lane 462 to 1048), `idea-2560.png` (column 1133 to 1889), `idea-1440.png` (column 560 to 1280, box 360 to 1160), `newplan-2560.png`. Cause: the dock is centred on the page box; `idea.tsx:309` `mx-auto max-w-190`; `list.tsx:147` `mx-auto max-w-155`. Fix: one shared column (foundation need 1); idea and new-plan columns use it.
4. **The inspector covers what it edits and is cut off.** `p1-adv-ticket-1440.png` (goal and the selected stream hidden), `p1-adv-ticket-2560.png` (covers the third stream with 1400px free; "Waits on" clipped by the footer), `p1-plantab-ticket-820.png`. Cause: `inspector.tsx:56` `absolute inset-y-3 right-3 w-80`. Fix: context track at ultra, the lane's track at wide, bottom sheet at mid, full pane at narrow. Inside: title first (it is now under a "Try a move" block), then 32px label/value rows, description, relations; one scroll.
5. **"To be decided" opens the wrong thing.** `p1-tbd-1440.png`, `p1-adv-tbd-1440.png`: one real click on "To be decided 2" shows the "How this plan is made" dialog and no menu (measured: no popover open, the dialog open). Cause not traced: start at `strip.tsx:55` (the `Menu`) and `view.tsx` `onTbd={setSelected}` / `setCfg`. Fix the routing, then show the decisions as a menu whose items select their node.
6. **Status said five times while drafting.** `p3-drafting-1440.png`: list spinner + "Drafting...", "EARLIER · running", "Working 2s", strip "Reading the plan...", centre "Drawing the plan...", plus a disabled primary. Cause: `PlansWorkspace.tsx` row sub-line, `chat.tsx` activity divider, `strip.tsx`, `view.tsx` empty block. Fix: keep the list spinner (no words), the strip line and the lane's working line; the board shows skeleton cards on the dotted ground (the ground is missing in this state).
7. **The verdict floats in the middle of the head, in red, and is cut.** `p1-2560.png` (x=899, 300px from the title), `p1-1100.png`, `p1-820.png` ("...3-w..."). Cause: `src/next/kit/PageHead.tsx:131` gives the name `flex-1 max-w-sm`, so `sub` starts at a fixed offset; `view.tsx` colours the sentence `text-fail-text`. Fix: a status chip right after a title that hugs its text; colour in the dot only.
8. **Ultra-wide stretches instead of composing.** `p1-2560.png` (475px cards, one line each), `map-adv-2560.png` (220px cards truncating titles at the two ends of a 2000px wire), `idea-2560.png`, `newidea-2560.png`. Cause: `planBoard.ts` `w = (full - gaps) / cols` with no cap; `plansMap.ts` spreads columns over the full width. Fix: card caps and the context pane (2.1), map rules (2.6), idea panes (2.3).
9. **The list: two-line rows, cryptic marks, two ways to create.** `plans-820-dark.png`, `p1-1440.png`. Cause: `PlansWorkspace.tsx` (rows `flex-col !py-2`, `Standing`, the "New idea" and "How they are tied" buttons, `bg-accent-soft/50`). Fix: section 2.2.
10. **Answers shown twice, three ways to send.** `p1-picked-1440.png`: "Answered" marks and "Answer all 2" in the lane, the same picks again as chips over the chat box, and the box's send. Cause: `chat.tsx` questions footer and the dock's picks row. Fix: picks live in the question rows only; the chat box's send button reads "Answer 2" when picks are pending; remove "Answer all" and the chips. "Take its picks" stays as a ghost button.
11. **Short windows empty the board.** `p2-short-1440x720.png`: every card is a title and "+4 more". Cause: `planBoard.ts` `fit = floor((cell - HEAD - 8) / ROW)` with `overflow: hidden` on `.pb-ground`. Fix: min 3 rows per card, the ground scrolls vertically.
12. **React error when the width crosses a band.** Console in `p1-1100`, `p1-1280`, `p2-2560` runs: "The final argument passed to useLayoutEffect changed size". Cause: `src/components/Tabs.tsx` effect deps `[at, options.length, ...options.map((o) => o.id)]`. Fix: one joined key, `options.map((o) => o.id).join('|')`.
13. **React error on opening the inspector.** Console in `p1-adv-ticket-1440`, `p1-plantab-ticket-820`: "two children with the same key". Cause: a list in `src/plans/inspector.tsx` (not traced to the line). Fix the key.
14. **Text cut without an ellipsis or with too little left.** `p1-1440.png` strip "lands 1 day earli" and "Details" gone (`scenario.tsx` line in `strip.tsx`); `p4-adv-1440.png` chip "Seat pausing · 3/8 ·" (`initiative.tsx` `overflow-hidden`); `p1-adv-tickets-1440.png` ticket names "Admi...", "Paus..." (`TicketTable.tsx` title column); `p2-820.png` title "Acme for Desktop: Adm". Fix: `OneLine` from the kit everywhere; the table drops its timeline column under 720px and gives the title at least 280px.
15. **Idea view breaks the kit.** `idea-1440.png`, `idea-820.png`: native `<select>` (`idea.tsx:335`, `:364`), an outlined button inside the brief box, seven controls in the box, the question's chips 17px left of the text above them, a 32px primary where plans use 28px, the back button on a row of its own. Fix: section 2.3.
16. **New plan has no head and a fake field.** `newplan-1440.png`, `newplan-820.png`, `empty-1440.png`: a stray hairline at y=40, the grey box that looks like an input but only points at the chat box, a disabled glowing "Break it down" (`list.tsx:248` custom shadow) beside the box's send, the right pane's title off the head's baseline (`list.tsx:333`). Fix: section 2.4.
17. **Board details.** `p2-1440.png`, `p2-2560.png`: cards of unequal height in a row, a centred orphan in the last row, a "quick answer" icon on every card (five identical icons), the progress bar in the accent while done marks are green. Cause: `planBoard.ts`, `planboard.css` `.pb-bar::after { background: var(--ok, var(--accent)) }`, `PlanBoard.tsx` header button. Fix: equal row heights, left-aligned last row, the ask icon at opacity 0 until the card is hovered or focused, one progress colour.
18. **The PRD panel lies about where you are.** `p1-adv-prd-1440.png`: "Tickets" stays selected while the agreement shows (as a skeleton in the mock). Cause: `view.tsx` `prdOn` is outside the view switch. Fix: make "Agreement" a third option of the view switch in Advanced, or open it in the context pane.
19. **Chat lane noise.** `p1-chat-2560.png`, `p2-1440.png`: "EARLIER ... 19:00 · 55s v" above a single run; change chips with glyphs "↔ + ✂" and trailing dots that explain nothing. Cause: `ActivityFeed` in `chat.tsx`, `history.tsx`. Fix: no divider for one run; changes as one line "3 changes" that opens them in place.
20. **Advanced "Streams" view is the loudest thing in the app.** `p2-adv-streams-1440.png`: filled colour blobs, labels cut at the right edge ("~F", "~M"). Cause: `src/components/PlanStream.tsx`. Fix: outside this pass unless there is time: lower the fills to 12% and clip labels with an ellipsis; or drop "Overview" and "Streams" from the switch and keep Board and Tickets.

## 4. Components to extract or unify

- `SplitView` (kit): list | lane | pane | context tracks by container band, with the segment fallback. Replaces the hand-rolled list column in `PlansWorkspace.tsx` and `Companion.tsx`; the inbox and Work can use it.
- `ListRow` (kit): 32px one-line row with icon, title, right meta, status glyph, indent level, selected and keyboard state. Replaces the three button blocks in `PlansWorkspace.tsx`.
- `StatusRing`: one glyph for draft / published / progress with a tip. Replaces `Standing`.
- `PropertyRow` and `PropertiesPane`: 32px label/value rows with a kit Menu or stepper as the value. Used by the inspector, the plan's context pane, the idea's brief pane, the stage popover ("Tune"), and "How this plan is made".
- `Sheet`: the bottom sheet for mid, sharing the overlay material.
- `BoardGround` + `BoardCard`: the dotted ground and the soft box as kit pieces (`.pb-ground`, `.pb-box` duplicate what `src/next/work/Board.tsx` draws); `PlanBoard`, `PlansMap` and the Work board compose them, so a tour can point at plan nodes later.
- `ViewSwitch`: the segmented control used for Board/Tickets, Project/Initiative, Chat/Brief. Today there are two looks (pill container in the lane, the same in the pane, radio chips elsewhere).
- `ChoiceChips`: single- and multi-choice chips, one style (questions, appetite, "For", rules dialog use four slightly different ones).
- `EmptyBlock`: one line + one action, used by the empty board, the empty chat ("Nothing said yet") and the empty Linear list.

## 5. Needs from the shared foundation

1. A shared content column for the chat box: tokens `--dock-x` and `--dock-w` published by the shell per page layout, so a page can align a column to the box. For split pages decide once (lead): the box's left edge equals the lane's text edge at wide and ultra, centred at mid and narrow. Today it is centred on the page box and matches nothing.
2. Container bands as one source: `narrow < 700`, `mid < 1100`, `wide < 1700`, `ultra`, exported from one module (today `companion.ts` and `PageHead.tsx` `BESIDE` each hold numbers) with named container queries in CSS.
3. Row and bar heights as tokens: `--head-h: 48px`, `--bar-h: 36px`, `--row-h: 32px`; controls 24 / 28 / 32. Plans uses 56 (head), 44, 36, 30, 26, 22.
4. `PageHead`: a title that hugs its text, a `status` slot directly after it, a `center`/`tools` slot for a view switch, the back arrow inline at every band. Remove the fixed `max-w-sm` name box.
5. Selection and hover fills: one neutral `--fill` for a selected row, `--hover` for hover; no accent tint for selection.
6. `Tabs`: an underlined variant for row B, and the dependency fix (fix 12).
7. The rail's quiet slot ("PR 6001 reading the diff ...") sits under the list at wide and vanishes below; it needs one home that does not depend on the page's list width.
8. Skeleton pieces at real sizes for a board card and a list row.
9. Sweep tooling: warm the page before the first capture (the 2560 shot of every sweep is black), and add plan screens (`/plans?plan=p1`, `p2`, `p3`, `i1`, `new`, `idea`, `map`) to `SCREENS`; `?plan=` already works.
