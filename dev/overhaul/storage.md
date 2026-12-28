# Storage lane notes

State: SQLite (node:sqlite, kept). Steps 1-6 of the brief are in; 5's `runs` table, and 7, are designs below.

## Numbers (dev/overhaul/storage-bench.ts, synthetic state of the real size: 9250 entries, 82 MB JSON, 168 MB file)
| | before | after |
|---|---|---|
| save with nothing named | 49.9 ms, 6850 entries read (62 MB) | 17.5 ms, 7194 entries read (12 MB, first slice) |
| save with the writers' names | n/a | 0.2 ms, 16 KB written |
| whole pass every 30 s | 65.7 ms, 82 MB | quiet entries a slice a second: median 3.1 ms, max 7.6 ms |
| open | 11.8 ms | 11.8 ms (integrity_check: 140 ms cold, 22 ms warm on 87 MB) |

## What is in
1. Bench: dev/overhaul/storage-bench.ts (works on a copy; never opens a live file).
2. `kv.schema` plus server/migrations/: each step in a transaction after a `before-migration` snapshot; failure leaves the database as it was.
3. Named saves (saves.ts, store.ts): writers say what they changed; unnamed ones fall back to the slow sweep.
4. `cache` table (migration 1) with per-row expiry, not in `changes`, not replicated. Moved: `ticketRefs` only (30 days; read again from Linear every ten minutes). The other candidates (judged, briefs, standups, turns, bodyHtml...) cost a model call to rebuild, so they stay in `entries`. Skew: a newer machine takes `ticketRefs` that an older holder still sends into its cache, and does not follow that holder's deletions of them; an older follower is told the entries are gone and reads them again. Nothing breaks when the cache is empty.
5. `events` table (migration 2): index on (entity, ent, at). The JSONL files are still written first and are still what travels; every machine's file is read into the table from where the last reading stopped (`kv events:read:<file>`), own events are written to both. Readers (`lastWords`, `runs`) query the table; without it they read the files as before. Not in `changes`.
6. `PRAGMA integrity_check` at open. quick_check is no faster here (nearly all pages are entry values). A damaged file is set aside, the newest sound daily snapshot takes its place, with a message saying what was lost.
7. A fix's patch text is an entry of its own, `patches/<fix id>` (server/patches.ts), in `changes` and replicated like any other, but never held in memory: read when a fix is landed or repaired. A database from before is taken apart at its first start (a `before-patch-move` copy first, each fix and its text in one transaction). Skew: an older holder's whole fixes are taken apart as they come; an older follower is sent whole fixes (it doesn't say what it `speaks`: replica.ts), and the digests the two compare are of whole fixes. An older version put back by hand (`bin/update --rollback`) opens the database and keeps the texts, but can't publish the fixes that wait until it is updated again.
8. Another machine's whole state is taken in pages of about 2 MB (`/x/replica-page`, db.ts `page` and `Incoming`): beside the follower's own. The pages are of different moments, so if the holder changed while they were read, its change log since the first of them is read too, to its end; only then is what differs applied, in one transaction, so the follower holds the holder's state as it was at one change, or its own still. The one exception is a patch text that is new to the follower: written with its page, read by nothing until its fix is there. Skew: a side that doesn't say it `speaks` pages gets, or sends, the one answer of before.

## Designs, not built
- `runs` table (id, entity, kind, state, machine, account, cost, started, ended): derive from `events` (one row per `entity|id|run`, upserted by `transition()`), same rules as `events`: local, rebuilt from the files, not replicated. Needs the Runs view and usage totals to move to it; do that in the fleet wave when replica.ts can carry it.
- lru.ts: left as it is; no TTL or size need that a package would meet better.
- Old events files are never deleted here (retention stays off by default).
