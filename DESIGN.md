---
name: Concierge
description: A quiet control room for AI coding agents, where the person only decides.
---

> **The values live in one file: `src/design/tokens.css`.** This document says what each token is for and the rules of
> their use; it does not repeat a colour, a size, a duration or a layer number, because a copy drifts. Read the value
> in `tokens.css` (its header lists what to change and where), see it live at `/?gallery=design` in the dev server.
> The contract for builders, token by token, is `dev/overhaul/v3/foundation.md`; how layout is verified is in
> `CLAUDE.md` ("Layout is verified by a command, not by looking").

# Design System: Concierge

## Overview

**Creative North Star: "The Quiet Control Room"**

Concierge is a room where machines work and a person watches. The instruments are calm: neutral surfaces with a faint cool tint, hairline edges, small precise type. Most of the time nothing on the screen asks for attention, and that is the point. Colour and motion are signals, not decoration: they appear when something needs the person (a decision, a failure, a fix waiting for Publish) or when something is moving (a run working, a panel arriving), and they go quiet again when it settles.

The room is used all day, beside an editor and on a phone, so it is dense without being crowded. Every page has one clear next action and lets the rest recede. There is one accent, violet, on every view and role (`--accent-h`).

It is not an AI-startup page: no glowing gradients, sparkles, glassy hero cards or "magic". It is not Jira: no walls of fields and badges with no hierarchy. It is not a reskinned GitHub, and it is not a dashboard of KPI tiles and counters for their own sake.

**Key Characteristics:**
- Neutral, faintly cool-tinted surfaces in light and dark, plus three palettes (default, Midnight, Paper).
- One accent hue, never set by a component.
- Status colours with one meaning each, used for words and dots far more than for fills.
- Hairlines and tonal steps for structure; shadow only for what floats.
- Seven type sizes and nothing between them; Inter throughout, mono for code and commands.
- Motion that means work or continuity, three lengths, off for reduced motion except the spinner.

## Colors

A tinted-neutral room with one accent hue and a small, strict set of status colours. All values are OKLCH, defined once in `src/design/tokens.css`; components use only their token names.

### Primary
- **Accent** (`--accent`, its hue `--accent-h`): the one colour of the app. Primary buttons, the selected rail item, links, text selection. `--accent-l` is how light it is under white words, so a primary button still reads (`tokens.test.ts`).
- **Accent Text** (`--accent-text`): the accent as words on a surface, darker in light theme, lighter in dark.
- **Accent Soft** (`--accent-soft`): the accent as a wash, for a selected row or a tinted chip.

### Status
- **Run Blue** (`--st-run`): an agent is working.
- **Wait Amber** (`--st-wait`): waiting on the person.
- **Ok Green** (`--st-ok`): done, nothing left.
- **Fail Red** (`--st-fail`): failed or red CI; also every destructive control.
- **Idle** (`--st-idle`, = fg-3): nothing happening.
Each has a `-text` twin held to its contrast floor on surfaces in both themes (`tokens.test.ts`) (`--st-ok-text` and so on); use the twin for words, the base for dots and marks.

### Lanes
- **Ship Indigo** (`--vital-ship`), **Intent Ochre** (`--vital-intent`), **Understanding Blue** (`--vital-understanding`): the three vitals of a PR or ticket. Each keeps its colour wherever it shows (its tile, its turns in the chat), with `-text` twins held to their contrast floors (`tokens.test.ts`), and `--on-vital` (near-black) for words on a solid lane colour.

### Neutral
- **App Ground** (`--bg-app`): the page, a hair off white or near-black, from the neutral knobs (`--l` in light, `--d` in dark, tinted by `--n-h` and `--n-c`).
- **Surface 1 / Surface 2** (`--surface-1`, `--surface-2`): cards, then what floats on them. White in light; two steps up from the ground in dark.
- **Fill / Fill Strong** (`--fill`, `--fill-strong`): quiet buttons, fields, skeletons, code.
- **Line / Line Strong** (`--line`, `--line-strong`): every hairline.
- **Ink 1 to 4** (`--fg-1` … `--fg-4`): titles, body, secondary, metadata and labels.
- **Terminal** (`--term-bg` and friends): one dark code theme in both modes, for job output and commands.

