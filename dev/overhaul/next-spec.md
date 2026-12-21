# Concierge "next" design: the spec both builders share

> History. The toggle this spec describes is retired: the new design is the only desktop design, and `designNow`, `?design=` and `data-design` are gone.

The owner asked for a major overhaul behind a toggle: "extremely intuitive", all viewports, smooth, and no "layout shifts, flickerings and unstable content, empty screens, crowded UI and many CTAs". The current app stays exactly as it is when the toggle is off. Repository: /Users/youssef/personal/concierge (React 19, Tailwind v4 tokens, react-query; read CLAUDE.md, PRODUCT.md, DESIGN.md first). Independent reviewers scored today's screens 27 to 33 of 40; the recurring causes are the reasons for every rule below.

## The idea in five lines
1. HOME IS ONE INBOX: everything that waits on you, PRs and tickets together, ranked, one row each. Not two lists in two modes.
2. A WORK PAGE SAYS ITS STATE ONCE AND OFFERS ONE ACTION: a status chip with one sentence, one primary button chosen by state, everything else behind one "more" menu. No tiles row, no dock card, no chip rows.
3. ONE SCROLL REGION PER PAGE, and anything opened by a click opens over the page (kit Menu, Dialog, Sheet, popover), never in flow.
4. THE SHELL IS QUIET: a slim rail of at most six destinations, no footer status bar (status lives behind one rail control), one accent hue everywhere.
5. LAYOUT FOLLOWS THE SPACE: container queries, three arrangements (one pane; rail + one pane; rail + list + detail), nothing clipped at any width from 700 to 1920.

## The toggle (builder A owns it)
- `localStorage 'design'` = `'next'` or absent. In `src/lib.ts`, beside `paletteNow`/`setPalette`: `designNow()`, `setDesign()`, and `document.documentElement.dataset.design` set at module load. `src/main.tsx` `Root`: desktop renders `<NextApp/>` (lazy, `src/next/NextApp.tsx`) when the flag is on, else `<App/>`. The phone app (`MobileApp`) is unchanged in both.
- A row in Settings > Preferences (`src/settings/Appearance.tsx`): "New design (preview)", a kit Toggle; switching reloads the page. Also `?design=next` and `?design=old` in the URL set it (so it can be tried and left without finding the setting), and the new shell's rail menu has "Back to the old design".
- In the preview: `SHOT_LS='{"design":"next"}'`.

