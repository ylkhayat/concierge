# Next design: checkpoint, 2026-12-14

Where the redesign behind the toggle stands, and how to pick it up.

## What it is
- Flag: `localStorage design = next`; `?design=next|old`; Settings > Preferences "New design (preview)"; "Back to the old design" in the avatar menu. Desktop only: under 768px the phone app is unchanged. Flag off must change nothing.
- Code: `src/next/` (NextApp.tsx, pages.ts, shell/, inbox/, work/, kit/). Spec: `next-spec.md` here.
- Shape: rail (Inbox, Work, Agents, role view, More, Status, You); Inbox = Needs you / To review / Up next; Work = PRs and tickets; work page = one status line, one primary, "more" menu, tabs; one violet accent; views share `kit/PageHead`.

## State on main
- Last commit checked by the lead: `5621d11` (round 4 in, alerts bell + flat Status). Full suite 879 pass, 0 fail. Round 4 is DONE and merged; next step is its independent score.
- Three rounds of fixes are in, each scored by independent reviewers (Nielsen, /40, target 36+):

| Area | Round 1 | Round 2 | Round 3 | Round 4 | Round 5 |
|---|---|---|---|---|---|
| Work pages | 27–30 | 32–35 | 33–36 (PR #107: 29) | 35–37 | 31–33 (stricter reviewer, flat 3s; no regression found) |
| Shell, inbox, Work list | 26–35 | 29–35 | 30–38 | 30–40 (main screens 31) | 33–37 |
| Other views | 28–31 | 29–31 | 29–33 (Plans 29) | 28–30 (flat 3s: wants undo, hints, keys) | 33–36 |

## How rounds run now (since round 6): fast

- `node dev/preview/sweep.mjs <out> [names]` captures every screen at every width into one sheet per screen (5 min for all). Agents look at sheets.
- Builders: small jobs (2–5 items), `pnpm typecheck` + their own tests only; the lead runs the full suite once on the merge. Shared rules: `$JOB/tmp/next/r6-common.md` (copy below in this folder if present).
- Fix lists from reviewers' P1/P2, not score chasing; re-review only what changed, at 1440 and 820.
- Round 6 (merged): keys on Agents/Skills, Plans sheet Esc, Standup add lines at 820, Design map states, PR Overview steady height, Explain skeleton, one Answer button, full cards for empty panes.
- Still open: a PR that asks you sits under Work's "Not started"; Agents' empty space under the table at 1440; Skills list subtitle truncates at 1440; Select is icon-only; Settings at 820 has no selected section; phone app not started; Status/Alerts await the owner's reaction.

## Round 5 (merged; briefs: `next-r5-*.md`). Round 4 below is merged
Briefs: `next-r4-shell.md`, `next-r4-work.md`, `next-r4-views.md` (rules in `next-r2-common.md`). Worktrees `~/personal/concierge-wt/n4-{shell,work,views}`, branches `n4-*`; builders publish to main themselves. If a worktree holds uncommitted work and no agent is running, review it, test, and either commit or discard; remove the `node_modules` symlink before `git worktree remove --force`.
- Shell: Work gets its own list from the Inbox's rows; even inbox row gaps; scannable summary pane; empty inbox said once; new names in Settings text.
- Work pages: `TopicCard` prop to drop the doubled "Try again" (PR #107); composer becomes the answer box; state said once; "+N" placement; run age.
- Views: Plans cut down and its panel a sheet below 1280; Agents 820 shift; Codebase back control; Design header; Skills names; 1920 max widths.

## After round 4
1. `pnpm typecheck && pnpm test` on main; look at each screen at 1920/1440/1100/820, dark and light, and flag off.
2. Score again with independent reviewers (brief: the scoring addendum asks for the ten heuristics plus layout shift, flicker, empty screens, crowding, CTAs by name).
3. Repeat until 36+ everywhere.

## Known and not yet done
- Phone app under the new design (not started).
- Not seen with real data: Status popover with several machines, project sync in Plans, the publish confirm, the Codebase map.
- Codebase flag-off was never confirmed by a reviewer.
- Kit `Tabs` animates `left` (tiny measured shift on switches); animate `transform` instead.
- Preview: `MOCK_PORT=4841 MOCK_LIST=16 MOCK_MS=250 MOCK_PLANS=1 MOCK_STANDUP=1 MOCK_SKILLS=1 MOCK_RUNNING=1 MOCK_CODEBASE=1 node dev/preview/mock.mjs`, then vite on 5241; `SHOT_LS='{"design":"next"}'` for captures; `MOCK_MACHINE=<name>` for the Status popover's machine block.

## 14 Dec, later: what changed after round 5

- **Fast rounds:** small builders in worktrees, `dev/preview/sweep.mjs` for captures, one full suite run by the lead (918 pass at fa62c47).
- **Agents** (e2b8c56): one connected graph (machines → worktrees → agents → what they started) with an inspector; never scrolls. Brief: `next-r9-agents-graph.md`. No route exists to cancel a watch or stop a job.
- **Standup** (c713d2f): three-panel board, one-line rows, no scroll. Brief: `next-r8-standup.md`.
- **Work pages** (fa62c47): slides and hanging sheets. Then the owner redirected: three tabs "Activity · Board · Explain"; the Board slide is checkpoints (left), an agent-controlled discussion board (middle, it is the chat), vitals (right). Briefs: `next-r10-work-carousel.md`, `next-r11-explain-board.md` plus the redirect (in progress).
- **Tips and keys** (in progress): one `Kbd` chip, themed Tip, key hints while ⌘/Ctrl is held. Brief: `next-r12-tips-keys.md`.
- **Also landed:** repository switch at the top of the rail (`g 0`–`g 9`); the PR header flicker fix (`src/next/work/Meta.tsx`).
- **Open with the owner:** what Explain becomes; a paid route for free questions on the board is not approved.

## 14 Dec, evening: the work pages as they stand (974 pass at b7387d0)

- **Tabs:** Activity · Board · Explain (`1` `2` `3`); Explain is still the tour in a sheet from the top; the owner has not decided what it becomes.
- **Board slide:** left = the history as checkpoints (gists that end on a whole phrase; a request and its short result are one row); middle = the board (dotted ground; components "The change", "Checks", "Review", "Questions"; a ticket shows its PR as a card); right = Intent and Understanding as ONE picture (`src/next/work/Pair.tsx`, `pair.ts`): the decision fork leading into the path, no sentences at rest.
- **The agent draws** on the board: ops (focus, expand, collapse, box, note, link, remove) carried by the reply; `shared/board.ts`; the prompt of the existing reply run gets one paragraph when the words come from the Board; no new paid call; the page sends `board` only to a server whose `/next` says `board: 1`.
- **Kit:** `Kbd` (`src/design/Kbd.tsx`), themed `Tip`, key hints while ⌘/Ctrl is held (`KeyHints.tsx`, `hints.ts`); new design only.
- **Agents graph:** an icon per kind and a legend in the overview.
- **Owner's standing taste, learned today:** no coloured outlines, no box inside a box; hover moves nothing; visuals over text; keep the board's dotted look; never a literal whiteboard.
- **Known rough edges:** check cards show only names (the page has no failing step); the Intent→Understanding pairing is by shared files/terms (an optional `explains` field on the Understanding card would make it exact: not approved); the linked-step highlight in light is a pink tint; old design keeps its old tooltip and top banner.
- Briefs: `next-r10` … `next-r17-picture.md`.

## 14 Dec, night: the map, the publishing switch, alerts (1019 pass at 9a244a5)
- **Board = a mind map of terms** (briefs next-r24, r22): one recursive `Term` (Given → Does → Gives, `parts` of the same shape) in `src/next/work/mindmap.ts`, one layout in `mapLayout.ts`; Business lens from the Domain, Technical from Understanding; root = Intent's chosen label. Review threads: one red card each (iterations inside), always visible in a column beside the map, pointer relinks to the longest visible prefix of the owning node; settled fold into one box. Ways forward hang under Outcome, the stack under the root.
  Open: 820 region tabs; tickets with no PR still use the old board (TicketPage); at 1100 Solution says "+2 more" with room left; light opened-part captures not all looked at.
- **Publishing switch** (brief next-r21): `state.settings.publish` (missing = off), enforcement `publishGate` (on unless false). `server/publish.ts` guards every sender; read-only gh/git wrappers in the gate; click routes carry a grant (needs the browser's sec-fetch-mode header: localhost or https only). Off by default: automatic align/link/assign/PRD writes wait ("N waiting" in Status). Not airtight against an agent calling git/gh by absolute path or curl with the GitHub token.
- **Alerts and Status** (brief next-r23): structured alerts (`shared/alerts.ts`: source, action, detail), `src/next/shell/notify.ts` is the only notifier; job/watch/CI/publish hooks in server/index.ts have no integration test (CI states assumed `failure`/`success`).

## 15 Dec: tour bubble, board room, the flow diagram (1075 pass at 7941096)
- Stop stands where Send is while the box is empty (InsteadOfSend context). First send shifts nothing (sent-to note in the row, tab marks keep room, lane height by the work).
- Tour: bubble is the pointer's tag grown (accent tint, written word by word, wordMs), pointer glides (travelMs, glide decided in render), no click without effect (seenBeats), lens switch clicked when needed.
- Map boxes are cards by kind (r32); lane under the map folds to one line (key d), chat box is one row growing upward as an overlay (r34).
- Right column: sequence diagram Before | Now from the card's optional `flow` (server/sequence.ts, prompt asks for it); cards without one get a derived "sketch" (r35).
- Open: sketch labels overlap at 1440 and actors fall to initials; diagram clips under ~800px height; cards stay pills at 1440 when the board is narrow; tickets have no map/Explain slide; "Working" tag distance and going-back positions at the new glide speed not re-verified live.

## Round notes

The per-round notes this file names (`next-r2-…` to `next-r37-…`) were removed from the tree on 2026-12-15 to keep the
folder readable. They are in git history: `git log --diff-filter=D --name-only -- dev/overhaul/` lists them, and
`git show <commit>^:dev/overhaul/<name>` reads one.
