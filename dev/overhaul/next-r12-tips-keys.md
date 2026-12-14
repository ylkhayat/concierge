# One tooltip, one key chip, and key hints while a modifier is held

## What the owner said (verbatim)
"the hover on the tabs opens this naive tooltip, i need it unified across the application, showing the hotkeys in a special chip component and the tooltip should follow the theme and show the text in a smoother way. … and even show the hotkey when holding command or ctrl for example in a smooth way."
They were looking at the tabs of a pull request page in the new design (`?design=next`). Standing bars: zero layout shift, no flicker, few words, light and dark, every width.

## Where
Repo /Users/youssef/personal/concierge. Read dev/overhaul/next-r6-common.md first (shared rules, ratchets, publishing). The kit: src/design/Tip.tsx (Tip + HoverCard, popover in the top layer, placed by pop.ts), its CSS (find `.pop` / the tip look in src/index.css or src/design/), src/design/Menu.tsx (draws key hints its own way), src/next/kit/PageHead.tsx (help sheet with keys), src/shortcuts.ts, and every place that draws a key (`grep -rn "<kbd\|Kbd" src`).

## Build
1. **`Kbd`** (src/design/Kbd.tsx): the ONE key chip. Takes a shortcut string (`"g 1"`, `"mod+k"`, `"shift+?"`, `"Enter"`, `"["`) and draws each key as a small cap (mono or tabular, token colours, a hair of bottom border for depth, fixed height, min-width so single letters are square); chords separated by a thin space, "then" sequences by a faint "then" or a gap; `mod` shows ⌘ on Mac and Ctrl elsewhere; names become glyphs where they are common (⇧ ⌥ ↵ ⎋ ← →). A pure `parseKeys()` with tests. Replace every hand-drawn key in the NEW design (src/next/**, kit Menu's hint, PageHead help, Tip) with it; in old-design files replace only where it is a one-line swap with no visual risk.
2. **Tip, restyled, same mechanism**: follows the theme through tokens (a raised surface that reads in dark AND light, not a fixed black box), soft shadow, token radius, 12–13px text with comfortable padding, the label at the left and the `Kbd` chips at the right with a clear gap; max width with balanced wrapping. Enters smoothly: opacity + 2–4px translate from its side, ~120ms ease-out, with `@starting-style` / `transition-behavior: allow-discrete` so the popover animates in and out; moving from one tipped control to the next within ~300ms shows the next at once (no rest delay, no re-animation flash); none under prefers-reduced-motion. No arrow. It must never cause layout shift (it is in the top layer already; keep it so).
3. **Unify**: in the new design every hover explanation is this Tip: find anything else (native `title=` on controls, `aria-label`-only icon buttons that deserve a tip, hand-made hover labels, the rail's and tabs' own labels) and move it over. Every control that has a shortcut passes it through `keys` (take the strings from src/shortcuts.ts so there is one source).
4. **Key hints while holding a modifier**: holding ⌘ (Mac) or Ctrl alone for ~350ms (no other key, window focused, not typing in a field unless it is the modifier alone) fades in a small `Kbd` badge on every visible control that has a shortcut (the same `keys` given to Tip: a context or registry inside Tip.tsx so controls need no second prop); releasing, pressing any other key, blur or scroll fades them out. Badges are overlays in the top layer anchored to the control's corner (pop.ts or anchor math), pointer-events none, so nothing moves; they skip controls that are hidden or clipped. One listener for the app. New design only. Note browser limits: do not preventDefault on ⌘ combos; the hints are purely visual.
5. Show it in the kit gallery (src/dev/KitSheet.tsx) if a Tip section exists there.

## Flag off
The old design must look and behave as before: keep the old Tip look when the new design is not active (scope the new look to the new design's root, e.g. a data attribute NextApp sets on <html>, or a variant), and the modifier hints are off there.

## Prove it
- Tests: parseKeys; the "which controls get a badge" helper if pure. `pnpm typecheck`, your tests, src/design/design.test.ts. No full suite.
- Screenshots you OPEN (dev/preview/shot.mjs; SHOT_EVAL can dispatch pointer/keyboard events; if hover cannot be faked, call the same open path via focus-visible with SHOT_KEYS Tab): a tip on a PR tab, on a rail item, on an icon button, dark and light at 1440; the modifier-held state on a PR page and on the inbox, dark and light. Check contrast in light.
- dev/preview/shift.mjs: showing a tip and holding the modifier move nothing (last lines).
- Flag off: a tip in the old design unchanged (screenshot).
Ports: MOCK_PORT=4896, PREVIEW_PORT=5296, CDP_PORT=9396. Worktree: `cd /Users/youssef/personal/concierge && git fetch -q origin && git worktree add -q ~/personal/concierge-wt/n12-tips -b n12-tips origin/main && ln -s /Users/youssef/personal/concierge/node_modules ~/personal/concierge-wt/n12-tips/node_modules`; when pushed, `rm` the symlink, remove the worktree and branch.
Another builder is rebuilding src/next/work/ (tabs, board, checkpoints) right now: do NOT edit files in src/next/work/ beyond one-line swaps to `Kbd`/`keys`, keep those minimal and rebase carefully; it will use your Tip `keys` and `Kbd`. Push the Kbd + Tip look early (first commit) so it can build on them.
Report under 250 words: what is built, each proof, what is not done.
