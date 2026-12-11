# The overhaul: what changed (2026-12-11)

Nine agents in three waves pushed to main from `73970db` to `79db6c2`. Each lane's notes are beside this file.
Main is green: typecheck clean, 839 tests pass, 1 skipped (706 before).

## What landed

| Lane | Landed |
|---|---|
| Launcher | Every start is timed stage by stage (`/api/debug/starts`). A start no longer waits for a sorting or planning model call. One gateway for small model calls (ten-minute cache, shared in-flight calls, a process started ahead). A full machine answers with a code and the run is placed elsewhere at once. Retry waits grow with jitter (5 s, 15 s, 45 s) instead of a fixed 60 s. |
| Storage | A schema number and ordered migrations, each after a copy. Saves write what writers named. A cache table (only `ticketRefs` moved) and an events table. An integrity check at open, falling back to the newest sound daily copy. |
| Signals | Five tile states, with failure and cost on the tile. One structured card whoever wrote it. Remarks kept on the server by line id. The 5 s poll is gone. Four feedback prototypes in the gallery (`dev/overhaul/signals.md`). |
| Client | Live state moved out of `App` into the query cache and is read through selectors. A bench of what the page draws. |
| Design kit | Button, Badge, Dialog, Tip, Menu, Confirm, Spinner, Meter, Empty, a hover-or-focus reveal; a gallery; contrast tests; three new ratchets. |
| API | Four route areas moved out of `server/index.ts`. 13 write routes check their body with valibot. `every()` has jitter. |
| Fleet | The lease term travels on replication and run calls; a stale holder gets 412. `bin/update --rollback` and `--resume`. Join asks survive a restart. An empty HOME for untrusted runs, off by default (`CONCIERGE_UNTRUSTED_HOME=1`). |
| Sweep | Six of the critic's top ten. About 300 hand-styled buttons moved to Button, 99 spinners to Spinner, three meters to one. |
| Review and fixes | A card no longer stops the Review view when an older machine answers. Duplicate palette key. An avatar with no address. crit turned off stays off (`79db6c2`). |

## Numbers

| Measure | Before | After |
|---|---|---|
| Tests | 706 | 839 |
| `server/index.ts` lines | 5,232 | 4,831 |
| Routes inline in `index.ts` | 170 | 135 |
| Write routes with a checked body | 0 | 13 |
| Hand-styled buttons | 474 | 171 |
| Spinning `LoaderCircle` | 104 | 3 |
| A save with nothing named (synthetic 82 MB state) | 47.6 ms, 62 MB read | 15.8 ms, 12 MB read |
| A save with names | not possible | 0.1 ms, 16 KB |
| First word of a review, a change reply, a planned ticket run (stand-in CLI) | waited for a small model call (about 1.9 s in the bench; a plan up to 60 s) | about 95 ms |
| First load (entry, runtime, query, CSS) | 470.3 kB | 481.0 kB |

The start figures use a stand-in CLI on one idle Mac. The "before" for starts is inferred from the old code, not run.
The client bench has no "before": it did not count on the old code.

## Designed, not built

- Launcher: the server preparing the worktree, typed outcomes from the CLI's result, one `finish()`, re-attach to a run.
- Storage: a `runs` table; more caches out of replicated state.
- Client: list virtualisation, bundle chunks, the remaining polls.
- Signals: learning what the reader knows, corrections as repository knowledge, a guided diff walk.
- API: the stacks, ship and PR routes (about 900 lines of helpers must move first), the other 75 write routes, route renames, a typed `api()`, the Storybook frame without `allow-same-origin`.
- Fleet: standby-only replication, secrets no longer copied, a key per machine, handover without a restart, the supervisor in TypeScript. Each has an ordered rollout in `fleet.md`.
- Design: Select, five `div role="dialog"`, 171 hand buttons, `title=` to Tip, `useArm` to Confirm.

## Open risks

1. `openDb` treats any failure to open `state.db`, a long lock included, as damage: it sets the file aside and restores the daily copy. The new check at every start adds one more way in.
2. A process started ahead for small model calls waits on stdin. That it makes no model call while idle is not checked.
3. A short reply opening with a word like merge, push or revert starts on the edit lane at once. If the sorter then disagrees, the run is stopped and restarted, and a half-done edit can remain.
4. A card an older machine is writing shows as not busy on a newer one.
5. While a machine is pinned after a rollback, Update now does nothing and says so only in the log.
6. Two events in the same millisecond with the same keys: the second is dropped from the events table.
7. Most writers still save without names, so the saving gain is mostly the quiet pass.

## Not verified

- The real 87 MB `state.db` opening with the new code (check, migrations, cache move, events read). Each step copies first.
- A mixed fleet, a real handover, a real rollback. Judged from code and unit tests only.
- Explain, Onboarding, the Tour, Skills and most Settings tabs with real data: the mock has none.
- That the real model fills the new card fields.
