# Agents: a new monitoring screen for the new design

The owner said of the current Agents view (src/components/Running.tsx, shown at `/running` in the new shell): "it feels fragile and not very intuitive; introduce the best surveillance screen for all agents". Build a NEW view for the new design only. The old design keeps Running.tsx unchanged in behaviour (you may delete its `nx`/`designNow()` branches once the new shell no longer mounts it; flag off must look exactly as today).

Read first: dev/overhaul/next-r6-common.md (shared rules; follow them, except this job is larger: take the time it needs), src/components/Running.tsx (data, terminal tails, Stop, job-machine switch), server/index.ts `app.get('/running'` (what the route returns), src/next/inbox/ (rows `Rows.tsx`, the hold `hold.ts`/`heldStore.ts`, `waiting.ts` `prRow`/`ticketRow`), src/next/kit/PageHead.tsx (`PageHead`, `useRowKeys`, `BackLead`), src/next/shell/Work.tsx + WorkList.tsx (list + pane pattern), and how Skills/Design do list + detail with a back arrow under 1100.

## Where
- New files in `src/next/agents/` (Agents.tsx, parts, a pure `agentRows.ts` with tests `agentRows.test.ts`, agents.css if needed). Mount it in src/next/NextApp.tsx in place of `Running` for dest `agents` (keep the props it needs: open a PR, open a ticket, toast). The route stays `/running`; the selected agent goes in the URL the way other views keep their selection (see route.ts), so a reload keeps it.

## Layout (the same list + detail shape as Inbox, Work, Skills)
Heading "Agents" at the shared position, with one sentence beside it ("3 working · 1 queued · 2 of 4 worktrees in use"), the "?" help, and a "…" menu holding "Jobs run on: <machine>" (the existing switch).

### Left: the list. One row per agent (a run), two lines, ONE fixed height
- Line 1: state mark (spinner working, clock queued, eye watching, terminal for a job, check finished, red for failed), the reference in mono (`#6001`, `AI-1114`, `stack`), the title (one line, ellipsis), and at the right a clock: elapsed since it started, tabular, ticking locally ("12m", "1h 04m").
- Line 2, plain words, never jargon: what it is doing now, then where. Examples: "Reviewing · macbookpro, pool 1 · 1 helper"; "Queued"; "Watching CI on #6001, then revise · gives up in 60m"; "1 command running in the background"; "Finished 3h ago · 1 command ended"; "Its job failed: <command>". Use `refOf`/`statusOf` logic from Running.tsx as the base, rewritten as pure functions in agentRows.ts.
- A side quest (a run with `parent`) is its own row, indented one step under its parent, with "for #6001" in line 2.
- Sections, fixed order, a heading with a count each, no empty section: "Needs you" (the agent asked you something or its run failed: join each run with the Inbox's rules via the lists the Inbox already reads, by PR id / ticket id; plus a job with `error`; plus "silent for 20+ min" only if the data says so), "Working", "Queued", "Waiting" (state done but it holds watches or running background tasks), "Finished" (only ended background work left).
- Order inside a section: oldest first, so a new agent appears at the END of its section and nothing above moves.
- Sturdy: rows keyed by run key; use the Inbox's hold so the list does not reorder or drop rows while the pointer rests on it or a row has focus (a "N changes" pill lets them in, as the Inbox does); a run that disappears from the data stays in place, dimmed, saying "Finished just now", for 60s. No row height ever changes. The 10s refetch must not flicker anything (no skeleton after the first load).
- Clicking a row selects it (detail at the right); the row has no nested buttons.

### Right: the detail of the selected agent
Header: reference, title, state chip, elapsed; ONE primary button "Open the pull request" / "Open the ticket"; a "…" menu for the rest.
Then, in this order, each a small labelled block that is absent when it has nothing:
1. "Now": the same sentence as the row's line 2, in full (wrapping).
2. "Last steps": the last 5 entries of its activity, live (find the feed the work pages' Activity tab reads and reuse its query/renderer in a compact form; if that is too heavy, show the tail only and say so in your report).
3. "Left running": each background command as a terminal block (command, last lines, live, cpu/memory) with Stop (reuse `Terminal`/`TermBlock`/`StopBtn` from Running.tsx/Background.tsx: export what you need, do not copy).
4. "Watching": each watch as one line: what it checks, what happens then, when it gives up.
5. "Holds": machine, worktree (pool n), repo, branch, since when.
6. Helpers: "1 helper agent at work".
The detail has a fixed frame: header and block headings do not move when content refreshes; terminal blocks have a fixed height and scroll inside.

### Right, nothing selected: "Machines"
One card per machine: name (long names wrap to two lines, never overflow), up/down, "2 of 2 worktrees in use", "jobs run here" where true. Under it one line per worktree: `pool 1 · web` then "held by #6001" (clicking selects that agent) or "free · idle 1h". This replaces the old grid. Never blank: with no machine known, a card says so.

### Narrow (the pane narrower than the two columns need; see how Skills decides)
List only, the Machines block under the list; selecting an agent shows the detail in place of the list with a back arrow in its heading (`BackLead`).

### Empty and loading
- Loading: skeleton rows of the final height, and the pane's card frame.
- No agent: one centred card "No agent is working" + "All N worktrees are free" + a quiet action "See all work"; Machines still shown at the right.
- The read failed: a card saying so with "Try again".

### Keys and help
`j`/`k` walk rows, Enter selects, `o` opens the PR/ticket of the selected agent, Esc goes back / clears the selection, `/` focuses a filter (show the filter only when there are more than 8 rows; otherwise do not list `/`). The "?" lists exactly these. Focus by keyboard must never open a popover.

## Server (optional, additive only)
If cheap, add to each run in `/running`: `doing?: string` (what kind of work: review, revise, the ticket run's phase) and `costUsd?: number`. The page must work when they are absent (three machines deploy at different moments). Update dev/preview/mock.mjs `/running` with: these fields, one run that asked a question (matching an Inbox item), one job with `error`, one side quest with `parent`, one long machine name, so every state can be seen; keep `MOCK_RUNNING=none`.

## Prove it
- agentRows.test.ts: sections, order, the sentence for each state, a parent with its side quest, a vanished run kept 60s.
- Add `agents` variants to dev/preview/sweep.mjs screens if you need a selected one (e.g. `agents-open` with the selection in the URL). Sheets at 1920/1440/1100/820 dark and 1440/820 light: OPEN them and look.
- dev/preview/shift.mjs: select an agent, select another, clear: paste the last line at 1440 and 820. And 25s idle on the page with the refetch running: nothing moves.
- Keys with `SHOT_KEYS` (see shot.mjs header).
- Flag off: `/running` at 1440 identical to before (capture both and compare).
- `pnpm typecheck`, your tests, src/design/design.test.ts. No full suite.
Your ports: MOCK_PORT=4895, PREVIEW_PORT=5295, CDP_PORT=9395. Create your worktree: `cd /Users/youssef/personal/concierge && git worktree add -q ~/personal/concierge-wt/n7-agents -b n7-agents && ln -s /Users/youssef/personal/concierge/node_modules ~/personal/concierge-wt/n7-agents/node_modules`; when pushed, `rm` that symlink and `git worktree remove --force` it.
Do not touch src/next/shell/Status.tsx, Alerts.tsx, src/next/work/, src/next/shell/WorkList.tsx/workRows.ts or Settings (others are editing them).
Report under 300 words: what is built, each proof (sheet looked at / measured line), what is not done.
