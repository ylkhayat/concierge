import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

process.env.XDG_STATE_HOME = mkdtempSync(join(tmpdir(), 'rd-bg-'))
const background = await import('./background.ts')
const { watch, openTasks, newRun, helping, helpers } = background
const { state } = await import('./store.ts')

const use = (id: string, name: string, input: object) => ({
  type: 'assistant',
  message: { content: [{ type: 'tool_use', id, name, input }] },
})
const answer = (id: string, text: string) => ({
  type: 'user',
  message: { content: [{ type: 'tool_result', tool_use_id: id, content: text }] },
})

test('a background shell is kept with its id and where its output goes, and the agent stopping it is seen', () => {
  watch('o/app#1', use('t1', 'Bash', { command: 'pnpm dev --port 5173', run_in_background: true }))
  watch(
    'o/app#1',
    answer(
      't1',
      'Command running in background with ID: bash_7. Output is being written to: /tmp/claude/tasks/bash_7.output',
    ),
  )
  const [t] = state.background!['o/app#1']
  assert.equal(t.kind, 'shell')
  assert.equal(t.shell, 'bash_7')
  assert.equal(t.output, '/tmp/claude/tasks/bash_7.output')
  assert.equal(openTasks('o/app#1'), 1)
  watch('o/app#1', use('t2', 'KillShell', { shell_id: 'bash_7' }))
  assert.ok(state.background!['o/app#1'][0].stoppedAt)
  assert.equal(openTasks('o/app#1'), 0)
  newRun('o/app#1') // stopped: history once the next run starts
  assert.deepEqual(state.background!['o/app#1'], [])
})

test('commands detached by hand count; && and 2>&1 do not', () => {
  watch('o/app#2', use('a', 'Bash', { command: 'nohup python3 serve.py > /tmp/serve.log 2>&1 &' }))
  watch('o/app#2', use('b', 'Bash', { command: 'pnpm build && pnpm test 2>&1 | tail -5' }))
  watch('o/app#2', use('c', 'Bash', { command: 'sleep 100 &' }))
  watch('o/app#2', use('d', 'Agent', { description: 'scan the repo', prompt: '…', run_in_background: true }))
  const l = state.background!['o/app#2']
  assert.deepEqual(
    l.map((t) => `${t.id}:${t.kind}`),
    ['a:detached', 'c:detached', 'd:agent'],
  )
  assert.equal(l[0].output, '/tmp/serve.log') // its own redirect
})

test('helping names the PRs live subagents work on; a new process ends the subagents, not the shells', () => {
  const key = 'exec:helpers'
  const agent = (id: string, description: string) =>
    watch(key, {
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id, name: 'Agent', input: { description, run_in_background: true } }] },
    })
  agent('a1', 'CI fix #5866')
  agent('a2', 'CI fix #5867')
  watch(key, {
    type: 'assistant',
    message: {
      content: [{ type: 'tool_use', id: 's1', name: 'Bash', input: { command: 'sleep 99', run_in_background: true } }],
    },
  })
  watch(key, { type: 'system', subtype: 'task_notification', tool_use_id: 'a2', status: 'completed' })
  assert.deepEqual([...helping(key)], [5866])
  newRun(key) // a restart: the subagent died with its process
  assert.deepEqual([...helping(key)], [])
  assert.equal(openTasks(key), 1) // the shell may still run
})

test('helpers: Claude-backgrounded subagents work, refused ones wait for a slot, ended ones are done and stay across a restart', () => {
  const key = 'exec:stackrun'
  const launch = (id: string, description: string) =>
    watch(key, {
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id, name: 'Agent', input: { description } }] },
    })
  launch('t1', 'CI fix #1')
  watch(key, {
    type: 'system',
    subtype: 'task_started',
    task_type: 'local_agent',
    tool_use_id: 't1',
    description: 'CI fix #1',
  })
  launch('t2', 'CI fix #2')
  watch(key, {
    type: 'system',
    subtype: 'task_started',
    task_type: 'local_agent',
    tool_use_id: 't2',
    description: 'CI fix #2',
  })
  launch('t3', 'CI fix #3')
  watch(key, {
    type: 'user',
    message: {
      content: [
        {
          type: 'tool_result',
          tool_use_id: 't3',
          is_error: true,
          content: 'Concurrent subagent limit reached. You can run 20 subagents at once.',
        },
      ],
    },
  })
  watch(key, {
    type: 'system',
    subtype: 'task_started',
    task_type: 'local_agent',
    owned_by_subagent: true,
    tool_use_id: 'x',
    description: 'inner #9',
  })
  watch(key, {
    type: 'system',
    subtype: 'task_notification',
    tool_use_id: 't2',
    status: 'completed',
    summary: 'nothing to push',
  })
  const st = () => Object.fromEntries([...helpers(key)].map(([n, h]) => [n, h.state]))
  assert.deepEqual(st(), { 1: 'working', 2: 'done', 3: 'waiting' })
  newRun(key) // a restart: #1's helper died with it, #3 is asked again by the agent; #2's result stays
  assert.deepEqual(st(), { 2: 'done' })
})

