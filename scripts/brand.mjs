// pnpm brand [--check]: every file that shows Concierge's logo, made from the drawings in brand/ (brand/README.md).
// The drawing lives in brand/logo.svg (the mark) and brand/icon.svg + icon-light.svg (the mark on its tile); nothing
// else is drawn by hand. This writes:
//   brand/logo-with-wordmark-{dark,light}.svg  mark + "Concierge" (Inter 600, -0.03em) as outlines; the README's header
//   public/favicon.svg, docs/favicon.svg       the mark, ink on light and white on dark (prefers-color-scheme)
//   public/favicon.ico, favicon-32.png         the tile, for what cannot read an SVG icon
//   public/apple-touch-icon.png (180), icon-192.png, icon-512.png, icon-maskable-512.png, manifest.webmanifest
//   docs/og.png (1200x630)                     mark + name on the dark ground
//   src/design/logoPaths.ts                    the paths <Logo> draws
//   the marked spans (<!-- brand:mark --> ... <!-- /brand:mark -->) in index.html and docs/index.html
// --check writes nothing and fails when one of them is stale. Text files are made again and compared. Pictures are
// not (a rasteriser may round differently on another machine): brand/generated.json keeps a hash of what they were
// made from (the drawings, this script, the two packages' versions) and of each picture, and both must still hold.
// Rasteriser: @resvg/resvg-js (a prebuilt Rust renderer for SVG alone, no system library; sharp would bring libvips
// for one job). Outlines: fontkit, which reads the variable woff2 of @fontsource-variable/inter at weight 600
// (opentype.js and text-to-svg read neither woff2 nor a variable weight).
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const check = process.argv.includes('--check')
const require = createRequire(import.meta.url)
const read = (p) => readFileSync(root + p, 'utf8')
const sha = (b) => createHash('sha256').update(b).digest('hex').slice(0, 16)

