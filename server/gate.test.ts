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
