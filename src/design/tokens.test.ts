// The words on the page can be read: each text token against each surface it is written on, in both themes, and for
// the accent. The colours are OKLCH, so each is taken to sRGB and its WCAG
// luminance worked out here (twenty lines, no colour library). Change a token and this says whether it still reads.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8')
const light = css.slice(css.indexOf(':root {'), css.indexOf(':root.dark {')),
  dark = css.slice(css.indexOf(':root.dark {'), css.indexOf('\n}\n', css.indexOf(':root.dark {')))
/** A number a theme sets, from the first of its blocks that sets it. */
const num = (block: string | string[], name: string) =>
  Number(
    [block]
      .flat()
      .map((b) => new RegExp(`--${name}:\\s*([\\d.]+)`).exec(b)?.[1])
      .find((v) => v !== undefined),
  )

/** WCAG relative luminance of an OKLCH colour (through linear sRGB, clipped to the gamut). */
const lum = (L: number, C: number, h: number) => {
  const a = C * Math.cos((h * Math.PI) / 180),
    b = C * Math.sin((h * Math.PI) / 180)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3,
    m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3,
    s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const cut = (x: number) => Math.min(1, Math.max(0, x))
  return (
    0.2126 * cut(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) +
    0.7152 * cut(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) +
    0.0722 * cut(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
  )
}
const ratio = (a: number, b: number) => {
  const [hi, lo] = [a, b].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** `blocks`: where a theme's values are written, the strongest first (the browser's cascade, by hand). */
type Theme = { name: string; blocks: string[]; base: number; nc: number; nh: number }
/** A token's luminance in a theme: `oklch(L C H)` with L a number or `calc(var(--l|--d) ± n)`, C a number or a multiple
 *  of the neutral's chroma, H a number, the neutral's hue or the accent's (`hue`). The light theme's value stands in
 *  the dark one when it sets none of its own, as in the browser. */
const tokenLum = (t: Theme, name: string, hue = 293, accentL = num(light, 'accent-l')): number => {
  const v = [...t.blocks, light]
    .map((b) => new RegExp(`--${name}:\\s*oklch\\(([^;]*?)\\);`).exec(b)?.[1])
    .find((x) => x !== undefined)
  if (!v) return NaN
  const parts =
    v
      .split('/')[0]
      .trim()
      .match(/calc\([^()]*(?:\([^()]*\)[^()]*)*\)|var\([^)]*\)|[\d.]+/g) ?? []
  const one = (p: string): number => {
    if (/^[\d.]+$/.test(p)) return Number(p)
    if (/^var\(--[ld]\)$/.test(p)) return t.base
    if (p === 'var(--n-c)') return t.nc
    if (p === 'var(--n-h)') return t.nh
    if (p === 'var(--accent-h)') return hue
    if (p === 'var(--accent-l)') return accentL
    const sum = /^calc\((var\([^)]*\))\s*([+*-])\s*([\d.]+)\)$/.exec(p)
    if (sum) {
      const x = one(sum[1]),
        n = Number(sum[3])
      return sum[2] === '+' ? x + n : sum[2] === '-' ? x - n : x * n
    }
    return NaN
  }
  const [L, C, H] = parts.map(one)
  return lum(L, C, H)
}

test('the luminance of an OKLCH colour is the one the browser draws', () => {
  assert.ok(Math.abs(lum(1, 0, 0) - 1) < 0.002 && lum(0, 0, 0) === 0)
  assert.ok(Math.abs(lum(0.628, 0.2577, 29.23) - 0.2126) < 0.004, 'sRGB red') // #f00
  assert.ok(Math.abs(lum(0.5999, 0, 0) - 0.2159) < 0.004, 'a mid grey') // #808080
})

// the hue the accent takes (with how light it is drawn in the light theme: --accent-l beside the hue, or the default)
const HUES = [
  ...new Map(
    [...css.matchAll(/--accent-h:\s*(\d+);(?:\s*--accent-l:\s*([\d.]+))?/g)].map(
      (m) => [Number(m[1]), m[2] ? Number(m[2]) : undefined] as const,
    ),
  ),
]

