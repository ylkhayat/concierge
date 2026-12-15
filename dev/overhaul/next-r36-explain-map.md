# r36: the Explain slide is a real map, not three columns of empty boxes
Read common.md first (same folder). Worktree n36-explain; ports mock 4897, vite 5297, CDP 9397. Captures in /Users/youssef/.claude/jobs/dbf10c43/tmp/e36/.
Files: src/next/work/ExplainMap.tsx, explainMap.ts, explainmap.css, ExplainSlide.tsx, their tests, work.css only for the foot's alignment on this slide, dev/preview/mock.mjs. Do not touch Board.tsx, Pair.tsx, Flow.tsx, NextSteps.tsx.

The owner, on a 2560x1300 screen, with a finished explanation: "the explain tab is now horrible". What their screenshot shows:
- three columns (USERS / CODE / HOW IT TURNED). USERS is one tall panel of five text paragraphs with a close ✕, a bordered Risk box inside it (a bordered box inside a bordered box), and a footer sentence "Click a box on the map for its role; switch to Technical…" that refers to controls that do not exist here.
- CODE is three big EMPTY boxes ("AI Assistant · 29 files", "Bliro Backend API · 2 files", "Platform Libraries · 1 file"): sized by change, holding only a name and counts, 250–300px of blank each.
- HOW IT TURNED is three tall boxes: a 5-item reading order in a 420px-tall box, "Pushes: v1 32 files read" in a 240px box, "Left out: Nothing left out" in a 240px box. Mostly blank.
- nothing connects anything: it is not a map. The chat box under it sits off-centre to the right (on the Board it is centred under the board).
The owner's taste: the Board's map is the reference (dotted ground, soft cards by kind with real content, right-angle connectors in the gutters, a one-line lane that opens for detail). Visuals over text; no empty boxes; no box in a box; one-line rows; nothing scrolls at 1440x900.

## Build
One map, read left to right, same visual language as the Board's cards (reuse its classes/tokens where you can):
1. **The change** (one card, top-left, the root): the headline in 1–2 lines, a risk chip (quiet, tinted text, no border), and ONE line each for What changes / Why / Who, truncated with the full text on click in the lane (below). No paragraphs, no nested Risk box, no ✕, no instruction sentence.
2. **Parts** (cards, middle): one per part of the product touched, height BY CONTENT (never by change size): name, a thin change bar (added/removed proportion, width by share of the whole change, so size is still visible), and its top 3 changed files as one-line rows (file name, +/−, a 3–5 word "what" when the explanation has one), "+N more" as a row. A part with one file is a short card.
3. **Reading order** (right): the numbered steps as a vertical path (round numbers on a line, like the right column of the Board). Each step is connected by a right-angle connector to the part card (or file row) it is about; hovering/focusing a step lights its part and files (fill only, nothing moves); clicking it picks it.
4. **Pushes / Left out**: not boxes. One quiet line in the slide's head ("v1 · 32 files read · nothing left out"), with a tip or a small popover for versions when there are several.
5. **Detail lane**: same pattern as the Board: a one-line lane at the foot that opens (key `d`) with the picked thing's full text (the change's What/Why/Who/Risk; a part's role and all its files; a step's explanation with its turns), reusing BusinessBrief / Turns content. Folded by default.
6. Connectors: root → parts, parts ↔ steps; right-angled, in the gutters, crossing no text (reuse / extend the no-crossing test).
7. The grid uses the room: at 2560 parts lay out in 2–3 columns with files visible; at 1440x900 parts show name + bar + first file and nothing scrolls; "All views" (the old full Explain) stays reachable from the head icon.
8. Building state (when it starts itself): the same map as skeletons in their final places, parts and steps arriving; zero layout shift (shift.mjs with MOCK_EXPLAIN_MS).
9. The foot on this slide: the chat box centred under the map like on the Board slide (fix the padding rule for `[data-slide='explain']` in work.css).
## Proof
Mock: an explanation with 3 parts (29 / 2 / 1 files), 5 steps, one version; another with 6 parts and 9 steps and 3 versions; one with a left-out list. Captures at 1440x900, 1920x1080, 2560x1300 dark and 1440 light: at rest, a step hovered, a part picked with the lane open, building. Print for the 2560 capture: the share of the map area covered by cards' content vs blank inside cards (target: no card with more than ~25% blank). shift.mjs: building, hovering, picking, toggling the lane. Tests: layout by content, connectors cross no text, step → part mapping.
Open every capture at full size; say honestly whether it reads as a map of the change at a glance.
