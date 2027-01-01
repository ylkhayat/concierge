# Working on Concierge

## How work moves: drive to ready

This is the model for every flow that moves work (pull requests, stacks, tickets). New flows follow it; old ones move
toward it.

- **Each item drives itself to ready.** Concierge gives every item its next step the moment it is idle (a revise, a fix
  round, a retry), on the server, not behind a button. Ready means everything is done but the publish: fixes committed,
  replies drafted, nothing left to decide.
- **Nothing waits on anything else.** Items run side by side, up to the parallel limit. No stack-wide "wait until no
  agent works" gate: one running agent never holds the others back. In a stack each PR's agent commits on its PR's branch as
  GitHub has it, in its own worktree, and marks the fixes for Publish in the clone (`refs/concierge/fix/<head>`,
  `server/side.ts` fixRef); none needs the one below it first. No extra fix branches on GitHub.
- **Any machine, same result.** A run may run on any machine of the fleet; nothing may depend on which. What a run
  leaves in a machine's clone (its fix marks) is collected into the fix ledger when it ends, on that machine. Never pin work
  to a machine to make it work.
- **An account picked for a piece of work is that work's** (a ticket with its pull requests, or a plan; `server/ownPick.ts`): every
  run on it takes it, whoever starts the run, until it is reset to the app's choice. One that can't run when a run starts
  leaves that run to the app's choice and stays. Reading a pick writes nothing.
- **The router asks what the work needs.** One place decides where work goes (`server/machines.ts`): from the repository,
  the account and your settings, and whether it reads code. A ticket's and a pull request's run always does (`place`). A
  plan's step does when its feature says `code: true` (`server/features.ts`: the first reading, the challenge) or its
  planner asks for it (`@op {"op":"code"}`): it goes to a machine that has the code (`codeAt`, `server/codeRead.ts`), or says
  why none can. Every other turn works from what Concierge holds, on any machine. Open pull
  requests are laid beside the code. A copy that may be behind is never called current.
- **The clone is for reading, the worktree carries the change.** Concierge's own clones are always on the default branch
  as GitHub has it (`bringForward`, `server/codeRead.ts`): moved when GitHub says it moved, on a timer and before a read,
  whoever is at work; what is left in one against that is kept under `refs/concierge/kept/`. Every change is made in a
  worktree, which starts from its branch as GitHub has it at that moment (`concierge-wt`), is brought forward with its
  commits and open changes when the branch moves (`concierge-wt sync`), and hands its commits to Publish
  (`concierge-wt submit`: synced, then marked). Its own commits are those since where it was taken, never a guess.
- **All there is to worktrees is one module** (`server/worktree/`, its map at the top of `pool.ts`): take, sync, submit, land,
  restack, settle, clean up. Each submission is a mark of its own (`refs/concierge/submitted/<name>/<branch>`), never one
  over another. A sync writes down what was there before it starts, so `--undo` is exact and a stop loses nothing.
- **A conflict is looked for before it is met, and settled the cheapest way**: the whole stack is put together in memory with
  every waiting fix in place (`conflicts.ts rehearse`, about a second for 20 PRs), which names every conflict at the lowest
  PR where it starts; a PR says so before Publish. Settling goes: the same conflict settled before (the same files, each
  between the same three versions, and nothing else changed for it, `settled.ts`; never git's rerere, which goes by lines
  and answers for the wrong file), a
  lockfile made again, then an agent; those in different files at the same time (`resolve.ts solveAhead`), and the rebase
  goes past them.
