---
name: Concierge
description: A quiet control room for AI coding agents, where the person only decides.
colors:
  accent-review: "oklch(0.56 0.2 293)"
  accent-ship: "oklch(0.56 0.2 55)"
  accent-product: "oklch(0.515 0.2 150)"
  accent-design: "oklch(0.56 0.2 335)"
  bg-app-light: "oklch(0.975 0.0078 265)"
  bg-app-dark: "oklch(0.225 0.013 265)"
  surface-1-light: "oklch(1 0 0)"
  surface-1-dark: "oklch(0.26 0.013 265)"
  fill-light: "oklch(0.955 0.0108 265)"
  fg-1-light: "oklch(0.22 0.01 265)"
  fg-2-light: "oklch(0.42 0.01 265)"
  fg-3-light: "oklch(0.53 0.01 265)"
  fg-4-light: "oklch(0.63 0.008 265)"
  fg-1-dark: "oklch(0.9 0.006 265)"
  fg-2-dark: "oklch(0.78 0.008 265)"
  status-run: "oklch(0.66 0.15 250)"
  status-wait: "oklch(0.76 0.15 75)"
  status-ok: "oklch(0.70 0.15 155)"
  status-fail: "oklch(0.64 0.20 25)"
  vital-ship: "oklch(0.62 0.2 276)"
  vital-intent: "oklch(0.65 0.155 70)"
  vital-understanding: "oklch(0.62 0.17 230)"
  term-bg: "oklch(0.19 0.014 265)"
  on-accent-light: "oklch(0.99 0 0)"
typography:
  display:
    fontFamily: "Inter Variable, Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 600
    letterSpacing: "-0.022em"
  title:
    fontFamily: "Inter Variable, Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    letterSpacing: "-0.014em"
  reading:
    fontFamily: "Inter Variable, Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "14.5px"
    fontWeight: 400
    lineHeight: 1.65
  body:
    fontFamily: "Inter Variable, Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
  small:
    fontFamily: "Inter Variable, Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 500
  meta:
    fontFamily: "Inter Variable, Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "11.5px"
    fontWeight: 500
  label:
    fontFamily: "Inter Variable, Inter, ui-sans-serif, system-ui, sans-serif"
    fontSize: "10.5px"
    fontWeight: 600
    letterSpacing: "0.07em"
  mono:
    fontFamily: "ui-monospace, SF Mono, JetBrains Mono, Menlo, monospace"
    fontSize: "0.86em"
rounded:
  chip: "6px"
  ctl: "10px"
  card: "14px"
  panel: "20px"
components:
  button-primary:
    backgroundColor: "{colors.accent-review}"
    textColor: "{colors.on-accent-light}"
    typography: "{typography.small}"
    rounded: "{rounded.ctl}"
    padding: "6px 12px"
  button-quiet:
    backgroundColor: "{colors.fill-light}"
    textColor: "{colors.fg-2-light}"
    typography: "{typography.small}"
    rounded: "{rounded.ctl}"
    padding: "6px 12px"
  button-outline:
    textColor: "{colors.fg-3-light}"
    typography: "{typography.small}"
    rounded: "{rounded.ctl}"
    padding: "6px 10px"
  button-ghost:
    textColor: "{colors.fg-3-light}"
    typography: "{typography.small}"
    rounded: "{rounded.ctl}"
    padding: "6px 10px"
  field:
    typography: "{typography.body}"
    rounded: "{rounded.ctl}"
    padding: "6px 12px"
  card:
    backgroundColor: "{colors.surface-1-light}"
    rounded: "{rounded.card}"
  badge:
    typography: "{typography.meta}"
    height: "20px"
    padding: "0 6px"
  menu-item:
    textColor: "{colors.fg-2-light}"
    typography: "{typography.small}"
    rounded: "{rounded.chip}"
    padding: "6px 8px"
---

# Design System: Concierge

## Overview

**Creative North Star: "The Quiet Control Room"**

Concierge is a room where machines work and a person watches. The instruments are calm: neutral surfaces with a faint cool tint, hairline edges, small precise type. Most of the time nothing on the screen asks for attention, and that is the point. Colour and motion are signals, not decoration: they appear when something needs the person (a decision, a failure, a fix waiting for Publish) or when something is moving (a run working, a panel arriving), and they go quiet again when it settles.

