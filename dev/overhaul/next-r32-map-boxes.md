# r32: the map's boxes say something, use the room, and the agent's clicks always do something
Read common.md first (same folder). Worktree name n32-boxes; ports mock 4893, vite 5293, CDP 9393. Captures in /Users/youssef/.claude/jobs/dbf10c43/tmp/b32/.
Files: src/next/work/Board.tsx, mindmap.ts, mapLayout.ts, board.css, tour.ts, their tests, dev/preview/mock.mjs.

The owner, looking at Business > Solution > Rules opened on a 2560 screen: "should we change the type of boxes here and make more room to show slightly more useful content?" and "the agent sometimes clicks on the boxes and nothing happens".
What they saw: every box is a one-line full-width pill holding only a name and a count ("Daily call conversation · changed · 2", "Journey · 6", "Events · 3"); Rules opened shows four more one-line pills in two columns ("A 'can't prepare' answer · new", "The prep call hands · changed"); below that two thirds of the board is empty dotted ground, and the lane under the board shows only the title "Rules".

## 1. Box types with content
A box at the level you are looking at becomes a small card, not a pill. By kind (Term.kind in mindmap.ts), using what the Term already holds (given/does/gives/parts/links/proof/concerns/change):
- rule: its name as title, then the rule itself in one sentence (does), 2 lines max; a quiet "new"/"changed" mark as today; red count of open threads if any.
- journey / process: its steps as a short numbered run of 3–5 words each (first 3–4, "+2"), so the flow is readable without opening.
- event: what triggers it → what follows (given → gives) on one line with an arrow glyph.
- entity / group (e.g. "Daily call conversation"): its 2–3 most changed parts as small chips, plus the one-sentence does.
- anything else: title + does sentence.
Closed siblings that are NOT at the focused level may stay one-line.
## 2. Use the room
Lay cards out in a grid that fills the board's width AND uses its height: column count by width (min card ~260px, max ~420px), card height by content up to 4 lines; when the level has few boxes they grow toward the max rather than leaving the board empty; when it has many, they shrink toward the one-line form before anything scrolls. Nothing scrolls at 1440x900 with the mock's largest level. Pointer lines (right-angle, bundled, no crossings: keep the existing tests green) still route between cards.
The lane under the board, when a box is picked, already shows its brief: keep; but it must never show only a title: if a Term has no does/given/gives, say what kind it is and what it holds ("4 rules, 2 changed").
## 3. The agent's clicks
Find every case where the tour's pointer shows a click (ring) and the map does not change: the target is already open, is a leaf with nothing to open, is hidden under a different lens (Business vs Technical), or its key no longer exists in the laid-out map. Rule: no click beat without a visible effect. Already open or a leaf: no click, the pointer just arrives and the box lights (data-lit). Other lens: switch the lens first (visibly: the pointer travels to the Business/Technical switch and clicks it), then go on. Unknown key: resolve to the nearest existing ancestor and light that. Add tests for beatsOf / the resolver covering each case, and a mock tour that crosses lenses.
## Proof
Captures of Business > Solution, > Rules, > Journey, Technical > Process at 1440x900, 1920x1080, 2560x1300 dark and 1440 light; a filmstrip of the cross-lens tour; shift.mjs on opening a box and on hover (nothing outside the board moves; hover moves nothing).
