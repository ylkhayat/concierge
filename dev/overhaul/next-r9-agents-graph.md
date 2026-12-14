# Agents: mission control as one connected graph

## What the owner said (verbatim, this is the bar)
"the agents tab was supposed to be a place where i can have a full overview on all running agents, see all side quests and all sessions and all worktrees and be able to control literally everything in one place, i was able to do this with the circuit component, you removed it. so maybe inside the agents overhaul this thing to give ultimate power in the most satisfying way, such as you follow easily everything you're running through this connected graph showing all different agents and we need to see worktrees to understand how many are running on each machine. this has to be the nicest ui and ux in the world, this page can be crowded but considerably, and don't go for the direction of the scrolling for content, always use the space to our best interest"
Earlier, of other screens: "we have to scroll and this is horrible. and so much text, it's not very intuitive"; "layout shifts, flickerings and unstable content, empty screens"; popovers on top of popovers are not wanted.

## Where things are
Repo /Users/youssef/personal/concierge, new design only (`localStorage design=next`), route `/running`. Read: dev/overhaul/next-r6-common.md (shared rules: kit components, ratchets, zero layout shift, own ports, how to publish; this job is large, take the time it needs), src/next/agents/ (the list + detail screen built yesterday: Agents.tsx, agentRows.ts + tests; KEEP its data hooks, sentences, detail blocks, vanished-run hold, keys plumbing; REPLACE its list-and-machines layout with the graph below), src/thread/Circuit.tsx (the component the owner loved: wires, dots, `Branches` fanning out to the right, worktree squares, pulsing live wires, finished ones dimming then leaving; take its language and motion), src/components/Running.tsx + Background.tsx (terminal tails, Stop), server/index.ts `app.get('/running'` and server/background.ts, server/pool.ts (`Slot`), server/watch.ts.
The old design's `/running` (flag off) must stay exactly as it is.

## The screen: one canvas that fills the pane, read left to right, never a page scroll
Machines and their worktrees → the agent in each worktree → everything that agent started. Wires connect them.

