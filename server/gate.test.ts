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
  const push = () => promisify(execFile)(join(HOOKS_DIR, 'pre-push'), [], { cwd: repo })
  await Promise.all([push(), push()])
  assert.deepEqual((await readFile(log, 'utf8')).trim().split('\n'), ['start', 'end', 'start', 'end'])
  await rm(repo, { recursive: true, force: true })
})
