# The Board becomes a whiteboard the agent draws on; the Activity strip tells the history

## What the owner said (verbatim), looking at a real PR with 38 exchanges
"the activity is not showing much, about the history and the board is so cool but it's not really structured in a simpler manner, because based on our questions it needs to adapt by zooming in or expanding or collapsing stuff. and keep the design i like it but think about it like a white board and it's explaining things while creating either permanent nested blocks or temporary blocks to discuss the problem and then disappear once seen fit. and the agent can also temporary or permanently link. but keep this context based such as boxes and text and arrows are not created randomly but rather in the right component."
In their screenshot: the strip read "Your done / Your started / Your failed / You said / Agent replied" twenty times (meaningless, and "Your done" is a bug: a "Your reply" section label mangled); the board had three boxes (the PR, Checks, Review threads) with four numbered pins piled on one corner, and one long answer box.
Standing bars: keep the current look (they like it); no layout shift outside the board, no flicker, no page scroll, few words; no NEW paid model call; flag off unchanged; the fleet runs three machines on mixed versions (a page can be served by one and answered by another: the server must accept a field before a page sends it, a page must tolerate an older server's answer).

## Where
Repo /Users/youssef/personal/concierge, new design only. src/next/work/: Board.tsx, board.ts (+test), board.css, WorkLayout.tsx, slides.ts, PrPage.tsx, TicketPage.tsx. Read dev/overhaul/next-r6-common.md (shared rules, ratchets, publishing) and the previous briefs' intent in dev/overhaul/next-r11-explain-board.md. Server: where a reply/steer to the agent is posted (`app.post('/prs/:id/reply'` in server/index.ts and the ticket equivalent) and where that run's prompt is built; the feed the Activity tab reads.

## 1. The Activity strip: the history in checkpoints that mean something
- One row = one thing that happened, in two to four words that carry CONTENT, with the right icon: "Asked: fix the test?" → no: the SUBJECT, e.g. "You chose: fix test", "Rebased, pushed", "CI red: 1 test", "Published 5 fixes", "Review: 18 threads", "Asked you: eval count", "Eval drafted". Derive the words from the section's own text (the first clause of the agent's reply / the user's message / the action's name such as "Smart publish", "Smart rebase"), shortened by a pure function with tests on real-looking samples (take them from the screenshot: "Smart rebase: rebased and pushed 6001", "CI is still red on the current PR head", "Nothing has changed since my last answer", "You chose: Fix the test, publish, then refresh the PR body", "The meeting_done guard you chose is built, tested and committed"). Never "Your done"/"Your started": a run's start and end are ONE row (its outcome), with a spinner while it runs.
- Group by day with a faint date line; consecutive no-change rows ("Nothing changed") merge into one with "×3". The time (short, tabular) at the row's right; cost never here.
- Newest at the bottom, bottom-anchored; when the history is longer than the column it scrolls inside the column, starting at the bottom; when shorter, the empty space above holds one calm line at the top: the item's age and totals ("3 days · 38 exchanges · $7.12") so the column is never a void.
- Clicking a row goes to Activity at exactly that section (use the section's id/anchor, not a text match). Hovering a row shows the full first sentence in the kit Tip.
- A row whose exchange has a pin on the board highlights that pin on hover, and clicking the row while on the Board reopens that exchange on the board instead (Activity is one more click: an arrow at the row's end).

## 2. The board is a whiteboard with structure
Keep the look (dotted ground, soft boxes, the pointer with its "Agent" tag, the answer box). Change the model:

### Components, not loose boxes
The board always has the same few COMPONENTS (regions with a title), laid out to fit: "The change" (the PR/ticket at its head; inside it the areas: folders → files, nested), "Checks", "Review" (threads grouped by file), "Questions" (Intent / Understanding open questions), and for a ticket "The ticket" and "The agent". Everything drawn lives INSIDE a component: a box is a child of a component or of another box; text is a note attached to a box; an arrow goes from one box to another. Nothing floats on the bare ground.

### It adapts to the conversation
- Each component and box can be collapsed (one line with a count), open (its children as chips/rows), or focused (zoomed: it takes most of the board, its children become full boxes, the others shrink to their collapsed line at the edges). Layout is computed (pure function, tested) from the set of open/focused nodes so it always fits the column with no scroll; changes animate (FLIP: transform/opacity only, ~260ms, none under reduced motion).
- When an exchange is about something, the board goes there: it expands the path to that box, focuses its component, and the pointer glides to it. When the talk moves on, the previous focus relaxes back to collapsed (unless pinned by you).
- You can do the same by hand: click toggles open; double-click or `f` focuses; Esc steps the focus back out; `0` fits everything. Arrow keys move between boxes; Enter opens the box's exchange.
- Pins: an exchange's pin sits on the box it was about; many on one box stack into ONE pill "12" that opens a small list (kit Menu) of those exchanges (title + time); never a pile of circles.
- The answer box stays in its lane at the right, with a max height and inner scroll, showing the exchange's first lines and "Read in Activity" when long.

### The agent draws
The agent's reply may carry BOARD OPERATIONS, applied in order with a short stagger so you watch it draw:
- `focus {at}`, `expand {at}`, `collapse {at}`
- `box {id, in, title, text?, keep}`: a new nested box inside an existing component or box. `keep: true` = permanent; otherwise temporary.
- `note {at, text, keep}`: a line of text attached to a box.
- `link {from, to, label?, keep}`: an arrow between two boxes (drawn with orthogonal or gently curved routing around boxes, label on the line).
- `remove {id}`: takes away something it drew.
`at`/`in`/`from`/`to` name an existing node by a stable key (a component key such as `change`, `checks`, `review`, `questions`; a path such as `server/billing/invoice.ts`; a check's name; a thread id; or an id it created). An op naming something unknown is dropped (never guessed). Temporary things carry a quiet dashed outline and fade out when the agent removes them, or on their own once two later exchanges did not touch them; you can pin one to keep it (and unpin/remove permanent ones the agent made: the "…" on the box; removal is local to the board state described below).
State needs NO new storage: the board is a pure fold over the conversation's exchanges in order (each exchange's ops), plus your own pins/removals kept in localStorage per item. Write that fold as a pure, tested reducer.

### Where the operations come from (no new paid call)
- A. Deterministic, always on: from a reply's text: paths, check names and thread references it mentions → `focus` the first, `expand` the rest; from the action taken (rebased, published, CI state) → a temporary note on the matching component. This must already make a 38-exchange PR like the screenshot look structured and alive.
- B. From the agent itself, in the SAME run the composer already starts: when the message is sent from the Board, the request says so (a field such as `board: true` plus a compact description of the current nodes' keys), and the server appends to that run's prompt a short instruction: after the answer, optionally one fenced block ```board with a JSON array of the operations above (at most ~8, only keys from the list given, boxes and links only where they explain the answer). The server parses that block out of the reply, validates it (valibot; drop invalid ops), stores/serves it beside the reply's text in the feed (an optional field), and the text shown never contains the block. Version skew: the route must accept and ignore the new field on every machine before any page sends it: so ship in this order inside ONE deploy-safe change: server accepts the field and serves ops (commit 1); the page sends the field only when the server it talks to says it understands it (find the existing capability/version signal the client reads, or add an optional flag to an existing GET it already makes) (commit 2). An old client must never see the raw block: strip it server-side for everyone. If the run's prompt cannot be extended cleanly, stop and report instead of forcing it; A alone must stand.
- The mock (dev/preview/mock.mjs) answers a board message with a canned reply carrying ops: a focus, a kept nested box, a temporary box with a note, a temporary link, then (next reply) a remove: so the preview shows the agent drawing. No paid call anywhere in tests or preview.

## 3. Small things in the same files
- The right column (Intent / Understanding): show the full cards down to a work-pane width of ~900px (narrower cards), not the icon rail; the rail only below that.
- The composer's "Actions are off here…" notice (WorkLayout.tsx `.work-held`): add a quiet link "Where it's allowed" that opens repository settings (see `openRepoSettings` in src/components/NotHere.tsx); shorten the sentence to one line if it fits.
- The "Agent" tag must not touch the answer box.

## Prove it
- Tests: the checkpoint wording/merging; the board reducer (ops fold, temp expiry, unknown keys dropped, pins stacking); the layout (fits for 1, 6, 40 nodes; focused/collapsed); server parsing/stripping of the board block and the route accepting old and new bodies.
- Mock a long history: a PR with ~40 exchanges like the screenshot (add a mock flag or item) and capture the Board at 1920/1440/1100/820 dark, 1440/820 light: OPEN them: does the strip tell the story? is the board structured, nothing piled, nothing floating?
- The drawing sequence with shot.mjs: ask from the board → screenshots at +0.3s (your words, thinking), after the reply (focus moved, kept box, temporary box + link), after the next reply (temporary ones gone). Looked at.
- By hand keys: `f`, Esc, `0`, arrows.
- shift.mjs: outside the board nothing moves during ops (header, tabs, strip, vitals, composer rectangles identical); MutationObserver 15s idle: no loop.
- Flag off unchanged. `pnpm typecheck`; your tests; src/design/design.test.ts; the server tests beside what you changed. No full suite.
Ports: MOCK_PORT=4895, PREVIEW_PORT=5295, CDP_PORT=9395. Worktree: `cd /Users/youssef/personal/concierge && git fetch -q origin && git worktree add -q ~/personal/concierge-wt/n13-board -b n13-board origin/main && ln -s /Users/youssef/personal/concierge/node_modules ~/personal/concierge-wt/n13-board/node_modules`; when pushed, `rm` the symlink, remove the worktree and branch. Use the kit Tip with `keys` and `Kbd` (src/design) for anything with a shortcut.
Report under 400 words: what is built, each proof, the choices you made, exactly what the server change is (prompt text added, field names), what is not done.