- **A big stack is worked on by many machines**: its agent lists `helpers` (one PR each) in its closing block and ends its
  turn; each is a run of its own wherever there is room and the code, its fixes come back through the ledger, and the
  stack's agent is woken once with every report. The pool grows with the disk; what is heavy takes turns by the machine's
  memory (`concierge-wt run`, the same turns as the gate's typecheck).
- **A fix is a record Concierge owns** (`state.fixes`, `server/worktree/fixes.ts`): patch text, replicated with the state. The
  `refs/concierge/fix/<head>` ref an agent writes is only a drop box, emptied into the ledger when its run ends. Whether a
  fix is already in is decided by content, never by author, date or subject.
- **A drafted reply is a record too** (`state.replies`, `server/replies.ts`): agents list them in a `deck-replies` block;
  Concierge posts them itself after Publish lands, paced, with the GitHub marker on top. No agent is woken to post.
  A PR with pending fixes or drafts waits for Publish, whatever ran on it since.
- **Red CI is read check by check, and fixed into the ledger.** A head is red only when a check's latest run failed
  (cancelled runs replaced by newer ones never count; a repo's gate check, config ciGate, decides when it has one).
  Fix CI puts the fix in the ledger as a marked commit, never a push, so the PR is purple across every sync until
  Publish; a stack's reds go to its one pass in one message. The red it took is remembered by signature: the same red
  isn't offered again while its fix runs and shortly after; a re-run that fails again, a new head's red, or a fix that
  left nothing is red again. Order in the list: ledger (purple) > the agent needs you > red > the rest (flow.ts viewFlow).
- **The land passes PRs that wait on you.** A question or a red PR doesn't change while it waits: the land restacks it
  (`gh stack rebase`) and goes on to the ready PRs above. Only one working (or about to) stops it.
- **Publish wakes no agent.** It lands the ledger and Concierge posts the drafts itself; while they post, those PRs read
  as landing, never as still ready.
- **A side mission is watched, not waited on.** What an agent leaves running (an eval, a build) shows on Running with
  the worktree it holds; when a PR's run ended before its commands did, the agent is told once they end, to read the
  results and carry on. No agent sleeps or polls to wait.
- **What must finish first is a watch, never an ask.** An agent waiting on something (a CI run in progress, a deploy)
  ends its run with a deck-watch block: a check command and what it will do then. Concierge runs the check on a timer
  and wakes that agent when it holds or runs out of time (watch.ts); Running shows it. Only your own runs set one.
- **Next moves are composed from a fixed set of actions.** An agent ends with directions (outcomes you choose
  between), each a plan of steps marked must, should or could, each step one action: agent, job, watch, handover,
  publish, action, decide (server/moves.ts). The agent is free in how it combines them; Concierge checks each step
  against its action and runs it itself, so only agent work goes back to the agent, once, after the jobs and watches
  it waits on have ended. They live in one panel above the box, always there and changed in place by each answer (a step the agent drops is struck through, then gone; a running one it drops is cancelled), with a go's live state on its own rows; older messages keep what they offered, folded, with the way you went (src/components/Moves.tsx). A job or watch Concierge runs for an agent makes its PR working, not waiting on you, the box below is only for your words, and an older checklist is
  shown as one direction. A new action is added only when the existing ones can't express the need.
- **Side work is one kind: background work tied to its run.** A long command an agent needs (an eval, a full suite,
  anything needing this machine's network) is a job in that block (`run` + `then`): Concierge runs it in a pooled
  worktree leased to the job's process, lists it with the run's background work (stoppable, output live), says when it
  goes quiet, and wakes the agent with its exit code and output tail. Never asked of you, never waited on in a turn.
  What an agent detaches itself is watched the same way, and its end wakes the run, a PR's, a ticket's or a stack's.
- **One pass, then one Publish.** A stack has one engine, its pass (Drive starts it, never per-PR runs). A PR's color
  comes from records only: orange only for a decision with options, purple for pending fixes or drafts, green when
  nothing is left. A pass isn't finished while a waiting comment has neither a draft reply nor a skip: it is asked again
  for those, never you. Pushing and posting are Smart publish's alone, never an agent's step. The same click migrates
  what older rounds left (cut patches rebuilt, unposted drafts re-listed).
- **Publish lands only pending fixes and never moves the base** (`landStack`): it applies each PR's fixes, restacks what is
  above them, and pushes once. Bringing a stack up to date with develop is a separate action.
- **Smart publish lands fast, and only a conflict waits on an agent** (server/worktree/land.ts, actions.ts landStack): each PR's fixes
  go on in git's object store (a scratch index), no checkout, in seconds, each branch pushed under a lease on the sha it was
  built from. A fix that doesn't apply is left out and goes back to its PR's agent. What sits above a PR that changed is then
  restacked by `gh stack rebase` (server/worktree/restack.ts), the agent resolving a conflict: one button, no separate rebase to find.
- **Stacks are GitHub's.** The stack a PR is in is read from its `stack` object and the Stacks API; linking is the Stacks API
  (`link-stack`); landing is `merge-stack` (merge-async: GitHub lands everything open below with it and retargets the PR
  above; the uuid is kept in state so a restart polls the same merge). The cascade is `gh stack rebase` in a scratch clone of
  Concierge's own (never your checkout's branches), a conflict (exit 3) goes to the agent with the files and the worktree,
  then `gh stack rebase --continue`. **Never `gh stack push` or `gh stack sync`**: they force-push every branch of the stack
  from wherever they run, over someone else's push to a middle branch. Concierge pushes each branch itself under
  `--force-with-lease=<branch>:<sha it last saw>`; a rejected lease stops all of it and names the PR (a test reads the source for it).
- **Agents take worktrees from the pool** (`concierge-wt <ref>`, server/worktree/pool.ts), never `git worktree add`: a reused one, the
  free one closest to the ref, leased to the run until its processes end. Disk stays bounded and packages install once.
- **Agents work in Concierge's own clones** (DECK_CLONES, a Docker volume) and their worktrees beside them (WT_DIR), never
  through the macOS bind mount: a worktree there took minutes. The person's own clones stay theirs.
- **One state per PR.** The stack's agent says how each PR stands (`PR #N: marked <sha>`, `checked`, `needs you: …`); that
  goes into the PR's own state (`byStack`) and its history, and the stack's view is its PRs combined. No second state. Work on a PR alone counts the same way: whichever came
  last wins (its own run since, or a push or land that moved its head, makes the stack's word history: `stackWordHolds`).
- **Concierge holds the contract; skills hold the method.** As for every feature (`method.ts`, Settings → Skills), a
  stack's run follows a skill (`drive-stack`), pasted into its prompt. Concierge's prompt keeps only facts and its
  contract (`stackContract` in `stackSkill.ts`: how fixes are marked for Publish, replies drafted, each PR's state line,
  how the run ends). New strategy goes in the skill source, never in Concierge's prompt text.
- **One driver per stack.** While the stack's agent runs, it alone works that stack: per-PR revise runs wait for it, and
  what the person says on any PR of the stack is sent to that agent (or held for it while it is queued).
- **A stack is pushed together, never alone.** No agent pushes a stack's branches (the push gate refuses it for stacked
  PRs and stack runs). Publish's land takes every PR's marked fixes, pushes them, restacks what sits above with gh stack, all under leases,
  up to the highest PR that is ready or behind the one below it (`behindBase`). Agents never rebase, restack or
  force-push. Always a rebase, never a merge commit (reviewed PRs too); the person is never asked how a branch
  moves (`gitAsk` hides such steps in a stack). Old `concierge/fix/*` branches on GitHub from before still land if any remain. Typechecks cover only what
  a change touches (`nx affected` from the branch's GitHub head, one Nx cache for every worktree), never the whole repo. The automatic align leaves driven stacks alone. Updates wait for a running land (`tools` in `/api/load`).
- **It stops only for a person.** A decision only you can make, comments it found nothing to do about, or a cap on
  automatic runs. Once you answer, it carries on by itself; your answer resets the cap.
- **An item that finishes after you clicked still gets its turn.** Driving is state on the server, read on every tick,
  not a one-off fan-out from the page.
- **Publishing is yours to tick.** Ready items publish (land the fixes, post the replies) when you press Publish, or by
  themselves once every driven item is ready if "publish when ready" is ticked; with "ask reviewers again" ticked, who
  hasn't approved is asked to review once the fixes land. New comments bring an item back into the drive. All
  finished, the drive only watches (no spinner) until a new comment arrives.
- **One clear next action, and an honest count.** The page shows the one thing to do next, not a row of steps (no
  separate Revise / Fix / Land). The count covers only the items being driven that still have a way to go: finished or
  approved items with nothing left drop out, so the number moves.

**The pipeline decides, nothing else.** `server/pipeline.ts` `planStack` takes each PR's state (its step, its lock, fixes
on its side branch) and returns what may start now: PR steps side by side, and at most one land, from the bottom to the
highest PR with something to carry, only while every PR up to there is idle and settled. The tick (on every change, within a second), Publish, the align
and the page all read that plan; add a rule there (with its test), never a check beside it. The page draws it as a
circuit (`src/thread/Circuit.tsx`).

Where it lives: `driveTick`, `publishStack` and `/stacks/drive-prs`, `/stacks/publish`, `/stacks/auto-publish` in
`server/app/` (the parts of the server; `server/index.ts` puts them together); the step for one item in `driveStepOf` (`server/side.ts`); the stack page in
`src/thread/StackPage.tsx`. Tickets (Ship runs) are next to move onto it.

## Layout is verified by a command, not by looking

- **`pnpm verify` before every push** (`pnpm check`, then `pnpm verify:ui`). `pnpm verify:ui [groups or screens]`
  starts the preview itself and asserts, on every screen of `dev/preview/screens.mjs` at five widths (1920, 1440, 1100,
  820, and a very wide 2560): no page error, nothing wider than its window, nothing moving while it loads, the chat box
  at one place in each of the shell's two patterns (under the pane beside a list, in the middle of a page with none),
  no pane or card lying on a part of another, no words cut with no ellipsis, and the four rules of the sweep below.
  A named capture gets a line in `screens.mjs`.
- **States and sizes are generated, not listed**: `pnpm verify:sweep` (in `pnpm verify`) shows every state of the
  app, the cross product of its own registries (`dev/preview/matrix.mjs`: places, panes, where a pane was opened from,
  the lane, focus, the agents panel, Basic and Advanced, dark and light), at window sizes drawn by fast-check from 360
  to 3840 wide, 600 to 1600 high and zoom 0.8 to 1.25, and asserts the same rules plus four: no band of nothing
  between two panes (`gap`), no control under something else (`cover`), running text on its measure (`measure`), the
  last content of a region reachable and clear of the chat box (`dock`). The rules are one module,
  `src/design/audit/predicates.ts`. A fault prints the command that shows it again
  (`pnpm verify:sweep <state> <WxH@zoom> <level> <theme>`). Only the kept cases
  (`sweep-cases.mjs`) fail a run (FAIL); what a drawn size shows is printed (FOUND) and fails nothing: it is work for
  later, never a reason to hold a push. Once fixed, its command is kept there. A new registry value
  is covered the day it is written; a new parameter of a page gets an axis in `matrix.mjs`.
- **What already fails is written down and only gets better**: `dev/preview/invariants.json` for the screens,
  `src/design/layout.test.ts` and `design.test.ts` for the code (counts with a cap). A fix lowers the cap or removes
  the line (`INV_UPDATE=1 pnpm verify:ui`); never raise a cap or add a line to make a change pass. Fix what the
  message names.
- **A layer, a position and a cap are the kit's to write**: outside `src/design` and `src/next/kit`, lint refuses a
  layer by number (`z-10`, `z-index: 3`), a box taken out of the flow (`absolute`, `fixed`) and a cap by number
  (`max-w-md`, `max-width: 640px`). Use a grid area of the page's pattern, a layer part of the kit, a named width.
- **A lint error is fixed as its message says, never suppressed**: `pnpm lint [files]` (in `pnpm check`) names the
  line and the repair. No `eslint-disable` or `stylelint-disable` (they do nothing), no new entry or higher count in
  `eslint-suppressions.json` / `stylelint-suppressions.json` (what was there before the rules); after fixing an old
  one, `pnpm lint --prune` lowers its count.
- **A component fits where it is put**: it measures its own box (`@mid:` `@wide:` `@ultra:`, never the window), takes
  every size from `src/design/tokens.css`, sets no outer margin or position of its own, and keeps its place while it
  loads. The shell places what is global (the rail, the list, the chat box); a page never does, and no script measures
  where things are.

## One answer, one poster, once

**The closing block is the whole answer.** An agent ends with one `deck-next` block: its directions, where the run ends
(`state`), each PR's result, drafted replies, watches, handovers, decisions, ticket outcomes. Concierge acts on those
fields, never on how the prose is worded (`server/next.ts` `expandResult`). A new fact an agent must report is a field
of that block, not a new line to parse.

**The environment feeds, the agent reasons, the actions follow.** What a page offers is never a stored answer: it is
read each time from the facts (`server/facts.ts`: each PR's head, base, conflict, CI, review, held fixes; each ticket's
state) and the agent's last block, by one pure function (`server/offer.ts` `offerOf`, shapes in `server/contract.ts`).
Concierge's own directions come first, by rule and for free (a conflict offers the rebase, red CI the fix, held fixes
Publish, an approved ADR the build, a failure with a remedy its remedy). Each step the agent offered is checked as
things are: it stays, waits on a step before it, is replaced by what gets past its block, or is listed as no longer
applying, with why. A new fact an offer depends on goes in `sigOf`; a new action says when it applies in `fitOf`.

**A go names the card it was pressed on.** The card's `turn` is its epoch: it changes when a fact changes, when the
agent answers again, and when the directions do. A go for another epoch is refused with the offer as it is now; nothing
the page sends is run as it came. A new go, a stop or a new answer ends what the one before it still had running.

**When the world changes, the plan does.** A change a rule covers needs no run. One that needs thought (new comments,
a head someone else moved, a plan whose steps all stopped applying) is told to the agent if it is working, else runs
it again after a quiet spell with what changed, within a day's spend per piece of work (`server/replan.ts`); past it,
the card offers the re-plan as a button.

**One piece of work, one driver.** A ticket and its pull requests are one Work with one agent that owns what is next
(`driverFor` in `server/app/drivers.ts`, `driverOf` in `server/work.ts`): both pages show its offer and its one sentence of
who has the move (`server/now.ts`), and send Go and words to it. No second session starts on a branch that has a live
one; the live one is told.

**Nothing is retried as something else.** A failure is read into a kind once (`server/errors.ts`: conflict,
permission, hook, refused push, session gone, quota, network), and each kind has its remedy. Pushing is always
Concierge's, from any run; what a restart cut is said and run again once; a result for an agent waits in the outbox
until a session takes it.

**Someone else's skill is used as it is.** Only a skill of yours (a source you can push to, your own `~/.claude`, or one
made in your organization) is analysed, scored or given a change, by a model or by the checks (`yours` in
`server/skillHealthStore.ts`, `isYours` in `server/skills.ts`). What is looked for in another's is only what it would break
here as it comes in, so it can be held. A new step that judges a skill asks that first (`server/skillOthers.test.ts`).

