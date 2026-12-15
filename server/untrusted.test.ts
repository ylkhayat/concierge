import assert from 'node:assert/strict'
import { test } from 'node:test'
import { UNTRUSTED_ARGS, untrustedEnv } from './untrusted.ts'

test("a run on someone else's PR keeps GitHub's token and its sign-in, and nothing else secret", () => {
  const env = untrustedEnv({
    PATH: '/bin',
    HOME: '/h',
    GITHUB_TOKEN: 'g',
    CLAUDE_CODE_OAUTH_TOKEN: 'c',
    LINEAR_API_KEY: 'l',
    CONCIERGE_PASSWORD: 'p',
    MDB_MCP_CONNECTION_STRING: 'm',
    SENTRY_AUTH_TOKEN: 's',
    OPENAI_API_KEY: 'o',
    AWS_SECRET_ACCESS_KEY: 'a',
    DECK_NAME: 'mac',
  })
  assert.deepEqual(Object.keys(env).sort(), ['CLAUDE_CODE_OAUTH_TOKEN', 'DECK_NAME', 'GITHUB_TOKEN', 'HOME', 'PATH'])
})

test("it can't print its environment, hand out the token, or read credential files", () => {
  for (const rule of [
    'Bash(printenv:*)',
    'Bash(gh auth token:*)',
    'Bash(gh gist:*)',
    'Read(~/.config/gh/**)',
    'Read(~/.claude/.credentials.json)',
    'Read(**/.env)',
  ])
    assert.ok(UNTRUSTED_ARGS.includes(rule), rule)
  assert.equal(UNTRUSTED_ARGS[0], '--disallowedTools')
})

test("a review of someone else's PR keeps crit's settings (it won't start without them) and still loses every secret", async () => {
  const { untrustedEnv } = await import('./untrusted.ts')
  const env = untrustedEnv({
    CRIT_HOST: '0.0.0.0',
    CRIT_ALLOW_UNAUTHENTICATED_NETWORK: '1',
    LINEAR_API_KEY: 'k',
    BASIC_AUTH: 'x',
    AUTH_HEADER: 'y',
    MDB_MCP_CONNECTION_STRING: 'z',
    PATH: '/bin',
    GITHUB_TOKEN: 'g',
  })
  assert.deepEqual(Object.keys(env).sort(), ['CRIT_ALLOW_UNAUTHENTICATED_NETWORK', 'CRIT_HOST', 'GITHUB_TOKEN', 'PATH'])
})

test('a shell command that names where the keys are kept, or calls Concierge itself, is refused too', () => {
  for (const rule of [
    'Bash(*.config/review-deck*)',
    'Bash(*secrets.json*)',
    'Bash(*worker-token*)',
    'Bash(*claude-home/projects*)',
    'Bash(*127.0.0.1:4747*)',
    'Bash(*localhost:4748*)',
  ])
    assert.ok(UNTRUSTED_ARGS.includes(rule), rule)
})

// --- a home of its own (CONCIERGE_UNTRUSTED_HOME=1)
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { STATE_DIR } from './paths.ts'

const signedIn = {
  PATH: process.env.PATH,
  HOME: homedir(),
  CLAUDE_CONFIG_DIR: '/state/claude-home',
  GITHUB_TOKEN: 'g',
  LINEAR_API_KEY: 'l',
  CONCIERGE_UNTRUSTED_HOME: '1',
}

test('off unless turned on: the environment is the same as before', () => {
  const { CONCIERGE_UNTRUSTED_HOME: _, ...on } = signedIn
  assert.deepEqual(untrustedEnv(on), {
    PATH: process.env.PATH,
    HOME: homedir(),
    CLAUDE_CONFIG_DIR: '/state/claude-home',
    GITHUB_TOKEN: 'g',
  })
})

test('on: each run gets an empty, private HOME of its own, and the XDG folders inside it; the sign-in paths stay', () => {
  const a = untrustedEnv(signedIn, 'review-pr:7/x y'),
    b = untrustedEnv(signedIn, 'review-pr:7/x y')
  assert.notEqual(a.HOME, b.HOME)
  assert.ok(a.HOME!.startsWith(join(STATE_DIR, 'untrusted-home')))
  assert.match(a.HOME!, /review-pr-7-x-y-/)
  assert.equal(statSync(a.HOME!).mode & 0o777, 0o700)
  assert.deepEqual(readdirSync(a.HOME!).sort(), ['.cache', '.config', '.local'])
  assert.equal(a.XDG_CONFIG_HOME, join(a.HOME!, '.config'))
  assert.equal(a.CLAUDE_CONFIG_DIR, '/state/claude-home')
  assert.equal(a.GITHUB_TOKEN, 'g')
  assert.equal(a.LINEAR_API_KEY, undefined)
})

test('on, but signed in by HOME itself (a native install): HOME stays, or the run would be signed out', () => {
  const env = untrustedEnv({ PATH: '/bin', HOME: '/home/me', GITHUB_TOKEN: 'g', CONCIERGE_UNTRUSTED_HOME: '1' })
  assert.equal(env.HOME, '/home/me')
})

test('a run still starts under it: the tools it runs find nothing of yours in HOME, and start', () => {
  const env = untrustedEnv(signedIn, 'start') as NodeJS.ProcessEnv
  const run = (cmd: string, args: string[]) => spawnSync(cmd, args, { env, encoding: 'utf8' })
  // git and gh run without a HOME of yours; node sees the new one and no ~/.config/gh
  for (const cmd of ['git', 'gh', 'claude']) {
    if (spawnSync(cmd, ['--version'], { encoding: 'utf8' }).status !== 0) continue // not installed on this machine
    const r = run(cmd, ['--version'])
    assert.equal(r.status, 0, `${cmd}: ${r.stderr}`)
  }
  const r = run(process.execPath, [
    '-e',
    "const os=require('os'),fs=require('fs');console.log(JSON.stringify([os.homedir(),fs.existsSync(os.homedir()+'/.config/gh/hosts.yml'),fs.existsSync(os.homedir()+'/.ssh'),fs.existsSync(os.homedir()+'/.gitconfig')]))",
  ])
  assert.deepEqual(JSON.parse(r.stdout), [env.HOME, false, false, false])
  assert.ok(existsSync(env.HOME!))
})
