// A closed popover must be gone. The browser hides one with display:none, and a display class on the same element
// (flex, grid, block) beats that: the panel then lies invisible over the page and takes every hover and click under it
// (the Alerts panel did, over the lists). A popover that needs a layout says `hidden … open:flex`.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const files = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f)
    return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(p) ? [p] : []
  })

test('a popover with a layout class hides itself when closed', () => {
  const bad: string[] = []
  for (const f of files('src')) {
    const s = readFileSync(f, 'utf8')
    for (const m of s.matchAll(/popover="(?:auto|manual)"[^>]*?className="([^"]*)"/gs)) {
      const c = m[1].split(/\s+/)
      if (
        c.some((x) => /^(flex|inline-flex|grid|inline-grid|block|inline-block)$/.test(x)) &&
        !c.includes('hidden') &&
        !c.includes('pointer-events-none')
      )
        bad.push(`${f}: ${m[1].slice(0, 60)}`)
    }
  }
  assert.deepEqual(bad, [])
})
