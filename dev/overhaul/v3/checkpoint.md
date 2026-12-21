# Overhaul v3: checkpoint (2026-12-20, evening)

The owner asked for a literal overhaul of the whole new-design UI ("premium, like Linear", all viewports, wide screens used, zero layout shift, the smoothest tour player). Brief: `spec.md` here.

## Done
- `spec.md` (shared brief), `research.md` (pro-app rules with numbers), six `audit-*.md` (target layouts + ranked fix lists per area), all committed.
- Foundation merged into `plan-flow` at 96e0c22 (NOT on main, not live): tokens scoped to the new design, `src/design/frame.css`, kit parts (Segmented, TabBar, Chip, IconButton, SearchField, EmptyState/ErrorState, SkeletonRows), page parts in `src/next/kit` (Page, PageHead, Bar, Panes, Col, ListRow, Properties, StatusLine), gallery at `/?gallery=kit`. Contract: `foundation.md`.

## Running when this was written
Workflow run `wf_cb03cdea-62a` (script: `~/.claude/projects/-Users-youssef-personal-projects-sure/dbf10c43-38dd-4445-8dd3-3a02c5722bcd/workflows/scripts/overhaul-v3-build-wf_cb03cdea-62a.js`): per area build -> independent review -> fix. Eight worktrees under `~/personal/concierge-wt/v3-<area>` on branches `v3-<area>`, all branched from 96e0c22: shell, workpage, board (then a tour-player pass in the same worktree), explain, dock, plans, settings, views. File ownership per area is in the script's AREAS list.

## To resume
1. Per worktree: `git -C ~/personal/concierge-wt/v3-<area> log --oneline 96e0c22..HEAD` and `status --short`. Uncommitted edits there are a builder cut off mid-work: read the diff, keep what typechecks, commit or discard.
2. If the same session still exists, resume the workflow with `resumeFromRunId: wf_cb03cdea-62a` (finished agents replay from cache). Otherwise re-brief only the unfinished areas from the script's prompts.
3. Then the lead: merge the eight branches into `plan-flow` (expected conflicts: `src/next/work/work.css` dock rules moved to `src/next/dock/dock.css` by the dock builder; `src/next/NextApp.tsx` dock mount lines), typecheck, format, full suite once (`pnpm -s test`), sweep every group at 2560/1920/1440/1100/820 and LOOK, shift.mjs on main screens, fix, then merge to main and push. After the push check the live app (a page and an API route).
4. Remove the worktrees and branches when merged.

## Not done / known gaps
- Nothing from v3 is on main. Main is at 5af3a42 plus whatever other sessions pushed.
- Advanced-level screens, a playing tour, dialogs and light theme were only partly covered by the audits.
- Sequence diagram labels overlapping their header row on the board's right column (owner saw it on a real stack) is in the board builder's list.

## Update, 2026-12-21 01:10
- The first build run died at the usage limit before any builder committed. Main had moved 41 commits meanwhile (Explain slide, Pair view and the Board's right column removed; Board pages, pictures and a flow player added; tokens retuned). Main is merged into `plan-flow` at 8e637c5 (conflicts in tokens/recipes/Tip/Menu/Tabs resolved: main's retune kept, the foundation's variables kept).
- The `explain` area is dropped (those screens no longer exist). Seven worktrees remain: shell, workpage, board (+ tour pass), dock, plans, settings, views, all at 8e637c5.
- Build run restarted as `wf_a58e2357-eb6` (same script file, edited). Builders are told the audits predate the merge and to commit early and often.
