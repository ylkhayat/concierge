import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { stoppedLines } from './stopped.ts'

test('what stopped is said with where, why, the code and the component, within what the server takes', () => {
  const e = new TypeError('x is undefined')
  e.stack = ['TypeError: x is undefined', ...Array.from({ length: 30 }, (_, i) => `    at f${i} (index.js:${i})`)].join(
    '\n',
  )
  const lines = stoppedLines('The chat box', '/work', e, '\n    at ChatDock (index.js:1)\n    at NextApp (index.js:2)')
  assert.equal(lines[0], 'The chat box stopped on /work: TypeError: x is undefined')
  assert.equal(lines[1], 'at f0 (index.js:0)')
  assert.deepEqual(lines.slice(-2), ['in ChatDock (index.js:1)', 'in NextApp (index.js:2)'])
  assert.ok(lines.length <= 20) // (routes/debug.ts takes 20)
})

test('each part of the shell and each open item stops alone', () => {
  const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8')
  const app = read('./next/NextApp.tsx'),
    open = read('./next/shell/Open.tsx')
  for (const part of ['Rail', 'Cursor', 'ChatDock', 'BottomBar', 'AlertsPopover', 'KeyHints', 'PaletteLive'])
    assert.match(app, new RegExp(`<Caught what="[^"]+" line>\\s*<${part}\\b`), part)
  for (const page of ['StackLive', 'PrLive', 'TicketLive'])
    assert.match(open, new RegExp(`<Caught what="[^"]+">\\s*<${page}\\b`), page)
})
