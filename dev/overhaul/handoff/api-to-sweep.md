# From api to sweep

Bare setIntervals left in files outside the api lane; move to `every(name, fn, ms)` (server/every.ts: error log, skip while busy, jitter, named in GET /api/debug/timers). All of them already call `.unref()`.

- server/github.ts:29
- server/store.ts:635 (the event-loop lag probe, 1s: pass jitter 0 or it measures its own wait)
- server/runner.ts:501 (plan probe, 5 min) and :1180 (a watch per run: per run, leave)

Routes moved out of server/index.ts this wave: /debug/*, /access, /config, /settings, /accounts*, /providers*, /usage/accounts, /machines*, /tailnet, /tailscale, /fleet/nearby (server/routes/{debug,settings,accounts,machines}.ts). If a change of yours touched those lines in index.ts, it is now in the route file. Ten write routes validate their body (shared/api.ts, server/routes/validate.ts); a new write route can add a schema there in two lines.
