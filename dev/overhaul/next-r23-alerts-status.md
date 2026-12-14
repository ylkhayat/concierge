# Alerts and Status: on theme, usable; and a notification whenever something ends

## What the owner said (verbatim)
"the status and alerts components are very off theme and not usable, besides everything should be sending a notification when it ends, like requiring a new notification or getting a new review or a job finished, and the alerts needs to be structured mentioning the source and the action done and an icon and a theme"
("requiring a new notification" is read as: something now requires you.)
This owner's standing rules: one quiet surface, hairlines, no coloured outlines, no box inside a bordered box; colour only in small icons/dots/badges; hover moves nothing (zero layout shift); icons and few words, never ids or filler sentences; no scrolling for an overview where it can fit; dark and light; every width; kit components (`Menu`, `Dialog`, `Tip` with `keys`, `Kbd`, `Button`, `Confirm`), writes through `useAct`; no paid model call; new design only for the UI (the old design's bell stays as it is).

## Where
Repo /Users/youssef/personal/concierge. Read dev/overhaul/next-r6-common.md first. UI: src/next/shell/Alerts.tsx, Status.tsx, shell.css, Rail.tsx (their rail buttons and badges). Data: server/alerts.ts (`Alert {key, kind: 'pr'|'ticket'|'system', target, label, title, updates:[{at,text,tone,pin}], at, seen}`; `alert(target, text, tone)`), every `alert(` call in server/index.ts, join.ts, access.ts; routes `/alerts`, `/alerts/seen`. Browser notifications exist only for bookmarked items: src/components/PinButton.tsx (~16-45), src/next/work/parts.tsx (~149). Status reads `/health`, machines, budget, queue (see what Status.tsx uses today). Look at how the rest of the new design looks (inbox rows, the Agents inspector, the Board's Activity strip) and match it.

## 1. Alerts are structured
Each update gets, as OPTIONAL fields beside the existing `text` (old data and old servers lack them → the page falls back to `text` with a neutral icon):
- `source`: who or what did it: `{ kind: 'person' | 'agent' | 'job' | 'ci' | 'github' | 'linear' | 'machine' | 'concierge', name?: string, avatar?: string }` (a reviewer's login and avatar; the run's kind such as Review / Revise / Ship; a job's short command; the machine's name).
- `action`: a code from a closed list, e.g. `review-requested`, `review-posted` (approved / changes requested / commented as `detail`), `comment`, `asks-you`, `run-started`, `run-finished`, `run-failed`, `run-stuck`, `job-finished`, `job-failed`, `watch-fired`, `ci-red`, `ci-green`, `published`, `handed-over`, `merged`, `closed`, `machine-online`, `machine-asks`, `signin-broken`, `update-available`, `refused`.
- `detail?`: a few words (the gist; reuse the gist function of the Activity strip in src/next/work/ if it is importable server-free, else a small one here).
Go through EVERY `alert(` call and give it source + action; add the ones that are missing today so that every END is covered: a run finished / failed / asks you (PR and ticket runs: exist), a JOB finished or failed and a WATCH fired (server/watch.ts: find where a job ends and where a watch's condition comes true; today these may not alert at all), a new review or comment arrived (exists as `e.who: e.text`), review requested (exists), CI turned red/green on your PR, a publish landed or failed, a handover. One pure function maps (action, source, detail) → the sentence, so the old `text` stays filled for old clients.
A `tone` stays (`you` = needs you, `warn`, `ok`, `info`); `needs: true` when the update means it is now your move.

## 2. A notification whenever something ends
- In the page: every update with an end/needs action raises a notification through ONE module (src/next/shell/notify.ts): when the tab is hidden or the window unfocused → a desktop `Notification` (title = source + action in words, body = the item's title and the detail, icon per tone, `tag` = alert key + time so nothing repeats; click focuses the window and opens the item); when you are looking at the app but at another item → the existing toast with the same words and an "Open" action; when you are already on that item → nothing (the page shows it).
- Permission: asked once, from a clear control (never on load): in the Alerts panel's head a small bell switch "Notify me" with its state (on / off / blocked by the browser with how to unblock, in a Tip); stored per browser (localStorage). A small set of choices behind the panel's "…" (kit Menu, checkable): "Needs me", "Reviews and comments", "Runs and jobs finished", "CI", "Machines and sign-in": all on by default except started-events (starting is not an end). `run-started` never notifies.
- Do not double-notify with the bookmark path in PinButton.tsx/parts.tsx: route both through notify.ts (bookmarked items keep notifying even when a category is off).
- Unit-test the pure part (which update notifies how, given focus/visibility/route/settings; dedupe).

## 3. The Alerts panel, redesigned
Opened from the rail's bell (keep its badge = unseen that need you; a second quiet dot when there are other unseen). A panel in the theme (the same surface, radius, shadow and width discipline as the other new-design popovers; no nested bordered cards):
- Head: "Alerts", the count that need you, the bell switch, "…" (categories, "Mark all seen").
- A two-way filter as small tabs: "Needs you" (default when non-empty) · "All".
- Rows, one line each, grouped by item only when an item has several fresh updates (then the item's title once and its updates indented as sub-rows, at most three, "+N earlier" expands in place within a reserved max height with inner scroll):
  `[icon for the action, coloured by tone] [source: avatar or kind icon + name] [action in two or three words] [detail, truncated] [item ref, mono, e.g. #6001 / WA-1524] [time]`.
  The item's title is in the row's Tip and as a faint second line only in the "comfortable" density when the panel has room.
- A row opens its item (and marks it seen); keyboard: `j`/`k`, Enter, `e` marks seen; hover = fill only. Seen rows dim. System alerts (machine asks to join, sign-in broken, update available) keep their existing actions as buttons at the row's end (approve/deny etc.: find them in the current Alerts.tsx/old bell and keep the same calls).
- Empty: one calm line with an icon ("Nothing needs you").
- It must not need scrolling for ~12 rows at 900px height; beyond, the list scrolls inside the panel with the head fixed.

## 4. The Status panel, redesigned
Same surface. Status answers "is everything able to work, and what is it costing": show it as a compact dashboard, not paragraphs:
- A head line: one state word with a dot (All good / Degraded / Down) derived from the parts below.
- Parts as rows with an icon, a name, a value and a tiny meter where a number has a limit: Agents (running / queued / the cap), Machines (each as a dot + name + worktrees in use / all; down ones in the fail tone), Budget today (spent / daily cap as a meter; the existing budget numbers), Sign-in (Claude / GitHub / Linear connection states as three small marks), Sync (last GitHub sync age), Publishing (read the `publish` setting from /health IF present: "Read-only" or "On"; another builder is adding that switch and its control in this panel: leave one clearly marked slot `{/* publish switch */}` at the top of the rows and do not build the switch).
- Each row's Tip says the detail; a row with a problem shows its one action (the existing ones: open settings at the right tab, retry sign-in…).
- No scrolling at 900px height with three machines; with more machines they wrap as chips.
Use only data the panel already has or `/health`/`/setup` already serve; if something is not served, leave it out and say so.

## Prove it
- Tests: the action → sentence map; notify decisions; grouping of rows; Status's overall state. Server tests for the new optional fields and for the new job/watch alerts (use the existing fakes; no real network).
- Mock (dev/preview/mock.mjs `MOCK_ALERTS=1`): alerts covering every action and source kind, some grouped, some seen, system ones with actions. Captures you OPEN: Alerts ("Needs you" and "All", empty, a group expanded, the "…" menu, the bell switch states) and Status (all good, degraded with a machine down and budget near the cap) at 1440 and 820, dark and light, saved to /Users/youssef/.claude/jobs/dbf10c43/tmp/a23/. Compare each beside an inbox capture: does it look like the same app?
- dev/preview/shift.mjs: open each panel, hover every row, switch the filter, expand a group: nothing outside the panel moves; inside, only the expanded group (a23/shift.txt).
- Notifications: in headless Chrome grant the permission via CDP (`Browser.grantPermissions`) or stub `window.Notification` with SHOT_EVAL, push a mock alert, and print what would be shown (title/body/tag) for hidden vs visible tab.
- Flag off: the old design's bell and status unchanged. `pnpm typecheck`, your tests, src/design/design.test.ts, server tests beside what you changed. No full suite.
Ports: MOCK_PORT=4892, PREVIEW_PORT=5292, CDP_PORT=9392. Worktree: `cd /Users/youssef/personal/concierge && git fetch -q origin && git worktree add -q ~/personal/concierge-wt/n23-alerts -b n23-alerts origin/main && ln -s /Users/youssef/personal/concierge/node_modules ~/personal/concierge-wt/n23-alerts/node_modules`; when pushed, `rm` the symlink, remove the worktree and branch. Other builders are editing server/index.ts (publishing guard), src/next/work/* (board) and will add a switch into Status.tsx's marked slot: commit early in small commits and rebase carefully; keep your server edits to the alert calls and watch.ts hooks.
Report under 350 words: what is built, each proof with file names, every event that now alerts/notifies (a table: event → action code → notifies?), what is not done.
