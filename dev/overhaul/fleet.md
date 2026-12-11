# Fleet lane, second wave

Rule for everything below: three machines update from main at different times, with no rollback of the others. Every
change is first one that accepts both, later one that sends the new. Nothing here could be tried on the real fleet.

## Landed

| Commit | What | Skew |
|---|---|---|
| bf634a8 (app) | The lease's term travels (server/worker.ts, replica.ts, fleet.ts type). Every `call()` and `remoteAgent` start carry `x-fleet-term` (the highest term the sender knows, `fleet.term()`). A machine that knows a higher term refuses `POST /run` and `POST /x/replica*` with **412** `{code: 'stale-term', term}`. A replica answer carries the holder's `term`; a follower whose own term is higher does not apply it. | No header (old sender, or the fleet module before b541416): taken as today. Old receiver: ignores the header and the extra `term` field. Not refused for a stale term: `/status`, `/logs`, stdin, kill, busy, every other `/x/*`. 412 is not 409 on purpose: an old holder reads 409 as "no room". |
| b541416 (fleet repo) | `fleet.ts` answers `term()`: the highest term in any heartbeat it has read (its own and every other's, fresh or not: a term only rises). | Until it is pulled, `fleet.term` is undefined: no header sent, nothing refused. |
| 8c893da (app) + c93348d (fleet README) | `bin/update` tags the image the container *runs* as `concierge:previous` before it builds (`bin/image keep`). `bin/update --rollback` retags (the bad one stays as `concierge:rolled-back`), recreates the container with `--no-build`, and writes the pin `update-pinned.<machine>` in the state folder. While it exists every `bin/update` (cron, the button, the standby's own runs, `--force`) exits at once. `--resume` removes it and forgets `deployed.<machine>`, so the next update builds. | Per machine, nothing on the wire. On a machine with `DECK_RESTART=no` that does not run the app, only the tags change. The running image, not `concierge:local`, is kept: a build waiting for a quiet moment has already replaced local, and a second update must not make the unswapped build "previous". |
| 768649a (app) | Join asks are kept in `joins.json` beside the state (mode 0600, this machine's own: not in any replicated root), written on every change, read at start. No key in it. Old, damaged or odd entries are dropped; waiting ones raise their alert again 20 s after start if this machine runs Concierge. | A file only this process reads. |
| 341ab07 (app) | Untrusted runs: `CONCIERGE_UNTRUSTED_HOME=1` gives each run an empty `HOME` (and XDG folders) under `untrusted-home/` in the state folder. **Off by default.** See below. | Nothing on the wire. |
| the `every()` commit | The three replication timers run from `every()` (api lane's note). | None. |

Tests added: `server/term.test.ts` (7: stale holder refused for run and replication calls, old sender accepted, old receiver
ignoring the header, status/other extras not refused, junk header counts as none, a stale source's answer not applied),
`server/joinKeep.test.ts` (2), four in `server/untrusted.test.ts`, and `bin/image_test.py` (5, against a stand-in docker:
`python3 bin/image_test.py`). Suite 820 -> 839 green (other lanes added tests too).

Not mine, but seen: `python3 fleet/bin/standby_test.py` has one failure that is there before and after my changes
(`test_handed_over_once_the_other_has_every_change_and_file`: 46 of 47 pass).

### What a stale-term refusal looks like, and what to watch for

A follower can be refused for a few seconds after a takeover: it asks the new holder with the old term until its fleet module
re-reads the heartbeats (5 s) and the new holder's beat has arrived (10 s). It retries every 2 s; nothing is applied
meanwhile. The refusal logs as `replica: ... behind: this machine knows term N`. A run refused this way ends as "lost the
connection" and is placed again (the runner's three-tries rule). If this shows up in the log for longer than half a minute,
read the heartbeats (`hosts/*.json`) of both machines before anything else.

## Re-attach: designed, not built (launcher.md items 5-8, item 8 refined)

Why not built. The design in launcher.md is the right shape but is missing three things, and the first one is dangerous:

1. **Two agents on one session.** The worker kills the agent when the stream drops *because* the new holder starts a
   continuation of the same Claude session right away. A worker that keeps the agent 60 s after the drop would have two
   agents writing one session. So keeping must be opt-in per run, and the holder must either attach or kill-and-confirm
   before it continues.
2. **The consumer is in runner.ts** (not this lane): it must remember where a run lives, and replay safely.
3. **Replay into a fresh parser.** After a restart the runner has lost the in-memory state of the stream (partial text,
   token counts, the session id seen so far). Attaching from the last byte would give it the middle of a stream. Attaching
   from 0 would feed it events it already acted on. Which one is safe depends on whether the runner's event handling is
   idempotent per event: only its owner knows.

Ordered rollout (each step safe with the others on the old version):

1. *Worker, accepts only* (worker.ts): `POST /run` body may carry `keep: true` (an old worker ignores it: kills on drop as
   today). With `keep`, when the stream closes the worker does not kill; it keeps the child for 60 s (`DECK_ATTACH_MS`), buffering output
   in a ring of 16 MB with a running byte offset; frames get a `q` field (the offset after the frame; old holders ignore
   unknown keys). It adds `GET /run/:id/attach?from=<offset>`: replays from the offset (or `{code:'gone', oldest}` 410 if the
   ring moved past it) and then streams live, same frames. A second attach replaces the first (one reader). After 60 s with
   no attach it kills as today. `kill` and `stdin` keep working by id. Nothing sends `keep` yet, so nothing changes.
   Attach and `POST /run` are in `needsTerm`: a stale holder cannot attach. Tests: keep=false killed on drop (as now);
   keep=true survives a drop, attach from 0 and from the middle, 410 past the ring, killed after the grace, one reader,
   attach from a stale term refused.
2. *Holder, sends nothing new* (worker.ts `remoteAgent`): `attach(base, token, id, from)` returning the same shaped process as
   `remoteAgent`; a 404 (old worker, or the run is gone) is `finish(null, null, 'gone')`, so the caller falls back to
   today's path (continue the session as a new run).
3. *Runner (handoff to its owner)*: write `{machine, remoteId, offset}` into the run's record as frames arrive (batched,
   every second); send `keep: true` only for a machine that reported `takes` including `'attach'` in `/status` (add the word in
   step 1, so a new holder never asks an old worker for it); at start, for each run recorded as running remotely, try step 2;
   attach -> go on; any failure -> `kill` (confirmed by 200 or 404) and then the usual continue. The replay question (3 above)
   is decided here: the safe default is attach from the recorded offset and treat what comes as a continuation, losing at most
   the last second of events, which the continued session repeats.
4. Real machines: restart the holder during a long run on a worker; update the worker during a run (its own restart kills
   the child: no gain, same as now); a holder handover with a run on the standby.

## Untrusted runs: a home of its own

Built, off by default, because the sign-in has to keep working and nothing here can be tried on a real review.

What it does: `untrustedEnv(base, key)` with `CONCIERGE_UNTRUSTED_HOME=1` returns an env whose `HOME` is a new mode-0700 folder
`untrusted-home/<key>-<random>` holding only empty `.config`, `.cache`, `.local/share`, `.local/state`, with the four XDG
variables pointing into it. gh, git, ssh, npm and the shell then find no `~/.config/gh`, `~/.ssh`, `~/.gitconfig`, `~/.netrc`:
the deny patterns in `UNTRUSTED_ARGS` become a second layer, not the only one. It only applies when the run is signed in
without HOME (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `COPILOT_HOME` or `CLAUDE_CODE_OAUTH_TOKEN` is in the env: Docker installs
set the first two, absolute paths that stay); on a native install the sign-in is `~/.claude`, so HOME is left alone.
It never deletes: the folders are tiny and stay (`untrusted-home/` can be emptied by hand when no run is going).

Shown by test: `git`, `gh` and `claude --version` start under it (skipped where not installed; here all three ran), node sees the new
home and no `~/.config/gh`, `~/.ssh`, `~/.gitconfig`; the secret filter is unchanged. Not shown: a real review run to the end
(a paid model call, not allowed here).

To turn on (one machine first): set `CONCIERGE_UNTRUSTED_HOME=1` in `.env`, restart, run one review of someone else's PR and check
that crit starts, `gh pr view` and the posted review work, and the run's skill finds what it reads (anything the review skill
reads from `~/...` or `~/.local/state/concierge/...` will now be missing: that is the point, but the skill may need it passed
by path). Then default it on where `CLAUDE_CONFIG_DIR` is set. Callers (`runner.ts:1150`, `machines.ts:276`) do not pass the run's
key yet, so folders are named `run-<random>`: a two-line change for their owners, none needed to work.

## Not built: ordered rollouts for the owner to approve one at a time

Each step is a commit; "accepts/sends" says what the commit does on the wire; "try" says what only real machines can show.

### 1. Standby-only replication

Today every machine that is not the holder pulls the state every 2 s and the files every 20 s (`replica.ts` `pullState`, `pullFiles`),
the workers too. A worker needs the state only to take over when the primary and the standby are both gone (succession,
bin/standby), and then a slightly old state is acceptable (the holder's term and the fence stop a stale one from writing
beyond what it knows).

1. *Observe* (accepts/sends nothing new): the holder counts, per caller, calls to `/x/replica*` (the caller names itself with
   `x-fleet-machine`, sent by every `call()`; absent from old callers: counted as "unknown"); `replica-status` shows it.
   Test: counts per name, unknown for none. Try: read it on the real fleet for a day: who really pulls how often.
2. *Cadence by role* (accepts both): a machine whose `DECK_ROLE` is `worker` pulls the state every 30 s and files every 120 s
   instead of 2 s / 20 s (`DECK_REPLICA_WORKER_MS`; setting it to 0 means as before). The holder serves any cadence: an old worker
   still pulls at 2 s and nothing breaks. Test: `pullState`'s period by role; a worker that becomes holder (succession) first pulls once
   at full speed (its term is taken with the pull; the fence refuses it otherwise). Try: a drill where primary and standby are
   switched off and a worker takes over: how stale is its state, does `wouldEmpty` or the epoch check trip.
3. *Stop for workers* only if step 1's numbers say workers have no use for it. It is the same switch at an interval of "never"
   plus one pull at takeover. Do not do it before the drill in 2 has been done on all three machines.

### 2. Stopping the replication of secrets

`secrets.json`, the `secrets/` and `azure/` folders and the whole config root travel to every machine (`ROOTS` config `walk: ['']`,
`replica.ts`; `privateOf` gives them 0600), because any machine may become the holder. Stopping it means each machine must have its
own, so the first step is not a code change but knowing what each has.

1. *Show* (accepts both): `replica-status` (and Settings, via the UI lane) lists, per machine, the *names* of the secrets it has
   and a short hash of each value (never the value). Test: names and hashes, no value in the JSON. Try: look at the three machines.
2. *Offer* (accepts both): a new action `POST /x/secret-offer` (needs the machine key and a term; the receiving machine's
   owner confirms in Settings, so it is a request, not a push): one named secret, once, for a machine that lacks it. Replaces the
   passive travel for the owner's chosen names. Join's `setup.env` already hands GITHUB_TOKEN this way: same pattern.
3. *Stop sending* (the only breaking step): `travels('config', rel)` refuses `secrets.json`, `secrets/*`, `azure/*` when
   `DECK_SECRETS_SYNC=0`. Old pullers get "not a file that travels" for those files, which the pull already counts as one failed
   file and goes on (replica.ts `failed`): no old machine breaks, it just keeps what it has. Default stays on; the owner flips it per
   fleet after step 1 shows every machine has the same names.
4. Try: a handover with the flag off: does the machine that takes over find every key it needs (GitHub, the password, the bank's
   connectors, Linear)? Start with a standby that runs no connectors. A secret that exists only on the machine that holds it is lost
   with that machine: say so on the Settings line.

### 3. Per-machine keys

One `worker-token` for every machine; rotation exists (`rotateToken`, the old key accepted 10 minutes, `machines.ts accepted()`).
A leaked key reaches every machine and every call is signed the same.

1. *Accept both* (server side only): each machine makes its own `machine-key` (random, 0600, in the state folder at the root, a
   name `ROOTS` does not walk, so it never replicates) and `accepted()` returns the shared key, the previous one *and* its own.
   Test: all three accepted; the file is not in `travels`. No machine sends it yet.
2. *Teach*: a caller learns a machine's key through `POST /x/key` with the shared key (answers `{key}`; the one place a key
   crosses the wire, over the tailnet only like everything here); kept in memory and in a 0600 file per peer. A heartbeat field
   `keys: true` says a machine can answer it: nobody asks an old one.
3. *Send*: `call()` uses the peer's own key when it has it; on 403 it falls back to the shared key once and remembers "this peer is
   old" for 10 minutes, so an old peer costs one extra call, not a failure. Test: new->new uses own, new->old falls back, old->new
   uses shared (still accepted). The log counts calls still using the shared key.
4. *Refuse the shared key*: `DECK_SHARED_KEY=off` on a machine, when the count in 3 has been zero for a day on all machines.
   Join (`setup.key`) hands out the new machine's own key at that point; until then both.
5. Try: add a machine; rotate; a machine off during a rotation (join's rekey path); the standby container's own copy of the key
   (`bin/standby token()` reads the shared file: it needs the same change in the fleet repo, in the same order, first as
   "reads either").

### 4. In-process handover

Today a handover restarts the app on the machine that lets go (`deck_down`/`deck_up`, bin/standby): that stops its agents (the
new holder continues them), drops every in-memory cache, and makes the app unavailable for seconds on that machine. The fence
(`fleet.mayWrite`, term) already makes the old holder harmless the moment the heartbeat says so; the restart is what resets the
in-memory world.

1. *Accept*: the server answers `POST /x/yield` (machine key, term). It does what the restart does, in process: stop starting runs
   (already so when `elsewhere()`), kill the agents it hosts for itself (they are continued by the new holder), stop the pollers
   (`every` jobs tagged holder-only: this needs a list: each `every()` call in the server says whether it is a holder job), drop
   the in-memory state, and re-read it from the db after the first pull (`applyRemote` path). It answers `{yielded: true}` when
   done. Test: a server in test mode that yields then follows a second one.
2. *Say*: the heartbeat and `/status` carry `can: ['yield']`. Nothing calls it yet.
3. *Use* (fleet repo): `bin/standby` hands over by `yield` for a peer that says it can, and by restart for one that does not
   (every machine is in one of the two states at all times). If `yield` fails or times out: restart, as now.
4. Try: handover under load with many runs; memory over ten handovers; any module that holds a holder-only singleton (pollers,
   crit sessions, sockets, file watchers, Tailscale funnel hooks): each one is a bug found by this, not by tests here.

### 5. The supervisor in TypeScript

1168 lines of Python decide failover; 47 tests (one failing now). Moving it is the riskiest of these because a mistake leaves
the fleet with no holder or two.

1. *Fixtures first*: turn `standby_test.py`'s cases into data (inputs: heartbeats, Tailscale status, clocks, answers; outputs:
   the action and the beat) in one JSON file that both languages read. The Python side runs it first, so the fixtures are
   proven to describe today's behavior (and the failing test is understood: fix or delete it with a reason).
2. *Pure decisions in TypeScript* (`fleet/standby/decide.ts`: `term_for`, `succession`, `witness`, `cut_off`, `may_start`, hand-back
   readiness): no I/O, run against the same fixtures in CI. Nothing runs it.
3. *Shadow*: the Python supervisor, every tick, writes what the TypeScript decision would have done next to what it did
   (`hosts-shadow/<name>.jsonl`) by calling the TS module through `node` once a tick; a mismatch is logged and shown in Settings.
   It decides nothing. Try: a week on the three machines, through at least one real handover and one machine asleep.
4. *Switch one machine* (`STANDBY_IMPL=ts` in `.env.fleet`, default `py`): the TS loop does the I/O (compose, the link, `link()`
   calls) and writes the same heartbeat JSON, so the other machines cannot tell which one wrote it. The workers first, the standby
   next, the primary last. Back is one line.
5. Delete Python after a month with no mismatch.

## For the owner

- Term: nothing to do; it is on once the fleet repo is pulled. First real signal: `behind: this machine knows term` in a log.
- Rollback: tried only against a stand-in docker. Try `bin/update --rollback` then `--resume` once on the machine you can most afford to restart.
- Untrusted HOME: opt-in, as above.
- Approve the five designs one at a time; 1 (cadence) and 3 (secrets, step 1 and 2) are the cheapest first steps; 4 and 5 need drills.
