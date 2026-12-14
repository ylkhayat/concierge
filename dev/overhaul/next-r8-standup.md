# Standup: a new screen for the new design

The owner said of the current Standup view (src/components/Standup.tsx + StandupFlow.tsx, at `/standup` in the new shell): "the standup is also really bad". Today it is three narrow columns of small text (Did / Blocked / Next) pushed to the left, a month calendar taking the best place on the page, a "written summary" card that says "not written yet", and a hint about hovering and pressing Space. Build a NEW view for the new design only; the old design keeps Standup.tsx exactly as it is with the flag off.

Read first: dev/overhaul/next-r6-common.md (shared rules; this job is larger, take the time it needs), src/components/Standup.tsx and StandupFlow.tsx (every feature and write they have: KEEP every capability, reuse their hooks/helpers by exporting, do not copy), server/routes/standup.ts and server/standup.ts (data), src/next/agents/Agents.tsx (the newest view: heading, help, keys, states), src/next/kit/PageHead.tsx.

## What it is for
Thirty seconds before the meeting: read what to say. In the meeting: say it, top to bottom. So it is ONE readable column, like a script, not a dashboard.

## Layout
New files in `src/next/standup/` (Standup.tsx, parts, pure helpers with tests). Mount in src/next/NextApp.tsx for dest `standup`.

Heading "Standup" at the shared position; beside it the day in words ("Monday 14 Dec · since Friday"); then `‹` `›` to step a working day, and the day itself is a button that opens the month calendar in a popover (kit popover/Dialog; the calendar leaves the page). "Today" appears as a quiet button only when another day is shown. Right: ONE primary "Copy" (copies what the page says, the facts), the "?" help, and a "…" menu (Present / the flow mode if StandupFlow is that; Copy as Markdown or the other copy forms that exist; anything else the old header had).

Body: one column, max width about 720px, left edge at the heading's x (not centred on wide screens; the summary sits to its right when there is room). Three sections stacked, each a heading in the label style with a count:
1. "Done" (the `did` items) — what you did since the last standup.
2. "Blocked" (`blockers`) — tinted with the fail tone only when it has items; when empty ONE quiet line "Nothing blocks you" (the section stays, at one line's height).
3. "Next" (`next`).
Inside a section items are grouped by project with a small quiet label (as today), each item ONE row of fixed height: the title in body size (not small), one line with ellipsis; under it in meta size the reference in mono and what happened ("Opened the PR", "Merged", "An answer is owed on Linear"). Clicking a row opens its ticket/PR as today.
"Talk about this": each row has a visible toggle at its right end (a pin or star icon button with a Tip, shown on hover/focus and ALWAYS shown when on); Space on a focused row toggles it. Picked rows get a left accent bar. The old hint sentence goes into the "?" help. A section with picked rows says "2 to talk about" beside its count.
Your own lines: under each section's items, one always-visible quiet input "Add something you did…" / "Add a blocker…" / "Add a plan for today…" (Enter adds; fixed height; adding never moves anything above it). Your lines have a remove button on hover/focus with the existing Undo toast.

Summary: a card titled "Written summary". At 1280+ it sits to the right of the column, sticky at the top, about 360px wide; narrower, it is the first block above "Done", collapsed to its first three lines with "Show all". When written: the text, when it was written, a quiet "Copy" and "Write again". When not: one line saying when it is written by itself, and a button "Write it now" (if it calls a model, show its cost as the old one does). While writing: a skeleton of the text's height, no shift.

A day with nothing: one centred card "Nothing to report since <day>" and a quiet action to add a line. Loading: skeleton rows of the final height under the three headings. Read failed: a card with "Try again".

Keys: `j`/`k` walk the rows across sections, Space toggles "talk about this", Enter opens the item, `[` / `]` step a day, `t` goes to today, `c` copies. "?" lists exactly these. Keyboard focus never opens a popover.

Sturdy: section headings and the summary card never move when data refreshes; every row one height; the day switch replaces the body in place (fade on opacity only), heading and controls stay put.

## Prove it
- Tests for the pure helpers (the day label, stepping working days, the copy text, grouping).
- dev/preview/sweep.mjs `standup` at 1920/1440/1100/820 dark and 1440/820 light: OPEN the sheets and look; nothing crowded, no big empty middle with content squeezed at an edge.
- dev/preview/shift.mjs with steps: step a day back and forward, toggle a row's pin, add a line, remove it (Undo): paste the last line at 1440 and 820.
- Keys with `SHOT_KEYS`.
- Flag off: `/standup` at 1440 unchanged (capture before and after).
- `pnpm typecheck`, your tests, src/design/design.test.ts. No full suite.
If the mock (dev/preview/mock.mjs, MOCK_STANDUP=1) fails a write you need (notes add/remove), add the route to the mock.
Your ports: MOCK_PORT=4896, PREVIEW_PORT=5296, CDP_PORT=9396. Create your worktree: `cd /Users/youssef/personal/concierge && git worktree add -q ~/personal/concierge-wt/n8-standup -b n8-standup && ln -s /Users/youssef/personal/concierge/node_modules ~/personal/concierge-wt/n8-standup/node_modules`; when pushed, `rm` that symlink, `git worktree remove --force` it and delete the branch.
Do not touch src/next/shell/Status.tsx, Alerts.tsx, src/next/work/, src/next/agents/.
Report under 300 words: what is built, each proof (sheet looked at / measured line), which old capabilities are where now, what is not done.
