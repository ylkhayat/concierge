# Audit: Settings, Standup, Agents, Skills, Codebase, Design mode

Captured 2026-12-20 against the mock (`MOCK_MS=250 MOCK_LIST=12`), new design, at 2560 / 1920 / 1440 / 1100 / 820, dark, plus light at 1440.
Shots are under `dev/overhaul/v3/shots/views/` (paths below are relative to it):

- `*.png`, `sheet-*.png`: the sweep as asked. It runs in **Basic**, so `agents*`, `skills`, `codebase` there show the Inbox (Basic redirects them, `NextApp.tsx:415`). Not a bug, but those files are not evidence for these screens.
- `adv/`: the same sweep with the mock in Advanced (`POST /config {level:'advanced'}`). `adv/codebase-map-*.png` are with `MOCK_CODEBASE=1`.
- `settings/adv-<tab>-<width>.png`: every Settings page in Advanced at 2560 / 1440 / 820.
- `states/`: open rows, menus, the Summary dialog, search with text, light theme, Basic, 1100.

Caveats: the first capture of each sweep is the boot splash (`agents-2560-dark.png`; retaken in `adv/`). Single shots made with `shot.mjs` are 913px tall, not 1000 (window chrome). Not captured: a tour playing, Standup empty/failed, Agents empty, Design tokens, the account detail page (my press landed on the model picker instead). Console was clean on every capture in my area.

## 1. Verdict

