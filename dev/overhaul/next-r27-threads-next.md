# Thread cards that work, and the Next panel

## What the owner said (verbatim, looking at a real PR with 6 open threads from one reviewer)
"clicking on [the thread cards] is buggy, when clicking on the thread, the whole box should be clickable and mention how many iterations it has. and when clicked don't show code, show a brief what's wrong and how it needs to change and show the iterations also. and we can steer if we can fight back or not. otherwise this is great for the next actions panel which we still didn't build which helps push drive the pr or ticket to completion, we had that in our old implementation"
What the lead sees in the owner's screenshot (2560 wide, Business lens): the cards' second line is clipped by the third ("brain_runner.py · L559" cut in half under "asked"); titles are "MEDIUM Separate", "LOW Small follow-on" (a severity word plus a cut phrase); only part of a card reacts to a click; focused, the answer lane shows the same title twice, one truncated sentence, then a diff excerpt of "+}" "+" "+" lines.
Standing rules: no coloured outlines, no nested bordered boxes, hover moves nothing, few words, no page scroll, kit components, writes via useAct, NO new paid model call, new design only. Publishing may be off: nothing here posts by itself.

## 1. The thread card
- The WHOLE card is one button (kit Button variant that allows a custom look, or a single focusable element with role and keys per the ratchets): click anywhere, Enter/Space, focus ring; no inner click targets at rest. Find and fix why clicks miss today (overlapping pointer svg, the clipped rows, an inner element stopping the event): prove with a test or a script that clicks at 9 points of every card focus it.
- Content, two lines, never clipped (fix the line box; measure that no text is cut at 1440/1920/2560):
  line 1: severity as a small badge when the comment starts with one (HIGH/MEDIUM/LOW/NIT/BLOCKER… → a dot or short badge in tone, then removed from the title), then the gist as a whole phrase (cut at a word, never "Separate" alone: take the first clause up to ~8 words);
  line 2: state word + **iterations count** ("3 rounds" with the round icon; "1 round" when only asked) + endorsers' faces. File · line moves to the Tip and the focus view.
- State stays as built.

## 2. A focused thread: a brief, not code
The answer lane for a focused thread shows, in this order, in few words:
- **What's wrong**: the reviewer's point as one or two sentences (from the first comment: strip the severity word, markdown, quoted code; first two sentences, whole).
- **What it needs**: what would settle it. Sources, first that exists: the reviewer's own suggestion (a ```suggestion block → "Use the suggested lines", or a sentence with should/must/instead/consider/rename/add/remove), our drafted reply's first sentence if the agent drafted one, the fix mark's commit subject if a fix is marked. If none: "Not said: ask the agent" (a quiet link that puts "What would settle this thread?" in the composer; it does not send).
- **Rounds**: the iterations as a compact timeline, each round one line: who (face), what in a few words (asked / we replied / fix marked / published / reviewer replied / resolved), when; the latest round open, earlier ones folded to their one line.
- No diff excerpt by default. A quiet "Show the lines" toggle reveals the critiqued lines in place within a reserved height (no shift outside the lane); "Read on GitHub" stays.
- **Steer** (the owner: "steer if we can fight back or not"): two clear choices beside the composer hint, each sending through the EXISTING reply route with this thread named (same route "Have the agent address it" uses), with fixed words the person can edit first (they land in the composer, focused, not sent until Enter):
  - **Accept**: "Thread <file:line> by <reviewer>: they are right. Fix it as asked and draft the reply."
  - **Push back**: "Thread <file:line> by <reviewer>: I don't agree. Draft a reply that explains why we keep it, with the evidence; change no code for it."
  and a third quiet one, **Ask the agent**: "…: is the reviewer right? Give me both sides in three lines." The chosen stance shows on the card afterwards as a small mark (accepting / pushing back) kept in localStorage per thread, until the thread's state changes.
- Pure, tested functions for brief extraction (severity, gist, what's wrong, what it needs) with real-looking comments (bot review format "MEDIUM Separate from the missing-history bug: asked = left0 once…", a human one-liner, a suggestion block, a nit).

## 3. The Next panel: driving the PR or ticket to done
The old design had this (read src/components/NextSteps.tsx, the Deck/directions code it uses, and how src/thread/ shows "what's next" and Go; server/next.ts for `/next`: `steps.directions`, `go`, `gone`, `pending`, `replan`, `state`). Build it in the new design as a panel in the thread cards' visual language (the owner: "this is great for the next actions panel"):
- Where: the board's bottom lane at rest (where the one-line answer sits when nothing is focused) becomes the Next panel; focusing a thread/box replaces it with that item's view; Esc returns to Next. On Activity and Explain tabs the same panel is reachable from the header's primary button menu. If the lane is too short at 900px height, it takes a right-hand column under the thread cards instead: choose by measuring, say which.
- Content, left to right:
  a. **The path to done** as a short chain of stops, each an icon + two or three words + state (done ✓ / now ● / blocked ✕ / later ○), derived purely from data the page has: for a PR: agent's question answered → threads settled (n of m) → CI green → up to date with base → fixes published → approved → merged; for a ticket: started → plan agreed → built → PR open → then the PR's chain. The "now" stop is highlighted and says the one thing to do. A pure, tested function `pathOf(pr|ticket, next, threads, …)`; unknown data = "later", never "done".
  b. **Ways forward** the agent or Concierge offers: one card each (recommended first, marked): name in a few words, its steps as small icons with a word each (publish, job, watch, side quest, hand over, decide), who proposed it, ONE Go button calling exactly what the old Go called (reuse the hook; do not reimplement), live progress per step when running, outcome when gone. A "decide" step opens its question in the composer as an answer.
  c. When nothing is offered: the path plus one line saying what the page thinks is next and its single action (the same as the header's primary button).
- Publishing off: a way whose steps publish shows a small lock with the Tip "Your Go is the approval for this" (the click grants it; see server/publish.ts CLICKS); nothing is hidden.
- Remove the "N ways forward" group from under Outcome on the map once the panel shows them (the Outcome keeps one closed box "N ways forward" that focuses the panel), so they are not in two places.
- Mock: a PR with a question pending, 6 threads (mixed rounds 1–4), CI red, two ways (one recommended with publish+watch, one with a decide step), one running way; a ticket with no PR at the plan stop.

## Prove it
Tests as named above plus `pathOf` for every stop state. Captures you OPEN (dark 1440, 1920, 2560; light 1440; 820): cards at rest, a thread focused (brief, rounds, steer), after choosing Push back (composer filled, card marked), Next panel at rest, a way running, the ticket; into /Users/youssef/.claude/jobs/dbf10c43/tmp/b27/. dev/preview/shift.mjs: hover every card and stop, focus/unfocus a thread, toggle "Show the lines": no shift outside the lane (b27/shift.txt). SHOT_CLICK on Go and on Accept: print the API calls (mock only).
typecheck, your tests, design.test.ts. No full suite.
Housekeeping (the owner noticed leftovers): close every headless Chrome you start; never wait with `until ! pgrep -f "<name>"` (it matches its own shell and never ends): wait on the PID or on an output file with a timeout; stop your mock and vite when done; no background shell may outlive your report.
Worktree n27-next (as before), ports MOCK_PORT=4895, PREVIEW_PORT=5295, CDP_PORT=9395. Push in three proven steps (card, focused view + steer, Next panel). Report under 350 words to main with SendMessage: what you saw in opened captures, what is not done.
