# Lane D: surfaces, overlays, dead code

## Landed (on main)

- `05e5046` Writes with no answer on their control now go through `useAct`: Refresh (App, spins as a real pending, a
  failure is a toast), the `r` resume shortcut (had no error handler), DomainView "Write it", Explain starts (map, run,
  stack) and the follow-commits switch (now optimistic, back on error), Codebase Map/Stop (double start), Running and
  Background Stop (`StopBtn` in Background.tsx: own pending, reason beside it, armed second click), Read, Tour's
  "explain them first", SkillsWorkspace suggest/improve, Discussion unlink, StackNext restack, MobileApp run/explain.
- `528cfdc` Kit `Dialog.tsx`: `tall` sheets; Back closes only the innermost stacked sheet (a module stack of history
  entries, plus a guard for our own `history.back()`); a dialog inside a dialog no longer closes the outer one (React
  bubbles `close`, so the outer `onClose` fired). Found while converting; fixes any stacked use of the kit.
- `df74417` `mobile/Sheet.tsx` is now a thin wrapper over the kit `Sheet` (exit animation, then unmounts); the Vitals
  card on a phone and the Tour's steps sheet are kit `Sheet`s.
- `8cd39af` Uncalled routes removed: `POST /prs/:id/story`, `/stories`, `/connections/remove` (+ `removeFix`),
  `/connections/talk`, `/discussions/reset`. Deleted in the same commit: `thread/flowSteps.ts` + test,
  `thread/CardDiagram.tsx` (and its use in the dev Gallery).
- `dba260a` Kit `Empty` in Today and the phone (local copies gone); fixed-width popovers capped to the viewport
  (StandupFlow, RepoPicker, Termed; Codebase and Explain side panels); focus variants on hover-only reveals
  (ActivityFeed, PrDetail, ExecList fold); ExecList plan lanes and the Skills scatter reachable from the keyboard;
  Codebase "Close every box", Moves "Its output", StandupFlow Talk named; `text-[9px]` to `text-micro`; `TEAM_TONE`,
  `settle.Sections` and the keyframes `gap-flow`, `plan-in`, `sheet-in` deleted.
- Last commit: ExecDetail Resume and Undim are `Btn` with `useAct`.

## Left as they are, and why

- Popovers: none was a menu or a pick list. Chip, DetailHeader, Dock (run ledger), Alerts, App spend, StackNav,
  RepoPicker, ActivityFeed hover card and Load are rich panels (progress lists, rows with their own buttons, a search
  box); Slash, Standup, StandupFlow, Termed, Circuit and Running are manual hover cards/tooltips. Only widths were capped.
- `GET /debug/profile`: kept. It is a manual diagnostic behind `CONCIERGE_DEBUG=1`, next to `/debug/timers`; no page
  calls it by design.
- `StepMeter`, `TONES` (used by the dev KitSheet), `unitOf`, `takeRecent` (a test each): kept.
- `role="button"` spans in PrList, ExecList, StandupFlow already sit inside the row's `<a>`/button and already had tab
  stops, key handlers and aria-labels; kept (a button can't hold a button).
- PickMark `+` reveal (PrList 236, ExecList 241): the checkbox itself is focusable and named; its hover-only `+` was not
  given a focus variant because it overlays the avatar that the same group-hover hides.
- Not touched: Moves 190/199 and StackPage 299/311 `onClick`s are `stopPropagation` guards and a row shortcut that already
  holds a real button.
- Item 5 (hand-styled button clusters): only ExecDetail's two header buttons. ExecList, App, PrDetail, Overview and
  LiveUpdates clusters remain. Several other `api(..., body).then(toast, toast)` handlers (ExecList aside/pin, PrList
  aside/hide, Focus, Moves jobsOn, StackPage, Vitals, Slash) already show errors in a toast and were not moved.
- MobileApp's `title=` hits are props (Row/Section titles), not tooltips.

## Not verified at runtime

Preview mock has no running tasks, no explanation overlay (Tour/Explain crash on the mock's missing `skeleton.roots`,
before and after this lane), and no ticket needing restack, so Stop buttons, the Tour steps sheet, restack, unlink and
Map were checked by typecheck and reading only.
