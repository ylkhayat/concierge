import assert from 'node:assert/strict'
import { test } from 'node:test'
import { builtOn, linesFrom } from './github.ts'

const pull = (number: number, head: string, base: string, fork = false) => ({
  number,
  title: `t${number}`,
  html_url: '',
  draft: false,
  user: { login: 'me' },
  head: { ref: head, repo: { full_name: fork ? 'them/r' : 'o/r' } },
  base: { ref: base },
})
const at = (number: number, position: number, size = 3) => ({ number, position, size })
const numbers = (m: ReturnType<typeof linesFrom>) =>
  Object.fromEntries(
    [...m].map(([n, v]) => [n, { below: v.below, line: v.line.map((x) => x.number), stack: v.gh?.number }]),
  )

test("a stack GitHub lists: every member has the stack's line, and knows the PR below it", () => {
  const pulls = [pull(1, 'a', 'main'), pull(2, 'b', 'a'), pull(3, 'c', 'b')]
  const infos = new Map([
    [1, at(7, 1)],
    [2, at(7, 2)],
    [3, at(7, 3)],
  ])
  const got = numbers(linesFrom('o/r', pulls, infos, new Map([[7, [1, 2, 3]]])))
  assert.deepEqual(got, {
    1: { below: undefined, line: [1, 2, 3], stack: 7 },
    2: { below: 1, line: [1, 2, 3], stack: 7 },
    3: { below: 2, line: [1, 2, 3], stack: 7 },
  })
})

test('the Stacks API gives no list: the tracked PRs of the stack, in the order of their positions, are the line', () => {
  const pulls = [pull(3, 'c', 'b'), pull(1, 'a', 'main')]
  const infos = new Map([
    [3, at(7, 3)],
    [1, at(7, 1)],
  ])
  const got = numbers(linesFrom('o/r', pulls, infos, new Map([[7, undefined]])))
  assert.deepEqual(got[1].line, [1, 3])
  assert.deepEqual(got[3].line, [1, 3])
})

test('a member that merged has left the stack; a PR in none has no line and no stack', () => {
  const pulls = [pull(2, 'b', 'main'), pull(3, 'c', 'b'), pull(9, 'z', 'main')]
  const infos = new Map([
    [2, at(7, 2)],
    [3, at(7, 3)],
    [9, null],
  ])
  const got = numbers(linesFrom('o/r', pulls, infos, new Map([[7, [1, 2, 3]]]))) // #1 merged: not open any more
  assert.deepEqual(got[3], { below: 2, line: [2, 3], stack: 7 })
  assert.deepEqual(got[9], { below: undefined, line: [], stack: undefined })
})

test("a chain GitHub doesn't list: the PRs a PR is built on, bottom first; a fork's branch of the same name is not one", () => {
  const pulls = [
    pull(1, 'a', 'main'),
    pull(2, 'b', 'a'),
    pull(3, 'c', 'b'),
    pull(4, 'x', 'gone'),
    pull(5, 'q', 'p', false),
  ]
  assert.deepEqual(builtOn('o/r', pulls, 3, 'main'), [1, 2, 3])
  assert.deepEqual(builtOn('o/r', pulls, 1, 'main'), []) // on the base: built on nothing
  assert.deepEqual(builtOn('o/r', pulls, 4, 'main'), []) // on a branch with no open PR
  assert.deepEqual(builtOn('o/r', [pull(1, 'a', 'main', true), pull(2, 'b', 'a')], 2, 'main'), [])
  // a circle ends
  assert.deepEqual(builtOn('o/r', [pull(4, 'p', 'q'), pull(5, 'q', 'p')], 4, 'main').sort(), [4, 5])
})