**Only Concierge posts.** Comments and replies on a pull request go out from the reply ledger (`server/replies.ts`),
once: a posted reply is never drafted again, each post is saved as it lands, and what is already on the PR is not sent.
An agent's `gh` refuses them (`server/gate.ts` `GH_GATE`).

**An act that leaves the machine is done once.** A run started on a ticket, a ticket made, reviewers asked again: each
has a key in the effects ledger (`server/effects.ts`, `once` in `server/app/alertsFeed.ts`), written before the act.

**Concierge checks itself.** `server/audit.ts` names what must never be true (a step running with nothing behind it, a
watch for a stopped run, a thread answered twice) and puts right what has one safe answer. A new kind of stuck or
orphaned state is a rule there, with its test.

**A wait names all its endings.** A condition Concierge waits on (CI on a PR, a merge) is read from the PR's facts and
ends one of three ways: it holds, it fails, or it can't happen as things are, with the reason and the action that gets
past it (`server/conds.ts`). Nothing waits on a thing that will never come; a new condition comes with its endings.

**Every click answers at once.** A write goes through `useAct` (`src/act.ts`) and shows on its own control (`Btn`,
`src/design/Btn.tsx`): pending, done, or failed with the reason beside it. Toasts are for errors and for what happened
elsewhere. What loads has its height (`Skeleton`); a slot of the page never appears, vanishes or changes place with
its content. `src/design/design.test.ts` counts what still goes around this, and each count only goes down.

