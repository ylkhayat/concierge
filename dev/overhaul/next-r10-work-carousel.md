# Work pages (pull request and ticket): slides, not tabs, and Explain as a hanging sheet

## What the owner asked for (verbatim)
"i thought about a new design for the pr and ticket, the different tabs can be actually carousel, one tab for intent and understand. both in one place helping each others deliver the full picture. and when going to that slide, then the activity moves to the left but stays partially visible and animating the content to be minimal mentioning updates on the side so the user can still know that something is happening on that slide and the intent and explain is always stuck on the right. and the explain is just something that covers the available screen like a hanging explain sheet from the top, and it's listening to hotkeys and outside clicks to close"
Standing bars from the owner: no layout shift, no flicker, no page scrolling for overview content ("always use the space"), few words, few buttons, no popover on top of a popover, every width.

## Where
Repo /Users/youssef/personal/concierge, new design only (`localStorage design=next`): src/next/work/ (WorkLayout.tsx, PrPage.tsx, TicketPage.tsx, state.ts, menu.ts, Meta.tsx, work.css). Read dev/overhaul/next-r6-common.md first (shared rules: kit components, ratchets, own ports, publishing; this job is large, take the time it needs). The tab bodies come from shared components (src/thread/*, src/components/Explain.tsx, Tour.tsx, NextSteps.tsx): change them only through options whose default is today's behaviour. Flag off must be unchanged.

## The design
Today the page is: header (title, state sentence, one primary button, "…"), a tab row (Activity, Overview, Intent, Understanding, Explain, Stack), a body, and the composer at the foot. Replace the tab row and body with:

### Two slides in a carousel
1. **Activity** (what happened and is happening).
2. **The picture**: Intent and Understanding in ONE place, side by side, so each helps the other give the full picture; above them a slim strip with what Overview held ("Where it stands" facts as chips: findings, CI, base; and "In one minute"). Overview is no longer its own tab. Open questions of Intent and of Understanding stay answerable right there; their counts show as today's dots did.

A horizontal track; the active slide takes the main width; the OTHER slide stays partly visible as a **peek** at the edge, so both are always on screen:
- On Activity: the picture peeks at the RIGHT (about 260px at 1440, wider at 1920): a minimal standing summary: "Intent" with its state in a few words and its open-question count, "Understanding" likewise, the "where it stands" chips. It replaces the wide-window side column that shows "Where it stands / In one minute" today.
- On the picture: Activity slides LEFT and stays as a peek (about 240px): its content turns minimal and live: the agent's state with a ticking clock ("Working 1m 20s"), the last three or four events as one-liners that enter with a small fade/slide as they happen, and "N new" counted since you left the slide. So you still see that something is happening.
- Clicking a peek, `←` / `→`, `[` / `]`, or `1` / `2` moves between slides. The move is one transform transition (about 260ms, ease-out; none under prefers-reduced-motion): the track slides, the leaving slide's content cross-fades into its minimal form. No reflow of the header or composer; nothing else moves.
- The composer stays at the foot under the main area on both slides, same size.
- Each slide's own content scrolls inside itself (Activity's feed; each of Intent / Understanding columns); the page never scrolls.
- Narrow (the work pane under about 900px): the peek shrinks to a 44px rail showing an icon, the live dot and the count ("3"), still clickable; touch: swipe between slides. Under about 560px: no rail, two dots under the header and swipe.
- The slide is kept in the URL the way the tab was (old `tab=overview|intent|understanding` values open the picture; `tab=activity` Activity), so links and reloads keep working.

### Explain and Stack: sheets that hang from the top
- **Explain** is not a slide. It opens as a sheet that drops from the top of the work pane and covers the available area (the pane's full width, from under the header to just above the composer, or over the composer if the tour needs the height: choose what looks best and say which), with a dimmed backdrop over the rest of the pane. It opens from a quiet "Explain" button at the right end of where the tab row was (and from `e`); it closes on Esc, on `e` again, on a click outside it, and from a close button. Focus goes into it and returns to the button; the background is inert while it is open. Inside: today's Explain (tour, business/technical/norms, its "…" menu) unchanged in function, laid out to use the wide space (the tour's steps beside its content, not stacked, when there is width).
- **Stack** (only where a stack exists) is the same kind of sheet, from a "Stack" button beside Explain and `s`.
- Only one sheet at a time; a sheet never opens a second overlay on top of itself for its main content.
- The URL keeps `tab=explain` / `tab=stack` opening the sheet.

### The row under the header
Where the tabs were: at the left the two slide names as a two-way switch ("Activity" · "The picture", with the dots/counts and `1` `2` in their tips); at the right the quiet buttons "Explain" and "Stack". Same height as the old tab row so nothing below moves.

### Keys (shown in tips and the `?` sheet via src/shortcuts.ts, new design only)
`1` `2`, `←` `→`, `[` `]` slides; `e` Explain; `s` Stack; Esc closes a sheet; `c` composer, `.` menu, Enter primary as today. Remove the old `3`–`6` tab keys.

## Sturdy
No layout shift on slide change beyond the intended slide (prove with shift.mjs: header, switch row and composer do not move a pixel); the peek has a fixed width per breakpoint; live updates in the Activity peek animate only opacity/transform inside fixed rows; no flicker when the feed refreshes (check with a MutationObserver for 15s idle on each slide that only text of clocks changes); opening/closing a sheet moves nothing under it.

## Prove it
- dev/preview/sweep.mjs: add `-picture` and `-explain` variants for a PR and a ticket (by URL); sheets at 1920/1440/1100/820 dark and 1440/820 light for ticket-200, pr-102, pr-107, pr-111 on both slides and with Explain open. OPEN them and look hard: is it calm, aligned, is the peek readable, is anything clipped?
- shift.mjs steps: go to the picture, back, open Explain, close: last lines at 1440 and 820.
- Keys with SHOT_KEYS: `2;1;e;Escape;]` and the outside click closing the sheet (SHOT_CLICK on the backdrop).
- Live peek: with MOCK_EVENTS_MS (see mock.mjs) on the picture slide, capture twice 5s apart and show a new line arrived and "N new" counted.
- Old links: `?tab=intent` opens the picture; `?tab=explain` opens the sheet.
- Flag off: a PR and a ticket page unchanged.
- `pnpm typecheck`, tests beside what you changed (src/next/work/*.test.ts, src/design/design.test.ts, src/thread tests you touched). No full suite.
Ports: MOCK_PORT=4898, PREVIEW_PORT=5298, CDP_PORT=9398. Worktree: `cd /Users/youssef/personal/concierge && git fetch -q origin && git worktree add -q ~/personal/concierge-wt/n10-work -b n10-work origin/main && ln -s /Users/youssef/personal/concierge/node_modules ~/personal/concierge-wt/n10-work/node_modules`; when pushed, `rm` the symlink, remove the worktree and the branch.
Do not touch src/next/agents/, src/next/standup/, src/next/shell/Status.tsx, Alerts.tsx.
Taste matters: this is the app's main page. If a screenshot looks crowded or cheap, fix it before reporting.
Report under 350 words: what is built, each proof, the choices you made where the brief left room, what is not done.
