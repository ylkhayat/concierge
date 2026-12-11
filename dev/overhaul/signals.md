# Signals lane

## Part 1 (landed)
- Server: one structured card read from any stored card (server/card.ts), remarks kept on the server against a stable line id (old localStorage remarks migrate once), a card being written tells only the pages showing it.
- Client: five tile states (not written, writing, ready, out of date, failed); failure and cost show on the tile; Explain no longer makes tiles busy; Space opens a tile; phone sheet is aria-modal.
- Preview mock has a card in every state (#100 ready, #101 not written, #102 writing, #104 failed before any card, #106 rewriting, #107 failed with a card).
- Not done: the 5 s busy poll in src/thread/Discussion.tsx remains (the stream push exists but I did not remove the poll); duplicates owned by other files (NextSteps lane colours, dark values of --vital-*) need handoffs; shift.mjs was not re-run on every state change.

## Part 2 prototypes (src/dev/Feedback.tsx, dev server /?gallery=feedback; screenshot: dev/overhaul/signals/feedback-desktop.png)
- a Source marks: a quiet label per line (stated in the PR, read from the code, the agent's guess); guesses get a tinted row. Finishing: the card must carry a source per line (agent output change in server/card.ts).
- b One-tap response: Knew this / New to me / Doubt it / Wrong, Wrong opens a one-line note in a reserved row, so nothing moves. Finishing: store per line id beside remarks (the route exists).
- e Assumptions first: the agent's unevidenced assumptions with Correct / Not so, a live count. Finishing: the agent must list assumptions in the card and wait on or reflect the answers.
- f Takeaway first: one reserved line that holds a placeholder until a push, then one sentence. Finishing: one cheap summary call per push (cost).
- Not built, in words: c learning what the reader knows (a per-reader topic profile from b's taps, fed into the card prompt, with an undoable "Learned from you" list); d corrections saved as repository knowledge (a note file or store that later agent prompts include, shown back as saved with undo); g guided diff walk (the diff split into ordered sections, step with next/back, no approval state).
- No phone screenshots were taken (scope for this pass was one desktop shot each).
