# Lane B: Design mode on the shared systems

Commits on main: `994c4da` (server bodies), `c6d5985` (split), `ac5cee3` (the rest), and a last small one (`say` as one line, this note).

## What landed
- **Split.** `src/components/DesignWorkspace.tsx` (1663 lines) is 6 re-exports; the parts are in `src/designmode/`: `Nav` (list, frame, tickets), `Review` (one PR, lenses), `Maps` (a repository's map), `Board` (blueprint, minis, Focus, renderer), `Tokens` (Components/Tokens views, token sheet), `Conversation`, `Glance` (`VisualsGlance`, same path and props), `common` (types, standing, skeletons). App's lazy import and `thread/Overview.tsx` are untouched.
- **Writes.** Every button write (Stop, Redraw, Make the map, Set up, Capture now, the PR's On/Off/Like-repo tabs, Discard, Make the PR, Send, Stop on the chat) is a `useAct` shown with `Btn` and `Why`. Answers of the PR routes now `remember()` the read, so the page changes in the same moment. Fixed on the way: a failed token-draft message left "Drafting…" on for ever (now ends with the error); a failed Send now puts your words back; a second click while one runs is ignored. Token edits (debounced autosave, no control) go through one `useAct` that drains a line of edits in order, its reason shown beside Discard.
- **Polling.** 5 `refetchInterval`s -> 0. `server/routes/design.ts` now says `/visuals` (and the PR's own `/prs/<id>/visuals`) stale at the end of a capture, and, new, when any visuals task, setup or chat changes state or machine (found by comparing a signature of the tasks on `change`, 300 ms debounce). No poll was kept: a missed event is covered by the stream's reconnect (`staleAll`).
- **Patterns.** Conversation sheet on narrow windows -> kit `Sheet` (inert, dimmed background, Escape, pull down). Local `Empty` -> kit `Empty`; Connections' `Skeleton` and own `PageSkeleton` -> kit `SkeletonBox` (same boxes, same positions; list, page and body skeletons sized to the real rows and header). `title=` on controls -> `Tip` / `tip` / `aria-label`. `role="button"` div on each board screen -> a real `Btn` over it (keyboard and pointer both open it).
- **Tokens.** Corners 19 -> 1 (the 2px bars of the onboarding picture, a drawing), `-[...]` values 65 -> 15 (eases to `ease-out`, aspect, spacing steps; the rest are layout measures or animations with no token), `title=` 23 -> 12 (the rest repeat a truncated line, or name an iframe), hand writes 5 -> 2, buttons styled by hand 23 -> 0, `confirm(` 2 -> 0 (they were local functions, not the browser's). No text below `text-micro` was there.
- **Server.** All five body-reading routes use `bodyOf` + valibot (`VisualsBody`, `VisualsRepoBody`, `ChatBody`, `DraftBody`, `SnapBody` in `shared/api.ts`; loose objects, so unknown fields pass). `server/routes/designBodies.test.ts` pins every body today's page sends.

## Skipped, and why
- **Focus (a screen opened large) is not a kit `Dialog`.** The kit dialog is at most 46rem wide and has no grow-from-the-miniature motion; the screen would open at a third of its size. Kept the in-board overlay with `role="dialog"`, and made the Components list, the zoom bar and the board `inert` while it is open (that was the missing "inert background"). If you want the kit dialog anyway, it needs a wider `size` in recipes.css.
- **Own `confirm`/`useArm`: none existed** in this file, so no kit `Confirm` was needed.
- **2 hand writes remain**: the renderer's keep of a rendered screen (background, no control) and the token-edit autosave line.
- Layout shift: `shift.mjs` (MOCK_MS=250) saw none going list -> map -> PR; skeleton heights are approximations (88, 62, 52 px rows), not measured against a long list.

## For the lead / others
- Ratchet caps can drop by what this lane removed: corners 18, values 50, polls 5, `title=` 11, hand writes 3, hand-styled buttons up to 23 (counted by the file's own tags only).
- The Sheet on narrow windows is modal now: the page behind it is dimmed and inert (before, it stayed live above the sheet).
- Preview: `shot.mjs` needs a role argument (`design`) and its own `CDP_PORT`; with an empty role any click bounced to /review, and the default CDP port can be another lane's Chrome.