test("a subagent's own commands hang under it, not in the run's count, and a resume keeps them on the same agent", () => {
  const key = 'exec:kids'
  watch(key, {
    type: 'system',
    subtype: 'task_started',
    task_type: 'local_agent',
    tool_use_id: 'h1',
    task_id: 'A',
    description: 'CI fix #7',
  })
  watch(key, {
    type: 'system',
    subtype: 'task_started',
    task_type: 'local_bash',
    owned_by_subagent: true,
    parent_task_id: 'A',
    tool_use_id: 'k1',
    task_id: 'b1',
    description: 'Read the CI log',
  })
  assert.equal(openTasks(key), 1)
  assert.deepEqual(
    helpers(key)
      .get(7)!
      .kids.map((k) => [k.what, k.state]),
    [['Read the CI log', 'working']],
  )
  watch(key, {
    type: 'system',
    subtype: 'task_notification',
    owned_by_subagent: true,
    task_id: 'b1',
    status: 'completed',
  })
  assert.equal(helpers(key).get(7)!.kids[0].state, 'done')
  watch(key, {
    type: 'system',
    subtype: 'task_notification',
    task_id: 'A',
    tool_use_id: 'h1',
    status: 'completed',
    summary: 'This agent has not reported yet: it is waiting on its own background work',
  })
  assert.equal(helpers(key).get(7)!.state, 'working') // its turn ended, its work didn't
})

test("the run's own commands are its root branches; its background shells are not", () => {
  const { ownBranches } = background
  const key = 'exec:root'
  watch(key, {
    type: 'system',
    subtype: 'task_started',
    task_type: 'local_bash',
    is_backgrounded: false,
    tool_use_id: 'r1',
    task_id: 'c1',
    description: 'Check remote heads',
  })
  watch(key, {
    type: 'system',
    subtype: 'task_started',
    task_type: 'local_bash',
    is_backgrounded: true,
    tool_use_id: 'r2',
    task_id: 'c2',
    description: 'Watch pushes',
  })
  assert.deepEqual(
    ownBranches(key).map((b) => [b.what, b.state]),
    [['Check remote heads', 'working']],
  )
  watch(key, { type: 'system', subtype: 'task_notification', task_id: 'c1', status: 'completed' })
  assert.equal(ownBranches(key)[0].state, 'done')
  assert.equal(openTasks(key), 0)
})

test("branches fan out as deep as they go: a subagent's own subagent and its commands", () => {
  const key = 'exec:tree'
  watch(key, {
    type: 'system',
    subtype: 'task_started',
    task_type: 'local_agent',
    tool_use_id: 'h',
    task_id: 'H',
    description: 'CI fix #8',
  })
  watch(key, {
    type: 'system',
    subtype: 'task_started',
    task_type: 'local_agent',
    owned_by_subagent: true,
    parent_task_id: 'H',
    tool_use_id: 's',
    task_id: 'S',
    description: 'Inspect logs',
  })
  watch(key, {
    type: 'system',
    subtype: 'task_started',
    task_type: 'local_bash',
    owned_by_subagent: true,
    parent_task_id: 'H',
    tool_use_id: 'b',
    task_id: 'B',
    description: 'git fetch',
  })
  watch(key, {
    type: 'system',
    subtype: 'task_started',
    task_type: 'local_bash',
    owned_by_subagent: true,
    parent_task_id: 'S',
    tool_use_id: 'c',
    task_id: 'C',
    description: 'gh run view',
  })
  const h = helpers(key).get(8)!
  assert.deepEqual(
    h.kids.map((k) => k.what),
    ['Inspect logs', 'git fetch'],
  )
  assert.deepEqual(
    h.kids[0].kids.map((k) => [k.what, k.state]),
    [['gh run view', 'working']],
  )
})

test("a helper's own messages come through the run's stream: its live lines, newest last", async () => {
  const { watch, helperList, helperLines } = await import('./background.ts')
  const key = 'exec:helpers-1'
  watch(key, {
    type: 'assistant',
    message: {
      content: [
        {
          type: 'tool_use',
          id: 'tu-1',
          name: 'Agent',
          input: { description: 'PR #5859 work', run_in_background: true },
        },
      ],
    },
  })
  watch(key, {
    type: 'assistant',
    parent_tool_use_id: 'tu-1',
    message: {
      content: [
        { type: 'text', text: 'Reading the threads.' },
        { type: 'tool_use', name: 'Bash', input: { command: 'gh pr view 5859' } },
      ],
    },
  })
  watch(key, {
    type: 'user',
    parent_tool_use_id: 'tu-1',
    message: { content: [{ type: 'tool_result', content: 'title: x', is_error: false }] },
  })
  const [h] = helperList(key)
  assert.equal(h.what, 'PR #5859 work')
  assert.equal(h.state, 'working')
  assert.equal(h.lines, 3)
  assert.deepEqual(
    helperLines(key, 'tu-1').map((l) => `${l.kind}:${l.text}`),
    ['text:Reading the threads.', 'tool:Bash gh pr view 5859', 'out:title: x'],
  )
})
