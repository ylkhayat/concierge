import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readlink, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { linkStoreTypes, writeGate } from './gate.ts'

// a store as pnpm's global virtual store lays it out: links/<name>/<version>/<hash>/node_modules/<name>
async function pkg(links: string, name: string, version: string, hash = 'h1') {
  const d = join(links, name, version, hash, 'node_modules', name)
  await mkdir(d, { recursive: true }); await writeFile(join(d, 'index.d.ts'), '')
}

test('each store gets its newest @types where the typings in it find them', async () => {
  await writeGate()
  const base = await mkdtemp(join(tmpdir(), 'store-types-'))
  const links = join(base, '.pnpm-store', 'v11', 'links')
  await pkg(links, '@types/react', '19.3.0'); await pkg(links, '@types/react', '19.3.10'); await pkg(links, '@types/react', '20.0.0-rc.1')
  await pkg(links, '@types/node', '22.1.0'); await pkg(links, 'react', '19.3.1')
  await mkdir(join(links, 'node_modules', '@types'), { recursive: true })
  await symlink('../../@types/gone/1.0.0/h1/node_modules/@types/gone', join(links, 'node_modules', '@types', 'gone'))
  await linkStoreTypes([base, base, join(base, 'none')])
  const at = (n: string) => readlink(join(links, 'node_modules', '@types', n))
  assert.equal(await at('react'), '../../@types/react/19.3.10/h1/node_modules/@types/react') // newest release, not the rc
  assert.equal(await at('node'), '../../@types/node/22.1.0/h1/node_modules/@types/node')
  await assert.rejects(at('gone')) // a package the store no longer has loses its link
  await rm(base, { recursive: true, force: true })
})

test('a push only to side branches skips the typecheck; one to a PR branch runs it', async () => {
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const { existsSync } = await import('node:fs')
  const { HOOKS_DIR } = await import('./gate.ts')
  await writeGate()
  const repo = await mkdtemp(join(tmpdir(), 'gate-'))
  const log = join(repo, 'log')
  await writeFile(join(repo, 'package.json'), JSON.stringify({ scripts: { typecheck: `echo ran >> ${log}` } }))
  await mkdir(join(repo, 'node_modules'))
  await promisify(execFile)('git', ['init', '-q', repo])
  const push = (refs: string) => { const r = promisify(execFile)(join(HOOKS_DIR, 'pre-push'), [], { cwd: repo }); r.child.stdin?.end(refs); return r }
  await push('refs/heads/a 1 refs/heads/concierge/fix/a 0\n')
  assert.equal(existsSync(log), false)
  await push('refs/heads/a 1 refs/heads/concierge/fix/a 0\nrefs/heads/b 1 refs/heads/b 0\n')
  assert.equal(existsSync(log), true)
  await rm(repo, { recursive: true, force: true })
})

test("an agent on a stacked PR may push to side branches only: a PR branch is refused, nothing runs", async () => {
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const { existsSync } = await import('node:fs')
  const { HOOKS_DIR, sideOnlyEnv } = await import('./gate.ts')
  await writeGate()
  const repo = await mkdtemp(join(tmpdir(), 'gate-'))
  const log = join(repo, 'log')
  await writeFile(join(repo, 'package.json'), JSON.stringify({ scripts: { typecheck: `echo ran >> ${log}` } }))
  await mkdir(join(repo, 'node_modules'))
  await promisify(execFile)('git', ['init', '-q', repo])
  const push = (refs: string) => { const r = promisify(execFile)(join(HOOKS_DIR, 'pre-push'), [], { cwd: repo, env: sideOnlyEnv() }); r.child.stdin?.end(refs); return r }
  await push('refs/heads/a 1 refs/heads/concierge/fix/a 0\n') // its side branch: fine
  await assert.rejects(push('refs/heads/a 1 refs/heads/a 0\n'), /side branch/) // the PR branch itself
  await assert.rejects(push('refs/heads/a 1 refs/heads/concierge/fix/a 0\nrefs/heads/b 1 refs/heads/b 0\n'), /side branch/)
  assert.equal(existsSync(log), false)
  await rm(repo, { recursive: true, force: true })
})

test('two pushes typecheck one after the other, not side by side', async () => {
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const { readFile } = await import('node:fs/promises')
  const { HOOKS_DIR } = await import('./gate.ts')
  await writeGate()
  const repo = await mkdtemp(join(tmpdir(), 'gate-'))
  const log = join(repo, 'log')
  // the typecheck notes when it starts and ends, and takes a moment
  await writeFile(join(repo, 'package.json'), JSON.stringify({ scripts: { typecheck: `echo start >> ${log}; sleep 1; echo end >> ${log}` } }))
  await mkdir(join(repo, 'node_modules'))
  await promisify(execFile)('git', ['init', '-q', repo])
  // git hands pre-push the refs on stdin and closes it
  const push = () => { const r = promisify(execFile)(join(HOOKS_DIR, 'pre-push'), [], { cwd: repo }); r.child.stdin?.end('refs/heads/a 1 refs/heads/a 0\n'); return r }
  await Promise.all([push(), push()])
  assert.deepEqual((await readFile(log, 'utf8')).trim().split('\n'), ['start', 'end', 'start', 'end'])
  await rm(repo, { recursive: true, force: true })
})
