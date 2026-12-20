# Concierge UI overhaul v3: the brief every agent shares

The owner (2026-12-19): the UI is "very bad on the eye". They want a literal overhaul of the whole chat application: same concept, executed like a professional product (Linear is the reference; Raycast, Vercel, Arc, Figma, Superhuman are fair to learn from). "Extremely polished", "comfortable to the eye", "feels like a premium application", responsive at every viewport, and WIDE screens (2560px and more) must use their space well. Excellent user and developer experience: reusable components, deterministic code.

Scope: the new design only (`localStorage design = next`, code under `src/next/`, plus the shared pieces it mounts: `src/design`, `src/ui`, `src/plans`, `src/settings`, `src/thread`, `src/components`). The old design (flag off) and the phone app must not change in behaviour.

## The concept (unchanged, execute it better)
1. A chat app frame: ONE chat box (the dock, `src/next/dock`, `src/next/work/ChatFrame.tsx`, `src/components/NextSteps.tsx`) mounted once in the shell, same place and size on every page. It must not cover content unless absolutely necessary, and never the tour's pointer or bubble.
2. The Board (`src/next/work/Board.tsx`): the work drawn as a map on a dotted ground with soft boxes. The agent can tour it: a pointer (cursor) glides from node to node with a bubble; tours are data ([{node, text}]) played by ONE deterministic player (`tourPlayer.ts`, `choreo.ts`, `tour.ts`). Motion is quick but trackable, never snappy. The player must be the smoothest thing in the app.
3. Board pages: the agent can draft an HTML/demonstrative component on the board (sketch), and navigate the user through real components of the codebase.
4. Status of the work lives in ONE appropriate place per page (header chip + sentence; the board lane; the rail's quiet slot). Never duplicated.
5. Basic / Advanced levels (`src/level.ts`): Basic is the default and is condensed.

## Hard rules (each came from a rejected screenshot)
- ZERO layout shift: nothing moves after it is drawn. Reserve every slot; late data lands in a slot that already exists; hover changes fill/opacity only. Measure with `node dev/preview/shift.mjs <url>` against the mock started with `MOCK_MS=250`.
- No coloured outlines on cards. No bordered box inside a bordered box. One quiet surface, hairlines, colour only in small icons, dots and badges.
- One scroll region per page; overview screens fit the viewport (no page scroll); one-line rows; icons with tips over sentences; few words. Labels carry content (no raw ids, no "How · How").
- One tooltip style, one key-chip style, one overlay material (`--overlay`, `--e2`, `--e3`), one menu, one dialog. Shortcuts shown as chips.
- No status dashboards. Speak only when something is wrong; put each control where it is used.
- Details open in place, few clicks, one primary action per page.
- Keep the Board's dotted ground and soft boxes. Keep the pointer + bubble look.
- The chat box, the board lane above it and any card over it line up to the same edges (`--dock-w`).
- Never trigger alerts/confirms; the kit has Dialog and Confirm.

## What "premium, like Linear" means here (apply everywhere)
- A strict scale: spacing on a 4px grid (4, 8, 12, 16, 24, 32), control heights of exactly three sizes (24 / 28 / 32), radii of exactly three (control, card, overlay), type on a fixed ramp (micro 11, meta 12, small 13, body 14, title 16/18) with tabular numbers. No one-off values: if a value is not a token, add a token or use the nearest.
- Density with calm: rows 32 to 36px, hairline separators at low contrast, muted secondary text, one accent hue, status colour only as small dots/icons.
- Alignment first: shared left edges, a consistent header height on every page, content columns with a readable max width that are CENTRED or split into purposeful panes on wide screens. At 2560px a page must not be a narrow strip beside empty space, nor a stretched line of text: add a second/third pane (list + detail + context), cap text at ~72ch, let boards and tables take the width.
- Three to four arrangements by CONTAINER query (not device): narrow (<700), mid (700 to 1099), wide (1100 to 1699), ultra (>=1700). Nothing clipped or overlapping at any width from 700 to 2576.
- Controls like a pro tool: quiet ghost buttons with icon + label, segmented switches for 2 to 3 choices, a model picker as a compact chip in the chat box's header row (Linear/Cursor style), menus for the rest, command palette (Cmd+K) reaches everything.
- Motion: 120 to 200ms ease-out for state, 200 to 350ms for travel; transform and opacity only; respects reduced motion.
- Empty, loading, error states designed for every pane: static skeletons at real row heights, one line + one action when empty or failed.
- Focus rings neutral and visible; every action reachable by keyboard; tips name the key.

## Engineering rules
- Reusable components live in `src/design` (kit) and `src/next/kit`; a page composes them. If two pages draw the same thing, extract it. Delete dead CSS/JSX you replace.
- Deterministic: no layout from timers where an observer or CSS can decide; pure helpers get a `node:test` file beside them (`node --import ./server/test-env.ts --test <files>`).
- The ratchets in `src/design/design.test.ts` must pass (do not raise a cap; fix the cause).
- `pnpm -s typecheck` and `pnpm -s format` clean before you commit. Run only your own tests plus `src/design/design.test.ts`; the lead runs the full suite once on merge.
- Preview: `MOCK_MS=250 MOCK_LIST=12 MOCK_PORT=<yours> node dev/preview/mock.mjs &` then `MOCK_PORT=<yours> PREVIEW_PORT=<yours> npx vite --config dev/preview/vite.config.mjs &`; captures with `PREVIEW_PORT=<yours> CDP_PORT=<yours> node dev/preview/sweep.mjs <outdir> [names]` (read its header: `SWEEP_WIDTHS=2560,1920,1440,1100,820`), single shots with `CDP_PORT=<yours> node dev/preview/shot.mjs <url> <out.png> <waitMs> developer <w> <h>` (host must be `localhost`; `SHOT_CLICK`, `SHOT_KEYS`, `SHOT_KEYS_EVAL`, `SHOT_CONSOLE` exist). Use ONLY the ports given to you. When done, stop your servers by PID (`lsof -ti tcp:<port> -sTCP:LISTEN`), never `pkill` by name.
- LOOK at your screenshots (Read the PNG) at 2560, 1440 and 820 before claiming anything. "Seen in a screenshot or measured" is the only acceptable evidence. Console must be clean.
- Never edit `/Users/youssef/personal/concierge` (the live checkout). Work only in the directory given to you. Commit there; do not push.
