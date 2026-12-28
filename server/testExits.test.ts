// No test file ends its process with a success of its own making: `process.exit(0)` hides an error raised outside any
// test, which the runner has only the exit code to say. A file that something keeps alive closes it; where only the
// app's own timers hold it, it passes on the code the runner set. What a test writes for another process to run (a
// stand-in for an agent's CLI) is text here, and ends as it likes.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseSync, traverse } from '@babel/core'
// @ts-expect-error a plain module of the scripts, with no types of its own
import { root, testFiles } from '../scripts/tests.mjs'

/** The lines where a source itself calls `process.exit(0)`. */
function cleanExits(source: string): number[] {
  if (!source.includes('process.exit(0')) return []
  const lines: number[] = []
  traverse(parseSync(source, { configFile: false, babelrc: false, parserOpts: { plugins: ['typescript'] } })!, {
    CallExpression({ node }) {
      const [code] = node.arguments
      if (code?.type !== 'NumericLiteral' || code.value !== 0) return
      if (node.callee.type !== 'MemberExpression') return
      const { object: o, property: p } = node.callee
      if (o.type === 'Identifier' && o.name === 'process' && p.type === 'Identifier' && p.name === 'exit')
        lines.push(node.loc!.start.line)
    },
  })
  return lines
}

test('no test file ends itself with process.exit(0)', () => {
  const faults = (testFiles() as string[]).flatMap((f) =>
    cleanExits(readFileSync(join(root, f), 'utf8')).map(
      (line) =>
        `${f}:${line} hides an error outside its tests: close what keeps it alive (server.close()), or process.exit(process.exitCode ?? 0)`,
    ),
  )
  assert.deepEqual(faults, [], faults.join('\n'))
})

test('the call counts, and not the text of a script for another process', () => {
  assert.deepEqual(cleanExits('after(() => setTimeout(() => process.exit(0), 50).unref())'), [1])
  assert.deepEqual(cleanExits('const code = `process.exit(0)`\n// process.exit(0)'), [])
  assert.deepEqual(cleanExits('process.exit(process.exitCode ?? 0)'), [])
})
