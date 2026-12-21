# Overhaul v3 foundation: the contract for builders

Everything here applies to the desktop app (the earlier design, and the switch to it, are gone; the tokens are set on `:root`). The phone app shares the tokens.
See it live: `/?gallery=kit` (add `&theme=light`, `&only=tokens|button|choice|small|rows|states|head|frame`).
Captures: `dev/overhaul/v3/shots/foundation/`. Sweep group: `kit`.

Files: tokens `src/design/tokens.css` (block "next:light" to "next:end"), control recipes `src/design/recipes.css`,
frame recipes `src/design/frame.css`, kit components `src/design/*.tsx`, page parts `src/next/kit/*.tsx`.

## 1. Rules

- Use a token or a kit part. If a value is not here, use the nearest; do not write a one-off.
- No `-[...]` values, no `title=`, no raw `<button>`, no `variant="bare"`: the ratchets in `design.test.ts` are at their caps.
- Hover changes fill only. It arrives at once and leaves in 150ms (built into the recipes).
- Selection is a fill: `.sel` (neutral, a chosen nav item) or `.sel-row` (accent wash, the open item). No ring, no shadow.
- Colour means status and shows only in a `Dot`, an icon or a `Badge`. Borders are `--line` or `--line-strong` only.
- Status is said once per page: `PageHead status` or `StatusLine` at the right of the bar.
- One scroll region per page: a `PaneScroll`. Skeletons are still and at the real height.
- Layout by container query on the `stage`, never `@media` and never a resize listener.

## 2. Tokens

Tailwind names in brackets. CSS files use the `var(--…)` form.

| Group | Token | Value | Use |
|---|---|---|---|
| Type | `--fs-micro` [`text-micro`, `type-micro`] | 11 / 16 | badges, key chips |
| | `--fs-meta` [`text-meta`, `type-meta`] | 12 / 16 | metadata, section labels, tips |
| | `--fs-small` [`text-small`, `type-small`] | 13 / 20 | rows, controls, secondary text |
| | `--fs-body` [`text-body`, `type-body`] | 14 / 20 | default text |
| | `--fs-reading` [`text-reading`, `type-reading`] | 15 / 24 | running text, capped at `--measure` |
| | `--fs-heading` [`text-heading`, `type-heading`] | 16 / 24 | a pane's title |
| | `--fs-title` [`text-title`, `type-title`] | 18 / 24 | a page's name (`text-display` is the same 18) |
| | weights | 400 / 510 / 590 | `font-medium` is 510, `font-semibold` is 590 |
| | `.nums` | tabular | clocks, costs, counts; mono only for ids, paths, commands |
| Corners | `--r-ctl` [`rounded-ctl`, `rounded-chip`] | 6 | controls, rows, chips, tips |
| | `--r-card` [`rounded-card`] | 8 | cards, soft boxes, menus |
| | `--r-panel` [`rounded-overlay`, `rounded-panel`] | 12 | dialogs, the palette, the chat box |
| Controls | `--ctl-sm` [`h-ctl-sm`] | 24 | in rows and inline; chips |
| | `--ctl-md` [`h-ctl-md`] | 28 | toolbars, headers, fields |
| | `--ctl-lg` [`h-ctl-lg`] | 32 | the primary, the chat box |
| Spacing | `--s-1,2,3,4,6,8` [`p-1,2,3,4,6,8`] | 4, 8, 12, 16, 24, 32 | the only steps |
| Bars | `--head-h` [`h-page-head`] | 48 | every page header |
| | `--bar-h` [`h-page-bar`] | 40 | tabs or toolbar under it |
| | `--pane-head-h` [`h-pane-head`] | 36 | a pane's own heading |
| Rows | `--row-h` [`h-row-md`] | 36 | a list row |
| | `--row-h-sm` [`h-row-sm`] | 32 | dense rows, menu rows, properties |
| | `--row-h-2` [`h-row-2`] | 52 | a row with a second line |
| Panes | `--rail-w` [`w-rail-w`] | 56 | icon rail |
| | `--side-w` [`w-side-w`] | 232 | labelled sidebar (ultra) |
| | `--nav-w` [`w-nav-w`] | 240 | a page's own nav (Settings) |
| | `--list-w`, `-mid`, `-ultra` [`w-list-w`] | 360, 320, 420 | list beside its item |
| | `--side-pane-w` [`w-side-pane-w`] | 320 | side pane, from mid |
| | `--context-w` [`w-context-w`] | 352 | context pane, ultra only |
| Edges | `--pane-pad` [`px-pane-pad`] | 16; 24 in the main pane | left edge of a pane's header, bar and rows: always read this one |
| | `--page-pad` [`px-page-pad`] | 24 (16 narrow) | a page's header and bar, the main pane, the reading and dock columns |
| | `--col` [`max-w-col-w`], `--measure` | 720, 72ch | reading and form column |
| Dock | `--dock-w` [`w-dock-w`], `--dock-h` | 800, 100 | the chat box and what lines up with it |
| | `--dock-over` | 0 | set to an open card's height; `.dock-clear` reads it |
| Surfaces | `--bg-rail`, `--bg-app`, `--surface-1`, `--surface-2` | steps of about 1.05:1 | rail, page, card, raised |
| | `--fill`, `--fill-strong` | | chip or track, and its hover |
| | `--surface-hover`, `--surface-active` | washes | hover, pressed or open |
| | `--sel-fill`, `--sel-wash` | | `.sel`, `.sel-row` |
| | `--overlay`, `--overlay-row`, `--backdrop` | | menus, tips, dialogs; their rows; a dialog's dim |
| Lines | `--line`, `--line-strong` | 7 to 8%, 12 to 14% | every separator; a field's edge |
| Text | `--fg-1` to `--fg-4` | about 15.7, 9 to 10, 6, 4 : 1 | titles; body; meta; placeholders and disabled only |
| Focus | `--focus-ring` | neutral, 2px + 2px | automatic on `:focus-visible` |
| Elevation | `--e1`, `--e2`, `--e3` [`shadow-e1..3`] | | card; popover; dialog |
| Motion | `--dur-fast`, `--dur`, `--dur-slow` | 120, 160, 280ms | leaving and hover; state; travel |
| | `--ease-state`, `--ease-out`, `--ease-inout` | | state in place; arriving; travelling |
| Layers | `--z-ground, wires, boxes, head, lane, dock, pointer, bubble, sheet` | 0 to 40 | inside a page; overlays use the top layer |

