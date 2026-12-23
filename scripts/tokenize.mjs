// A number that equals a token becomes the token, in the stylesheets named:
//   node scripts/tokenize.mjs <file.css …>            what would change, and what stays (nothing is written)
//   node scripts/tokenize.mjs --write <file.css …>    rewrite the files, then run pnpm -s format
// Exact matches only, value by value, same pixels (1rem is 16px here: the root's font size is never set):
//   spacing    padding, margin, gap, inset and the four offsets: 2 4 6 8 12 16 24 32px (and their rem) → var(--s-…)
//   durations  transition and animation: 120 / 160 / 280ms → var(--dur-fast) / var(--dur) / var(--dur-slow), and the
//              ones within 20ms of one token only (NEAR below: 110, 150, 180, 260, 300), which is a change you can see
// Inside calc(), min(), max() and clamp() too; a negative one becomes calc(var(--s-…) * -1). A number inside any other
// function and one that matches no step stay; the run lists those by how often they occur. Layers (z-index) and the widths a layout changes at are decided by hand: the script
// does not touch them. The steps are read from src/design/tokens.css, so a step added there is used here.
// Parsed with PostCSS (the parser Vite already installs; reached through Vite, so it is no dependency of ours).
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const postcss = createRequire(createRequire(import.meta.url).resolve('vite'))('postcss')
const args = process.argv.slice(2)
const write = args.includes('--write')
const files = args.filter((a) => !a.startsWith('--'))
if (!files.length) {
  console.error('usage: node scripts/tokenize.mjs [--write] <file.css …>')
  process.exit(1)
}

const tokens = readFileSync(new URL('../src/design/tokens.css', import.meta.url), 'utf8')
// px → token name, for the families this script places
const steps = (rx) => new Map([...tokens.matchAll(rx)].map((m) => [Number(m[2]), m[1]]))
const SPACE = steps(/^\s*(--s-\d+):\s*(\d+)px;/gm)
const DUR = steps(/^\s*(--dur(?:-fast|-slow)?):\s*(\d+)ms;/gm)
// a length near one token and plainly the same intent (a hover, a state changing, something travelling)
const NEAR = new Map([
  [110, 120],
  [150, 160],
  [180, 160],
  [260, 280],
  [300, 280],
])
const SPACING =
  /^(?:padding|margin|gap|row-gap|column-gap|inset|scroll-margin|scroll-padding)(?:-[a-z-]+)?$|^(?:top|right|bottom|left)$/
const MOTION = /^(?:transition|animation)(?:-duration|-delay)?$/

// every number with a unit that stands by itself: at the top of the value or inside calc() / min() / max() / clamp(),
// never inside another function (var()'s fallback, a colour, a curve) and never part of a word. sign: '-' or ''
const MATH = new Set(['calc', 'min', 'max', 'clamp', ''])
const swap = (value, unit, to) => {
  const inside = [] // the functions we are in, outermost first
  let out = ''
  for (let i = 0; i < value.length;) {
    const c = value[i]
    if (c === '(') inside.push(/([\w-]*)$/.exec(value.slice(0, i))[1])
    if (c === ')') inside.pop()
    const free = inside.every((f) => MATH.has(f)) && /[\s,/(]/.test(value[i - 1] ?? ' ')
    const m = free ? unit.exec(value.slice(i)) : null
    // a minus sign belongs to the number only where no calc() could read it as a subtraction
    const sign = m && m[1] === '-' ? (inside.length ? null : '-') : ''
    const got = m && sign !== null ? to(m, sign) : undefined
    if (got !== undefined) {
      out += sign ? `calc(${got} * -1)` : got
      i += m[0].length
    } else {
      out += c
      i++
    }
  }
  return out
}

const left = new Map()
const note = (k) => left.set(k, (left.get(k) ?? 0) + 1)
const near = []
let changed = 0
for (const file of files) {
  const root = postcss.parse(readFileSync(file, 'utf8'), { from: file })
  let n = 0
  root.walkDecls((d) => {
    const before = d.value
    if (SPACING.test(d.prop))
      d.value = swap(d.value, /^(-?)(\d*\.?\d+)(px|rem)(?![\w.%])/, (m) => {
        const px = Number(m[2]) * (m[3] === 'rem' ? 16 : 1)
        if (px === 0) return undefined
        const name = SPACE.get(px)
        if (!name) note(`${m[1]}${px}px`)
        return name ? `var(${name})` : undefined
      })
    else if (MOTION.test(d.prop))
      d.value = swap(d.value, /^()(\d+)ms(?![\w.%])/, (m) => {
        const ms = Number(m[2])
        if (ms === 0) return undefined
        const name = DUR.get(ms) ?? DUR.get(NEAR.get(ms))
        if (!name) note(`${ms}ms`)
        else if (!DUR.has(ms))
          near.push(
            `${file}:${d.source.start.line} ${ms}ms → ${name} (${d.prop} of ${d.parent.selector ?? d.parent.params})`,
          )
        return name ? `var(${name})` : undefined
      })
    if (d.value !== before) n++
  })
  changed += n
  console.log(`${file}: ${n} declarations ${write ? 'rewritten' : 'would change'}`)
  if (write && n) writeFileSync(file, root.toString())
}
if (near.length) console.log(`\ndurations moved to the nearest token (${near.length}):\n  ${near.join('\n  ')}`)
const rest = [...left].sort((a, b) => b[1] - a[1])
console.log(`\n${changed} declarations in all. Left as numbers (no token equals them):`)
console.log(rest.map(([k, v]) => `  ${String(v).padStart(4)} × ${k}`).join('\n') || '  none')
