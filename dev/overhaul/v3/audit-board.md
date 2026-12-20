# Audit: the Board slide (map, conversation column, picture column, lane, tour, Explain map, Pair view)

Auditor's evidence: `dev/overhaul/v3/shots/board/` (sweep: `<screen>-<width>-dark.png`, `*-1440-light.png`, sheets), `shots/board/extra/` (single shots: lane open, lens, node open, rails, play, Explain, pair states), `shots/board/film/` (a tour step at 1440 / 2560 / 820), `shots/board/tour-1440/`. All paths below are relative to `dev/overhaul/v3/shots/board/`.

Caveats on the evidence:
- `pair-rich / small / intent-only / understanding-only` in the first sweep were taken with `MOCK_LIST=12` and show "This is not in your lists any more" at 1920 and 1100 (PRs 112 to 115 need `MOCK_LIST=16`). The valid ones are `pair-rich-2560-dark.png`, `pair-rich-1440-dark.png` and the `extra/pair-*` files. The sweep's screen list should be run with `MOCK_LIST=16`.
- Single shots are 913px high (not 1000): the same layout, a shorter stage.
- A drawn sketch page could not be reached (pressing "Sketch" in `extra/sketch-1920.png` changed nothing in 4.5s), and the mock tours answered with ONE step, so multi-step travel was not seen; the tour findings are from one settled step and from `dev/preview/tour.mjs`.
- `dev/preview/tour.mjs` at 1440 ended `2 FAILED`, one of them the tour's own layout shift (item 14).
- The vite log repeats `inter-latin-opsz-normal.woff2 is outside of Vite serving allow list` (the worktree's `node_modules` resolves into `/Users/youssef/personal/concierge`). Not verified whether the page then draws a fallback face; check before judging type from any screenshot (foundation need F9).

Measured pane edges today (x in px, dark sweep):

| viewport | list | conversation | map | picture | dock box | lane |
|---|---|---|---|---|---|---|
| 2560 | 83 to 503 | 503 to 890 (387) | 890 to 2190 (1300) | 2190 to 2560 (370) | 903 to 1741 | 904 to 1785 |
| 1920 | 80 to 480 | 480 to 848 (368) | 848 to 1568 (720) | 1568 to 1920 (352) | 600 to 1400 | 848 to 1400 |
| 1440 | 80 to 460 | 460 to 765 (305) | 765 to 1185 (420) | 1185 to 1440 (255) | 360 to 1160 | 766 to 1160 |
| 1100 | 80 to 400 | rail 400 to 444 | 444 to 1056 | rail 1056 to 1100 | 190 to 990 | 444 to 990 |
| 820 | hidden | rail 80 to 124 | 124 to 776 | rail 776 to 820 | 104 to 796 | 124 to 776 |

## 1. Verdict

1. The concept holds (dotted ground, soft boxes, pointer and bubble), but the slide is three unrelated columns pushed side by side: three different header rows, three box styles, three type sizes, and no shared edge with the chat box under them.
2. At 1440 the stage is only 980px and still shows three panes (305 / 420 / 255): the map collapses to a vertical list, the sequence diagram's labels collide and its actors shrink to "MU" and "B". This is the single biggest "bad on the eye" cause.
3. At 2560 the map uses the top third of a 1300px pane and stretches single boxes to 690px (1250px when zoomed), while the picture column stays 370px with truncated labels: width is wasted in one pane and starved in the next.
4. The lane and the chat box do not line up at any width (left edges differ by 248 to 406px at 1920 / 1440, right edges by 44px at 2560), the lane repeats the header's primary button and contradicts its status ("Have the agent review it" above, "Merge it" below).
5. The tour, the thing that must be the smoothest, has a bubble that lies over the opened step's title and sentences, pokes out of the pane's left edge, is set in 11px mono, and the tour itself moves the lane's button by 5px.

## 2. The target

One rule for all three screens: the stage (the work pane right of the list, `.work-stage`, container name `stage`) is a CSS grid of named panes. Every pane starts with the same 36px pane header (title in micro caps left, pane controls right, hairline under it), so the three headers share one baseline. Panes are separated by one hairline, never by a rail of icons. The chat box and the lane sit in the map pane's grid column, so their edges are the same by construction (no JS measuring).

Stage width S by viewport today: 2560 gives 2057, 1920 gives 1440, 1440 gives 980, 1100 gives 700, 820 gives 740.

Arrangements (container query on `stage`): narrow S < 700, mid 700 to 1099, wide 1100 to 1699, ultra S >= 1700.

### 2.1 Board slide

Ultra (S >= 1700, e.g. 2560):

```
| CONVERSATION      (36) | Root › Solution › Process      [Business|Technical] | PICTURE  · status   ↻ (36) |
|------------------------|------------------------------------------------------|----------------------------|
| conversation          |                 dotted ground                        | Problem                    |
| 400px                 |   map content block: max 1200px, centred in the pane | Decision   | alternatives  |
| text column 72ch max  |   boxes: 200 to 360px wide, never wider              | sequence diagram (4 x 104) |
| one scroll region     |   threads column at the right of the block           | Outcome                    |
|                       |                                                      | chips row (one line)       |
|                       |   [ lane: one line, = chat box width ]               | 480px, one scroll region   |
|                       |   [ chat box, min(50rem, pane - 32px), centred ]     |                            |
```

- Columns: `400px minmax(0, 1fr) 480px`. At 2560 the map pane is 1177px.
- Chat box and lane: grid column 2, `width: min(var(--dock-w), 100% - 32px)`, `justify-self: center`.

Wide (1100 to 1699, e.g. 1920 where S = 1440):

```
| CONVERSATION 320 | map, flex (760 at S=1440), content max 100% | PICTURE 360 |
```

- Columns: `320px minmax(0, 1fr) 360px`. Same headers, same lane and chat box rule.

Mid (700 to 1099, e.g. 1440 where S = 980, and 1100 / 820):

```
| Root › Solution            [Business|Technical] [side ▸] | [Picture | Chat]      (36) |
|-----------------------------------------------------------|----------------------------|
| map, flex (660 at S=980)                                  | side panel, 320px          |
| [ lane ] [ chat box ]  centred in the map column          | one of the two, by switch  |
```

- Columns: `minmax(0, 1fr) 320px`. ONE side panel with a segmented switch `Picture | Chat` in its header (default Picture; the conversation is one click away and is also the Activity slide).
- The side panel folds (button at the right end of the map header, remembered per browser); default open when S >= 880, folded below (so 1100 and 820 viewports open on the map alone, as today, without the two rails).
- Removed: the 44px Activity rail, the 44px picture rail, the floating conversation toggle inside the ground.

Narrow (S < 700):

```
| ‹ Solution › Process        [Bus|Tech] [Picture] [Chat] |
| map, full width; lens labels become icons with tips     |
| [ lane ] [ chat box: 100% - 16px ]                      |
```

- Picture and Chat open as a sheet over the map from the right, `width: min(360px, 100% - 48px)`, overlay material (`--overlay`, `--e3`), Esc closes. The sheet never covers the lane or the chat box.

Map content rules (all widths):
- A box is 200 to 360px wide (line boxes 34px high, tall boxes 50px). The layout never stretches a box to fill the pane; spare width goes first to showing one more level of depth, then to margins. The content block is centred horizontally and starts 16px under the header.
- Zoomed into a section (crumbs showing): its rows form a column of max 720px; the picked row's detail (Does / Gives, file tiles, threads) opens in a second column beside it when the pane is >= 1100px, under it otherwise.
- Counts and thread badges sit in one right-aligned slot of fixed width in every row, including the zoomed section's own header row.

Removed or merged on the Board slide:
- The lane's primary button (the header has it). The lane says only the path and what is on the map.
- The picture column's two status rows ("Decided; 2 questions open · …" plus "Update failed / Try again"): one header row, see 2.4.
- The "Working 6m 52s" pill floating over the root's wire: the working state is the pointer's own tag.

### 2.2 The lane

```
folded (36px):   [icon] Settle 7 threads · 6 of 13                         [7 ⌄]
open (max 40% of the pane):
                 [path: 6 stops, icon + label each, one row]               [⌃]
                 thread rows, 32px each, one line, right slot: rounds · faces · state
```

- Same left edge, right edge and corner radius as the chat box; 8px gap between them.
- Folded line: icon, one sentence, at the right ONE control (count + chevron). No second button, no key chip floating as a tooltip over the picture pane.
- Open: path stops show icon AND label from S >= 700 (icons alone are unreadable, `extra/lane-open-107-2560.png`); the current stop is a filled chip. No button inside. The foot note is "7 open · 6 settled" (not "7 open · scroll").
- Tour running: `[?] question (ellipsis)   ‹ 2 / 5 ›   Esc` and nothing else.

### 2.3 The tour

- Pointer: unchanged look. Travel 200 to 350ms by distance, ease in-out, transform only.
- Bubble: `max-width: 20rem`, `min-width: 12rem`, body text 13px / 18px in the UI face (not mono), code in mono chips, 12px padding, overlay-tinted as today, radius = overlay radius with the corner at the tip squared.
- Placement order: free ground beside the node; else beside it over closed boxes elsewhere; never over the step's node, its title, its opened sentences or the parent's title row; always inside the map pane with a 12px margin (never across the pane's hairline, never over the header row, the lane or the chat box).
- Foot of the bubble: step dots (max 7, then "2 / 12") and nothing else. The lane carries the keys.
- Nothing else moves while a tour plays: the lane's right slot has a fixed width in every state.

### 2.4 Pair view (the picture pane)

```
| PICTURE   ● Decided · 2 open                         ↻  ⋯ |   36px header; status = dot + max 4 words, tip has the rest
| ● Problem      Admins removed members on leave             |   32px rows on one vertical line
| ● Decision     Paused state on the seat                    |
|     × Cheaper read-only seat        (struck, one line)     |   alternatives UNDER the decision as rows (>= 440px: beside it)
|     × Export, then remove                                   |
|     ? Does a paused seat count                              |
| [Before|Now]                                  [▷ Play]     |
|  Admin    Member row    Seats    Billing                    |   actors: equal columns, min 80px, full names, 2-line wrap allowed
|  1  clicks Pause            ──────▶                         |   each message one 28px row: number, label left of / above its arrow,
|  2  pauses the seat                 ──────▶                 |   label clipped to its own span, never over a lifeline
|  ✓ seat kept, not billed                                    |
| ● Outcome      Paused seat keeps its data                  |
| [Within] [To watch] [2 not covered]              [Check]   |   one row, wraps to a second row, never truncated to "C…"
```

- Pane widths: 480 (ultra), 360 (wide), 320 (mid, in the side panel), sheet (narrow).
- Below 320px of inner width the sequence diagram becomes a numbered list (`1 Admin → Seats: pauses the seat`), not a squeezed diagram.
- States, each in the same slots: writing (static skeleton with the real row heights: 32px rows and one diagram block of the height of a 4-message diagram), none ("No picture yet" + `Write both`), failed ("Couldn't be written" + `Try again`), stale (header status "From before the last push" + ↻ in the header's action slot, no second row).

### 2.5 Explain map

Ultra:

```
| ACTIVITY 400          | v1 · 3 files read · 1 left out · Out of date        [Update] | DETAIL 480               |
| day groups from top   | root card 320 → part cards 440 → steps 320, block centred     | picked part: its files,  |
| 32px rows             | (max 1200px), vertical centre at 1/3 of the pane              | what and why, the diff   |
|                       | [ Why line = lane ] [ chat box ]                              | link; empty: the "Why"   |
```

Wide: `320px minmax(0,1fr)`, detail opens in place inside the part card (as today). Mid: map alone plus the same folding side panel (Activity) as the Board. Narrow: one column, cards stacked full width (root, parts, steps), one scroll region.

- The Activity pane lists from the TOP (today "2 h" sits at the top and the list hangs at the bottom with 450px of nothing between, `pr-107-explain-2560-dark.png`).
- A card never truncates its own title: min widths root 280, part 320, steps 260; under that, stack.
- Skeleton = the real count when known, else ONE part card and three step rows (today three cards and five steps are drawn, then two and three land).

## 3. Ranked fix list

1. **Three panes crammed into 980px at 1440.** `pr-107-board-1440-dark.png`, `pair-agent-1440-dark.png`. Map is 420px (a vertical list, no flow), picture 255px, conversation 305px. Responsible: `work.css` `.work-stage { --pv }` and `.work-boardcols` (lines 1439 to 1462, `--pv: 22rem` from 1300px of the `work` container), the conversation sheet in `WorkLayout.tsx` (`.work-chat-sheet`, `.work-chat-toggle`, lines 940 to 960). Fix: the grid of 2.1 on a `stage` container; at mid one 320px side panel with a `Picture | Chat` switch; delete `--pv` steps and the peek/rail variants.

2. **Lane and chat box do not share edges.** `pr-107-board-2560-dark.png` (lane right edge 1785, box 1741), `pr-107-board-1440-dark.png` (lane left 766, box left 360), `pair-stale-1920-dark.png` (848 vs 600). Responsible: `Board.tsx` lines 1756 to 1789 (a `fit()` that measures `.dock-row .work-box`, re-run by three timers 120 / 400 / 1200ms and a global `transitionend` listener) and `board.css` `.xb-dock[data-lane]` (`max-width: var(--dock-w)`, lines 2326 to 2340 and the override near 2516). Fix: put lane and chat box in the map pane's grid column (2.1), both `width: min(var(--dock-w), 100% - 32px)`; delete `fit()`, its timers and listener.

3. **The tour bubble lies over the step's own header and leaves the pane.** `film/w1440-step1.png`, `film/w2560-step1.png`, `film/w820-step1.png`, `tour-1440/end-1440-dark-basic.png`. The bubble covers "The seat is marked" and its Does / Gives lines (the parent of the pointed file box), its left edge is on or past the pane's hairline (x 769 at 1440, 895 at 2560, 128 at 820 where it overlaps the conversation toggle), and the pointer rests on "lines 17-41". Responsible: `Board.tsx` 1930 to 1965 (`covers` weights the step's own parts at 20 but not its parent's title row or sentences; `board: { x: 4, y: 4, … }`), `tourPlayer.ts` `anchorOf`, `board.css` `.xb-say` (line 2112, `width: max-content`) and `.xb-say-text`. Fix: add the parent row's title and opened sentences to the never-cover set, board inset 12px, tip lands on the box's leading icon, bubble per 2.3 (`max-width: 20rem`, 13px UI face); add cases to `tourPlayer.test.ts` for "child of an opened row".

4. **Sequence diagram labels collide and actors are cut to initials.** `pr-107-board-1440-dark.png` and `pr-107-board-1440-light.png` (actors "MU", "B"; "writes pausedAt" starts left of the first lifeline), `pair-agent-1440-dark.png` ("ends sessions" drawn left of every lifeline, over the card's padding), `pair-rich-2560-dark.png` (labels end on top of lifelines; "Member…" cut at 370px). Responsible: `Flow.tsx` (`.pf-actors`, `.pf-actor`, `.pf-msg`, `.pf-say`, `.pf-loop`) and `pair.css` 650 to 800 (`.pf-actors[data-narrow]`). Fix: the row model of 2.4 (fixed 28px rows, label inside the span between the two lifelines, self-loops labelled to the right of the loop inside the next span), actor min width 80px with two-line names, list fallback under 320px; pure layout helper with a `node:test`.

5. **The map wastes and stretches at 2560.** `pr-102-board-2560-dark.png` ("Steps not written" is 690px wide, the ground below y=320 is empty), `extra/node-open-2560.png` (rows 1250px wide, text at the far left, badges 1200px away), `ticket-200-board-2560-dark.png` (a sub-line stretched over 880px, the cluster floating mid-pane with a card beside it). Responsible: `mapLayout.ts` (`MINC 110`, `MING 124`, `SIDE_MIN 440`, `TILE_MAX 420`; columns take all of `W0`), `whiteboard.ts` for the ticket board. Fix: cap box width at 360 and the content block at 1200, centre it, spend spare width on depth first (the `CFGS` ladder already orders depth), zoomed list max 720 with the detail column beside (2.1).

6. **Duplicate primary action and contradicting status.** `pair-agent-2560-dark.png` (header "Run review" and lane "Run review"; header "Have the agent review it", lane "Merge it"), `pr-107-board-1440-dark.png` ("Run revise" twice), `extra/lane-open-107-2560.png` (a third, wrapped onto two lines: "Run / revise"). Responsible: `Next.tsx` (`.nx-fold`, `.nx-fold-go`, `.nx-go`) rendered in the lane by `Board.tsx` 2895 to 2899. Fix: remove the button from the lane in both states; the folded line names the CURRENT stop of the path (the same words as the header sentence or nothing), never a later stop.

7. **Open lane is broken at every width.** `extra/lane-open-107-1440.png` (the chip's icon sits on the "S" of "Settle 7 threads"; a purple sliver of the clipped button at the bottom edge; thread texts cut at 28 characters beside empty space), `extra/lane-open-107-2560.png` (button wrapped, path stops are icons alone), `extra/lane-open-102-1440.png` (way cards clipped by the lane's foot, the same icon-over-text on "Answer its question"). Opening it also re-lays the map (sections fold to "+2 more"). Responsible: `board.css` `.nx-stop`, `.nx-stop-name`, `.nx[data-reviews] .nx-in`, `.nx-rev-hit`, `.xb-dock[data-lane][data-open]`, the `@container (max-width: 62rem / 40rem)` blocks at 1935 and 1965; `Board.tsx` lane height (`dockH`). Fix: layout of 2.2; chip = icon + 6px gap + label with `flex: none` on the icon; rows take the lane's full width; lane max height 40% of the pane with its own scroll; the map keeps its layout and is only covered at its foot.

8. **Three header rows that share nothing.** `pr-107-board-2560-dark.png`: "CONVERSATION" label at y=151, lens switch floating at the map's top right (y=151, no row), picture head with glyphs "◎ ↘ ◎" plus a truncated sentence ("…6 steps, tests cov…") and a second row "Update failed / Try again". At 1440 the sentence is "Decided; 2 questions open · …". Responsible: `board.css` `.xb-maphead`, `pair.css` `.pp-head`, `.pp-status`, `Pair.tsx` 141 to 270, the conversation header in `WorkLayout.tsx`. Fix: one `PaneHeader` (36px) per pane; picture status = dot + at most four words with the full line in the tip, retry / refresh as an icon button in the header's action slot; the lens switch lives in the map's header row at the right, crumbs at the left.

9. **Rails and a floating toggle at 820 / 1100.** `pair-agent-820-dark.png`, `pair-agent-1100-dark.png`: a 44px rail with one Activity icon, a 44px rail with two picture icons and a count, and a conversation button drawn inside the ground at (145, 163). 88px of a 740px stage go to three icons. Responsible: `WorkLayout.tsx` `.work-rail`, `.work-peek*`, `.work-chat-toggle`; `work.css` 480 to 650 and `.work-vitals-rail` (1497 onward). Fix: remove both rails; the two toggles are icon buttons in the map header (2.1 mid / narrow).

10. **Lane crumb wraps and orphans its chevron.** `extra/node-open-1440.png`, `extra/node-open-2560.png`: "Solution" / "›" on two lines before the title, in a 36px line. Responsible: `Board.tsx` 2916 to 2922 (`.xb-lane-path` holds the joined text and a trailing chevron), `board.css` `.xb-lane-path` (2381, 2391). Fix: one `Crumbs` component, `white-space: nowrap`, middle items collapse to "…", the last item bold; reuse it in the map header.

11. **Zoomed section header: badge floats mid-row.** `extra/node-open-1440.png` (red "6" at x=1053 while row badges sit at x=1150), `extra/node-open-2560.png` (x=2053 vs 2140), `film/w820-step1.png`. Responsible: `board.css` `.xb-region[data-zoom] > .xb-side` (line 743) and `.xb-region > .xb-side` (304). Fix: the region's side slot uses the same right inset and slot widths as its rows.

12. **Conversation column starts mid-message with a hard cut.** `pr-107-board-1440-dark.png`: the first visible line is the tail of a message ("server/billing.ts and the ticket.") directly under the label; `pr-110-board-1920-dark.png` shows a clipped line at y=170. Responsible: the chat sheet's scroller (`.work-chat-sheet` in `work.css`, `Chat.tsx`). Fix: an 8px top fade under the pane header (mask, no layout), scroll padding so the pane opens at the last exchange's start, message text capped at 72ch in the 400px ultra pane.

13. **Picture chips truncate to nothing.** `pr-111-board-1440-dark.png` ("Not c…", "C…"), `pr-107-board-2560-dark.png` (two chips cut with a fade). Responsible: `pair.css` `.pp-gap`, `.pp-gap-box`, `.pp-gap-act`; `Pair.tsx` `GapNode`. Fix: a wrapping row of chips at their natural width, the action (`Check`) as the header's or the row's last item, never shrunk.

14. **The tour moves the lane's button (layout shift).** `dev/preview/tour.mjs` at 1440: `FAIL zero layout shift of the tour itself … BUTTON.btn-primary.btn-sm 979.2 → 984.2, SPAN.xb-dock-acts 1092.5 → 1097.5`. Responsible: `board.css` `.xb-dock-acts` (`min-width: 3.5rem`, 2351) and `.nx-fold` padding. Fix: gone with item 6 (no button in the lane); give the lane's right slot a fixed width in all states and re-run `tour.mjs` and `shift.mjs`.

15. **Working pill over the wire, pointer on the root's title.** `pr-110-board-1920-dark.png`, `pr-110-board-820-dark.png`: "Working 6m 52s" straddles the wire under the root box; the cursor sits on the root's text. Responsible: `board.css` `.xb-tag`, `.xb-pointer:not([data-mode='idle']) .xb-tag` (514, 573), `Ticking` in `Board.tsx` 3123. Fix: the tag is attached to the pointer (right of the cursor, 8px), the pointer rests on the box's trailing empty area; tabular numbers.

16. **Explain map: truncation, dead space and a skeleton that lies.** `pr-107-explain-1440-dark.png` (part title "API" cut to "A.", file notes cut to "A s…", "T…"), `extra/explain-107-820.png` (same, plus the "Why" line 44px wider than the chat box), `pr-107-explain-2560-dark.png` (content in the left 1100px of 1670; the Activity pane empty between "2 h" and "TODAY"), `pr-107-explain-820-dark.png` (skeleton of three cards and five steps, still up after 3.5s at `MOCK_MS=250`). Responsible: `explainMap.ts` (column widths), `explainmap.css` `.xs-phead`, `.xs-frows`, `.xs-lane`, `ExplainMap.tsx` `Bone` and the building state. Fix: 2.5.

17. **Ticket board floats.** `ticket-200-board-2560-dark.png`, `ticket-200-board-820-dark.png`: boxes vertically centred with 200 to 350px of empty ground above, the "You asked · 7" card detached at the right, a title row "AC-200 read the diff and checked Todo …" cut at 820. Responsible: `whiteboard.ts` placement, `Board.tsx` non-map branch. Fix: same content block rule as the map (top-anchored, centred horizontally, max 1200), the asked card joins the column as a row with a wire.

18. **Dot ground origin sits on the pane's edge.** `extra/play-1440.png` (crop: half dots drawn on the conversation / map hairline all the way down). Responsible: `board.css` `.xb-stage` background (line 14). Fix: `background-position` offset by half the pitch (dots start 12px inside), pitch on the 4px grid (24px), identical in `.xs-ground`.

19. **Thread bar and faces crowd the section title.** `pr-107-board-2560-dark.png`, `pr-107-board-1440-light.png`: a 13-segment red / orange / yellow / green / blue bar plus two faces between "Solution" and its counts, in light theme the loudest thing on the board. Responsible: `board.css` `.xb-bar` (895 to 920), `.xb-faces`. Fix: one count badge on the section (already there, "7"); the per-state breakdown moves to the open lane.

20. **Lens switch and Before / Now are two different segmented controls.** `pr-107-board-1440-dark.png` (lens: 28px, filled track; Before / Now: 24px, pill inside a pill; PRs / Tickets in the list a third). Responsible: `board.css` `.xb-pill`, `pair.css` `.pf-switch`. Fix: the kit's one `Segmented` at 24px.

## 4. Components to extract or unify into the kit

- `StagePanes` (`src/next/kit`): the named-pane grid with the four arrangements, the folding side panel and its `Picture | Chat` switch. Board, Explain and Stack slides compose it.
- `PaneHeader`: 36px, title, optional status (dot + words), action slot. Replaces `.xb-maphead`, `.pp-head`, `.xs-head`, the "CONVERSATION" / "ACTIVITY" labels.
- `SoftBox`: the one soft box (icon, title, optional second line, right slot). Today three implementations: `.xb-hit` / `.xb-card` (board.css), `.pp-box` / `.pp-node` (pair.css), `.xs-card` (explainmap.css), with different radii, paddings and title weights.
- `RowSlot` pieces: `CountBadge` (muted count, red thread count), `ToneDot`, `ChangeTag` ("new", "removed"), `Faces`.
- `Crumbs`: map header path and lane path.
- `Lane`: folded line + open body, positioned by the grid. Used by `Board.tsx` (`.xb-dock[data-lane]`) and `ExplainMap.tsx` (`.xs-lane`, which already borrows `.xb-dock-in`).
- `Pointer`, `Bubble`, `StepDots`: the tour's parts, driven only by `tourPlayer.ts`; the "you asked" bubble (`.xb-say-mine`) is the same `Bubble` with another tint.
- `SequenceDiagram`: `Flow.tsx` moved to the kit with its layout as a pure tested helper, plus its list fallback.
- `Segmented` (24px), `Chip`, `EmptyState` (one line + one action), `SkeletonRows` (real row heights).
- `DottedGround`: one utility class for `.xb-stage` and `.xs-ground`.
- `board.css` itself: 2581 lines with the same selector restyled in several places (`.xb-dock[data-lane]` three times, `.xb-wires path` twice, `.xb-crumb` four times). Split by component and delete the superseded blocks while rebuilding.

## 5. Needs from the shared foundation

- F1. Pane tokens: `--pane-head-h: 36px`, `--pane-side-w: 320px / 400px`, `--pane-ctx-w: 360px / 480px`, `--pane-gap` (hairline), and the container name `stage` with the four breakpoints as shared custom media or documented numbers.
- F2. The chat box as a grid citizen: the frame must let a page place the dock box in a named column (or publish `--dock-left` / `--dock-width` from ONE observer), so the lane and any card above it align in CSS. Today the box is centred on everything right of the rail (centre 1321 at 2560, 760 at 1440), which is no pane's centre, and at 1440 it starts 100px inside the list.
- F3. Decide the root font size. `--dock-w: 50rem` is 800px at 1440 and 838px at 2560, so the root scales with the viewport; every "exact" pane width must be in px or the scale must be fixed.
- F4. Type ramp tokens with line heights (11/16, 12/16, 13/18, 14/20, 16/24) and a `tabular-nums` utility; the board uses 11, 12, 12.5 and 13px for the same role across the three panes.
- F5. Control sizes 24 / 28 / 32 and the three radii as tokens; one `Segmented`, one `Chip`, one `Kbd`.
- F6. Motion tokens: `--dur-state: 160ms`, `--dur-travel: 280ms` (range 200 to 350 by distance), `--ease-out`, `--ease-in-out`; a reduced-motion rule in one place (board.css repeats it seven times).
- F7. A z-index scale for the stage: ground, wires, boxes, lane, pointer, bubble, sheet, tooltip.
- F8. Status colour tokens for dots and badges only (wait, fail, ok, info, agent), with light-theme values checked on the dotted ground.
- F9. Preview fidelity: fix `dev/preview/vite.config.mjs` (`server.fs.allow`) so the font file is served from the worktree's resolved `node_modules`, and make `sweep.mjs` fail loudly on a blank capture (`pr-102-board-1100` came out as a 5KB black frame once) and on PRs missing from the mock list.
- F10. The header above the stage: its title starts at x=965 at 2560 while the panes start at 503 (conversation) and 890 (map); it should take its left edge from the stage grid's first column.
