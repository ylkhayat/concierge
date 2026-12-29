// The notice that agents fell back to the token is over as soon as the login works: after a new sign-in, and when a
// check finds it working. The `claude` and `script` here are stand-ins; no real sign-in is started.
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { test } from 'node:test'
import { checkClaudeAuth, claudeLoginState, startClaudeLogin } from './claudeLogin.ts'
import { state } from './store.ts'

const bin = mkdtempSync(join(tmpdir(), 'rd-claude-login-'))
const standIn = (name: string, body: string) => writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 })
process.env.PATH = `${bin}${delimiter}${process.env.PATH}`
standIn('claude', `echo '{"loggedIn": true, "authMethod": "claude.ai", "email": "me@acme.com"}'`)
standIn('script', `echo 'https://claude.ai/oauth/authorize?code=true'`)
const LAPSED = '2026-12-25T16:47:28.207Z'

test('signing in again ends the notice that the login stopped', async () => {
  Object.assign(state, { claudeLogin: false, claudeLoginLapsed: LAPSED })
  assert.match(await startClaudeLogin(), /^https:\/\/claude\.ai\/oauth/)
  while (claudeLoginState('')?.ok === false) await new Promise((r) => setTimeout(r, 10))
  assert.equal(state.claudeLogin, true)
  assert.equal(state.claudeLoginLapsed, undefined)
})

test('a check that finds the login working ends a notice left from before', async () => {
  Object.assign(state, { claudeLogin: true, claudeLoginLapsed: LAPSED })
  await checkClaudeAuth()
  assert.equal(state.claudeLogin, true)
  assert.equal(state.claudeLoginLapsed, undefined)
})