The room is used all day, beside an editor and on a phone, so it is dense without being crowded. Every page has one clear next action and lets the rest recede. Most views have their own accent hue (violet for Review, amber-orange for Ship, teal for Standup, green for the Product role, magenta for the Design role), and the hue eases across the whole app when the person moves between them, so where you are is felt before it is read.

It is not an AI-startup page: no glowing gradients, sparkles, glassy hero cards or "magic". It is not Jira: no walls of fields and badges with no hierarchy. It is not a reskinned GitHub, and it is not a dashboard of KPI tiles and counters for their own sake.

**Key Characteristics:**
- Neutral, faintly cool-tinted surfaces in light and dark, plus three palettes (default, Midnight, Paper).
- One accent hue at a time, set by the view or role, never by a component.
- Status colours with one meaning each, used for words and dots far more than for fills.
- Hairlines and tonal steps for structure; shadow only for what floats.
- Seven type sizes and nothing between them; Inter throughout, mono for code and commands.
- Motion that means work or continuity, three lengths, off for reduced motion except the spinner.

## Colors

A tinted-neutral room with one accent hue per view and a small, strict set of status colours. All values are OKLCH, defined once in `src/design/tokens.css`; components use only their token names.

### Primary
- **View Accent** (`--accent`, oklch(0.56 0.2 hue)): the one colour of the place you are in. Primary buttons, the selected rail item, focus rings, links, text selection. Its hue comes from the view or role: Review violet (293), Ship amber-orange (55), Read and Focus blue-violet (268), Standup teal (185), a repository's codebase map blue (235), Product role green (150), Design role magenta (335). Greens, teals and blues set `--accent-l` lower so white words on a primary button still read.
- **Accent Text** (`--accent-text`): the accent as words on a surface, darker in light theme, lighter in dark.
- **Accent Soft** (`--accent-soft`): the accent at 10% (16% in dark), for a selected row or a tinted chip.

### Status
- **Run Blue** (`--st-run`, oklch(0.66 0.15 250)): an agent is working.
- **Wait Amber** (`--st-wait`, oklch(0.76 0.15 75)): waiting on the person.
- **Ok Green** (`--st-ok`, oklch(0.70 0.15 155)): done, nothing left.
- **Fail Red** (`--st-fail`, oklch(0.64 0.20 25)): failed or red CI; also every destructive control.
- **Idle** (`--st-idle`, = fg-3): nothing happening.
Each has a `-text` twin tuned to 4.5:1 on surfaces in both themes (`--st-ok-text` and so on); use the twin for words, the base for dots and marks.

### Lanes
- **Ship Indigo** (`--vital-ship`), **Intent Ochre** (`--vital-intent`), **Understanding Blue** (`--vital-understanding`): the three vitals of a PR or ticket. Each keeps its colour wherever it shows (its tile, its turns in the chat), with `-text` twins held to 3:1 as a mark and 4.5:1 as text, and `--on-vital` (near-black) for words on a solid lane colour.

### Neutral
- **App Ground** (`--bg-app`): the page, a hair off white (L 0.975) or a deep slate (L 0.225), tinted at hue 265.
- **Surface 1 / Surface 2** (`--surface-1`, `--surface-2`): cards, then what floats on them. White in light; two steps up from the ground in dark.
- **Fill / Fill Strong** (`--fill`, `--fill-strong`): quiet buttons, fields, skeletons, code.
- **Line / Line Strong** (`--line` 8%, `--line-strong` 14% ink): every hairline.
- **Ink 1 to 4** (`--fg-1` … `--fg-4`): titles, body, secondary, metadata and labels.
- **Terminal** (`--term-bg` and friends): one dark code theme in both modes, for job output and commands.

### Named Rules
**The One Hue Rule.** At any moment the page has one accent hue, and it belongs to the view or role, never to a component. A component that wants its own colour is asking for a status or a lane token instead.

**The Meaning Before Colour Rule.** A colour is chosen by what it means (run, wait, ok, fail, a lane), through `tone.ts`, never by its name. No raw palette colour and no literal hex or oklch() in a component; `design.test.ts` fails when one is added.

**The Whisper Rule.** The background aurora (`.grain`, accent radial washes at 6% opacity, plus grain in dark) stays a whisper. It may never rise to something you notice as a gradient; at that point it is the AI-startup glow this room refuses.

## Typography

**Sans:** Inter Variable (with `cv11` and `ss01`), falling back to the system sans. **Mono:** ui-monospace, SF Mono, JetBrains Mono, Menlo. Inter carries everything people read; mono is only for code, commands, SHAs and terminal output.