1. The pieces are tidy at 1440 and nothing in my area overlaps at 820 or 1100, but no screen has a wide arrangement: at 2560 every page is its 1440 layout pinned left or centred, with 900 to 1150px of dead ground.
2. Settings reads as a different app: a 24px page title outside the 56px header band, a 400px nav for 13 short labels, prose under every heading, cards inside cards, and three looks for one segmented control.
3. Status is said several times per page (Agents: header sentence, Overview "By state", Machines list, machine cards, and the rail's slot), which is the status dashboard the spec forbids.
4. Colour is used as outline and stripe (run nodes, the amber Accounts notice, Standup row bars, the Design chat frame) where the rules allow only dots, icons and badges.
5. Real defects, small in number: the Settings search results draw under the Basic/Advanced switch, Agents run titles vanish at 1100, the Standup Summary is a modal for one sentence, "24 folders on undefined".

## 2. The target

Shared frame for every screen below (the builder should make this one component, see section 4):

```
rail 80 | page ------------------------------------------------------------
        | PageHead  h-14 (56px): title 18/600 · one muted sentence · [filter] [1 primary] [...]
        | body: panes, each with its own scroll; pane heads are h-10 (40px), hairline below
        | dock (the chat box, --dock-w, centred on the page, unchanged)
```

Container widths are of the page area (window minus the 80px rail): narrow <700, mid 700 to 1099, wide 1100 to 1699, ultra >=1700.
Pane tokens used below: `--pane-nav: 240px`, `--pane-list: 320px` (360 at ultra), `--pane-side: 380px` (420 at ultra), `--measure: 72ch`, `--form-w: 720px`.

### 2.1 Settings (all pages)

Linear's settings: a narrow nav, a centred form column with a small title, rows of label left and control right, no card chrome.

```
narrow (<700)                 mid (700-1099)
+--------------------------+  +-------+---------------------------------+
| <- Settings   [search]   |  | nav   | PageHead: Workspaces            |
| Basic|Advanced           |  | 208   +---------------------------------+
| WORK                     |  |       | form column, 100% - 2x24 pad    |
|  How it works            |  |       | section label (12, caps off)    |
|  ...                     |  |       | row 44: label ......... control |
| (a page replaces the     |  |       | row 44: label ......... control |
|  list; <- returns)       |  |       |                                 |
+--------------------------+  +-------+---------------------------------+

wide (1100-1699)                       ultra (>=1700)
+--------+--------------------------+  +--------+----------------------+-----------------+
| nav    | PageHead                 |  | nav    | PageHead             |                 |
| 240    +--------------------------+  | 240    +----------------------+ context 380     |
|        |   form column 720,       |  |        | form column 720,     | (page's own:    |
|        |   LEFT edge at 32px      |  |        | left edge at 48px    |  see table)     |
|        |   from the nav           |  |        |                      |                 |
+--------+--------------------------+  +--------+----------------------+-----------------+
```

- Nav: 240px fixed at wide and ultra (208 at mid), not `clamp(320px, 28%, 400px)`. Rows 32px, icon 16, label 13. "Settings" in the h-14 band with the search as an icon button that expands (or Cmd+K scope); the Basic/Advanced switch moves to the bottom of the nav (it is a mode, not a filter), 28px tall.
- Page title moves into a real `PageHead` (18px, h-14), level with "Settings". The hint sentence becomes the PageHead's muted subtitle, one line, truncated; the second intro paragraph on Workspaces and Integrations is deleted (keep its facts as an info tip on the title).
- Form column: 720px, left aligned to the pane with 32px (wide) / 48px (ultra) inset, not `mx-auto max-w-[880px]`. Left alignment keeps one shared edge with the PageHead title at every width.
- Sections: a 12px/500 muted label, then rows separated by hairlines directly on the page ground. No `card` around a group, no box inside it. Row = 44px min, label 13/500 + optional 12px muted second line (max one line; longer text goes to an info tip), control right aligned, 28px controls.
- Ultra context pane (380px, hairline left, same ground), per page:

| Page | Form column | Ultra context pane |
| --- | --- | --- |
| Workspaces | workspace switch (segmented), repo rows; a repo opens in place | the open repo's settings (Account, Visuals, Start in, Ship as one PR, Map) instead of expanding the row |
| Accounts | "Who does what" matrix, then account rows | the open account (models, machines, sign-in) instead of a separate page |
| Integrations | GitHub / Linear / Agent tools as three sections on one page (drop the tabs: each has 1 to 3 rows) | none: column stays 720 |
| Spend | one account switch, two meters as rows, three numbers as one inline row, "By day" chart | the chart (by day) and the three totals move here; rows stay left |
| Preferences | Theme, Palette, Texture, Size, Opening things | none |
| About | Setup rows, then Keyboard as a 2-col list | Keyboard list moves here (it is reference) |
| How it works | role switch in the PageHead; features as rows with the skill picker right | none |
| Workflows | 4 workflows as rows: name + trigger sentence, command chip, account, [Change] ghost | none |
| Skills | one section "Sources" with the add field as its last row; Organization as a second section (drop the 2-tab switch) | none |
| Limits | Runs, Budgets, Allowed tools as rows | none |
| Planning | chip groups, one row each (label left 160px, chips right) | none |
| Machines | sub tabs stay (5 real contexts) but as the PageHead's tabs; machine table | the picked machine's CPU / memory / disk meters, replacing the 4 bordered tiles |

- Removed everywhere: the `rise-in` animation on page change (content moves after it is drawn; use opacity 120ms), coloured notice outlines, the "In Advanced: How it works, Roles, ..." paragraph (replace with one muted row "7 more in Advanced" that switches; "Roles" has no page and must not be named).
- Basic: the "Kept from Advanced" bar becomes one muted row at the top of the nav ("8 custom settings", opens a menu), not a card above every page's content.

### 2.2 Standup

```
narrow / mid (<1100)                    wide (1100-1699)
+------------------------------------+  +-----------+-----------+-----------+
| Standup  < Mon 21 Dec v >   [Copy v]|  | Since Fri 5| Blocked 1 | Today 3   |
| [Since Fri 5 | Blocked 1 | Today 3] |  | rows 32    | rows 32   | rows 32   |
| one column, rows 36                 |  | 3 equal columns, hairline between, |
|                                     |  | no card boxes, full page width     |
+------------------------------------+  +-----------+-----------+-----------+

ultra (>=1700)
+-------------+-------------+-------------+--------------------------+
| Since Fri 5 | Blocked 1   | Today 3     | Summary (420)            |
| each column min 360, max 520            | the written summary, or  |
| columns take 1fr of what is left        | "Not written yet" + Write|
+-------------+-------------+-------------+--------------------------+
```

- Columns are panes divided by hairlines on the page ground, not three bordered cards; the `max-w-350` cap goes. At mid (700 to 1099) use the segmented switch + one column as today at 820 (three 300px columns truncate titles at 1100: `adv/standup-1100-dark.png`).
- Summary: a pane at ultra, a 420px side sheet at wide, and at narrow/mid a fourth segment of the switch. Never a centred modal.
- Header: one split button `Copy` with a caret menu (Copy as text / Copy as Markdown). Remove the separate `Summary` button at ultra (the pane is there) and the `...` menu that holds a single item.
- Rows: remove the project colour bar; show the project as a 6px dot before the id at the right, in the muted id column. "Blocked" heading in normal text colour with a small red dot, count in tabular muted.
- Sub-group heads (Merged, Opened, Reviewed...): 28px, icon in muted grey (colour only on Blocked's icon).

### 2.3 Agents (list, many, open)

```
narrow (<700): rows only, no wires           mid (700-1099)
+------------------------------+             +---------------------------------------+
| Agents           [filter] ...|             | Agents            [filter]        ... |
| macbookpro 2/4  oo..         |             | machines strip (1 line, chips)        |
| o #6001 Pause a seat...  1h  |             | graph: agents col + 1 kid col,        |
|   2 helpers · 3 commands     |             | fit to width; inspector = sheet 380   |
| o #5970 Seat export      24m |             | over the right edge, graph NOT dimmed |
+------------------------------+             +---------------------------------------+

wide (1100-1699)                              ultra (>=1700)
+-----------------------------+----------+    +--------------------------------+---------+----------+
| graph, fit to pane:         | inspector|    | graph: columns grow to their   | activity| inspector|
| machines 200 | agents 1fr   | 380      |    | max, then the graph is CENTRED | 360     | 420      |
| (min 280, max 420) | kids   | (only    |    | in its pane; with >18 runs it  | (last   | (selected|
| 220 each                    | when one |    | wraps into 2 machine columns   | steps of| run, or  |
|                             | is picked)|   |                                | all)    | nothing) |
+-----------------------------+----------+    +--------------------------------+---------+----------+
```

- Nothing selected: no "Overview" pane. The inspector pane is closed and the graph takes the width (wide), or shows the live activity feed only (ultra). "By state" counts become the filter: five small toggle chips in the PageHead (`Needs you 3`, `Working 3`, ...), which is where a control belongs. The Machines list and the icon legend are deleted (machines are already drawn at the left; the legend goes to the `?` tip).
- PageHead sentence keeps only what is wrong ("1 failed · 1 asks you"), nothing when all is well. The rail's quiet slot already lists the running three.
- Nodes: one border colour (`--line`) for every run, command and machine. State is the 8px dot only; a failed run adds the `failed` badge, not a red outline; selected = `--line-strong` + `bg-fill`. Wires keep their tone.
- Graph column widths (`graph.ts` `SPEC`): raise the maxima so 2560 is used: `mW [168, 260]`, `aW [240, 520]`, `kW [160, 320]`; and raise the agents column's minimum to 240 so a title never collapses to nothing. When the graph is still narrower than its pane, centre it horizontally (or wrap machines into two columns at >18 runs) instead of pinning it left.
- Many: at more than the pane's height the canvas scrolls (one scroll region) with a 24px bottom fade; today the last rows are cut by the dock (`adv/agents-many-2560-dark.png`).
- Inspector open: actions row = one primary (`Open the pull request`), `Stop` as ghost, the rest in `...`. Terminals: one bordered terminal block, not a box per command inside the pane.

### 2.4 Skills

```
narrow (<700)            mid (700-1099)                wide (1100-1699)
list only; a skill is    +--------+----------------+   +--------+---------------------------+
a page with <- back.     | list   | detail, 1 col  |   | list   | detail 2 cols:            |
Overview is the first    | 280    | stats 2x2      |   | 320    | stats row (4) full width  |
row and opens too.       |        |                |   |        | score bars | runs per day |
                         +--------+----------------+   +--------+---------------------------+

ultra (>=1700)
+--------+---------------------------------------------+----------------------+
| list   | detail 2 cols (each max 640):               | What to change (420) |
| 360    | stats row; score | runs/day; tokens | moving| suggestions, Suggest |
|        |                                             | improvements, Remove |
+--------+---------------------------------------------+----------------------+
```

- List pane: one control row (owner filter as a segmented switch; Sort as a single `Sort: Runs v` menu button, not a second 4-way switch). Period (7d/30d/90d) moves to the detail PageHead where the charts are. Rows 44px, two lines.
- Detail: charts in a 2-column grid from wide up (each cell min 420, max 640) instead of one 900px column; the "Show" disclosures are open by default when there is room (ultra).
- `Remove` sits in the detail's PageHead beside the title as a ghost in the `...` menu, not 1100px away at the window edge.
- Bars: one accent hue; green/red only for the score dot and badge. The health bar's three colours stay (it is a meter) but 4px tall.

### 2.5 Codebase

```
narrow / mid                       wide                            ultra
+------------------------------+   +------------------------+----+ +------+----------------------+--------+
| Codebase acme/app  [B|T] [Q] |   | PageHead: title, repo, |    | | repos| map, fit to pane     | folder |
| map, fit to pane, pan/zoom   |   | [Business|Technical],  |    | | 240  | (scale up to 1.5x)   | 380    |
| folder opens as bottom sheet |   | search, ...            |    | |      |                      |        |
+------------------------------+   | map, fit to pane       |side| +------+----------------------+--------+
                                   +------------------------+380 |
```

- One header band: the Business/Technical switch and the search move into the PageHead (today: title band + tools band + notice band = 160px before the map). The "needs redrawing" notice becomes a small amber dot + "Redraw" ghost button in the PageHead with the sentence in its tip.
- The map fits its pane on load and on resize (scale up to 1.5x at ultra; today three boxes float in a 2470px field at 1x).
- A folder opens in a side pane (wide/ultra) or bottom sheet, replacing "double-click a box to open it in place"; the hint line at the bottom right is deleted (the `?` tip says it).
- Node: the "INSIDE" list is rows on the node's own surface under a hairline, not a box holding a box. Ground: the Board's dotted ground at the Board's contrast (it is nearly invisible here).
- Repo list at ultra only when there is more than one repository.

### 2.6 Design mode

```
narrow / mid                  wide (1100-1699)                      ultra (>=1700)
list, then a page with <-     +--------+------------------------+   +--------+---------------------------+--------------+
captures in 1 col (narrow)    | list   | PageHead               |   | list   | captures grid, columns of  | Conversation |
or 2 cols (mid)               | 320    | captures grid:         |   | 360    | min 480, auto-fill, the    | 420          |
                              |        | auto-fill, min 420     |   |        | whole pane                 |              |
                              +--------+------------------------+   +--------+---------------------------+--------------+
```

- Captures grid: `repeat(auto-fill, minmax(420px, 1fr))` across the pane; drop `max-w-5xl`. At 2560 that is 3 components across instead of 2 plus a 500px gap.
- Before/After: one frame per pair with a hairline between the two images and the labels above, not two bordered cards each holding a white image.
- The map (`states/design-map-2560.png`): the bordered canvas card goes; the components list is a pane (240), screens are a grid `auto-fill minmax(240px, 1fr)`, zoom control in the PageHead.
- Status once: "Captured for its latest commit" lives in the PageHead only (it is also on the list row today; keep a green dot there).
- Conversation pane: at ultra only when it has content or the box is focused; empty, it is one muted line inside the pane head, not a 480px empty column.
- The chat box keeps its mode tint as a fill tint on the label chip; the full orange outline goes (same rule as cards).

## 3. Fix list, most visible first

| # | What is wrong | Shot | Where | Fix |
| --- | --- | --- | --- | --- |
| 1 | Settings at 2560: 420px nav, then 600px empty, an 860px column, 600px empty | `settings/adv-repos-2560.png`, `settings/adv-spend-2560.png` | `src/next/NextApp.tsx:930` (`--settings-nav: clamp(320px, 28%, 400px)`), `src/components/Settings.tsx:479` (`mx-auto max-w-[880px]`) | Nav 240px; form column 720px left aligned; ultra context pane 380px per the table in 2.1 |
| 2 | Agents at 2560: graph is 800 to 1070px wide in a 2070px pane, rest empty; with a run open, 950px blank between graph and inspector | `adv/agents-2560-dark.png`, `adv/agents-open-2560-dark.png`, `adv/agents-many-2560-dark.png` | `src/next/agents/graph.ts:105-107` (`SPEC` maxima `mW 236, aW 340, kW 240`), layout at `:440-452` | Raise maxima (260 / 520 / 320), centre the graph in its pane, add the ultra activity pane |
| 3 | Standup at 2560: three cards capped at 1470px, 900px empty right; cards are boxes on a page of boxes | `adv/standup-2560-dark.png` | `src/next/standup/Standup.tsx:323` (`max-w-350`), column chrome in `Parts.tsx` | Drop the cap; panes with hairlines; Summary pane at ultra |
| 4 | Skills and Design details capped (~900 / ~1030px) with 1100 / 500px empty; `Remove` stranded at the far right | `adv/skills-2560-dark.png`, `states/skills-open-2560.png`, `adv/design-2560-dark.png` | `src/components/SkillsWorkspace.tsx:862` (`max-w-4xl`), `:826-828`; `src/designmode/Review.tsx:197, 234` (`max-w-5xl`) | 2-column chart grid; auto-fill capture grid; `Remove` into the detail head's menu |
| 5 | Settings search results draw under the Basic/Advanced switch: "Basic" and "Advanced" show through the list | `states/settings-search-1440.png` | `src/components/Settings.tsx:353` (`ul ... z-10`) under the `Tabs` at `:411` | Use the kit `Menu`/`Pop` (top layer, `--overlay`, `--e3`) for results; this also gives it the one overlay material |
| 6 | Agents status said five times; the right pane is a status dashboard with a legend | `adv/agents-1440-dark.png` | `src/next/agents/Inspector.tsx:196-260` (`Overview`, `Block name="By state"`), header sentence in `Agents.tsx` | Delete `Overview`; state counts become filter chips in the PageHead; legend into the `?` tip |
| 7 | Coloured outlines: run nodes (blue/red/amber borders), failed command, amber Accounts notice, Design chat frame | `adv/agents-820-dark.png`, `settings/adv-accounts-1440.png`, `adv/design-1440-dark.png` | `src/next/agents/Graph.tsx:243-249, 359`; `src/settings/Accounts.tsx:420, 496, 722` (`ring-wait/20`); dock frame tint (dock owner) | One `--line` border; state by dot and badge. Notice = kit `Notice` (fill tint, icon, no ring) |
| 8 | Settings page title is 24px and sits below the header band, misaligned with "Settings" (y 42 vs 28); every page opens with 1 to 2 paragraphs | `settings/adv-repos-1440.png`, `settings/adv-overview-1440.png` | `src/components/Settings.tsx:490-505` (`h2.text-display`), hints in `NAV` `:71-158`, intro paragraphs in `Repos.tsx`, `Integrations.tsx` | `PageHead` (h-14, 18px) with the hint as its one-line subtitle; delete second paragraphs |
| 9 | Agents at 1100 with a run open: run titles collapse to nothing ("#6001   1h 13m"), commands cut to 8 chars | `adv/agents-open-1100-dark.png` | `src/next/agents/graph.ts:125-127` (`aW` min 160, `kW` min 104) | Min `aW` 240; below that width switch to the rows layout (the 820 one) and make the inspector a sheet |
| 10 | Standup Summary is a blurred full-window modal holding one sentence and a button; `...` menu holds one item beside a `Copy` button | `states/standup-summary-1440.png`, `states/standup-menu-1440.png` | `src/next/standup/Standup.tsx` (Summary `Dialog`, header actions) | Summary as pane / sheet / segment (2.2); `Copy` split button, remove `...` |
| 11 | Box inside box: Spend (card > Session/Week boxes > bars), Skills sources (card > box > input), Add a workspace, Machines tiles, Codebase node "INSIDE", Design before/after | `settings/adv-spend-1440.png`, `settings/adv-skills-1440.png`, `adv/codebase-map-1100.png`, `adv/design-1440-dark.png` | `src/settings/Limits.tsx` (Usage), `Skills.tsx`, `Repos.tsx`, `Machines.tsx`; `src/components/Codebase.tsx`; `src/designmode/Review.tsx` | Rows on the page ground under section labels; one frame per pair |
| 12 | Three segmented-control looks on one screen (full-width Basic/Advanced, chip-like `acme 1`, small Off/Auto/Always), plus a fourth with icons | `settings/adv-repos-1440.png`, `settings/adv-machines-1440.png` | `src/components/Tabs.tsx` callers across `src/settings/*` | One `Segmented` (24 / 28 heights) in the kit; a switch with one option (`acme 1`) is not drawn |
| 13 | Standup rows carry red/blue left bars (colour as stripe), and "Blocked" heading is red text | `adv/standup-1440-dark.png` | `src/next/standup/Parts.tsx` `Row` (`appColor(line.project).bar`), column head | Project as a 6px dot by the id; heading neutral with a dot |
| 14 | Codebase spends three bands (160px) above the map; map does not fit its pane; hint sentence in the corner | `adv/codebase-map-2560.png` | `src/components/Codebase.tsx:567` (tools row), `:810-815` (hint), notice row | One PageHead; fit on load/resize; delete the hint |
| 15 | Design at 2560: a 480px "Conversation" column that is empty | `adv/design-2560-dark.png` | `src/designmode/Conversation.tsx:31` (`w-[clamp(300px,34%,460px)]`) | 420px, shown at ultra only with content or focus |
| 16 | Skills list: two stacked switches (owner, sort) + period switch + selected "Overview" row with a sentence; at 820 the Overview has no way in | `adv/skills-1100-dark.png`, `adv/skills-820-dark.png` | `src/components/SkillsWorkspace.tsx:604` onward (list head) | Sort as a menu button; period into the detail head; Overview opens as a page at narrow |
| 17 | Settings page change animates position (`rise-in`), and Accounts shows three blank bordered skeleton cards for over 3s that do not match the rows that land | `settings/adv-accounts-820.png` | `src/components/Settings.tsx:479` (`animate-[rise-in...]`), `Settled`, skeletons in `Accounts.tsx` | Opacity only; skeleton rows at real heights (44px rows under a label) |
| 18 | Label defects: "Up to date · 24 folders on undefined"; Basic's note names "Roles", which has no page; nav says "Planning" for the page the code calls compliance while its hint says "What plans are checked against" (fine) but search results say "Limits" in a different type size | `states/settings-repo-open-1440.png`, `states/basic-repos-1440.png` | `src/settings/Repos.tsx` (map line: branch missing), `src/components/Settings.tsx:462-467` (`ADVANCED_ONLY`) | Omit "on <branch>" when unknown; filter `roles` out in the new design |
| 19 | About: shortcut list wraps to two-line rows with uneven key-chip widths, in a card; unreadable as reference | `settings/adv-about-1440.png` | `src/settings/About.tsx` (Keyboard) | Grouped list (Go to / Lists / Work page / Board), fixed 96px chip column, one line each; at ultra in the context pane |
| 20 | Skeleton and loading inconsistency: Codebase shows a centred spinner for 3.5s at 2560, Agents shows three boxes, Settings shows blank cards | `adv/codebase-2560-dark.png` | `src/components/Codebase.tsx`, `src/next/agents/Agents.tsx:392-398` (`Reading`) | One `PaneSkeleton` (rows at real heights) and one `PaneState` (line + action) |
| 21 | Rail order changes with width: Standup is a rail item at 2560 but under "More" at 1440 while open | `adv/standup-2560-dark.png` vs `adv/standup-1440-dark.png` | `src/next/NextApp.tsx:605` (`moreOn`) and the rail's item list | Shell owner: the open destination under More should not swap the rail's items by height; keep one rule |
| 22 | Light theme: Settings and Design read correctly; the chat frame's red outline in Design is harsh, the amber notice is a filled orange box | `design-1440-light.png`, `states/settings-accounts-light-1440.png` | same as #7 | same as #7 |

Checked and fine: nothing clipped or overlapping at 820 in Standup, Skills, Codebase, Design; Settings at 820 becomes a list then a page with a back arrow (`states/settings-list-820.png`), which is the right pattern; the Agents inspector sheet at 820 covers the graph by design.

## 4. Components to extract or unify into the kit

- `Page` + `PageHead` (exists in `src/next/kit/PageHead.tsx`): used by Standup, Agents, Skills; Settings, Codebase and Design draw their own headers. Make it the only header: title, subtitle, `tabs` slot (Machines, Codebase lens, How it works roles), `filter` slot, one primary, one menu.
- `Panes`: the container-query shell for nav / list / main / side with the four arrangements and the pane tokens; replaces `column`/`columnStyle` in `NextApp.tsx:829-830`, the Settings nav width, `w-95` in Agents, `md:w-[360px]` in Skills, the Conversation clamp.
- `SidePane` / `Sheet`: one component that is a docked pane at wide/ultra and a sheet below (Agents inspector, Standup summary, Codebase folder, Settings context, Design conversation).
- `SettingRow` + `SettingSection`: label, optional one-line note, info tip, control right; the row's failure line (`RowFail`) built in. Every `src/settings/*` page composes these; delete per-page card markup.
- `Segmented`: one look, heights 24 / 28, optional icons and counts; replaces `components/Tabs.tsx` variants.
- `Notice`: one-line tinted fill with icon and optional action; replaces the amber rings in `Accounts.tsx`, the Codebase redraw band, Workflows' "3 commands are not a skill" line.
- `Stat` and `StatRow`: label, tabular number, one muted line (Skills stats, Spend totals, Machines meters). One number font: the UI face with tabular figures, not mono in Spend and sans in Skills.
- `MeterRow` (label, bar, percent) and `BarChart` (days): Skills, Spend and Machines each draw their own.
- `ListRow` two-line variant (dot, title, meta, trailing): Skills list, Design list, account rows, machine rows, repo rows.
- `PaneSkeleton` and `PaneState` (empty / failed: one line + one action).
- `SearchField`: Agents filter (`bg-fill`, square), Settings search (pill card), Codebase search (pill fill) are three fields; one 28px field with the `/` key chip.
- `KeyList`: About's shortcuts and the `?` hints share it.
- `GraphNode` chrome shared by the Agents graph, the Codebase map and the Board (soft box, one border, dot for state) so the three maps look like one family.

## 5. Needs from the shared foundation

- Container queries on the page area with named sizes: `narrow <700`, `mid 700-1099`, `wide 1100-1699`, `ultra >=1700` (as `@container page` variants), so no page reads the window.
- Pane tokens: `--pane-nav: 240px`, `--pane-list: 320px` (360 ultra), `--pane-side: 380px` (420 ultra), `--form-w: 720px`, `--measure: 72ch`, `--page-pad: 20px` (32 wide, 48 ultra), `--head-h: 56px`, `--pane-head-h: 40px`.
- Row heights: `--row: 32px`, `--row-lg: 36px`, `--row-2: 44px` (two-line and setting rows). Control heights 24 / 28 / 32 only (the Settings search is 34, Agents filter 32, switches vary).
- Type ramp enforced: the Settings `text-display` 24px title goes; titles 18 in PageHead, 16 for pane/detail titles, section labels 12/500 (decide once between caps `WORK` labels and sentence case; today both appear on one screen).
- Numbers: tabular figures in the UI face as the default for stats; mono only for ids, paths and commands.
- Colour rule as tokens: borders only `--line` / `--line-strong`; state tones exposed only as `dot`, `icon`, `badge` and `fill-tint` recipes; a ratchet in `design.test.ts` that fails on `border-(run|fail|wait|ok)` and `ring-(run|fail|wait|ok)` in `src/next`, `src/settings`, `src/designmode`.
- One overlay path: results lists, menus and tips in the top layer with `--overlay`, `--e2`/`--e3` (fixes #5 by construction).
- Motion tokens: `--t-state: 140ms`, `--t-travel: 240ms`, ease-out; page and pane swaps are opacity only (remove `rise-in` from Settings).
- The Board's dotted ground as a shared recipe (`.ground-dots`) for Agents and Codebase at the Board's contrast.
- Sweep tooling: `sweep.mjs` should take a level (`SWEEP_LEVEL=advanced` setting `localStorage.level` and the mock's `/config`), warm the page before the first capture (first shot is the splash), and list the Settings tabs as screens; today a `views` sweep silently captures the Inbox for Agents, Skills and Codebase.