// ---- the drawing, read from brand/ ----
const logo = read('brand/logo.svg').trim()
const iconDark = read('brand/icon.svg').trim()
const iconLight = read('brand/icon-light.svg').trim()
const DOME = /<path class="m"[^>]* d="([^"]+)"/.exec(logo)?.[1]
const SLOT = /<path d="([^"]+)" fill="url\(#e\)"/.exec(logo)?.[1]
const GRAD = /<linearGradient id="e"[^]*?<\/linearGradient>/.exec(logo)?.[0]
if (!DOME || !SLOT || !GRAD) throw new Error('brand/logo.svg: the dome, the slot or the ember gradient was not found')
for (const [name, svg] of [
  ['brand/icon.svg', iconDark],
  ['brand/icon-light.svg', iconLight],
])
  if (!svg.includes(`d="${DOME}"`) || !svg.includes(`d="${SLOT}"`) || !svg.includes(GRAD))
    throw new Error(`${name} does not draw the mark of brand/logo.svg`)
const INK = '#16151C',
  WHITE = '#FFFFFF'
const STOPS = [...GRAD.matchAll(/offset="([\d.]+)" stop-color="(#\w+)"/g)].map((m) => [+m[1], m[2]])
const AXIS = Object.fromEntries(['x1', 'y1', 'x2', 'y2'].map((k) => [k, +new RegExp(`${k}="([\\d.]+)"`).exec(GRAD)[1]]))
const gradient = (id) => GRAD.replace('id="e"', `id="${id}"`)
// the two paths, for a page that inlines the mark: the dome takes the text colour around it
const inline = (id) =>
  `<defs>${gradient(id)}</defs><path fill="currentColor" fill-rule="evenodd" d="${DOME}"/><path fill="url(#${id})" d="${SLOT}"/>`

// ---- the name as outlines ----
const SIZE = 44, // the capitals stand about as tall as the dome
  BASE = 49, // on the dome's own base line
  GAP = 14,
  TRACK = -0.03,
  CLEAR = 17 // clear space: half the dome's height, on every side
const fontkit = await import('fontkit')
const font = fontkit.openSync(require.resolve('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'))
const run = font.getVariation({ wght: 600 }).layout('Concierge')
const k = SIZE / font.unitsPerEm
let pen = 59 + GAP
const round = (d) => d.replace(/-?\d+\.\d+/g, (n) => String(+(+n).toFixed(2)))
const NAME = run.glyphs
  .map((g, i) => {
    const d = round(g.path.scale(k, -k).translate(pen, BASE).toSVG())
    pen += run.positions[i].xAdvance * k + TRACK * SIZE
    return d
  })
  .join('')
const END = Math.ceil(pen - TRACK * SIZE)
const lockup = (fill) =>
  `<path fill="${fill}" fill-rule="evenodd" d="${DOME}"/><path fill="url(#e)" d="${SLOT}"/><path fill="${fill}" d="${NAME}"/>`
const BOX = { x: 5 - CLEAR, y: 15 - CLEAR, w: END - 5 + 2 * CLEAR, h: 34 + 2 * CLEAR }
const wordmark = (fill) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${BOX.x} ${BOX.y} ${BOX.w} ${BOX.h}" role="img" aria-label="Concierge"><defs>${GRAD}</defs>${lockup(fill)}</svg>\n`

// ---- pictures ----
// the tile to every edge, for a system that cuts its own corners (iOS, a maskable icon): no corner, no hairline
const bleed = (svg) => svg.replace(' rx="15"', '').replace(/<rect x="0\.5"[^>]*\/>/, '')
const GROUND = /<linearGradient id="b"[^]*?<\/linearGradient>/.exec(iconDark)[0]
const OG_W = 1200,
  OG_H = 630,
  ogScale = 3.2
const og =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${OG_W} ${OG_H}"><defs>${GRAD}${GROUND.replace('y2="64"', `y2="${OG_H}"`)}</defs>` +
  `<rect width="${OG_W}" height="${OG_H}" fill="url(#b)"/>` +
  `<g transform="translate(${OG_W / 2} ${OG_H / 2}) scale(${ogScale}) translate(${-(5 + END) / 2} -32)">${lockup(WHITE)}</g></svg>`

const text = {
  'brand/logo-with-wordmark-dark.svg': wordmark(WHITE),
  'brand/logo-with-wordmark-light.svg': wordmark(INK),
  'public/favicon.svg': logo + '\n',
  'docs/favicon.svg': logo + '\n',
  'public/manifest.webmanifest':
    JSON.stringify(
      {
        name: 'Concierge',
        short_name: 'Concierge',
        start_url: '/',
        display: 'standalone',
        background_color: '#09090b',
        theme_color: '#09090b',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      null,
      2,
    ) + '\n',
  'src/design/logoPaths.ts':
    `// Generated by scripts/brand.mjs from brand/logo.svg (pnpm brand). Do not edit: change the drawing and run it again.\n` +
    `export const VIEW = 64\n` +
    `export const DOME = '${DOME}'\n` +
    `export const SLOT = '${SLOT}'\n` +
    `export const EMBER = { ${Object.entries(AXIS)
      .map(([a, v]) => `${a}: ${v}`)
      .join(', ')} }\n` +
    `export const STOPS: [number, string][] = [\n${STOPS.map(([o, c]) => `  [${o}, '${c}'],\n`).join('')}]\n`,
}
// (as Prettier would write it, or pnpm format and this would undo each other)
const prettier = await import('prettier')
const TS = 'src/design/logoPaths.ts'
text[TS] = await prettier.format(text[TS], { ...(await prettier.resolveConfig(root + TS)), filepath: root + TS })
// a page's own copy of the mark, between two comments
const MARK = /(<!-- brand:mark -->)[^]*?(<!-- \/brand:mark -->)/g
for (const page of ['index.html', 'docs/index.html']) {
  const was = read(page)
  if (!MARK.test(was)) throw new Error(`${page}: no <!-- brand:mark --> span`)
  text[page] = was.replace(MARK, `$1${inline('brand-ember')}$2`)
}

const pictures = {
  'public/favicon-32.png': () => png(iconDark, 32),
  'public/favicon.ico': () => ico([16, 32, 48].map((s) => png(iconDark, s))),
  'public/apple-touch-icon.png': () => png(bleed(iconDark), 180),
  'public/icon-192.png': () => png(iconDark, 192),
  'public/icon-512.png': () => png(iconDark, 512),
  'public/icon-maskable-512.png': () => png(bleed(iconDark), 512),
  'docs/og.png': () => png(og, OG_W),
}
const version = (pkg) => {
  let dir = dirname(require.resolve(pkg))
  while (!existsSync(`${dir}/package.json`) || JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')).name !== pkg)
    dir = dirname(dir)
  return JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')).version
}
const from = sha(
  [logo, iconDark, iconLight, read('scripts/brand.mjs'), version('@resvg/resvg-js'), version('fontkit')].join('\n'),
)
const STAMP = 'brand/generated.json'

let png, ico
const stale = []
for (const [path, body] of Object.entries(text)) {
  if (existsSync(root + path) && read(path) === body) continue
  stale.push(path)
  if (!check) (mkdirSync(dirname(root + path), { recursive: true }), writeFileSync(root + path, body))
}
if (check) {
  const stamp = existsSync(root + STAMP) ? JSON.parse(read(STAMP)) : { files: {} }
  if (stamp.from !== from)
    stale.push(`${STAMP} (the drawings or scripts/brand.mjs changed since the pictures were made)`)
  for (const path of Object.keys(pictures))
    if (!existsSync(root + path) || sha(readFileSync(root + path)) !== stamp.files[path]) stale.push(path)
  if (stale.length) {
    console.error(`brand: stale, run pnpm brand:\n  ${stale.join('\n  ')}`)
    process.exit(1)
  }
  console.log(`brand: ${Object.keys(text).length + Object.keys(pictures).length} files up to date`)
} else {
  const { Resvg } = await import('@resvg/resvg-js')
  png = (svg, width) => new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng()
  // an .ico is a list of pictures; each may be a PNG as it is
  ico = (pngs) => {
    const head = Buffer.alloc(6 + 16 * pngs.length)
    head.writeUInt16LE(1, 2)
    head.writeUInt16LE(pngs.length, 4)
    let at = head.length
    pngs.forEach((p, i) => {
      const o = 6 + 16 * i,
        size = p.readUInt32BE(16)
      head.writeUInt8(size % 256, o)
      head.writeUInt8(size % 256, o + 1)
      head.writeUInt16LE(1, o + 4)
      head.writeUInt16LE(32, o + 6)
      head.writeUInt32LE(p.length, o + 8)
      head.writeUInt32LE(at, o + 12)
      at += p.length
    })
    return Buffer.concat([head, ...pngs])
  }
  const files = {}
  for (const [path, make] of Object.entries(pictures)) {
    const body = make()
    mkdirSync(dirname(root + path), { recursive: true })
    writeFileSync(root + path, body)
    files[path] = sha(body)
  }
  writeFileSync(root + STAMP, JSON.stringify({ from, files }, null, 2) + '\n')
  console.log(`brand: ${Object.keys(pictures).length} pictures made, ${stale.length} text files changed`)
}
