# From api to fleet

`every()` (server/every.ts) now waits a random part of 10% of the period (at most 30s) before each turn, and `GET /api/debug/timers` names every job. These are still bare setIntervals in files that are yours: moving them into `every(name, fn, ms)` gives them the error log, the skip-while-busy and the jitter (a job that throws inside a bare setInterval ends the server). Each already calls `.unref()`; `every` does too.

- server/replica.ts:362 (pull of the state), :368, :375 (the settings tick). 362 has its own `busy` flag: `every` skips a busy async job by itself, so the flag can go.
- server/machines.ts:233 (cpu sample, 5s: pass jitter 0, it measures a span), :259 (drain file, 10s), :268 (own usage, 10s).
- server/worker.ts:101 (a heartbeat of one stream, per connection) and :220 (a watch per call): leave, per connection; not repeating jobs.

Nothing else is needed from the fleet lane. The routes /machines*, /tailnet, /tailscale and /fleet/nearby are now in server/routes/machines.ts (same code), if you touch them.