**A number is a signal, and the server says it.** Every count and cue about the work (waiting on you, needs you, agents
running, held, alerts, shipped today, what is likely next) has one name, one meaning and one owner: named in
`shared/signals.ts`, worked out from the records by one pure function (`server/signals.ts`, per repository, per list, per
stack and in total), and pushed on the event stream when it changes. A page picks a scope and draws it (`Count`,
`useSignal`); it never counts again. What the signals count is what the page lists, by the same file (`shared/inbox.ts` for
the work, `shared/agents.ts` for the agents): a stack is one thing, and what a run started to help it is not one more
agent. Two numbers that differ have two words: `waiting-on-you` is the sum of Ready to publish, Needs you and Failing (the
rail, the tab's title, the Inbox), "needs you" is that one heading, and an agent that can't go on is "stuck". A new cue is a
line in `SIGNALS` and its rule in `signalsOf`, with its test; a sum is also a line in `SUMS`. The rule `signal` of `pnpm
verify` fails when one name shows two numbers on a screen, when a sum is less than its parts, and when a heading a signal
counts has a number of its own; `design.test.ts` caps the numbers still worked out in a component, and every place has a
screen with nothing in it (`?mock=empty`).

## The Board is the one place to understand

- **One surface.** What a piece of work is, why, and how it works are read on the Board. There is no separate Explain, Intent or Understanding page: their cards are the Board's map (Problem, Solution, Outcome), and the Board writes the map itself when it is opened and nothing is written.
- **The agent drives.** A question asked on the Board is answered as a tour: the agent's cursor goes from the big picture to the exact spot, in at most four steps. A box title that is too long is cut, never a reason to drop the note that lets the agent tour and draw.
- **Visuals.** When a picture explains better than words, the agent allocates a spot with a `visual` op and either writes the HTML itself (a ```visual block) or leaves a brief for the maker, a cheaper model that draws while the guide goes on. A visual is untrusted: it runs in a sandboxed frame with no network, served with its own CSP, coloured only by the theme's tokens. Never loosen that to make a picture work.
- **Pages.** The Board does not show everything at once. Its pages, in order: the map, Domain (the work in the words of the business: what is to be decided first, then areas, rules, journey, words), then each picture, alone and large. Pages slide (← →, a swipe, the control in the head); nothing pans or zooms, and every page fits its window. The tour's player picks the page a step needs: a step on a picture or a Domain card turns to its page, a step on a map node turns back. A page that costs money to write (Domain) is written by itself only when it was asked for, by name or as the page your role opens on (Product and Design land on Domain), never by passing through it; a write that failed says why and waits for you. New kinds of content become new kinds of page, never more boxes squeezed into the map, nor a tab beside the Board.
- **A review is posted from the Board.** Each finding is a card at the box it is about, and all of them are a list under the map, the gravest first. The list and the map share the height; how many go out is a signal (`findings-to-post`).
- **Simplified Technical English.** Board text follows ASD-STE100: one fact per sentence, at most 20 words, active voice, present tense, the same word for the same thing.
- **Proof, not claims.** A step of the Understanding may carry what was run and whether it passed; the Board shows it as a mark on the step. A step with no proof is not shown as proved.
- **Old content stays.** The agent adds beside what is there and moves the view; it does not clear the board to answer.