The scale is small and tight because the room is dense: seven sizes, nothing in between.

### Hierarchy
- **Display** (600, 24px, −0.022em): the title of a page; one per page at most.
- **Title** (600, 18px, −0.014em): a panel's or dialog's title.
- **Reading** (400, 14.5px): long text to read, such as a PR body or an agent's explanation (`.prose` runs 13px at 1.65 line height).
- **Body** (400, 13px): the default for rows, fields and messages.
- **Small** (500–600, 12.5px): buttons, menu items, the Now line.
- **Meta** (500, 11.5px): badges, timestamps, secondary facts; `tabular-nums` wherever numbers change.
- **Label** (600, 10.5px, uppercase, 0.07em tracking): a small-caps heading over a group ("MODE"). Its colour is the caller's, usually fg-4.

On phones every field is 16px so iOS doesn't zoom on focus.

### Named Rules
**The Seven Sizes Rule.** Text is one of `micro`, `meta`, `small`, `body`, `reading`, `title`, `display`. A size between two of them is a mistake, not a nuance.

## Layout

- **Desktop:** a rail on the left (60px collapsed, 232px wide), a list column (320px, 360px from 2xl), and the detail filling the rest. The rail sits on `--bg-rail`, translucent over the ground.
- **Phone (under 768px, `md`):** the rail becomes a bottom bar (58px plus the safe area, `surface-2` at 90% with a blur); the app is one fixed frame whose panes scroll, with no rubber-banding and nothing scrolling sideways.
- **Spacing:** Tailwind's 4px scale; controls pad 6px × 12px (`btn-sm` 4px × 10px, `btn-lg` 8px × 16px). Rows are compact; groups separate with a label and space rather than boxes.
- **Stable slots:** what loads keeps its height (`Skeleton`), and a slot never appears, vanishes or moves with its content. Hover-revealed controls keep their place while hidden (`reveal`: opacity, never display) and are always shown where there is no hover.

## Elevation & Depth

Hairline and still. Structure comes from tonal steps (ground → surface 1 → surface 2 → fill) and 1px hairlines; shadow is reserved for what floats above the page.

### Shadow Vocabulary
- **e1, Card** (`0 0 0 1px var(--line), 0 1px 2px oklch(0.3 0.04 265 / 0.08), inset 0 1px 0 oklch(1 0 0 / 0.9)`): a card in a list; mostly a hairline with the faintest lift.
- **e2, Popover** (`0 0 0 1px var(--line-strong), 0 8px 24px -8px oklch(0 0 0 / 0.22), 0 2px 6px oklch(0 0 0 / 0.08)`): menus and popovers.
- **e3, Dialog** (`0 0 0 1px var(--line-strong), 0 24px 64px -16px oklch(0 0 0 / 0.35)`): dialogs, sheets and hover cards.
Dark theme deepens each and adds a 5% white inset top edge.

### Named Rules
**The Only What Floats Rule.** A shadow beyond e1 means the thing is above the page (a popover, a menu, a dialog, a sheet). Something in the page's flow never gets e2 or e3 to look important.

## Shapes

Four corners, nothing else: **chip** (6px) for tags, tiny buttons and menu rows; **ctl** (10px) for buttons, fields, rows, vitals, menus; **card** (14px) for cards; **panel** (20px) for dialogs and sheets (a bottom sheet rounds only its top, a right sheet only its left). Badges are full pills. Edges are 1px hairlines drawn as inset shadows, so they never change a box's size. Lanes mark a chat turn with a 2px inner rail of the lane's colour on the left.

## Components

### Buttons
Four looks and one meaning each: **primary** is the one thing to do on the page (accent fill, on-accent words, weight 600); **quiet** is everything else (fill, fg-2, to fill-strong and fg-1 on hover); **outline** is a secondary action in a row of settings (inset line-strong hairline, fg-3); **ghost** sits inside dense rows (no ground until hover). Sizes `btn-sm`, default and `btn-lg`; `btn-icon` is a square exactly as tall as its worded neighbours. `btn-danger` puts the fail tone on any look. Disabled is 40% opacity. A press shows by colour, never by shrinking. While its click is with the server a button keeps its label (for width) under a spinner ring and takes no second click; it then shows done or failed with the reason beside it (`Btn`, `useAct`).

