# UI practice research for overhaul v3

Researched 2026-12-20. Every rule carries its source and one of three evidence tags:

- **[measured]** read from a shipped artefact (Linear's public stylesheets at `static.linear.app/web/_next/static/css/*`, 51 files, fetched 2026-12-20; the perfect-cursors source). These are Linear's *website* tokens. The site draws app mock-ups with them, but the logged-in app was not inspected, so treat them as Linear's house scale, not as app pixel truth.
- **[stated]** written in a primary document (Linear posts/changelog/docs, Vercel Web Interface Guidelines, Geist docs, Raycast API docs, Figma help, Superhuman blog, Radix docs, NN/g, WCAG).
- **[derived]** my recommendation for Concierge, reasoned from the above and from `spec.md`. Not a claim about any product.

Gaps, said plainly: no primary source publishes Linear's in-app row heights, sidebar width or pane widths; Linear's two redesign posts contain almost no numbers. Geist's docs publish names and roles but not pixel values. Cursor's docs pages currently redirect to another host and show mixed branding, so only search excerpts were used. The Material motion and Apple HIG pages did not render. Where these would have supplied a number, the rule below is tagged [derived].

## 1. App shell and sidebar, narrow to ultra-wide

1. Sidebar is a fixed width, never a percentage: 232px. [measured, Linear `--sidebar-width:232px`] Collapsed rail in the same file is 40px. [measured, `--sidebar-width:calc(40 * var(--px))`]
2. The sidebar is "a few notches dimmer" than the content so the work area takes precedence; borders are rounded and low contrast; separators are few. [stated, Linear "Behind the latest design refresh" and changelog 2026-03-12] Implement as one surface step down from the page, with no right border heavier than the hairline (see 5.4).
3. The sidebar fully collapses with `[`, by clicking its border, or from the command menu. [stated, Linear changelog "collapsible sidebar"] Give the collapse all three entry points.
4. Chrome is an "inverted L": sidebar plus one header bar that controls the main view. Labels, icons and buttons align on shared vertical and horizontal lines across sidebar and tabs. [stated, Linear "How we redesigned the Linear UI"] One header height on every page; sidebar item icons and header title share a left gutter.
5. Header actions sit in the same place on every page type; Linear's refresh was triggered partly because share/copy-link/open-PR "no longer appeared in predictable places". [stated, Linear "Behind the latest design refresh"] Fix the slot order: title, status, then right-aligned view controls, then overflow.
6. Reading columns are capped; canvases are not. Linear caps a page at 1024px and prose at 624px. [measured, `--page-max-width:1024px`, `--prose-max-width:624px`] 624px at 15px type is about 75 characters, which matches the spec's 72ch cap.
7. Page gutters: 24px inline, 32px inset, with `max(env(safe-area-inset-left), 24px)`. [measured, `--page-padding-inline:24px`, `--page-inset:32px`]
8. Linear's breakpoints, by frequency of use: 640, 1024, 768, 1280, then 1536 and a 1281 to 1440 band. [measured, media queries in the same stylesheets] The top tier starts at 1536, close to the spec's 1700 "ultra". Keep the spec's container thresholds (700 / 1100 / 1700).
9. Test ultra-wide explicitly: "test on mobile, laptop, and ultra-wide; zoom ultra-wide tests to 50%". [stated, Vercel Web Interface Guidelines] A 1280px window at 50% zoom is a free 2560 check.
10. Wide screens get panes, not stretch. Linear's stated display modes are list, board, timeline, split and fullscreen, with side panels for meta properties. [stated, Linear "How we redesigned"] Raycast pairs a list with a detail pane and moves row accessories into the detail when it is open. [stated, Raycast API "List"]
11. Pane plan at 2560px. [derived] sidebar 232 + list 360 to 480 + main (flexible, text inside capped at 624 to 720) + context 320 to 400. A board or table takes the whole flexible pane. A text-only page centres its 720 column inside the flexible pane rather than hugging the left edge. Below 1700 drop the context pane into an in-place peek; below 1100 the list and detail become one pane with back navigation; below 700 the sidebar becomes the 40px rail or an overlay.
12. Let CSS size things: "let flex, grid and intrinsic layout size elements instead of measuring in JavaScript". [stated, Vercel Web Interface Guidelines] Container queries only; no resize listeners for layout.
13. Stacking order is a token list, not ad hoc numbers: header 100, overlay 500, popover 600, command menu 650, dialog 700, toasts 800, tooltip 1100, context menu 1200. [measured, Linear `--layer-*`] Note tooltip sits above dialog and the command menu sits below dialog.

## 2. List rows, headers, toolbars

1. Type ramp: micro 11 to 12, mini 12 to 13, small 13 to 14, regular 15 to 16, large 17 to 18, titles 20 / 24 / 36. [measured, Linear `--font-size-*`, `--text-*-size`] The spec's 11 / 12 / 13 / 14 / 16 / 18 ramp sits inside this.
2. Line heights: micro 1.4, mini 1.5, small 21/14 (1.5), regular 1.6. [measured, Linear `--text-*-line-height`] A 13px row label on a 1.5 line is 19.5px, so set an explicit 20px line box to keep rows on the 4px grid. [derived]
3. Letter spacing tightens as size grows: 0 at 12, -0.01em at 13, -0.013em at 14, -0.011em at 15. [measured, Linear `--text-*-letter-spacing`]
4. Weights are 400 / 510 / 590 / 680, not 400 / 500 / 600 / 700. [measured, Linear `--font-weight-*`] With a variable Inter, use 510 for row titles and control labels and 590 for headings; this is a large part of the "calm" look.
5. Headings use Inter Display, body uses Inter. [stated, Linear "How we redesigned"]
6. Numbers that are compared use `font-variant-numeric: tabular-nums`. [stated, Vercel Web Interface Guidelines; Geist "label-13 ... tabular for numbers"]
7. Text roles: single-line "label" styles and multi-line "copy" styles are separate tokens with different line heights; 14 is the default for both, 13 is secondary, 12 is tertiary in dense views. [stated, Geist Typography] Do not reuse a paragraph style on a one-line row.
8. Row anatomy: leading icon, title, optional subtitle beside the title, then right-aligned accessories (text, icon, date, tag); rows are grouped under section titles with an optional count subtitle. [stated, Raycast API "List"]
9. What a row shows is a user choice kept apart from filtering: Linear's display options (`Shift V`) toggle about 20 properties on rows and cards without removing any item, and `Cmd B` flips list and board. [stated, Linear docs "Display options"]
10. Row height 32 (Basic 36), 12 to 16px inline padding, 8px gap between icon and title, 16px icons. [derived from the spec scale and Linear's 24 / 28 / 32 control heights] Linear's app row height is not published; do not cite it as fact.
11. Header height: one value, 44 or 48px, on every page. [derived] Linear's site header is 64 to 72px [measured, `--header-height`], which is marketing scale and too tall for a tool.
12. Separators: prefer no line between rows; use hover fill instead. Where a line is needed, use the quietest tier (see 5.4). Linear's refresh reduced both border contrast and separator count. [stated, Linear "Behind the latest design refresh"]
13. Icons are reduced in number and scaled down; coloured icon backgrounds were removed. [stated, same post] Icon sizes in use: 12 (in 24px controls), 16 (default), 18 (large). [measured, Linear `--button-icon-size`]
14. Truncate with the single ellipsis character and keep units attached with a non-breaking space. [stated, Vercel Web Interface Guidelines]

## 3. Controls: buttons, segmented, menus, palette, tooltips, key chips

1. Button sizes as shipped by Linear: mini 24px (12px icon, 12px text, 0 10px padding, 4px gap); small 32px (16px icon, 13px text, 0 12px, 8px gap); medium 40px (0 14px); large 44px (0 20px). [measured, Linear `.size-mini/.size-small/.size-medium/.size-large`] The count of literal heights in the same CSS is 24px x27, 28px x15, 32px x14, 40px x5: the app-like parts live on 24 / 28 / 32, as the spec says.
2. Concierge mapping: 24 = icon and inline chip buttons, 28 = toolbar and header, 32 = primary and composer. Padding 8 / 10 / 12, gap 4 / 6 / 8, icon 12 / 16 / 16. [derived from 3.1]
3. Radii: 4, 6, 8, 12, 16, 24, pill. Buttons use 4 or pill. [measured, Linear `--radius-*`, `--button-corner-radius`] Pick three for the product: control 6, card 8 or 12, overlay 12. A child radius must be no larger than its parent's and concentric (inner = outer minus padding). [stated, Vercel Web Interface Guidelines]
4. Hit area: anything drawn smaller than 24px still gets a 24px target; touch gets 44px. [stated, Vercel Web Interface Guidelines; measured, Linear `--min-tap-size:44px`]
5. Hover and active states are fills, not movement: Geist steps the background one grey step per state (rest, hover, active) and the border one step per state. [stated, Geist Colors] Menu hover in Linear is an 8% white wash in dark and 5% black in light; pressed is 13% and 9%. [measured, Linear `--menu-highlight`, `--menu-pressed`]
6. Hover-in is instant, hover-out fades 150ms. [measured, Linear `--speed-highlightFadeIn:0s`, `--speed-highlightFadeOut:.15s`] This is why Linear lists feel fast under a moving mouse.
7. Loading button keeps its label and its width; show the indicator beside it. [stated, Vercel Web Interface Guidelines; Geist Button] Disabled only when the action is impossible, and then with a tooltip saying why. [stated, Geist Button]
8. Icon-only buttons need an accessible name that states action and target ("Copy deployment URL"), not the icon. [stated, Geist Button]
9. Segmented control for 2 to 3 mutually exclusive views; menu beyond that. [derived from spec] Animate only the thumb with transform, 120 to 160ms.
10. Menus are one translucent material: background at 80 to 90% opacity over blur, 1px border at 8% alpha, shadow `0 8px 32px`. [measured, Linear `--menu-bg`, `--menu-border`, `--menu-shadow`; `--header-blur:20px`] Menu text is a step softer than primary and goes to full contrast when active (`#e6e8ec` to `#fff`). [measured, `--menu-text`, `--menu-text-active`]
11. Key chips: 16px square in 24px controls, 18px elsewhere, 6px gap between chips, filled with the tertiary surface (dark `#3b3d45` or 15% white; light 8% black), no outline. [measured, Linear `--kbd-size`, `--kbd-gap`, `--kbd-bg`]
12. Tooltips: first one in a group waits, neighbours appear with no delay. [stated, Vercel Web Interface Guidelines] Radix defaults are 700ms open delay and a 300ms window in which the next tooltip skips the delay; arrow 10 x 5. [stated, Radix Tooltip] Use a shorter 400 to 500ms first delay in a dense tool [derived], keep the 300ms skip window, offset 6 to 8px, no interactive content inside. [stated, Floating UI: tooltips must not hold interactive content; Esc closes]
13. A tooltip is label plus key chip, nothing else; every action teaches its shortcut. [stated, Superhuman "built for speed": shortcuts are shown in the interface; "remarkable command palette": the palette lets users learn the shortcut for next time]
14. Command palette: one shortcut (`Cmd K`) from anywhere; pressing it again closes and restores focus; own top layer, centred, visually dominant. [stated, Superhuman "How to build a remarkable command palette"]
15. Palette list: an icon per command; show about five rows and cut the last one off so the list reads as scrollable; case-insensitive fuzzy match with a score threshold; aliases per command, shown as "Title (alias)" when the alias matched; default ordering before typing; boost by context and recency; hide a command only when it is completely irrelevant. [stated, same post]
16. Palette search bar may carry one scoped dropdown on its right with its own shortcut. [stated, Raycast API "List.Dropdown", `Cmd P`]
17. Palette size: 640 to 720px wide, top edge at about 20% of viewport height, 44 to 48px input, 32 to 36px rows. [derived; no primary source gives these]
18. Focus ring: 2px, offset 2px, shown on `:focus-visible` only. [measured, Linear `--focus-ring-width:2px`, `--focus-ring-offset:2px`; stated, Vercel Web Interface Guidelines] A solid outline must be at least 2px and change contrast by 3:1 against the unfocused state. [stated, WCAG 2.2 SC 2.4.13]

## 4. Chat composer: placement and anatomy

1. Model picker lives on the composer itself as a dropdown, with a shortcut to cycle; the choice applies to the conversation from that point on; the default lives in settings. [stated, Cursor docs, search excerpt of "Agent overview"/"Prompting agents"; treat as lower confidence, see header]
2. Mode picker is a second compact dropdown next to it, cycled with `Shift Tab`. [stated, same]
3. Context is attached by typing `@` (files, folders, diffs, past chats) with suggestions as you type; images by drag or paste. Attached items show as chips on the composer. [stated, Cursor help "@ mentions and context"]
4. Messages sent while the agent is busy are queued, listed in order below the active task, reorderable; `Cmd Enter` sends now and skips the queue. [stated, Cursor docs]
5. Send key is a preference: Enter or `Cmd/Ctrl Enter`. [stated, Linear changelog 2026-03-12, "more lightweight" commenting]
6. Anatomy for Concierge. [derived] One rounded surface (overlay radius 12), three rows that always exist: (a) chip row 24px: attachments and context chips, empty but reserved; (b) text area, min 1 line (20px), grows to 8 lines then scrolls inside; (c) control row 28px: attach and `@` on the left, model chip and mode chip next, send or stop (28px, the only filled button) on the right. Growth goes upward only, so the bottom edge never moves.
7. Composer width: 720 to 768px, centred on the content column it belongs to, not on the window. [derived from 1.6] On ultra-wide it stays that width; it never stretches with the pane.
8. The composer must not cover content: the scroll region above it ends with bottom padding equal to composer height plus 16px, and the focused element must never sit under a sticky bar. [stated, Vercel Web Interface Guidelines: sticky headers, footers and overlays must not cover the focused element]
9. Content above the composer shares its left and right edges (the spec's `--dock-w`). A 24 to 32px fade or a hairline, not a hard box, separates scroll content from the dock. [derived]
10. Stop replaces send in the same slot at the same size; nothing else in the row moves. [derived from the spec's zero-shift rule]

## 5. Colour and elevation, dark and light

1. Generate the theme from three inputs: base colour, accent colour, contrast. Linear replaced 98 per-theme variables with these three, computed in LCH so equal lightness looks equal across hues, and uses the same generator for light, dark and high-contrast. [stated, Linear "How we redesigned"] In CSS use `oklch()` and derive every surface by a lightness offset.
2. Neutrals are a warm grey, low chroma; Linear moved off the cool blue tint, and warns that too warm looks muddy. [stated, Linear "Behind the latest design refresh"]
3. Surface steps are tiny. Dark: `#08090a`, `#0f1011`, `#141516`, `#191a1b` (contrast against the base 1.05, 1.09, 1.14). Light: `#fff`, `#f8f8f8`, `#f4f4f4`, `#f0f0f0` (1.06, 1.10, 1.14). [measured, Linear `--color-bg-level-0..3`; ratios computed] Rule: each elevation step is about 2 to 3 points of lightness, never more.
4. Border tiers. Dark: `#23252a`, `#34343a`, `#3e3e44` (1.30, 1.61, 1.88 against the base). Light: `#e9e8ea`, `#e4e2e4`, `#dcdbdd` (1.22, 1.29, 1.38). Translucent hairlines: 5% and 8% of white or black. [measured, Linear `--color-border-*`, `--color-border-translucent*`; ratios computed] Default hairline should be about 1.2 to 1.3:1; reserve 1.6 and above for input outlines.
5. Use translucent borders when a border must blend with whatever is under it, solid otherwise. [stated, Geist Colors] Combine a semi-transparent border with a shadow for edge clarity on overlays. [stated, Vercel Web Interface Guidelines]
6. Text tiers. Dark: `#f7f8f8`, `#d0d6e0`, `#8a8f98`, `#62666d` = 18.7, 13.6, 6.1, 3.5:1. Light: `#282a30`, `#3c4149`, `#6f6e77`, `#86848d` = 14.3, 10.3, 5.0, 3.7:1. [measured, Linear `--color-text-*`; ratios computed] Rule: primary at 14:1 or more, secondary at 10:1 or more, tertiary (meta) at 5:1 or more, quaternary (about 3.5:1) for placeholders and disabled only, never for information.
7. Primary text is not pure white or black: `#f7f8f8` on `#08090a`, `#282a30` on `#fff`. [measured, same]
8. A ten-step grey with fixed jobs: 1 to 3 component background rest / hover / active, 4 to 6 border rest / hover / active, 7 to 8 high-contrast fills, 9 secondary text and icons, 10 primary text. [stated, Geist Colors] Name tokens by job, not by shade.
9. Shadows. Dark: low `0 2px 4px` at 10%, medium `0 4px 24px` at 20%, high `0 7px 32px` at 35%. Light: low `0 1px 4px -1px` at 9%, medium `0 3px 12px` at 9%, high `0 7px 24px` at 6%. [measured, Linear `--shadow-low/medium/high`] Dark shadows are three to six times stronger than light ones for the same level.
10. Use at least two shadow layers (ambient and direct). [stated, Vercel Web Interface Guidelines] Linear's stacked low shadow is five layers from 1px to 8px offset at 0 to 8% alpha. [measured, `--shadow-stack-low`]
11. In dark themes, elevation is carried by a lighter surface plus the 8% border; the shadow is secondary. [derived from 5.3, 5.4, 5.9]
12. One accent hue; status colour only in dots, icons and badges; on a tinted background, tint the border, shadow and text toward the same hue. [stated, Vercel Web Interface Guidelines for the tint rule; spec for the rest]
13. Measure contrast with APCA in preference to WCAG 2 ratios. [stated, Vercel Web Interface Guidelines] Hover, active and focus must have more contrast than rest. [stated, same]

## 6. Motion

1. Two speeds: quick 100ms and regular 250ms. [measured, Linear `--speed-quickTransition:.1s`, `--speed-regularTransition:.25s`]
2. The working values for colour and background changes are 120 to 160ms on ease-out-quad `cubic-bezier(.25,.46,.45,.94)`. [measured, Linear: `background-color .15s var(--ease-out-quad)` is the most frequent transition, then `.16s`, `.12s`]
3. Stronger ease-outs for travel: cubic `(.215,.61,.355,1)`, quart `(.165,.84,.44,1)`, quint `(.23,1,.32,1)`, expo `(.19,1,.22,1)`. [measured, Linear `--ease-out-*`] Use quart or quint for panes and overlays arriving, 200 to 300ms.
4. Larger surfaces move longer: 400ms ease-out for background and size changes on big elements. [measured, Linear `transition:background .4s ease-out`]
5. Animate transform and opacity only; never `transition: all`; list properties. [stated, Vercel Web Interface Guidelines]
6. Every animation is interruptible by input and has a reduced-motion variant. [stated, same] Linear wraps motion in `prefers-reduced-motion: no-preference` (43 blocks) more often than it removes it in `reduce` (9 blocks): motion is opt-in. [measured]
7. Motion starts where it physically originates: set `transform-origin` to the trigger for menus and popovers. [stated, Vercel Web Interface Guidelines]
8. Hover styles only under `(any-hover: hover)`. [measured, Linear, 71 blocks]
9. Budget: interactions respond in under 100ms, aim for 50ms; keep animation minimal so it never delays the result. [stated, Superhuman "built for speed"] 0.1s reads as instant, 1s keeps the flow of thought, 10s is the limit of attention. [stated, NN/g "Response times: the 3 important limits"]
10. Mutations finish in under 500ms or are optimistic with rollback or undo. [stated, Vercel Web Interface Guidelines]

## 7. Guided tours, presenter cursors, spotlight

1. Do not ease each hop separately. Easing in and out on every update makes the pointer visibly slow down at each waypoint; a linear segment or a continuous curve reads as smooth. [stated, Liveblocks "How to animate multiplayer cursors"]
2. Three techniques, by accuracy: CSS transition (straight lines, ignores momentum), spring (keeps momentum, loose path), spline through the points (closest to a real hand; needs points in advance). [stated, same] A tour knows all its points in advance, so the spline's only cost (lag while waiting for points) does not apply: use the spline.
3. perfect-cursors, used by tldraw: a spline over queued points; per-segment duration equals the time between updates, capped at 300ms; moves shorter than 4px from rest snap; segments shorter than 16ms (one frame) are applied without animating; position is written from `requestAnimationFrame`. [measured, perfect-cursors source `perfect-cursor.ts`, `MAX_INTERVAL = 300`] Its README assumes updates every 50 to 80ms. [stated]
4. Concierge player. [derived] One rAF loop writing `transform: translate3d` only. Travel time by distance: `clamp(280ms, 180ms + distance * 0.35ms/px, 700ms)`; one ease-in-out over the whole trip, on a gentle arc (control point offset about 10 to 15% of the distance, perpendicular) so long trips do not look ruled. Dwell on a node at least 1200ms plus about 50ms per word in the bubble. Hops under 4px do not animate. Player state is a pure function of (tour, elapsed time) so it can be tested and scrubbed.
5. The follower must always be able to leave and rejoin: Figma tried forcing all viewers to follow one presenter, found it wrong, and made following opt-in, with a way back that does not interrupt anyone. [stated, Figma "How Figma's multiplayer technology works"]
6. Following is announced in one fixed place: a message at the top of the canvas naming who is followed, with "Stop following" in it; the canvas gets a border in the presenter's colour. [stated, Figma help "Present to collaborators using spotlight"] For Concierge: tour state (step n of m, pause, stop) lives in one top-centre pill; the spec forbids coloured outlines on cards, so use the pill and the pointer colour, not a frame.
7. A tour starts with a short grace period in which the viewer can decline ("a few seconds to click Not now"). [stated, same] Any user pan, zoom or keypress pauses the tour; a single "Resume" returns to it. [derived from 7.5]
8. Spotlight shares canvas movement only, never toolbar or sidebar activity. [stated, same] The tour moves the board camera and the pointer; it never opens menus or moves app chrome.
9. Cursors are signals: one parked beside an object means "this one". [stated, Figma multiplayer post] Park the pointer tip on the node's edge or corner, not its centre, so the label stays readable.
10. Bubble anchoring. [derived, using Floating UI's offset/flip/shift model] The bubble anchors to the pointer, not the node: offset 12px from the pointer tip, preferred side bottom-right. Choose the side before the trip starts, from the destination rectangle, and keep it for the whole dwell; flip only between steps. Keep 16px collision padding from the viewport and from the composer's rectangle; treat the composer as an obstacle so neither pointer nor bubble ends under it. If the target would be hidden, pan the board first, then move the pointer, never both at once.
11. Bubble size is fixed per tour: max width 320px, 13 to 14px text, up to 3 lines reserved, so step changes swap text without resizing. Text cross-fades in 120ms after the pointer lands, not during travel. [derived from the spec's zero-shift rule]
12. Camera moves: 300 to 450ms on ease-in-out-cubic `(.645,.045,.355,1)`, and only when the next node is outside a safe inner rectangle (viewport minus 15% on each side). [derived; curve measured from Linear `--ease-in-out-cubic`]
13. Autoplaying motion longer than 5 seconds needs pause, stop or hide. [stated, Vercel Web Interface Guidelines] A tour always shows pause and stop; Esc stops it.
14. Under reduced motion the pointer cross-fades between nodes (150ms) instead of travelling; dwell times stay the same. [derived from 6.6]

## 8. Empty, loading, error states

1. Do not show a loader for waits under about 1 second: it only adds flashing. [stated, NN/g "Skeleton screens 101"]
2. Delay any spinner or skeleton 150 to 300ms, then keep it at least 300 to 500ms once shown. [stated, Vercel Web Interface Guidelines]
3. Skeletons mirror the final layout exactly, so nothing moves when data lands. [stated, Vercel Web Interface Guidelines] Use real row heights and a bar per text line; no frame-only skeletons. [stated, NN/g]
4. Skeleton animation is optional; shimmer and pulse can distract and cause accessibility problems. [stated, NN/g] Use static blocks, as the spec says.
5. 2 to 10s: skeleton for a whole pane, spinner for a single module. Over 10s: explicit progress and a way to cancel. [stated, NN/g "Skeleton screens 101" and "Response times"]
6. A list shows a thin loading bar under its search or header while keeping the previous rows; the empty view never appears while loading with an empty query. [stated, Raycast API "List": `isLoading`, `List.EmptyView`]
7. Empty view anatomy: icon, title, one-line description, and the actions that fix it. [stated, Raycast API "List.EmptyView"] The spec narrows this to one line plus one action.
8. Design four data states for every pane: empty, sparse, dense, error. [stated, Vercel Web Interface Guidelines]
9. Failure of an optimistic change rolls back and offers Undo or Retry in place; destructive actions confirm or offer Undo. [stated, Vercel Web Interface Guidelines]
10. Give images and media explicit dimensions; restore scroll position on back and forward. [stated, same]

## 9. Canvas or board beside a chat

1. The board is a view of the same work, switchable with the list by one key (`Cmd B` in Linear), with grouping and visible properties chosen from the same display popover. [stated, Linear docs "Display options"]
2. The canvas takes all remaining width; only text inside cards is capped. [derived from 1.6 and 1.10]
3. Canvas activity and app chrome are separate layers: a tour or follower drives the canvas only. [stated, Figma help, spotlight scope]
4. Use `overscroll-behavior: contain` on the canvas and on overlays so a two-finger pan never scrolls the page; every drag or pinch has a click and keyboard equivalent. [stated, Vercel Web Interface Guidelines]
5. Chat placement by container width. [derived] At 1700 and above: board in the flexible pane, chat as its own right pane of 400 to 480px with the composer pinned to that pane's bottom; nothing floats over the board. From 1100 to 1699: board full width, composer docked bottom-centre at `--dock-w` (720 to 768), transcript collapsed to the last message above it. Below 1100: composer docked full width minus 16px gutters; the board's fit-to-view bounds subtract the composer's height so "fit" never hides a node under it.
6. The board camera treats the composer and the status lane as insets: fit, centre-on-node and tour framing all compute against the uncovered rectangle. [derived from 4.8 and 7.10]
7. Board controls (zoom, fit, layout switch) are 28px ghost buttons in one cluster in a corner the composer cannot reach (top-right), each with a tooltip naming its key. [derived from 3.2, 3.13]
8. Cards on the board are one quiet surface: level-1 fill, 8% translucent border, low shadow, card radius; selection is a fill step and a 2px neutral ring, not a coloured outline. [derived from 5.3, 5.4, 5.9, 3.18 and the spec]
9. Large boards virtualise off-screen nodes or use `content-visibility: auto`. [stated, Vercel Web Interface Guidelines]

## Sources

- Linear, "How we redesigned the Linear UI (part II)": linear.app/now/how-we-redesigned-the-linear-ui
- Linear, "Behind the latest design refresh": linear.app/now/behind-the-latest-design-refresh
- Linear changelog, "UI refresh" (2026-03-12) and "New Linear UI" (2024-03-20): linear.app/changelog
- Linear docs, "Display options": linear.app/docs/display-options
- Linear public stylesheets: static.linear.app/web/_next/static/css/ (51 files, fetched 2026-12-20)
- Vercel, "Web Interface Guidelines": vercel.com/design/guidelines
- Vercel Geist, Colors / Typography / Button: vercel.com/geist
- Raycast API reference, "List": developers.raycast.com/api-reference/user-interface/list
- Figma, "How Figma's multiplayer technology works": figma.com/blog/multiplayer-editing-in-figma
- Figma help, "Present to collaborators using spotlight": help.figma.com/hc/en-us/articles/360040322673
- Liveblocks, "How to animate multiplayer cursors": liveblocks.io/blog/how-to-animate-multiplayer-cursors
- perfect-cursors source: github.com/steveruizok/perfect-cursors
- Superhuman, "Superhuman is built for speed" and "How to build a remarkable command palette": blog.superhuman.com
- Cursor docs and help (agent overview, prompting, @ mentions): cursor.com/docs, cursor.com/help (search excerpts only)
- Radix Primitives, Tooltip: radix-ui.com/primitives/docs/components/tooltip
- Floating UI, Tooltip: floating-ui.com/docs/tooltip
- NN/g, "Response times: the 3 important limits" and "Skeleton screens 101": nngroup.com
- W3C, Understanding WCAG 2.2 SC 2.4.13 Focus Appearance: w3.org/WAI/WCAG22/Understanding/focus-appearance