Status colours are unchanged: `run`, `wait`, `ok`, `fail`, `idle` through `tone.ts`.
Dark and light are both tuned; `tokens.test.ts` holds the contrast floors.
Not removed yet: `--tint-*` and `--on-tint` (the dock builder deletes them with the coloured frame).

## 3. Arrangements

| Band | Stage width | Variant | Panes |
|---|---|---|---|
| narrow | under 700 | (default) | one pane; side and context are sheets |
| mid | 700 to 1099 | `@mid:` | main + side |
| wide | 1100 to 1699 | `@wide:` | list + main + side |
| ultra | 1700 and up | `@ultra:` | list + main + side + context |

- The stage is the nearest `Page`, `Panes` or `.stage`. In markup: `@wide:grid-cols-3`, or `@wide/stage:` to name it.
- In a CSS file: `@container stage (min-width: 1100px) { … }`. Only 700, 1100, 1700 (max: 699.98, 1099.98).
- In JS, only to choose what to mount: `const band = useBand(ref)`; `atLeast(band, 'wide')`; `BANDS`, `bandOf(px)` from `src/design/bands.ts`.
- At ultra add a pane; never stretch a line of text and never leave a strip beside empty space.
- Edges: a page's header, its bar and its main pane start at 24; a list, side or context pane (and the list's own header) at 16. Both arrive as `--pane-pad`, so parts never choose.

## 4. Page parts (`src/next/kit`)

```tsx
<Page
  head={<PageHead crumb="acme/app" name="Proration skips a paused seat"
          status={{ tone: 'run', label: 'Reviewing', live: true, sentence: 'Reading the diff' }}
          tools={<Segmented … />} primary={<Button variant="primary" size="lg">Merge it</Button>} more={items} />}
  bar={<Bar end={<IconButton icon={Filter} label="Filter" />}><TabBar … /></Bar>}
>
  <Panes open={!!item} list={<>…</>} side={<>…</>} context={<>…</>}>
    <PaneHead end={…}>Activity</PaneHead>
    <PaneScroll dock><Col>…reading…</Col></PaneScroll>
  </Panes>
</Page>
```

