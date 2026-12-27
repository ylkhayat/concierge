// The hook that keeps unformatted code from being pushed (.githooks/pre-push), and the `prepare` script that turns it on:
// played on real temp repositories, with a `pnpm` that answers as the format check would.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const root = join(import.meta.dirname, '..')
const { prepare } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts as { prepare: string }

const run = (cwd: string, cmd: string, args: string[], env: NodeJS.ProcessEnv = {}) => {
  const { CI: _, ...own } = process.env // (these tests run in CI too)
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { ...own, ...env } })
  return { code: r.status, said: r.stdout + r.stderr }
}
const hooksPath = (cwd: string) => run(cwd, 'git', ['config', '--local', 'core.hooksPath']).said.trim()

/** A checkout with the hook on, one commit, and a bare origin; `formatted`: what its `pnpm format:check` finds. */
function checkout(formatted: boolean) {
  const dir = mkdtempSync(join(tmpdir(), 'pre-push-')),
    work = join(dir, 'work'),
    bin = join(dir, 'bin')
  run(dir, 'git', ['init', '-q', '--bare', 'origin.git'])
  run(dir, 'git', ['clone', '-q', 'origin.git', 'work'])
  mkdirSync(bin)
  writeFileSync(join(bin, 'pnpm'), `#!/bin/sh\necho "ran $*"\nexit ${formatted ? 0 : 1}\n`)
  chmodSync(join(bin, 'pnpm'), 0o755)
  cpSync(join(root, '.githooks'), join(work, '.githooks'), { recursive: true })
  mkdirSync(join(work, 'node_modules/.bin'), { recursive: true })
  writeFileSync(join(work, 'node_modules/.bin/prettier'), '', { mode: 0o755 })
  run(work, 'sh', ['-c', prepare])
  run(work, 'git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'one'])
  return {
    work,
    push: (env: NodeJS.ProcessEnv = {}) =>
      run(work, 'git', ['push', 'origin', 'HEAD:refs/heads/main'], { PATH: `${bin}:${process.env.PATH}`, ...env }),
  }
}

test('prepare turns the hook on in a checkout, and only there', () => {
  assert.equal(hooksPath(checkout(true).work), '.githooks')

  const outer = mkdtempSync(join(tmpdir(), 'pre-push-')),
    copy = join(outer, 'copy')
  run(outer, 'git', ['init', '-q'])
  mkdirSync(copy)
  assert.deepEqual(run(copy, 'sh', ['-c', prepare]), { code: 0, said: '' }, 'a copy that is no checkout of its own')
  assert.deepEqual(run(outer, 'sh', ['-c', prepare], { CI: 'true' }), { code: 0, said: '' }, 'CI')
  assert.equal(hooksPath(outer), '')
})

test('a push with unformatted code is refused, and says what to run', () => {
  const { push } = checkout(false)
  const r = push()
  assert.notEqual(r.code, 0)
  assert.match(r.said, /ran -s format:check/)
  assert.match(r.said, /run pnpm format/)
})

test('a formatted push goes, and so does one from CI or from a clone with nothing installed', () => {
  assert.equal(checkout(true).push().code, 0)
  assert.equal(checkout(false).push({ CI: 'true' }).code, 0)
  const bare = checkout(false)
  rmSync(join(bare.work, 'node_modules'), { recursive: true })
  assert.equal(bare.push().code, 0)
})