## Files and ownership
- Builder A (shell + inbox): `src/next/NextApp.tsx`, `src/next/shell/**`, `src/next/inbox/**`, `src/next/pages.ts`, plus the seams in `src/main.tsx`, `src/lib.ts`, `src/settings/Appearance.tsx`. In `src/App.tsx` A may ONLY add `export` to existing declarations (no other edit: other people are changing that file today).
- Builder B (work pages): `src/next/work/**`. In shared files (`src/thread/**`, `src/components/PrDetail.tsx`, `ExecDetail.tsx`, `Moves.tsx`, `NextSteps.tsx`, `src/ui/Thread.tsx`) B may ONLY add `export` to existing declarations.
- The contract between them: `src/next/pages.ts` (A's) exports `PrPage` and `TicketPage`. A writes it as `export { PrThread as PrPage } from '../thread/PrThread.tsx'` and the same for `TicketThread`. B exports `NextPrThread(props: PrThreadProps)` and `NextTicketThread(props: TicketThreadProps)` from `src/next/work/index.ts`, with exactly the props the current pages take. The lead switches `pages.ts` to B's when both have landed.
- Everything else (Standup, Running, Skills, Plans, Design, Codebase, Settings, Palette, Onboarding) is mounted as it is today inside the new shell.

## A. The shell
Destinations (rail, top to bottom; icons with a label under each at >= 1100px wide, icon only with a kit Tip below that):
- Inbox (home, `g i`), Work (`g w`), Agents (today's Running, `g u`), then the role's own: Plans for Product, Design for Design. Then "More" (a kit Menu: Standup, Skills, Codebase map; these keep their `g` chords). At the bottom: one Status control and the avatar menu (role switch, repository focus, theme, Settings, "Back to the old design").
- Status control: one small dot-and-icon button (colour = sync state; a count badge when there are alerts). It opens a popover that holds what the footer bar holds today (machine, scope, refresh and sync state, alerts, spend, load, update), reusing those components unchanged. There is NO footer bar.
- One accent: set `documentElement.dataset.mode = 'review'` always in the new shell, so the accent hue is the same on every screen; keep setting `dataset.role` as today.
- URL scheme: keep today's paths and hashes working (`/review#owner/repo#12`, `/ship#AC-1`, `/standup`, ...): read them with the helpers in `src/modes.ts`. Add `/inbox` (the bare `/` opens it). Selecting an item writes the same hash the old shell would, under `/inbox` or `/work`. Do not write `mode:*`/`place:*` keys the old shell reads in a way that breaks it when the owner switches back.
- Three arrangements, chosen by a container query on the app root (not the device):
  - under 700px: one pane, and the rail becomes a bottom bar of four (Inbox, Work, Agents, More). Opening an item replaces the list; a back button returns.
  - 700 to 1099px: rail + one pane (list, or the item with a back button).
  - 1100px and up: rail + list column (min 320, max 400) + item. With nothing selected the right side is the calm home pane (below), never blank.
- Keys: `j`/`k`/arrows walk the visible list, Enter opens, Esc goes back, `/` focuses the filter, Cmd+K opens the existing palette (`PaletteLive`), `?` the shortcut sheet. Reuse the existing handler's logic where you can call it; do not fork behaviour silently.
- Reuse data hooks only (`src/live.ts`: `useLists`, `usePrsOf`, `useExecOf`, `useHealth`, `useAlerts`, `useFeed`, `useMe`; `useView`/`shellOf` and the `*Live` wrappers from `src/App.tsx` once exported). No new endpoints, no server change.

### The Inbox
- One list. Rows come from ONE function you write in `src/next/inbox/waiting.ts` (pure, with a `node:test` file beside it): it takes PRs and tickets and returns ranked items `{ key, kind: 'pr' | 'ticket', id, title, why, tone, at }`. Rank: the agent asks you a question; a run failed; your PR has feedback or red CI; a PR waits for your review; a ticket is yours to start. Newest first within a rank. Build it from the existing rules (`waiting` in PrList.tsx, `ticketWaits`/`groupOf` in ExecList.tsx, `flow.state === 'asks'`, `units()` in desk.ts); the count it yields is the one number the rail badge, the tab title and the list heading all show.
- A row is two lines, fixed height: line 1 kind icon + title (one line, ellipsis); line 2 the `why` in plain words ("Asked you a question", "Its run failed while running checks", "2 review threads to answer", "Waits for your review") + repo or ticket id + age at the right. One status colour dot per row; no badges, no avatars, no per-row buttons.
- Sections, at most two: "Needs you" (the ranked rows), then "Agents at work" as ONE quiet line ("3 agents at work") that goes to Agents. Nothing else on the inbox.
- Stable while you read: the order does not change under the pointer or keyboard focus; when live data would add or reorder rows, show a "2 new" pill pinned at the top of the list (out of flow) that applies the change when pressed or when the list loses focus/hover for 2 seconds. Rows that stop waiting stay in place, dimmed with a check, until then.
- Empty: "Nothing needs you" + "synced 2 minutes ago" + one link "See all work". Loading: static skeleton rows of the real row height (no shimmer), and never the empty text while loading. Failed read: the reason in one line with "Try again", in the list's place.
- Home pane (>= 1100px, nothing selected): one card "Start here" with the top item's title, its why, and ONE accent button "Open it"; under it three quiet numbers (need you, agents at work, shipped today). Nothing more.

### Work
- One list column with a two-way switch "Pull requests | Tickets" that mounts today's `ReviewList` and `ShipList` (so filters, picking several tickets to run together, and grouping keep working). The switch and the filter share one row.

## B. The work page (PR and ticket)
Build `WorkLayout` and the two pages on the existing hooks: `usePrThread` (components/PrDetail.tsx), `useTicketThread` (components/ExecDetail.tsx), `useNext` (components/Moves.tsx), `useFeed`, the discussion hooks, and the existing bodies (`ActivityFeed`, `Overview`/`TicketOverview`, the Intent and Understanding card bodies, `Explain`, `NextSteps` as the composer). Read `src/thread/PrThread.tsx`, `TicketThread.tsx`, `Dock.tsx`, `Vitals.tsx`, `src/ui/Thread.tsx` fully first: every behaviour there must still be reachable.
- Header, two rows of fixed height that never wrap:
  - Row 1: back (shown when the list is not beside the page) · id crumb · title (one line; the whole title in a kit Tip) · at the right ONE primary button and a "more" menu.
  - Row 2: ONE status chip (kit StateBadge) followed by ONE sentence (who has the move and why: today's Now line), then quiet meta in a `OneLine` (repo, diff size, linked ticket or PR, run time and cost).
- The primary button is chosen by state from what the hooks already compute (`next`, `doNext`, the Dock's own step, `quick`): Run / Run again / Run review / Answer / Open the PR / Stop while an agent works (quiet, danger tone) / none when nothing waits. It is the only accent-filled thing on the page. Its slot has a reserved width and shows a static skeleton until `/next` has answered, so nothing moves.
- "More" (kit Menu) holds everything else that is a button today: the other offered moves ("ways"), open on GitHub or Linear, resume in terminal, crit, hide, bookmark, rebase, publish, stack navigation. Group with separators. Nothing is lost; it is one click further.
- Tabs under the header: Activity (default) · Overview · Intent · Understanding · Explain (PR) · Stack (only for a stack member). The three tiles row is gone: Intent and Understanding are tabs, each with a small dot and count when it holds an open question; Shipping's content is the status chip and sentence.
- Body: ONE scroll region. Activity is the timeline (`ActivityFeed` and the chat as today).
- Foot: the composer only (`NextSteps`). When the agent has asked a question, that question is pinned as the last item above the composer and the composer is the answer box (placeholder "Answer the agent…"); otherwise it is "Tell the agent…". No dock card, no Now line at the bottom, no "Send to" row beyond what `NextSteps` renders itself.
- While an agent works: the chip says "Working", the sentence is the phase and elapsed time, and the run's ledger (plan, steps, background jobs: the Dock's body today) opens from a "3 of 7 steps" button in row 2 as a popover.
- Wide (the page's own container >= 1500px): Overview sits as a 360px pane at the right and leaves the tabs.
- Narrow (container < 700px): tabs scroll sideways with an edge fade; the primary button stays in row 1; meta collapses into the "more" menu.

## Rules for all new code
- The design ratchets in `src/design/design.test.ts` count new files and several caps are at their limit: NO arbitrary Tailwind values (`-[...]`), NO `title=` attributes (use kit `Tip`), NO raw palette classes, NO `<button>` without the kit (`Button`/`Btn` from src/design), NO `variant="bare"`, writes only through `useAct`, no new `setInterval`/`refetchInterval`. Use the seven text sizes and four radii from the tokens. If a cap fails, change your code, never the cap.
- Zero layout shift: fixed-height rows and headers, reserved slots, static skeletons shaped like the content, `scrollbar-gutter: stable` on scroll regions, animate only opacity and transform (respect `prefers-reduced-motion`), no content that appears above what is being read.
- Never show raw server text, a route, `undefined`, or an empty bordered box.
- Touch targets 44px under 700px; visible focus ring everywhere; every icon-only control has a label.
- No behaviour change to the old shell. No server change. No paid model calls. Nothing that deletes data. No new dependency.

## Working
- Your worktree is given in your prompt; `node_modules` there is a symlink to the shared install: never delete or reinstall it.
- Preview: read "The preview" section of /Users/youssef/.claude/jobs/dbf10c43/tmp/ux-brief.md and use the ports in your prompt. Capture at 1920x1080, 1440x900, 1100x800, 820x1100 and 640x900 (ask for height + 87), dark and light, and LOOK at each image; fix what you see; repeat until you would score it 36 of 40 against critique-rubric.md honestly. Run `dev/preview/shift.mjs` on your screens with the flag on ("nothing moved by a pixel").
- `pnpm typecheck && pnpm test` green before each commit (server/actions.test.ts can flake when others run tests: rerun it alone). Small commits of your own files only; each message ends with:
  Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_011yRNdAU6XsbmfVkUkZa3DH
- Publish with `git fetch -q origin && git rebase origin/main && git push -q origin HEAD:main`. The fleet deploys main to three machines; with the flag off nothing may change.
- Final report (your only output), under 500 words: what is built and where, what you verified with screenshots at which viewports, your honest scores, what is NOT done or not seen, and anything in shared files the lead must do.