### Columns (positions computed by a pure layout function; nothing overlaps; everything fits the pane)
1. **Machines** (left): one block per machine: name (two lines max, never overflowing), up/down dot, "2 / 3" worktrees in use, "jobs run here" mark. Inside it, its worktrees as a column of slots, each a small square-ish chip: `pool 1` + repo short name; filled in the run tone when held, hollow when free, heat (opacity) by how recently it was used, as the Circuit's heatmap did. Worktrees the agent made itself (`adhoc`) are slots too, marked.
2. **Agents** (middle): one node per run, on the same row band as the worktree it holds, a wire from the slot to the node. A node is a compact card: state ring (pulsing while working), reference in mono, title (one line), a ticking clock, cost when known. Tone says the state: working (run), queued (dashed outline), waiting/watching (quiet), needs you (wait tone, with a small "asks you"/"failed" mark), finished (dim). Queued agents with no worktree sit in a "Queue" band under the machines' rows, wired from a small queue stub. A side quest (a run with `parent`) hangs off its parent agent as a child node of the same card form (smaller), wired from the parent, and ALSO wired to its own worktree slot.
3. **What it started** (right of each agent, fanning out like the Circuit's `Branches`): helper agents, background commands (terminal glyph; cpu/memory in its tooltip), jobs, watches (eye glyph; "then revise" as its label). One short label each, live ones pulse, a wire per child; children of children fan further right. Ended ones dim for 60s, then leave.
A live wire carries a slow moving pulse (stroke-dash animation; off under prefers-reduced-motion). A failed node and its wire are in the fail tone.

### Density, not scrolling
The layout function gets the pane's size and the node counts and picks a density so EVERYTHING fits: comfortable (cards with title), compact (one-line chips: ring + ref + clock), dots (ring + ref only; the rest in the hover card). Finished runs collapse first into one "+N finished" chip (click expands them into the inspector as a list). Free worktrees collapse into one "N free" chip per machine before live things shrink. The page and the canvas never get a scrollbar; only the inspector's terminal blocks scroll inside themselves.

### The inspector (docked right, fixed width ~380px, always present at 1100+)
Nothing selected: the overview: counts by state (Working 3, Needs you 3, Queued 1, Waiting 2, Finished 1) as rows that, on hover/click, light their nodes and dim the rest; and per machine "in use / total".
A node selected (click or Enter): what it is and EVERY control for it, as real buttons with confirmation by arming (the app's `useArm`/`StopBtn` pattern) for anything that stops work:
- an agent: now-sentence, last steps (live), its commands' tails, watches, what it holds; buttons: Open the pull request / ticket (primary), Stop the run, Resume in Terminal / copy the resume command, and whatever else the work pages' "…" menu offers for a run (find them in src/next/work/menu.ts and reuse; do not invent server actions).
- a command or job: its terminal tail (live), cpu/memory, since when; Stop.
- a watch: what it checks, what happens then, when it gives up, last output; Cancel the watch (only if a route exists: look for one in server/; if none, say so in the report, do not add a destructive route).
- a worktree: machine, path, branch/ref, since when, held by (click → that agent); no destructive action.
- a machine: up/down, worktrees in use, "Run jobs here" (the existing switch).
Hovering any node lights its whole lineage (its worktree, machine, parent, children and their wires) and dims the rest: this is how you "follow" something. Selecting pins that highlight.
Under 1100 the inspector is an overlay sheet from the right that opens on select (Esc/back closes); under 820 the machines column becomes a strip along the top (machine name + its slots in a row) and the graph is agents → children.

### Header
"Agents" at the shared heading position, the "?" help, a "…" menu (Jobs run on…). A filter field (`/`) that dims non-matching nodes instead of removing them (nothing moves).

### Keys
Arrows / h j k l move along the graph (left = parent/worktree, right = first child, up/down = siblings/next row); Enter selects; `o` opens the selected agent's PR/ticket; `x` arms Stop on the selection (second press confirms); Esc clears. Keyboard focus never opens a hover card that blocks keys. The "?" lists exactly these.

### Sturdy
Node order is stable (machine name, slot number, then start time), so a refetch never reshuffles; positions change only when the topology changes, and then nodes glide (transform transition ~200ms) and wires follow; a vanished run dims in place 60s. No skeleton after the first load. No flicker: measure with a MutationObserver over 15s idle that the canvas's DOM is not being rewritten (clock text changes only).

### Empty and failed
No agent: the machines and their free worktrees still draw (hollow slots), with one calm line in the agents column "Nothing is running" and a quiet action "See all work". Read failed: a card with "Try again".

## Data
`/running` today: `runs` (key, kind, id, label, state, since, machine, tasks, ended, watches, parent, role, helpers, doing, costUsd) and `slots` (machine, repo, slot, path, busy, who, ref, head, since, adhoc, run, pr, label). Add to each run, ADDITIVE only (three machines deploy at different moments; the page must work without it): `kids`: its live background tasks as `{ id, kind: 'shell'|'agent'|'detached', cmd, at, endedAt?, parent? }` (the same `live(key)` list the route already computes, without the `!t.parent` filter so nesting can be drawn). Extend dev/preview/mock.mjs `/running` so the preview shows: 3 machines (one long name, one down), 8+ worktrees, 9+ runs across all states, a side quest, an agent with 3 helpers one of which runs 2 commands, a job with error, a watch; and `MOCK_RUNNING=many` with ~25 runs and ~20 worktrees to prove the density rule; keep `MOCK_RUNNING=none`.

## Files
`src/next/agents/`: `graph.ts` (pure: nodes, edges, layout, density) + `graph.test.ts`; `Graph.tsx` (absolutely positioned HTML nodes over one SVG of wires); `Inspector.tsx`; Agents.tsx becomes the frame. agents.css for wire/pulse animations. Reuse, do not copy, from the files named above.

## Prove it (report each with what you saw or the measured line)
- graph.test.ts: stable order; every node inside the given size at each density; density chosen by count; edges for worktree→agent, agent→child, parent→side quest; a vanished run kept 60s.
- `dev/preview/sweep.mjs` (add `agents-many` and keep `agents`, `agents-open`): sheets at 1920/1440/1100/820 dark and 1440/820 light. OPEN them. Check: nothing overlaps, no scrollbars (`scrollHeight <= clientHeight` for the page and the canvas via SHOT_EVAL at 1440x900 and 820x900, both normal and `many`), wires meet their nodes.
- dev/preview/shift.mjs: select a node, another, clear; 25s idle with refetch: last lines at 1440 and 820.
- The MutationObserver idle check above (paste the count).
- Keys with `SHOT_KEYS="j;l;Enter;Escape"` etc.
- Stop on a command in the preview (mock route) shows the armed state then the toast.
- Flag off `/running` unchanged.
- `pnpm typecheck`, your tests, src/design/design.test.ts, server tests you touched. No full suite.
Ports: MOCK_PORT=4897, PREVIEW_PORT=5297, CDP_PORT=9397. Worktree: `cd /Users/youssef/personal/concierge && git worktree add -q ~/personal/concierge-wt/n9-agents -b n9-agents origin/main && ln -s /Users/youssef/personal/concierge/node_modules ~/personal/concierge-wt/n9-agents/node_modules`; when pushed, `rm` the symlink, remove the worktree and the branch.
Do not touch src/next/standup/ (another builder is in it), src/next/shell/Status.tsx, Alerts.tsx, src/next/work/ (read only).
Taste matters here more than anywhere: aligned wires with rounded elbows or soft curves, one accent, calm tones, generous but efficient spacing, text never clipped mid-word without an ellipsis, hover cards short. If something looks cheap in a screenshot, fix it before reporting.
Report under 350 words: what is built, each proof, every control and where it is, what is not done.
