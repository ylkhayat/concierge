# Explain: an interactive board the agent walks you through

## What the owner asked for (verbatim; "experience" is read as "the Explain")
"and the experience is always in the middle. very properly designed to fit the screen and deliver the information in more or less the same way but in a smoother fashion and talking to the experience is an interactive board where the agent can actually have a mouse and goes to blocks and has like a dialog box where it can put the answers. so it can use something like the board that we had in the codebase but it needs to be interactive and very quick and fast feedback"
Standing bars: no layout shift, no flicker, no page scroll, few words, no popover on a popover, every width; no paid model call in tests or preview.

## Where
Repo /Users/youssef/personal/concierge, new design only. The previous job (dev/overhaul/next-r10-work-carousel.md) made Explain a sheet hanging from the top of the work pages (src/next/work/). This job is what is INSIDE that sheet. Read: dev/overhaul/next-r6-common.md (shared rules), src/components/Explain.tsx (the ReactFlow + elk board with Business/Technical views, overlays of what the PR touched, drill-down), src/components/Tour.tsx (the tour: story, steps with `paths`, pre-answered `story.questions`), server/explain.ts (types `Tour`, `Overlay`, `Touched`, `NodeSummary`, `System`), src/components/Codebase*.tsx (the codebase board), and how Understanding asks and answers a question (src/thread/Vitals.tsx `TopicCard`, src/next/work/) for a possible free-form question route. Shared files change only through options whose default is today's behaviour; flag off unchanged.

## The design
The sheet is ONE board, centred, fitted to the sheet (fit-view on open and on resize; it never needs scrolling; pan/zoom allowed but never required). The information is the same as today's Explain (the map of the code, what this PR touched and why, the tour's story and steps); the delivery changes:

### The agent has a pointer
A visible cursor (a pointer shape with a small tag, e.g. "Agent") lives on the board. It glides (about 350ms, eased; instant under prefers-reduced-motion) to the block it is talking about, the block lights (and its edges), the others dim slightly.

### A dialog box where the answers go
Anchored beside the block the pointer is on (placed where there is room, never covering the block, never off the sheet; it moves with the pointer in the same glide). ONE box, fixed width (about 360px), fixed max height with its own scroll for long text. It holds:
- the current answer: a short title and a few lines (Md), and "check" bullets when the step has them;
- step controls when a tour is playing: back / next, "3 of 9", as dots;
- quick questions as chips (the tour's pre-written `story.questions`, plus, for a block, "What is this?", "What changed here?", "Why?": answered instantly from data already loaded: `NodeSummary.summary`/`responsibilities`, `Touched.why`, before/after);
- an input "Ask about this…" for a free question.

### How it plays
- On open: the pointer starts on the story (the opening: why this work exists, before → after shapes) shown in the box at the board's centre; "Start" walks the steps: for each step the pointer goes to the block(s) of `step.paths` (the nearest drawn ancestor when a file is not drawn; several blocks: it visits the first and rings the others), the box shows title, what, why, check.
- Keys: `→` / Space next, `←` back, `Home` story; clicking any block yourself sends the pointer there at once and the box answers "what is this / what changed here" from loaded data: zero wait. Esc closes the sheet (when the input is empty and not focused… Esc first blurs the input).
- A free question: the box shows your question and the pointer shows a thinking state IMMEDIATELY; then the answer; the pointer goes to the blocks whose paths the answer names. Use the EXISTING route that Understanding's questions use if it fits (same cost as there; show the cost the way that card does). If no existing route fits, do not add a paid route: ship without free questions and say so in the report with what a route would need.
- Business / Technical: a small two-way switch at the sheet's top edge; switching re-lays the board with a transition and the pointer returns to the story. Norms and the "…" menu's items (Turns, Paused, refresh, full screen) stay reachable from one "…" on the sheet's top edge.
- Fast feedback everywhere: every click answers within a frame from loaded data; anything that waits shows the wait at the pointer, not a blank box.

### Fit
The board is always centred in the sheet with even margins; the box and the pointer are overlays inside the board's coordinate space, so they stay attached while zooming. At narrow widths (sheet under about 700px) the box docks to the bottom of the sheet (full width, 40% height) and the pointer still moves on the board above it.

### States
No map yet ("Map the codebase first"): the existing calm state with its one action and cost, centred. Tour not written yet: the board still draws with what the PR touched; the box offers the existing "Explain it" action with its cost. Loading: the board's frame with a skeleton of blocks at the final size.

## Prove it
- Pure helpers with tests: which block a path resolves to; where the box goes given a block's rect and the sheet's size (never off-sheet, never over the block); the instant answers from data.
- dev/preview/sweep.mjs `-explain` variants (PR #107, #111, #102): 1920/1440/1100/820 dark, 1440/820 light. OPEN them: is the board centred and fitted, is the box readable and attached, does the pointer read as an agent's cursor?
- A short sequence captured with shot.mjs: open, Start, next, next, click a block, ask a quick question: one screenshot after each, looked at.
- shift.mjs: stepping the tour and clicking blocks moves nothing outside the board (last lines at 1440 and 820). MutationObserver 15s idle: no rewrite loop.
- The preview makes no paid call: the mock answers any question route with a canned answer naming two paths.
- Flag off unchanged. `pnpm typecheck`, your tests, src/design/design.test.ts. No full suite.
Ports: MOCK_PORT=4899, PREVIEW_PORT=5299, CDP_PORT=9399. Worktree: `cd /Users/youssef/personal/concierge && git fetch -q origin && git worktree add -q ~/personal/concierge-wt/n11-explain -b n11-explain origin/main && ln -s /Users/youssef/personal/concierge/node_modules ~/personal/concierge-wt/n11-explain/node_modules`; when pushed, `rm` the symlink, remove the worktree and branch.
Do not touch src/next/agents/, src/next/standup/, src/next/shell/Status.tsx, Alerts.tsx.
Report under 350 words: what is built, each proof, choices made, what is not done.