| Part | File | Props | Notes |
|---|---|---|---|
| `Page` | `Page.tsx` | `head`, `bar`, `children`, `label` | the stage; body does not scroll |
| `PageHead` | `PageHead.tsx` | `name`, `crumb`, `status`, `sub`, `tools`, `help`, `primary`, `more`, `lead` | 48px, one line; older props (`stack`, `fit`, `wrap`, `moreDot`) still work |
| `Bar` (`Toolbar`) | `Page.tsx` | `children`, `end` | 40px, hairline under |
| `Panes` | `Panes.tsx` | `list`, `side`, `context`, `open`, `children` (main) | widths from tokens; hairline between panes |
| `PaneHead` | `Panes.tsx` | `children`, `end` | 36px |
| `PaneScroll` | `Panes.tsx` | `dock` | the scroll region; `dock` ends clear of the chat box |
| `Col` | `Page.tsx` | `dock` | 720 centred; `dock`: 800, the chat box's edges |
| `ListRow` | `Row.tsx` | `lead`, `title`, `hint`, `sub`, `slots: {w, node}[]`, `actions`, `size: 'sm'｜'md'｜'2'`, `current`, `onClick`｜`href` | slots keep their width when empty; `data-nav` set for `useRowKeys` |
| `SectionLabel` | `Row.tsx` | `children`, `count`, `end` | 32px |
| `Properties`, `Property` | `Row.tsx` | `name`, `children` | 32px name and value rows |
| `StatusLine` | `StatusLine.tsx` | `tone`, `label`, `live`, `sentence` | chip + one sentence |
| `Pop`, `LevelSwitch`, `LevelIntro` | as before | | unchanged |

```tsx
<SectionLabel count={rows.length}>Needs you</SectionLabel>
<ListRow lead={<Dot tone="wait" />} title={pr.title} hint="Asked you a question"
  slots={[{ w: 64, node: pr.ref }, { w: 32, node: age }]} current={open === pr.id} onClick={() => go(pr.id)}
  actions={<IconButton size="sm" icon={ExternalLink} label="Open in GitHub" />} />
```

Recipes behind them, for a CSS file or a one-off element (all in `frame.css`, components layer, so a utility wins):
`.stage .page .page-head .bar .bar-end .page-body .panes .pane .pane-list .pane-main .pane-side .pane-context .pane-head .pane-scroll .col .dock-col .dock-clear .row .row-lead .row-title .row-sub .row-slot .section-label .prop .dot .chip .seg .tabs .tab .search .avatar .state .state-line .skel-row .skel-bar .ground .soft-box .type-* .nums`.

## 5. Kit (`src/design`)

| Part | Props | Use |
|---|---|---|
| `Button` | `variant: primary｜quiet｜outline｜ghost`, `size: sm｜md｜lg` (24/28/32), `icon`, `label`, `tip`, `keys`, `busy`, `done`, `error`, `act`, `tone="danger"` | one primary per page; ghost + icon + label elsewhere. `Btn` is the same component |
| `IconButton` | `icon`, `label` (required), `size`, `variant` (ghost), `keys` | icon alone; the label is its tooltip |
| `Segmented` | `value`, `options: {id,label,icon?,dot?}[]`, `onChange`, `size: sm｜md`, `label`, `full`, `as` | 2 or 3 values. `components/Tabs.tsx` re-exports it as `Tabs` |
| `TabBar` | `value`, `tabs: {id,label,icon?,count?,tone?,tip?,keys?}[]`, `onChange`, `label` | a page's panes, inside a `Bar` |
| `Chip` | `children`, `icon`, `dot`, `live`, `size: sm｜md`, `look: soft｜ghost`, `opens`, `onClick`, `tip`, `keys` | a fact, or a compact picker (model, mode). `md` in toolbars and the chat box |
| `Menu` | `items`, plus Button props for the trigger | rows 32px; item kinds: action (`hint` on the same line, `keys`), `{separator}`, `{heading}`, `{segmented, value, options, onChange}` |
| `Select` | `label`, `value`, `options`, `onChange`, `size` | one of many; rows as Menu |
| `SearchField` | `value`, `onChange`, `label`, `look: line｜ghost` | 28px filter or search |
| `Kbd` | `keys="mod+k"` | the one key chip |
| `Tip`, `HoverCard` | `text`, `keys`, `side` | label + key chips; `\n` breaks a line |
| `Dot` | `tone`, `live`, `label` | 6px status mark |
| `Badge`, `StateBadge` | `tone`, `form`, `dot` | a state in words |
| `Avatar` | `name`, `src`, `size` | initials when there is no picture |
| `Dialog`, `Sheet`, `Confirm` | as before | dialog dims, does not blur |
| `Empty` (`EmptyState`) | `title`, `hint`, `action`, `icon`, `quiet`, `align: center｜start` | one line + one action; `quiet` is one row |
| `ErrorState` | `title`, `error`, `retry`, `quiet`, `align` | a failed read, in place |
| `SkeletonRows` | `rows`, `size`, `label` | rows on their way, at row height |
| `SkeletonText` | `blocks` | a reading pane on its way |
| `Skeleton`, `SkeletonBox`, `Spinner` | as before | still in the new design |
| `bands.ts` | `BANDS`, `bandOf`, `atLeast`, `useBand` | arrangement in JS |
| `pop.ts` | `fitInWindow`, `clampHeight` | a long menu gets the window's room and scrolls |

