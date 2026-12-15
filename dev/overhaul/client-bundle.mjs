// What a build weighs and what the first page loads: pnpm build && node dev/overhaul/client-bundle.mjs
// "first page": the entry and everything it imports statically, then the desktop app's chunk (App, loaded by the
// entry at once) and everything that imports statically. What is only import()ed is counted as lazy.
import { readFileSync, readdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
const dist = new URL('../../dist/', import.meta.url).pathname,
  dir = `${dist}assets/`
const files = readdirSync(dir),
  size = (f) => readFileSync(dir + f).length,
  gz = (f) => gzipSync(readFileSync(dir + f)).length
const kb = (n) => `${(n / 1000).toFixed(1)} kB`
const statics = (f) => {
  const s = readFileSync(dir + f, 'utf8')
  return [...s.matchAll(/(?:from|import)\s*"\.\/([^"]+\.js)"/g)].map((m) => m[1])
}
const closure = (from, seen = new Set()) => {
  for (const f of from)
    if (!seen.has(f) && files.includes(f)) {
      seen.add(f)
      closure(statics(f), seen)
    }
  return seen
}
const html = readFileSync(`${dist}index.html`, 'utf8')
const entry = /src="\/assets\/([^"]+\.js)"/.exec(html)[1]
const app = files.find((f) => /^App-.*\.js$/.test(f))
const first = closure([entry, ...(app ? [app] : [])])
const js = files.filter((f) => f.endsWith('.js')),
  css = files.filter((f) => f.endsWith('.css'))
const sum = (xs, by) => xs.reduce((n, f) => n + by(f), 0)
console.log(`first page: ${first.size} chunks, ${kb(sum([...first], size))} (${kb(sum([...first], gz))} gzip)`)
for (const f of [...first].sort((a, b) => size(b) - size(a)))
  console.log(`  ${kb(size(f)).padStart(10)}  ${kb(gz(f)).padStart(9)} gz  ${f}`)
console.log(`css: ${css.map((f) => `${f} ${kb(size(f))} (${kb(gz(f))} gz)`).join(', ')}`)
console.log(`all js: ${js.length} chunks, ${kb(sum(js, size))}`)
console.log('largest lazy:')
for (const f of js
  .filter((f) => !first.has(f))
  .sort((a, b) => size(b) - size(a))
  .slice(0, 12))
  console.log(`  ${kb(size(f)).padStart(10)}  ${kb(gz(f)).padStart(9)} gz  ${f}`)
const heavy = /elk|cytoscape|katex|mermaid/
console.log(`graph libraries in the first page: ${[...first].filter((f) => heavy.test(f)).join(', ') || 'none'}`)
