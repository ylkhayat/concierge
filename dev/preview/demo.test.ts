// The static demo (pnpm demo:build) is the mock bundled for a browser: a mock that imports one more server module, or
// reads one more file as it loads, breaks it, and nothing else would say so. Built here from its own config, then
// loaded with none of Node's globals, as a page has it.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { build, mergeConfig } from 'vite'

test('the demo builds, and its mock answers the page with no server and no Node', async () => {
  const out = mkdtempSync(join(tmpdir(), 'demo-'))
  try {
    const { default: config } = await import('../demo/vite.config.mjs' as string)
    const boot = new URL('../demo/boot.mjs', import.meta.url).pathname
    const merged = mergeConfig(config, {
      configFile: false,
      logLevel: 'silent',
      build: { outDir: out, minify: false, modulePreload: false },
    })
    merged.build.rollupOptions = {
      input: boot,
      output: { entryFileNames: 'boot.mjs', chunkFileNames: '[name]-[hash].mjs' },
      preserveEntrySignatures: 'strict',
    }
    await build(merged)
    writeFileSync(
      join(out, 'page.mjs'),
      `const { exit, stdout } = process, { Buffer } = globalThis
      await (await fetch('data:,')).text() // Node's own fetch takes Buffer as it loads: before it goes
      delete globalThis.Buffer
      globalThis.location = new URL('http://demo.test/inbox')
      globalThis.localStorage = { setItem() {}, getItem: () => null }
      await import('./boot.mjs')
      const answer = await fetch('/api/skills')
      globalThis.Buffer = Buffer // and to read an answer
      stdout.write(await answer.text(), () => exit(0))`,
    )
    const r = spawnSync(process.execPath, [join(out, 'page.mjs')], { encoding: 'utf8', timeout: 30_000 })
    assert.equal(r.status, 0, r.stderr)
    assert.ok(!('error' in JSON.parse(r.stdout)), r.stdout.slice(0, 300))
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
})