### Named Rules
**The One Hue Rule.** The page has one accent hue, and it never belongs to a component. A component that wants its own colour is asking for a status or a lane token instead.

**The Meaning Before Colour Rule.** A colour is chosen by what it means (run, wait, ok, fail, a lane), through `tone.ts`, never by its name. No raw palette colour and no literal hex or oklch() in a component; `design.test.ts` fails when one is added.

**The Whisper Rule.** The background aurora (`.grain`, `--aurora`) stays a whisper. It may never rise to something you notice as a gradient; at that point it is the AI-startup glow this room refuses.

## Typography

**Sans:** Inter Variable (with `cv11` and `ss01`), falling back to the system sans. **Mono:** ui-monospace, SF Mono, JetBrains Mono, Menlo. Inter carries everything people read; mono is only for code, commands, SHAs and terminal output.

The scale is small and tight because the room is dense: seven sizes, nothing in between.

### Hierarchy
Each size is a `--fs-*` with its line box `--lh-*` on the 4px grid, read in markup as `text-micro` … `text-title` and
in recipes as `type-*`. Two weights beside regular: `--font-weight-medium` and `--font-weight-semibold`.
- **Title** (`text-title`): the title of a page; one per page at most.
- **Heading** (`text-heading`): a pane's or dialog's title.
- **Reading** (`text-reading`): long text to read, such as a PR body or an agent's explanation (`.prose`).
- **Body** (`text-body`): the default for rows, fields and messages.
- **Small** (`text-small`): buttons, menu items, secondary lines.
- **Meta** (`text-meta`): badges, timestamps, secondary facts; `tabular-nums` wherever numbers change.
- **Micro** (`text-micro`): the smallest, a heading over a group. Its colour is the caller's, usually fg-4.

In the phone app (the window under `--container-mid`; `src/main.tsx` picks) every field is 16px so iOS doesn't zoom on focus.

### Named Rules
**The Seven Sizes Rule.** Text is one of `micro`, `meta`, `small`, `body`, `reading`, `heading`, `title`. A size between two of them is a mistake, not a nuance.

## Layout

- **The frame** (`src/design/frame.css`, sizes in `tokens.css` under "the frame"): the icon rail on the left (`--rail-w`; the labelled sidebar `--side-w` at ultra), a list column (`--list-w`, `--list-w-ultra`), and the detail filling the rest. One height per kind of bar and row (`--head-h`, `--bar-h`, `--pane-head-h`, `--row-h`, `--row-h-sm`, `--row-h-2`), one width per kind of pane, three control heights (`--ctl-sm`, `--ctl-md`, `--ctl-lg`).
- **Four arrangements, by the box a page is in, never the window:** narrow, mid, wide, ultra, at `--container-mid`, `--container-wide`, `--container-ultra` (`@mid:`, `@wide:`, `@ultra:` in markup, `@container` in a stylesheet; the same numbers in `src/design/bands.ts`). A component may have a small threshold of its own on a container it names; a page arrangement changes only at the three.
- **Phone:** a window under `--container-mid` gets the phone app (`src/mobile`, picked in `src/main.tsx`): the rail becomes a bottom bar; the app is one fixed frame whose panes scroll, with no rubber-banding and nothing scrolling sideways.
- **Spacing:** eight steps, `--s-05`, `--s-1`, `--s-15`, `--s-2`, `--s-3`, `--s-4`, `--s-6`, `--s-8`; the number in a name is the Tailwind step, so markup writes the same steps as `p-0.5`, `p-1`, `p-1.5`, `p-2`, `p-3`, `p-4`, `p-6`, `p-8`. The two small ones (`--s-05`, `--s-15`) are for inside a control or a chip: an icon and its label, a mark and its word. A stylesheet writes `var(--s-…)`, never the number (`node scripts/tokenize.mjs <file.css>` shows what a file still has; `--write` replaces the exact matches). Gutters are `--page-pad` and `--pane-pad`. Rows are compact; groups separate with a label and space rather than boxes.
- **Layers:** every `z-index` is a `--z-*` name from the one ordered list in `tokens.css`, bottom to top in four groups: inside one part (`--z-under`, `--z-ground`, `--z-over`, `--z-acts`), on the board's stage (`--z-wires`, `--z-boxes`, `--z-trail`, `--z-links`, `--z-labels`, `--z-head`, `--z-maker`, `--z-pointer`, `--z-bubble`), in a page (`--z-lane`, `--z-dock`, `--z-sheet`), over the whole window (`--z-cursor`, `--z-film`). A new layer is a new name in that list, at its place. Popovers, menus, tips and dialogs are the browser's top layer and take no number.
- **Stable slots:** what loads keeps its height (`Skeleton`), and a slot never appears, vanishes or moves with its content. Hover-revealed controls keep their place while hidden (`reveal`: opacity, never display) and are always shown where there is no hover.

