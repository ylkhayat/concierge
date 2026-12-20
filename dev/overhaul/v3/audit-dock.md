# Audit: the chat box (dock)

Evidence: `dev/overhaul/v3/shots/dock/` (sweep, dark at 2560/1920/1440/1100/820, light at 1440) and `dev/overhaul/v3/shots/dock/x/` (states the sweep misses). Every claim below names its screenshot. Measurements are pixels read from the screenshots.

Not captured, so not judged: the mention (`@`) menu, the model menu open, the Conductor card, a draft of six lines, a tour mid-flight (the tour script stopped at its first check, only its end frame exists).

## 1. Verdict

1. The box is centred on the whole stage (list + main), so it lines up with nothing: at 2560 its centre is 209px left of the Inbox card's centre, at 1100 it sits half under the list pane.
2. It wears a coloured outline at all times (violet, amber, teal, blue by mode) and holds bordered boxes inside it in Advanced. Both break hard rules.
3. The header row says things twice ("Activity" chip under the Activity tab; "Ask or go" chip beside "Send to: Ask or go") and its controls are four different shapes and sizes.
4. What stacks over it does not share its edges: the board lane is 43px wider at 2560 and starts 405px to the right at 1440; the assistant card and the slash list cover the list pane and the conversation.
5. The agent-watch strip is monospace log text in the corner, a third statement of "agents are working", and reads like debug output. The concept is right; the execution is not premium.

## 2. The target

### 2.1 One axis, one width

The dock belongs to the **main pane** (everything right of the list pane), not to the stage. The list pane runs to the bottom of the window, like Linear's sidebar. One formula places the box, the board lane, the assistant card, the slash list and the conductor card:

```
--dock-w: 800px                      (px, not rem: the lane and the box must resolve to the same number)
--page-pad: 16px narrow, 24px from mid up
--aside-w: the page's right context pane (0 when it has none or it is an icon rail)

column width = min(100% - var(--aside-w) - 2 * var(--page-pad), var(--dock-w))
column left  = (100% - var(--aside-w) - column width) / 2        (of the main pane)
```

Expose it once as a kit class (`.dock-col`) and use it for all five layers. A page's reading column and the Inbox "Start here" card use the same class, so text, lane, card and box share a left and a right edge.