for (const t of [
  { name: 'light', blocks: [light], base: num(light, 'l'), nc: num(light, 'n-c'), nh: num(light, 'n-h') },
  { name: 'dark', blocks: [dark, light], base: num(dark, 'd'), nc: num(dark, 'n-c'), nh: num(light, 'n-h') },
] satisfies Theme[]) {
  const surfaces = ['bg-app', 'surface-1', 'surface-2', 'fill'].map((s) => [s, tokenLum(t, s)] as const)
  const holds = (token: string, floor: number, on = surfaces, hue?: number, accentL?: number) => {
    const l = tokenLum(t, token, hue, accentL)
    assert.ok(Number.isFinite(l), `--${token} not found in the ${t.name} theme`)
    for (const [s, sl] of on) {
      assert.ok(Number.isFinite(sl), `--${s} not found in the ${t.name} theme`)
      assert.ok(
        ratio(l, sl) >= floor,
        `--${token}${hue === undefined ? '' : ` (hue ${hue})`} on --${s}: ${ratio(l, sl).toFixed(2)}:1, under ${floor}:1`,
      )
    }
  }
  // what is read (fg-1 to fg-3, a status or a lane in words) holds 4.5:1; a hint beside it (fg-4) holds 3:1
  for (const [token, floor] of [
    ['fg-1', 4.5],
    ['fg-2', 4.5],
    ['fg-3', 4.5],
    ['fg-4', 3],
    ['st-run-text', 4.5],
    ['st-wait-text', 4.5],
    ['st-ok-text', 4.5],
    ['st-fail-text', 4.5],
    ['st-publish-text', 4.5],
    ['vital-ship-text', 4.5],
    ['vital-intent-text', 4.5],
    ['vital-understanding-text', 4.5],
  ] as const) {
    test(`${t.name}: ${token} reads on every surface (${floor}:1)`, () => holds(token, floor))
  }
  // the keyboard's place is a ring of --fg-1 let through: 3:1 on whatever is under it, as the browser mixes the two
  test(`${t.name}: the focus ring shows on every surface (3:1)`, () => {
    const share = Number(
      t.blocks
        .map((b) => /--focus-ring:\s*color-mix\([^;]*--fg-1\)\s*(\d+)%/.exec(b)?.[1])
        .find((v) => v !== undefined),
    )
    // (both are all but grey, so the mix is taken on their luminance, in the sRGB curve the browser mixes in)
    const curve = (y: number) => (y <= 0.0031308 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - 0.055),
      back = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    for (const [s, under] of surfaces) {
      const ring = back((curve(tokenLum(t, 'fg-1')) * share + curve(under) * (100 - share)) / 100)
      assert.ok(ratio(ring, under) >= 3, `--focus-ring on --${s}: ${ratio(ring, under).toFixed(2)}:1, under 3:1`)
    }
  })
  // a lane's own colour is a mark (a tile's icon, a rail, a dot), not words: 3:1 on what a tile sits on
  for (const token of ['vital-ship', 'vital-intent', 'vital-understanding'] as const) {
    test(`${t.name}: ${token} shows as a mark on the page and on a card (3:1)`, () =>
      holds(
        token,
        3,
        surfaces.filter(([s]) => s !== 'fill'),
      ))
    test(`${t.name}: words on ${token} read (4.5:1)`, () => {
      const r = ratio(tokenLum(t, 'on-vital'), tokenLum(t, token))
      assert.ok(r >= 4.5, `--on-vital on --${token}: ${r.toFixed(2)}:1`)
    })
  }
  // what is ready to publish is a solid tile with its glyph cut out of it
  test(`${t.name}: st-publish shows as a mark on every surface (3:1), and what is on it reads (4.5:1)`, () => {
    holds('st-publish', 3)
    const r = ratio(tokenLum(t, 'on-publish'), tokenLum(t, 'st-publish'))
    assert.ok(r >= 4.5, `--on-publish on --st-publish: ${r.toFixed(2)}:1`)
  })
  test(`${t.name}: accent-text reads on every surface (4.5:1)`, () => {
    for (const [h, l] of HUES) holds('accent-text', 4.5, surfaces, h, l)
  })
  test(`${t.name}: the words on a primary button read (4.5:1)`, () => {
    for (const [h, l] of HUES) {
      const r = ratio(tokenLum(t, 'on-accent', h, l), tokenLum(t, 'accent', h, l))
      assert.ok(r >= 4.5, `--on-accent on --accent (hue ${h}): ${r.toFixed(2)}:1`)
    }
  })
}

// The scale (foundation.md): text in tiers that read without glare, surfaces a small step apart, and the
// controls' three heights. Change a token and this says whether the page is still comfortable.
for (const [name, blocks, base] of [
  ['light', [light], num(light, 'l')],
  ['dark', [dark, light], num(dark, 'd')],
] as const) {
  const t: Theme = { name, blocks: [...blocks], base, nc: num([...blocks], 'n-c'), nh: num(light, 'n-h') }
  const on = (a: string, b: string) => ratio(tokenLum(t, a), tokenLum(t, b))
  test(`${name}: text sits in four tiers on the page, the first never at full glare`, () => {
    const r = ['fg-1', 'fg-2', 'fg-3', 'fg-4'].map((f) => on(f, 'bg-app'))
    assert.ok(r[0] >= 13 && r[0] <= 17.5, `fg-1 on the page: ${r[0].toFixed(1)}:1 (13 to 17.5)`)
    assert.ok(r[1] >= 8 && r[1] < r[0], `fg-2 on the page: ${r[1].toFixed(1)}:1 (8 or more)`)
    assert.ok(r[2] >= 5 && r[2] < r[1], `fg-3 on the page: ${r[2].toFixed(1)}:1 (5 or more)`)
    assert.ok(r[3] >= 3.3 && r[3] < r[2], `fg-4 on the page: ${r[3].toFixed(1)}:1 (3.3 or more)`)
  })
  test(`${name}: each surface is a small step from the page, never a jump`, () => {
    for (const s of ['bg-rail', 'surface-1', 'surface-2', 'fill']) {
      const r = on(s, 'bg-app')
      assert.ok(r <= 1.3, `--${s} against the page: ${r.toFixed(2)}:1 (at most 1.3)`)
    }
    assert.ok(on('bg-rail', 'bg-app') >= 1.02, 'the rail is a step dimmer than the page')
  })
}
test('three control heights, three corners and a type ramp on whole pixels', () => {
  const px = (n: string) => Number(new RegExp(`--${n}:\\s*(\\d+)px;`).exec(light)?.[1])
  assert.deepEqual(['ctl-sm', 'ctl-md', 'ctl-lg'].map(px), [24, 28, 32])
  assert.deepEqual([...new Set(['r-chip', 'r-ctl', 'r-card', 'r-panel'].map(px))], [6, 8, 12])
  assert.deepEqual(
    ['fs-micro', 'fs-meta', 'fs-small', 'fs-body', 'fs-reading', 'fs-heading', 'fs-title'].map(px),
    [11, 12, 13, 14, 15, 16, 18],
  )
})