### Confirm (signature)
A destructive or outward button arms on first click: a wash of its colour drains across it for 3 seconds while the label slides up to ask again. Armed from the keyboard, the wash stands still.

### Badges and Chips
A **Badge** says how a thing stands in a word or two ("Ready for you", "failed", "3 open"). Its colour comes from its tone. `soft` (with a wash) asks for the eye: waiting on you, failed. `plain` (words and an icon) is for most states of most rows, so a list isn't a wall of pills. Two fixed heights (16px and 20px), so changing the word never changes the row. A Badge that opens something is a **Chip**; one that explains itself on hover is a **StateBadge**.

### Fields
One look everywhere: a 60% fill with an inset hairline, stronger on hover; on focus the ground turns surface-1 and a 2px accent ring (60%) appears. Placeholder in fg-3.

### Cards and Vitals
A **card** is surface-1 at the card radius with e1. A **vital** (signature) is the tile of a PR's or ticket's Ship, Intent or Understanding: a quiet surface with a hairline and a faint tint of its lane colour. It is still at rest and drifts slowly only while something works on it (`vital-busy`). It is dimmer and desaturated until pointed at when not yet assessed (`vital-idle`), and its edge takes its colour when open. It never changes size.

### The Now line and the Next card (signature)
The dock at the foot of a thread: one sentence of who has the move (a dot in its tone, pulsing only while live, the sentence, how long, Stop), over the Next card's directions. Notes there are text, never controls; rows locked while a new plan is made stay at their height, dimmed and inert.

### Menus, Popovers, Tooltips
Menus are surface-2 panels with e2 at the ctl radius; rows are whole-row targets where the keyboard's place looks like hover, plus an inset accent ring on focus-visible. Tooltips invert: the page's ink as ground, words in the ground colour, so they read as a label and not another card. Every popover grows in from its anchor (160ms) and fades out faster (120ms).

### Dialogs and Sheets
The browser's modal `<dialog>`, at the panel radius with e3, over a 45% slate backdrop. Dialogs rise 6px and scale from 0.98; bottom sheets slide up (full width on phones, a centred column wider up); right sheets slide in 24px and fill the window's height.

### Navigation
The rail: role switch at the top, then the views, each its own hue; collapses to icons at 60px. On phones it is the bottom bar. Switching views crossfades the page (120ms out, 180ms in) while the rail stays still, and the accent eases to the new hue over 420ms.

### Loading and Working
One spinner: a ring with a gap, 0.7s a turn (1.6s under reduced motion, never stopped, because a stopped spinner looks stuck). Skeletons breathe at the content's own height and stand still under reduced motion. A verb that is happening now can carry a slow shimmer.

## Do's and Don'ts

### Do:
- **Do** use only token names in components (`bg-surface-1`, `text-fg-2`, `text-ok-text`, `rounded-ctl`, `shadow-e2`, `btn-primary`); add a token to `tokens.css` when one is missing.
- **Do** give each page one primary button, and only one: the next action.
- **Do** choose colour by meaning through `tone.ts`, with `-text` twins for words and base tones for dots.
- **Do** keep every slot at its height while it loads, and keep hover-revealed controls in place (opacity, never display).
- **Do** use the three motion lengths: 120ms (leaving, hover, press), 180ms (appearing, popovers), 320ms (sheets, pages, travel). Appear with ease-out, leave with ease-in, travel with ease-inout.
- **Do** check both light and dark, and the Paper and Midnight palettes, for any new surface.
- **Do** use `tabular-nums` wherever a number updates in place.

### Don't:
- **Don't** look like an AI startup: no glowing gradients, sparkles, glassy hero cards or "magic". The aurora stays at a whisper (6%).
- **Don't** make a Jira wall: no fields, badges and columns at equal weight. Most row states are `plain` badges, not pills.
- **Don't** reskin GitHub. Concierge shows the decision and the record, not GitHub's page again.
- **Don't** build a busy dashboard of KPI tiles, charts and counters for their own sake. A count is honest and moves, or it isn't shown.
- **Don't** use a raw palette colour (`zinc-500`, `emerald-400`), a hex or an oklch() in a component.
- **Don't** add a type size between the seven, or a corner radius beyond chip, ctl, card and panel.
- **Don't** give something in the page's flow an e2 or e3 shadow to make it look important.
- **Don't** animate anything that isn't working, arriving or moving; nothing loops unless work is going on.
- **Don't** shrink a control on press, or let a badge's changing word resize its row.
