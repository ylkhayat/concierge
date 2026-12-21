# Design-system compliance sweep (branch `dsys`, 2026-12-21)

The Agents graph redesigned to the new design, then every Settings page (Basic and Advanced) and the other screens
checked against `src/design` and `foundation.md`. Everything below is new-design only: the old design (flag off) is
untouched (fixes go through `designNow() === 'next'` branches, `:root[data-design='next']` CSS, or `data-*` attributes
that only that CSS reads). Captures: `/private/tmp/claude-501/s/037967234050/scratchpad/dsys/{before,after}/`
(2560x1400, 1440x900, 820x900).

## Agents graph (`src/next/agents/Graph.tsx`, `graph.ts`, `Agents.tsx`, `agents.css`)

| Found | Fixed |
|---|---|
| Machines were bordered boxes stacked in a narrow column off-centre; at rest the canvas was empty and "Nothing is running · See all work" floated loose to the right | Nothing at work (`graph.ts placeIdle`): the machines are cards side by side (as many to a row as the width holds, the last row centred), the kit's `Empty` (icon, title, one outline action) above them, the block a little above the pane's middle |
| A machine that is down looked like one that is up (a grey icon, "· down" in small type) | Up: a soft box (`--surface-1`, `--e1`), a green dot, `n/m` in tabular figures. Down: flat (no surface, no lift, a hairline), a grey dot, name in `fg-3`, a `Down` badge (amber when jobs are meant to run there) |
| Pool rows were greyed monospace with faint folder icons whose opacity said how recent | A worktree is a row: the design's dot (run filled when held, hollow when free), "Pool 1" in words, the repository in `fg-3`; no mono |
| Every node had its own border (cards, kids, dashed queue and "No worktree" stubs, the finished chip) and the pick was an accent outline | Agents and machines are soft boxes, what an agent started is a fill chip, stubs are plain labels; hover is a wash, the pick is the accent wash (`--sel-wash`); no outline, no dashed border |
| The state ring was hand-drawn (`border-2`, `g-ring-live`) and the ask word a hand-made pill | `Ring` is the kit's `Dot` (working breathes via `live`, waiting and queued are the new `Dot hollow`), the ask word a `Badge` |
| The canvas was a flat colour | The Board's dotted ground (`.ground`), as Plans' board |
| On ultra-wide screens the 1.4x zoom forced the densest layout ("dots") | The zoom is kept only while it keeps the roomiest density; otherwise the plain size in full cards wins |
| Selecting an agent did not tell the chat box | A pick names the box's subject (PR / ticket / stack) through `useDockVerbs`; Esc or General lets go (`verbs.ts` Subject gained `pr` and `ticket`) |
| Inspector: worktree marks hand-drawn, worktree names and a clock in mono | `Dot` (hollow when free), names in words, the clock in `.nums` |

Kit addition: `Dot` takes `hollow` (frame.css `.dot[data-hollow]`): a run that waits, a free worktree. The Agents
"Waiting" chip uses it instead of its own span.

Mock: a page opened with `?mock=idle` gets the at-rest fleet (`MOCK_AGENTS=0`), so idle, busy (`/running`) and many
(`?mock=many`) are one mock.

## Settings (every page, Basic and Advanced)

Shared fixes in `src/settings/settings.css` (next only), so every page gets them:

| Found | Where | Fixed |
|---|---|---|
| Boxed lists (a ring around rows) beside hairline groups | Integrations (GitHub sign-in, Linear key, its three keys, callback addresses), Machines' keys, Workspaces' "add a repository" list | `.rounded-ctl.ring-1.ring-line` on a settings page is a section on the ground: a hairline over it, rows on the column's edge |
| A sub-heading over such a list in bold body text, unlike the groups' quiet labels | SharedKeys ("Sign-in", "Key", "Its three keys") | marked `data-set-group`: reads as every group heading |
| Icons in filled tiles (accent or fill) beside rows with bare icons | Workflows (each flow), Skills (organization skills), Workspaces (each repository, the Visuals row) | `data-set-tile` and the setting-row rule now apply on the whole page: the bare 16px icon in `fg-4` |
| A workflow's title at 14px semibold, every other row at 13px medium; its command indented for the old tile | Workflows | `data-set-title` (13/20, 510), `data-set-under` (28px: icon and gap) |
| Names and numbers in monospace | Workspace and repository names (Workspaces), spend and token figures (Spend, Accounts' usage) | `data-set-name` and `.font-mono.tabular-nums` set in the page's face; tabular figures stay |
| An empty list drawn as its own bordered line | Skills: "No sources yet" | the kit's `Empty quiet` (state-line), on the column's edge |

Checked and left as they are (in the system already): How it works (row pickers, status icons), Limits (stepper,
fields; tool names are code, mono is right), Accounts (the who-does-what grid, account rows), Planning (choice pills),
Machines (badges, meters), Preferences (palette and texture cards: selectable swatches), About (key chips).

## Other screens

| Screen | Found | Fixed / left |
|---|---|---|
| Codebase | The failed and not-mapped states had a 56px tile behind an accent icon, a 14px title, a large primary "Try again" | Next only: the kit's `ErrorState` (Retry) and `Empty` (icon, title, hint, one primary) |
| Design | The before/after pair had a ring inside a card that already had hairlines (nested border); "Captured for its latest commit" was green words | The ring is gone in next; the capture state is a `Dot` with the words in meta grey |
| Inbox, Work list, PR page, ticket page, stack pane, Plans, Standup, Agents list | Built from `src/next/kit` and `src/design`; nothing off the system seen at 1440 | none |
| Skills | Skill names in bold mono across the list and the overview; several hand-made buttons and `-[…]` values in `SkillsWorkspace.tsx` | Left: another builder is changing Skills (`components/skillHealth`, the skills chat verbs) on `finish`; touching `SkillsWorkspace.tsx` now would conflict |
| Stack page (`thread/StackPage.tsx`) | 10 hand-styled buttons, 27 `title=` | Left: shared with the old design line by line; a next-only rewrite is its own task |

## Ratchets

`design.test.ts` caps lowered to the current counts: values in a class 383 → 381, `title=` 497 → 475,
`variant="bare"` 274 → 270. Hand-styled `<button>`s stay at 152.

## Left, and why

- Skills (`SkillsWorkspace.tsx`): mono skill names, its own buttons. Wait for the `finish` branch to land.
- Stack page: shared markup with the old design; worth a next-only pass of its own.
- Settings, How it works: skill pickers show the skill's name in bold mono inside the select. A skill name is an id
  (code), so mono is defensible; the bold is not, but it is the kit `Select`'s value style and changing it reaches every
  select.
- Agents graph, busy: a worktree whose agent started many things keeps a tall band (the tree's height), so a machine card
  can have a gap between two pools. That is the tree, not a style; folding what an agent started further would hide it.
