import assert from 'node:assert/strict'
import { test } from 'node:test'
import { opencodeConfig, opencodeEnv, opencodeModels, shellPattern } from './opencode.ts'

const policy = (over = {}) => ({ readOnly: false, publish: true, roots: ['/w'], deny: [], allow: [], ...over })

test('a run asks for everything but reading, so Concierge decides each tool call', () => {
  const c = JSON.parse(opencodeConfig('opencode/big-pickle', policy()))
  assert.equal(c.model, 'opencode/big-pickle')
  assert.equal(c.update, 'disable')
  assert.deepEqual(c.permissions[0], { action: '*', resource: '*', effect: 'ask' })
  assert.deepEqual(
    c.permissions.filter((r: { effect: string }) => r.effect === 'allow').map((r: { action: string }) => r.action),
    ['read', 'glob', 'grep'],
  )
  assert.equal(
    c.permissions.some((r: { effect: string }) => r.effect === 'deny'),
    false,
  )
  assert.equal('model' in JSON.parse(opencodeConfig(undefined, policy())), false)
})

test('a run that may not publish has each publishing command denied, last so nothing overrides it', () => {
  const c = JSON.parse(
    opencodeConfig(
      'm/x',
      policy({ publish: false, deny: ['Bash(git push:*)', 'Bash(gh pr create:*)', 'mcp__linear__save_issue'] }),
    ),
  )
  assert.deepEqual(c.permissions.slice(-2), [
    { action: 'shell', resource: 'git push *', effect: 'deny' },
    { action: 'shell', resource: 'gh pr create *', effect: 'deny' },
  ])
  // one that may publish is not denied them
  const may = JSON.parse(opencodeConfig('m/x', policy({ publish: true, deny: ['Bash(git push:*)'] })))
  assert.equal(
    may.permissions.some((r: { resource: string }) => r.resource === 'git push *'),
    false,
  )
})

test('a read-only run may not edit', () => {
  const c = JSON.parse(opencodeConfig('m/x', policy({ readOnly: true })))
  assert.deepEqual(c.permissions.at(-1), { action: 'edit', resource: '*', effect: 'deny' })
})

test("Claude Code's refusals become opencode's shell patterns", () => {
  assert.equal(shellPattern('Bash(git push:*)'), 'git push *')
  assert.equal(shellPattern('Bash(gh pr merge *)'), 'gh pr merge *')
  assert.equal(shellPattern('Bash(curl)'), 'curl *')
  assert.equal(shellPattern('mcp__linear__save_issue'), undefined)
})

test('its models are read one a line, grouped by provider, and anything else is left out', () => {
  assert.deepEqual(opencodeModels('opencode/big-pickle\nopenai/gpt-5.6\n\nError: something\nopenai/gpt-5.6\n'), [
    { id: 'opencode/big-pickle', label: 'big-pickle', group: 'opencode' },
    { id: 'openai/gpt-5.6', label: 'gpt-5.6', group: 'openai' },
  ])
})

test("an account's opencode keeps everything under the account's own folder", () => {
  const e = opencodeEnv('/cfg/accounts/oc/opencode')
  assert.equal(e.XDG_DATA_HOME, '/cfg/accounts/oc/opencode/data')
  assert.equal(e.XDG_CONFIG_HOME, '/cfg/accounts/oc/opencode/config')
})