## Composing a page

For an agent putting a page together. One rule a line; each names where it lives and repeats no value.

- A page **must** pick one of the named patterns (`src/next/kit/Pattern.tsx`; drawn by `.pattern` in `src/design/frame.css`) and fill its areas; it **must not** write columns of its own.
- A page **must** have one emphasis: one primary `Button` (the `primary` of `PageHead`, `src/next/kit/PageHead.tsx`); every other action is quiet, ghost, or in its `more` menu.
- Arrangement **must** come from `Stack`, `Cluster`, `Split` and `Grid` (`src/design/layout/`); the gap is theirs, and what stands in them **must not** set an outer margin or a position of its own.
- Every size **must** be a token of `src/design/tokens.css`; a size the scale lacks is a new token, named for its role.
- Loading, empty and failed **must** share the ready state's box: `Slot` (`src/design/Slot.tsx`), with `Skeleton`, `Empty` and `ErrorState` inside it.
- A component **must** read its container (`@mid:` `@wide:` `@ultra:`, `@container`), never the window (`src/design/layout.test.ts` counts what still does).
- The shell places the rail, the list and the chat box (`src/next/NextApp.tsx`, `src/next/shell/`, `src/next/dock/`); a page **must not** place, size or measure any of them.
- What is on a page **must not** move on load, on press or on hover: a button keeps its width while it works (`src/design/Button.tsx`), a control shown on hover keeps its place while hidden (`reveal`).
- A border **must not** be coloured or nested: structure is a tonal step or one hairline (Elevation & Depth).
- A page **should** say it in few words: an icon over a sentence, a row on one line (`ListRow`, `src/next/kit/Row.tsx`).
- An overview screen **must not** scroll the page: it fits its window, and only a pane scrolls inside it.
- A new page, pane or state **must** get a line in `dev/preview/screens.mjs` (`dev/preview/screens.test.ts` fails on one without), and `pnpm verify:ui` **must** end with nothing new or worse. `pnpm verify:sweep` **must** end with no fault: it shows every state the app's registries allow (`dev/preview/matrix.mjs`) at sizes nobody chose, so a new parameter of a page **must** get an axis there.
- A shared part that takes words or a list **should** stand in the kit under awkward content (`src/dev/KitStress.tsx`): it fits any box before a page relies on it.
- The app checks its own layout where it is really used (`src/next/audit/live.ts`): left alone for two seconds, the open page asks itself the screen check's predicates (`src/design/audit/predicates.ts`) once per state and window size, and tells the server what failed. Read it with `pnpm ui:faults [host]` (`GET /api/ui/faults`; kept in the state folder's `ui-faults.json`): the rule, where the app was (`route/view/open/slide/pane/layer/arrangement/level/theme`), the window and zoom, and the parts at fault as `tag.class` with their boxes. It holds no word of a page, so it can be pasted anywhere. Nothing of it shows in the app. A fault read there **should** become a screen in `dev/preview/screens.mjs` at that size before it is fixed.

## Elevation & Depth

