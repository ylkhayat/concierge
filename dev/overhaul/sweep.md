# Sweep lane (wave 2)

## Critic's top ten (dev/overhaul/critique.md), checked against the real components
| # | Result |
|---|---|
| 1 | Done. A failed forecast says "Next step unknown. Read again" in muted text at the skeleton's height (no shift: shift.mjs showed the next card moving 62px before, nothing after). The heading no longer shows twice (Dock hides `ownTitle` when it equals the Now line). The mock answers /next with 404, so the error itself is a mock artefact; the wording and the repeated heading were real. |
| 2 | Skipped. Needs one summary line per agent turn from the server (cost, signals lane prototype f). |
| 3 | Done. Tiles are two lines tall (h-12) and wrap instead of cutting at the first line. Constant height in every state. |
| 4 | Skipped on purpose. The dock is pinned to the bottom so it never moves when the content above changes height (zero layout shift); placing it under "Where it stands" would make it move. |
| 5 | Skipped. "Good morning, Me" is the mock's name. The tickets card shows what the Review rail cannot (tickets live in the Ship rail). |
| 6 | Done. The Ship landing leads with the one ticket to do first (waiting on you, else ready) instead of cards that repeat the section counts. |
| 7 | Done. A ticket row no longer repeats "Todo" / "In Progress" under the section that says it (mock had every state as Todo; real Linear names that differ from the section are still shown). Phone cards say "asked you" / "needs fixing". |
| 8 | Skipped. ExecList deliberately keeps empty sections as one quiet line (a comment there says why: leaving them out made everything under them jump). |
| 9 | Done. The ticket panel shows two lines and keeps the link to the whole ticket. |
| 10 | Done. The Shipping tile says the stage name only and the status pill dropped its "n/m". Its popover still numbers the steps. Not done: naming what blocks the merge in the badge. |

## Signals leftovers
- The 5 s busy poll in Discussion.tsx is gone: the server names the target on every card change, drafts included (discussions.ts `told`), and a reconnected stream reads everything again (live.ts). Cap refetchInterval 21 to 20. An older server that does not push per draft chunk still pushes on save, so the tile ends as it should; only the first words arrive later.
- shift.mjs on every card state (#100, 101, 102, 104, 106, 107): only the dock (fixed) and the "In one minute" panel (skeleton of 4 lines replaced by the brief, 0.0001) move. The brief's height depends on its text, so a taller brief still pushes "The author's description" down. Not fixed.
- Tiles and composer are not both on the one lane table yet: not touched.

## Sweep
- Hand-styled `<button>` to `Button` (variant bare for one-off looks, primary/outline where the file's own const was btn-primary/btn-outline): Settings 85, Plans 47, Design 23, Explain 23, Tour 18, Connections 16, Focus 16, Onboarding 13, phone app 12, Machines 10, Standup 8, Skills 8, Stack page 9, Load 7. Cap 474 to 171 (the count on main was 466 when I started).
- 99 spinning LoaderCircle icons to Spinner (sizes 3, 3.5, 4, 5 only; size-6 and templated ones left).
- Reveal helper on the stack row's link and the connection hide control (they were mouse-only).
- Three meters to the one Meter (Load tiles, a machine's tiles, the spend bar). Track colour is now the Meter's.
- Not done: `div role="dialog"` (5 places, each with its own focus and scroll handling: Settings, Design, Onboarding, phone Sheet, Vitals card), remaining 171 hand buttons, `title=` to Tip, `useArm` to Confirm.

## Could not verify in the preview
The mock has no data for most Settings tabs (accounts, workspaces, connections, machines, skills), Explain (it throws `reading 'roots'` on the mock, also on main before my change), Load and the spend bar. Those conversions are checked by typecheck and the suite only.
