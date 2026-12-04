# Working on Concierge

## How work moves: drive to ready

This is the model for every flow that moves work (pull requests, stacks, tickets). New flows follow it; old ones move
toward it.

- **Each item drives itself to ready.** Concierge gives every item its next step the moment it is idle (a revise, a fix
  round, a retry), on the server, not behind a button. Ready means everything is done but the publish: fixes committed,
  replies drafted, nothing left to decide.
- **Nothing waits on anything else.** Items run side by side, up to the parallel limit. No stack-wide "wait until no
  agent works" gate: one running agent never holds the others back. In a stack each PR's agent commits to its PR's own
  branch and pushes with a plain push (only adds commits; `server/side.ts` stackNote), so none needs the one below it
  first. No extra fix branches: the user wants the PR branches themselves. Unpushed commits are always named as a "Push"
  next step, never left silent.
- **One rewriter per stack.** Agents never rebase, restack or force-push. Publish's land restacks bottom-first in one
  atomic push, up to the highest PR that is ready or behind the one below it (`behindBase`). Old `concierge/fix/*`
  branches from before still land if any remain. The automatic align leaves driven stacks alone. Updates wait for a running land (`tools` in `/api/load`).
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
`server/index.ts`; the step for one item in `driveStepOf` (`server/side.ts`); the stack page in
`src/thread/StackPage.tsx`. Tickets (Ship runs) are next to move onto it.