Hairline and still. Structure comes from tonal steps (ground → surface 1 → surface 2 → fill) and 1px hairlines; shadow is reserved for what floats above the page.

### Shadow Vocabulary
- **e1, Card** (`--e1`, `shadow-e1`): a card in a list; a hairline with a breath of shadow.
- **e2, Popover** (`--e2`): menus and popovers; the hairline with a soft drop.
- **e3, Dialog** (`--e3`): dialogs, sheets and hover cards.
Light and dark each define their own three.

### Named Rules
**The Only What Floats Rule.** A shadow beyond e1 means the thing is above the page (a popover, a menu, a dialog, a sheet). Something in the page's flow never gets e2 or e3 to look important.

## Shapes

Four corners, nothing else: **chip** (`--r-chip`, `rounded-chip`) for tags, tiny buttons and menu rows; **ctl** (`--r-ctl`) for buttons, fields, rows, vitals, menus; **card** (`--r-card`) for cards; **panel** (`--r-panel`) for dialogs, sheets and the chat box (a bottom sheet rounds only its top, a right sheet only its left). Badges are full pills. Edges are 1px hairlines drawn as inset shadows, so they never change a box's size. Lanes mark a chat turn with a 2px inner rail of the lane's colour on the left.

## Components

### Buttons
Four looks and one meaning each: **primary** is the one thing to do on the page (accent fill, on-accent words, weight 600); **quiet** is everything else (fill, fg-2, to fill-strong and fg-1 on hover); **outline** is a secondary action in a row of settings (inset line-strong hairline, fg-3); **ghost** sits inside dense rows (no ground until hover). Sizes `btn-sm`, default and `btn-lg`, at the three control heights; `btn-icon` is a square exactly as tall as its worded neighbours. `btn-danger` puts the fail tone on any look. Disabled is 40% opacity. A press shows by colour, never by shrinking. While its click is with the server a button keeps its label (for width) under a spinner ring and takes no second click; it then shows done or failed with the reason beside it (`Btn`, `useAct`).

### Confirm (signature)
A destructive or outward button arms on first click: a wash of its colour drains across it for 3 seconds while the label slides up to ask again. Armed from the keyboard, the wash stands still.

### Badges and Chips
A **Badge** says how a thing stands in a word or two ("Ready for you", "failed", "3 open"). Its colour comes from its tone. `soft` (with a wash) asks for the eye: waiting on you, failed. `plain` (words and an icon) is for most states of most rows, so a list isn't a wall of pills. Two fixed heights, so changing the word never changes the row. A Badge that opens something is a **Chip**; one that explains itself on hover is a **StateBadge**.

### Fields
One look everywhere: a 60% fill with an inset hairline, stronger on hover; on focus the ground turns surface-1 and a 2px accent ring (60%) appears. Placeholder in fg-3.

### Cards and Vitals
A **card** is surface-1 at the card radius with e1. A **vital** (signature) is the tile of a PR's or ticket's Ship, Intent or Understanding: a quiet surface with a hairline and a faint tint of its lane colour. It is still at rest and drifts slowly only while something works on it (`vital-busy`). It is dimmer and desaturated until pointed at when not yet assessed (`vital-idle`), and its edge takes its colour when open. It never changes size.

### The Now line and the Next card (signature)
The dock at the foot of a thread: one sentence of who has the move (a dot in its tone, pulsing only while live, the sentence, how long, Stop), over the Next card's directions. Notes there are text, never controls; rows locked while a new plan is made stay at their height, dimmed and inert.

### Menus, Popovers, Tooltips
Menus are surface-2 panels with e2 at the ctl radius; rows are whole-row targets where the keyboard's place looks like hover, plus an inset accent ring on focus-visible. Tooltips invert: the page's ink as ground, words in the ground colour, so they read as a label and not another card. Every popover grows in from its anchor (`--dur`) and fades out faster (`--dur-fast`).

