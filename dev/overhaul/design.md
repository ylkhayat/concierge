# Design kit: which primitive for which job

Gallery: `/?gallery=design` in the preview (`&theme=dark`, `&only=<id>`, `&open=dialog|sheet|panel`). Every primitive is shown there in every state.
Base: hand-written on the platform (native `<dialog>`, Popover API, CSS anchor positioning, already used in the app); no headless library added, so no bundle cost. Rejected for now: Base UI / React Aria / Radix, because the platform covers modal, popover and anchoring and each adds a dependency for little code removed.

| Job | Use | Replaces |
|---|---|---|
| Any button | `Button` (`src/design/Button.tsx`; `Btn` is the same component). tones primary/quiet/outline/ghost/bare/danger, sizes, `busy`/done/failed states. Icon-only needs `label` (name and tooltip, shown on focus too) | hand-styled `<button>`, `ActBtn`, `[data-busy]` |
| Pill, chip, status | `Badge` and `Chip` on one tone table (`design/tone.ts`, semantic keys) | `StatusBadge`/`StateBadge` tables, one-off pills |
| Lane colour | `design/lane.ts` (tiles and composer share it) | `LANE` in NextSteps, `Tone` in Thread |
| Tooltip / hover card | `Tip` (`Tip.tsx`): on hover and focus. `title=` only repeats a truncated line | `title=`, `role="tooltip"` cards |
| Menu / picker | `Menu` (`Menu.tsx`, `listNav.ts` for arrows) | `ui/Pick`, ad-hoc lists |
| Modal | `Dialog`, `Sheet` (`Dialog.tsx`): focus in, trapped, returned; Escape | `div role="dialog"`, portal sheets |
| Ask twice | `Confirm` (`Confirm.tsx`): on the control, both labels laid out so nothing moves | `useArm`, `confirm()` |
| Spinner | `Spinner` | `LoaderCircle`, `animate-pulse` bars |
| Meter, Empty | `Meter`, `Empty` | three Meters, no shared empty state |
| Hover reveal | `reveal-host` on the row, `reveal` on the thing (CSS utilities in recipes.css): also shows on keyboard focus and touch | `group-hover:opacity-*` |

## Tokens and rules
- Dark values for vital tokens exist; contrast tests cover vital and accent-text (`tokens.test.ts`).
- Motion: durations/easings are tokens (`dur-fast`, `dur`, `dur-slow`, `ease-out`). Motion signals status or continuity, never decoration; reduced motion is respected.
- Ratchets in `design.test.ts` only go down: arbitrary `-[...]` values (482), `title=` (566), `confirm()` (7), plus the earlier ones. Lower a cap by exactly what you removed.

## Next wave (the sweep)
Replace call sites mechanically: `<button className=...>` to `Button`, `title=` to `Tip`/`label`, `useArm` to `Confirm`, role=dialog divs to `Dialog`, `group-hover` reveals to `reveal`. Not built yet, only specified: `Select` (use `Menu` with a trigger meanwhile), one `Meter` merge of the three old ones at call sites, `Skeleton` sizing to what it replaces (exists; sweep the 56 `animate-pulse` bars).
