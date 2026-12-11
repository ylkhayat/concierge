# Launcher lane notes

Landed: stage timings per start (/api/debug/starts, bench in dev/overhaul/bench); a start no longer waits for sorting or planning
(reply routing beside the start, ticket run told its plan when it comes); one gateway for small model calls (cache by content for
ten minutes, shared in-flight calls, result at the result event, process started ahead for a kind asked twice); placement on
change (worker 409 carries code 'busy' and its status; old workers send no code and are read by their sentence as before; the
control plane looks at a machine when its run ends and pumps when room grows); retry wait grows with jitter (outcome.ts retryDelay).

Not built, designs:
5. Worktree prepared by the server: before spawning, run the same steps concierge-wt does (lock, fetch, worktree add, install only if lockfile changed),
   inside the start's "prompt" stage in parallel with building the prompt; tell the agent the worktree is ready; keep concierge-wt idempotent so old prompts work.
6. Typed outcomes: take kind from the result event's subtype/is_error, exit code and signal, and worker codes (done for busy/lost: whyEnded's third argument).
   Remaining: the CLI result event's api_error_status, and move each regex (outcome.ts, errors.ts, usage.ts, claudeLogin.ts) behind a last-fallback with one test each.
7. One finish(run, outcome) and startTask(kind): the two end trees in runner.ts (start and startExec) differ only in the record they write; extract the shared
   decision (why -> requeue/continue/shut-out/fail) as a pure function returning an action, test it, then apply. Add --max-budget-usd to continued and resumed runs.
8. Re-attach: worker keeps a run for a grace period (60 s) after its stream drops, keyed by run id; GET /run/:id/attach replays from an offset. An old worker has no
   such route (404): the holder falls back to killing as now.
