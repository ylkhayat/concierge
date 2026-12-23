# Concierge's logo

"Blink": one dome with one slot, right of centre. The dome has no colour of its own; only the slot is lit.

| File | What it is |
| --- | --- |
| `logo.svg` | The mark. Ink on a light ground, white on a dark one (`prefers-color-scheme`). |
| `icon.svg`, `icon-light.svg` | The app icon: the mark on a graphite tile, or on a paper tile, with a hairline edge. |
| `logo-with-wordmark-dark.svg`, `-light.svg` | Mark and name, for a dark and for a light ground. Generated. |
| `generated.json` | What the generated pictures were made from. Generated. |

The drawing lives in `logo.svg`, `icon.svg` and `icon-light.svg` and nowhere else. Every other file that shows the
logo (tab icon, home-screen icons, `docs/og.png`, the README header, the app's `<Logo>`) is written by `pnpm brand`
(`scripts/brand.mjs`); `pnpm brand --check` fails when one is stale. Change a drawing, run `pnpm brand`, commit both.

## Colours

- Dome and name: white `#FFFFFF` on dark, ink `#16151C` on light. In the app, the text colour around it.
- Slot: the ember gradient, top left to bottom right: `#FB923C` → `#F43F5E` → `#9F1239`.
- Tiles: graphite `#2E2D36` → `#111015`; paper `#FFFFFF` → `#E9E7EF`.

## Name

"Concierge" in Inter 600, letter-spacing −0.03em, as outlines, on the dome's base line.

## Size and space

- Smallest: 16px. Below 24px use the mark alone, never the tile.
- Clear space: half the dome's height on every side (the wordmark files already carry it).

## Do not

- Do not colour the dome, or light anything but the slot.
- Do not move, add or remove the slot.
- Do not stretch, rotate, outline or shadow the mark.
- Do not redraw it: take it from this folder, or use `<Logo>` in the app.
