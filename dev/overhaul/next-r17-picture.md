# Intent and Understanding: one picture, not two columns of text

## What the owner said (verbatim)
"terrible ux for intent and understanding. resit this entire thing, supporting simple visuals to deliver the idea, it's so much text i don't think it works"
Earlier, same owner, about the same panel: "they need to complete each others, so not mention the same info but rather connect together … usually intent is pointing to understanding"; "i don't like this bordered color, and nested also, this is against our theme"; "when hovering it's doing layout shifts". Standing bars: zero layout shift (hover moves nothing), no flicker, no scrolling for overview content, few words, icons over sentences, theme tokens only (no coloured outlines, no box in a box), dark and light, every width, kit components (Tip, HoverCard, Menu, Button, Kbd), no new paid call, flag off unchanged.

## Where
Repo /Users/youssef/personal/concierge, new design, the right column of the Board slide on pull request and ticket pages: src/next/work/Pair.tsx, pair.ts (+test), their CSS, mounted from WorkLayout.tsx. Read dev/overhaul/next-r6-common.md (shared rules, publishing). Look at the Board's own boxes and connectors (Board.tsx, board.css) and reuse that visual language. The data (server/card.ts, server/next.ts):
- Intent = a decision: `problem`, `chosen {label, why}`, `setAside [{label, why}]`, `open [string]` (questions still open), `within` (limits), `watch [string]`, `sources`, `status`.
- Understanding = a path: `before`, `points [{label?, text, example?, file?, lines?}]` (the steps), `changed`, `edges [string]` (what it does not cover), `check` (the one thing to verify), `status`.
It is already the shape of a diagram: a fork that leads into a path.

## The design: replace the two text cards with ONE picture
A single panel, titled only by two small icons (Intent ↘ Understanding) and one status line. Inside, a small diagram drawn in the Board's language (soft nodes, thin right-angle connectors, dotted ground optional if it reads better plain), read top to bottom, that FITS the column height with no scroll:

1. **Why** (the problem): one node at the top: an icon and at most ~6 words (a pure `gist()` that cuts at a clause, never mid-word; tested).
2. **The decision** (a fork under it): the chosen way as the one solid node with a check (its `label`, few words); beside it the set-aside ways as small dim nodes, struck or with a "✕", label only; open questions as dashed "?" nodes (answerable: clicking opens the existing question/answer flow). The connector from Why goes solid into the chosen node and faint into the others, so the eye follows the choice.
3. **How it works** (the path, hanging from the chosen node: this is Intent pointing to Understanding): `before` → the steps → after, as a vertical chain of compact nodes: step number, the step's label (or gist of its text), and the file as a tiny mono chip (name only). `changed` marks the steps that are new since you last looked with a dot. The `check` is one node flagged with an eye/flag icon; `edges` hang off the end as small "does not cover" marks (icon + 2–4 words).
4. **Limits, quietly**: `within` and `watch` as a row of at most three icon chips at the foot (shield / eye icons with 2–3 words or a count), not paragraphs.
No sentence is shown at rest anywhere: every node is an icon and a few words.

**Reading more, without leaving the picture**: pointing at or focusing a node shows its full text in the kit HoverCard beside it (the `why`, the point's text and `example`, file and lines with the existing open-file link; sources at the end, small); nothing in the panel moves. Clicking a node pins that card open (one at a time) with the two actions that exist today: remark on it, and for a file "open". Esc closes. Keyboard: arrows walk the diagram in reading order, Enter pins.
**Fitting**: a pure, tested layout from counts and the column's size: comfortable (nodes with label + chip), compact (one-line nodes), dense (steps become numbered dots with the label only on the focused one; set-aside collapses to "✕ 3"). 12 steps and 5 set-aside ways must still fit 370×900 and 300×700 without scroll; with little content the diagram is centred and nodes are comfortably large, never a thin list at the top of a void.
**States**: writing (the diagram's skeleton at final size with a quiet "writing…"), out of date (one line under the status: "from before the last push" with the existing refresh action as an icon button with Tip), failed (one quiet line with "Try again"), only one of the two exists (draw that half; the other half is a single dashed node "not written yet" with its existing action and cost), nothing yet (the existing action to write them, with its cost, centred).
**Where else this panel shows** (the narrow vitals rail/overlay on the Board, the peek beside Activity): the same component in its compact/dense form: one picture everywhere; remove the old text pair from the new design.
**The Board link**: a step with a `file` highlights that file's box on the board on hover (the board already has keys by path) and the reverse: selecting a file box on the board highlights its step. Highlight = fill/opacity only.

## Hard rules for this panel
Hover/focus changes only fill, opacity, and overlays: reserve every slot. One surface, hairlines, colour only in icons/dots/badges. All text through tokens; nothing smaller than the micro token. No new server call; if a field is missing, that part is simply not drawn (old data, old servers).

## Prove it
- Tests: gist, the diagram model from the two cards (missing parts), the layout at the sizes above, reading order for keys.
- Mock variety: a rich pair (5 set-aside, 2 open, 12 steps, 3 edges, check, within, watch), a small pair (1 chosen, 2 steps), intent only, understanding only, writing, stale, failed, none. Captures you OPEN at column widths as they occur at 1920/1440/1100/820, dark and light, plus a hovered node and a pinned node; save all to /Users/youssef/.claude/jobs/dbf10c43/tmp/p17/. Ask of each: could someone get the idea in five seconds without reading a sentence? If not, cut more.
- dev/preview/shift.mjs: hover over every node, pin, unpin at 1440 and 1920: "no shifts" (output in p17/hover-shift.txt). MutationObserver 15s idle: no loop.
- Flag off unchanged (old cards untouched). `pnpm typecheck`, your tests, src/design/design.test.ts. No full suite.
Ports: MOCK_PORT=4894, PREVIEW_PORT=5294, CDP_PORT=9394. Worktree: `cd /Users/youssef/personal/concierge && git fetch -q origin && git worktree add -q ~/personal/concierge-wt/n17-picture -b n17-picture origin/main && ln -s /Users/youssef/personal/concierge/node_modules ~/personal/concierge-wt/n17-picture/node_modules`; when pushed, `rm` the symlink, remove the worktree and branch.
Report under 300 words: what is built, each proof with file names, choices made, what is not done.