Recommended to the work-page builder: at the wide band show the context aside as the 44px icon rail it already is at 820, and as a full pane only at ultra. Then `--aside-w` is 0 or 44 below 1700 and the box is 800px on every page. If the 260px aside stays at 1440, the formula above still aligns (the box becomes 636px there, on the reading column's edges 497 to 1133).

### 2.2 The box: two rows, fixed height, no header row

Input on top, one toolbar under it (Cursor and Linear's composer). 80px tall at rest; `--dock-h` stays 100px (8 above, 12 below).

```
┌─────────────────────────────────────────────────────────────────────┐
│ Tell the agent…                                                     │  textarea: 14px/22px, padding 12 12 4 12, grows upward to 6 lines
│ [⇄ Pick for me ▾] [✦ Auto ▾] [🔒]      Sent to the agent · Undo  [?] [↑] │  toolbar: 28px controls, 8px gap, padding 0 8 8 8
└─────────────────────────────────────────────────────────────────────┘
  left cluster                           status slot (flex, truncates)   right cluster
```

- Surface: `--surface-1`, 1px `--line`, `--radius-card`, `--e1`. Focus: border `--line-strong` plus the kit's neutral focus ring. No tint, no glow.
- Removed: the mode chip (the tab above already says the mode; the placeholder says it again), the eight `--tint-*` tokens and every `.chat-frame[data-mode]` rule, the "Send to:" prefix.
- Left cluster, each a 28px ghost chip (icon + label + chevron), one component:
  - Send to: label is the pick alone ("Pick for me", "The agent", "Intent", "Understanding", "Conductor"; on a list page "Ask or go"; where there is nothing to choose it is plain text, not a button).
  - Model (Advanced only): ONE chip, "Auto" or "Claude · Sonnet", opening one menu with two sections (provider, then that provider's models). Replaces the two 128px selects.
  - Publish (Advanced only): a 28px icon toggle (lock / arrow-up-right) with a tip.
- Status slot: one line, 12px, `--fg-3`, right aligned, in the toolbar's free middle. It holds, one at a time: "Sent to the agent · change", "Moved to Board · Back", the working line with its clock, the held reason, a routing offer. Nothing else in the app repeats what it says.
- Right cluster: `?` (28px ghost icon, tip lists the keys as key chips) and Send (28px square, `--accent` when there is text, `--fill` with `--fg-4` arrow when empty). Stop takes Send's square: neutral `--fill-strong` with a filled square in `--fg-1`, no red, no outline.
- Answer mode: no extra row. The Send-to chip becomes "↩ Answering" (amber 6px dot before it); its menu holds "Tell the agent something else". The placeholder is the question, truncated to one line; the full question shows as a tip on the chip and is already in the page header and the conversation. The box border stays neutral.
- Held: the box at 60% surface, textarea disabled, placeholder "Can't send right now". Status slot: amber 6px dot + "Offline: the studio is offline" in `--fg-3` + ghost link "Repository settings". No amber text, no amber border.
- Container bands of the box itself (`@container foot`): under 480px the Send-to and model chips show icon + chevron only; under 360px the status slot hides its words and keeps its icon.

### 2.3 What stacks above the box

Bottom to top, all on `.dock-col`, 8px apart, none wider than the box:

```
        ┌──────────────── assistant card (overlay material, --e2) ────────────────┐
        │ answer, 3 lines of 13px/20px, scrolls inside                        [×] │
        │ [PR 104 …] [Fix CI] [Re-run CI]                     $0.0042 · haiku     │
        └──────────────────────────────────────────────────────────────────────────┘
        ┌──────────────── board lane (tour line or next step), 36px ──────────────┐
        │ ◎ Step 2 of 6  ← →                     Merge it                      ⌃ │
        └──────────────────────────────────────────────────────────────────────────┘
        ┌──────────────── the box, 80px ──────────────────────────────────────────┐
```

- The lane is a full rounded card (`--radius-card`), not a tab with square feet glued to the pane's floor. It holds no second primary button: "Post review" lives in the page header only; the lane names the step as a ghost button.
- The card is opaque (`--overlay`), `--e2`, `--radius-card`, and has a 16px scrim-free gap rule: the conversation's scroll padding grows by the card's height while a card is open, so no text shows in the sliver between card and box. Its chips are all ghost; none is primary.
- The slash and mention lists use the kit menu: `--overlay`, `--e2`, max height 320px, rows 32px, the command in 13px sans medium, the hint in `--fg-3`, group heads in 11px, Enter as a key chip on the active row. Width = the box.
- The tour pointer and bubble: the lane, the card and the box are below the board's stage, so they cannot cover them; the bubble must flip above its node when the node's foot is within 48px of the lane's top.

### 2.4 The agent watch

Out of the dock row. One home: a 32px row at the foot of the list pane, sans 12px: `● 3 agents working` (accent 6px dot, pulsing), opening a kit popover of one-line rows (`label · what it is doing · clock`, each opens that item). It replaces the Inbox's "4 agents at work" foot row, which says the same thing. Where there is no list pane (narrow, mid) it is a rail icon above Alerts with a count badge and the same popover. The rail's "Updating" spinner stays the only sync status.

### 2.5 Arrangements

Pane widths at each band (container = the shell's stage). Rail 80, list 380 at wide, 420 at ultra.

```
NARROW  (<700)        rail 56 │ main
                              │ box = main - 32
MID     (700–1099)    rail 80 │ main                                  e.g. 820: box 104..796 (692)
                              │ box = main - 48, lane and card the same
WIDE    (1100–1699)   rail 80 │ list 380 │ main                       e.g. 1440: main 460..1440, box 550..1350 (800)
                              │ ● agents │ [   box 800, centred in main   ]
ULTRA   (>=1700)      rail 84 │ list 420 │ main ............. │ aside  e.g. 2560: main 504..2224, box 964..1764 (800)
                              │ ● agents │ [   box 800, centred in main - aside   ]
```

At 1100 today the main pane is 700px: the box becomes 652px inside it (424..1076) instead of 800px straddling the list. Per screen:

- Inbox / Work with nothing open: box on the same axis as the "Start here" card; Send-to shows "Ask or go" as plain text plus the Conductor entry in its menu.
- PR or ticket, Activity: box on the reading column's edges.
- Board pane: lane directly above the box, same edges; tour line in the lane.
- Check, Stack, Domain, Description, Ticket panes: same box, only the placeholder changes.
- Companion (lane + live pane, `Companion.tsx`): the conversation lane is a fixed 440px at wide and 520px at ultra; the box stays on the main axis under both, it does not move into the lane.

## 3. Fixes, most visible first

| # | What is wrong | Screenshot | Where | Fix |
|---|---|---|---|---|
| 1 | The box is centred on list + main. At 2560 it is 902..1742 while the Inbox card is centred at 1531; at 1440 it is 360..1160 while the text is 497..1133; at 1100 it is 190..990 across the list's border (list ends at 400). | `inbox-2560-dark.png`, `pr-104-activity-1440-dark.png`, `pr-107-stack-1100-dark.png` | `ChatDock` is mounted after the stage in `src/next/NextApp.tsx:1078`; `.dock-row`, `.work-foot-in` in `src/next/work/work.css:1796,1959` | Mount the row in the main pane's column (list pane to full height). Replace `.work-foot-in`'s width/margin with `.dock-col` (2.1). |
| 2 | A coloured outline on the box in every mode and state: violet, amber (Check, and answering), teal (Stack), blue (Board). | `pr-104-check-1920-dark.png`, `pr-107-stack-1100-dark.png`, `x/dockshots/board-1440-dark.png`, `x/longask-1440.png` | `.work-box:focus-within`, `.work-box[data-asking]`, `.chat-frame[data-mode=…]`, `--tint-*` in `work.css:1930-1996`, `tokens.css:124-132`; the box is always focused by `focusDock` | Neutral border and focus ring; delete the tints and `data-mode` rules; Send uses `--accent` only. |
| 3 | The mode chip repeats the tab ("Activity" under Activity) and on lists repeats its neighbour ("Ask or go" · "Send to: Ask or go"). It is a 108px fixed chip, mostly empty. | `inbox-1920-dark.png`, `pr-104-activity-2560-dark.png` | `ModeChip.Provider` in `src/next/work/ChatFrame.tsx`; `.work-mode` in `work.css:2009`; `{mode}` in `NextSteps.tsx:513` | Remove the chip and its context. Mode shows in the placeholder only. |
| 4 | Advanced: two bordered 128px selects ("Auto", a disabled "Sonnet") inside the bordered box, a bare lock, and a `?`: four shapes in one row. At 820 the row is full edge to edge. | `x/asst-adv-1440/pr-done-1440-dark-adv.png`, `x/adv-820.png` | `src/next/work/ModelPick.tsx` (two `Select`, `w-32`); `PublishSwitch`; `.work-controls` | One model chip with one two-section menu; publish as a 28px icon toggle; all on the toolbar's left cluster (2.2). |
| 5 | The board lane does not share the box's edges: 903..1785 against 902..1742 at 2560; 765..1160 against 360..1160 at 1440. It moved sideways during the tour (tour.mjs: `.xb-dock` x 893.8 to 902.2 at 2560, lane buttons +5px at 1440). | `x/adv-board-run-2560.png`, `x/dockshots/board-1440-dark.png`, `x/tour-1440/end-1440-dark-basic.png` | `.xb-dock[data-lane]` in `src/next/work/board.css:2325,2516` (left 0 of the board pane, `max-width: var(--dock-w)` in rem) | Place the lane with `.dock-col` in the main pane, not in the board pane; px width; no transition on its x. |
| 6 | The assistant card and the slash list cover the list pane and the conversation; lines of the conversation show in the gap between the card and the box. | `x/asst-adv-1440/pr-done-1440-dark-adv.png`, `x/asst-adv-1440/slash-1440-dark-adv.png`, `x/asst-basic-820/pr-done-820-dark.png` | `.dock-card`, `.dock-card-in` in `work.css:1825-1850`; `Floating` in `src/ui/Slash.tsx` (inline styles, width of the anchor) | Follows from fix 1 for the list. Card: overlay material, and the open page pads its scroll by the card's height. Slash: kit menu (2.3). |
| 7 | The agent watch: monospace 10.5px log lines under the list, beside the rail's "Updating" and above/below "4 agents at work" and "RUNNING 1". Three statements of one fact. Hidden under 1440 with no other home. | `inbox-1920-dark.png`, `pr-104-activity-1440-dark.png` | `src/next/dock/AgentWatch.tsx`; `.dock-watch*` in `work.css:1805-1820,2400-2490`; the slot in `ChatDock.tsx:394` | Move to the list pane's foot row with a popover (2.4); delete the slot and the mono rules; merge the Inbox foot row into it. |
| 8 | Send is a faint ghost arrow at rest, a filled square when typing; `?` sits on another row and another x; Stop is a red-outlined box with a red square. | `pr-104-activity-1440-dark.png`, `x/asst-adv-1440/slash-1440-dark-adv.png`, `x/adv-board-run-2560.png` | `.work-sendslot`, `.work-keys` in `work.css`; `Btn` at `NextSteps.tsx:608`; the page's `stop` node | One 28px square slot in the toolbar's right cluster for Send and Stop, `?` beside it, same row, same size. Neutral Stop. |
| 9 | Held: amber sentence, an amber link reading "Where it's allowed", and the placeholder repeating it ("Nothing can run here right now"). With a question pending the whole box gets an amber outline. | `x/held-1440.png`, `x/longask-1440.png` | `.work-off` in `work.css:2227`; `off.fix` in `ChatFrame.tsx`; placeholder at `NextSteps.tsx:599` | Status slot: dot + "Offline: <reason>" in `--fg-3` + ghost "Repository settings"; placeholder "Can't send right now"; neutral border. |
| 10 | Two primary buttons on one page: "Post review" in the header and again in the lane; in the card the first chip is a filled violet pill beside the page's "Open it". | `x/dockshots/board-1440-dark.png`, `x/dockshots/board-820-dark.png`, `x/asst-basic-2560/done-2560-dark.png` | the lane's actions (`.xb-dock-acts`, `board.css:2352`); `variant={c.primary ? 'primary' : 'ghost'}` in `AssistantCard.tsx` | Lane and card buttons are ghost. One primary per page: the header's. |
| 11 | The Send-to menu: two of five rows have icons, hints wrap to two lines, the trigger reads "Send to: Pick for me". | `x/sendto-1440.png` | `LanePicker` in `NextSteps.tsx:960-1032` | Icon on every row, hints of at most 40 characters on one line, width 320px, trigger is the pick alone. |
| 12 | Answer mode: a pencil icon with no label switches modes; the question is a truncated header line. | `inbox-item-2560-dark.png`, `x/longask-1440.png` | `BesideAsk` in `ChatFrame.tsx`; `.work-q`, `.work-qpop` | "↩ Answering" chip with the switch in its menu (2.2); delete `.work-qpop`. |
| 13 | The tour bubble is monospace and lies over the node rows next to its target; the lane's tour line shows "odd order tour Step 1 of 1" then an unrelated "Activity" link. | `x/tour-1440/end-1440-dark-basic.png` | bubble and `.xb-tourline` in `board.css` (board builder's area) | Bubble in 13px sans; flip rule of 2.3; tour line holds only the name, the step and the arrows. |
| 14 | The dock row is a darker band than the main pane (light theme shows it most), so the box reads as a footer bar. | `pr-107-activity-1440-light.png` | `.dock-row { background: var(--bg-app) }`, `work.css:1802` | Same background as the main pane; no band. |
| 15 | Type is under the ramp: chips and status at 10.5px, hints 11.5px. | every shot | `--text-micro: 10.5px` etc. in `tokens.css:344-348` | See section 5. |

Also seen while capturing, not design: `dev/preview/assistant.mjs` fails "the slash list has Ask the assistant" in Advanced at 1440; `dev/preview/tour.mjs` fails "the tour starts with the agent's six steps" at all three widths; `SHOT_LS={"level":"advanced"}` does not switch the level (the mock's `/api/config` does).

## 4. Components to extract or unify

- `Composer` (kit): the two-row box (textarea + toolbar with `left`, `status`, `right` slots). Replaces the dock branch of `NextSteps.tsx` (lines 509-632) and its seven contexts (`ModeChip`, `BesideSend`, `InsteadOfSend`, `BesideAsk`, `OffNow`, `ModelSlot`, `ModelBody`) with props. `NextSteps.tsx` is 1032 lines and draws two different composers; split the old design's one (lines 636-705) into its own file.
- `ToolbarChip` (kit): the 28px ghost chip with icon, label, chevron and a menu. Used by Send-to, the model picker, and the answer state.
- `ModelChip`: one chip and one menu from `ModelPick.tsx`'s data (`providersOf`, `modelsOf` stay as they are).
- `IconToggle` (kit, 28px): the publish switch; reuse wherever a two-state icon is drawn.
- `SendButton`: Send, Stop and pending in one 28px square.
- `StatusLine`: the single status slot (note, sent chip, working line, held reason, offer), one line, with one optional action. Replaces `.work-note`, `.work-sent`, `.work-sentrow`, `.work-working`, `.work-off`, `.work-to`.
- `DockColumn` (`.dock-col`): the placement of 2.1, used by the box, `AssistantCard`, `ConductorCard` (`conductor.css:10`), the board lane and the slash list.
- `CommandList`: the slash and mention lists on the kit menu; delete `Floating`'s inline styles in `src/ui/Slash.tsx`.
- `AgentsRow` + popover: from `AgentWatch.tsx` and `watch.ts` (the pure helpers stay), mounted by the list pane and the rail.
- `OverlayCard`: the assistant card and the conductor card share one shell (text, close, foot of ghost chips, meta at the right).

## 5. Needs from the shared foundation

- Type ramp to the spec: micro 11, meta 12, small 13, body 14 (now 10.5 / 11.5 / 12.5 / 13), with tabular numbers on clocks and costs.
- Control heights 24 / 28 / 32 as tokens, and the Button, Select and Menu triggers held to them (the box mixes 24px chips, 36px Send and `Select size="sm"`).
- Three radii only. The box and card use a literal `1rem`, Send `0.75rem`, the lane `0.75rem`; map to `--radius-card` and `--radius-ctl`.
- `--dock-w` in px (800px) and new `--page-pad`, `--aside-w`, plus the `.dock-col` class; `--dock-h` stays 100px.
- One neutral focus ring token (`--focus-ring`) for fields and buttons; remove `--tint-*` and `--on-tint`.
- `--overlay` + `--e2` as the only material for the card, the lane's open state, menus and command lists.
- A status dot primitive (6px; accent, wait, fail, idle; optional pulse) to replace `.dock-watch-dot` and the ad-hoc dots.
- A key-chip primitive for the `?` tip and the command list's Enter mark.
- Container bands for the shell's stage (narrow / mid / wide / ultra) exposed once, so the dock, the lane and the pages switch together and never by viewport media queries (`.dock-watch` and `.dock-row` use `@media` today).
- A reserved scroll-padding hook (`--dock-over`) a page reads to keep its last lines clear of an open card.
