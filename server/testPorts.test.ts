// No test takes a port by its number: test files run side by side, and one that listens on a number written down fails
// whenever another file, or anything else on the machine, holds it. The app listens as soon as its parts are loaded
// (app/align.ts), on the usual port unless it is told another: a test that loads it imports test-port.ts first.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
// @ts-expect-error a plain module of the scripts, with no types of its own
import { root, testFiles } from '../scripts/tests.mjs'

const APP = 'server/app/align.ts'
type Import = { file: string; at: number; lazy: boolean }
/** The files of the repository a source loads (its types are not loaded), and where it says so. */
function importsOf(file: string, source: string): Import[] {
  const re =
    /(?<!\btypeof\s*)(?:\bimport\s*(?<lazy>\()\s*|\b(?:import|export)\s+(?!type\b)(?:[\w\s{},*$]*?\bfrom\s*)?)['"](?<path>\.{1,2}\/[^'"]+)['"](?!\)\.[A-Z])/g
  return [...source.matchAll(re)]
    .map((m) => ({ file: join(dirname(file), m.groups!.path), at: m.index, lazy: !!m.groups!.lazy }))
    .filter((i) => existsSync(join(root, i.file)))
}
/** Whether loading a file loads the app. What a function of it loads when it is called is not looked at. */
const loads = new Map<string, boolean>([[APP, true]])
function loadsApp(file: string): boolean {
  if (!loads.has(file)) {
    loads.set(file, false) // (two files that load each other)
    const seen = new Set([file]),
      todo = [file]
    let found = false
    while (todo.length && !found) {
      const at = todo.pop()!
      if (!/\.tsx?$/.test(at)) continue
      for (const i of importsOf(at, readFileSync(join(root, at), 'utf8')))
        if (!i.lazy && !seen.has(i.file)) (seen.add(i.file), todo.push(i.file), (found ||= i.file === APP))
    }
    loads.set(file, found)
  }
  return loads.get(file)!
}

// a port given to something that listens: `.listen(4747`, `serve({ …, port: 4747`, `CONCIERGE_PORT = '4747'`
const NUMBER =
  /(?:\blisten\(\s*(?:\{[^}]*?\bport:\s*)?|\bserve\(\s*\{[^}]*?\bport:\s*|PORT['"]?\]?\s*(?:=|:|\?\?=)\s*['"`]?)([1-9][\d_]*)/g
/** What is wrong with the ports of a test, or nothing. */
function faultOf(file: string, source: string): string | undefined {
  for (const [, n] of source.matchAll(NUMBER))
    // (the machines of the replication tests know each other's port before they start: under the ones a system hands
    // out, which replica.test.ts checks itself)
    if (file !== 'server/replica.test.ts' || Number(n.replaceAll('_', '')) >= 32768)
      return `${file} listens on port ${n}: listen on 0 and read the port it was given`
  const app = importsOf(file, source).filter((i) => loadsApp(i.file))
  if (!app.length) return undefined
  const helper = importsOf(file, source).find((i) => i.file === 'server/test-port.ts' && !i.lazy)
  if (helper && app.every((i) => i.lazy || i.at > helper.at)) return undefined
  // (or a port of its own, set before the app is loaded: a plain import is loaded before any line runs)
  const own = source.search(/^process\.env\.CONCIERGE_PORT = /m)
  if (own >= 0 && app.every((i) => i.lazy && i.at > own)) return undefined
  return `${file} loads the app, which listens on the usual port: import './test-port.ts' before it`
}

test('no test starts the app, or listens, on a port written in its source', () => {
  // (this file holds examples of what fails, below)
  const files = (testFiles() as string[]).filter((f) => f !== 'server/testPorts.test.ts')
  const faults = files.flatMap((f) => faultOf(f, readFileSync(join(root, f), 'utf8')) ?? [])
  assert.deepEqual(faults, [], faults.join('\n'))
})

test('what counts as a port written in the source, and as the app loaded', () => {
  const ok = (source: string, file = 'server/x.test.ts') => assert.equal(faultOf(file, source), undefined, source)
  const bad = (source: string, file = 'server/x.test.ts') => assert.ok(faultOf(file, source)?.startsWith(file), source)
  bad(`s.listen(27851, '127.0.0.1')`)
  bad(`s.listen({ host: '127.0.0.1', port: 4747 })`)
  bad(`serve({ fetch, port: 4747 })`)
  bad(`process.env.CONCIERGE_PORT = '4747'\nawait import('./app/core.ts')`)
  bad(`spawn('node', [], { env: { DECK_WORKER_PORT: '4748' } })`)
  ok(`s.listen(0, '127.0.0.1')`)
  ok(`s.listen(27851, '127.0.0.1')`, 'server/replica.test.ts')
  bad(`s.listen(40000, '127.0.0.1')`, 'server/replica.test.ts')
  bad(`await import('./app/core.ts')`)
  bad(`const { realDeps } = await import('./conductorWire.ts')`)
  bad(`import { app } from './app/works.ts'`)
  bad(`await import('./app/core.ts')\nprocess.env.CONCIERGE_PORT = '0'`)
  bad(`process.env.CONCIERGE_PORT = '0'\nimport { app } from './app/works.ts'`)
  bad(`import { app } from './app/works.ts'\nimport './test-port.ts'`)
  ok(`import './test-port.ts'\nimport { app } from './app/works.ts'`)
  ok(`import './test-port.ts'\nawait import('./app/core.ts')`)
  ok(`process.env.CONCIERGE_PORT = '0'\nawait import('./app/core.ts')`)
  ok(`import type { Hub } from './app/stream.ts'\ntype A = import('./app/works.ts').A`)
})