```tsx
<Chip size="md" look="ghost" icon={Sparkles} opens onClick={openModels} label="Model: Sonnet">Sonnet</Chip>
<Menu variant="ghost" icon={Ellipsis} label="More" items={[
  { id: 'open', label: 'Open in GitHub', keys: 'o', onSelect },
  { segmented: 'Theme', value: theme, onChange: setTheme, options: [{ id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }] },
]} />
<TabBar label="Panes" value={pane} onChange={setPane} tabs={[{ id: 'board', label: 'Board', icon: LayoutGrid, tone: 'wait', count: 2 }]} />
{isPending ? <SkeletonRows rows={8} label /> : error ? <ErrorState quiet title="Couldn't load the list" retry={refetch} /> : rows.length === 0 ? <Empty quiet title="Nothing waits on you" /> : …}
```

## 6. The dock contract

- The chat box is `.dock-col` wide: `min(100% - 2 * --page-pad, --dock-w)`, centred in the pane it serves.
- Anything that must share its edges (the board lane, a card over it, the transcript) is a `.dock-col` (`<Col dock>`) in the same pane. No measuring.
- A scroll region under it is a `.dock-clear` (`<PaneScroll dock>`): bottom padding of `--dock-h + --dock-over + 16px`.
- A card open over the box sets `--dock-over` to its height on the pane.
- Mounting the box inside the main pane is the shell and dock builders' work; this contract is what they and every page share.
- **Where the box stands: the page's stage** (`src/next/dock/place.ts`). A page marks the element the box belongs to with
  `data-dock-stage`: the box is centred on its client box (inside borders and scrollbar) less `--page-pad` each side, at
  most `--dock-w`: the `.dock-col` rule, so a `.dock-col` in it shares the box's edges. `data-dock-stage="col"`: the
  element is the column itself (no gutter). `data-dock-with` on a side pane after it (the Agents inspector): part of the
  region, so opening it moves nothing. The innermost stage on screen (not `inert`) wins. A stage that resizes is followed
  in the same frame; a move between stages side by side eases; a page arriving inside the stage that stood for it settles
  at once. Marked: the shell's detail pane (Inbox, Work), the work page's conversation, Board, open pane and its column,
  the kit's main pane (Agents), Plans (root, then its board), Skills, Standup, Codebase.

## 7. Do and do not

| Do | Do not |
|---|---|
| `h-page-head`, `h-row-md`, `px-pane-pad`, `rounded-card` | `h-14`, `h-11`, `px-5`, `rounded-xl`, rem literals in CSS |
| `<ListRow>` with `slots` of fixed width | a row whose right side grows with its data |
| `Dot` or `Badge` for a state | a coloured border, ring, stripe or frame |
| `Segmented` for 2 or 3, `Menu` beyond | two different switches on one bar; a menu of one item |
| `Chip opens` for model and mode | bordered selects inside the chat box |
| `@wide:` / `@container stage (…)` | `@media (min-width …)`, `innerWidth`, timers for layout |
| `SkeletonRows`, `ErrorState`, `Empty` | "Loading…" text, a spinner for a pane, two cards saying the same thing |
| transitions on `background-color`, `opacity`, `transform` | `transition: all`, movement on hover |

## 8. Known limits and lead decisions

- Naming a `--spacing-*` or `--container-*` theme key makes utilities for every prefix. Short names collide with app classes (`pb-bar` did). `bands.test.ts` guards this; keep names long.
- `src/main.tsx` still zooms the page on wide windows and gates the phone app at 767px. Both change every px token on screen; both are the lead's call (shared with the old design and the phone app).
- `arrangementOf` in `src/next/shell/route.ts` still has three values; the shell builder should make it return `bandOf`.
- Not built here: `AppFrame`, `Rail`/`Sidebar` from one items array, `CommandPalette`/`ShortcutSheet`, `Composer`, `SequenceDiagram`, `Pointer`/`Bubble`, `SettingRow`, `Stat`, `BarChart`. Compose them from the parts above in the area that owns them; move to the kit when two areas need one.
- Existing pages were not restyled. They take the new tokens (type, corners, surfaces, control heights) and render without breakage at 2560, 1440 and 820, but still use their old layout.