### Shortcuts
Every shortcut is one line in `src/design/shortcuts.ts` (keys, what it does, its verb, its context: everywhere ⊃ list ⊃ item ⊃ board, beside them chat and dialog). To add one: add the line, handle the key where it acts, and give the control `keys={K.id}`; `shortcuts.test.ts` fails on a key shared by two shortcuts that can be live together, on a second verb for a key, on a combination the browser or the system owns, and on a key string written in `src/` that is not in the registry. While ⌘ / Ctrl is held every control shows its key as a small accent tag (`KeyHints.tsx`): an overlay, so nothing moves. The agents strip (`AgentStrip.tsx`) is the content of one grid cell (the dock row of the list column; the rail's foot where there is none) and reads only that cell's width; Alt+↓ / ↑ walk its seats from anywhere, with Shift the agents that wait on you.

### Dialogs and Sheets
The browser's modal `<dialog>`, at the panel radius with e3, over `--backdrop`. Dialogs rise 6px and scale from 0.98; bottom sheets slide up (full width on phones, a centred column wider up); right sheets slide in 24px and fill the window's height.

### Navigation
The rail: icons at `--rail-w`, a labelled sidebar at ultra. In the phone app it is the bottom bar. Switching views crossfades the page (`--dur-fast` out, `--dur` in) while the rail stays still.

### Agents
An agent is named by its task and its domain, with a dot for how it stands; never by a number or a cursor of its own. No surface that is always on screen lists the agents: it says how many need you and counts the rest in one line, at the same height for four agents or four hundred. The full list is a page; looking over them from where you are is a switcher over the page. What an agent is doing is said as facts and counts (the skill it follows, the round, its plan), not as its prose. A change of agent happens in place, with a fade; nothing travels across the screen. The cursor is a pointing device for a tour or guidance only (`dev/overhaul/presence.md`).

### Loading and Working
One spinner: a ring with a gap, 0.7s a turn (1.6s under reduced motion, never stopped, because a stopped spinner looks stuck). Skeletons breathe at the content's own height and stand still under reduced motion. A verb that is happening now can carry a slow shimmer.

## Do's and Don'ts

### Do:
- **Do** use only token names in components (`bg-surface-1`, `text-fg-2`, `text-ok-text`, `rounded-ctl`, `shadow-e2`, `btn-primary`); add a token to `tokens.css` when one is missing.
- **Do** give each page one primary button, and only one: the next action.
- **Do** choose colour by meaning through `tone.ts`, with `-text` twins for words and base tones for dots.
- **Do** keep every slot at its height while it loads, and keep hover-revealed controls in place (opacity, never display).
- **Do** use the three motion lengths: `--dur-fast` (leaving, hover, press), `--dur` (appearing, popovers, a state changing), `--dur-slow` (sheets, pages, travel). Appear with `--ease-out`, leave with `--ease-in`, travel with `--ease-inout`.
- **Do** write spacing as a step (`var(--s-…)` in a stylesheet, `p-1.5` in markup) and a layer as a `--z-*` name; a size or a layer the list lacks is a new token, named for its role.
- **Do** check both light and dark, and the Paper and Midnight palettes, for any new surface.
- **Do** use `tabular-nums` wherever a number updates in place.

### Don't:
- **Don't** look like an AI startup: no glowing gradients, sparkles, glassy hero cards or "magic". The aurora stays at a whisper.
- **Don't** make a Jira wall: no fields, badges and columns at equal weight. Most row states are `plain` badges, not pills.
- **Don't** reskin GitHub. Concierge shows the decision and the record, not GitHub's page again.
- **Don't** build a busy dashboard of KPI tiles, charts and counters for their own sake. A count is honest and moves, or it isn't shown.
- **Don't** use a raw palette colour (`zinc-500`, `emerald-400`), a hex or an oklch() in a component.
- **Don't** add a type size between the seven, or a corner radius beyond chip, ctl, card and panel.
- **Don't** give something in the page's flow an e2 or e3 shadow to make it look important.
- **Don't** animate anything that isn't working, arriving or moving; nothing loops unless work is going on.
- **Don't** shrink a control on press, or let a badge's changing word resize its row.
